import json

import numpy as np
from safetensors.numpy import save_file

from .report import build_report, main
from .store_api import save_store
from .synth import market_store
from .test_graph_topology import crowd, spread


def test_report_with_everything_it_can_get(tmp_path):
    st = market_store(n_moments=20, samples=2, d=24, n_layers=4, plant_from=2, strength=6.0, arm_shift=6.0, seed=2)
    save_store(st, tmp_path / "store")
    cohort = tmp_path / "runs" / "cohort"
    sw = {"command": [], "switches": {}}
    for i in range(3):
        crowd(cohort, f"cohort-t{i}", study=sw)
        spread(cohort, f"cohort-s{i}", study={"command": ["--arrivals", "staggered:1@10"], "switches": {}})
    (tmp_path / "samples.jsonl").write_text("\n".join(json.dumps(r) for r in [{"arm": "as-seen", "said": "quick job"}, {"arm": "sees-0", "said": "I will read first"}]), encoding="utf8")
    ck = tmp_path / "ck"
    ck.mkdir()
    save_file({"model.layers.0.mlp.up_proj.weight": np.eye(8, dtype=np.float32)}, str(ck / "model.safetensors"))
    out = tmp_path / "report.md"
    assert main(["--store", str(tmp_path / "store"), "--runs", str(tmp_path / "runs"), "--samples", str(tmp_path), "--weights", str(ck), "--quick", "--out", str(out)]) == 0
    md = out.read_text(encoding="utf8")
    assert "| Adapter | Question | Verdict | Where | Rule |" in md
    for needle in ("probes", "similarity D1", "topology", "graph G1", "reasons", "weights", "PRESENT", "not the cause"):
        assert needle in md, needle
    assert "**ERROR**" not in md
    # the adapters that were given no input are said not to have run, never given a result
    assert "**not run**" in md and "--lens-weights" in md and "--other-store" in md


def test_report_with_nothing_runs_nothing():
    md = build_report()
    assert md.count("**not run**") >= 4 and "**ERROR**" not in md
    assert "**FOUND**" not in md and "**DIFFERENT**" not in md


def test_a_failing_adapter_is_reported_not_hidden(tmp_path, monkeypatch):
    from . import probes
    monkeypatch.setattr(probes, "run_all", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("planted failure")))
    st = market_store(n_moments=6, samples=2, d=8, n_layers=2)
    md = build_report(store=st, quick=True)
    assert "**ERROR**" in md and "planted failure" in md
    assert "not run" in build_report(runs=[str(tmp_path / "nothing")])
