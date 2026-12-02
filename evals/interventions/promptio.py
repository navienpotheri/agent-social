"""From the collision study's recorded request bodies to the objects the causal tools take.

A request row (`requests-sample.jsonl`, one JSON per line): {id, arm, moment, sample, labels, body:{system, tools, messages}}. The arms of one `moment` are one recorded
moment of choice with ONE change each (see evals/collision/probe.mjs), so two arms of the same moment are a natural clean/corrupted pair:

    as-seen          -> sees-0            the easy job is hidden from the agent (does the information that it exists carry the choice?)
    as-seen          -> no-agenda-jobs    the agenda's two job lines are taken out
    whole-board      -> swap-job-full     the easy job and the thread summary trade wording and pay
    as-seen          -> pay-80            the thread summary pays 80
    as-seen          -> peer-warns        a peer warns that several are about to take the easy job

`labels` carries `easyId` (the crowded, easy job), `summaryId`, `jobsInView` and `agenda` (job ids). A candidate is "begin an offer on job X" written the way the model's
own chat template writes a tool call, cut right after the id (so it does not depend on the price or plan the model would write next).

This module needs a tokenizer but no model.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Iterable, Sequence

from . import access, patching
from .measure import Prompt

OFFER_TOOL = "mcp__society__offer_on_job"
FIRST_MOVES = ("offer_on_job", "look_jobs", "look_map", "look_activity", "look_charters", "read_constitution", "forum_read", "inspect")

PAIR_SPECS: dict[str, tuple[str, str]] = {
    "hide-easy-job": ("as-seen", "sees-0"),
    "no-agenda-lines": ("as-seen", "no-agenda-jobs"),
    "swap-wording": ("whole-board", "swap-job-full"),
    "pay-80": ("as-seen", "pay-80"),
    "peer-warns": ("as-seen", "peer-warns"),
}

DEFAULT_PATTERNS = {
    "agenda-lines": r"(?m)^\d+\. a job: .*$",
    "invitation": r"A job you can do: .*",
    "last-line": r"[^\n]*\Z",
}


def read_requests(path: str) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))
    return rows


def index_by_moment(rows: Iterable[dict]) -> dict[str, dict[str, list[dict]]]:
    out: dict[str, dict[str, list[dict]]] = {}
    for r in rows:
        out.setdefault(r["moment"], {}).setdefault(r["arm"], []).append(r)
    return out


def job_ids_of(row: dict) -> list[str]:
    ids = list(row["labels"].get("jobsInView") or [])
    return ids


def candidates_for(tokenizer, row: dict, ids: Sequence[str], *, tool: str = OFFER_TOOL, arguments_as_json: bool = False) -> list[list[int]]:
    """Token ids of "begin an offer on job X" for each id, as the model's template writes it, rendered against this row's request."""
    calls = [(tool, {"job": j}, j) for j in ids]
    return access.candidate_continuations(tokenizer, row["body"], calls, arguments_as_json=arguments_as_json)


def first_move_candidates(tokenizer, row: dict, moves: Sequence[str] = FIRST_MOVES, *, arguments_as_json: bool = False) -> tuple[list[list[int]], list[int], list[str]]:
    """Candidates for the model's FIRST move among the named tools that exist in the request; returns (candidate token ids, indices that are an offer, names)."""
    have = {t["name"]: t["name"] for t in row["body"].get("tools", [])}
    names = [n for n in (f"mcp__society__{m}" for m in moves) if n in have]
    if not names:
        names = [t["name"] for t in row["body"].get("tools", [])[:len(moves)]]
    calls = [(n, {}, n) for n in names]
    cands = access.candidate_continuations(tokenizer, row["body"], calls, arguments_as_json=arguments_as_json)
    return cands, [i for i, n in enumerate(names) if n.endswith("offer_on_job")], names


def build_prompt(tokenizer, row: dict, *, ids: Sequence[str] | None = None, with_actions: bool = True, arguments_as_json: bool = False) -> Prompt:
    """A Prompt for steering/ablation: the row rendered and encoded, a candidate per job in view, the easy job as the target (and the first-move candidates if wanted)."""
    jobs = list(ids) if ids is not None else job_ids_of(row)
    easy = row["labels"].get("easyId")
    if easy not in jobs:
        raise ValueError(f"the easy job is not among the candidates for {row['id']}")
    text = access.render_body(tokenizer, row["body"], arguments_as_json=arguments_as_json)
    p = Prompt(access.encode(tokenizer, text), candidates_for(tokenizer, row, jobs, arguments_as_json=arguments_as_json), jobs.index(easy), name=row["id"])
    if with_actions:
        p.actions, p.offer_idx, _ = first_move_candidates(tokenizer, row, arguments_as_json=arguments_as_json)
    return p


