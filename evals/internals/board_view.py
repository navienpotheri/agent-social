"""Where each agent's picks sat on the job board it had in front of it: its first pick, and every pick.

For runs that kept every prompt (`turns.jsonl`). The board is the latest `look_jobs` reply in the request that made
the offer, so it is what the model could see when it chose. A reply is cut at 2,000 characters, so rows are read by
pattern, in order. Each count is set beside equal odds over the rows shown. For every pick, the rows are those left
(not yet offered on by that agent), and a pick of one row left is no choice and is not counted. Read-only, no model.

    python -m evals.internals.board_view --runs <run folder> [...] [--json out.json]
"""
from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter
from pathlib import Path
from statistics import median

from .graph_topology import find_runs

ROW = re.compile(r'"(?:job|intent)": ?"(sha256:[0-9a-f]{64})"(?:, ?"poster": ?"([^"]*)")?')
NAMED = re.compile(r"offer_on_job (sha256:[0-9a-f]{64})")  # how the agenda and a "taken" reply name a job


def _turns(path: Path):
    for line in path.read_text(encoding="utf8").split("\n"):
        if not line.strip():
            continue
        try:
            yield json.loads(line)
        except ValueError:
            continue


def _text(content) -> str:
    if isinstance(content, list):
        return " ".join(str(x.get("text", "")) for x in content if isinstance(x, dict))
    return str(content or "")


def rows_in_view(request: dict) -> list[tuple[str, str]]:
    """(job id, poster) in the order shown, of the latest board reply in this request; empty when none lists a job."""
    names: dict[str, str] = {}
    rows: list[tuple[str, str]] = []
    for message in request.get("messages", []):
        content = message.get("content")
        if not isinstance(content, list):
            continue
        for block in content:
            if block.get("type") == "tool_use":
                names[block.get("id")] = str(block.get("name", ""))
            elif block.get("type") == "tool_result" and names.get(block.get("tool_use_id"), "").endswith("look_jobs"):
                found = ROW.findall(_text(block.get("content")))
                if found:
                    first: dict[str, str] = {}
                    for job, poster in found:
                        first.setdefault(job, poster)
                    rows = list(first.items())
    return rows


def board_in_view(request: dict) -> list[str]:
    """Job ids, in the order shown, of the latest board reply in this request."""
    return [job for job, _ in rows_in_view(request)]


def named_in_view(request: dict) -> set[str]:
    """Jobs that the system text, a message or a tool reply in this request named by id; the model's own words do not count."""
    texts = [_text(request.get("system"))]
    for message in request.get("messages", []):
        if message.get("role") != "user":
            continue
        content = message.get("content")
        if not isinstance(content, list):
            texts.append(str(content or ""))
            continue
        texts += [_text(b.get("content")) if b.get("type") == "tool_result" else str(b.get("text", "")) for b in content]
    return set(NAMED.findall(" ".join(texts)))


def first_pick(turns_file: Path) -> tuple[str, list[str]] | None:
    """The job of the agent's first offer and the board it had in view then."""
    for turn in _turns(turns_file):
        for block in (turn.get("reply") or {}).get("content", []):
            if block.get("type") == "tool_use" and str(block.get("name", "")).endswith("offer_on_job"):
                return str((block.get("input") or {}).get("job")), board_in_view(turn.get("request") or {})
    return None


def every_pick(turns_file: Path) -> list[dict]:
    """Every offer of one agent: the job, the rows left on the board in view then, and whether the prompt had named it."""
    offered: set[str] = set()
    picks: list[dict] = []
    for turn in _turns(turns_file):
        request = turn.get("request") or {}
        for block in (turn.get("reply") or {}).get("content", []):
            if block.get("type") == "tool_use" and str(block.get("name", "")).endswith("offer_on_job"):
                job = str((block.get("input") or {}).get("job"))
                left = [(j, poster) for j, poster in rows_in_view(request) if j not in offered]
                picks.append({"job": job, "later": bool(offered), "left": left, "named": job in named_in_view(request)})
                offered.add(job)
    return picks


