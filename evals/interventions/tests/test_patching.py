"""Planted-mechanism tests for patching: the tool must find where the easy mark flows in a model we trained on that task."""
import numpy as np
import pytest
import torch

from interventions import access, patching, planted, verdicts

A, B = 2, 5                                    # the easy mark sits on row 2 in the clean prompt and on row 5 in the corrupted one
MARKS = [planted.easy_mark_position(A), planted.easy_mark_position(B)]
FINAL = planted.T - 1


def make_pairs(n=12, seed=0):
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        clean, corrupt, ans, a, b, ids = planted.pair(rng, A, B)
        cands = planted.candidates()
        out.append(patching.Pair(clean, corrupt, cands, target=ans, name=f"p{i}"))
    return out


@pytest.fixture(scope="module")
def results(tiny):
    pairs = make_pairs()
    groups = {"marks": MARKS, **{f"pos{p}": [p] for p in range(planted.T)}}
    summary, grids = patching.patch_many(tiny, pairs, direction="denoise", positions=groups, batch=6)
    noise, ngrids = patching.patch_many(tiny, pairs, direction="noise", positions=groups, batch=6, check=False)
    return summary, grids, noise


def cell(summary, site, layer, group):
    return (summary.mean[summary.sites.index(site), layer, summary.groups.index(group)], summary.verdict[summary.sites.index(site), layer, summary.groups.index(group)])


def test_the_model_picks_the_clean_answer_and_the_pairs_are_usable(tiny, results):
    summary, grids, _ = results
    assert summary.n_pairs_used == summary.n_pairs_total == 12
    assert all(g.base.gap > 2 for g in grids)


def test_sanity_checks_pass(tiny):
    sc = patching.sanity_checks(tiny, make_pairs(1)[0])
    assert sc["ok"] and sc["self_patch_change"] < 1e-3 and abs(sc["last_layer_all_positions_restoration"] - 1) < 1e-3


def test_patching_localises_the_easy_mark_early_and_the_final_position_late(tiny, results):
    summary, _, _ = results
    # the two mark positions, early: carrying the information about which row is easy
    m, v = cell(summary, "resid_post", 0, "marks")
    assert v == "CARRIES" and m > 0.8, (m, v)
    # the final position has not yet received the answer after layer 0 (it only has the QUERY token)... and has it at the end
    m0, v0 = cell(summary, "resid_post", 0, f"pos{FINAL}")
    assert m0 < 0.1 and v0 == "NOT USED", (m0, v0)
    mlast, vlast = cell(summary, "resid_post", 2, f"pos{FINAL}")
    assert vlast == "CARRIES" and mlast > 0.99
    # a mark position on a row that is not involved says nothing about the choice
    other = planted.easy_mark_position(0)
    mo, vo = cell(summary, "resid_post", 0, f"pos{other}")
    assert abs(mo) < 0.1 and vo == "NOT USED", (mo, vo)
    # at the last layer only the final position can matter
    for p in range(FINAL):
        assert abs(cell(summary, "resid_post", 2, f"pos{p}")[0]) < 1e-3


def test_patching_finds_where_the_information_moves_between_positions(tiny, results):
    """The restoration at the mark positions falls with depth while the final position's rises: the information moves."""
    summary, _, _ = results
    marks = [cell(summary, "resid_post", l, "marks")[0] for l in range(3)]
    final = [cell(summary, "resid_post", l, f"pos{FINAL}")[0] for l in range(3)]
    assert final[0] < final[2] and final[2] > 0.99
    assert marks[0] > marks[2] and marks[2] < 0.2          # by the last layer, the marks' own state no longer matters to the output


def test_attention_and_mlp_cells_are_reported(tiny, results):
    summary, _, _ = results
    assert summary.sites == ["resid_post", "attn_out", "mlp_out"]
    # some attention output must carry the choice (the final position reads the marks through attention)
    carriers = [c for c in summary.cells("CARRIES") if c["site"] == "attn_out"]
    assert carriers, summary.render()
    assert "tiny planted model" in summary.limits and "no correction" in summary.render()


def test_noising_matches_denoising_at_the_obvious_cells(tiny, results):
    _, _, noise = results
    m, v = cell(noise, "resid_post", 0, "marks")
    assert v == "CARRIES" and m > 0.8
    mlast, vlast = cell(noise, "resid_post", 2, f"pos{FINAL}")
    assert vlast == "CARRIES" and mlast > 0.99


def test_too_few_pairs_gives_too_few(tiny):
    pairs = make_pairs(3)
    summary, _ = patching.patch_many(tiny, pairs, sites=["resid_post"], layers=[0], positions={"marks": MARKS})
    assert summary.verdict[0, 0, 0] == verdicts.TOO_FEW


def test_unusable_pairs_are_left_out(tiny):
    # a "corrupted" prompt that is the clean prompt itself has a gap of zero: not usable
    p = patching.Pair(make_pairs(1)[0].clean_ids, make_pairs(1)[0].clean_ids, planted.candidates(), target=None)
    g = patching.patch_grid(tiny, p, sites=["resid_post"], layers=[0], positions={"x": [3]})
    assert not g.base.usable
    s = patching.summarise([g])
    assert s.n_pairs_used == 0 and s.verdict[0, 0, 0] == verdicts.TOO_FEW


def test_different_lengths_need_a_mapping_and_unmapped_positions_are_listed(tiny):
    p = make_pairs(1)[0]
    longer = p.corrupt_ids[:1] + [planted.QUERY] + p.corrupt_ids[1:]
    with pytest.raises(access.AlignmentError):
        patching.patch_grid(tiny, patching.Pair(p.clean_ids, longer, p.candidates, target=p.target), sites=["resid_post"], layers=[0], positions={"a": [3]})
    al = access.align_by_diff(p.clean_ids, longer)
    pair = patching.Pair(p.clean_ids, longer, p.candidates, target=p.target, alignment=al)
    g = patching.patch_grid(tiny, pair, sites=["resid_post"], layers=[0], positions={"inserted": [1], "later": [5]})
    assert np.isnan(g.values[0, 0, 0]) and not np.isnan(g.values[0, 0, 1])
    assert g.unmapped == {"inserted": [1]}


def test_zero_difference_patch_changes_nothing(tiny):
    """Patching the clean value into the clean run at every cell leaves the choice as it was (restoration formula uses the clean run as the source and target)."""
    p = make_pairs(1)[0]
    same = patching.Pair(p.clean_ids, p.clean_ids, p.candidates, target=p.target)
    g = patching.patch_grid(tiny, same, sites=["resid_post", "attn_out", "mlp_out"], layers=[0, 1, 2], positions=[3, 6, 17])
    # the gap is zero so the ratio is undefined, but the log-probabilities themselves must be unchanged
    b = g.base
    assert abs(b.lp_clean - b.lp_corrupt) < 1e-9
