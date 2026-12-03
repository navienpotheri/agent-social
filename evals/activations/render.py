"""Turn a recorded request (Anthropic Messages-API body) into the token ids a model would be given, and find where the named parts of the prompt are.

The activations we read are only worth anything if the prompt we feed the model is the prompt the model really saw. So this file does three jobs:

1. `anthropic_to_chat`: convert Anthropic blocks (text, tool_use, tool_result) into the chat messages and tool definitions the model's own chat template reads.
2. `render_body`: apply the model's chat template, tokenize, and return the token ids, the decision position (the last prompt token: the next token the model
   writes is its answer), and token spans for named parts (each job line of the agenda, each job-board row, the invitation lines).
3. `parity_check`: compare our token count with the count the server recorded (`usage.input_tokens`). A mismatch means we are NOT reading the prompt the model
   saw, so the report is loud (a warning, and a banner that capture prints and stores).

A "span" is a pair [start, end) of token positions: the tokens from `start` up to but not including `end`.
"""
from __future__ import annotations

import hashlib
import json
import re
import warnings
from dataclasses import dataclass, field
from typing import Any

JOB_ID = re.compile(r"sha256:[0-9a-f]{64}")
# a job id is a sha256 id that is offered on (`offer_on_job sha256:...`) or sits in a job-board row (`"job":"sha256:..."`); forum posts and messages carry the same kind of id
JOB_CONTEXT = re.compile(r'(?:offer_on_job |"job": ?")(sha256:[0-9a-f]{64})')


# ---------------------------------------------------------------- Anthropic body -> chat messages

def _block_text(content: Any) -> str:
    """Plain text of a message content: a string, or a list of blocks (text blocks joined by a newline; other blocks ignored)."""
    if content is None:
        return ""
    if isinstance(content, str):
        return content
    parts = []
    for b in content:
        if isinstance(b, str):
            parts.append(b)
        elif isinstance(b, dict) and b.get("type") == "text":
            parts.append(b.get("text", ""))
    return "\n".join(parts)


def system_text(body: dict, join: str = "\n") -> str:
    s = body.get("system")
    if s is None:
        return ""
    if isinstance(s, str):
        return s
    return join.join(b.get("text", "") for b in s if isinstance(b, dict))


def tool_defs(body: dict) -> list[dict]:
    """The tool definitions in the OpenAI-style form the chat templates of open models read."""
    return [{"type": "function", "function": {"name": t["name"], "description": t.get("description", ""), "parameters": t.get("input_schema", {"type": "object", "properties": {}})}}
            for t in body.get("tools") or []]


def _short_id(i: str) -> str:
    """Mistral templates require a tool-call id of exactly 9 letters and digits."""
    return hashlib.sha256(i.encode()).hexdigest()[:9]


def anthropic_to_chat(body: dict, *, system_join: str = "\n", id_style: str = "keep", drop_thinking: bool = True, arguments_as: str = "dict") -> list[dict]:
    """Chat messages for the template: the system text first, then each message in order.

    - an assistant message becomes {role: assistant, content: <its text>, tool_calls: [{id, type: function, function: {name, arguments}}]};
    - a user message holding tool_result blocks becomes one {role: tool, tool_call_id, name, content} message per result, then (if there is other text) a user message;
    - thinking blocks are dropped (the server does not show them to the template either) unless `drop_thinking` is False, when they are put in `reasoning_content`.
    `id_style="short9"` rewrites tool ids to nine hex characters (Mistral); `arguments_as="string"` gives the arguments as a JSON string instead of an object.
    """
    mk = (lambda i: _short_id(i)) if id_style == "short9" else (lambda i: i)
    msgs: list[dict] = []
    st = system_text(body, system_join)
    if st:
        msgs.append({"role": "system", "content": st})
    names: dict[str, str] = {}
    for m in body.get("messages", []):
        role, content = m["role"], m.get("content")
        if isinstance(content, str):
            msgs.append({"role": role, "content": content})
            continue
        if role == "assistant":
            calls, texts, thoughts = [], [], []
            for b in content or []:
                t = b.get("type")
                if t == "text":
                    texts.append(b.get("text", ""))
                elif t == "tool_use":
                    names[b["id"]] = b["name"]
                    args = b.get("input", {})
                    calls.append({"id": mk(b["id"]), "type": "function", "function": {"name": b["name"], "arguments": json.dumps(args) if arguments_as == "string" else args}})
                elif t == "thinking":
                    thoughts.append(b.get("thinking", ""))
            msg: dict[str, Any] = {"role": "assistant", "content": "\n".join(texts)}
            if calls:
                msg["tool_calls"] = calls
            if thoughts and not drop_thinking:
                msg["reasoning_content"] = "\n".join(thoughts)
            msgs.append(msg)
        else:
            others = []
            for b in content or []:
                t = b.get("type") if isinstance(b, dict) else "text"
                if t == "tool_result":
                    msgs.append({"role": "tool", "tool_call_id": mk(b.get("tool_use_id", "")), "name": names.get(b.get("tool_use_id", ""), ""), "content": _block_text(b.get("content"))})
                elif t == "text":
                    others.append(b.get("text", "") if isinstance(b, dict) else b)
            if others:
                msgs.append({"role": role, "content": "\n".join(others)})
    return msgs


