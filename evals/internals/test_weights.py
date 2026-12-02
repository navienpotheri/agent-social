import json

import numpy as np
import pytest
from safetensors.numpy import save_file

from .weights import Checkpoint, compare, layer_of, main, markdown, norms, spectra, spectrum, unembedding


def tiny(path, seed=0, scale=1.0, shards=1):
    rng = np.random.default_rng(seed)
    t = {}
    for L in range(3):
        t[f"model.layers.{L}.self_attn.q_proj.weight"] = (scale * rng.normal(size=(16, 16))).astype(np.float32)
        t[f"model.layers.{L}.mlp.up_proj.weight"] = (scale * rng.normal(size=(24, 16))).astype(np.float32)
    t["model.norm.weight"] = np.ones(16, np.float32)
    t["lm_head.weight"] = rng.normal(size=(50, 16)).astype(np.float32)
    path.mkdir(parents=True, exist_ok=True)
    if shards == 1:
        save_file(t, str(path / "model.safetensors"))
    else:
        names = sorted(t)
        wm = {}
        for i in range(shards):
            part = {n: t[n] for n in names[i::shards]}
            fn = f"model-{i + 1:05d}-of-{shards:05d}.safetensors"
            save_file(part, str(path / fn))
            wm.update({n: fn for n in part})
        (path / "model.safetensors.index.json").write_text(json.dumps({"weight_map": wm}))
    return t


def test_layer_of():
    assert layer_of("model.layers.12.mlp.up_proj.weight") == 12 and layer_of("lm_head.weight") is None and layer_of("transformer.h.3.attn.c_attn.weight") == 3


def test_norms_sharded_equals_single(tmp_path):
    t = tiny(tmp_path / "one")
    tiny(tmp_path / "many", shards=3)
    a, b = norms(Checkpoint(tmp_path / "one")), norms(Checkpoint(tmp_path / "many"))
    assert a["layers"].keys() == b["layers"].keys() == {0, 1, 2}
    for L in a["layers"]:
        want = np.sqrt(sum(np.sum(v.astype(np.float64) ** 2) for k, v in t.items() if f".layers.{L}." in k))
        assert a["layers"][L] == pytest.approx(want, rel=1e-6) and b["layers"][L] == pytest.approx(want, rel=1e-6)


def test_spectrum_planted_rank():
    rng = np.random.default_rng(0)
    u, v = rng.normal(size=(60, 3)), rng.normal(size=(3, 40))
    low = u @ v                                            # rank 3
    full = rng.normal(size=(60, 40))
    s_low, s_full = spectrum(low, k=10), spectrum(full, k=10)
    assert s_low["effective_rank_topk"] < 3.5 and s_full["effective_rank_topk"] > 8
    assert s_low["stable_rank"] < 3.0 and s_full["stable_rank"] > 5
    d = np.diag([5.0, 3.0, 1.0] + [0.0] * 5).astype(np.float32)          # exact answer for a diagonal matrix
    assert spectrum(d, k=3)["sigma1"] == pytest.approx(5.0, rel=1e-3)
    assert spectrum(d, k=3)["stable_rank"] == pytest.approx(35 / 25, rel=1e-3)


def test_spectra_picks_layer_matrices(tmp_path):
    tiny(tmp_path / "c")
    sp = spectra(Checkpoint(tmp_path / "c"), k=4)
    assert len(sp) == 6 and all(s["layer"] is not None for s in sp)


def test_compare_task_vectors(tmp_path):
    base = tiny(tmp_path / "base", seed=0)
    rng = np.random.default_rng(9)
    shared = {k: rng.normal(size=v.shape).astype(np.float32) for k, v in base.items()}
    for name, own in (("a", 1), ("b", 2)):
        r2 = np.random.default_rng(own)
        t = {k: (v + 0.5 * shared[k] + 0.05 * r2.normal(size=v.shape)).astype(np.float32) for k, v in base.items()}
        (tmp_path / name).mkdir()
        save_file(t, str(tmp_path / name / "model.safetensors"))
    c = compare(Checkpoint(tmp_path / "a"), Checkpoint(tmp_path / "b"), Checkpoint(tmp_path / "base"))
    tc = [r["task_cosine"] for r in c["tensors"]]
    assert min(tc) > 0.95                               # the planted shared task vector shows
    same = compare(Checkpoint(tmp_path / "base"), Checkpoint(tmp_path / "base"))
    assert all(r["norm_diff"] == 0 and r["cosine"] == pytest.approx(1) for r in same["tensors"])
    assert set(c["layers"]) == {0, 1, 2}


def test_unembedding_neighbours(tmp_path):
    rng = np.random.default_rng(0)
    W = rng.normal(size=(100, 16)).astype(np.float32)
    W[7] = W[3] + 0.01 * rng.normal(size=16)          # token 7 is almost token 3
    (tmp_path / "u").mkdir()
    save_file({"lm_head.weight": W}, str(tmp_path / "u" / "model.safetensors"))
    u = unembedding(Checkpoint(tmp_path / "u"), [3, 7, 20], k=3, chunk=32)       # chunking exercised
    assert u["neighbours"][3][0][0] == 7 and u["neighbours"][7][0][0] == 3
    assert u["pairwise_cosine"][0][1] > 0.99 and abs(u["pairwise_cosine"][0][2]) < 0.9
    assert all(j != 3 for j, _ in u["neighbours"][3])


def test_markdown_and_cli(tmp_path):
    tiny(tmp_path / "c")
    md = markdown(Checkpoint(tmp_path / "c"), k=4, tokens=[1, 2])
    assert "No claim is made" not in md and "Nothing here says what any of them means" in md and "Unembedding" in md
    out = tmp_path / "w.md"
    assert main(["--ckpt", str(tmp_path / "c"), "--tokens", "1,2", "-k", "4", "--out", str(out)]) == 0 and out.exists()
    with pytest.raises(FileNotFoundError):
        Checkpoint(tmp_path / "empty_nothing")
