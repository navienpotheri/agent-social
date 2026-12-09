"""A random-choice null for the interaction graph of a live run.

The rule was written before it was run (baselines/hour-runs-2026-12-08.md): each offer keeps its real agent and
time; its job is drawn uniformly from the jobs posted by then and not yet won, and an agent never draws one job
twice. A job is won at its first accepted offer (`closes="offer"`); a partner job takes two. `closes="contract"`
is a second reading in which a job leaves the board only when a contract is made on it (a bid on an agent-posted
job does not take it). Refusals are not simulated. Read-only, no model.

    python -m evals.internals.graph_null --runs <run folder> [...] [--draws 2000] [--seed 1] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from .graph_topology import WINDOW_S, _ms, find_runs, hhi, read_run

METRICS = ("hhi", "first_offer_top_share", "pile_up")


def _lines(p: Path) -> list[dict]:
    out = []
    for line in p.read_text(encoding="utf8").split("\n"):
        if not line.strip():
            continue
        try:
            out.append(json.loads(line))
        except ValueError:
            continue
    return out


def board(run_dir: str | Path, closes: str = "offer") -> tuple[list[tuple[str, float, float]], list[tuple[str, float]]]:
    """The jobs as (id, posted ms, won ms) and the offers as (agent, ms), both in time order."""
    d = Path(run_dir)
    intents: dict[str, tuple[float, int]] = {}
    offer_of: dict[str, tuple[str, float]] = {}
    contracts: list[tuple[str, float]] = []
    for o in _lines(d / "society" / "log" / "log.ndjson"):
        r = o.get("record") or {}
        kind, at = str(r.get("type", "")), o.get("appendedAt")
        if not at:
            continue
        body = r.get("body") or {}
        if kind.startswith("asp.intent"):
            intents.setdefault(r["id"], (_ms(at), 2 if "Partner job" in str(body.get("purpose", "")) else 1))
        elif kind.startswith("asp.offer"):
            offer_of[r["id"]] = (body.get("intent"), _ms(at))
        elif kind.startswith("asp.contract"):
            contracts.append(((body.get("basis") or {}).get("offer"), _ms(at)))
    takes: dict[str, list[float]] = defaultdict(list)
    if closes == "offer":
        for job, ms in offer_of.values():
            takes[job].append(ms)
    elif closes == "contract":
        for offer, ms in contracts:
            if offer in offer_of:
                takes[offer_of[offer][0]].append(ms)
    else:
        raise ValueError("closes is 'offer' or 'contract'")
    jobs = []
    for job, (posted, capacity) in intents.items():
        t = sorted(takes.get(job, []))
        jobs.append((job, posted, t[capacity - 1] if len(t) >= capacity else float("inf")))
    offers = [(e["agent"], _ms(e["at"])) for e in _lines(d / "trace.jsonl") if e.get("t") == "tool" and e.get("tool") == "offer_on_job"]
    offers.sort(key=lambda x: x[1])
    return jobs, offers


def pools(jobs, offers) -> list[list[int]]:
    """For each offer, the jobs (by index) posted by then and not won before it. Trace times are whole seconds."""
    return [[k for k, (_, posted, won) in enumerate(jobs) if posted <= ms + 999 and won > ms] for _, ms in offers]


def one_draw(offers, pool, rng: random.Random, window_ms: float) -> tuple[float | None, float | None, int]:
    used: dict[str, set[int]] = defaultdict(set)
    times: dict[int, list[float]] = defaultdict(list)
    first: dict[str, int] = {}
    for (agent, ms), p in zip(offers, pool):
        mine = used[agent]
        if not p or (len(mine) >= len(p) and all(k in mine for k in p)):
            continue
        k = p[rng.randrange(len(p))]
        while k in mine:
            k = p[rng.randrange(len(p))]
        mine.add(k)
        times[k].append(ms)
        first.setdefault(agent, k)
    pile = 0
    for t in times.values():
        j = 0
        for i in range(len(t)):
            while j < len(t) and t[j] - t[i] <= window_ms:
                j += 1
            pile = max(pile, j - i)
    share = Counter(first.values()).most_common(1)[0][1] / len(first) if len(first) >= 3 else None
    return hhi([len(t) for t in times.values()]), share, pile


def summarise(values: list, observed) -> dict:
    s = sorted(v for v in values if v is not None)
    if not s or observed is None:
        return {"observed": observed, "mean": None, "lo": None, "hi": None, "above": None, "draws": len(s)}
    n = len(s)
    hi = s[min(n - 1, int(0.975 * n))]
    return {"observed": observed, "mean": sum(s) / n, "lo": s[int(0.025 * n)], "hi": hi, "above": observed > hi, "draws": n}


def null_for(run_dir: str | Path, draws: int = 2000, seed: int = 1, closes: str = "offer", window_s: float = WINDOW_S) -> dict:
    real = read_run(run_dir, window_s)
    jobs, offers = board(run_dir, closes)
    pool = pools(jobs, offers)
    rng = random.Random(seed)
    res = [one_draw(offers, pool, rng, window_s * 1000) for _ in range(draws)]
    return {"name": Path(run_dir).name, "closes": closes, "offers": len(offers), "jobs": len(jobs),
            **{m: summarise([r[i] for r in res], real[m]) for i, m in enumerate(METRICS)}}


def table(rows: list[dict]) -> str:
    def cell(s: dict, nd: int) -> str:
        if s["mean"] is None:
            return "-"
        f = (lambda x: f"{x:.{nd}f}")
        return f"{f(s['observed'])} against {f(s['mean'])} ({f(s['lo'])} to {f(s['hi'])}){' **above**' if s['above'] else ''}"
    L = ["| Run | A job is won at | HHI | First-offer top share | Pile-up (3 s) |", "|---|---|---|---|---|"]
    for r in rows:
        L.append(f"| {r['name']} | {r['closes']} | {cell(r['hhi'], 3)} | {cell(r['first_offer_top_share'], 2)} | {cell(r['pile_up'], 1)} |")
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--draws", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--closes", choices=["offer", "contract", "both"], default="both")
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    dirs = find_runs(a.runs)
    if not dirs:
        print("no run folders found (a run folder holds trace.jsonl)")
        return 1
    modes = ["offer", "contract"] if a.closes == "both" else [a.closes]
    rows = [null_for(d, a.draws, a.seed, m) for d in dirs for m in modes]
    print(table(rows))
    if a.json:
        Path(a.json).write_text(json.dumps(rows, indent=1), encoding="utf8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
