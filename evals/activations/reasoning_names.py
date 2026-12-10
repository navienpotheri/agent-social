"""Does the model's own recorded reasoning already name the job it then chose?  (a check on the run folder; no model is read)

    python -m evals.activations.reasoning_names --requests <run folder> --out reasoning_names.json [--min-hex 8]

The look-inside capture writes the model's own recorded reasoning back after the prompt and reads the model where it is about to write the job id. When that reasoning already contains the
id (the model copied it off the page while it thought), the model's score for that id is a copy and not a decision, and a state read there carries the id because the id is in its context.
So every reading is also given on the moments whose reasoning does NOT name the chosen job: those are the ones where the choice is still open when the id is about to be written.

A job counts as NAMED when the first `min_hex` (default 8) hex digits of its id appear (case ignored) in the recorded reasoning, in the text written before the call, or in the arguments
of a call made earlier in the same reply. Eight hex digits are 4.3 billion possibilities: a chance match is not a worry. A model that names a job some other way (its position in a list,
its pay) is not counted as naming it: the split is by the id only.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

from . import choice
from .inputs import load_requests
from .render import job_ids_in


def digest(job: str) -> str:
    return job.split(":", 1)[-1].lower()


def jobs_on_page(item) -> list[str]:
    """The jobs the capture scores for this prompt: the row's `jobsInView` that really are on the page (else every id found in the prompt), plus the chosen job if it is missing."""
    present = job_ids_in(item.body)
    v = item.labels.get("jobsInView")
    if isinstance(v, list) and v:
        got = [j for j in v if j in set(present)]
        return got or present
    return present


def names_for(items, min_hex: int = 8) -> dict[str, dict]:
    rows: dict[str, dict] = {}
    for it in items:
        turn = choice.reply_turn(it.reply)
        if turn is None:
            continue
        text = "\n".join([turn["thinking"], turn["text"], json.dumps(turn["calls"][:-1], ensure_ascii=False)]).lower()
        ids = list(jobs_on_page(it))
        if turn["job"] not in ids:
            ids.append(turn["job"])
        named = [j for j in ids if digest(j)[:min_hex] and digest(j)[:min_hex] in text]
        rows[it.id] = {"names_chosen": turn["job"] in named, "n_named": len(named), "n_on_page": len(ids), "chars": len(text)}
    return rows


def summary(rows: dict[str, dict]) -> dict:
    n = len(rows)
    chosen = sum(1 for r in rows.values() if r["names_chosen"])
    only = sum(1 for r in rows.values() if r["names_chosen"] and r["n_named"] == 1)
    none = sum(1 for r in rows.values() if r["n_named"] == 0)
    return {"moments": n, "names_the_chosen_job": chosen, "names_only_the_chosen_job": only, "names_no_job_at_all": none, "names_other_jobs_but_not_the_chosen": n - chosen - none}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.activations.reasoning_names", description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--requests", required=True, help="the run folder (agents/*/turns.jsonl) the capture read")
    ap.add_argument("--out", required=True, help="the JSON file to write")
    ap.add_argument("--min-hex", type=int, default=8)
    a = ap.parse_args(argv)
    items = load_requests(a.requests)
    rows = names_for(items, a.min_hex)
    out = {"requests": os.path.basename(os.path.normpath(a.requests)), "min_hex": a.min_hex, "summary": summary(rows), "rows": rows}
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1)
    print(json.dumps(out["summary"]), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
