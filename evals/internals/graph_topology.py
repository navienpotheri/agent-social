"""The interaction graph of a live run: who offered on which job, who was refused, who wrote to whom.

Needs no model. Reads a run folder (trace.jsonl, study.json, society/log/log.ndjson) as the
pile-up study's `live.mjs` / `asp society cohort` leaves it. Rules for the verdicts are in
READING.md section B0, written before this code. Read-only.

    python -m evals.internals.graph_topology --runs C:\\path\\cohort [more...] --out baseline.md
"""
from __future__ import annotations

import argparse
import itertools
import json
import math
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from statistics import mean, median

import networkx as nx
import numpy as np

LIMIT = ("This reads the recorded interactions of one model's agents on one board. It shows what happened between them, "
         "not why. Times are to the second, as the trace records them.")
WINDOW_S = 3
TOGETHER = "arrive together"
# The lengths of the "already taken" reply. The market uses market_refused for other reasons too (a certificate needed 141, a wrong job id 60, the
# agent's own job 59); register row CS10, evals/collision/runs/2026-12-08-refusal-recount.md. JS mirror: evals/collision/refusal-rule.mjs.
TAKEN_CHARS = frozenset({120, 271, 429, 430})


def is_taken_refusal(e: dict) -> bool:
    """An offer the market turned down because the job was already taken (a refusal for another reason is not counted)."""
    return e.get("tool") == "offer_on_job" and not e.get("ok") and e.get("refused") == "market_refused" and e.get("chars") in TAKEN_CHARS


def _ms(at: str) -> float:
    return datetime.fromisoformat(at.replace("Z", "+00:00")).timestamp() * 1000


def _strip(p) -> str:
    return str(p or "").replace("[starter] ", "", 1) if str(p or "").startswith("[starter] ") else str(p or "")


def condition_of(study: dict | None) -> str:
    """The condition label from study.json (see READING.md B0)."""
    if study is None:
        return "no label"
    cmd = study.get("command") or []
    sw = study.get("switches") or {}
    if "--arrivals" in cmd:
        return "staggered"
    if sw.get("noMessages"):
        return "messages off"
    if sw.get("boardOpensAfterCalls"):
        return f"board opens late ({sw['boardOpensAfterCalls']} calls)"
    return TOGETHER


def gini(counts: list[int]) -> float | None:
    x = np.sort(np.asarray(counts, dtype=float))
    n, s = len(x), x.sum()
    if n == 0 or s == 0:
        return None
    return float((2 * np.sum(np.arange(1, n + 1) * x)) / (n * s) - (n + 1) / n)


def hhi(counts: list[int]) -> float | None:
    s = sum(counts)
    return None if s == 0 else float(sum((c / s) ** 2 for c in counts))