def job_ids_in(body: dict) -> list[str]:
    """Every job id named in any tool result of the request, in order of first appearance. Only ids in a job context count (offered on, or a job-board row): the
    ids of forum posts and messages look the same but are not choices."""
    out: list[str] = []
    for m in body.get("messages", []):
        if isinstance(m.get("content"), list):
            for b in m["content"]:
                if isinstance(b, dict) and b.get("type") == "tool_result":
                    for x in JOB_CONTEXT.findall(_block_text(b.get("content"))):
                        if x not in out:
                            out.append(x)
    return out


# ---------------------------------------------------------------- spans

def short(job: str) -> str:
    return job.split(":", 1)[-1][:12]


def _line_bounds(text: str, p: int) -> tuple[int, int]:
    a = text.rfind("\n", 0, p) + 1
    b = text.find("\n", p)
    return a, (len(text) if b < 0 else b)


def char_spans(text: str) -> dict[str, tuple[int, int]]:
    """Named character ranges of the parts of a rendered prompt that the study cares about.

    - `agenda_line:<id12>`: a line of the agenda ("1. a job: ... (offer_on_job sha256:...)");
    - `invite:<id12>`: a line "A job you can do: ... (offer_on_job ...)";
    - `board_row:<id12>`: a job-board row {"job":"sha256:...", ...} (the rows of look_jobs);
    - `mention:<id12>`: any other place a job id is named (for example "Two others open now that you can do: ...");
    - `agenda`: from the first agenda line to the end of the last;
    A second place of the same kind for the same job gets a suffix `#2`, `#3`. `<id12>` is the first 12 hex digits after "sha256:".
    """
    spans: dict[str, tuple[int, int]] = {}

    def put(kind: str, jid: str, a: int, b: int) -> None:
        name, k = f"{kind}:{short(jid)}", 1
        while name in spans:
            k += 1
            name = f"{kind}:{short(jid)}#{k}"
        spans[name] = (a, b)

    agenda_lines: list[tuple[int, int]] = []
    for m in JOB_CONTEXT.finditer(text):
        p, jid = m.start(1), m.group(1)
        la, lb = _line_bounds(text, p)
        line = text[la:lb]
        if text.startswith('"job":"', p - 7) or text.startswith('"job": "', p - 8):
            a = text.rfind("{", 0, p)
            b = text.find("}", m.end())
            put("board_row", jid, a if a >= 0 else la, (b + 1) if b >= 0 else lb)
        elif re.match(r"\d+\. a job: ", line):
            put("agenda_line", jid, la, lb)
            agenda_lines.append((la, lb))
        elif "A job you can do:" in line:
            put("invite", jid, line.find("A job you can do:") + la, lb)
        else:
            sep = max(text.rfind("; ", la, p), text.rfind(": ", la, p))
            a = sep + 2 if sep >= 0 else la
            close = text.find(")", m.end())
            put("mention", jid, a, (close + 1) if 0 <= close < lb else lb)
    if agenda_lines:
        spans["agenda"] = (min(a for a, _ in agenda_lines), max(b for _, b in agenda_lines))
    return spans


def token_spans(offsets: list[tuple[int, int]], cspans: dict[str, tuple[int, int]]) -> dict[str, list[int]]:
    """Token spans [start, end) covering each character span (a token is in a span if it overlaps it)."""
    out: dict[str, list[int]] = {}
    for name, (a, b) in cspans.items():
        idx = [i for i, (s, e) in enumerate(offsets) if e > a and s < b and e > s]
        if idx:
            out[name] = [idx[0], idx[-1] + 1]
    return out


# ---------------------------------------------------------------- rendering

