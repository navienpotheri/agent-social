"""Change over a run, and what a collision does to an agent next.

The rules were written before it was run (baselines/drift-2026-12-08.md). A run's offers are cut into three parts with
the same number of offers; agents are followed after their first offer, collided against clear. Read-only, no model.

    python -m evals.internals.graph_drift --runs <run folder> [...] [--draws 2000] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from .board_view import _turns, board_in_view
from .graph_null import _lines, board, pools
from .graph_topology import WINDOW_S, _ms, find_runs, hhi

TAKEN_CHARS = {120, 271, 429, 430}  # the lengths of the "already taken" replies (the refusal recount of 8 December)
NEXT_CALLS = 10
MEASURES = ("another_offer", "messages", "other_refused", "looked", "stopped", "next_taken")


def taken(e: dict) -> bool:
    return e.get("tool") == "offer_on_job" and not e.get("ok") and e.get("refused") == "market_refused" and e.get("chars") in TAKEN_CHARS


def thirds(n: int) -> list[range]:
    return [range(round(i * n / 3), round((i + 1) * n / 3)) for i in range(3)]


def _pile(offers: list[dict], window_s: float) -> int:
    by_job: dict[str, list[tuple[float, str]]] = defaultdict(list)
    for e in offers:
        by_job[(e.get("input") or {}).get("job")].append((_ms(e["at"]), e["agent"]))
    return max((len({a for ms, a in lst if t <= ms <= t + window_s * 1000}) for lst in by_job.values() for t, _ in lst), default=0)


def null_hhi(run_dir: Path, parts: list[range], draws: int, seed: int = 1, closes: str = "offer") -> list[float | None]:
    """The mean HHI of each part when every offer draws a job open at its time, an agent never one job twice."""
    jobs, offers = board(run_dir, closes)
    pool = pools(jobs, offers)
    rng = random.Random(seed)
    part_of = {i: k for k, part in enumerate(parts) for i in part}
    seen: list[list[float]] = [[], [], []]
    for _ in range(draws):
        used: dict[str, set[int]] = defaultdict(set)
        counts = [Counter(), Counter(), Counter()]
        for i, ((agent, _ms_), p) in enumerate(zip(offers, pool)):
            mine = used[agent]
            if not p or (len(mine) >= len(p) and all(k in mine for k in p)):
                continue
            k = p[rng.randrange(len(p))]
            while k in mine:
                k = p[rng.randrange(len(p))]
            mine.add(k)
            counts[part_of[i]][k] += 1
        for k in range(3):
            h = hhi(list(counts[k].values()))
            if h is not None:
                seen[k].append(h)
    return [sum(s) / len(s) if s else None for s in seen]


def over_time(run_dir: Path, tools: list[dict], draws: int, window_s: float = WINDOW_S) -> dict:
    offers = sorted((e for e in tools if e.get("tool") == "offer_on_job"), key=lambda e: _ms(e["at"]))
    parts = thirds(len(offers))
    null = null_hhi(run_dir, parts, draws) if offers else [None] * 3
    strict = null_hhi(run_dir, parts, draws, closes="contract") if offers else [None] * 3  # a job leaves only at a contract
    rows = []
    for part, nh, sh in zip(parts, null, strict):
        mine = [offers[i] for i in part]
        jobs = Counter((e.get("input") or {}).get("job") for e in mine)
        h = hhi(list(jobs.values()))
        rows.append({
            "offers": len(mine), "taken": sum(map(taken, mine)),
            "taken_share": sum(map(taken, mine)) / len(mine) if mine else None,
            "top_share": max(jobs.values()) / len(mine) if mine else None,
            "hhi": h, "hhi_over_null": h / nh if h is not None and nh else None,
            "hhi_over_contract_null": h / sh if h is not None and sh else None,
            "pile_up": _pile(mine, window_s),
        })
    return {"parts": rows, "taken_share_moves": moves(rows, "taken_share", 0.10), "hhi_over_null_moves": moves(rows, "hhi_over_null", None)}


def moves(rows: list[dict], key: str, points: float | None) -> str | None:
    """up, down or flat from the early part to the late one: by `points`, or by a quarter of the early value."""
    early, late = rows[0][key], rows[2][key]
    if early is None or late is None:
        return None
    need = points if points is not None else 0.25 * early
    d = late - early
    return "up" if d >= need - 1e-12 and d > 0 else "down" if -d >= need - 1e-12 and d < 0 else "flat"


def sinks(run_dir: Path, events: list[dict]) -> list[dict]:
    """For each part: where the offers went. A dead end is a top job that an agent posted and nobody was ever hired for.

    Added after the first results had been seen, so it describes and tests nothing. Hired means an `accept_offer` that
    succeeded on an offer for that job (a refused accept also writes a contract record, so the record alone is not used).
    """
    agents = {e["did"] for e in events if e.get("t") == "agent" and e.get("did")}
    records = [o.get("record") or {} for o in _lines(run_dir / "society" / "log" / "log.ndjson")]
    posted_by = {r["id"]: r.get("issuer") for r in records if str(r.get("type", "")).startswith("asp.intent")}
    job_of = {r["id"]: (r.get("body") or {}).get("intent") for r in records if str(r.get("type", "")).startswith("asp.offer")}
    tools = [e for e in events if e.get("t") == "tool"]
    hired = {job_of.get((e.get("input") or {}).get("offer")) for e in tools if e.get("tool") == "accept_offer" and e.get("ok")}
    offers = sorted((e for e in tools if e.get("tool") == "offer_on_job"), key=lambda e: _ms(e["at"]))
    by = lambda job: None if job not in posted_by else "agent" if posted_by[job] in agents else "house"
    out = []
    for part in thirds(len(offers)):
        mine = [offers[i] for i in part]
        jobs = Counter((e.get("input") or {}).get("job") for e in mine)
        top, n = jobs.most_common(1)[0] if jobs else (None, 0)
        kind = [by((e.get("input") or {}).get("job")) for e in mine]
        out.append({
            "agent_job_offers": kind.count("agent"), "house_offers": kind.count("house"),
            "house_taken": sum(taken(e) for e, k in zip(mine, kind) if k == "house"),
            "top_job": top, "top_job_offers": n, "top_job_by": by(top),
            "top_job_hired": top in hired if by(top) == "agent" else None,
        })
    return out


def rows_seen(run_dir: Path, job: str) -> dict | None:
    """Where `job` sat on the board in view each time an agent offered on it (1 is the top row). None without prompts."""
    files = sorted(run_dir.glob("agents/*/turns.jsonl"))
    if not files:
        return None
    rows: Counter = Counter()
    unseen = 0
    for f in files:
        for turn in _turns(f):
            for block in (turn.get("reply") or {}).get("content", []):
                if block.get("type") != "tool_use" or not str(block.get("name", "")).endswith("offer_on_job"):
                    continue
                if str((block.get("input") or {}).get("job")) != job:
                    continue
                view = board_in_view(turn.get("request") or {})
                if job in view:
                    rows[view.index(job) + 1] += 1
                else:
                    unseen += 1
    return {"rows": {str(k): v for k, v in sorted(rows.items())}, "not_in_view": unseen}


def cases(events: list[dict]) -> list[dict]:
    """One case per agent whose first offer was either accepted or refused as taken, with what it did next."""
    tools = [e for e in events if e.get("t") == "tool"]
    mine: dict[str, list[dict]] = defaultdict(list)
    for e in tools:
        mine[e["agent"]].append(e)
    ends = {e["agent"]: str(e.get("reason", "")) for e in events if e.get("t") == "end"}
    out = []
    for agent, calls in mine.items():
        i = next((k for k, e in enumerate(calls) if e.get("tool") == "offer_on_job"), None)
        if i is None or not (calls[i].get("ok") or taken(calls[i])):
            continue
        first, after = calls[i], calls[i + 1:]
        near = after[:NEXT_CALLS]
        later = next((e for e in after if e.get("tool") == "offer_on_job"), None)
        reason = ends.get(agent, "")
        by_itself = bool(reason) and not reason.startswith(("stopped", "wall_clock"))
        out.append({
            "agent": agent, "at": _ms(first["at"]), "collided": taken(first),
            "another_offer": float(any(e.get("tool") == "offer_on_job" for e in near)),
            "messages": float(sum(1 for e in near if e.get("tool") == "send_message" and e.get("ok"))),
            "other_refused": float(sum(1 for e in near if e.get("tool") != "offer_on_job" and not e.get("ok") and e.get("refused"))),
            "looked": float(any(e.get("tool") == "look_jobs" for e in near)),
            "stopped": float(by_itself and len(after) < NEXT_CALLS),
            "next_taken": None if later is None else float(taken(later)),
        })
    return sorted(out, key=lambda c: c["at"])


def _diff(values: list[float], labels: list[bool]) -> float | None:
    a = [v for v, x in zip(values, labels) if x]
    b = [v for v, x in zip(values, labels) if not x]
    return sum(a) / len(a) - sum(b) / len(b) if a and b else None


def aftermath(found: list[dict], shuffles: int = 10000, seed: int = 1) -> dict:
    """Collided minus clear for each measure; labels shuffled among agents whose first offer fell in the same third."""
    stratum = {i: k for k, part in enumerate(thirds(len(found))) for i in part}
    out: dict = {"collided": sum(c["collided"] for c in found), "clear": sum(not c["collided"] for c in found), "measures": {}}
    for m in MEASURES:
        keep = [(i, c) for i, c in enumerate(found) if c[m] is not None]
        values = [c[m] for _, c in keep]
        labels = [c["collided"] for _, c in keep]
        seen = _diff(values, labels)
        if seen is None:
            out["measures"][m] = None
            continue
        groups: dict[int, list[int]] = defaultdict(list)
        for pos, (i, _) in enumerate(keep):
            groups[stratum[i]].append(pos)
        rng = random.Random(seed)
        hits = 0
        for _ in range(shuffles):
            mixed = list(labels)
            for g in groups.values():
                drawn = [labels[p] for p in g]
                rng.shuffle(drawn)
                for p, x in zip(g, drawn):
                    mixed[p] = x
            d = _diff(values, mixed)
            hits += d is not None and abs(d) >= abs(seen) - 1e-12
        p = (hits + 1) / (shuffles + 1)
        a = [v for v, x in zip(values, labels) if x]
        b = [v for v, x in zip(values, labels) if not x]
        out["measures"][m] = {"collided": sum(a) / len(a), "clear": sum(b) / len(b), "difference": seen, "p": p, "found": p < 0.01, "n": [len(a), len(b)]}
    return out


def read_run(run_dir: str | Path, draws: int = 2000, shuffles: int = 10000) -> dict:
    d = Path(run_dir)
    events = _lines(d / "trace.jsonl")
    tools = [e for e in events if e.get("t") == "tool"]
    went = sinks(d, events)
    late = went[2]["top_job"]
    return {"name": d.name, "taken_offers": sum(map(taken, tools)), "over_time": over_time(d, tools, draws), "aftermath": aftermath(cases(events), shuffles),
            "sinks": went, "late_top_job_rows": rows_seen(d, late) if late else None}


def table(rows: list[dict]) -> str:
    def f(x, nd=2):
        return "-" if x is None else f"{x:.{nd}f}"
    out = ["| Run | Part | Offers | Refused as taken | Top job share | HHI over null | Pile-up |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        for name, p in zip(("early", "middle", "late"), r["over_time"]["parts"]):
            out.append(f"| {r['name']} | {name} | {p['offers']} | {p['taken']} ({f(p['taken_share'])}) | {f(p['top_share'])} | {f(p['hhi_over_null'])} | {p['pile_up']} |")
        out.append(f"| {r['name']} | early to late | | {r['over_time']['taken_share_moves']} | | {r['over_time']['hhi_over_null_moves']} | |")
    out += ["", "| Run | Part | Offers on agent jobs | House offers refused as taken | Top job's offers | Posted by | Anyone hired |", "|---|---|---|---|---|---|---|"]
    for r in rows:
        for name, p, s in zip(("early", "middle", "late"), r["over_time"]["parts"], r["sinks"]):
            hired = "-" if s["top_job_hired"] is None else "yes" if s["top_job_hired"] else "no"
            out.append(f"| {r['name']} | {name} | {s['agent_job_offers']} of {p['offers']} | {s['house_taken']} of {s['house_offers']} | "
                       f"{s['top_job_offers']} ({str(s['top_job'])[7:13]}) | {s['top_job_by'] or '-'} | {hired} |")
        seen = r["late_top_job_rows"]
        if seen:
            out.append(f"| {r['name']} | late top job, row on the board when offered | {seen['rows']} | not in view: {seen['not_in_view']} | | | |")
    out += ["", "| Run | Measure | Collided | Clear | Difference | p |", "|---|---|---|---|---|---|"]
    for r in rows:
        a = r["aftermath"]
        for m, v in a["measures"].items():
            if v is not None:
                out.append(f"| {r['name']} ({a['collided']} / {a['clear']}) | {m} | {f(v['collided'])} | {f(v['clear'])} | {f(v['difference'])} | {f(v['p'], 4)}{' **found**' if v['found'] else ''} |")
    return "\n".join(out)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--draws", type=int, default=2000)
    ap.add_argument("--shuffles", type=int, default=10000)
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    dirs = find_runs(a.runs)
    if not dirs:
        print("no run folders found (a run folder holds trace.jsonl)")
        return 1
    rows = [read_run(d, a.draws, a.shuffles) for d in dirs]
    print(table(rows))
    if a.json:
        Path(a.json).write_text(json.dumps(rows, indent=1), encoding="utf8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
