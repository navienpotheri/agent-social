"""Tests of overlap.py on made-up stores whose truth is known. Never a real model."""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import numpy as np

from . import overlap as ov

JOBS = [("a" * 11 + c) * 1 + "0" * 52 for c in "123"]          # three 64-digit ids whose first 12 digits differ
T0 = datetime(2026, 12, 3, 15, 0, 0, tzinfo=timezone.utc)


def make(tmp_path, p, *, agents=20, per_agent=6, cluster=False, tau=1.0, seed=0):
    """A store and a run: every moment draws its job from `p` (independently, or in clusters of four within 5 s that all copy one draw)."""
    rng = np.random.default_rng(seed)
    n = agents * per_agent
    times = np.sort(rng.uniform(0, 600, n))
    chosen = rng.choice(3, size=n, p=p)
    if cluster:
        for s in range(0, n - 3, 4):
            times[s:s + 4] = times[s] + np.array([0, 1, 3, 5])
            chosen[s:s + 4] = chosen[s]
    store, run = tmp_path / "store", tmp_path / "run"
    store.mkdir(), run.mkdir()
    prompts, choices, trace = [], [], []
    for i in range(n):
        agent, tick = f"agent-{i % agents:02d}", i // agents + 1
        lp = np.log(np.array(p)) * tau - 9.0
        short = [j[:12] for j in JOBS]
        prompts.append({"id": f"live:{agent}:{tick}", "agent": agent, "tick": tick, "spans": {f"board_row:{short[0]}": [10, 20], f"board_row:{short[1]}": [20, 30], f"board_row:{short[2]}": [30, 40], f"agenda_line:{short[0]}": [50, 60]}})
        choices.append({"id": f"live:{agent}:{tick}", "candidates": [{"key": f"offer_on_job(job=sha256:{j})", "logprob": float(l), "prob": float(np.exp(l))} for j, l in zip(JOBS, lp)]})
        at = (T0 + timedelta(seconds=int(times[i]))).strftime("%Y-%m-%dT%H:%M:%SZ")
        trace.append({"t": "tool", "tool": "offer_on_job", "agent": agent, "turn": tick, "ok": True, "input": {"job": f"sha256:{JOBS[chosen[i]]}"}, "at": at})
    for name, rows in (("prompts", prompts), ("choices", choices)):
        (store / f"{name}.jsonl").write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    (run / "trace.jsonl").write_text("\n".join(json.dumps(r) for r in trace), encoding="utf-8")
    return store, run


def test_job_key_reads_every_form_of_an_id():
    k = "ab" * 32
    assert ov.job_key(f"sha256:{k.upper()}") == k and ov.job_key(f"offer_on_job(job=sha256:{k})") == k and ov.job_key(k) == k and ov.job_key("DOCKING") is None and ov.job_key(None) is None


def test_moments_join_the_trace_and_the_dropped_are_counted(tmp_path):
    store, run = make(tmp_path, [0.6, 0.3, 0.1], agents=6, per_agent=2)
    rows = [json.loads(x) for x in (store / "choices.jsonl").read_text(encoding="utf-8").split("\n")]
    rows[0]["candidates"] = []                                             # an out-of-memory row has no scores
    (store / "choices.jsonl").write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    ms, dropped = ov.load_moments(store, run)
    assert len(ms) == 11 and dropped == {"fewer than 2 scored jobs": 1}
    assert ms[0]["board"] == [j[:12] for j in JOBS] and ms[0]["agenda"] == [JOBS[0][:12]]


def test_tau_is_recovered_and_layout_features_read_the_page(tmp_path):
    p = np.array([0.6, 0.3, 0.1])
    store, run = make(tmp_path, p, agents=30, per_agent=10, tau=2.0, seed=3)      # scores are 2 * log p; the agents draw from p, so the best temperature is 2
    ms, _ = ov.load_moments(store, run)
    assert 1.6 < ov.fit_tau(ms) < 2.5
    f = ov.features(ms[0])
    assert f[0].tolist() == [1, 0, 1, 0, 1, 0] and f[2].tolist() == [0, 1, 1, 1, 0, 0]       # first-listed on the agenda; last-listed


def test_auc_and_the_block_bootstrap():
    y, s = np.array([1, 1, 0, 0, 0.0]), np.array([0.9, 0.7, 0.8, 0.2, 0.1])
    assert abs(ov.auc(y, s) - 5 / 6) < 1e-12 and ov.auc(np.zeros(3), np.ones(3)) is None
    lo, hi = ov.block_bootstrap(np.arange(5) // 2, lambda ix: ov.auc(y[ix], s[ix]), B=300)
    assert lo is None or lo <= hi


def test_independent_choice_is_in_range_and_copying_inside_a_window_is_above(tmp_path):
    p = [0.5, 0.3, 0.2]
    (tmp_path / "x").mkdir()
    ms, _ = ov.load_moments(*make(tmp_path / "x", p, seed=1))
    alone = ov.read_model(ms, 10.0)
    assert alone["predictors"]["inside"]["status"] == "in range" and alone["collide"] > 10
    (tmp_path / "y").mkdir()
    ms2, _ = ov.load_moments(*make(tmp_path / "y", p, cluster=True, seed=1))
    copied = ov.read_model(ms2, 10.0)
    assert copied["predictors"]["inside"]["status"] == "above"                                  # more same-job pairs than independent choice from the same scores gives
    assert copied["predictors"]["inside"]["expected"] < copied["collide"]
    assert alone["predictors"]["uniform"]["expected"] < alone["predictors"]["inside"]["expected"]   # a sharper preference predicts more pile-up than none
