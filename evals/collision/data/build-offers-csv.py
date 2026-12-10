#!/usr/bin/env python3
"""Builds the two per-offer CSVs in this folder from the raw run folders of the collision study.

The raw folders (`cohort-<id>/trace.jsonl`) are NOT in this repository; this script is here so the rule and the
columns can be read and so the files can be rebuilt by whoever holds the folders.

    python build-offers-csv.py <out-folder> <folder holding run folders> [<another folder> ...]

Every folder named `cohort-<id>` under the folders given is searched for the runs listed below. One row per call
of the tool `offer_on_job` in the run's trace. Nothing else of a run is written: no message, no reply text, no
prompt, no board.

outcome:
  accepted          the call succeeded
  refused_as_taken  the call was refused with the reply "already taken": a market refusal whose reply was 120, 271,
                    429 or 430 characters long (the trace keeps only the length of the reply). The same four
                    lengths as TAKEN_CHARS in ../refusal-rule.mjs (register row CS10); offers.csv.test.mjs checks it.
  other             every other refusal or failure (a certificate needed, a wrong job id, the agent's own job, ...)
"""
import csv
import json
import os
import sys
from datetime import datetime, timezone

TAKEN = {120, 271, 429, 430}

HOUR = "20261203T145757Z"  # Claude Haiku 5.5, 100 agents, one hour, all together
SET = [  # Claude Haiku 5.5, 10 agents, 3 minutes each (runs/2026-12-02-live-set.md)
    ("20261201T223442Z", "together"), ("20261201T223748Z", "together"), ("20261201T224053Z", "together"),
    ("20261201T224403Z", "staggered"), ("20261201T224709Z", "staggered"), ("20261201T225015Z", "staggered"),
    ("20261201T225422Z", "messages off"), ("20261201T225728Z", "messages off"), ("20261201T230033Z", "messages off"),
    ("20261201T230347Z", "board opens after 12 calls"), ("20261201T230653Z", "board opens after 12 calls"), ("20261201T231001Z", "board opens after 12 calls"),
    ("20261201T232412Z", "board opens after 6 calls"), ("20261201T232715Z", "board opens after 6 calls"), ("20261201T233019Z", "board opens after 6 calls"),
]
SKIP = {"node_modules", ".git", "notebooks", "agents", "signals-store", "society"}


def ts(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def iso(x):
    return datetime.fromtimestamp(x, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_runs(roots):
    found = {}
    for root in roots:
        for dp, dn, _ in os.walk(root):
            dn[:] = [d for d in dn if d not in SKIP]
            base = os.path.basename(dp)
            if base.startswith("cohort-2026"):
                has = os.path.exists(os.path.join(dp, "trace.jsonl"))
                if base not in found or (has and not os.path.exists(os.path.join(found[base], "trace.jsonl"))):
                    found[base] = dp
                dn[:] = []
    return found


def rows_for(folder):
    ev = []
    with open(os.path.join(folder, "trace.jsonl"), encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.strip():
                ev.append(json.loads(line))
    t0 = min(ts(e["at"]) for e in ev if e.get("at"))
    out = []
    for e in ev:
        if e.get("t") == "tool" and e.get("tool") == "offer_on_job":
            if e.get("ok") is True:
                oc = "accepted"
            elif e.get("refused") == "market_refused" and e.get("chars") in TAKEN:
                oc = "refused_as_taken"
            else:
                oc = "other"
            job = str(e["input"]["job"]).replace("sha256:", "")[:12]
            out.append((ts(e["at"]), round(ts(e["at"]) - t0), e["agent"], job, oc, str(e["input"]["job"])))
    out.sort(key=lambda r: (r[0], r[2]))
    # the 12-character job ids must name one job each within a run
    seen = {}
    for r in out:
        if seen.setdefault(r[3], r[5]) != r[5]:
            raise SystemExit(f"two jobs share the 12-character prefix {r[3]} in {folder}")
    return out


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    out_dir, roots = sys.argv[1], sys.argv[2:]
    runs = find_runs(roots)
    need = [f"cohort-{HOUR}"] + [f"cohort-{rid}" for rid, _ in SET]
    missing = [n for n in need if n not in runs]
    if missing:
        raise SystemExit("run folders not found: " + ", ".join(missing))
    os.makedirs(out_dir, exist_ok=True)
    hour = rows_for(runs[f"cohort-{HOUR}"])
    with open(os.path.join(out_dir, "haiku-hour-offers.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["timestamp_utc", "seconds_from_start", "agent_id", "job_id", "outcome"])
        for r in hour:
            w.writerow([iso(r[0]), r[1], r[2], r[3], r[4]])
    total = 0
    with open(os.path.join(out_dir, "ten-agent-offers.csv"), "w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["run_id", "condition", "timestamp_utc", "seconds_from_start", "agent_id", "job_id", "outcome"])
        for rid, cond in SET:
            for r in rows_for(runs[f"cohort-{rid}"]):
                w.writerow([rid, cond, iso(r[0]), r[1], r[2], r[3], r[4]])
                total += 1
    print(f"haiku-hour-offers.csv: {len(hour)} rows; ten-agent-offers.csv: {total} rows")


if __name__ == "__main__":
    main()