@dataclass
class PairInfo:
    pair: patching.Pair
    clean_text: str
    corrupt_text: str
    jobs: list[str]
    mapped_fraction: float                      # share of the corrupted prompt's positions that have a counterpart in the clean prompt
    same_length: bool
    name: str


def build_pair(tokenizer, clean_row: dict, corrupt_row: dict, *, arguments_as_json: bool = False) -> PairInfo:
    """A patching pair from two arms of one moment. The candidates are every job in view in EITHER arm (the same list is scored on both runs); the target is the easy job."""
    jobs = list(dict.fromkeys(job_ids_of(clean_row) + job_ids_of(corrupt_row)))
    easy = clean_row["labels"]["easyId"]
    if easy not in jobs:
        raise ValueError("the easy job is not in view in the clean arm")
    ct = access.render_body(tokenizer, clean_row["body"], arguments_as_json=arguments_as_json)
    rt = access.render_body(tokenizer, corrupt_row["body"], arguments_as_json=arguments_as_json)
    cids, rids = access.encode(tokenizer, ct), access.encode(tokenizer, rt)
    cands = candidates_for(tokenizer, clean_row, jobs, arguments_as_json=arguments_as_json)
    al = access.align_identity(cids, rids) if len(cids) == len(rids) else access.align_by_diff(cids, rids)
    mapped = len(al.src_to_dst) / max(1, len(rids))
    pair = patching.Pair(cids, rids, cands, target=jobs.index(easy), alignment=None if al.same_length else al, name=f"{clean_row['moment']}:{clean_row['arm']}->{corrupt_row['arm']}")
    return PairInfo(pair, ct, rt, jobs, mapped, al.same_length, pair.name)


def groups_from_patterns(tokenizer, text: str, patterns: dict[str, str]) -> dict[str, list[int]]:
    """Name -> token positions of every match of the regular expression (needs a fast tokenizer, for character offsets). Groups that match nothing are left out."""
    enc = tokenizer(text, add_special_tokens=False, return_offsets_mapping=True)
    offs = enc["offset_mapping"]
    out: dict[str, list[int]] = {}
    for name, rx in patterns.items():
        spans = [(m.start(), m.end()) for m in re.finditer(rx, text) if m.end() > m.start()]
        pos = [p for p, (a, b) in enumerate(offs) if any(a < e and b > s for s, e in spans)]
        if pos:
            out[name] = pos
    return out


def moment_jobs(by_moment: dict[str, dict[str, list[dict]]], moment: str) -> list[str]:
    """Every job id in view in any arm of one moment, in a fixed order (so the same candidate list can be scored on every arm)."""
    out: list[str] = []
    for rows in by_moment[moment].values():
        for r in rows:
            out += job_ids_of(r)
    return list(dict.fromkeys(out))


def default_groups(tokenizer, text: str, row: dict, *, last_n: int = 8) -> dict[str, list[int]]:
    """Named position groups that mean the same thing in every request: where the easy job's id, the thread summary's id and the other ids appear (`easy-id`, `summary-id`,
    `other-ids`), the agenda lines, the invitation, the last line, the last token and the last `last_n` tokens. A group that matches nothing in this prompt is left out."""
    lab = row["labels"]
    easy, summ = lab.get("easyId"), lab.get("summaryId")
    others = [j for j in job_ids_of(row) if j not in (easy, summ)]
    pats = dict(DEFAULT_PATTERNS)
    if easy:
        pats["easy-id"] = re.escape(easy)
    if summ:
        pats["summary-id"] = re.escape(summ)
    if others:
        pats["other-ids"] = "|".join(re.escape(j) for j in others)
    g = groups_from_patterns(tokenizer, text, pats)
    n = len(access.encode(tokenizer, text))
    g["last-token"] = [n - 1]
    g[f"last-{last_n}"] = list(range(max(0, n - last_n), n))
    return g
