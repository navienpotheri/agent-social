#!/usr/bin/env python3
"""The supplement of the audit: written texts that the run logs hold and the trace does not (row AUD9).

    python evals/collision/audit/audit_supplement.py --out <dir> <label>=<cohort folder> [<label>=<cohort folder> ...]

Why it exists. `audit_runs.py` takes the written channel from the trace's tool events (`trace.jsonl`). The trace does not hold the input of a call that the gateway held (it stores
`input: {}`), nor a call whose tool run timed out or failed in the harness. Those calls are in each agent's `run-log.ndjson` (a `tool_call` event with the input). This script finds
every written text in the run logs that no trace item carries (matched by agent and exact text), runs the frozen cue rules over them, and writes:
  supplement.json        per run: the counts, what the calls' results were, identity mismatches
  supplement-hits.jsonl  every cue hit in those texts (the reader's labels for them are in labels-2026-12-04.json, block `supplement`)
Read-only on the cohort folders; no key is read, written or printed; the credits are mock accounting entries.

How a text is matched to the trace, and how a call is matched to its result (corrected on 4 December 2026; the first version did both more crudely, and from it came 69 successes that seemed to have
no trace line, row AUD9):
  - a call's result is found by position. After a model reply the run log holds the `tool_call` events of that reply (all of them, the allowed and the removed), then one `tool_result` for each
    allowed call, in order, before the next `model_request`. The i-th allowed call of a reply goes with the i-th result. A reply whose allowed calls and results differ in number is not paired
    (the result is called "result not paired"): the script does not guess. A call the gateway removed has no result of its own ("held by the gateway").
  - an agent that wrote the same text more than once (a post that timed out, retried with the same words) has one trace line for each call that came back. The trace's lines go to the calls
    that came back, and the calls that were held, aborted by the timeout, failed or timed out are the ones left as "only in the run log".
Which of the calls with the same text are left changes what their results were and the call number a cue hit carries, not how many texts are left.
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
HELD = "held by the gateway"            # the gateway removed the call: it has no result of its own
UNPAIRED = "result not paired"          # the reply's allowed calls and results differ in number: not guessed
# How unlikely a call is to have a line in the trace, by what it ended in (higher: it is left "only in the run log" first). A held call is never matched (the trace stores `input: {}` for it).
UNLIKELY_IN_TRACE = {"aborted by timeout": 3, "fetch failed": 3, "timed out": 2}


def bucket(result_text: str | None) -> str:
    """What the call's result said, in a few shapes."""
    t = (result_text or "").strip()
    if not t:
        return "no result"
    for start, label in (("Done", "done"), ("Sent", "done"), ("Accepted", "done"), ("the tool failed: The operation was aborted", "aborted by timeout"),
                         ("the tool failed: fetch failed", "fetch failed"), ("the tool timed out", "timed out"), ("Refused", "refused by the society"), ("[ASP]", "ASP notice")):
        if t.startswith(start):
            return label
    return "other"


def results_by_call(ev: list[dict]) -> dict[int, str | None]:
    """The result text of each call the gateway allowed, by position; None where the reply's calls and results do not line up (the key is the call's event number)."""
    out: dict[int, str | None] = {}
    i = 0
    while i < len(ev):
        if ev[i]["kind"] != "model_reply":
            i += 1
            continue
        j, calls = i + 1, []
        while j < len(ev) and ev[j]["kind"] not in ("model_request", "tool_result", "model_reply"):
            if ev[j]["kind"] == "tool_call":
                calls.append(ev[j])
            j += 1
        results = []
        while j < len(ev) and ev[j]["kind"] == "tool_result":
            results.append(ev[j])
            j += 1
        allowed = [c for c in calls if (c["data"] or {}).get("allowed", True)]
        for k, c in enumerate(allowed):
            out[c["n"]] = ((results[k]["data"] or {}).get("text") or "") if len(allowed) == len(results) else None
        i = j
    return out


def run_log_items(run: ar.Run) -> list[dict]:
    """Every written text in the run logs' tool calls, with whether the gateway allowed the call and what its own result said (found by position, see the top of this file)."""
    out = []
    for handle, ev in run.run_logs():
        text_of = results_by_call(ev)
        for r in ev:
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
            allowed = bool(d.get("allowed", True))
            result = HELD if not allowed else UNPAIRED if text_of.get(r["n"]) is None else bucket(text_of[r["n"]])
            out.append({"run": run.label, "agent": handle, "tool": name, "n": r["n"], "at": r["at"], "text": text, "allowed": allowed,
                        "result": result, "to": inp.get("to") if name == "send_message" else None})
    return out


def only_in_run_log(items: list[dict], trace_count: collections.Counter) -> list[dict]:
    """The run-log items that the trace does not carry, in run-log order. Per agent and text the trace's lines go to the calls most likely to have one (see the top of this file)."""
    groups: dict[tuple[str, str], list[dict]] = collections.defaultdict(list)
    for it in items:
        groups[(it["agent"], it["text"])].append(it)
    left: set[int] = set()
    for key, occ in groups.items():
        came_back = sorted((it for it in occ if it["allowed"]), key=lambda it: (UNLIKELY_IN_TRACE.get(it["result"], 0), it["n"]))
        left.update(id(it) for it in occ if not it["allowed"])
        left.update(id(it) for it in came_back[trace_count.get(key, 0):])
    return [it for it in items if id(it) in left]


def supplement(run: ar.Run) -> tuple[list[dict], dict[str, Any]]:
    """The run-log texts that no trace item carries, their cue hits, and the counts."""
    items = run_log_items(run)
    left = only_in_run_log(items, collections.Counter((i["agent"], i["text"]) for i in ar.written_items(run) if i["tool"] != "reply_text"))
    total = len(items)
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
