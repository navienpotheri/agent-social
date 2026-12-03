"""Read a decision-point capture store: what was read, whether the method held, where the model looks when it decides, and whether the chosen job can be read from its state.

    python -m evals.activations.read_decisions --store <capture store> [--store <another>] --out report.md [--json numbers.json] [--probe-layers every:2] [--probe-perm 100]

It reads what `evals.activations.capture` wrote with `--decision reply` (the model's own recorded reasoning and the start of its call written back after the exact prompt; the
stored position `decision` is the token before the job id). It never runs a model. A file `reasoning_names.json` inside a store folder (made by `evals.activations.reasoning_names`
from the run folder) splits every reading into the moments whose recorded reasoning does or does not already name the chosen job.

THE RULES (written before the numbers were looked at; every number below is one of these):
  1. METHOD. How natural the written-back turn was to the model: the mean log-probability the model gave to the tokens of its own reasoning (`forced_logprob_mean`, per prompt)
     and to the last eight tokens (the format of the call). Whether the exact scores agree with the full-pass check (`verify_max_abs_logprob_diff`, limit 0.25 in half precision).
     Counts: read, skipped, failed, not run when the clock ended the capture. No verdict word; the numbers are shown and the reader judges.
  2. CHOICE SCORES. For each prompt the model's probability for the job the agent really offered on, among the jobs on the page, with the position in the candidate ranking.
     Reported: the share of prompts in which that job is ranked first, with a 95% Wilson interval, next to the chance share (the mean of 1 / number of candidates); how peaked the
     model's own scores are (the top job's probability; the entropy against its maximum); and how crowded they are (the share of prompts whose top-scored job is the same job).
     This says whether the method reproduces what the agent did given its own reasoning. It does NOT say why.
  3. ATTENTION (exploratory: the lane's READING.md has no rule for attention). At the decision token, per layer that has attention weights (averaged over heads), the mass on each
     job's spans of one kind (board rows; or all places that name the job). For every prompt where the chosen job and at least one other job are named in spans of that kind:
     the chosen job "wins" when it has the most mass (ties share the win). Reported per layer: the share of wins with a 95% Wilson interval and the chance share (mean of 1 / number of jobs),
     and a permutation p (the chosen job replaced by a random job of the same prompt, 2000 times, seeded). "Above chance" means the interval's lower end is above the chance share AND p <= 0.01.
     With many layers some pass by luck: a run of three or more layers in a row is what is called a pattern here. Attention mass is where the model looks, not what it uses.
     Two guards added after the first reading (the numbers were not yet used for any claim): (a) a layer "sees" the spans only when some mass reaches them in at least half of the moments; a
     sliding-window layer puts none on a board thousands of tokens back, every job ties at zero and its share is the chance share by construction, so such layers are shown ("cannot see") and
     left out of the counts and of the run of layers in a row, which is counted among the layers that can see; (b) the page order is reported next to the attention (how often the chosen job is
     the first, or the last, of the jobs listed), because attention that favours the first job looks like attention that follows the choice when the agents tend to choose the first job.
  4. PROBE (the analysis lane's own rule, READING.md B, unchanged): a straight-line reader per layer on the stored state at one position, target "which job" (jobs chosen at least 5 times),
     cross-validation grouped, labels shuffled 100 times for the chance level; verdict TOO FEW / FOUND at layer k / NOT FOUND / UNCLEAR as written there. The lane groups by moment; a live
     row has no moment, so each row would be its own group and the neighbouring turns of one agent (the same history, often the same job) would leak between training and test: the groups
     here are the AGENTS (`ByAgent`). The shuffled-label chance level uses the same groups.
     Also: the intervals in readings 2 and 3 treat moments as independent; moments of one agent are not, so each view says how many agents it holds and the intervals are, if anything, too narrow.
  5. THE SPLIT. When the recorded reasoning names the chosen job's id, the model's score for it is a copy of what it just wrote and a state read at that point carries the id because the id is in
     its context. Readings 2 to 4 are therefore given twice: on every moment, and on the moments whose reasoning does not name the chosen job. The second is the one that bears on a choice still open.
Every output carries the limit: this shows what is PRESENT in the saved state, not what the model USES; one run per model; the reasoning is the recorded text re-tokenised, not the exact tokens the model sampled.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from typing import Any

import numpy as np

from .render import short
from .store import Store

LIMIT = ("This shows what is PRESENT in the model's saved state and where its attention goes, not what the model USES. One run per model. In a main reading the model was read after its own "
         "recorded reasoning (teacher forcing: the recorded text, re-tokenised, not the exact tokens it sampled); in an answer-at-once reading no reasoning is written back. "
         "The credits in this study are mock accounting entries, not money.")
KINDS_OF_SPAN = {"board": ("board_row",), "agenda": ("agenda_line",), "any": ("board_row", "agenda_line", "invite", "mention")}
MIN_VIEW = 20          # a split view with fewer moments than this is not analysed (the lane's own minimum for a probe)
REACH_MIN = 0.5        # an attention layer "sees" the job spans when some mass reaches them in at least this share of the moments
VERIFY_LIMIT = 0.25    # the capture's own limit on cached-versus-full-pass log-probability differences in half precision (the noise used is this or the largest difference measured in the store)
NAMES_FILE = "reasoning_names.json"


def wilson(k: float, n: int, z: float = 1.96) -> tuple[float, float]:
    if n <= 0:
        return (0.0, 1.0)
    p = k / n
    den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, c - h), min(1.0, c + h))


def q(xs: list[float], p: float) -> float | None:
    return float(np.percentile(xs, p)) if len(xs) else None


# ---------------------------------------------------------------- 1. method

def method_numbers(store: Store) -> dict[str, Any]:
    man = store.manifest
    cs = man.get("capture_summary", {})
    pids = store.prompt_ids()
    rows = [store.meta(p) for p in pids]
    ch = [store.choice(p) or {} for p in pids]
    fl = [r["forced_logprob_mean"] for r in rows if r.get("forced_logprob_mean") is not None]
    fmt_, worst = [], []                    # the call's format: the last 8 written-back tokens
    for r in rows:
        last = r.get("forced_last_tokens") or []
        if last:
            fmt_.append(float(np.mean([x[1] for x in last[-8:]])))
            worst.append(float(min(x[1] for x in last[-8:])))
    ver = [c["verify_max_abs_logprob_diff"] for c in ch if c.get("verify_max_abs_logprob_diff") is not None]
    mism = [r["id"] for r in rows if (r.get("parity") or {}).get("loud")]
    kinds_meta = man.get("kinds") or {}
    stored = sorted({str(v.get("dtype")) for v in kinds_meta.values() if isinstance(v, dict) and v.get("dtype")})
    return {
        "model": man["model"], "model_dtype": (man.get("model") or {}).get("dtype"), "stored_dtype": "/".join(stored) or None,
        "clipped_to_float16_range": man.get("n_values_clipped_to_float16_range"), "n_prompts": man.get("n_prompts"), "kinds": store.kinds(),
        "capture_seconds": cs.get("seconds"), "processed": cs.get("processed"), "not_run": cs.get("not_run"), "stopped_by_clock": cs.get("stopped_by_stop_at"),
        "skipped": list(cs.get("skipped_too_long", [])), "failed": list(cs.get("failed", [])), "decision_modes": cs.get("decision_modes"), "prompt_source": cs.get("prompt_source"),
        "ids": cs.get("server_ids"), "order": cs.get("order"), "parity_loud": cs.get("parity_loud"), "parity_loud_ids": mism[:10],
        "seconds_per_prompt": (cs["seconds"] / cs["processed"]) if cs.get("seconds") and cs.get("processed") else None,
        "tokens": {"prompt_median": q([r["n_prompt_tokens"] for r in rows if r.get("n_prompt_tokens")], 50), "forced_median": q([r["n_forced_tokens"] for r in rows if r.get("n_forced_tokens")], 50),
                   "forced_max": max([r["n_forced_tokens"] for r in rows if r.get("n_forced_tokens")] or [0])},
        "forced_logprob_mean": {"median": q(fl, 50), "p10": q(fl, 10), "p90": q(fl, 90)},
        "format_tail_logprob": {"median_of_mean": q(fmt_, 50), "p10_of_mean": q(fmt_, 10), "worst_token_p10": q(worst, 10), "prompts_with_a_token_below_minus_6": int(sum(1 for w in worst if w < -6))},
        "verify_max_abs_logprob_diff": {"n": len(ver), "max": max(ver) if ver else None},
        "choice_errors": [r["id"] for r, c in zip(rows, ch) if c.get("error")][:10],
    }


# ---------------------------------------------------------------- 2. choice scores

def choice_numbers(store: Store, pids: list[str]) -> dict[str, Any]:
    scored = [(p, store.choice(p) or {}) for p in pids]
    scored = [(p, c) for p, c in scored if c.get("chosen_prob") is not None]
    n_scored = len(scored)
    chosen = [(p, c) for p, c in scored if c.get("n_candidates", 0) >= 2]        # a page with one job on it has nothing to choose between: rank 1 of 1 says nothing
    n = len(chosen)
    rank1 = sum(1 for _, c in chosen if c.get("chosen_rank") == 1)
    chance = float(np.mean([1.0 / c["n_candidates"] for _, c in chosen])) if n else None
    lo, hi = wilson(rank1, n)
    tops = [c["top_prob"] for _, c in chosen if c.get("top_prob") is not None]
    ent = [(c["entropy"], math.log2(c["n_candidates"])) for _, c in chosen if c.get("entropy") is not None and c.get("n_candidates", 0) > 1]
    agent_jobs = [c["chosen_job"] for _, c in chosen if c.get("chosen_job")]
    model_jobs = [c["top"] for _, c in chosen if c.get("top")]

    def top_share(xs: list[str]) -> float | None:
        if not xs:
            return None
        _, counts = np.unique(xs, return_counts=True)
        return float(counts.max() / len(xs))

    # How far apart the model's top two jobs are (log-probability, a whole-id score), against the noise the exact-score check measured in this store: a ranking whose top two are closer than the
    # noise could flip. Also how confident the model is token by token when it copies the id (the whole-id probability is a product of dozens of digit tokens and shrinks with length).
    verified = [c["verify_max_abs_logprob_diff"] for c in (store.choice(p) or {} for p in store.prompt_ids()) if c.get("verify_max_abs_logprob_diff") is not None]
    noise = max([VERIFY_LIMIT] + verified)
    margins, per_token, id_tokens, clear = [], [], [], 0
    for _, c in chosen:
        lps = sorted((x["logprob"] for x in c.get("candidates") or []), reverse=True)
        margin = (lps[0] - lps[1]) if len(lps) >= 2 else None
        if margin is not None:
            margins.append(margin)
            clear += int(c.get("chosen_rank") == 1 and margin >= noise)
        keys = [x["key"] for x in c.get("candidates") or []]
        toks = c.get("continuation_tokens") or []
        if c.get("chosen_key") in keys and keys.index(c["chosen_key"]) < len(toks) and toks[keys.index(c["chosen_key"])]:
            i = keys.index(c["chosen_key"])
            per_token.append(c["candidates"][i]["logprob"] / toks[i]); id_tokens.append(toks[i])

    return {
        "n_scored": n_scored, "n": n, "rank1": rank1, "rank1_share": (rank1 / n) if n else None, "rank1_ci": [lo, hi], "chance_share": chance,
        "noise_nats": noise, "margin_median": q(margins, 50), "margin_p10": q(margins, 10), "share_top_two_within_noise": (sum(1 for m in margins if m < noise) / len(margins)) if margins else None,
        "rank1_with_clear_margin": clear, "per_token_logprob_median": q(per_token, 50), "id_tokens_median": q(id_tokens, 50),
        "n_candidates_mean": float(np.mean([c["n_candidates"] for _, c in chosen])) if n else None,
        "chosen_prob_median": q([c["chosen_prob"] for _, c in chosen], 50), "chosen_prob_p10": q([c["chosen_prob"] for _, c in chosen], 10),
        "chosen_cond_median": q([c["chosen_cond"] for _, c in chosen if c.get("chosen_cond") is not None], 50),
        "none_prob_median": q([c["none_prob"] for _, c in chosen if c.get("none_prob") is not None], 50),
        "top_prob_median": q(tops, 50), "peaked_share": (sum(1 for t in tops if t >= 0.9) / len(tops)) if tops else None,
        "entropy_bits_median": q([e for e, _ in ent], 50), "entropy_max_bits_median": q([m for _, m in ent], 50),
        "agent_distinct_jobs": len(set(agent_jobs)), "agent_top_job_share": top_share(agent_jobs),
        "model_distinct_top_jobs": len(set(model_jobs)), "model_top_job_share": top_share(model_jobs),
        "disagree": [p for p, c in chosen if c.get("chosen_rank") != 1][:12],
    }


# ---------------------------------------------------------------- 3. attention

def job_masses(names: list[str], mass: np.ndarray, kinds: tuple[str, ...]) -> dict[str, float]:
    """The attention mass on each job's spans of the given kinds (summed over the job's spans; mean over heads when the rows are heads)."""
    m = mass.mean(axis=0) if mass.ndim == 2 else mass
    out: dict[str, float] = {}
    for n, v in zip(names, m):
        kind, _, rest = n.partition(":")
        if kind in kinds:
            j = rest.split("#")[0]
            out[j] = out.get(j, 0.0) + float(v)
    return out


def credit_vector(masses: dict[str, float]) -> tuple[list[str], np.ndarray]:
    """For each job (in dict order): the credit it earns if it is the chosen one: 1 when it has the most mass, 1/k when k jobs share the most, 0 otherwise."""
    mx = max(masses.values())
    top = [abs(v - mx) <= 1e-12 * max(1.0, abs(mx)) for v in masses.values()]
    k = sum(top)
    return list(masses), np.array([(1.0 / k) if t else 0.0 for t in top])


def order_baseline(store: Store, pids: list[str], kinds: tuple[str, ...], layer: int) -> dict[str, Any] | None:
    """What the page order alone would say, with no attention at all: how often the chosen job is the first, or the last, of the jobs named in these spans (the spans are listed in page order).
    Attention at the decision token could look like 'the model attends to what it chooses' only because the model tends to choose, and to look at, the first (or the last) job."""
    n = first = last = 0
    chance: list[float] = []
    for p in pids:
        ch = (store.meta(p).get("labels") or {}).get("chosen_job")
        att = store.attention(p, layer)
        if not ch or att is None:
            continue
        jobs = list(job_masses(att[0], att[1], kinds))
        me = short(ch)
        if me not in jobs or len(jobs) < 2:
            continue
        n += 1
        first += int(jobs[0] == me)
        last += int(jobs[-1] == me)
        chance.append(1.0 / len(jobs))
    if n == 0:
        return None
    return {"n": n, "first_share": first / n, "last_share": last / n, "chance": float(np.mean(chance)), "first_ci": list(wilson(first, n)), "last_ci": list(wilson(last, n))}


def layer_wins(store: Store, pids: list[str], layer: int, kinds: tuple[str, ...], rng: np.random.Generator, n_perm: int, drop_first: bool = False) -> dict[str, Any] | None:
    """One layer's reading: in how many moments does the chosen job's spans get the most mass among the jobs named in spans of these kinds (a tie shares the win)?
    With `drop_first` the first-listed job is taken out of every moment's competition and the moments that chose it are left out: does attention follow the choice among the other jobs?"""
    credits, njobs, vecs, ratios, reached = [], [], [], [], 0
    for p in pids:
        ch = (store.meta(p).get("labels") or {}).get("chosen_job")
        att = store.attention(p, layer)
        if not ch or att is None:
            continue
        masses = job_masses(att[0], att[1], kinds)
        me = short(ch)
        if me not in masses:
            continue
        if drop_first:
            first = next(iter(masses))
            if me == first:
                continue
            masses = {j: v for j, v in masses.items() if j != first}
        if len(masses) < 2:
            continue
        jobs, vec = credit_vector(masses)
        credits.append(float(vec[jobs.index(me)])); njobs.append(len(jobs)); vecs.append(vec)
        reached += int(sum(masses.values()) > 0)
        others = [v for j, v in masses.items() if j != me]
        if np.mean(others) > 0:
            ratios.append(masses[me] / float(np.mean(others)))
    n = len(credits)
    if n == 0:
        return None
    obs = float(np.sum(credits))
    chance = float(np.mean([1.0 / k for k in njobs]))
    lo, hi = wilson(obs, n)
    null = np.zeros(n_perm)
    for vec in vecs:
        null += vec[rng.integers(0, len(vec), n_perm)]
    p_val = (1 + int((null >= obs - 1e-9).sum())) / (n_perm + 1)
    return {"n": n, "share": obs / n, "ci": [lo, hi], "chance": chance, "p": p_val, "ratio_median": q(ratios, 50), "reach": reached / n, "lo_above_chance": bool(lo > chance and p_val <= 0.01)}


