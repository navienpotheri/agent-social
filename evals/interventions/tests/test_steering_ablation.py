"""Planted-mechanism tests for steering and ablation.

The planted behaviour: the model answers with the id token of the row marked easy. We take one id token X and ask whether it is the answer ("prefers X").
Steering: on prompts where the model does NOT answer X, push along (mean state where it answers X) minus (mean state where it does not), and see whether the
probability of X rises with the push, while random directions of equal length do not. Ablation: on prompts where the model answers X, project that direction out.
"""
import numpy as np
import pytest
import torch

from interventions import access, ablation, planted, steering, verdicts
from interventions.measure import Prompt

X = 0
LAYER = 2


def make(rng, n, answer_is_x):
    out = []
    while len(out) < n:
        ids = rng.permutation(planted.N_IDS)[:planted.N_ROWS].tolist()
        e = int(rng.integers(planted.N_ROWS))
        if answer_is_x and ids[e] != X:
            if X not in ids:
                continue
            e = ids.index(X)
        if not answer_is_x and ids[e] == X:
            continue
        out.append(planted.make_prompt(ids, e))
    return out


@pytest.fixture(scope="module")
def setup(tiny):
    rng = np.random.default_rng(5)
    a, b = make(rng, 40, True), make(rng, 40, False)
    d = steering.difference_of_means(tiny, a, b, layer=LAYER)
    no_x = [Prompt(p, planted.candidates(), X, name="no-x") for p in make(rng, 12, False)]
    has_x = [Prompt(p, planted.candidates(), X, name="has-x") for p in make(rng, 12, True)]
    return d, no_x, has_x


def test_direction_is_the_difference_of_means(tiny, setup):
    d, *_ = setup
    assert d.layer == LAYER and d.n_a == 40 and d.n_b == 40 and d.norm > 0.5 and d.vec.shape == (48,)
    with pytest.raises(ValueError):
        steering.difference_of_means(tiny, [[1, 2]], [[1, 2]], layer=0, position="middle")


def test_zero_push_changes_nothing(tiny, setup):
    d, no_x, _ = setup
    p = no_x[0]
    assert steering.steer_edits(d.vec, 0.0, LAYER, "resid_post", p) == []
    base = access.score_candidates(tiny, p.ids, p.candidates)
    pushed = access.score_candidates(tiny, p.ids, p.candidates, steering.steer_edits(d.vec * 0, 1.0, LAYER, "resid_post", p))
    assert torch.allclose(base, pushed, atol=1e-6)


def test_steering_raises_the_choice_in_dose_response_and_random_directions_do_not(tiny, setup):
    d, no_x, _ = setup
    sw = steering.sweep(tiny, no_x, d, [0, 0.25, 0.5, 1, 2], where="last", n_random=4, seed=0)
    v = sw.verdict
    assert v["verdict"] == "CAUSAL SIGNAL", sw.table()
    means = [float(np.mean(sw.effects["direction"][a]["p_target"])) for a in sw.alphas]
    assert means == sorted(means) and means[-1] > 0.4                              # more push, more choice
    assert all(abs(np.mean(sw.effects[f"random{i}"][2.0]["p_target"])) < 0.15 * means[-1] for i in range(4))   # random pushes of equal length: almost nothing
    assert float(np.mean(sw.effects["flipped"][2.0]["p_target"])) < 0           # the other way lowers it
    assert "tiny planted model" in sw.limits and "Reading: CAUSAL SIGNAL" in sw.table()


def test_a_random_direction_is_not_called_a_causal_signal(tiny, setup):
    d, no_x, _ = setup
    rng = np.random.default_rng(11)
    fake = steering.Direction(torch.tensor(rng.standard_normal(48), dtype=torch.float32) * 0 + torch.randn(48, generator=torch.Generator().manual_seed(3)) * (d.norm / 6.9), LAYER, "resid_post", "last", 0, 0)
    sw = steering.sweep(tiny, no_x, fake, [0, 0.25, 0.5, 1, 2], n_random=4, seed=1)
    assert sw.verdict["verdict"] != "CAUSAL SIGNAL", sw.table()


def test_steering_at_all_positions_is_a_variant(tiny, setup):
    d, no_x, _ = setup
    sw = steering.sweep(tiny, no_x[:8], d, [0, 0.5, 1, 2, 4], where="all", n_random=2, seed=0)
    assert sw.where == "all" and sw.n_prompts == 8


def test_ablating_the_direction_lowers_the_choice_and_random_directions_do_not(tiny, setup):
    d, _, has_x = setup
    for layers in ([LAYER], "all"):
        ab = ablation.ablate_direction(tiny, has_x, d.unit, layers=layers, n_random=4, seed=0)
        assert ab.verdict["verdict"] == "NEEDED", ab.table()
        assert float(np.mean(ab.effect["p_target"])) < -0.3
        assert max(abs(float(np.mean(c["p_target"]))) for c in ab.control_effects) < 0.1
    assert "NO EFFECT FOUND is not a claim" in ab.limits


def test_ablating_nothing_changes_nothing(tiny, setup):
    d, _, has_x = setup
    p = has_x[0]
    base = access.score_candidates(tiny, p.ids, p.candidates)
    # projecting out a direction that the states have no part along (a zero-valued edit via mean ablation with the component's own value)
    _, c = access.forward(tiny, p.ids, record=[("mlp_out", 1)])
    own = c[("mlp_out", 1)][0]
    ed = ablation.mean_ablation_edit(own, "mlp_out", 1)
    out = access.score_candidates(tiny, p.ids, p.candidates, [ed])
    assert torch.allclose(base, out, atol=1e-5)


def test_mean_ablation_of_attention_is_needed_somewhere(tiny, setup):
    """The answer has to move from the marks to the final position by attention: replacing some layer's attention output with its average must hurt."""
    d, _, has_x = setup
    rng = np.random.default_rng(8)
    ref = make(rng, 20, False) + make(rng, 20, True)
    effects = {}
    for layer in range(3):
        ab = ablation.ablate_component_mean(tiny, has_x, ref, "attn_out", layer, mode="position", controls=[l for l in range(3)])
        effects[layer] = float(np.mean(ab.effect["p_target"]))
        assert ab.verdict["verdict"] in ("NEEDED", "NOT SPECIFIC", "NO EFFECT FOUND", "UNCLEAR", "TOO FEW")
    assert min(effects.values()) < -0.3, effects


def test_position_mode_needs_equal_lengths(tiny):
    with pytest.raises(ValueError):
        ablation.mean_state(tiny, [[0, 1, 2], [0, 1]], "mlp_out", 0, mode="position")