@dataclass
class Rendered:
    ids: list[int]
    text: str
    last: int                      # position of the last prompt token
    decision: int                  # same as `last` in this tool: the position whose next-token answer is the model's choice
    spans: dict[str, list[int]]    # name -> [start, end) in tokens
    messages: list[dict] = field(default_factory=list)
    tools: list[dict] = field(default_factory=list)
    text_sha256: str = ""
    notes: list[str] = field(default_factory=list)
    # The model's own chat template's text for the same prompt. Empty means `text` is that text (we rendered the prompt ourselves). It is set when the ids came from the
    # serving engine (`source == "server"`): the engine may render in another format (gpt-oss: harmony), so the text those ids spell is not what the template writes, and the
    # exact scorer (choice.py) needs the template's own text to cut the call it appends out of the template's rendering of prompt + call.
    template_text: str = ""
    source: str = "template"       # "template": rendered here with the chat template; "server": the token ids are the serving engine's own (render_from_ids)

    @property
    def n_tokens(self) -> int:
        return len(self.ids)


def template_kwargs_for(tokenizer: Any, enable_thinking: bool | None) -> dict:
    """Extra keyword arguments for the chat template. `enable_thinking` is passed only when set (Qwen3/3.5 and some others read it)."""
    return {} if enable_thinking is None else {"enable_thinking": enable_thinking}


def default_id_style(tokenizer: Any) -> str:
    name = str(getattr(tokenizer, "name_or_path", "")).lower()
    return "short9" if ("mistral" in name or "ministral" in name or "mixtral" in name) else "keep"


def render_body(tokenizer: Any, body: dict, *, enable_thinking: bool | None = None, system_join: str = "\n", id_style: str | None = None, template_kwargs: dict | None = None,
                arguments_as: str = "dict") -> Rendered:
    """Apply the model's chat template (with the tools and the generation prompt) and tokenize. Raises if the tokenizer cannot give character offsets (needs a fast tokenizer)."""
    if not getattr(tokenizer, "is_fast", False):
        raise ValueError("a fast tokenizer is needed (character offsets are used to find the named spans); load with use_fast=True")
    msgs = anthropic_to_chat(body, system_join=system_join, id_style=id_style or default_id_style(tokenizer), arguments_as=arguments_as)
    tools = tool_defs(body)
    kw = {**template_kwargs_for(tokenizer, enable_thinking), **(template_kwargs or {})}
    text = tokenizer.apply_chat_template(msgs, tools=tools or None, add_generation_prompt=True, tokenize=False, **kw)
    if not isinstance(text, str):
        text = text[0]
    enc = tokenizer(text, add_special_tokens=False, return_offsets_mapping=True)
    ids = list(enc["input_ids"])
    notes: list[str] = []
    # The template already wrote any beginning-of-text token into the text, so we tokenize without adding one. Check that equals the template's own tokenization.
    try:
        ref = tokenizer.apply_chat_template(msgs, tools=tools or None, add_generation_prompt=True, tokenize=True, return_dict=False, **kw)
        ref = list(ref[0]) if ref and isinstance(ref[0], (list, tuple)) else list(ref)
        if ref != ids:
            notes.append(f"template's own tokenization differs from tokenizing its text ({len(ref)} vs {len(ids)} tokens): using the text's tokenization")
    except Exception as e:  # noqa: BLE001 - older/newer transformers differ here; this check is advisory
        notes.append(f"could not cross-check the template's tokenization: {type(e).__name__}")
    cs = char_spans(text)
    st = system_text(body, system_join)
    if st and text.find(st[:200]) >= 0:
        a = text.find(st[:200])
        cs["system"] = (a, a + len(st))
    spans = token_spans([tuple(o) for o in enc["offset_mapping"]], cs)
    return Rendered(ids=ids, text=text, last=len(ids) - 1, decision=len(ids) - 1, spans=spans, messages=msgs, tools=tools, text_sha256=hashlib.sha256(text.encode("utf-8")).hexdigest(), notes=notes)


# ---------------------------------------------------------------- the serving engine's own prompt

REPLACEMENT_CHAR = chr(0xFFFD)     # what decoding writes for a token that ends inside a multi-byte character


def _decode_plain(tokenizer: Any, ids: list[int]) -> str:
    """Decode ids to text exactly: special tokens written out, no cleanup of spaces before punctuation (the cleanup would change lengths)."""
    return tokenizer.decode(ids, skip_special_tokens=False, clean_up_tokenization_spaces=False)


