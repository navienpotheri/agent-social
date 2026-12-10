"""Tests for store.py: write, read back through the protocol, resume, extras."""
import json
import os

import numpy as np
import pytest

from .store import Store, StoreWriter

MODEL = {"hf_id": "tiny/test", "revision": "abc", "dtype": "float32", "arch": "decoder", "n_layers": 3, "d_model": 4, "vocab_size": 10}
KINDS = {"resid_post": {"layers": [0, 2], "positions": ["last", "decision"], "dtype": "float16"}, "mlp_out": {"layers": [1], "positions": ["last"], "dtype": "float32"}}


def row(i):
    return {"id": f"p{i}", "source": "battery", "arm": "as-seen", "moment": "m1", "sample": i, "agent": None, "tick": None, "n_tokens": 10 + i, "text_sha256": "0" * 64,
            "positions": {"last": 9 + i, "decision": 9 + i}, "spans": {"agenda": [1, 3]}, "labels": {"chosen_job": None, "offered": False, "easy": None}, "attention_spans": ["agenda"]}


def tensors(i):
    rng = np.random.default_rng(i)
    return {("resid_post", 0): rng.normal(size=(2, 4)), ("resid_post", 2): rng.normal(size=(2, 4)), ("mlp_out", 1): rng.normal(size=(1, 4))}


def make(path, n=3, **kw):
    w = StoreWriter(str(path), MODEL, KINDS, extra={"attention": {"layers": [1], "per_head": False}, "router": {"layers": [2], "positions": ["last"]}}, **kw)
    for i in range(n):
        w.add(row(i), tensors(i), choice={"candidates": [{"key": "k", "logprob": -1.0, "prob": 0.37}], "none_prob": 0.63, "top": "k", "entropy": 0.0, "first_tool": {"t": 0.9}} if i != 1 else None,
              attention={1: np.full((1, 1), 0.1 * i, dtype=np.float32)}, router={2: (np.array([[1, 3]]), np.array([[0.6, 0.4]]))})
    return w


def test_round_trip_through_the_protocol(tmp_path):
    w = make(tmp_path / "s")
    man = w.finalize()
    assert man["schema"] == "asp-activations/0" and man["n_prompts"] == 3 and man["tool"]["name"] and man["model"]["hf_id"] == "tiny/test"
    s = Store(str(tmp_path / "s"))
    assert s.prompt_ids() == ["p0", "p1", "p2"] and s.kinds() == ["resid_post", "mlp_out"] and s.layers("resid_post") == [0, 2] and s.positions("resid_post") == ["last", "decision"]
    assert s.meta("p1")["n_tokens"] == 11 and s.model["d_model"] == 4
    exp = tensors(2)[("resid_post", 2)].astype(np.float16).astype(np.float32)
    got = s.get("resid_post", 2, "p2", "decision")
    assert got.dtype == np.float32 and got.shape == (4,) and np.array_equal(got, exp[1])
    assert np.array_equal(s.get("resid_post", 2, "p2"), exp[0])
    m = s.matrix("resid_post", 0, ["p2", "p0"])
    assert m.shape == (2, 4) and np.array_equal(m[1], tensors(0)[("resid_post", 0)].astype(np.float16).astype(np.float32)[0])
    assert s.get("mlp_out", 1, "p0").dtype == np.float32
    assert np.array_equal(s.get("mlp_out", 1, "p0"), tensors(0)[("mlp_out", 1)][0].astype(np.float32))
    assert s.choice("p0")["top"] == "k" and s.choice("p1") is None
    names, att = s.attention("p2", 1)
    assert names == ["agenda"] and att.shape == (1, 1) and abs(float(att[0, 0]) - 0.2) < 1e-6
    ids, wts = s.router("p0", 2)
    assert ids.tolist() == [[1, 3]] and np.allclose(wts, [[0.6, 0.4]])
    assert s.attention("p0", 0) is None and s.router_layers() == [2] and s.attention_layers() == [1]
    s.close()


def test_resume_skips_what_is_done_and_keeps_order(tmp_path):
    p = tmp_path / "s"
    w = make(p, n=2)                                 # "interrupted": two prompts done, no finalize
    assert w.done_ids() == {"p0", "p1"}
    assert not os.path.exists(p / "manifest.json")
    w2 = StoreWriter(str(p), MODEL, KINDS, extra={"attention": {"layers": [1], "per_head": False}, "router": {"layers": [2], "positions": ["last"]}}, resume=True)
    assert w2.done_ids() == {"p0", "p1"}
    w2.add(row(2), tensors(2), attention={1: np.zeros((1, 1))}, router={2: (np.array([[0, 1]]), np.array([[0.5, 0.5]]))})
    w2.finalize()
    s = Store(str(p))
    assert s.prompt_ids() == ["p0", "p1", "p2"]
    # resuming again after finalize and adding a fourth prompt keeps the first three
    w3 = StoreWriter(str(p), MODEL, KINDS, extra={"attention": {"layers": [1], "per_head": False}, "router": {"layers": [2], "positions": ["last"]}}, resume=True)
    w3.add(row(3), tensors(3), attention={1: np.zeros((1, 1))}, router={2: (np.array([[0, 1]]), np.array([[0.5, 0.5]]))})
    w3.finalize()
    assert Store(str(p)).prompt_ids() == ["p0", "p1", "p2", "p3"]


def test_an_unfinished_prompt_is_not_counted_done(tmp_path):
    p = tmp_path / "s"
    w = make(p, n=2)
    for fn in os.listdir(p / "_partial"):
        if fn.startswith("p1") and fn.endswith(".json"):
            os.remove(p / "_partial" / fn)           # the row file is written last: without it the prompt is not done
    assert w.done_ids() == {"p0"}


def test_refuses_to_overwrite_a_finished_store_and_to_read_another_schema(tmp_path):
    p = tmp_path / "s"
    make(p).finalize()
    with pytest.raises(FileExistsError):
        StoreWriter(str(p), MODEL, KINDS)
    man = json.load(open(p / "manifest.json"))
    man["schema"] = "other/9"
    json.dump(man, open(p / "manifest.json", "w"))
    with pytest.raises(ValueError, match="unsupported store schema"):
        Store(str(p))


def test_values_beyond_float16_are_clipped_and_counted(tmp_path):
    w = StoreWriter(str(tmp_path / "s"), MODEL, {"resid_post": {"layers": [0], "positions": ["last"], "dtype": "float16"}})
    w.add(row(0), {("resid_post", 0): np.array([[1e6, -1e6, 1.0, 2.0]])})
    man = w.finalize()
    assert man["n_values_clipped_to_float16_range"] == 2
    v = Store(str(tmp_path / "s")).get("resid_post", 0, "p0")
    assert np.isfinite(v).all() and v[2] == 1.0


def test_drop_partials(tmp_path):
    w = make(tmp_path / "s")
    w.finalize(drop_partials=True)
    assert not os.path.exists(tmp_path / "s" / "_partial") and Store(str(tmp_path / "s")).prompt_ids()
