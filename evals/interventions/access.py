"""The ONE place that touches a model.

Everything else in this folder (patching, steering, ablation, attribution, ...) talks to a model only through the functions here, so the lead can swap this
module for the capture lane's adapters at merge without touching the rest. The contract is small:

    load_model(name_or_path, offline=False, ...)  -> (model, tokenizer)
    render_body(tokenizer, body)                  -> text of a Messages request, in the model's own chat template (tools included)
    encode(tokenizer, text)                       -> token ids
    candidate_continuations(tokenizer, body, calls) -> token ids of "start this tool call", as the model would write it
    find_blocks(model)                            -> the decoder blocks (model.model.layers and the other common layouts)
    hooked(model, edits, record)                  -> a context manager: edit and/or record the residual stream, attention output, MLP output
    forward(model, ids, edits, record)            -> logits (and the recorded values)
    generate(model, ids, edits, ...)              -> new token ids, with the edits applied at every step
    score_candidates(model, ids, candidates, edits) -> log-probability of each candidate continuation

Words: the *residual stream* is the running list of numbers each token carries from layer to layer; a *site* is one of the places we can read or change it
(`resid_pre`: entering a block; `resid_post`: leaving it; `attn_out`: what the attention part adds; `mlp_out`: what the MLP part adds); a *position* is a token's
place in the prompt; an *edit* is a function from the values at a site to new values.

Nothing here downloads a model unless `load_model` is called with a name that is not in the local cache, and `offline=True` forbids that. No network call is made
by any other function.
"""
from __future__ import annotations

import contextlib
import difflib
import json
import math
import os
import random
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable, Sequence

import numpy as np
import torch

SITES = ("resid_pre", "resid_post", "attn_out", "mlp_out")

# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Loading
# ---------------------------------------------------------------------------------------------------------------------------------------------------------