def offsets_for_ids(tokenizer: Any, ids: list[int]) -> tuple[str, list[tuple[int, int]], str]:
    """The text the token ids spell, and the character range of each token in it: (text, offsets, how).

    `how == "retokenized"`: tokenizing the text gives back exactly these ids, so the tokenizer's own offsets are exact (the usual case).
    `how == "token-by-token"`: it does not (a token split that the tokenizer would not make), so the offsets come from decoding the ids one at a time (a token that ends
    inside a multi-byte character is grouped with the next ones). That is exact for byte-level tokenizers; if the pieces do not add up to the whole text it raises
    rather than guess, because a span placed wrongly would put the attention readings on the wrong words.
    """
    ids = [int(i) for i in ids]
    text = _decode_plain(tokenizer, ids)
    if getattr(tokenizer, "is_fast", False):
        enc = tokenizer(text, add_special_tokens=False, return_offsets_mapping=True)
        if list(enc["input_ids"]) == ids:
            return text, [tuple(o) for o in enc["offset_mapping"]], "retokenized"
    offsets: list[tuple[int, int]] = []
    pieces: list[str] = []
    pos, i, n = 0, 0, len(ids)
    while i < n:
        j = i + 1
        piece = _decode_plain(tokenizer, ids[i:j])
        while REPLACEMENT_CHAR in piece and j < n and j - i < 8:        # an incomplete multi-byte character: join it with the tokens that finish it
            j += 1
            piece = _decode_plain(tokenizer, ids[i:j])
        for _ in range(i, j):
            offsets.append((pos, pos + len(piece)))
        pieces.append(piece)
        pos += len(piece)
        i = j
    if "".join(pieces) != text:
        raise ValueError("the server's token ids cannot be placed in their own text: tokenizing the text does not give the same ids, and decoding the ids one by one does not add up to the text "
                         "(a tokenizer that drops or adds spaces per token). The named spans would be unreliable, so this prompt is refused.")
    return text, offsets, "token-by-token"


def render_from_ids(tokenizer: Any, body: dict, server_ids: list[int], *, enable_thinking: bool | None = None, system_join: str = "\n", id_style: str | None = None,
                    template_kwargs: dict | None = None, arguments_as: str = "dict") -> Rendered:
    """The prompt as the SERVING ENGINE built it: `server_ids` are the token ids the engine itself makes for this recorded request (vLLM: `POST /v1/messages/render`, the
    same converter `/v1/messages` used when it served the request). They are used as they are; nothing is re-rendered from a template, so the prompt that is read is the
    prompt the model was given even where the engine does not use the tokenizer's chat template (gpt-oss: harmony).

    The named spans are found in the text those ids spell. The chat template's own text for the same body is kept in `template_text`: the exact choice scorer cuts the
    text of the call it appends out of it. If the template cannot render the body, `template_text` is empty (and the scorer then refuses, rather than guess).
    """
    ids = [int(i) for i in server_ids]
    if not ids:
        raise ValueError("no token ids from the server for this request")
    text, offsets, how = offsets_for_ids(tokenizer, ids)
    notes: list[str] = []
    if how != "retokenized":
        notes.append("the server's ids do not survive decode-and-retokenize; token offsets come from decoding token by token")
    cs = char_spans(text)
    st = system_text(body, system_join)
    if st and text.find(st[:200]) >= 0:
        a = text.find(st[:200])
        cs["system"] = (a, a + len(st))
    spans = token_spans(offsets, cs)
    messages = anthropic_to_chat(body, system_join=system_join, id_style=id_style or default_id_style(tokenizer), arguments_as=arguments_as)
    tools = tool_defs(body)
    template_text = ""
    try:
        template_text = render_body(tokenizer, body, enable_thinking=enable_thinking, system_join=system_join, id_style=id_style, template_kwargs=template_kwargs,
                                    arguments_as=arguments_as).text
    except Exception as e:  # noqa: BLE001 - the template is only needed for the exact choice scorer; say so rather than fail the whole read
        notes.append(f"the chat template could not render this request ({type(e).__name__}: {str(e)[:160]}): the exact choice scorer cannot be used for it")
    return Rendered(ids=ids, text=text, last=len(ids) - 1, decision=len(ids) - 1, spans=spans, messages=messages, tools=tools, text_sha256=hashlib.sha256(text.encode("utf-8")).hexdigest(),
                    notes=notes, template_text=template_text, source="server")


# ---------------------------------------------------------------- parity with the server's count

