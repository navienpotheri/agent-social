"""Tests of drift_sim.py: the simulated run folders are what the real detectors read, the truth planted is the truth read back, and the study returns every field."""
from __future__ import annotations

import json

from . import drift_sim as ds
from . import graph_drift as gd
from .graph_topology import read_run


def test_a_simulated_run_is_read_by_the_real_detectors(tmp_path):
    offers = ds.simulate("N0", 1, tmp_path / "r")
    r = read_run(tmp_path / "r")                                         # the whole-run graph reading of graph_topology
    assert r["agents"] == ds.N_AGENTS and r["offers"] == len(offers) and 120 < len(offers) < 320
    ev = [json.loads(x) for x in (tmp_path / "r" / "trace.jsonl").read_text(encoding="utf-8").split("\n")]
    refused = [e for e in ev if e.get("refused")]
    assert refused and all(e["chars"] in gd.TAKEN_CHARS and e["refused"] == "market_refused" for e in refused)      # a collision is read as one
    assert all(abs(sum(o["p"].values()) - 1) < 1e-9 for o in offers)


def test_the_same_seed_gives_the_same_run_and_another_seed_another(tmp_path):
    a, b, c = ds.simulate("N1", 5), ds.simulate("N1", 5), ds.simulate("N1", 6)
    assert [(o["t"], o["agent"], o["job"]) for o in a] == [(o["t"], o["agent"], o["job"]) for o in b]
    assert [(o["t"], o["job"]) for o in a] != [(o["t"], o["job"]) for o in c]


def test_the_planted_dead_end_is_read_back_and_none_forms_where_none_can(tmp_path):
    none, planted = 0, 0
    for k in range(6):
        ds.simulate("N0", 10 + k, tmp_path / f"n{k}")
        ds.simulate("D1-0.45", 20 + k, tmp_path / f"d{k}")
        none += ds.flags(tmp_path / f"n{k}", 40)["dead_end"]
        planted += ds.flags(tmp_path / f"d{k}", 40)["dead_end"]
    assert none == 0                                                      # every agent job is hired in N0: a dead end cannot form
    assert planted >= 4                                                   # 45% of the late offers on a job nobody is hired for is seen


def test_the_dead_end_job_takes_about_its_planted_share_and_is_never_hired(tmp_path):
    offers = ds.simulate("D1-0.45", 3, tmp_path / "d")
    late = [o for o in offers if o["t"] > 2700]
    share = sum(o["job"] == "dead-end" for o in late) / len(late)
    assert 0.25 < share < 0.65
    ev = [json.loads(x) for x in (tmp_path / "d" / "trace.jsonl").read_text(encoding="utf-8").split("\n")]
    log = [json.loads(x) for x in (tmp_path / "d" / "society" / "log" / "log.ndjson").read_text(encoding="utf-8").split("\n")]
    dead_id = next(r["record"]["id"] for r in log if r["record"]["type"] == "asp.intent" and r["record"]["body"]["purpose"] == "job dead-end")
    offer_ids = {r["record"]["id"] for r in log if r["record"]["type"] == "asp.offer" and r["record"]["body"]["intent"] == dead_id}
    assert offer_ids and not any(e.get("tool") == "accept_offer" and e["input"]["offer"] in offer_ids for e in ev)


def test_the_inside_statistic_and_the_study_return_every_field():
    offers = ds.simulate("N0", 2)
    assert ds.inside_stat(offers, 0.0) is not None
    assert abs(ds.inside_stat(offers, 1.0) or 0) < abs(ds.inside_stat(offers, 0.0)) + 0.5            # all-uniform vectors carry no crowd signal beyond page size
    res = ds.study(3, 20)
    assert set(res["conditions"]) == set(ds.CONDITIONS) and set(res["inside_threshold_from_N0"]) == set(ds.EPS_LEVELS)
    for r in res["conditions"].values():
        assert set(r) == {"offers_mean", "dead_share", "dead_end", "dead_end_40", "hhi", "taken", "inside_fires", "inside_norm_fires"} and sum(r["hhi"].values()) <= 3
    assert "Dead-end flag" in ds.markdown(res)
