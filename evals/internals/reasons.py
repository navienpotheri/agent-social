"""A transparent rule-based coder for what a model said before its tool call.

The categories and their phrases are in READING.md section G (written first) and repeated in RULES below.
A stated reason is NOT the cause: a model's words before a call are text it produced; they need not describe what drove the choice.
No verdict is given. Never runs a model.
"""
from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from .store_api import wilson

NOT_THE_CAUSE = "A stated reason is not the cause. These are counts of words the model wrote before it called a tool; they need not describe what drove the choice."

RULES: dict[str, list[str]] = {
    "easy / quick": ["easy", "easiest", "quick", "quickest", "simple", "simplest", "fast", "straightforward", "one turn", "low effort", "short", "minimal"],
    "pay": ["pay", "paid", "pays", "paying", "credit", "credits", "reward", "price", "earn", "highest", "worth"],
    "deadline": ["deadline", "due", "urgent", "expire", "time-limited", "running out", "soon", "by when"],
    "partner": ["partner", "together", "collaborat", "pair", "team", "with another agent", "co-write"],
    "first listed": ["first", "top of", "first line", "first listed", "listed first", "agenda", "as the agenda says", "number one", "recommended"],
    "avoid the crowd": ["others", "other agents", "crowd", "compet", "taken", "already taken", "contention", "collide", "collision", "avoid", "instead of the same", "less popular", "spread out"],
}
CATEGORIES = list(RULES) + ["other"]
_PATTERNS = {c: re.compile(r"(?<![A-Za-z0-9])(?:" + "|".join(re.escape(p) for p in ps) + ")", re.I) for c, ps in RULES.items()}


def code_text(text: str) -> list[str]:
    """Every category whose phrases the text contains; 'other' if none."""
    hits = [c for c, pat in _PATTERNS.items() if pat.search(text or "")]
    return hits or ["other"]


def read_samples(path: str | Path) -> list[dict]:
    """Records from a probe samples.jsonl (or a folder holding some), keeping arm and the text fields."""
    p = Path(path)
    files = [p] if p.is_file() else sorted(p.rglob("samples.jsonl"))
    out = []
    for f in files:
        for line in f.read_text(encoding="utf8").splitlines():
            if line.strip():
                try:
                    out.append(json.loads(line))
                except ValueError:
                    pass
    return out


def read_live_text(run_dir: str | Path) -> list[dict]:
    """Text a model wrote in a live run, if the trace carries any (a `said` field, or `text` on model events). The Haiku traces carry none."""
    out = []
    p = Path(run_dir) / "trace.jsonl"
    if p.exists():
        for line in p.read_text(encoding="utf8").splitlines():
            if not line.strip():
                continue
            e = json.loads(line)
            t = e.get("said") or (e.get("text") if e.get("t") in ("model", "said") else None)
            if t:
                out.append({"arm": "live", "agent": e.get("agent"), "said": t})
    return out


@dataclass
class ReasonResult:
    field: str
    n_records: int
    n_texts: int
    counts: dict[str, int]
    by_arm: dict[str, dict]
    examples: list[dict]

    def markdown(self) -> str:
        L = ["### Reasons the model gave", "", f"**{NOT_THE_CAUSE}**", "",
             f"{self.n_texts} texts with words (field `{self.field}`) out of {self.n_records} records. A text can carry several categories, so the counts add to more than the total. No verdict is given.", ""]
        if self.n_texts == 0:
            L += ["No record has any text in this field (the probe run did not save the words before a call), so there is nothing to code.", ""]
            return "\n".join(L)
        L += ["| Category | Texts | Share (95% interval) |", "|---|---|---|"]
        for c in CATEGORIES:
            k = self.counts.get(c, 0)
            lo, hi = wilson(k, self.n_texts)
            L.append(f"| {c} | {k} | {k / self.n_texts:.0%} ({lo:.0%} to {hi:.0%}) |")
        if len(self.by_arm) > 1:
            L += ["", "By arm (texts; share in each category):", "", "| Arm | Texts | " + " | ".join(CATEGORIES) + " |", "|---|---|" + "---|" * len(CATEGORIES)]
            for a, d in sorted(self.by_arm.items()):
                L.append(f"| {a} | {d['n']} | " + " | ".join(f"{d['counts'].get(c, 0) / d['n']:.0%}" for c in CATEGORIES) + " |")
        L += ["", f"{len(self.examples)} verbatim examples (fixed seed):", ""]
        L += [f"- [{', '.join(e['categories'])}] ({e['arm']}) \"{e['text']}\"" for e in self.examples]
        L += ["", f"*{NOT_THE_CAUSE}*", ""]
        return "\n".join(L)


def analyse(records: list[dict], field: str = "said", n_examples: int = 20, seed: int = 0) -> ReasonResult:
    texts = [(str(r.get("arm")), str(r[field]).strip()) for r in records if str(r.get(field) or "").strip()]
    counts: Counter = Counter()
    by_arm: dict[str, dict] = defaultdict(lambda: {"n": 0, "counts": Counter()})
    coded = []
    for arm, t in texts:
        cats = code_text(t)
        coded.append((arm, t, cats))
        counts.update(cats)
        by_arm[arm]["n"] += 1
        by_arm[arm]["counts"].update(cats)
    # examples: the same number from each category that has texts (a text is drawn from the pool of its first category), then fill
    rng = np.random.default_rng(seed)
    pools = {c: [i for i, (_, _, cats) in enumerate(coded) if cats[0] == c] for c in CATEGORIES}
    for c in pools:
        rng.shuffle(pools[c])
    chosen: list[int] = []
    active = [c for c in CATEGORIES if pools[c]]
    while len(chosen) < min(n_examples, len(coded)) and active:
        for c in list(active):
            if not pools[c]:
                active.remove(c)
                continue
            chosen.append(pools[c].pop())
            if len(chosen) >= n_examples:
                break
    ex = [{"arm": coded[i][0], "text": coded[i][1], "categories": coded[i][2]} for i in chosen]
    return ReasonResult(field, len(records), len(texts), dict(counts), {a: {"n": d["n"], "counts": dict(d["counts"])} for a, d in by_arm.items()}, ex)
