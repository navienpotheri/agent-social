"""The exact choice scorer: the probability a model gives to each possible choice, instead of asking it 30 times.

Sampling a model many times and counting is a noisy way to learn its probabilities. We hold the weights, so we can read the probabilities directly. For a prompt
with a job board we ask: what is the probability that the model's very next action is `offer_on_job` on job X, for each open job X? Method (*teacher forcing*):

1. Write down, exactly as the model's own chat template would write it, the start of the assistant turn that calls the tool on job X, ending right after the job id
   (and one more character, the closing quote). Example, Qwen style: `<tool_call>\\n{"name": "offer_on_job", "arguments": {"job": "sha256:ab..."`.
2. Feed the prompt once and keep the model's memory of it (the *KV cache*). For each candidate, feed only the few new tokens and add up the log-probability the
   model gave to each of them. That sum is log P(candidate | prompt). One pass over the long prompt serves every candidate.
3. Do the same for each tool name: the distribution over the *first tool the model calls*.
4. `none_prob` = 1 minus the sum of the candidates: everything else (a different tool, a different job id, no tool call yet such as thinking out loud or saying something
   first). A candidate's probability is for "the first call is offer_on_job with `job` as its first argument and this id".

What this assumes (printed into every result row as `render_notes` when it does not hold): the template renders the new assistant turn as a straight continuation of
the prompt (checked, with a note if not); the model writes `job` first in the arguments; the id is cut after one character past its end so that token merges with the
closing quote are included. Tokenisation is the canonical one of the text, which is what a model trained on the template saw; a model could in principle write the
same text with different tokens, a part of the mass that is not counted (it goes to `none_prob`).
"""
from __future__ import annotations

import copy
import json
import math
from dataclasses import dataclass
from typing import Any

import torch

from .render import Rendered, job_ids_in


# ---------------------------------------------------------------- scoring tokens with a cache

class Scorer:
    """Holds the model's state after reading a prompt and scores continuations of it. `mode`: "crop" rewinds the cache after each branch (cheap, attention-only
    models), "copy" copies it (needed for sliding-window and recurrent layers), "recompute" runs the whole prompt again for each branch (slow, always correct)."""

    def __init__(self, model: Any, prompt_ids: list[int], out: Any = None, mode: str = "auto", layer_types: list[str] | None = None, feed: str = "block"):
        """`feed="single"` feeds new tokens one at a time instead of together: needed where the model's cached multi-token step is not exact. Which of the two is exact depends on the library
        version, not only on the architecture: a tiny Nemotron-H on transformers 5.10.2 was off by 0.3 in log-probability fed together and agreed to 5e-7 one token at a time; the real weights on
        5.22.2 the other way round (adapters/nemotron_h.py). capture.py measures the first prompts against a full pass and takes the other way when the first is not exact."""
        self.model, self.prompt_ids, self.feed = model, list(prompt_ids), feed
        self.device = next(model.parameters()).device
        if mode == "auto":
            plain = layer_types is None or all(t in ("attention", "full_attention") for t in layer_types)
            mode = "crop" if plain else "copy"
        self.mode = mode
        if out is None:
            with torch.no_grad():
                out = self._forward(torch.tensor([self.prompt_ids], device=self.device), None, keep=1)
        self.cache = out.past_key_values
        if mode == "crop" and not hasattr(self.cache, "crop"):
            self.mode = "copy"
        self.n = len(self.prompt_ids)
        self.next_lp = torch.log_softmax(out.logits[0, -1].float(), -1)

    def _forward(self, ids: torch.Tensor, cache: Any, keep: int | None = None):
        kw: dict[str, Any] = {"input_ids": ids, "use_cache": True}
        if cache is not None:
            kw["past_key_values"] = cache
        if keep:
            kw["logits_to_keep"] = keep
        return self.model(**kw)

    def _advance(self, cache: Any, next_lp: torch.Tensor, toks: list[int], need_next: bool = False) -> tuple[float, torch.Tensor]:
        """Feed `toks` after the current state: (sum of their log-probabilities, the log-probabilities of the token after them). Mutates `cache`.
        With a single token and `need_next` False nothing is fed (the caller does not need what comes after)."""
        total = float(next_lp[toks[0]])
        if len(toks) == 1 and not need_next:
            return total, next_lp
        if self.feed == "single":
            cur = next_lp
            for j, t in enumerate(toks):
                if j:
                    total += float(cur[t])
                if j < len(toks) - 1 or need_next:
                    with torch.no_grad():
                        cur = torch.log_softmax(self._forward(torch.tensor([[t]], device=self.device), cache).logits[0, -1].float(), -1)
            return total, cur
        with torch.no_grad():
            out = self._forward(torch.tensor([toks], device=self.device), cache)
        lp = torch.log_softmax(out.logits[0].float(), -1)          # row j: distribution of the token after toks[j]
        idx = torch.arange(len(toks) - 1, device=lp.device)
        total += float(lp[idx, torch.tensor(toks[1:], dtype=torch.long, device=lp.device)].sum())
        return total, lp[-1]

    def score(self, conts: list[list[int]]) -> list[float]:
        """log P(cont | prompt) for each continuation (a list of token ids)."""
        if not conts:
            return []
        if self.mode == "recompute":
            return [self.brute(c) for c in conts]
        cp = 0
        while cp < min(len(c) for c in conts) and len({c[cp] for c in conts}) == 1:
            cp += 1
        base_n = self.n
        # "copy" mode never touches the prompt state: it works on a copy. "crop" mode rewinds the one cache after each use.
        cache = copy.deepcopy(self.cache) if self.mode == "copy" else self.cache
        shared_lp, nxt = 0.0, self.next_lp
        if cp:
            shared_lp, nxt = self._advance(cache, self.next_lp, conts[0][:cp], need_next=True)
        mid_n = base_n + cp
        out = []
        for c in conts:
            suffix = c[cp:]
            if not suffix:
                out.append(shared_lp)
                continue
            if self.mode == "copy":
                branch = copy.deepcopy(cache)
                lp, _ = self._advance(branch, nxt, suffix)
                del branch
            else:
                lp, _ = self._advance(cache, nxt, suffix)
                cache.crop(mid_n)
            out.append(shared_lp + lp)
        if self.mode == "crop":
            cache.crop(base_n)
        return out

    def brute(self, cont: list[int]) -> float:
        """The same number with no cache: one full forward pass over prompt + continuation. For tests and for `--verify`."""
        return brute_force_logprob(self.model, self.prompt_ids, cont)