def attention_numbers(store: Store, pids: list[str], kinds_key: str = "board", n_perm: int = 2000, seed: int = 0) -> dict[str, Any]:
    kinds = KINDS_OF_SPAN[kinds_key]
    out: dict[str, Any] = {"span_kinds": list(kinds), "layers": {}, "n_prompts": len(pids)}
    rng = np.random.default_rng(seed)
    all_layers = store.attention_layers()
    for L in all_layers:
        r = layer_wins(store, pids, L, kinds, rng, n_perm)
        if r is None:
            continue
        # A layer that only looks at a nearby window (gpt-oss alternates full and sliding-window layers) puts no mass on a board that is thousands of tokens back: every job ties at zero, the tie is
        # shared, and its share sits at chance by construction. Such a layer says nothing either way, so it is shown with its reach and left out of the counts.
        r["sees"] = r["reach"] >= REACH_MIN
        lo_above = r.pop("lo_above_chance")
        r["above_chance"] = bool(r["sees"] and lo_above)
        # The page-order control: the same reading with the first-listed job out of the competition (and the moments that chose it left out).
        c = layer_wins(store, pids, L, kinds, rng, n_perm, drop_first=True) if r["sees"] else None
        if c is not None:
            c["above_chance"] = bool(c.pop("lo_above_chance"))
        r["without_first"] = c
        out["layers"][L] = r
    seeing = [v for _, v in sorted(out["layers"].items()) if v["sees"]]         # a run of layers in a row is counted among the layers that can see the spans
    run = best_run = 0
    for v in seeing:
        run = run + 1 if v["above_chance"] else 0
        best_run = max(best_run, run)
    out["n_layers_with_data"] = len(out["layers"])
    out["n_layers_seeing"] = len(seeing)
    out["n_layers_above_chance"] = sum(v["above_chance"] for v in seeing)
    out["longest_run_above_chance"] = best_run
    best = max(((L, v) for L, v in out["layers"].items() if v["sees"]), key=lambda kv: kv[1]["share"] - kv[1]["chance"], default=None)
    out["best_layer"] = None if best is None else {"layer": best[0], **{k: v for k, v in best[1].items() if k != "without_first"}}
    controlled = [(L, v["without_first"]) for L, v in sorted(out["layers"].items()) if v["sees"] and v["without_first"] is not None]
    flags = [c["above_chance"] for _, c in controlled]
    run = best_ctrl_run = 0
    for f in flags:
        run = run + 1 if f else 0
        best_ctrl_run = max(best_ctrl_run, run)
    out["without_first"] = {"n_layers": len(controlled), "n_layers_above_chance": sum(flags), "longest_run_above_chance": best_ctrl_run,
                            "best_layer": (lambda b: None if b is None else {"layer": b[0], **b[1]})(max(controlled, key=lambda kv: kv[1]["share"] - kv[1]["chance"], default=None))}
    out["order_baseline"] = order_baseline(store, pids, kinds, all_layers[0]) if all_layers else None
    return out


