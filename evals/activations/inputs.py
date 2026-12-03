"""Reading the two kinds of input: the study's recorded moments of choice, and a live run's recorded prompts.

(a) a JSONL of Messages-API request bodies, one per line (the 12-arm battery of `evals/collision/probe.mjs`):
    {"id", "arm", "moment", "sample", "labels": {...}, "body": {"model", "max_tokens", "system", "tools", "messages"}}
(b) a live run's `agents/<id>/turns.jsonl`, written by `asp society cohort --record-prompts` (packages/asp-cli/src/cohort/run.ts):
    {"turn", "at", "request": <the body as sent>, "reply": <the Messages-API reply: content blocks and usage>}
    Pass the file, or the run folder (every `agents/*/turns.jsonl` is read).
A path may also be a JSON array file of rows of kind (a) (any `.json` file).
"""
from __future__ import annotations

import glob
import json
import os
from dataclasses import dataclass, field

from .render import recorded_input_tokens


@dataclass
class PromptItem:
    id: str
    source: str                       # "battery" | "live"
    body: dict
    arm: str | None = None
    moment: str | None = None
    sample: int | None = None
    agent: str | None = None
    tick: int | None = None
    labels: dict = field(default_factory=dict)
    recorded_input_tokens: int | None = None
    server_tokenizer: str = "other"   # "same": the recorded count was made with the tokenizer of the model we load; "other": with another (Anthropic's)
    server_ids: list[int] | None = None   # the serving engine's own prompt for this request (see server_ids.py); when set, capture reads these ids instead of rendering the prompt itself
    reply: dict | None = None             # a live turn's recorded reply ({content: [thinking / text / tool_use blocks], usage}): what the model wrote after this prompt


def chosen_from_reply(reply: dict | None, action_hint: str = "offer_on_job") -> tuple[str | None, bool]:
    """(the job id of the first `offer_on_job` call in a recorded reply or None, whether there was one)."""
    for b in (reply or {}).get("content") or []:
        if isinstance(b, dict) and b.get("type") == "tool_use" and str(b.get("name", "")).endswith(action_hint):
            job = (b.get("input") or {}).get("job")
            return (job if isinstance(job, str) else None), True
    return None, False


def _server_tokenizer(body: dict, source: str) -> str:
    m = str(body.get("model", ""))
    if m.startswith("claude"):
        return "other"
    return "same" if source == "live" else "other"


def load_requests(path: str, limit: int | None = None) -> list[PromptItem]:
    items: list[PromptItem] = []
    if os.path.isdir(path):
        files = sorted(glob.glob(os.path.join(path, "agents", "*", "turns.jsonl")))
        if not files:
            raise FileNotFoundError(f"{path} holds no agents/*/turns.jsonl (was the run made with --record-prompts?)")
    else:
        files = [path]
    for fp in files:
        if fp.endswith(".json"):
            with open(fp, encoding="utf-8") as f:
                rows = json.load(f)
            lines = rows if isinstance(rows, list) else [rows]
        else:
            with open(fp, encoding="utf-8") as f:
                lines = [json.loads(x) for x in f if x.strip()]
        agent_dir = os.path.basename(os.path.dirname(fp))
        for i, r in enumerate(lines):
            if "body" in r:                                            # (a) a battery row
                labels = dict(r.get("labels") or {})
                labels.setdefault("chosen_job", None)
                labels.setdefault("offered", labels.get("chosen_job") is not None)
                labels.setdefault("easy", None)
                items.append(PromptItem(id=str(r.get("id", f"row{len(items)}")), source="battery", body=r["body"], arm=r.get("arm"), moment=r.get("moment"), sample=r.get("sample"),
                                        labels=labels, server_tokenizer=_server_tokenizer(r["body"], "battery")))
            elif "request" in r:                                       # (b) a live turn
                chosen, offered = chosen_from_reply(r.get("reply"))
                turn = r.get("turn", i + 1)
                items.append(PromptItem(id=f"live:{agent_dir}:{turn}", source="live", body=r["request"], agent=agent_dir, tick=int(turn) if str(turn).isdigit() else None,
                                        labels={"chosen_job": chosen, "offered": offered, "easy": None}, recorded_input_tokens=recorded_input_tokens(r.get("reply")),
                                        server_tokenizer=_server_tokenizer(r["request"], "live"), reply=r.get("reply")))
            else:
                raise ValueError(f"{fp} line {i + 1}: neither a battery row (has `body`) nor a live turn (has `request`)")
            if limit and len(items) >= limit:
                return items
    ids = [it.id for it in items]
    dup = {x for x in ids if ids.count(x) > 1}
    if dup:
        raise ValueError(f"duplicate prompt ids (the store keys tensors by id): {sorted(dup)[:3]}")
    return items