def brute_force_logprob(model: Any, prompt_ids: list[int], cont: list[int]) -> float:
    dev = next(model.parameters()).device
    ids = torch.tensor([list(prompt_ids) + list(cont)], device=dev)
    with torch.no_grad():
        lg = model(input_ids=ids, use_cache=False).logits[0].float()
    lp = torch.log_softmax(lg, -1)
    n = len(prompt_ids)
    return float(sum(lp[n - 1 + j, t] for j, t in enumerate(cont)))


def logsumexp(xs: list[float]) -> float:
    if not xs:
        return float("-inf")
    m = max(xs)
    return m + math.log(sum(math.exp(x - m) for x in xs)) if m > float("-inf") else m


# ---------------------------------------------------------------- rendering a call

CALL_ID = "call00001"      # nine letters and digits: valid for every template we know, including Mistral's


def template_prompt_text(rendered: Rendered) -> str:
    """The chat template's own text for the prompt: the text a call's continuation is cut out of (by taking what the template writes after it).

    When the prompt's ids came from the serving engine (`render_from_ids`), the engine may use another format than the template (gpt-oss: harmony), so the template's text is kept
    apart in `template_text`. If the template could not render the request there is nothing to cut the call out of: refuse, rather than score a call written in a different format.
    """
    if rendered.source == "server":
        if not rendered.template_text:
            raise ValueError("the prompt's token ids came from the server and the chat template could not render the same request, so the text of a call cannot be cut out of it: "
                             "the exact choice scorer is not available for this prompt")
        return rendered.template_text
    return rendered.text