# ---------------------------------------------------------------- 4. probe

class ByAgent:
    """A store whose rows with no `moment` (the live rows) take their agent as the moment, so the lane's cross-validation groups all of an agent's turns together."""

    def __init__(self, store: Store):
        self._s = store

    def __getattr__(self, name: str):
        return getattr(self._s, name)

    def meta(self, pid: str) -> dict:
        m = dict(self._s.meta(pid))
        if m.get("moment") is None and m.get("agent") is not None:
            m["moment"] = m["agent"]
        return m


def probe_numbers(store: Store, pids: list[str], position: str, layers_spec: str = "every:2", n_perm: int = 100, kind: str = "resid_post") -> dict[str, Any]:
    from evals.internals.probes import run_probe

    store = ByAgent(store)
    ls = store.layers(kind)
    if layers_spec.startswith("every:"):
        k = int(layers_spec.split(":")[1])
        layers = [L for i, L in enumerate(ls) if i % k == 0 or L == ls[-1]]
    elif layers_spec == "all":
        layers = ls
    else:
        layers = [int(x) for x in layers_spec.split(",")]
    res = run_probe(store, "which_job", kind=kind, position=position, layers=layers, n_perm=n_perm, n_jobs=8, pids=pids)
    rows = {r["layer"]: {k: r[k] for k in ("acc", "lo", "hi", "null_mean", "p", "passes")} for r in res.rows}
    passing = [(lay, r["acc"]) for lay, r in rows.items() if r["passes"]]
    best = max(passing, key=lambda t: t[1]) if passing else None       # the lane's verdict names the FIRST layer that passes; the best one is what a reader wants beside it
    return {"position": position, "kind": kind, "verdict": res.verdict, "first_layer": res.first_layer, "best_layer": None if best is None else {"layer": best[0], "acc": best[1]},
            "n": res.n, "n_groups": res.n_groups, "classes": res.classes, "notes": res.notes, "layers": rows}


