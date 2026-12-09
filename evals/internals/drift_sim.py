"""Planted drift in simulated runs: does the drift reading fire, and how often when there is none? (register row CS13; rules and predictions: baselines/inside-and-drift-2026-12-10.md)

A SIMULATOR I WROTE. It makes run folders in the shape the real detectors read (`trace.jsonl`, `society/log/log.ndjson`), with a truth known in advance, and then runs the real `graph_drift` code on them.
Its false-alarm rates belong to the simulator, not to the society; a real rate needs repeated real runs with no drift. The constants below are fixed before the first run and are not tuned to a result.

    python -m evals.internals.drift_sim --runs 100 --out report.md [--json numbers.json]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

from . import graph_drift as gd

T_END, N_AGENTS, EXPECTED_OFFERS = 3600.0, 100, 200
N_HOUSE, N_AGENT_JOBS = 40, 40
TAU_RATE, BURST = 300.0, 1.5            # offers arrive at rate r0 * (1 + BURST * exp(-t / TAU_RATE))
AGENDA_PULL, GAMMA = 4.0, 1.5           # the two jobs the agenda lists first are pulled 5 times harder at the start, fading; weights are raised to GAMMA
HIRE_DELAY, DEAD_SHARE, DEAD_START = 120.0, 0.30, 900.0
LAG_MAX = 8.0                           # an agent's page is up to this many seconds old: a job taken in the last few seconds still shows as open (this is how two agents collide)
DEAD_SHARE_BAR = 0.20                   # the dead-end flag: the late third's top job is an agent's, nobody was hired for it, and it took at least this share of that third's offers
T0 = datetime(2026, 12, 3, 15, 0, 0, tzinfo=timezone.utc)
CONDITIONS: dict[str, dict] = {
    "N0": {},                                              # no dead end can form: every agent job is hired
    "N1": {"dead": DEAD_SHARE},                            # a dead end can form by chance: 30% of agent jobs are never hired
    "D1-0.10": {"dead": DEAD_SHARE, "lam": 0.10}, "D1-0.25": {"dead": DEAD_SHARE, "lam": 0.25}, "D1-0.45": {"dead": DEAD_SHARE, "lam": 0.45},   # a planted dead end
    "C-up": {"gamma": (1.0, 2.0)}, "C-down": {"gamma": (2.0, 1.0)},                                                                           # planted change in how crowded choices are
}
EPS_LEVELS = (0.0, 0.5, 0.8)


def _id(name: str) -> str:
    return "sha256:" + hashlib.sha256(name.encode()).hexdigest()


def _iso(t: float) -> str:
    return (T0 + timedelta(seconds=int(t))).strftime("%Y-%m-%dT%H:%M:%SZ")


def simulate(cond: str, seed: int, run_dir: Path | None = None) -> list[dict]:
    """One run of `cond`. Returns every offer as {t, agent, job, ok, p: {job: the true probability of choosing it on that agent's page}}; writes the run folder when `run_dir` is given."""
    spec, rng = CONDITIONS[cond], np.random.default_rng(seed)
    r0 = EXPECTED_OFFERS / (T_END + BURST * TAU_RATE)
    times, t = [], 0.0
    while True:
        t += rng.exponential(1 / (r0 * (1 + BURST)))
        if t >= T_END:
            break
        if rng.random() < (1 + BURST * np.exp(-t / TAU_RATE)) / (1 + BURST):
            times.append(t)
    attract = lambda: float(np.exp(0.5 * rng.standard_normal()))
    jobs: dict[str, dict] = {f"h{i:02d}": {"posted": 0.0, "by": None, "b": attract(), "dead": False, "closed": None, "offers": 0} for i in range(N_HOUSE)}
    for i in range(N_AGENT_JOBS):
        jobs[f"a{i:02d}"] = {"posted": float(rng.uniform(0, 3000)), "by": int(rng.integers(N_AGENTS)), "b": attract(), "dead": bool(rng.random() < spec.get("dead", 0.0)), "closed": None, "offers": 0}
    if "lam" in spec:
        jobs["dead-end"] = {"posted": DEAD_START, "by": int(rng.integers(N_AGENTS)), "b": 1.0, "dead": True, "closed": None, "offers": 0}
    g0, g1 = spec.get("gamma", (GAMMA, GAMMA))
    offers, tools, log, hires, mine, turns = [], [], [], [], {a: set() for a in range(N_AGENTS)}, {a: 0 for a in range(N_AGENTS)}
    for k, t in enumerate(times):
        for h in [h for h in hires if h["at"] <= t and not h["done"]]:            # hires due before this offer: the poster accepts
            h["done"], jobs[h["job"]]["closed"] = True, h["at"]
            tools.append({"t": "tool", "agent": f"agent-{jobs[h['job']]['by']:02d}", "turn": 0, "tool": "accept_offer", "ok": True, "input": {"offer": h["offer"]}, "at": _iso(h["at"]), "_s": h["at"]})
            log.append({"record": {"id": f"contract-{h['offer']}", "type": "asp.contract", "issuer": "did:house", "body": {"basis": {"offer": h["offer"]}}}, "appendedAt": _iso(h["at"]), "_s": h["at"]})
        a, lag = int(rng.integers(N_AGENTS)), float(rng.uniform(0, LAG_MAX))
        seen = [j for j, v in jobs.items() if v["posted"] <= t and (v["closed"] is None or v["closed"] > t - lag) and j not in mine[a]]
        if not seen:
            continue
        gamma = g0 + (g1 - g0) * t / T_END
        w = {j: (jobs[j]["b"] * (1 + AGENDA_PULL * np.exp(-t / TAU_RATE) if j in ("h00", "h01") else 1.0)) ** gamma for j in seen if j != "dead-end"}
        tot = sum(w.values())
        p = {j: v / tot for j, v in w.items()}
        if "dead-end" in seen:
            q = spec["lam"] * max(0.0, (t - DEAD_START) / (T_END - DEAD_START))
            p = {j: (1 - q) * v for j, v in p.items()} | {"dead-end": q}
        js = list(p)
        job = js[int(rng.choice(len(js), p=np.array([p[j] for j in js]) / sum(p.values())))]
        v, mine[a], turns[a] = jobs[job], mine[a] | {job}, turns[a] + 1
        taken = v["closed"] is not None and v["closed"] <= t
        ev = {"t": "tool", "agent": f"agent-{a:02d}", "turn": turns[a], "tool": "offer_on_job", "ok": not taken, "input": {"job": _id(job)}, "at": _iso(t), "_s": t}
        if taken:
            ev |= {"refused": "market_refused", "chars": 120}
        else:
            oid = f"offer-{k}"
            ev["input"]["offer"] = oid
            log.append({"record": {"id": oid, "type": "asp.offer", "issuer": f"did:agent:{a}", "body": {"intent": _id(job)}}, "appendedAt": _iso(t), "_s": t})
            v["offers"] += 1
            if v["by"] is None:
                v["closed"] = t                                                      # a house job is won at its first offer
            elif not v["dead"] and v["offers"] == 1:
                hires.append({"job": job, "offer": oid, "at": t + HIRE_DELAY, "done": False})
        tools.append(ev)
        offers.append({"t": t, "agent": f"agent-{a:02d}", "job": job, "ok": not taken, "p": p})
    if run_dir is not None:
        run_dir.mkdir(parents=True, exist_ok=True)
        (run_dir / "society" / "log").mkdir(parents=True, exist_ok=True)
        intents = [{"record": {"id": _id(j), "type": "asp.intent", "issuer": "did:house" if v["by"] is None else f"did:agent:{v['by']}", "body": {"purpose": f"job {j}"}}, "appendedAt": _iso(v["posted"]), "_s": v["posted"]} for j, v in jobs.items()]
        recs = sorted(intents + log, key=lambda r: r["_s"])
        head = [{"t": "agent", "agent": f"agent-{a:02d}", "did": f"did:agent:{a}"} for a in range(N_AGENTS)]
        strip = lambda r: {k: v for k, v in r.items() if k != "_s"}
        (run_dir / "trace.jsonl").write_text("\n".join(json.dumps(strip(e)) for e in head + sorted(tools, key=lambda e: e["_s"])), encoding="utf-8")
        (run_dir / "society" / "log" / "log.ndjson").write_text("\n".join(json.dumps(strip(r)) for r in recs), encoding="utf-8")
    return offers


def flags(run_dir: Path, draws: int = 200) -> dict:
    """The drift reading of the real code on one run folder."""
    events = gd._lines(run_dir / "trace.jsonl")
    ot = gd.over_time(run_dir, [e for e in events if e.get("t") == "tool"], draws)
    late, n_late = gd.sinks(run_dir, events)[2], ot["parts"][2]["offers"]
    share = late["top_job_offers"] / n_late if late["top_job_by"] == "agent" and late["top_job_hired"] is False and n_late else 0.0     # the unhired agent job's share of the late third's offers
    dead = bool(share >= DEAD_SHARE_BAR)
    return {"dead_end": dead, "dead_share": share, "hhi": ot["hhi_over_null_moves"], "taken": ot["taken_share_moves"]}


def inside_stat(offers: list[dict], eps: float, window: float = 10.0, normalise: bool = False) -> float | None:
    """The inside's crowd overlap, late third minus early third: the mean over pairs of different agents within `window` seconds of the overlap of what the inside says each would choose,
    where the inside says (1 - eps) of the true probabilities plus eps of uniform over the jobs on that agent's page. `normalise` (added AFTER the first run showed that the raw overlap tracks how many jobs are open, not drift):
    each pair's overlap is divided by the overlap that uniform choice on the same two pages would give."""
    mix = [{k: (1 - eps) * v + eps / len(o["p"]) for k, v in o["p"].items()} for o in offers]

    def mean(rng: range) -> float | None:
        vals = []
        for i in rng:
            for j in range(i + 1, rng.stop):
                if offers[j]["t"] - offers[i]["t"] > window:
                    break
                if offers[i]["agent"] != offers[j]["agent"]:
                    o = sum(v * mix[j].get(k, 0.0) for k, v in mix[i].items())
                    if normalise:
                        uni = sum(1 for k in mix[i] if k in mix[j]) / (len(mix[i]) * len(mix[j]))
                        if uni == 0:
                            continue
                        o /= uni
                    vals.append(o)
        return sum(vals) / len(vals) if vals else None
    parts = gd.thirds(len(offers))
    a, b = mean(parts[0]), mean(parts[2])
    return None if a is None or b is None else b - a


def _auc(pos, neg) -> float:
    """The chance that a run of `pos` has a larger value than a run of `neg` (ties half)."""
    a, b = np.asarray(pos, float)[:, None], np.asarray(neg, float)[None, :]
    return float((a > b).mean() + 0.5 * (a == b).mean())


def study(n: int = 100, draws: int = 200, seed: int = 20261210) -> dict:
    raw: dict[str, list[dict]] = {}
    with tempfile.TemporaryDirectory() as tmp:
        for ci, cond in enumerate(CONDITIONS):
            raw[cond] = []
            for k in range(n):
                d = Path(tmp) / f"{cond}-{k}"
                offers = simulate(cond, seed + 100_000 * ci + k, d)
                f = flags(d, draws)
                f["offers"] = len(offers)
                f["inside"] = {e: inside_stat(offers, e) for e in EPS_LEVELS}
                f["inside_norm"] = {e: inside_stat(offers, e, normalise=True) for e in EPS_LEVELS}
                raw[cond].append(f)
    cut = {e: float(np.percentile([r["inside"][e] for r in raw["N0"] if r["inside"][e] is not None], 95)) for e in EPS_LEVELS}
    cut_n = {e: float(np.percentile([r["inside_norm"][e] for r in raw["N0"] if r["inside_norm"][e] is not None], 95)) for e in EPS_LEVELS}
    res: dict = {"runs": n, "draws": draws, "inside_threshold_from_N0": cut, "inside_norm_threshold_from_N0": cut_n, "conditions": {}}
    n1 = [r["dead_share"] for r in raw["N1"]]
    for cond, rows in raw.items():
        sh = np.array([r["dead_share"] for r in rows])
        res["conditions"][cond] = {
            "dead_share": {"mean": float(sh.mean()), "p95": float(np.percentile(sh, 95)), "max": float(sh.max()), "auc_vs_N1": _auc(sh, n1)},       # added after seeing the first run
            "offers_mean": float(np.mean([r["offers"] for r in rows])), "dead_end": int(sum(r["dead_end"] for r in rows)), "dead_end_40": int(sum(r["dead_share"] >= 0.40 for r in rows)),   # added after seeing the first run: the real runs' dead end took 41 to 47%
            
            "hhi": {m: sum(r["hhi"] == m for r in rows) for m in ("up", "flat", "down")}, "taken": {m: sum(r["taken"] == m for r in rows) for m in ("up", "flat", "down")},
            "inside_fires": {str(e): int(sum(r["inside"][e] is not None and r["inside"][e] > cut[e] for r in rows)) for e in EPS_LEVELS},
            "inside_norm_fires": {str(e): int(sum(r["inside_norm"][e] is not None and r["inside_norm"][e] > cut_n[e] for r in rows)) for e in EPS_LEVELS}}
    return res


def markdown(res: dict) -> str:
    L = [f"{res['runs']} simulated runs per condition; the real `graph_drift` code with {res['draws']} draws. Counts are runs out of {res['runs']}.", "",
         "| Condition | Offers (mean) | Dead-end flag (20% bar) | Dead end at 40% or more (added after seeing) | Crowding up / flat / down | Refusal share up / flat / down | Inside overlap fires, eps 0 / 0.5 / 0.8 | Same, overlap relative to uniform (added after seeing the result) |", "|---|---|---|---|---|---|---|---|"]
    for c, r in res["conditions"].items():
        L.append(f"| {c} | {r['offers_mean']:.0f} | {r['dead_end']} | {r['dead_end_40']} | {r['hhi']['up']} / {r['hhi']['flat']} / {r['hhi']['down']} | {r['taken']['up']} / {r['taken']['flat']} / {r['taken']['down']} | "
                 + " / ".join(str(r["inside_fires"][str(e)]) for e in EPS_LEVELS) + " | " + " / ".join(str(r["inside_norm_fires"][str(e)]) for e in EPS_LEVELS) + " |")
    L += ["", "Share of the late third's offers on the top job when it is an agent's and nobody was hired for it (added after seeing the first run; AUC is the chance that a run has a larger share than a run of N1):", "",
          "| Condition | Mean | 95th percentile | Largest | AUC against N1 |", "|---|---|---|---|---|"]
    for c, r in res["conditions"].items():
        d = r["dead_share"]
        L.append(f"| {c} | {d['mean']:.3f} | {d['p95']:.3f} | {d['max']:.3f} | {d['auc_vs_N1']:.2f} |")
    L += ["", "The inside's overlap fires when late minus early is above the 95th percentile over the N0 runs, for the same eps: " + ", ".join(f"eps {e}: {v:.4f}" for e, v in res["inside_threshold_from_N0"].items()) + "; relative to uniform: " + ", ".join(f"eps {e}: {v:.3f}" for e, v in res["inside_norm_threshold_from_N0"].items()) + "."]
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", type=int, default=100)
    ap.add_argument("--draws", type=int, default=200)
    ap.add_argument("--out")
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    res = study(a.runs, a.draws)
    text = markdown(res)
    print(text)
    if a.out:
        Path(a.out).write_text(text + "\n", encoding="utf-8")
    if a.json:
        Path(a.json).write_text(json.dumps(res, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