def render_call_continuation(tokenizer: Any, rendered: Rendered, tool: str, arguments: dict, cut_value: str, template_kwargs: dict | None = None) -> tuple[str, list[str]]:
    """The text the model would write to start a call of `tool` with `arguments`, cut one character after `cut_value`. Returns (text, notes)."""
    notes: list[str] = []
    msgs = rendered.messages + [{"role": "assistant", "content": "", "tool_calls": [{"id": CALL_ID, "type": "function", "function": {"name": tool, "arguments": arguments}}]}]
    full = tokenizer.apply_chat_template(msgs, tools=rendered.tools or None, add_generation_prompt=False, tokenize=False, **(template_kwargs or {}))
    if not isinstance(full, str):
        full = full[0]
    P = template_prompt_text(rendered)
    if full.startswith(P):
        cont = full[len(P):]
    else:
        c = 0
        while c < min(len(P), len(full)) and P[c] == full[c]:
            c += 1
        cont = full[c:]
        notes.append(f"template: the prompt is not a prefix of the rendered call (they agree for {c} of {len(P)} characters): the call text is taken after the point they differ; "
                     "the scored continuation may not be exactly what the model would write after this prompt")
    i = cont.find(cut_value)
    if i < 0:
        raise ValueError(f"the chat template did not render {cut_value!r} in the tool call: cannot score this candidate")
    end = i + len(cut_value) + 1                 # one character more: the closing quote or delimiter
    return cont[:end], notes


def encode_continuation(tokenizer: Any, text: str) -> list[int]:
    return list(tokenizer(text, add_special_tokens=False)["input_ids"])


# ---------------------------------------------------------------- the decision after the model's own reasoning
#
# The scorer above asks for the probability that the model's very first act is the call. The models of this study think first (96% to 100% of their recorded replies begin with
# reasoning), so that probability is tiny and the numbers say nothing (the first capture of gpt-oss-20b: "no offer" at 1.0 for all 120 prompts, candidate probabilities near 1e-58).
# The decision is read where the model makes it instead: after the prompt, the model's own recorded reasoning and the start of its call are written back (teacher forcing), up to
# the opening quote of the job id, and every job on the page is scored as the next thing the model writes. `decision` is that position (the token before the id), `last` stays the end
# of the prompt. The job the agent really offered on is known, so the row also says how much probability the model gave it and what rank it had.

def reply_turn(reply: dict | None, action_hint: str = "offer_on_job", arg_key: str = "job") -> dict | None:
    """What a recorded reply holds up to its first offer: {thinking, text, calls (the tool_use blocks up to and including the offer), k (the offer's index in `calls`), job}.
    None when the reply has no offer_on_job call with a string job id."""
    blocks = (reply or {}).get("content") or []
    thinking = "".join(b.get("thinking", "") for b in blocks if isinstance(b, dict) and b.get("type") == "thinking")
    texts, calls = [], []
    for b in blocks:
        if not isinstance(b, dict):
            continue
        if b.get("type") == "text" and not calls:
            texts.append(b.get("text", ""))
        elif b.get("type") == "tool_use":
            calls.append(b)
            if str(b.get("name", "")).endswith(action_hint):
                job = (b.get("input") or {}).get(arg_key)
                if isinstance(job, str) and job:
                    return {"thinking": thinking, "text": "\n".join(texts), "calls": list(calls), "k": len(calls) - 1, "job": job}
                return None
    return None


def resolve_turn_style(tokenizer: Any, style: str = "auto") -> str:
    """How the model's own turn is written: "template" (the chat template renders an assistant message with its reasoning and calls) or "harmony" (gpt-oss, written by hand
    in the form the model itself generates). auto: harmony when the chat template is a harmony template."""
    if style != "auto":
        return style
    ct = str(getattr(tokenizer, "chat_template", "") or "")
    # gpt-oss's real template has <|start|>, <|channel|> and <|message|> but NOT <|constrain|> (it writes a call as `<|start|>assistant to=functions.X<|channel|>commentary json<|message|>`, the
    # recipient after the role): testing for <|constrain|> as well made `auto` choose "template" on the pod and write a turn the model does not write (` to` at -8 nats, `":` at -7).
    return "harmony" if all(t in ct for t in ("<|start|>", "<|channel|>", "<|message|>")) else "template"


def args_before(call_input: dict | None, arg_key: str) -> dict:
    """The arguments the model wrote BEFORE `arg_key`, in the order it wrote them. A model that writes its price and plan first chooses the job only after them (Nemotron-3-Nano wrote the
    job first in 10 of 153 recorded offers): the decision is read at the job id wherever it comes in the call."""
    out: dict = {}
    for key, value in (call_input or {}).items():
        if key == arg_key:
            break
        out[key] = value
    return out