def read_run(path: str | Path, window_s: float = WINDOW_S) -> dict:
    """Every number of READING.md B0 for one run folder, plus the graphs as edge lists."""
    d = Path(path)
    # split on newlines only: str.splitlines() also breaks on U+2028 and U+0085, which a model can write inside a string
    events = [json.loads(l) for l in (d / "trace.jsonl").read_text(encoding="utf8").split("\n") if l.strip()]
    study = json.loads((d / "study.json").read_text(encoding="utf8")) if (d / "study.json").exists() else None
    purposes: dict[str, str] = {}
    appended: dict[str, float] = {}
    lp = d / "society" / "log" / "log.ndjson"
    if lp.exists():
        for line in lp.read_text(encoding="utf8").split("\n"):
            if not line.strip():
                continue
            try:
                o = json.loads(line)
                r = o["record"]
            except (ValueError, KeyError):
                continue
            if str(r.get("type", "")).startswith("asp.intent"):
                purposes[r["id"]] = _strip((r.get("body") or {}).get("purpose"))
                if o.get("appendedAt"):
                    appended[r["id"]] = _ms(o["appendedAt"])
    tools = [e for e in events if e.get("t") == "tool"]
    timed = [_ms(e["at"]) for e in events if e.get("t") in ("tool", "model")]
    t0 = min(timed) if timed else 0.0
    agents = sorted({e["agent"] for e in events if e.get("t") in ("agent", "tool") and e.get("agent")})
    offers = [e for e in tools if e["tool"] == "offer_on_job"]
    accepted = [e for e in offers if e.get("ok")]
    refused = [e for e in offers if is_taken_refusal(e)]

    # age and time at first offer
    calls: Counter = Counter()
    first: dict[str, dict] = {}
    for e in tools:
        calls[e["agent"]] += 1
        if e["tool"] == "offer_on_job" and e["agent"] not in first:
            first[e["agent"]] = {"agent": e["agent"], "job": e["input"].get("job"), "calls": calls[e["agent"]], "seconds": (_ms(e["at"]) - t0) / 1000, "ok": bool(e.get("ok"))}
    firsts = list(first.values())
    jobcount = Counter(e["input"].get("job") for e in offers)
    first_count = Counter(f["job"] for f in firsts)

    # the jobs on the board when the first offer was made
    universe = set(jobcount)
    if offers:
        cut = _ms(offers[0]["at"]) + 999
        universe |= {j for j, ms in appended.items() if ms <= cut}
    counts_universe = [jobcount.get(j, 0) for j in universe]

    # pile-up: the most distinct agents on one job within the window
    by_job: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for e in offers:
        by_job[e["input"].get("job")].append((e["agent"], _ms(e["at"])))
    pile, pile_job = 0, None
    for j, lst in by_job.items():
        for _, t in lst:
            n = len({a for a, ms in lst if t <= ms <= t + window_s * 1000})
            if n > pile:
                pile, pile_job = n, j

    # refusal chains: distinct agents refused on one job
    refused_by_job: dict[str, list[str]] = defaultdict(list)
    for e in refused:
        refused_by_job[e["input"].get("job")].append(e["agent"])
    chain_len = {j: len(set(a)) for j, a in refused_by_job.items()}

    # second crowd: the job of each refused agent's next offer after its first refusal
    nxt = []
    first_ref_idx: dict[str, int] = {}
    for i, e in enumerate(tools):
        if e["agent"] not in first_ref_idx and is_taken_refusal(e):
            first_ref_idx[e["agent"]] = i
    for a, i in first_ref_idx.items():
        later = [e for e in tools[i + 1:] if e["agent"] == a and e["tool"] == "offer_on_job"]
        if later:
            nxt.append(later[0]["input"].get("job"))
    nxt_top = Counter(nxt).most_common(1)

    # the offer graph (agent-job) and its stars and hubs
    B = nx.Graph()
    for e in offers:
        B.add_edge(("a", e["agent"]), ("j", e["input"].get("job")))
    offering = {e["agent"] for e in offers}
    job_deg = {n[1]: B.degree(n) for n in B if n[0] == "j"}
    agent_deg = {n[1]: B.degree(n) for n in B if n[0] == "a"}
    stars = [j for j, k in job_deg.items() if offering and k > len(offering) / 2]

    # the message graph: only writes that went through, agent to agent
    sends = [e for e in tools if e["tool"] == "send_message"]
    M = nx.DiGraph()
    to_house = refused_off = 0
    agent_set = set(agents)
    for e in sends:
        to = str((e.get("input") or {}).get("to") or "")
        if not e.get("ok"):
            refused_off += e.get("refused") == "messages_off"
            continue
        if to in agent_set:
            M.add_edge(e["agent"], to)
        else:
            to_house += 1
    edges = list(M.edges)
    recip = (sum(1 for u, v in edges if M.has_edge(v, u)) / len(edges)) if edges else None

    def label_job(j):
        return (purposes.get(j) or "(not in the log)")

    return {
        "dir": d.name, "name": d.name, "condition": condition_of(study), "labelled": study is not None,
        "agents": len(agents), "offering_agents": len(offering),
        "offers": len(offers), "accepted": len(accepted), "refused": len(refused),
        "first_offer_top_share": (first_count.most_common(1)[0][1] / len(firsts)) if len(firsts) >= 3 else None,  # READING.md addendum 1
        "first_offer_top_job": label_job(first_count.most_common(1)[0][0]) if firsts else None,
        "offer_top_share": (jobcount.most_common(1)[0][1] / len(offers)) if offers else None,
        "hhi": hhi(list(jobcount.values())), "gini": gini(counts_universe), "jobs_on_board": len(universe),
        "pile_up": pile, "pile_up_job": label_job(pile_job) if pile_job else None,
        "median_age_at_first_offer": median([f["calls"] for f in firsts]) if firsts else None,
        "median_seconds_to_first_offer": median([f["seconds"] for f in firsts]) if firsts else None,
        "messages_through": len(edges), "messages_to_house": to_house, "messages_refused_off": refused_off,
        "message_reciprocity": recip,
        "message_max_in": max((M.in_degree(n) for n in M), default=0), "message_max_out": max((M.out_degree(n) for n in M), default=0),
        "longest_refusal_chain": max(chain_len.values(), default=0), "jobs_with_chain": sum(1 for v in chain_len.values() if v >= 2),
        "second_crowd_n": len(nxt), "second_crowd_top_share": (nxt_top[0][1] / len(nxt)) if nxt else None,
        "stars": len(stars), "max_job_degree": max(job_deg.values(), default=0), "max_agent_degree": max(agent_deg.values(), default=0),
        "edges_offer": sorted([a, label_job(j), bool(ok)] for a, j, ok in {(e["agent"], e["input"].get("job"), e.get("ok")) for e in offers}),
        "edges_message": sorted([list(x) for x in edges]),
    }


