import numpy as np
import pytest
from safetensors.numpy import save_file

from .lens import LensWeights, load_lens_weights, rank_and_prob, run_lens, targets_from_tokenizer
from .store_api import MemoryStore, three_in_a_row

V, D = 40, 16


def make(plant_from=3, n=60, n_layers=6, seed=0, strength=6.0):
    rng = np.random.default_rng(seed)
    W = rng.normal(size=(V, D)).astype(np.float32)
    lens = LensWeights(unembed=W, norm_weight=np.ones(D, np.float32), norm_type="rms")
    s = MemoryStore(model={"n_layers": n_layers, "d_model": D, "vocab_size": V})
    targets = {}
    for i in range(n):
        pid = f"p{i}"
        tok = int(rng.integers(0, V))
        s.add_prompt(pid, {"moment": f"m{i % 10}", "labels": {"chosen_job": f"job{tok}"}})
        targets[pid] = tok
        for L in range(n_layers):
            v = rng.normal(size=D)
            if L >= plant_from:
                v = v + strength * W[tok] / np.linalg.norm(W[tok])
            s.set_state("resid_post", L, pid, v)
    return s, lens, targets


def test_planted_token_found_from_its_layer():
    s, lens, t = make()
    r = run_lens(s, lens, t, n_control=20)
    assert r.verdict == "FOUND" and r.first_layer == 3
    assert r.rows[0]["top1"] < 0.2 and r.rows[5]["top1"] > 0.8
    assert r.median_first_top1_layer is not None and r.median_first_top1_layer >= 3
    assert "PRESENT" in r.markdown()


def test_noise_is_silent():
    for seed in (1, 2):
        s, lens, t = make(plant_from=99, seed=seed)
        r = run_lens(s, lens, t, n_control=20)
        assert r.verdict == "NOT FOUND", r.rows
        assert r.median_first_top1_layer is None or r.median_first_top1_layer >= 0


def test_too_few():
    s, lens, t = make(n=10)
    assert run_lens(s, lens, t).verdict == "TOO FEW"


def test_rank_and_prob():
    lg = np.array([[1.0, 3.0, 2.0], [0.0, 0.0, 5.0]])
    rk, pr = rank_and_prob(lg, np.array([2, 2]))
    assert list(rk) == [2, 1] and pr[1] > 0.98 and pr[0] == pytest.approx(np.exp(2) / np.exp(lg[0]).sum())


def test_norms_match_manual():
    rng = np.random.default_rng(0)
    x = rng.normal(size=(3, D)).astype(np.float32)
    w = rng.normal(size=D).astype(np.float32)
    rms = LensWeights(unembed=np.eye(D, dtype=np.float32), norm_weight=w, norm_type="rms", eps=1e-6)
    np.testing.assert_allclose(rms.apply_norm(x), x / np.sqrt((x ** 2).mean(-1, keepdims=True) + 1e-6) * w, rtol=1e-5)
    ln = LensWeights(unembed=np.eye(D, dtype=np.float32), norm_weight=w, norm_bias=w * 0.5, norm_type="layer", eps=1e-5)
    xc = x - x.mean(-1, keepdims=True)
    np.testing.assert_allclose(ln.apply_norm(x), xc / np.sqrt((xc ** 2).mean(-1, keepdims=True) + 1e-5) * w + w * 0.5, rtol=1e-4)


def test_load_from_safetensors_and_tokenizer(tmp_path):
    rng = np.random.default_rng(0)
    save_file({"model.norm.weight": np.ones(D, np.float32), "lm_head.weight": rng.normal(size=(V, D)).astype(np.float32),
               "model.layers.0.mlp.up_proj.weight": np.zeros((4, 4), np.float32)}, str(tmp_path / "model.safetensors"))
    lw = load_lens_weights(tmp_path)
    assert lw.unembed.shape == (V, D) and lw.norm_type == "rms"
    s, _, _ = make(n=5)
    t = targets_from_tokenizer(s, lambda text: [int(text[3:]), 99])
    assert len(t) == 5 and all(isinstance(v, int) for v in t.values())


def test_three_in_a_row():
    assert three_in_a_row([False, True, True, True]) == 1
    assert three_in_a_row([True, True, False, True, True]) is None
    assert three_in_a_row([True, True]) == 0 and three_in_a_row([True, False]) is None and three_in_a_row([]) is None