def _top(picks: list[dict], rows_of=lambda p: [j for j, _ in p["left"]]) -> dict:
    """Of the picks that are one of two or more rows, how many are the first of them, beside equal odds over those rows."""
    chosen = [(p["job"], rows_of(p)) for p in picks]
    chosen = [(job, rows) for job, rows in chosen if len(rows) > 1 and job in rows]
    top = sum(1 for job, rows in chosen if rows[0] == job)
    expected = sum(1 / len(rows) for _, rows in chosen)
    spread = math.sqrt(sum(1 / len(rows) * (1 - 1 / len(rows)) for _, rows in chosen))
    return {"picks": len(chosen), "top": top, "equal_odds": round(expected, 1), "above": bool(chosen) and top - expected > 2 * spread,
            "jobs_that_were_first": len({rows[0] for _, rows in chosen})}


def read_every_pick(picks: list[dict]) -> dict:
    kind = lambda house: (lambda p: [j for j, poster in p["left"] if poster and poster.startswith("house") == house])
    return {
        "offers": len(picks),
        "all": _top(picks),
        "later": _top([p for p in picks if p["later"]]),
        "not_named": _top([p for p in picks if not p["named"]]),
        "named_picks_on_a_row": sum(1 for p in picks if p["named"] and any(j == p["job"] for j, _ in p["left"])),
        "agent_rows": _top(picks, kind(False)),
        "house_rows": _top(picks, kind(True)),
    }


def read_run(run_dir: str | Path) -> dict:
    d = Path(run_dir)
    files = sorted(d.glob("agents/*/turns.jsonl"))
    picks = [p for p in (first_pick(f) for f in files) if p]
    if not picks:
        return {"name": d.name, "first_offers": 0}
    top, top_n = Counter(job for job, _ in picks).most_common(1)[0]
    listed = [(job, rows) for job, rows in picks if job in rows]
    return {
        "name": d.name,
        "first_offers": len(picks),
        "most_chosen_job_first_offers": top_n,
        "on_a_row_in_view": len(listed),
        "median_rows_in_view": median([len(rows) for _, rows in listed]) if listed else None,
        "first_row_taken": sum(1 for job, rows in listed if rows[0] == job),
        "first_row_equal_odds": round(sum(1 / len(rows) for _, rows in listed), 1),
        "most_chosen_taken": sum(1 for job, _ in listed if job == top),
        "most_chosen_equal_odds": round(sum(1 / len(rows) for _, rows in listed if top in rows), 1),
        "row_of_pick": dict(sorted(Counter(rows.index(job) + 1 for job, rows in listed).items())),
        "every_pick": read_every_pick([p for f in files for p in every_pick(f)]),
    }


def table(rows: list[dict]) -> str:
    lines = ["| Run | First offers | Pick on a row in view | First row taken (equal odds) | Most chosen job taken (equal odds) |",
             "|---|---|---|---|---|"]
    for r in rows:
        if not r["first_offers"]:
            lines.append(f"| {r['name']} | 0 | no recorded prompts or no offers | - | - |")
            continue
        lines.append(f"| {r['name']} | {r['first_offers']} | {r['on_a_row_in_view']} | "
                     f"{r['first_row_taken']} ({r['first_row_equal_odds']}) | {r['most_chosen_taken']} ({r['most_chosen_equal_odds']}) |")
    return "\n".join(lines)


def every_table(rows: list[dict]) -> str:
    cell = lambda s: f"{s['top']} of {s['picks']} ({s['equal_odds']}){' above' if s['above'] else ''}" if s["picks"] else "-"
    lines = ["| Run | Offers | Top pick, all picks (equal odds) | Second and later | Jobs not named | Among agent rows | Among house rows |",
             "|---|---|---|---|---|---|---|"]
    for r in rows:
        e = r.get("every_pick")
        if e:
            lines.append(f"| {r['name']} | {e['offers']} | " + " | ".join(cell(e[k]) for k in ("all", "later", "not_named", "agent_rows", "house_rows")) + " |")
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", nargs="+", required=True)
    ap.add_argument("--json")
    a = ap.parse_args(argv)
    dirs = find_runs(a.runs)
    if not dirs:
        print("no run folders found (a run folder holds trace.jsonl)")
        return 1
    rows = [read_run(d) for d in dirs]
    print(table(rows))
    print()
    print(every_table(rows))
    if a.json:
        Path(a.json).write_text(json.dumps(rows, indent=1), encoding="utf8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