def seed_all(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def load_model(name_or_path: str, *, offline: bool = False, dtype: str | None = None, device: str | None = None, quantisation: str | None = None,
               trust_remote_code: bool = False, cache_dir: str | None = None):
    """Load a Hugging Face causal language model and its tokenizer.

    offline=True sets local_files_only, so only a model already in the local cache (or a folder path) loads; nothing is fetched.
    quantisation: None, "8bit" or "4bit" (needs the optional `bitsandbytes` package and a GPU; raises a clear error if it is missing).
    dtype: "float32", "bfloat16" or "float16" (default: the model's own).
    """
    from transformers import AutoModelForCausalLM, AutoTokenizer

    kw: dict[str, Any] = {"trust_remote_code": trust_remote_code}
    if offline:
        kw["local_files_only"] = True
    if cache_dir:
        kw["cache_dir"] = cache_dir
    tok = AutoTokenizer.from_pretrained(name_or_path, **kw)
    mkw = dict(kw)
    if dtype:
        mkw["dtype"] = getattr(torch, dtype)
    if quantisation:
        try:
            import bitsandbytes  # noqa: F401
            from transformers import BitsAndBytesConfig
        except Exception as e:  # pragma: no cover - needs the optional package
            raise RuntimeError("quantisation needs the optional package bitsandbytes (and a GPU): pip install bitsandbytes. " + str(e))
        mkw["quantization_config"] = BitsAndBytesConfig(load_in_8bit=True) if quantisation == "8bit" else BitsAndBytesConfig(load_in_4bit=True)
        mkw["device_map"] = "auto"
    model = AutoModelForCausalLM.from_pretrained(name_or_path, **mkw)
    if not quantisation:
        dev = device or ("cuda" if torch.cuda.is_available() else "cpu")
        model.to(dev)
    model.eval()
    for p in model.parameters():
        p.requires_grad_(False)
    return model, tok


def model_device(model) -> torch.device:
    return next(model.parameters()).device


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Rendering a Messages request in the model's chat template
# ---------------------------------------------------------------------------------------------------------------------------------------------------------


def _text_of(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "".join(b.get("text", "") if isinstance(b, dict) and b.get("type", "text") == "text" else "" for b in content)
    return "" if content is None else str(content)


def body_to_chat(body: dict, *, arguments_as_json: bool = False) -> tuple[list[dict], list[dict] | None]:
    """Turn an Anthropic Messages body {system, tools, messages} into (chat messages, tools) in the shape `apply_chat_template` takes.

    system -> a system message; tool_use blocks -> assistant `tool_calls`; tool_result blocks -> `tool` role messages (named after the call they answer);
    Anthropic's cache marks are ignored. Image blocks are dropped (none occur in the collision prompts).
    """
    msgs: list[dict] = []
    sysc = body.get("system")
    if sysc:
        msgs.append({"role": "system", "content": _text_of(sysc)})
    names: dict[str, str] = {}
    for m in body.get("messages", []):
        role, content = m.get("role"), m.get("content")
        if isinstance(content, str):
            msgs.append({"role": role, "content": content})
            continue
        texts, calls, results = [], [], []
        for b in content or []:
            t = b.get("type")
            if t == "text":
                texts.append(b.get("text", ""))
            elif t == "tool_use":
                names[b.get("id", "")] = b.get("name", "")
                args = b.get("input", {})
                calls.append({"id": b.get("id", ""), "type": "function", "function": {"name": b.get("name", ""), "arguments": json.dumps(args) if arguments_as_json else args}})
            elif t == "tool_result":
                results.append({"role": "tool", "tool_call_id": b.get("tool_use_id", ""), "name": names.get(b.get("tool_use_id", ""), ""), "content": _text_of(b.get("content"))})
        if role == "assistant":
            msg: dict[str, Any] = {"role": "assistant", "content": "".join(texts)}
            if calls:
                msg["tool_calls"] = calls
            msgs.append(msg)
        else:
            msgs.extend(results)
            if texts:
                msgs.append({"role": "user", "content": "\n".join(texts)})
    tools = None
    if body.get("tools"):
        tools = [{"type": "function", "function": {"name": t.get("name", ""), "description": t.get("description", ""), "parameters": t.get("input_schema", {"type": "object", "properties": {}})}} for t in body["tools"]]
    return msgs, tools


def _plain_template(msgs: list[dict], tools: list[dict] | None, add_generation_prompt: bool) -> str:
    """Fallback for a tokenizer with no chat template: plain labelled text. Documented as a stand-in; real runs use the model's own template."""
    out = []
    if tools:
        out.append("Tools:\n" + "\n".join(json.dumps(t["function"]) for t in tools))
    for m in msgs:
        line = f"[{m['role']}] {m.get('content', '')}"
        for c in m.get("tool_calls", []) or []:
            line += f"\n<tool_call>{json.dumps({'name': c['function']['name'], 'arguments': c['function']['arguments']})}</tool_call>"
        out.append(line)
    if add_generation_prompt:
        out.append("[assistant]")
    return "\n".join(out) + ("\n" if not add_generation_prompt else " ")


def render_body(tokenizer, body: dict, *, add_generation_prompt: bool = True, arguments_as_json: bool = False, extra_messages: Sequence[dict] = ()) -> str:
    """The text the model is shown for this request, in its own chat template, tools included. `extra_messages` (already in chat form) are appended."""
    msgs, tools = body_to_chat(body, arguments_as_json=arguments_as_json)
    msgs = msgs + list(extra_messages)
    if getattr(tokenizer, "chat_template", None) is None and not hasattr(tokenizer, "apply_chat_template"):
        return _plain_template(msgs, tools, add_generation_prompt)
    try:
        return tokenizer.apply_chat_template(msgs, tools=tools, tokenize=False, add_generation_prompt=add_generation_prompt)
    except Exception as e:
        if getattr(tokenizer, "chat_template", None):
            raise
        return _plain_template(msgs, tools, add_generation_prompt)


def encode(tokenizer, text: str) -> list[int]:
    """Token ids of already-templated text (the template holds the special tokens, so none are added)."""
    return list(tokenizer(text, add_special_tokens=False)["input_ids"])


def positions_of_substring(tokenizer, text: str, needle: str, *, occurrence: int | None = None) -> list[int]:
    """Token positions whose characters overlap `needle` in `text` (needs a fast tokenizer for offsets). occurrence=None: every occurrence."""
    enc = tokenizer(text, add_special_tokens=False, return_offsets_mapping=True)
    offs = enc["offset_mapping"]
    spans, start = [], 0
    while True:
        i = text.find(needle, start)
        if i < 0:
            break
        spans.append((i, i + len(needle)))
        start = i + max(1, len(needle))
    if occurrence is not None:
        spans = spans[occurrence:occurrence + 1]
    out = []
    for p, (a, b) in enumerate(offs):
        if any(a < e and b > s for s, e in spans):
            out.append(p)
    return out


def candidate_continuations(tokenizer, body: dict, calls: Sequence[tuple[str, dict, str]], *, arguments_as_json: bool = False) -> list[list[int]]:
    """Token ids of "the model starts this tool call", written exactly as the model's chat template writes it.

    calls: (tool name, arguments, cut) where `cut` is the text after which the candidate stops (for an offer: the job id, so the candidate is "begin an offer on
    job X" and does not depend on the price or plan the model would write later). The call is put into the template as an assistant turn, the text that follows
    the generation prompt is the continuation, and it is cut right after the first occurrence of `cut`.
    """
    prompt = render_body(tokenizer, body, add_generation_prompt=True, arguments_as_json=arguments_as_json)
    out = []
    for name, args, cut in calls:
        call_msg = {"role": "assistant", "content": "", "tool_calls": [{"id": "x", "type": "function", "function": {"name": name, "arguments": json.dumps(args) if arguments_as_json else args}}]}
        full = render_body(tokenizer, body, add_generation_prompt=False, arguments_as_json=arguments_as_json, extra_messages=[call_msg])
        if not full.startswith(prompt):
            # Some templates (for example those that add a "thinking" stub) change the earlier text; fall back to the common tool-call form.
            cont = "<tool_call>\n" + json.dumps({"name": name, "arguments": args}) + "\n</tool_call>"
        else:
            cont = full[len(prompt):]
        i = cont.find(cut) if cut else -1
        if cut and i < 0:
            raise ValueError(f"the cut text {cut!r} is not in the rendered call {cont!r}")
        if cut:
            cont = cont[: i + len(cut)]
        out.append(encode(tokenizer, prompt + cont)[len(encode(tokenizer, prompt)):])
    return out


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Finding the parts of a model
# ---------------------------------------------------------------------------------------------------------------------------------------------------------

_BLOCK_PATHS = ("model.layers", "model.model.layers", "transformer.h", "gpt_neox.layers", "model.decoder.layers", "transformer.blocks", "layers", "language_model.model.layers",
                "model.language_model.layers", "base_model.model.model.layers")
_ATTN_NAMES = ("self_attn", "attn", "attention", "self_attention")
_MLP_NAMES = ("mlp", "feed_forward", "ffn")
_NORM_PATHS = ("model.norm", "transformer.ln_f", "gpt_neox.final_layer_norm", "model.decoder.final_layer_norm", "model.final_layernorm", "norm", "ln_f")


def _dig(obj, path: str):
    for part in path.split("."):
        if not hasattr(obj, part):
            return None
        obj = getattr(obj, part)
    return obj


def find_blocks(model) -> list[torch.nn.Module]:
    """The decoder blocks, in order, for the common layouts (`model.model.layers` for Llama, Qwen, Mistral, Gemma; `transformer.h` for GPT-2; and others)."""
    for p in _BLOCK_PATHS:
        b = _dig(model, p)
        if isinstance(b, (torch.nn.ModuleList, list)) and len(b):
            return list(b)
    raise ValueError("could not find the decoder blocks; add the model's layout to _BLOCK_PATHS in access.py")


def block_parts(block) -> tuple[torch.nn.Module, torch.nn.Module]:
    attn = next((getattr(block, n) for n in _ATTN_NAMES if hasattr(block, n)), None)
    mlp = next((getattr(block, n) for n in _MLP_NAMES if hasattr(block, n)), None)
    if attn is None or mlp is None:
        raise ValueError("could not find the attention and MLP parts of a block; add their names to _ATTN_NAMES / _MLP_NAMES")
    return attn, mlp


def final_norm(model) -> torch.nn.Module:
    for p in _NORM_PATHS:
        m = _dig(model, p)
        if isinstance(m, torch.nn.Module):
            return m
    raise ValueError("could not find the final normalisation layer")


def unembedding(model) -> torch.Tensor:
    """The matrix [vocab, d] that turns the final state into logits."""
    head = model.get_output_embeddings()
    return head.weight


def n_layers(model) -> int:
    return len(find_blocks(model))


def d_model(model) -> int:
    return unembedding(model).shape[1]


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Hooks: edit and record
# ---------------------------------------------------------------------------------------------------------------------------------------------------------


@dataclass
class Edit:
    """Change the values at (site, layer). fn takes x of shape [batch, T, d] and returns the same shape."""
    site: str
    layer: int
    fn: Callable[[torch.Tensor], torch.Tensor]

    def __post_init__(self):
        if self.site not in SITES:
            raise ValueError(f"site must be one of {SITES}, not {self.site!r}")


def at_positions(fn: Callable[[torch.Tensor], torch.Tensor], positions: Sequence[int] | None) -> Callable[[torch.Tensor], torch.Tensor]:
    """Apply fn only at the given positions (None: every position). Negative positions count from the end."""
    if positions is None:
        return fn

    def wrapped(x):
        T = x.shape[1]
        idx = torch.tensor(sorted({p % T for p in positions}), device=x.device, dtype=torch.long)
        y = fn(x)
        out = x.clone()
        out[:, idx] = y[:, idx]
        return out
    return wrapped


def compose(*edits: Edit | Iterable[Edit] | None) -> list[Edit]:
    out: list[Edit] = []
    for e in edits:
        if e is None:
            continue
        out.extend([e] if isinstance(e, Edit) else list(e))
    return out


def _first(x):
    return x[0] if isinstance(x, (tuple, list)) else x


def _replace_first(out, new):
    if isinstance(out, tuple):
        return (new,) + tuple(out[1:])
    if isinstance(out, list):
        return [new] + list(out[1:])
    return new


@contextlib.contextmanager
def hooked(model, edits: Sequence[Edit] = (), record: Iterable[tuple[str, int]] | None = None, *, keep_graph: bool = False):
    """Run the model with `edits` applied and the values at the `record` sites (site, layer) saved into the yielded dict.

    Recorded values are the values AFTER any edit at the same site. They are detached copies unless keep_graph=True (needed for gradients).
    Hooks are always removed on exit, so the model is left as it was.
    """
    blocks = find_blocks(model)
    cache: dict[tuple[str, int], torch.Tensor] = {}
    handles = []
    by_site: dict[tuple[str, int], list[Edit]] = {}
    for e in edits:
        if not (0 <= e.layer < len(blocks)):
            raise ValueError(f"layer {e.layer} out of range 0..{len(blocks) - 1}")
        by_site.setdefault((e.site, e.layer), []).append(e)
    want = set(record or [])
    for (s, l) in want:
        if s not in SITES or not (0 <= l < len(blocks)):
            raise ValueError(f"cannot record {(s, l)}")

    def apply(key, x):
        for e in by_site.get(key, ()):
            x = e.fn(x)
        if key in want:
            cache[key] = x if keep_graph else x.detach()
        return x

    for l, blk in enumerate(blocks):
        attn, mlp = block_parts(blk)
        if ("resid_pre", l) in by_site or ("resid_pre", l) in want:
            def pre(mod, args, kwargs, l=l):
                if args:
                    return (apply(("resid_pre", l), args[0]),) + tuple(args[1:]), kwargs
                kwargs = dict(kwargs)
                kwargs["hidden_states"] = apply(("resid_pre", l), kwargs["hidden_states"])
                return args, kwargs
            handles.append(blk.register_forward_pre_hook(pre, with_kwargs=True))
        if ("resid_post", l) in by_site or ("resid_post", l) in want:
            handles.append(blk.register_forward_hook(lambda m, a, o, l=l: _replace_first(o, apply(("resid_post", l), _first(o)))))
        if ("attn_out", l) in by_site or ("attn_out", l) in want:
            handles.append(attn.register_forward_hook(lambda m, a, o, l=l: _replace_first(o, apply(("attn_out", l), _first(o)))))
        if ("mlp_out", l) in by_site or ("mlp_out", l) in want:
            handles.append(mlp.register_forward_hook(lambda m, a, o, l=l: _replace_first(o, apply(("mlp_out", l), _first(o)))))
    try:
        yield cache
    finally:
        for h in handles:
            h.remove()


def as_ids(model, ids) -> torch.Tensor:
    t = torch.as_tensor(ids, dtype=torch.long)
    if t.dim() == 1:
        t = t[None]
    return t.to(model_device(model))


def forward(model, ids, edits: Sequence[Edit] = (), record: Iterable[tuple[str, int]] | None = None, *, grad: bool = False, keep_graph: bool = False):
    """Logits [batch, T, vocab] (and the recorded dict when `record` is given). No gradient unless grad=True."""
    x = as_ids(model, ids)
    ctx = contextlib.nullcontext() if grad else torch.no_grad()
    with ctx, hooked(model, edits, record, keep_graph=keep_graph or grad) as cache:
        logits = model(input_ids=x, use_cache=False).logits
    return (logits, cache) if record is not None else logits


def run_with_cache(model, ids, sites: Iterable[tuple[str, int]] | None = None):
    """Logits and the values at every (site, layer) in `sites` (default: resid_post, attn_out and mlp_out of every layer), for one prompt."""
    if sites is None:
        sites = [(s, l) for l in range(n_layers(model)) for s in ("resid_post", "attn_out", "mlp_out")]
    return forward(model, ids, record=list(sites))


@torch.no_grad()
def generate(model, ids, edits: Sequence[Edit] = (), *, max_new_tokens: int = 32, temperature: float = 0.0, seed: int = 0, eos_id: int | Sequence[int] | None = None) -> list[int]:
    """Greedy (temperature 0) or sampled generation with the edits applied at EVERY step.

    The whole sequence is re-run at each step (no key-value cache), so a position in an edit always means the same absolute token, as it does in a one-shot
    forward pass. That is slower than normal generation, which is fine for the short continuations the tests need (a tool call and its id).
    """
    gen = torch.Generator(device="cpu").manual_seed(seed)
    cur = as_ids(model, ids)
    eos = {eos_id} if isinstance(eos_id, int) else set(eos_id or [])
    new: list[int] = []
    for _ in range(max_new_tokens):
        with hooked(model, edits):
            logits = model(input_ids=cur, use_cache=False).logits[0, -1].float()
        if temperature and temperature > 0:
            p = torch.softmax(logits / temperature, -1).cpu()
            nxt = int(torch.multinomial(p, 1, generator=gen))
        else:
            nxt = int(logits.argmax())
        new.append(nxt)
        if nxt in eos:
            break
        cur = torch.cat([cur, torch.tensor([[nxt]], device=cur.device)], dim=1)
    return new


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Scoring candidates
# ---------------------------------------------------------------------------------------------------------------------------------------------------------


def score_candidates(model, ids, candidates: Sequence[Sequence[int]], edits: Sequence[Edit] = (), *, chunk: int = 16, grad: bool = False) -> torch.Tensor:
    """Log-probability (sum over the candidate's tokens, given the prompt) of each candidate continuation, as a float64 tensor [n].

    `ids` is the prompt; each candidate is a list of token ids. The same edits are applied to every row. Candidates are run as a batch padded on the right
    (a causal model's earlier positions do not see the padding, so no mask is needed). With grad=True the result keeps its graph.
    """
    prompt = torch.as_tensor(ids, dtype=torch.long).reshape(-1).tolist()
    T = len(prompt)
    cands = [list(c) for c in candidates]
    if any(len(c) == 0 for c in cands):
        raise ValueError("a candidate has no tokens")
    outs = []
    dev = model_device(model)
    for s in range(0, len(cands), chunk):
        part = cands[s:s + chunk]
        L = max(len(c) for c in part)
        batch = torch.zeros(len(part), T + L, dtype=torch.long)
        for i, c in enumerate(part):
            batch[i, :T] = torch.tensor(prompt)
            batch[i, T:T + len(c)] = torch.tensor(c)
        batch = batch.to(dev)
        ctx = contextlib.nullcontext() if grad else torch.no_grad()
        with ctx, hooked(model, edits):
            # only the last L + 1 positions are needed (the one before the candidate predicts its first token): this keeps the logits small on a real model
            try:
                logits = model(input_ids=batch, use_cache=False, logits_to_keep=L + 1).logits
                offset = 0
            except TypeError:
                logits = model(input_ids=batch, use_cache=False).logits
                offset = T - 1
        logp = torch.log_softmax(logits.float(), dim=-1)
        for i, c in enumerate(part):
            tgt = torch.tensor(c, device=dev)
            lp = logp[i, offset:offset + len(c)].gather(1, tgt[:, None]).sum()
            outs.append(lp.double())
    return torch.stack(outs)


def choice_distribution(scores: torch.Tensor) -> torch.Tensor:
    """The candidates' probabilities, adjusted to sum to 1 (a softmax over the candidate log-probabilities)."""
    return torch.softmax(scores.double(), dim=0)


def next_token_logprobs(model, ids, edits: Sequence[Edit] = ()) -> torch.Tensor:
    """Log-probabilities over the whole vocabulary for the token after the prompt (float32)."""
    return torch.log_softmax(forward(model, ids, edits)[0, -1].float(), dim=-1)


# ---------------------------------------------------------------------------------------------------------------------------------------------------------
# Aligning two prompts of (possibly) different lengths
# ---------------------------------------------------------------------------------------------------------------------------------------------------------


class AlignmentError(ValueError):
    pass


@dataclass
class Alignment:
    """Which corrupted position receives which clean position when a value is copied between two runs."""
    src_to_dst: dict[int, int]            # clean position -> corrupted position
    unmapped_clean: list[int] = field(default_factory=list)
    unmapped_corrupt: list[int] = field(default_factory=list)
    same_length: bool = False

    def dst_positions(self) -> list[int]:
        return sorted(self.src_to_dst.values())


def align_identity(clean_ids: Sequence[int], corrupt_ids: Sequence[int]) -> Alignment:
    """Position p of the clean prompt goes to position p of the corrupted one. Only valid when the two have the same number of tokens."""
    if len(clean_ids) != len(corrupt_ids):
        raise AlignmentError(f"the prompts have {len(clean_ids)} and {len(corrupt_ids)} tokens: give an explicit span mapping (align_by_diff or your own)")
    return Alignment({i: i for i in range(len(clean_ids))}, [], [], True)


def align_by_diff(clean_ids: Sequence[int], corrupt_ids: Sequence[int], *, min_block: int = 1) -> Alignment:
    """Map the stretches of identical tokens one to one, and positions inside a replaced stretch of the SAME length one to one. Everything else is unmapped
    (and listed), because a value cannot be copied to a place with no counterpart."""
    sm = difflib.SequenceMatcher(a=list(clean_ids), b=list(corrupt_ids), autojunk=False)
    m: dict[int, int] = {}
    for tag, a0, a1, b0, b1 in sm.get_opcodes():
        if tag == "equal" and a1 - a0 >= min_block:
            m.update({a0 + k: b0 + k for k in range(a1 - a0)})
        elif tag == "replace" and (a1 - a0) == (b1 - b0):
            m.update({a0 + k: b0 + k for k in range(a1 - a0)})
    return Alignment(m, [i for i in range(len(clean_ids)) if i not in m], [j for j in range(len(corrupt_ids)) if j not in set(m.values())], len(clean_ids) == len(corrupt_ids))


def differing_positions(clean_ids: Sequence[int], corrupt_ids: Sequence[int]) -> list[int]:
    """For same-length prompts: the positions where the tokens differ."""
    if len(clean_ids) != len(corrupt_ids):
        raise AlignmentError("different lengths")
    return [i for i, (a, b) in enumerate(zip(clean_ids, corrupt_ids)) if a != b]


def kl_divergence(logp_p: torch.Tensor, logp_q: torch.Tensor) -> float:
    """KL(p || q) in nats, from two log-probability vectors over the same support."""
    p = logp_p.double().exp()
    return float((p * (logp_p.double() - logp_q.double())).sum())