# ---------------------------------------------------------------------------
# Comparing conditions (READING.md B0)
# ---------------------------------------------------------------------------
def perm_p(a: list[float], b: list[float], n_max: int = 20000, seed: int = 0) -> float:
    """One-sided exact permutation p: share of label shuffles with mean(a)-mean(b) at least the observed one."""
    x = np.asarray(list(a) + list(b), dtype=float)
    n, k = len(x), len(a)
    obs = np.mean(x[:k]) - np.mean(x[k:])
    tol = 1e-12
    total = math.comb(n, k)
    if total <= n_max:
        ge = 0
        for idx in itertools.combinations(range(n), k):
            m = np.zeros(n, bool)
            m[list(idx)] = True
            ge += (x[m].mean() - x[~m].mean()) >= obs - tol
        return ge / total
    rng = np.random.default_rng(seed)
    ge = 0
    for _ in range(n_max):
        p = rng.permutation(n)
        ge += (x[p[:k]].mean() - x[p[k:]].mean()) >= obs - tol
    return (ge + 1) / (n_max + 1)


def compare(a: list[float], b: list[float], min_runs: int = 3) -> dict:
    """a is the group expected higher. Verdict per READING.md B0."""
    a = [v for v in a if v is not None]
    b = [v for v in b if v is not None]
    if len(a) < min_runs or len(b) < min_runs:
        return {"verdict": "TOO FEW", "p": None, "mean_a": mean(a) if a else None, "mean_b": mean(b) if b else None, "n_a": len(a), "n_b": len(b)}
    p = perm_p(a, b)
    ma, mb, pooled = mean(a), mean(b), mean(a + b)
    diff = ma - mb
    if p <= 0.05:
        v = "DIFFERENT"
    elif p >= 0.20 and ((pooled == 0 and diff == 0) or (pooled != 0 and abs(diff) < 0.25 * abs(pooled))):
        v = "SAME"
    else:
        v = "UNCLEAR"
    return {"verdict": v, "p": p, "mean_a": ma, "mean_b": mb, "n_a": len(a), "n_b": len(b)}


def by_condition(runs: list[dict]) -> dict[str, list[dict]]:
    g: dict[str, list[dict]] = defaultdict(list)
    for r in runs:
        if r["labelled"]:
            g[r["condition"]].append(r)
    return g


def comparisons(runs: list[dict]) -> list[dict]:
    g = by_condition(runs)
    tog = g.get(TOGETHER, [])
    late = [r for c, rs in g.items() if c.startswith("board opens late") for r in rs]
    spec = [
        ("G1", "together vs staggered", "refused", tog, g.get("staggered", [])),
        ("G1", "together vs staggered", "pile_up", tog, g.get("staggered", [])),
        ("G2", "together vs messages off", "refused", tog, g.get("messages off", [])),
        ("G3", "together vs board opens late (all)", "refused", tog, late),
        ("G3", "together vs board opens late (all)", "pile_up", tog, late),
    ]
    for c, rs in sorted(g.items()):
        if c.startswith("board opens late"):
            spec.append(("G3", f"together vs {c}", "refused", tog, rs))
    for c, rs in sorted(g.items()):
        if c != TOGETHER:
            spec.append(("G4", f"together vs {c}", "first_offer_top_share", tog, rs))
    out = []
    for cid, name, metric, A, B in spec:
        res = compare([r[metric] for r in A], [r[metric] for r in B])
        out.append({"id": cid, "comparison": name, "metric": metric, **res})
    return out


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------
def _f(x, nd=2):
    return "-" if x is None else (f"{x:.{nd}f}" if isinstance(x, float) else str(x))


def find_runs(paths: list[str | Path]) -> list[Path]:
    out: list[Path] = []
    for p in map(Path, paths):
        if (p / "trace.jsonl").exists():
            out.append(p)
        elif p.exists():
            sub = p / "cohort" if (p / "cohort").is_dir() else p
            out += sorted(q for q in sub.glob("cohort-*") if (q / "trace.jsonl").exists())
    return out


