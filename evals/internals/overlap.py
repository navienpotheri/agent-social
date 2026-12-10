"""Does the inside predict who collides? (register row CS16; rules and predictions: baselines/inside-and-drift-2026-12-10.md)

For each moment an agent offered on a job, a capture stored the model's exact answer-at-once score of every job on that agent's page. If every agent drew its job on its own from its own stored
preference on its own page, how many pairs of agents that offered within W seconds would land on the same job, and does the real number fall inside that range? Is the stored preference a better
predictor of which pairs collide than the layout of the page alone? Reads files only: no model, no GPU. A stored score shows what the model PREFERS on a page, not what it uses.

    python -m evals.internals.overlap --captures <captures folder> --out report.md [--json numbers.json]
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from datetime import datetime
from itertools import combinations
from pathlib import Path

import numpy as np
from scipy.optimize import minimize, minimize_scalar
from scipy.stats import rankdata

W_PRIMARY, W_PILE = 10.0, 3.0
FOLDS, DRAWS, BOOT, BLOCK_S, SEED = 5, 10_000, 2_000, 120.0, 20261210
RIDGE = 0.01
PREDICTORS = ("inside", "layout", "layout+pop", "uniform")
DATA = {  # model -> (answer-at-once store, run folder), both relative to the captures folder
    "gpt-oss (guard on)": ("gpt-oss-20b-noreasoning/gpt-oss-20b-noreasoning-decision", "pod-results/extracted/results/live-hour/gpt-oss-20b__hour1-guard-on/out/cohort-20261203T145147Z"),
    "Nemotron": ("nemotron-3-nano-noreasoning/nemotron-3-nano-noreasoning-decision", "pod-results/extracted/results/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z"),
    "Qwen": ("qwen3-8-27b-noreasoning/qwen3-8-27b-noreasoning-decision", "pod-results/extracted/results/live-hour/qwen3-8-27b/out/cohort-20261203T172959Z"),
}


def _jsonl(p: Path):
    for ln in p.read_text(encoding="utf-8").split("\n"):
        if ln.strip():
            try:
                yield json.loads(ln)
            except ValueError:
                continue


def job_key(s) -> str | None:
    """The job's identity: its hex digits, from 'sha256:ab12..', 'offer_on_job(job=sha256:ab12..)' or 'ab12..'."""
    m = re.search(r"(?:job=)?(?:sha256:)?([0-9A-Fa-f]{8,})\)?\s*$", str(s or "").strip())
    return m.group(1).lower() if m else None


