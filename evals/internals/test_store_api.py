import numpy as np
import pytest

from .store_api import ActivationStore, DirStore, MemoryStore, PRESENT_NOT_USED, group_of, save_store, select, verdict_compare, wilson


def make():
    rng = np.random.default_rng(0)
    pids = [f"p{i}" for i in range(6)]
    metas = [{"arm": "as-seen" if i < 3 else "sees-0", "moment": f"m{i % 3}", "labels": {"easy": i % 2}} for i in range(6)]
    return MemoryStore.from_arrays(pids, {0: rng.normal(size=(6, 4)), 3: rng.normal(size=(6, 4))}, metas), pids


def test_protocol_and_shapes():
    s, pids = make()
    assert isinstance(s, ActivationStore)
    assert s.kinds() == ["resid_post"] and s.layers("resid_post") == [0, 3] and s.positions("resid_post") == ["last"]
    assert s.get("resid_post", 0, "p1").shape == (4,) and s.get("resid_post", 0, "p1").dtype == np.float32
    assert s.matrix("resid_post", 3, pids[:4]).shape == (4, 4)
    assert s.choice("p0") is None and s.meta("p2")["id"] == "p2"


def test_select_and_group():
    s, _ = make()
    assert select(s, arm="sees-0") == ["p3", "p4", "p5"]
    assert group_of(s.meta("p4")) == "m1"


def test_dir_roundtrip(tmp_path):
    s, pids = make()
    save_store(s, tmp_path / "st")
    d = DirStore(tmp_path / "st")
    assert d.layers("resid_post") == [0, 3] and d.prompt_ids() == pids
    np.testing.assert_allclose(d.matrix("resid_post", 3, pids), s.matrix("resid_post", 3, pids))
    assert isinstance(d, ActivationStore)


def test_wilson_and_compare():
    lo, hi = wilson(20, 20)
    assert 0.83 < lo < 0.85 and hi == 1.0
    assert wilson(0, 0) == (0.0, 1.0)
    assert verdict_compare(20, 25, 1, 25) == "SAME"
    assert verdict_compare(1, 25, 0, 25) == "DIFFERENT"
    assert verdict_compare(15, 25, 8, 25) == "UNCLEAR"


def test_limits_sentence_present():
    assert "PRESENT" in PRESENT_NOT_USED and "USES" in PRESENT_NOT_USED


def test_open_store_dispatch(tmp_path, monkeypatch):
    import sys
    import types
    from .store_api import open_store
    s, pids = make()
    save_store(s, tmp_path / "mine")
    assert isinstance(open_store(tmp_path / "mine"), DirStore)
    with pytest.raises(FileNotFoundError):
        open_store(tmp_path / "empty")
    cap = tmp_path / "cap"
    cap.mkdir()
    (cap / "manifest.json").write_text("{}")
    monkeypatch.delitem(sys.modules, "evals.activations.store", raising=False)      # an earlier test may have imported it; the parent set to None does not stop a child already loaded
    monkeypatch.setitem(sys.modules, "evals.activations", None)           # not importable: a clear message, not a crash deep inside
    with pytest.raises(ImportError, match="capture tool"):
        open_store(cap)
    fake = types.ModuleType("evals.activations.store")
    fake.Store = lambda path: ("capture-reader", path)
    monkeypatch.setitem(sys.modules, "evals.activations", types.ModuleType("evals.activations"))
    monkeypatch.setitem(sys.modules, "evals.activations.store", fake)
    assert open_store(cap)[0] == "capture-reader"