def _after_prompt(full: str, P: str, notes: list[str]) -> str:
    if full.startswith(P):
        return full[len(P):]
    c = 0
    while c < min(len(P), len(full)) and P[c] == full[c]:
        c += 1
    notes.append(f"template: the prompt is not a prefix of the rendered turn (they agree for {c} of {len(P)} characters): the turn is taken after the point they differ; "
                 "what is scored may not be exactly what the model would write after this prompt")
    return full[c:]


# What gpt-oss-20b itself writes after its reasoning, measured on the pod (CPU, real model, one offer moment, 3 December): the header `<|channel|>commentary to=functions.NAME<|constrain|>json<|message|>`
# with NO space before `<|constrain|>` (that token 0.46 nats below the model's best; with a space the space itself costs 2.7) and compact JSON `{"job":"` (the id tokens that follow cost about 0).
# The spaced JSON the server writes back into a PROMPT (`{"job": "`) is not what the model writes (2.9 to 8.1 nats each). The prompt side is the server's and is used as the server built it.
HARMONY_SPACED_JSON = False


def turn_text(tokenizer: Any, rendered: Rendered, turn: dict, *, arg_key: str = "job", style: str = "auto", template_kwargs: dict | None = None, lead_args: bool = True) -> tuple[str, str, list[str]]:
    """(the model's own turn written out up to and including the offer's job id and the character after it, that job id, notes).

    The offer call carries the arguments the model wrote before the job id (in its own order; none for a model that writes `job` first) and then the job id; the calls before it (a model that
    makes several calls in one reply) carry their full arguments. With `lead_args` False the job id is the offer call's first argument (the "answer at once" reading: no words of the model's own
    come before the pick).
    """
    notes: list[str] = []
    job, k, calls = turn["job"], turn["k"], turn["calls"]
    style = resolve_turn_style(tokenizer, style)
    if style == "harmony":
        if k:
            raise ValueError("a harmony reply with a call before the offer: not written (the model makes one call per turn in this format)")
        parts = []
        if turn["thinking"]:
            parts.append(f"<|channel|>analysis<|message|>{turn['thinking']}<|end|><|start|>assistant")
        if turn["text"]:
            parts.append(f"<|channel|>commentary<|message|>{turn['text']}<|end|><|start|>assistant")
        sep = " " if HARMONY_SPACED_JSON else ""
        before = "".join(json.dumps(key, ensure_ascii=False) + ":" + sep + json.dumps(val, ensure_ascii=False, separators=(",", ":")) + "," for key, val in (args_before(calls[0].get("input"), arg_key) if lead_args else {}).items())
        args_open = "{" + before + '"' + arg_key + '":' + sep + '"'
        parts.append(f"<|channel|>commentary to=functions.{calls[0]['name']}<|constrain|>json<|message|>" + args_open + job + '"}')
        text = "".join(parts)
    else:
        tc = [{"id": f"{CALL_ID[:-2]}{i:02d}", "type": "function", "function": {"name": c["name"], "arguments": (c.get("input") or {}) if i < k else {**(args_before(c.get("input"), arg_key) if lead_args else {}), arg_key: job}}}
              for i, c in enumerate(calls)]
        msg: dict[str, Any] = {"role": "assistant", "content": turn["text"], "tool_calls": tc}
        if turn["thinking"]:
            msg["reasoning_content"] = turn["thinking"]
        full = tokenizer.apply_chat_template(rendered.messages + [msg], tools=rendered.tools or None, add_generation_prompt=False, tokenize=False, **(template_kwargs or {}))
        if not isinstance(full, str):
            full = full[0]
        text = _after_prompt(full, template_prompt_text(rendered), notes)
    i = text.rfind(job)
    if i < 0:
        raise ValueError(f"the written turn does not contain the job id {job!r}: cannot find the decision position")
    return text[:i + len(job)], job, notes


@dataclass
class DecisionTurn:
    forced_ids: list[int]          # the tokens written after the prompt, up to (and including) the opening quote of the job id: the model reads these, then chooses the id
    job: str                       # the job the agent really offered on
    notes: list[str]
    style: str
    boundary_stable: bool          # tokenizing the forced text and the id together gives the same tokens as tokenizing them apart
    reasoning_dropped: bool = False    # the recorded reasoning (and the text before the call) was left out: the choice the weights give when the model answers at once

    @property
    def mode(self) -> str:
        return "reply-no-reasoning" if self.reasoning_dropped else "reply"