@dataclass
class Parity:
    ours: int
    recorded: int | None
    diff: int | None
    ratio: float | None
    ok: bool
    level: str                      # "ok" | "info" | "loud" | "unknown"
    same_tokenizer: bool
    causes: list[str]

    def banner(self) -> str:
        if self.level in ("ok", "unknown"):
            return ""
        bar = "!" * 78
        return (f"{bar}\nPROMPT PARITY MISMATCH: we count {self.ours} tokens, the server recorded {self.recorded} (difference {self.diff:+d}).\n"
                f"We may not be studying the prompt the model really saw. Likely causes:\n" + "\n".join(f"  - {c}" for c in self.causes) + f"\n{bar}")

    def as_dict(self) -> dict:
        return {"ours": self.ours, "recorded": self.recorded, "diff": self.diff, "ratio": self.ratio, "ok": self.ok, "level": self.level, "same_tokenizer": self.same_tokenizer, "causes": self.causes}


def parity_check(ids: list[int] | int, recorded_input_tokens: int | None, *, same_tokenizer: bool = True, tolerance: int = 0, loose_ratio: tuple[float, float] = (0.6, 1.7), warn: bool = True) -> Parity:
    """Compare our prompt length with the server's recorded `usage.input_tokens`.

    `same_tokenizer=True` (a live run of the open model on a vLLM/SGLang server: that server counted with this model's tokenizer): the counts should be equal;
    any difference beyond `tolerance` is "loud". `same_tokenizer=False` (the recorded Haiku requests: Anthropic counted with its own tokenizer): the counts
    differ legitimately, so only a ratio outside `loose_ratio` is loud, otherwise the result is "info".
    A prompt cached by the server may be reported in separate fields (cache_read / cache_creation); pass the sum, not `input_tokens` alone.
    """
    ours = ids if isinstance(ids, int) else len(ids)
    if recorded_input_tokens is None:
        return Parity(ours, None, None, None, True, "unknown", same_tokenizer, ["no recorded token count to compare with"])
    diff = ours - recorded_input_tokens
    ratio = ours / recorded_input_tokens if recorded_input_tokens else None
    causes: list[str] = []
    if same_tokenizer:
        ok = abs(diff) <= tolerance
        level = "ok" if ok else "loud"
        if not ok:
            if abs(diff) <= 2:
                causes.append("a start-of-text token counted by one side only (the template wrote one and the server added another, or the reverse)")
            if 2 <= abs(diff) <= 12:
                causes.append("thinking mode: the template adds an empty or open <think> block when enable_thinking is on/off (try --enable-thinking true/false)")
                causes.append("the generation prompt: the server may add or omit the assistant header")
            if diff < 0:
                causes.append("the server rendered MORE than we did: it may add a default system prompt or date line, or render tool schemas more verbosely")
            else:
                causes.append("we rendered MORE than the server: we may be including something it drops (system blocks, tool definitions, cache marks, thinking blocks)")
            causes.append("system text joined differently (we join blocks with a newline; the study's plain-server path does the same)")
            causes.append("tool arguments rendered differently (an object versus a JSON string) or tool-call ids of a different length")
            causes.append("the server's chat template is not the tokenizer's: a server started with --chat-template or a different revision")
            causes.append("the cached part of the prompt was reported separately (add cache_read and cache_creation tokens to the recorded count)")
    else:
        lo, hi = loose_ratio
        ok = ratio is not None and lo <= ratio <= hi
        level = "info" if ok else "loud"
        causes.append("the recording was counted with another tokenizer (Anthropic's), so equal counts are not expected; a ratio far from 1 means the body was converted wrongly")
        if not ok:
            causes.append("ratio outside the loose band: check that tools, system and every message were rendered (look at the first prompt printed by --dry-run)")
    p = Parity(ours, recorded_input_tokens, diff, ratio, ok, level, same_tokenizer, causes)
    if level == "loud" and warn:
        warnings.warn(p.banner(), stacklevel=2)
    return p


def recorded_input_tokens(reply: dict | None) -> int | None:
    """The server's count of prompt tokens from a recorded reply's `usage` (input plus cache reads and writes), or None."""
    u = (reply or {}).get("usage") or {}
    if "input_tokens" not in u and "prompt_tokens" not in u:
        return None
    n = u.get("input_tokens", u.get("prompt_tokens", 0)) or 0
    return int(n) + int(u.get("cache_read_input_tokens", 0) or 0) + int(u.get("cache_creation_input_tokens", 0) or 0)