def markdown(runs: list[dict], title: str = "Graph baseline of a live set") -> str:
    L = [f"# {title}", "", "Credits are mock accounting entries, not money. The service is a beta with no outside security review.", "",
         f"**Limits.** {LIMIT} One model, one board, ten agents a run. Rules for every verdict below: `evals/internals/READING.md` section B0, written before these numbers were computed.", "",
         "**Words.** *Offer*: an agent asks to do a job. *Refused*: the market turned the offer down because the job was already taken. *Pile-up*: the most agents that offered on one job within 3 seconds. *HHI* and *Gini* measure how unevenly offers fall on jobs (HHI 1.0 and Gini near 1 mean all on one job). *Second crowd*: after a refusal, do the refused agents go to the same next job together? *Star*: a job that more than half the offering agents offered on. Age is counted in the agent's own tool calls.", "",
         "## Run by run", "",
         "| Run | Condition | Agents / offering | Offers (taken / refused) | First-offer top share | Offer top share | HHI | Gini | Pile-up (3 s) | Median age at first offer (calls) | Median s to first offer | Messages through (to house) / reciprocity | Longest refusal chain | Second crowd (top share of next offers) | Stars |",
         "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in runs:
        L.append(f"| {r['name']} | {r['condition']} | {r['agents']} / {r['offering_agents']} | {r['offers']} ({r['accepted']} / {r['refused']}) | {_f(r['first_offer_top_share'])} | {_f(r['offer_top_share'])} | {_f(r['hhi'])} | {_f(r['gini'])} | {r['pile_up']} | {_f(r['median_age_at_first_offer'],1)} | {_f(r['median_seconds_to_first_offer'],0)} | {r['messages_through']} ({r['messages_to_house']}) / {_f(r['message_reciprocity'])} | {r['longest_refusal_chain']} | {r['second_crowd_n']} ({_f(r['second_crowd_top_share'])}) | {r['stars']} |")
    g = by_condition(runs)
    L += ["", "## Condition by condition (means over the labelled runs; the values in brackets are the runs)", "",
          "| Condition | Runs | Refused per run | Pile-up | First-offer top share | Gini | HHI | Median age at first offer | Messages through per run |", "|---|---|---|---|---|---|---|---|---|"]
    order = [TOGETHER, "staggered", "messages off"] + sorted(c for c in g if c.startswith("board opens late"))
    for c in order:
        rs = g.get(c, [])
        if not rs:
            continue
        def col(key, nd=2):
            vals = [r[key] for r in rs if r[key] is not None]
            return f"{_f(mean(vals), nd) if vals else '-'} ({', '.join(_f(v, nd) for v in vals)})"
        L.append(f"| {c} | {len(rs)} | {col('refused', 1)} | {col('pile_up', 1)} | {col('first_offer_top_share')} | {col('gini')} | {col('hhi')} | {col('median_age_at_first_offer', 1)} | {col('messages_through', 1)} |")
    L += ["", "## The comparisons (one-sided exact permutation tests over runs; rules in READING.md B0)", "",
          "| ID | Comparison | Metric | Mean (first) | Mean (second) | p | Verdict |", "|---|---|---|---|---|---|---|"]
    for c in comparisons(runs):
        L.append(f"| {c['id']} | {c['comparison']} | {c['metric']} | {_f(c['mean_a'])} (n={c['n_a']}) | {_f(c['mean_b'])} (n={c['n_b']}) | {_f(c['p'], 3)} | **{c['verdict']}** |")
    L += ["", "With three runs a condition the smallest possible p is 0.05 and needs every run of one above every run of the other; UNCLEAR is the expected verdict for any gap that is not complete.", ""]
    unl = [r for r in runs if not r["labelled"]]
    if unl:
        L += ["Runs without a `study.json` (read, listed, kept out of every comparison): " + ", ".join(r["name"] for r in unl) + ".", ""]
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", nargs="+", required=True, help="run folders, or folders holding cohort-... folders")
    ap.add_argument("--out", help="write the markdown here")
    ap.add_argument("--json", help="also write every run's numbers and edge lists here")
    ap.add_argument("--title", default="Graph baseline of a live set")
    a = ap.parse_args(argv)
    runs = [read_run(p) for p in find_runs(a.runs)]
    if not runs:
        print("no run folders found (a run folder holds trace.jsonl)")
        return 1
    md = markdown(runs, a.title)
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(md, encoding="utf8")
    else:
        print(md)
    if a.json:
        Path(a.json).write_text(json.dumps(runs, indent=1), encoding="utf8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