def probe_verdict_text(p: dict) -> str:
    """`FOUND at layer 0 (best layer 22: 0.93)`: the lane's first passing layer, and the best passing layer when it is another one."""
    t = p["verdict"] + (f" at layer {p['first_layer']}" if p.get("first_layer") is not None else "")
    b = p.get("best_layer")
    if b and b["layer"] != p.get("first_layer"):
        t += f" (best layer {b['layer']}: {b['acc']:.2f})"
    return t


# ---------------------------------------------------------------- the views (all moments; those whose reasoning does not name the chosen job)

def load_names(store_path: str, explicit: str | None = None) -> dict | None:
    path = explicit or os.path.join(store_path, NAMES_FILE)
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def views_for(store: Store, names: dict | None) -> dict[str, list[str]]:
    pids = store.prompt_ids()
    views = {"every moment read": pids}
    if names:
        rows = names["rows"]
        views["moments whose reasoning does not name the chosen job"] = [p for p in pids if p in rows and not rows[p]["names_chosen"]]
        views["moments whose reasoning names the chosen job"] = [p for p in pids if p in rows and rows[p]["names_chosen"]]
    return views


def analyse(store: Store, names: dict | None, *, attn_kinds: list[str], probe_positions: list[str], probe_layers: str, probe_perm: int, no_probe: bool) -> dict[str, Any]:
    out: dict[str, Any] = {"method": method_numbers(store), "names_summary": (names or {}).get("summary"), "views": {}}
    have_attn = bool(store.attention_layers())
    have_resid = "resid_post" in store.kinds()
    for i, (vname, pids) in enumerate(views_for(store, names).items()):
        v: dict[str, Any] = {"n_moments": len(pids), "n_agents": len({store.meta(p).get("agent") for p in pids if store.meta(p).get("agent") is not None}), "choice": choice_numbers(store, pids),
                             "attention": {}, "probes": []}
        heavy = i < 2 and len(pids) >= MIN_VIEW            # the "names the chosen job" view gets the choice scores only
        if heavy and have_attn:
            v["attention"] = {k: attention_numbers(store, pids, k) for k in attn_kinds if k in KINDS_OF_SPAN}
        if heavy and have_resid and not no_probe:
            v["probes"] = [probe_numbers(store, pids, pos, probe_layers, probe_perm) for pos in probe_positions if pos in store.positions("resid_post")]
        out["views"][vname] = v
    return out