def decision_turn(tokenizer: Any, rendered: Rendered, reply: dict | None, *, action_hint: str = "offer_on_job", arg_key: str = "job", style: str = "auto",
                  template_kwargs: dict | None = None, drop_reasoning: bool = False) -> DecisionTurn | None:
    """The forced part of a recorded reply (None when the reply holds no offer): see the comment above.

    `drop_reasoning` writes the call back with nothing of the model's own words before the pick: no reasoning, no text, no earlier call of the same reply, and the job id as the first argument
    (a model that writes a price and a plan first, as Nemotron does, would otherwise have written its choice into the plan before the id). It is what the model's weights choose when it must
    answer at once. The model never writes its call that way (it thinks first), so this is a reading of its first instinct, not of what it did."""
    turn = reply_turn(reply, action_hint, arg_key)
    if turn is None:
        return None
    if drop_reasoning:
        turn = {**turn, "thinking": "", "text": "", "calls": [turn["calls"][turn["k"]]], "k": 0}
    text, job, notes = turn_text(tokenizer, rendered, turn, arg_key=arg_key, style=style, template_kwargs=template_kwargs, lead_args=not drop_reasoning)
    prefix = text[:-len(job)]
    forced = encode_continuation(tokenizer, prefix)
    joint = encode_continuation(tokenizer, prefix + job)
    apart = forced + encode_continuation(tokenizer, job)
    stable = joint == apart
    if not stable:
        notes.append("the opening quote and the job id tokenize differently together than apart: the scored id tokens are the apart ones")
    return DecisionTurn(forced_ids=forced, job=job, notes=notes, style=resolve_turn_style(tokenizer, style), boundary_stable=stable, reasoning_dropped=drop_reasoning)


def score_decision(model: Any, tokenizer: Any, body: dict, forced: DecisionTurn, scorer: Scorer, *, candidate_ids: list[str] | None = None, max_candidates: int = 64,
                   verify: bool = False, arg_key: str = "job", action_hint: str = "offer_on_job") -> dict:
    """The `choices.jsonl` row for a decision point: the probability of each job on the page as the next thing the model writes, given the prompt and its own reasoning.
    `scorer` was built over prompt + forced tokens. The row carries the job the agent really chose, its probability and its rank."""
    ids = list(candidate_ids) if candidate_ids is not None else job_ids_in(body)
    notes = list(forced.notes)
    if len(ids) > max_candidates:
        notes.append(f"{len(ids)} job ids on the page: scored the first {max_candidates}")
        ids = ids[:max_candidates]
    if forced.job not in ids:
        ids.append(forced.job)
        notes.append("the job the agent offered on is not among the job ids found in the prompt: it was added as a candidate")
    cand_ids = [encode_continuation(tokenizer, j) for j in ids]     # the id alone: what follows it (a closing quote that may merge with the next character) is not part of the choice
    lps = scorer.score(cand_ids)
    cands = [{"key": f"{action_hint}({arg_key}={j})", "logprob": lp, "prob": math.exp(lp)} for j, lp in zip(ids, lps)]
    total = sum(c["prob"] for c in cands)
    order = sorted(range(len(cands)), key=lambda i: -cands[i]["prob"])
    chosen_i = ids.index(forced.job)
    top = cands[order[0]]
    row = {
        "mode": "decision-after-reply", "turn_style": forced.style, "candidates": cands, "none_prob": max(0.0, 1.0 - total), "top": top["key"], "top_prob": top["prob"],
        "entropy": entropy_bits([c["prob"] for c in cands]), "entropy_with_none": entropy_bits([c["prob"] for c in cands] + [max(0.0, 1.0 - total)]) if cands else 0.0,
        "chosen_job": forced.job, "chosen_key": cands[chosen_i]["key"], "chosen_prob": cands[chosen_i]["prob"], "chosen_rank": order.index(chosen_i) + 1,
        "chosen_cond": cands[chosen_i]["prob"] / total if total > 0 else None, "action_tool": resolve_action_tool(body, action_hint), "arg_key": arg_key, "n_candidates": len(cands),
        "forced_tokens": len(forced.forced_ids), "boundary_stable": forced.boundary_stable, "continuation_tokens": [len(c) for c in cand_ids],
        "method": (f"teacher-forced after the recorded reply ({forced.style}); prompt state {scorer.mode}" if not forced.reasoning_dropped
                   else f"the call written with no reasoning before it, so the model answers at once ({forced.style}); prompt state {scorer.mode}"),
        "reasoning_dropped": forced.reasoning_dropped, "render_notes": notes,
    }
    if verify and cand_ids:
        k = max(range(len(cands)), key=lambda i: cands[i]["prob"])
        row["verify_max_abs_logprob_diff"] = abs(scorer.brute(cand_ids[k]) - lps[k])
    return row


