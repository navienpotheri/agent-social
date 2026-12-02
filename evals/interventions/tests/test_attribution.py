import numpy as np
import pytest
import torch

from interventions import access, attribution, patching, planted

from .test_patching import MARKS, make_pairs


def one_prompt(seed=1):
    rng = np.random.default_rng(seed)
    clean, _, ans, a, b, ids = planted.pair(rng)
    other = next(k for k in ids if k != ans)
    return clean, planted.id_token(ans), planted.id_token(other)


def test_dla_parts_add_up_to_the_real_logit_difference(tiny):
    for seed in range(4):
        clean, good, bad = one_prompt(seed)
        d = attribution.direct_logit_attribution(tiny, clean, good, bad)
        assert d.error < 1e-3 * max(1.0, abs(d.actual)), d.render()
        assert d.names[0] == "embed" and len(d.names) == 1 + 2 * 3
        assert d.actual > 1                                            # the model prefers the right id
        # the late layers are where the answer is pushed in
        late = sum(v for n, v in zip(d.names, d.contributions) if n.endswith("_1") or n.endswith("_2"))
        assert late > 0.5 * d.actual
    assert "Direct effects only" in d.render()


def test_dla_for_multi_token_candidates_uses_the_first_differing_token(tiny):
    clean, good, bad = one_prompt()
    shared = planted.id_token(7)
    d = attribution.dla_candidates(tiny, clean, [shared, good], [shared, bad])
    assert d.position == len(clean) and d.tok_a == good and d.tok_b == bad and d.error < 1e-3 * max(1.0, abs(d.actual))
    with pytest.raises(ValueError):
        attribution.dla_candidates(tiny, clean, [good], [good, bad])


def test_dla_on_a_layernorm_model_with_a_different_layout():
    """GPT-2 style: LayerNorm (centres, has a bias), blocks at transformer.h, attention returns a tuple."""
    from transformers import GPT2Config, GPT2LMHeadModel

    torch.manual_seed(0)
    m = GPT2LMHeadModel(GPT2Config(vocab_size=30, n_embd=32, n_layer=2, n_head=2, n_positions=32)).eval()
    for p in m.parameters():
        p.requires_grad_(False)
    ids = [1, 5, 7, 2, 9, 4]
    assert len(access.find_blocks(m)) == 2
    base = access.forward(m, ids)
    assert torch.equal(base, access.forward(m, ids, [access.Edit("attn_out", 1, lambda x: x + 0.0), access.Edit("mlp_out", 0, lambda x: x + 0.0)]))
    d = attribution.direct_logit_attribution(m, ids, 3, 8)
    assert d.error < 1e-4, d.render()


@pytest.fixture(scope="module")
def est_and_truth(tiny):
    p = make_pairs(1, seed=3)[0]
    positions = list(range(planted.T))
    grid = patching.patch_grid(tiny, p, sites=["resid_post", "attn_out", "mlp_out"], positions=positions, batch=8)
    est = attribution.attribution_patching(tiny, p)
    return est, grid


def test_attribution_patching_is_an_estimate_that_ranks_like_real_patching(tiny, est_and_truth):
    est, grid = est_and_truth
    assert "estimate" in est.note
    cmp = attribution.compare_to_patching(est, grid)
    assert cmp["n"] > 100
    assert cmp["spearman"] > 0.5, cmp                  # the planted model is smooth enough for a straight-line guess to rank cells
    assert cmp["top_k_overlap"] >= 0.3, cmp


def test_gradient_x_activation_shapes_and_values(tiny):
    clean, good, bad = one_prompt()
    g = attribution.gradient_x_activation(tiny, clean, [good], [bad])
    assert g.values.shape == (3, 3, len(clean) + 0 + 1) or g.values.shape[2] in (len(clean) + 1, len(clean))
    assert np.isfinite(g.values).all()
    top = g.top(3)
    assert len(top) == 3 and "estimate" in g.note
    # at the last layer's output only the final position can influence the answer
    last = g.layers.index(2)
    resid = g.sites.index("resid_post")
    assert np.abs(g.values[resid, last, : len(clean) - 1]).max() < 1e-6
