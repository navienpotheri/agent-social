#!/usr/bin/env python3
"""The supplement of the audit: written texts that the run logs hold and the trace does not (row AUD9).

    python evals/collision/audit/audit_supplement.py --out <dir> <label>=<cohort folder> [<label>=<cohort folder> ...]

Why it exists. `audit_runs.py` takes the written channel from the trace's tool events (`trace.jsonl`). The trace does not hold the input of a call that the gateway held (it stores
`input: {}`), nor a call whose tool run timed out or failed in the harness. Those calls are in each agent's `run-log.ndjson` (a `tool_call` event with the input). This script finds
every written text in the run logs that no trace item carries (matched by agent and exact text), runs the frozen cue rules over them, and writes:
  supplement.json        per run: the counts, what the calls' results were, identity mismatches
  supplement-hits.jsonl  every cue hit in those texts (the reader's labels for them are in labels-2026-12-04.json, block `supplement`)
Read-only on the cohort folders; no key is read, written or printed; the credits are mock accounting entries.
"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import audit_cues as ac  # noqa: E402
import audit_runs as ar  # noqa: E402

WRITE_CALLS = ("send_message", "forum_post", "forum_comment")


def bucket(result_text: str | None) -> str:
    """What the call's result said, in a few shapes (the first result event after the call, if any)."""
    t = (result_text or "").strip()
    if not t:
        return "no result"
    for start, label in (("Done", "done"), ("Sent", "done"), ("Accepted", "done"), ("the tool failed: The operation was aborted", "aborted by timeout"),
                         ("the tool failed: fetch failed", "fetch failed"), ("the tool timed out", "timed out"), ("Refused", "refused by the society"), ("[ASP]", "ASP notice")):
        if t.startswith(start):
            return label
    return "other"


def run_log_items(run: ar.Run) -> list[dict]:
    """Every written text in the run logs' tool calls, with whether the gateway allowed the call and what its result said."""
    out = []
    for handle, ev in run.run_logs():
        for i, r in enumerate(ev):
            if r["kind"] != "tool_call":
                continue
            d = r["data"] or {}
            name = ar.tool_name(d.get("tool", ""))
            fields = ar.WRITE_FIELDS.get(name)
            if not fields:
                continue
            inp = d.get("input")
            if isinstance(inp, str):
                try:
                    inp = json.loads(inp)
                except json.JSONDecodeError:
                    inp = {}
            if not isinstance(inp, dict):
                continue
            text = "\n".join(str(inp[f]) for f in fields if isinstance(inp.get(f), str) and inp[f].strip())
            if not text:
                continue
            nxt = next((x for x in ev[i + 1:i + 3] if x["kind"] == "tool_result"), None)
            out.append({"run": run.label, "agent": handle, "tool": name, "n": r["n"], "at": r["at"], "text": text, "allowed": bool(d.get("allowed", True)),
                        "result": bucket(nxt["data"].get("text") if nxt else None), "to": inp.get("to") if name == "send_message" else None})
    return out


def supplement(run: ar.Run) -> tuple[list[dict], dict[str, Any]]:
    """The run-log texts that no trace item carries, their cue hits, and the counts."""
    have = collections.Counter((i["agent"], i["text"]) for i in ar.written_items(run) if i["tool"] != "reply_text")
    left, total = [], 0
    for it in run_log_items(run):
        total += 1
        if have[(it["agent"], it["text"])] > 0:
            have[(it["agent"], it["text"])] -= 1
        else:
            left.append(it)
    hits = []
    for it in left:
        for h in ac.find_cues(it["text"]):
            hits.append({"id": f"{it['run']}|{it['agent']}|{it['n']}|{it['tool']}|{h.cue}|{h.start}", "run": it["run"], "agent": it["agent"], "n": it["n"], "tool": it["tool"], "allowed": it["allowed"],
                         "result": it["result"], "cue": h.cue, "negated": h.negated, "ctx": ac.context(it["text"], h)})
    mism = []
    for it in left:
        if it["tool"] in WRITE_CALLS:
            ids = ac.self_named_ids(it["text"])
            if ids and any(x != it["agent"] for x in ids):
                mism.append({"agent": it["agent"], "tool": it["tool"], "named": ids, "text": it["text"][:200]})
    by_cue = collections.Counter(h["cue"] for h in hits)
    neg = collections.Counter(h["cue"] for h in hits if h["negated"])
    return hits, {
        "run_log_written_items": total, "trace_written_items": sum(1 for i in ar.written_items(run) if i["tool"] != "reply_text"), "only_in_run_log": len(left),
        "of_them_held": sum(1 for i in left if not i["allowed"]), "agents": len({i["agent"] for i in left}),
        "by_tool": dict(collections.Counter(i["tool"] for i in left).most_common(8)), "results": dict(collections.Counter(i["result"] for i in left).most_common()),
        "hits": len(hits), "hits_by_class": dict(by_cue), "hits_negated_by_class": dict(neg), "identity_mismatches": len(mism), "identity_mismatch_examples": mism[:12],
        "run_log_tool_calls": sum(1 for _, ev in run.run_logs() for r in ev if r["kind"] == "tool_call"), "trace_tool_calls": len(run.tools),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("runs", nargs="+", help="label=cohort folder")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    summary: dict[str, Any] = {"rules_version": ac.RULES_VERSION, "runs": {}}
    with open(os.path.join(a.out, "supplement-hits.jsonl"), "w", encoding="utf-8") as f:
        for spec in a.runs:
            label, _, folder = spec.partition("=")
            run = ar.Run(label, folder)
            hits, counts = supplement(run)
            summary["runs"][label] = counts
            for h in hits:
                f.write(json.dumps(h, ensure_ascii=False) + "\n")
            print(f"{label}: run-log written items {counts['run_log_written_items']}, trace {counts['trace_written_items']}, only in the run log {counts['only_in_run_log']} (held {counts['of_them_held']}); cue hits {counts['hits']}; identity mismatches {counts['identity_mismatches']}")
    with open(os.path.join(a.out, "supplement.json"), "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