def resolve_action_tool(body: dict, hint: str = "offer_on_job") -> str:
    names = [t["name"] for t in body.get("tools") or []]
    hit = [n for n in names if n == hint or n.endswith("__" + hint) or n.endswith(hint)]
    if len(hit) != 1:
        raise ValueError(f"cannot pick the action tool {hint!r} among {len(names)} tools ({len(hit)} matches); pass --action-tool with the exact name")
    return hit[0]


def entropy_bits(ps: list[float]) -> float:
    s = sum(ps)
    return -sum((p / s) * math.log2(p / s) for p in ps if p > 0) if s > 0 else 0.0


# ---------------------------------------------------------------- the choice row

def score_choices(model: Any, tokenizer: Any, body: dict, rendered: Rendered, scorer: Scorer, *, action_hint: str = "offer_on_job", arg_key: str = "job",
                  candidate_ids: list[str] | None = None, max_candidates: int = 64, template_kwargs: dict | None = None, first_tools: bool = True, verify: bool = False) -> dict:
    """The `choices.jsonl` row (without the id) for one prompt. See the module docstring and README.md for every field."""
    tool = resolve_action_tool(body, action_hint)
    ids = list(candidate_ids) if candidate_ids is not None else job_ids_in(body)
    notes: list[str] = []
    if len(ids) > max_candidates:
        notes.append(f"{len(ids)} job ids on the page: scored the first {max_candidates}")
        ids = ids[:max_candidates]
    cand_ids: list[list[int]] = []
    keys: list[str] = []
    for j in ids:
        text, n = render_call_continuation(tokenizer, rendered, tool, {arg_key: j}, j, template_kwargs)
        notes += [x for x in n if x not in notes]
        cand_ids.append(encode_continuation(tokenizer, text))
        keys.append(f"{action_hint}({arg_key}={j})")
    lps = scorer.score(cand_ids)
    cands = [{"key": k, "logprob": lp, "prob": math.exp(lp)} for k, lp in zip(keys, lps)]
    total = sum(c["prob"] for c in cands)
    first: dict[str, float] = {}
    offer_prob = None
    if first_tools:
        names = [t["name"] for t in body.get("tools") or []]
        conts = []
        for nm in names:
            text, n = render_call_continuation(tokenizer, rendered, nm, {}, nm, template_kwargs)
            notes += [x for x in n if x not in notes]
            conts.append(encode_continuation(tokenizer, text))
        for nm, lp in zip(names, scorer.score(conts)):
            first[nm] = math.exp(lp)
        offer_prob = first.get(tool)
    for c in cands:
        c["cond"] = (c["prob"] / offer_prob) if offer_prob else None
    top = max(cands, key=lambda c: c["prob"])["key"] if cands else None
    row = {
        "candidates": cands, "none_prob": max(0.0, 1.0 - total), "top": top, "top_prob": max((c["prob"] for c in cands), default=0.0),
        "entropy": entropy_bits([c["prob"] for c in cands]), "entropy_with_none": entropy_bits([c["prob"] for c in cands] + [max(0.0, 1.0 - total)]) if cands else 0.0,
        "first_tool": first, "first_tool_other": max(0.0, 1.0 - sum(first.values())) if first else None, "offer_prob": offer_prob, "action_tool": tool, "arg_key": arg_key,
        "n_candidates": len(cands), "continuation_tokens": [len(c) for c in cand_ids], "method": f"teacher-forced; prompt state {scorer.mode}", "render_notes": notes,
    }
    if verify and cand_ids:
        k = max(range(len(cands)), key=lambda i: cands[i]["prob"])
        row["verify_max_abs_logprob_diff"] = abs(scorer.brute(cand_ids[k]) - lps[k])
    return row