def _ts(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def load_moments(store: Path, run: Path) -> tuple[list[dict], Counter]:
    """One moment per store row that joins an offer of the run and has exact scores for 2 or more jobs including the job offered on. Returns (moments, why others were dropped)."""
    prompts = {p["id"]: p for p in _jsonl(store / "prompts.jsonl")}
    choices = {c["id"]: c for c in _jsonl(store / "choices.jsonl")}
    offers: dict = {}
    for e in _jsonl(run / "trace.jsonl"):
        if e.get("t") == "tool" and e.get("tool") == "offer_on_job":
            offers.setdefault((e.get("agent"), e.get("turn")), e)
    out, dropped = [], Counter()
    for pid, p in prompts.items():
        e = offers.get((p.get("agent"), p.get("tick")))
        cands = (choices.get(pid) or {}).get("candidates") or []
        keys = [job_key(c.get("key")) for c in cands]
        job = job_key(((e or {}).get("input") or {}).get("job"))
        if e is None:
            dropped["no offer in the trace"] += 1
        elif len(cands) < 2 or None in keys:
            dropped["fewer than 2 scored jobs"] += 1
        elif job not in keys:
            dropped["the job offered on was not among the scored jobs"] += 1
        else:
            spans = p.get("spans") or {}
            order = lambda kind: [k.split(":", 1)[1].split("#")[0] for k, v in sorted(((k, v) for k, v in spans.items() if k.startswith(kind + ":")), key=lambda kv: kv[1][0])]
            out.append({"pid": pid, "agent": str(p.get("agent")), "t": _ts(e["at"]), "job": job, "keys": keys, "lp": np.array([c["logprob"] for c in cands], float),
                        "board": list(dict.fromkeys(order("board_row"))), "agenda": list(dict.fromkeys(order("agenda_line")))})
    return out, dropped


# ------------------------------------------------------------------ the predictors (each returns one distribution over a moment's jobs)

def softmax(u: np.ndarray) -> np.ndarray:
    e = np.exp(u - u.max())
    return e / e.sum()


def features(m: dict, pop: dict | None = None) -> np.ndarray:
    """Where each job sits on the page: first-listed, last-listed, on the board, board position (0..1), agenda line 1, agenda line 2 or later; with `pop`, also log(1 + the other agents' choices of it)."""
    rows = []
    for k in m["keys"]:
        s = k[:12]
        on = s in m["board"]
        n = len(m["board"])
        i = m["board"].index(s) if on else 0
        a = m["agenda"].index(s) if s in m["agenda"] else -1
        r = [on and i == 0, on and n > 1 and i == n - 1, on, (i / (n - 1)) if on and n > 1 else 0.0, a == 0, a >= 1]
        if pop is not None:
            r.append(np.log1p(pop.get(k, 0)))
        rows.append(r)
    return np.array(rows, float)


def fit_layout(ms: list[dict], pops: list[dict] | None = None) -> np.ndarray:
    X = [features(m, pops[i] if pops else None) for i, m in enumerate(ms)]
    y = [m["keys"].index(m["job"]) for m in ms]

    def nll(w):
        tot, g = RIDGE * float(w @ w), 2 * RIDGE * w
        for Xi, yi in zip(X, y):
            p = softmax(Xi @ w)
            tot -= float(np.log(p[yi] + 1e-300))
            g = g - (Xi[yi] - p @ Xi)
        return tot, g
    return minimize(nll, np.zeros(X[0].shape[1]), jac=True, method="L-BFGS-B").x


def fit_tau(ms: list[dict]) -> float:
    def nll(lt):
        t = np.exp(lt)
        return -sum(float(np.log(softmax(m["lp"] / t)[m["keys"].index(m["job"])] + 1e-300)) for m in ms)
    return float(np.exp(minimize_scalar(nll, bounds=(np.log(0.05), np.log(50.0)), method="bounded").x))


def distributions(ms: list[dict]) -> dict[str, list[np.ndarray]]:
    """Every moment's distribution under each predictor, each fitted on the other folds only (folds by agent)."""
    agents = sorted({m["agent"] for m in ms})
    fold = {a: i % FOLDS for i, a in enumerate(agents)}
    out: dict[str, list] = {p: [None] * len(ms) for p in PREDICTORS}
    for f in range(FOLDS):
        train = [i for i, m in enumerate(ms) if fold[m["agent"]] != f]
        test = [i for i, m in enumerate(ms) if fold[m["agent"]] == f]
        if not train or not test:
            continue
        tau = fit_tau([ms[i] for i in train])
        w = fit_layout([ms[i] for i in train])
        count = Counter(ms[i]["job"] for i in train)
        wp = fit_layout([ms[i] for i in train], [count] * len(train))
        for i in test:
            m = ms[i]
            out["inside"][i] = softmax(m["lp"] / tau)
            out["layout"][i] = softmax(features(m) @ w)
            out["layout+pop"][i] = softmax(features(m, count) @ wp)
            out["uniform"][i] = np.full(len(m["keys"]), 1.0 / len(m["keys"]))
    return out


# ------------------------------------------------------------------ pairs and statistics

def make_pairs(ms: list[dict], w: float) -> list[tuple[int, int]]:
    return [(i, j) for i, j in combinations(range(len(ms)), 2) if ms[i]["agent"] != ms[j]["agent"] and abs(ms[i]["t"] - ms[j]["t"]) <= w + 1e-9]


def overlaps(ms: list[dict], dist: list[np.ndarray], pairs) -> np.ndarray:
    d = [dict(zip(m["keys"], p)) for m, p in zip(ms, dist)]
    return np.array([sum(p * d[j].get(k, 0.0) for k, p in d[i].items()) for i, j in pairs])


def independent_counts(ms: list[dict], dist: list[np.ndarray], pairs, draws: int = DRAWS, seed: int = SEED) -> np.ndarray:
    """The number of same-job pairs in each of `draws` runs in which every moment draws its own job from its own distribution."""
    rng = np.random.default_rng(seed)
    ids = {k: n for n, k in enumerate(sorted({k for m in ms for k in m["keys"]}))}
    chosen = np.empty((draws, len(ms)), np.int64)
    for i, (m, p) in enumerate(zip(ms, dist)):
        c = rng.choice(len(p), size=draws, p=p / p.sum())
        chosen[:, i] = np.array([ids[k] for k in m["keys"]])[c]
    ia, ib = np.array([p[0] for p in pairs]), np.array([p[1] for p in pairs])
    return (chosen[:, ia] == chosen[:, ib]).sum(axis=1) if len(pairs) else np.zeros(draws, int)


def auc(y: np.ndarray, s: np.ndarray) -> float | None:
    n1 = int(y.sum())
    if n1 == 0 or n1 == len(y):
        return None
    r = rankdata(s)
    return float((r[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * (len(y) - n1)))


def loglik(y: np.ndarray, o: np.ndarray) -> float:
    o = np.clip(o, 1e-3, 1 - 1e-3)
    return float((y * np.log(o) + (1 - y) * np.log(1 - o)).sum())


def block_bootstrap(blocks: np.ndarray, stat, B: int = BOOT, seed: int = 1):
    """95% interval of stat(index array) over resamples of whole 120-second blocks."""
    rng = np.random.default_rng(seed)
    ids = np.unique(blocks)
    groups = {b: np.where(blocks == b)[0] for b in ids}
    vals = []
    for _ in range(B):
        idx = np.concatenate([groups[b] for b in rng.choice(ids, size=len(ids))])
        v = stat(idx)
        if v is not None:
            vals.append(v)
    return (float(np.percentile(vals, 2.5)), float(np.percentile(vals, 97.5))) if len(vals) > 20 else (None, None)


def read_model(ms: list[dict], w: float) -> dict:
    dist = distributions(ms)
    keep = [i for i in range(len(ms)) if dist["inside"][i] is not None]
    ms = [ms[i] for i in keep]
    dist = {p: [dist[p][i] for i in keep] for p in PREDICTORS}
    pairs = make_pairs(ms, w)
    y = np.array([ms[i]["job"] == ms[j]["job"] for i, j in pairs], float)
    t0 = min((m["t"] for m in ms), default=0.0)
    blocks = np.array([int((min(ms[i]["t"], ms[j]["t"]) - t0) // BLOCK_S) for i, j in pairs])
    res = {"moments": len(ms), "pairs": len(pairs), "collide": int(y.sum()), "predictors": {}}
    ov = {p: overlaps(ms, dist[p], pairs) for p in PREDICTORS}
    for p in PREDICTORS:
        draws = independent_counts(ms, dist[p], pairs)
        lo, hi = np.percentile(draws, [2.5, 97.5])
        n = int(y.sum())
        a = (auc(y, ov[p]) if len(pairs) else None)
        ci = block_bootstrap(blocks, lambda ix, p=p: auc(y[ix], ov[p][ix])) if a is not None else (None, None)
        res["predictors"][p] = {"expected": float(ov[p].sum()), "range": [float(lo), float(hi)], "status": "in range" if lo <= n <= hi else "above" if n > hi else "below",
                                "auc": a, "auc_ci": ci, "loglik": loglik(y, ov[p]) if len(pairs) else None}
    if len(pairs) and y.sum() and y.sum() < len(y):
        for other in ("layout", "layout+pop", "uniform"):
            d = lambda ix, o=other: loglik(y[ix], ov["inside"][ix]) - loglik(y[ix], ov[o][ix])
            res["predictors"]["inside"][f"loglik_minus_{other}"] = [d(np.arange(len(y))), *block_bootstrap(blocks, d)]
    return res


def run(captures: Path) -> dict:
    out = {}
    for name, (store, runf) in DATA.items():
        ms, dropped = load_moments(captures / store, captures / runf)
        out[name] = {"dropped": dict(dropped), "W10": read_model(ms, W_PRIMARY), "W3": read_model(ms, W_PILE)}
        out[name]["tau"] = fit_tau(ms)
    return out


def markdown(res: dict) -> str:
    f = lambda x, nd=2: "-" if x is None else f"{x:.{nd}f}"
    L = ["| Model | Window | Moments kept | Pairs | Same job | Predictor | Expected | 95% range if every agent chose alone | Real count is | AUC (95% interval) | Log-lik. inside minus it (95% interval) |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for name, r in res.items():
        for w in ("W10", "W3"):
            x = r[w]
            for p in PREDICTORS:
                q = x["predictors"][p]
                d = x["predictors"]["inside"].get(f"loglik_minus_{p}")
                L.append(f"| {name} | {w[1:]} s | {x['moments']} | {x['pairs']} | {x['collide']} | {p} | {f(q['expected'], 1)} | {f(q['range'][0], 0)} to {f(q['range'][1], 0)} | **{q['status']}** | {f(q['auc'])} ({f(q['auc_ci'][0])} to {f(q['auc_ci'][1])}) | "
                         + ("-" if d is None else f"{f(d[0], 1)} ({f(d[1], 1)} to {f(d[2], 1)})") + " |")
    L += ["", "Moments dropped before any test: " + "; ".join(f"{n}: " + (", ".join(f"{v} {k}" for k, v in r["dropped"].items()) or "none") for n, r in res.items()) + "."]
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--captures", required=True)
    ap.add_argument("--out")
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    res = run(Path(a.captures))
    text = markdown(res)
    print(text)
    if a.out:
        Path(a.out).write_text(text + "\n", encoding="utf-8")
    if a.json:
        Path(a.json).write_text(json.dumps(res, indent=1, default=float), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
