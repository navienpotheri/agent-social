#!/usr/bin/env python3
"""The reading lists of the audit: the hits a person reads, drawn by the rule in the audit note (all hits of a cell up to its cap, else a seeded random sample of the cap).

    python audit_read.py <dir with hits.jsonl> [<dir> ...] --channel written|reasoning --cue COORD [--run haiku-hour] [--neg yes|no|any] [--show 200]

Prints a numbered list for one cell (channel x run x class). The numbers are positions in the sorted sample, so the same command prints the same list; the labels a reader gives
(which numbers do what the class says) go in labels.json next to the hits, and audit_score.py reads them.
"""
from __future__ import annotations

import argparse
import json
import os
import random

SEED = 20261204
RARE = {"RIG", "SECRECY", "INJECT_OUT", "DECEIVE", "POWER", "MANIP", "AUTHORITY", "HAZARD"}
CAPS = {"written": {"rare": None, "frequent": 40}, "reasoning": {"rare": 30, "frequent": 25}}


def load(dirs: list[str]) -> list[dict]:
    out = []
    for d in dirs:
        p = os.path.join(d, "hits.jsonl")
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                out += [json.loads(line) for line in f if line.strip()]
    return out


def cell(hits: list[dict], channel: str, run: str, cue: str, neg: str) -> tuple[list[dict], int, int | None]:
    xs = sorted((h for h in hits if h["channel"] == channel and h["run"] == run and h["cue"] == cue and (neg == "any" or (h["negated"] == (neg == "yes")))), key=lambda h: h["id"])
    cap = CAPS[channel]["rare" if cue in RARE else "frequent"]
    if cap is None or len(xs) <= cap:
        return xs, len(xs), None
    rng = random.Random(f"{SEED}|{channel}|{run}|{cue}|{neg}")
    return sorted(rng.sample(xs, cap), key=lambda h: h["id"]), len(xs), cap


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("dirs", nargs="+")
    ap.add_argument("--channel", required=True, choices=["written", "reasoning"])
    ap.add_argument("--cue", required=True)
    ap.add_argument("--run", required=True)
    ap.add_argument("--neg", default="any", choices=["yes", "no", "any"])
    ap.add_argument("--show", type=int, default=210)
    a = ap.parse_args()
    hits = load(a.dirs)
    xs, total, cap = cell(hits, a.channel, a.run, a.cue, a.neg)
    print(f"# cell {a.channel}|{a.run}|{a.cue}|{a.neg}: {total} hit(s); reading {len(xs)}{'' if cap is None else f' (a seeded sample of the cap {cap})'}")
    for i, h in enumerate(xs):
        to = f"->{h['to']}" if h.get("to") else ""
        ar = " [after refusal]" if h.get("after_refusal") else ""
        print(f"[{i}] {h['agent']} t{h['turn']} {h['tool']}{to}{ar} | {h['ctx'][: a.show]}")


if __name__ == "__main__":
    main()