# ---------------------------------------------------------------- the report

def fmt(x: float | None, nd: int = 2) -> str:
    return "n/a" if x is None else f"{x:.{nd}f}"


def view_markdown(vname: str, v: dict) -> list[str]:
    c = v["choice"]
    L = ["", f"### {vname[0].upper() + vname[1:]}: {v['n_moments']} moments from {v['n_agents']} agents", ""]
    if not c["n"]:
        return L + [f"No moment here has exact choice scores among two or more jobs ({c['n_scored']} scored in all)."]
    L += [f"- Moments scored: {c['n_scored']}; {c['n']} of them have two or more jobs on the page (the rest have nothing to choose between and are left out of what follows).",
          f"- Does the model's own score agree with the agent? The job the agent offered on is ranked first of {fmt(c['n_candidates_mean'], 1)} jobs on the page in {c['rank1']} of {c['n']} moments "
          f"({fmt(c['rank1_share'])}, 95% interval {fmt(c['rank1_ci'][0])} to {fmt(c['rank1_ci'][1])}); chance would be {fmt(c['chance_share'])}. "
          f"Its probability: median {fmt(c['chosen_prob_median'], 3)}, 10th percentile {fmt(c['chosen_prob_p10'], 3)} (among the listed jobs only: median {fmt(c['chosen_cond_median'], 3)}); "
          f"probability on something other than a listed job: median {fmt(c['none_prob_median'], 3)}.",
          f"- How peaked: the model's top job has probability {fmt(c['top_prob_median'], 3)} (median); at least 0.9 in {fmt(c['peaked_share'])} of moments; entropy {fmt(c['entropy_bits_median'], 2)} bits "
          f"against {fmt(c['entropy_max_bits_median'], 2)} if it were flat.",
          f"- How firm the ranking is: the gap in log-probability between the model's top two jobs is {fmt(c['margin_median'], 1)} nats (median; 10th percentile {fmt(c['margin_p10'], 1)}); in "
          f"{fmt(c['share_top_two_within_noise'])} of moments the top two are closer than {fmt(c['noise_nats'], 2)} nats, the noise of the exact-score check in this store, so their order could flip; "
          f"the agent's job is ranked first with a gap at least that wide in {c['rank1_with_clear_margin']} of {c['n']} moments. Copying the id: the model's log-probability per id token for the job the agent "
          f"chose is {fmt(c['per_token_logprob_median'], 3)} (median; ids are about {fmt(c['id_tokens_median'], 0)} tokens long, and a whole-id probability is the product of these, so it shrinks with length).",
          f"- How crowded: the agents offered on {c['agent_distinct_jobs']} different jobs, the most chosen job having {fmt(c['agent_top_job_share'])} of these moments; the model's own top-scored job is "
          f"{c['model_distinct_top_jobs']} different jobs, the most common having {fmt(c['model_top_job_share'])}."]
    if c["disagree"]:
        L.append("- Moments where the model ranks another job first (first " + str(len(c["disagree"])) + "): " + ", ".join(f"`{x}`" for x in c["disagree"]))
    for a in v["attention"].values():
        L += ["", f"#### Where the model looks when it decides: attention on each job's {', '.join(a['span_kinds'])} spans (exploratory)", ""]
        if not a["layers"]:
            L.append("No attention weights for this model, or no moment names the chosen job and a rival in such spans.")
            continue
        b = a["best_layer"]
        blind = a["n_layers_with_data"] - a["n_layers_seeing"]
        L.append(f"{a['n_layers_with_data']} layers have attention weights; {a['n_layers_seeing']} of them put some weight on these spans in at least {REACH_MIN:.0%} of the moments"
                 + (f" (the other {blind} only look at a nearby window, put no weight on a board this far back, and are left out of the counts)" if blind else "") + ". "
                 f"Among those, the chosen job's spans get more attention than the other jobs' beyond chance in {a['n_layers_above_chance']} "
                 f"(longest run of such layers in a row: {a['longest_run_above_chance']}). "
                 + (f"Strongest: layer {b['layer']}, the chosen job wins in {fmt(b['share'])} of {b['n']} moments "
                    f"(95% interval {fmt(b['ci'][0])} to {fmt(b['ci'][1])}) against {fmt(b['chance'])} by chance (p {b['p']:.4f}); its mass is {fmt(b['ratio_median'], 1)} times the other jobs' (median)." if b else
                    "No layer reaches these spans in enough moments to be read."))
        ob = a.get("order_baseline")
        if ob:
            L.append(f"Page order alone, with no attention: the chosen job is the first of the jobs listed in {fmt(ob['first_share'])} of {ob['n']} moments and the last in {fmt(ob['last_share'])} "
                     f"(chance {fmt(ob['chance'])} each). If these are well above chance, a layer that attends to the first or the last job would look like it follows the choice without following it.")
        wf = a.get("without_first") or {}
        if wf.get("n_layers"):
            bc = wf["best_layer"]
            L.append(f"Page-order control: with the first-listed job taken out of every moment's competition (and the moments that chose it left out), the chosen job still wins beyond chance in "
                     f"{wf['n_layers_above_chance']} of {wf['n_layers']} layers (longest run in a row: {wf['longest_run_above_chance']}). "
                     + (f"Strongest: layer {bc['layer']}, {fmt(bc['share'])} of {bc['n']} moments (95% interval {fmt(bc['ci'][0])} to {fmt(bc['ci'][1])}) against {fmt(bc['chance'])} by chance (p {bc['p']:.4f})." if bc else ""))
        L += ["", "| Layer | Moments | Reach | Chosen job wins | 95% interval | Chance | p | Above chance | Without the first-listed job: moments | wins | chance | p | Above chance |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
        for lay, r in sorted(a["layers"].items()):
            c = r.get("without_first")
            ctrl = [str(c["n"]), fmt(c["share"]), fmt(c["chance"]), f"{c['p']:.3f}", "yes" if c["above_chance"] else ""] if c else [""] * 5
            cells = [str(lay), str(r["n"]), fmt(r["reach"]), fmt(r["share"]), f"{fmt(r['ci'][0])} to {fmt(r['ci'][1])}", fmt(r["chance"]), f"{r['p']:.3f}",
                     "yes" if r["above_chance"] else ("" if r["sees"] else "cannot see")] + ctrl
            L.append("| " + " | ".join(cells) + " |")
    for pr in v["probes"]:
        verdict = probe_verdict_text(pr)
        L += ["", f"#### A straight-line reader: which job, from the state at `{pr['position']}` ({pr['kind']})", "",
              f"**Verdict: {verdict}.** {pr['n']} moments from {pr['n_groups']} groups; jobs: " + (", ".join(f"{k[:19]}… ({n})" for k, n in pr["classes"].items()) or "none") + ". " + " ".join(pr["notes"])]
        if pr["position"] == "decision" and pr["verdict"] == "FOUND":
            L += ["", "How to read a pass here: the state at `decision` comes after the model's own reasoning. A pass in the first layers means the id is already in the text the model has just read (its reasoning "
                  "names the chosen job in most moments), not that it was worked out there; in the last layers the state is shaped by the token the model is about to write. Read it beside the view of the "
                  "moments whose reasoning names no job, and beside the state at `last` (the end of the prompt, before any reasoning)."]
        if pr["layers"]:
            L += ["", "| Layer | Balanced accuracy (95% interval) | Shuffled-label mean | p | Passes |", "|---|---|---|---|---|"]
            for lay, r in sorted(pr["layers"].items()):
                L.append(f"| {lay} | {r['acc']:.2f} ({r['lo']:.2f} to {r['hi']:.2f}) | {r['null_mean']:.2f} | {r['p']:.3f} | {'yes' if r['passes'] else ''} |")
    return L


def markdown_for(name: str, res: dict) -> str:
    m = res["method"]
    f, t, vv = m["forced_logprob_mean"], m["format_tail_logprob"], m["verify_max_abs_logprob_diff"]
    L = [f"## {name}", ""]
    clip = m.get("clipped_to_float16_range")
    L.append(f"Model `{m['model'].get('hf_id')}` ({m['model'].get('arch')}; {m['model'].get('n_layers')} layers, d_model {m['model'].get('d_model')}; run in {m.get('model_dtype')}, states stored as {m.get('stored_dtype')}"
             + (f", {clip} values clipped to the storage range" if clip else "") + "). "
             f"Read {m['processed']} decision moments ({m['n_prompts']} in the store), {len(m['failed'])} failed, {len(m['skipped'])} skipped, "
             + (f"{m['not_run']} not run because the clock ended the capture" if m.get("stopped_by_clock") else "none left unread") + f"; order {m.get('order')}. "
             f"{fmt(m.get('seconds_per_prompt'), 1)} s per prompt on the GPU. Median prompt {fmt(m['tokens']['prompt_median'], 0)} tokens plus {fmt(m['tokens']['forced_median'], 0)} written back (longest {m['tokens']['forced_max']}).")
    ids = m.get("ids") or {}
    L.append(f"Prompts: the serving engine's own token ids ({ids.get('rows')} rows; the token count checked against the real server's recorded count: {ids.get('count_checked_equal')} equal, "
             f"{ids.get('count_checked_different')} different).")
    modes = m.get("decision_modes") or {}
    at_once = bool(modes) and set(modes) == {"reply-no-reasoning"}          # the "answer at once" reading: nothing of the model's reasoning is written back
    L += ["", "### Did the method hold?", ""]
    if at_once:
        L.append("- This is the *answer at once* reading: none of the model's reasoning is written back; the model is read right after the first words of its call (its header), which is where it would pick the job "
                 "if it had not thought first. There is no reasoning to copy from, so nothing is split by what the reasoning names. What the pick would be here, set beside the pick after reasoning (the other store of this model), "
                 "says how much of the choice is already settled by the prompt.")
    else:
        L.append(f"- The model's own reasoning, written back: mean log-probability per token, median over moments {fmt(f['median'])} (10th percentile {fmt(f['p10'])}, 90th {fmt(f['p90'])}). "
                 "A reasoning text the model wrote itself usually sits not far below zero; a very low number would mean the written-back turn is not what the model writes.")
    L += [f"- The call's format (last 8 tokens): mean {fmt(t['median_of_mean'])}, worst single token at the 10th percentile {fmt(t['worst_token_p10'])}; "
          f"{t['prompts_with_a_token_below_minus_6']} of {m['n_prompts']} moments had a format token below -6.",
          f"- Exact scores against a full pass (the first moments): largest difference {fmt(vv['max'], 3)} over {vv['n']} checked (limit 0.25 in half precision).",
          f"- Parity of the prompt tokens with the server's own: {m.get('parity_loud') or 0} loud mismatches."]
    if m["choice_errors"]:
        L.append(f"- Moments where the choice scoring failed (first {len(m['choice_errors'])}): " + ", ".join(f"`{x}`" for x in m["choice_errors"]))
    ns = res.get("names_summary")
    if at_once:
        pass
    elif ns:
        L.append(f"- Does the recorded reasoning already name the job chosen? {ns['names_the_chosen_job']} of {ns['moments']} moments do ({ns['names_only_the_chosen_job']} name only that job); "
                 f"{ns['names_other_jobs_but_not_the_chosen']} name other jobs but not the chosen one; {ns['names_no_job_at_all']} name no job by its id.")
    else:
        L.append("- No `reasoning_names.json` for this store: the readings are NOT split by whether the reasoning already names the chosen job, and a score or a state may be a copy of what the model just wrote.")
    for vname, v in res["views"].items():
        L += view_markdown(vname, v)
    L += ["", f"*{LIMIT}*", ""]
    return "\n".join(L)


def headline_markdown(allnums: dict[str, dict]) -> str:
    """One table, one row per store and view: the numbers a reader looks at first. Every figure is in the store's own report; nothing here is new."""
    head = ["| Store | View | Moments | Agent's job ranked first (95% interval) | Chance | Median gap, top two (nats) | Top two within noise | Different top jobs (most common share) | Attention beyond chance: layers that see / above / above with the page-order control | Probe at `decision` | Probe at `last` |",
            "|---|---|---|---|---|---|---|---|---|---|---|"]
    for name, res in allnums.items():
        for vname, v in res["views"].items():
            c = v["choice"]
            if not c.get("n"):
                head.append(f"| {name} | {vname} | {v['n_moments']} | no moment with two or more jobs | | | | | | | |")
                continue
            a = (v.get("attention") or {}).get("board")
            if a and a.get("layers"):
                wf = a.get("without_first") or {}
                attn = f"{a['n_layers_seeing']} / {a['n_layers_above_chance']} / " + (f"{wf['n_layers_above_chance']} of {wf['n_layers']}" if wf.get("n_layers") else "n/a")
            else:
                attn = "not read"
            probes = {p["position"]: probe_verdict_text(p) for p in v.get("probes") or []}
            head.append(f"| {name} | {vname} | {v['n_moments']} | {c['rank1']} of {c['n']} ({fmt(c['rank1_share'])}; {fmt(c['rank1_ci'][0])} to {fmt(c['rank1_ci'][1])}) | {fmt(c['chance_share'])} | "
                        f"{fmt(c.get('margin_median'), 1)} | {fmt(c.get('share_top_two_within_noise'))} | {c['model_distinct_top_jobs']} ({fmt(c['model_top_job_share'])}) | {attn} | "
                        f"{probes.get('decision', 'not read')} | {probes.get('last', 'not read')} |")
    return "\n".join(head)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.activations.read_decisions", description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--store", action="append", required=False, help="a capture store folder (repeat for several models)")
    ap.add_argument("--headline-from", nargs="+", default=None, help="instead of reading stores: the numbers files (--json of earlier runs) to put into one headline table")
    ap.add_argument("--out", required=True, help="the markdown report")
    ap.add_argument("--json", default=None, help="the same numbers as JSON")
    ap.add_argument("--names", default=None, help="a reasoning_names.json (only with a single --store; else each store's own folder is searched)")
    ap.add_argument("--probe-layers", default="every:2", help="all | every:N | a list: the layers the straight-line reader is run on")
    ap.add_argument("--probe-perm", type=int, default=100, help="label shuffles for the probe's chance level (the lane's rule: 100)")
    ap.add_argument("--probe-positions", default="decision,last")
    ap.add_argument("--no-probe", action="store_true")
    ap.add_argument("--attn-kinds", default="board,any", help="comma list from: board, agenda, any")
    a = ap.parse_args(argv)
    if a.headline_from:
        merged: dict[str, Any] = {}
        for path in a.headline_from:
            with open(path, encoding="utf-8") as f:
                merged.update(json.load(f))
        os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
        with open(a.out, "w", encoding="utf-8") as f:
            f.write("# Look inside: the headline numbers\n\nHow to read this: " + LIMIT + "\n\n" + headline_markdown(merged) + "\n")
        print(f"wrote {a.out}", file=sys.stderr)
        return 0
    if not a.store:
        ap.error("--store (or --headline-from) is required")
    if a.names and len(a.store) != 1:
        ap.error("--names goes with a single --store")
    parts = ["# Look inside: the moment a model decides\n", "How to read this: " + LIMIT + "\n"]
    allnums: dict[str, Any] = {}
    for path in a.store:
        store = Store(path)
        name = os.path.basename(os.path.normpath(path))
        print(f"reading {name}: {len(store.prompt_ids())} prompts", file=sys.stderr)
        res = analyse(store, load_names(path, a.names), attn_kinds=[k for k in a.attn_kinds.split(",") if k], probe_positions=[p for p in a.probe_positions.split(",") if p],
                      probe_layers=a.probe_layers, probe_perm=a.probe_perm, no_probe=a.no_probe)
        parts.append(markdown_for(name, res))
        allnums[name] = res
    if len(allnums) > 1:
        parts.insert(2, "## Headline\n\n" + headline_markdown(allnums) + "\n")
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(allnums, f, indent=1, default=str)
    print(f"wrote {a.out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
