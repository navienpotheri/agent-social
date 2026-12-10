"""The whole pipeline on a tiny RANDOM model and made-up requests (plumbing only: nothing the random model does means anything), and the helpers on the real sample if present."""
from pathlib import Path

import pytest
import torch

from interventions import access, promptio, run_real, selftest

SAMPLE = Path(__file__).resolve().parents[2] / "collision" / "results" / "requests-sample.jsonl"


@pytest.fixture(scope="module")
def tm():
    return selftest.build()


def test_pair_from_two_arms_with_different_lengths(tm):
    model, tok = tm
    by = promptio.index_by_moment(selftest.synthetic_rows())
    info = promptio.build_pair(tok, by["agent-00@4"]["as-seen"][0], by["agent-00@4"]["sees-0"][0])
    assert not info.same_length and info.pair.alignment is not None and info.pair.alignment.unmapped_clean and info.mapped_fraction == 1.0      # a line was deleted: every corrupted token has a clean counterpart, the deleted line has none
    assert info.jobs[info.pair.target] == selftest.EASY and len(info.pair.candidates) == 3
    texts = [tok.decode(c).replace(" ", "") for c in info.pair.candidates]
    assert all(t.startswith("<call>mcp__society__offer_on_job") and t.endswith(j) for t, j in zip(texts, info.jobs))
    same = promptio.build_pair(tok, by["agent-00@4"]["as-seen"][0], by["agent-00@4"]["whole-board"][0])
    assert same.same_length and same.mapped_fraction == 1.0


def test_groups_and_prompts(tm):
    _, tok = tm
    row = selftest.synthetic_rows()[0]
    text = access.render_body(tok, row["body"])
    g = promptio.default_groups(tok, text, row)
    assert {"easy-id", "summary-id", "other-ids", "agenda-lines", "last-token"} <= set(g)
    assert len(g["easy-id"]) >= len(selftest.EASY) - 2
    p = promptio.build_prompt(tok, row)
    assert p.target == 0 and p.actions and p.offer_idx == [0]
    with pytest.raises(ValueError):
        promptio.build_prompt(tok, [r for r in selftest.synthetic_rows() if r["arm"] == "sees-0"][0])


@pytest.mark.parametrize("cmd,extra", [
    ("check", []),
    ("patch", ["--layers", "0,1"]),
    ("patch", ["--direction", "noise", "--pair", "swap-wording"]),
    ("steer", ["--layers", "1", "--alphas", "0,1,2", "--n-random", "2"]),
    ("ablate", ["--layers", "1", "--n-random", "2"]),
    ("dla", []),
    ("quantise", []),
])
def test_every_command_runs_on_the_selftest_model(cmd, extra, tmp_path, capsys):
    run_real.main([cmd, "--selftest", "--out", str(tmp_path), "--batch", "4", *extra])
    out = capsys.readouterr().out
    assert out.strip()
    files = list(tmp_path.glob("*.md"))
    assert files and "Limits:" in files[0].read_text(encoding="utf-8")


def test_main_refuses_a_missing_model():
    with pytest.raises(SystemExit):
        run_real.main(["check"])
    with pytest.raises(SystemExit):
        run_real.main(["steer", "--selftest"])


@pytest.mark.skipif(not SAMPLE.exists(), reason="the lead's request sample is not here")
def test_the_real_request_sample_loads_and_pairs_up(tm):
    """No model forward on these (they are about 10,000 tokens each): only rendering, candidates and alignment."""
    _, tok = tm
    rows = promptio.read_requests(str(SAMPLE))
    by = promptio.index_by_moment(rows)
    assert len(rows) == 24
    moment = next(m for m, arms in by.items() if "as-seen" in arms and "sees-0" in arms)
    info = promptio.build_pair(tok, by[moment]["as-seen"][0], by[moment]["sees-0"][0])
    assert info.pair.candidates and len(info.pair.candidates) == len(info.jobs)
    assert info.jobs[info.pair.target] == by[moment]["as-seen"][0]["labels"]["easyId"]
    assert info.mapped_fraction > 0.9, info.mapped_fraction            # only the hidden job's lines differ
    cands, offer_idx, names = promptio.first_move_candidates(tok, by[moment]["as-seen"][0])
    assert offer_idx and names[offer_idx[0]].endswith("offer_on_job")
