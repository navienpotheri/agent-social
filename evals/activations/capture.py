"""Capture a model's internal state at the moment it decides, and the exact probability of each possible choice.

    python -m evals.activations.capture --model <hf id or local path> --requests <jsonl or run folder> --out <store dir> \\
        --layers every:4 --positions last,decision --kinds resid_post,attn_out --dtype float16 --choices auto --resume

What it does for each recorded prompt: render it with the model's own chat template (render.py), run ONE forward pass with read-only hooks that copy the requested
vectors at the requested positions (hooks.py), optionally the attention from the decision position to the named parts of the prompt (attention.py) and the experts
the router chose (router.py), then score every candidate choice exactly (choice.py). Each prompt is saved as soon as it is done, so a stopped run is resumed with
`--resume`. Batch size is always 1 (prompts are 5 to 15 thousand tokens). The store format is described in store.py and README.md.

Nothing here sends anything over a network except what `transformers` itself does to download a model you name. It was tested on tiny random models on a CPU;
NOT on any real model or GPU (see STATUS.md).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import sys
import time
import warnings
from typing import Any

import numpy as np

from . import SCHEMA, TOOL_NAME, __version__
from .inputs import PromptItem, load_requests
from .loops import is_looped, parse_layers, probe_schedule, virtual_table
import dataclasses

from .render import Rendered, job_ids_in, parity_check, render_body, render_from_ids, short
from .server_ids import attach_server_ids, ids_digest
from .store import StoreWriter

TENSOR_KINDS = ("resid_pre", "resid_post", "attn_out", "mlp_out", "mixer_out")
SIZE_BYTES = {"float16": 2, "float32": 4}


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="python -m evals.activations.capture", description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--model", required=True, help="a Hugging Face model id or a local folder")
    ap.add_argument("--revision", default=None, help="a specific model revision (commit hash) to download; recorded in the manifest")
    ap.add_argument("--requests", help="a JSONL of recorded request bodies, a JSON file of them, a turns.jsonl, or a run folder")
    ap.add_argument("--out", help="the store folder to write")
    ap.add_argument("--layers", default="every:4", help="all | every:N | a list such as 0,5,10-20,-1 (layers count block calls in order: see loops.py)")
    ap.add_argument("--positions", default="last,decision", help="comma list from: last (the final prompt token), decision (with --decision reply: the token before the job id, after the model's own "
                    "reasoning and the start of its call; otherwise the same token as last)")
    ap.add_argument("--kinds", default="resid_post", help="comma list from: resid_pre, resid_post, attn_out, mlp_out, mixer_out (tensors); attn_pattern, router (extra files)")
    ap.add_argument("--dtype", default="float16", choices=["float16", "float32"], help="the dtype of the stored vectors")
    ap.add_argument("--model-dtype", default="bfloat16", choices=["bfloat16", "float16", "float32", "auto"], help="the dtype the model is loaded in (not the stored dtype)")
    ap.add_argument("--device", default="auto", help="auto (all GPUs if any, else CPU), cpu, cuda, or cuda:N")
    ap.add_argument("--attn-implementation", default=None, help="sdpa, eager or flash_attention_2; default: the model's own choice (gpt-oss needs eager or a flash kernel with sinks)")
    ap.add_argument("--trust-remote-code", action="store_true", help="allow a model's own code to run (needed for some new architectures; only for a model you trust)")
    ap.add_argument("--server-ids", default=None, help="a file made by `python -m evals.activations.server_ids`: the serving engine's OWN token ids for the recorded requests. The prompts read are exactly "
                    "the rows of that file, in its order, with those ids as they are (nothing is rebuilt from the chat template). Use it for every live run; it is the only way to read "
                    "the prompt a gpt-oss model was given (the server renders it with harmony, not the template). Without it the prompt is rebuilt from the template and the parity check "
                    "says whether that matched.")
    ap.add_argument("--max-prompts", type=int, default=None, help="process at most this many prompts in this run")
    ap.add_argument("--order", choices=["file", "interleaved"], default="file",
                    help="the order the prompts are read in: the order of the file, or interleaved (every stretch of the list is spread evenly over the whole list, so a run that is "
                    "stopped early, by --max-prompts, --stop-at or a crash, still holds an even sample of the whole run instead of only its first part)")
    ap.add_argument("--stop-at", default=None, help="a UTC time such as 2026-12-04T19:30:00Z: no new prompt is started after it. What was read is kept, the manifest says how many were not run, "
                    "and --resume continues")
    ap.add_argument("--abort-after", type=int, default=3, help="a prompt that raises (out of memory, an unexpected shape) is recorded in the manifest (`failed`) and the run goes on; stop after this "
                    "many failures in a row (a cause that will not go away)")
    ap.add_argument("--max-tokens", type=int, default=None, help="skip (and record) prompts longer than this many tokens")
    ap.add_argument("--resume", action="store_true", help="continue a stopped run in --out: prompts already done are skipped")
    ap.add_argument("--dry-run", action="store_true", help="render the prompts, count tokens, estimate size and time; load no weights, write nothing")
    ap.add_argument("--show-prompts", type=int, default=1, help="how many rendered prompts a dry run prints in full (default 1)")
    ap.add_argument("--choices", default="auto", choices=["auto", "on", "off"], help="score every candidate choice exactly (auto: when the prompts have an offer_on_job tool)")
    ap.add_argument("--decision", choices=["auto", "prompt", "reply"], default="auto",
                    help="where the choice is read. reply: after the model's own recorded reasoning and the start of its call (the prompt, then what the model wrote, up to the job id: the moment it "
                    "decides; `decision` is the token before the id). prompt: at the end of the prompt (the probability that the model calls the tool at once: tiny for a model that thinks first). "
                    "auto (default): reply for a prompt whose recorded reply made an offer, prompt for the rest. With `reply`, prompts with no recorded offer are skipped and listed.")
    ap.add_argument("--turn-style", choices=["auto", "template", "harmony"], default="auto", help="how the model's own turn is written back for --decision reply: the chat template, or harmony by hand (gpt-oss); auto picks by the template")
    ap.add_argument("--drop-reasoning", action="store_true", help="with --decision reply: write the call back with NO reasoning and no text before it: the choice the model's weights give when it must answer at once. "
                    "The model never writes its call that way (it thinks first), so this reads its first instinct, not what the agent did; the exact scores are still of the job ids on the page")
    ap.add_argument("--action-tool", default="offer_on_job", help="the tool whose candidates are scored (matched by the end of its name)")
    ap.add_argument("--arg-key", default="job", help="the argument of that tool that names the job")
    ap.add_argument("--max-candidates", type=int, default=64)
    ap.add_argument("--verify-choices", type=int, default=2, help="re-score the top candidate by a full forward pass for the first N prompts and record the difference")
    ap.add_argument("--allow-verify-mismatch", action="store_true", help="keep going when the cached choice scores of a prompt checked by --verify-choices differ from a full forward pass by more than the limit. Default: stop at once, because then the scores are not the model's (the first Nemotron capture of 3 Dec 2026 printed the warning at its first prompts and ran on for 55 minutes)")
    ap.add_argument("--scoring-feed", choices=["auto", "block", "single"], default="auto",
                    help="how a candidate's tokens are fed after the prompt's cached state when the choices are scored: together (block) or one at a time (single). auto (default): the adapter's own "
                    "and, if the check against a full forward pass (--verify-choices) fails and the adapter names another way, that one; the manifest records which. Which way is exact depends on the "
                    "library version (a Mamba hybrid: one token at a time on transformers 5.10.2, together on 5.22.2). block or single: that way only, and a failed check stops the run")
    ap.add_argument("--attn-per-head", action="store_true", help="store attention per head instead of the mean over heads")
    ap.add_argument("--enable-thinking", choices=["true", "false"], default=None, help="pass enable_thinking to the chat template (Qwen3 family and others); default: not passed")
    ap.add_argument("--server-tokenizer", choices=["auto", "same", "other"], default="auto", help="was the recorded token count made with this model's tokenizer? (live runs on an open model: same)")
    ap.add_argument("--parity-tolerance", type=int, default=0, help="allowed token-count difference when the server used this model's tokenizer")
    ap.add_argument("--strict-parity", action="store_true", help="stop at the first parity mismatch (default: warn loudly, record it, go on)")
    ap.add_argument("--drop-partials", action="store_true", help="delete the working files after a complete run (they hold a second copy of the vectors)")
    ap.add_argument("--dump-modules", action="store_true", help="print the architecture's module names and what the adapter found (loads the config only, no weights) and exit")
    ap.add_argument("--assumed-tokens-per-sec", type=float, default=2500.0, help="for the dry-run time estimate only (a guess; measure with a real run)")
    return ap


# ---------------------------------------------------------------- loading

def _versions() -> dict:
    out = {"python": platform.python_version(), "platform": platform.platform()}
    for mod in ("torch", "transformers", "safetensors", "numpy", "accelerate", "tokenizers"):
        try:
            out[mod] = __import__(mod).__version__
        except Exception:  # noqa: BLE001
            out[mod] = None
    try:
        import torch
        out["cuda"] = torch.version.cuda if torch.cuda.is_available() else None
        out["gpus"] = [torch.cuda.get_device_name(i) for i in range(torch.cuda.device_count())] if torch.cuda.is_available() else []
    except Exception:  # noqa: BLE001
        pass
    return out


def load_tokenizer(a: argparse.Namespace):
    from transformers import AutoTokenizer
    return AutoTokenizer.from_pretrained(a.model, revision=a.revision, use_fast=True, trust_remote_code=a.trust_remote_code)


def load_model(a: argparse.Namespace):
    import torch
    from transformers import AutoConfig, AutoModelForCausalLM

    dt = {"bfloat16": torch.bfloat16, "float16": torch.float16, "float32": torch.float32, "auto": "auto"}[a.model_dtype]
    kw: dict[str, Any] = {"revision": a.revision, "trust_remote_code": a.trust_remote_code}
    if a.attn_implementation:
        kw["attn_implementation"] = a.attn_implementation
    if a.device == "auto":
        kw["device_map"] = "auto" if torch.cuda.is_available() else None
    elif a.device.startswith("cuda"):
        kw["device_map"] = {"": a.device}
    errors = []
    classes = [AutoModelForCausalLM]
    for nm in ("AutoModelForMultimodalLM", "AutoModelForImageTextToText"):
        try:
            import transformers
            classes.append(getattr(transformers, nm))
        except AttributeError:
            pass
    cfg = AutoConfig.from_pretrained(a.model, revision=a.revision, trust_remote_code=a.trust_remote_code)
    for cls in classes:
        for dkey in ("dtype", "torch_dtype"):
            try:
                kk = {k: v for k, v in kw.items() if v is not None}
                m = cls.from_pretrained(a.model, config=cfg, **{dkey: dt}, **kk)
                m.eval()
                return m
            except TypeError as e:
                errors.append(f"{cls.__name__}({dkey}): {e}")
            except Exception as e:  # noqa: BLE001
                errors.append(f"{cls.__name__}: {type(e).__name__}: {str(e)[:200]}")
                break
    raise RuntimeError("could not load the model:\n  " + "\n  ".join(errors[-6:]))


def revision_of(model: Any, a: argparse.Namespace) -> str:
    h = getattr(model.config, "_commit_hash", None)
    if h:
        return str(h)
    if a.revision:
        return a.revision
    cfgp = os.path.join(a.model, "config.json")
    if os.path.exists(cfgp):
        with open(cfgp, "rb") as f:
            return "local:" + hashlib.sha256(f.read()).hexdigest()[:16]
    return "unknown"


# ---------------------------------------------------------------- planning

def plan_kinds(a: argparse.Namespace, adapter: Any, n_virtual: int) -> tuple[dict, dict[str, list[int]], list[str]]:
    """(manifest kinds for tensor kinds, wanted: kind -> virtual layers for every kind incl. attn_pattern and router, notes)."""
    layers = parse_layers(a.layers, n_virtual)
    avail = adapter.available_kinds()
    notes: list[str] = []
    wanted: dict[str, list[int]] = {}
    spec: dict[str, dict] = {}
    positions = [p.strip() for p in a.positions.split(",") if p.strip()]
    bad = [p for p in positions if p not in ("last", "decision")]
    if bad:
        raise ValueError(f"unknown positions {bad}: use last and/or decision")
    for k in [x.strip() for x in a.kinds.split(",") if x.strip()]:
        if k not in avail:
            notes.append(f"kind {k!r} is not available for this architecture ({adapter.arch}); available: {', '.join(avail)}: skipped")
            continue
        wanted[k] = layers
        if k in TENSOR_KINDS:
            spec[k] = {"layers": layers, "positions": positions, "dtype": a.dtype}
    return spec, wanted, notes


def capture_spec(a: argparse.Namespace, spec: dict, wanted: dict, model_meta: dict, ids_prov: dict | None = None) -> dict:
    out = {"model": {k: model_meta[k] for k in ("hf_id", "revision", "arch", "n_layers", "d_model")}, "kinds": spec, "wanted": {k: list(v) for k, v in wanted.items()}, "dtype": a.dtype,
           "per_head": bool(a.attn_per_head), "enable_thinking": a.enable_thinking, "server_ids_sha256": (ids_prov or {}).get("file_sha256")}
    if getattr(a, "drop_reasoning", False):
        out["drop_reasoning"] = True             # only when set: a store made without it keeps the identity it had, so it can still be resumed
    return out


def interleaved_order(n: int) -> list[int]:
    """0..n-1 in an order where every prefix is spread evenly over the range (bit-reversed counting): for 8: 0 4 2 6 1 5 3 7. A run that stops after k prompts then holds k prompts
    spread over the whole list, not the first k."""
    if n <= 0:
        return []
    bits = max(1, (n - 1).bit_length())
    return [j for j in (int(format(i, f"0{bits}b")[::-1], 2) for i in range(1 << bits)) if j < n]


def parse_stop_at(text: str | None) -> float | None:
    """A UTC time (ISO 8601, `Z` or an offset; no zone means UTC) as seconds since the epoch; None for no limit."""
    if not text:
        return None
    import datetime as dt
    t = dt.datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    return (t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)).timestamp()


def load_items(a: argparse.Namespace, limit: int | None = None) -> tuple[list[PromptItem], dict | None]:
    """(the prompts to read, the provenance of the ids file or None). With --server-ids the file is the selection (see server_ids.attach_server_ids).
    --order interleaved puts the prompts in an order where every prefix is spread over the whole list (the limit then keeps such a prefix)."""
    interleave = getattr(a, "order", "file") == "interleaved"
    if a.server_ids:
        items, prov = attach_server_ids(load_requests(a.requests), a.server_ids)
    else:
        items, prov = load_requests(a.requests, limit=None if interleave else limit), None
    if interleave:
        items = [items[j] for j in interleaved_order(len(items))]
    return (items[:limit] if limit else items), prov


def render_item(tok: Any, it: PromptItem, a: argparse.Namespace) -> tuple[Rendered, dict]:
    think = None if a.enable_thinking is None else (a.enable_thinking == "true")
    if it.server_ids is not None:
        r = render_from_ids(tok, it.body, it.server_ids, enable_thinking=think)
        top = max(r.ids)
        if top >= len(tok):
            raise ValueError(f"{it.id}: the server's ids contain {top}, but this tokenizer has {len(tok)} tokens: the ids file was made by a server of another model")
    else:
        r = render_body(tok, it.body, enable_thinking=think)
    same = (it.server_tokenizer == "same") if a.server_tokenizer == "auto" else (a.server_tokenizer == "same")
    par = parity_check(r.ids, it.recorded_input_tokens, same_tokenizer=same, tolerance=a.parity_tolerance, warn=False)
    return r, par.as_dict() | {"banner": par.banner()}


def candidates_for(it: PromptItem) -> list[str] | None:
    """The jobs on the page: the input row's `jobsInView` label when it has one (the recorded moments do), else every job id found in the prompt (None)."""
    from .render import job_ids_in
    v = it.labels.get("jobsInView")
    if isinstance(v, list) and v:
        present = set(job_ids_in(it.body))
        got = [j for j in v if j in present]
        return got or None
    return None


def prompt_row(it: PromptItem, r: Rendered, par: dict, tok: Any, extra: dict | None = None) -> dict:
    row = {"id": it.id, "source": it.source, "arm": it.arm, "moment": it.moment, "sample": it.sample, "agent": it.agent, "tick": it.tick, "n_tokens": r.n_tokens, "text_sha256": r.text_sha256,
           "positions": {"last": r.last, "decision": r.decision}, "spans": r.spans, "labels": it.labels,
           "attention_spans": list(r.spans), "jobs": {short(j): j for j in job_ids_in(it.body)}, "parity": {k: v for k, v in par.items() if k != "banner"},
           "render_notes": r.notes, "chat_template_sha256": hashlib.sha256(str(getattr(tok, "chat_template", "")).encode()).hexdigest(),
           "prompt_source": r.source, "ids_sha256": ids_digest(r.ids)}
    if r.source == "server":
        row["server_text_equals_template_text"] = bool(r.template_text) and r.template_text == r.text     # False for gpt-oss (harmony), usually True for a model the server renders with its template
    row.update(extra or {})
    return row


def forced_diagnostics(tok: Any, forced_ids: list[int], logits: Any) -> dict:
    """How natural the written-back turn is to the model: the log-probability it gave to each forced token (`logits` has one row per forced token plus the one before the first:
    the last prompt token's). A format the model does not write shows as a very low token; a turn written the way the model writes it has a mean near the reasoning's own."""
    import torch
    lp = torch.log_softmax(logits[-(len(forced_ids) + 1):].float(), -1)
    vals = [float(lp[j, t]) for j, t in enumerate(forced_ids)]
    worst = sorted(range(len(vals)), key=lambda j: vals[j])[:5]
    return {"forced_logprob_mean": sum(vals) / max(1, len(vals)), "forced_logprob_min": min(vals) if vals else None,
            "forced_worst": [[j, tok.decode([forced_ids[j]], clean_up_tokenization_spaces=False), round(vals[j], 3)] for j in sorted(worst)],
            "forced_last_tokens": [[tok.decode([forced_ids[j]], clean_up_tokenization_spaces=False), round(vals[j], 3)] for j in range(max(0, len(vals) - 12), len(vals))]}


# ---------------------------------------------------------------- the run

def dry_run(a: argparse.Namespace, items: list[PromptItem]) -> int:
    from transformers import AutoConfig
    from .adapters.base import text_config

    tok = load_tokenizer(a)
    cfg = AutoConfig.from_pretrained(a.model, revision=a.revision, trust_remote_code=a.trust_remote_code)
    tc = text_config(cfg)
    n_layers, d_model = int(getattr(tc, "num_hidden_layers", 0) or 0), int(getattr(tc, "hidden_size", 0) or 0)
    layers = parse_layers(a.layers, n_layers) if n_layers else []
    kinds = [k for k in a.kinds.split(",") if k.strip() in TENSOR_KINDS]
    n_pos = len([p for p in a.positions.split(",") if p.strip()])
    total_tokens, shown, loud, n_dec = 0, 0, 0, 0
    print(f"DRY RUN: {len(items)} prompts, model {a.model} ({getattr(cfg, 'model_type', '?')}; text decoder {n_layers} blocks, d_model {d_model}); nothing is loaded or written\n")
    for it in items:
        r, par = render_item(tok, it, a)
        total_tokens += r.n_tokens
        flag = "  PARITY " + par["level"].upper() if par["level"] == "loud" else ""
        loud += par["level"] == "loud"
        dec = ""
        if a.decision != "prompt" and it.reply:
            from .choice import decision_turn
            try:
                ft = decision_turn(tok, r, it.reply, action_hint=a.action_tool, arg_key=a.arg_key, style=a.turn_style, drop_reasoning=a.drop_reasoning)
                dec = f" decision={ft.mode} forced={len(ft.forced_ids)} ({ft.style})" if ft else " decision=prompt (no recorded offer)"
                if ft and n_dec < 1:
                    n_dec += 1
                    print(f"  ----- the model's own turn written back for {it.id} (its last 500 characters; the next token is the first of the job id) -----\n  "
                          + repr(tok.decode(ft.forced_ids, clean_up_tokenization_spaces=False)[-500:]) + "\n  -----")
            except Exception as e:  # noqa: BLE001
                dec = f" decision=FAILED {type(e).__name__}: {str(e)[:120]}"
        print(f"  {it.id:40.40s} arm={str(it.arm):22.22s} tokens={r.n_tokens:6d} spans={len(r.spans):3d} jobs={len(job_ids_in(it.body))}{flag}{dec}")
        if shown < a.show_prompts:
            shown += 1
            t = r.text
            print("  ----- rendered prompt (first 1500 and last 700 characters; the decision position is the final token) -----")
            print(t if len(t) <= 2200 else t[:1500] + "\n  [... %d characters ...]\n" % (len(t) - 2200) + t[-700:])
            print("  -----")
        if par["banner"]:
            print(par["banner"])
    per_prompt = len(layers) * len(kinds) * n_pos * d_model * SIZE_BYTES[a.dtype]
    size = per_prompt * len(items) * 2     # the working files hold a second copy until finalize
    print(f"\ntotal prompt tokens: {total_tokens} (mean {total_tokens // max(1, len(items))})")
    print(f"estimated store size: {per_prompt * len(items) / 1e6:.1f} MB of vectors ({len(layers)} layers x {len(kinds)} kinds x {n_pos} positions x d_model {d_model} x {a.dtype}), "
          f"about {size / 1e6:.1f} MB on disk while running (working files). Attention and router files are small.")
    n_cand = 0
    print(f"estimated time: about {total_tokens / a.assumed_tokens_per_sec / 60:.1f} minutes of forward passes at an ASSUMED {a.assumed_tokens_per_sec:.0f} tokens per second (a guess), "
          f"plus candidate scoring (a few dozen short passes per prompt)." + (f" Parity mismatches: {loud}." if loud else ""))
    return 0


def dump_modules(a: argparse.Namespace) -> int:
    import torch
    from transformers import AutoConfig, AutoModelForCausalLM
    from .adapters import adapter_for

    cfg = AutoConfig.from_pretrained(a.model, revision=a.revision, trust_remote_code=a.trust_remote_code)
    with torch.device("meta"):
        m = AutoModelForCausalLM.from_config(cfg, trust_remote_code=a.trust_remote_code)
    names = [n for n, _ in m.named_modules()]
    ad = adapter_for(m)
    print(json.dumps(ad.describe(), indent=2))
    out = a.out or "modules.txt"
    path = out if out.endswith(".txt") else os.path.join(out, "modules.txt")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(names))
    print(f"{len(names)} modules written to {path}; the first 60:\n" + "\n".join(names[:60]))
    return 0


def run(a: argparse.Namespace, model: Any = None, tok: Any = None) -> int:
    import torch
    from .adapters import adapter_for
    from .attention import AttentionProbe
    from .choice import Scorer, decision_turn, score_choices, score_decision
    from .hooks import Hooker

    stop_at = parse_stop_at(a.stop_at)          # fail on a bad time now, not after the model has loaded
    items, ids_prov = load_items(a)
    tok = tok or load_tokenizer(a)
    model = model or load_model(a)
    adapter = adapter_for(model)
    device = next(model.parameters()).device
    # the schedule probe: which block runs at each virtual layer (the identity for an ordinary model)
    with torch.no_grad():
        probe_ids = torch.tensor([tok("hello world", add_special_tokens=False)["input_ids"] * 4], device=device)
        schedule = probe_schedule(model, adapter.blocks, probe_ids)
    looped = is_looped(schedule)
    spec, wanted, notes = plan_kinds(a, adapter, len(schedule))
    if not wanted:
        raise SystemExit("nothing to capture: none of the requested kinds exists for this architecture")
    for n in notes:
        print("NOTE:", n, file=sys.stderr)
    for n in adapter.notes:
        print("ADAPTER NOTE:", n, file=sys.stderr)
    model_meta = {"hf_id": a.model, "revision": revision_of(model, a), "dtype": str(next(model.parameters()).dtype).replace("torch.", ""), "arch": adapter.arch, "n_layers": len(schedule),
                  "d_model": adapter.d_model, "vocab_size": adapter.vocab_size}
    want_attn = "attn_pattern" in wanted
    want_router = "router" in wanted
    extra: dict[str, Any] = {"virtual_layers": virtual_table(schedule), "looped": looped, "positions": {"last": "the final prompt token", "decision": (
        "for a prompt read with --decision reply: the last token written back from the model's own recorded turn, just before the job id (prompt, its reasoning, the start of its call); "
        "otherwise the final prompt token (the token whose next-token answer is the choice). prompts.jsonl `decision_mode` says which")},
                             "adapter": adapter.describe(), "capture": {"versions": _versions(), "attn_implementation": getattr(model.config, "_attn_implementation", None), "python_argv_options":
                             {k: v for k, v in vars(a).items() if k not in ("requests", "out", "model")}, "notes": notes}}
    if want_attn:
        extra["attention"] = {"layers": [v for v in wanted["attn_pattern"] if adapter.has_attention_matrix(schedule[v])], "per_head": bool(a.attn_per_head), "dtype": "float32",
                              "meaning": "attention mass from the decision position onto each named span (sum over the span's tokens), rows = heads or [mean]; columns = prompts.jsonl row `attention_spans`"}
    if want_router:
        extra["router"] = {"layers": [v for v in wanted["router"] if adapter.router_module(schedule[v]) is not None], "positions": [p.strip() for p in a.positions.split(",") if p.strip()],
                           "meaning": "top-k expert ids and their weights at each stored position"}
    spec_blob = capture_spec(a, spec, wanted, model_meta, ids_prov)
    os.makedirs(os.path.join(a.out, "_partial"), exist_ok=True)
    spec_path = os.path.join(a.out, "_partial", "spec.json")
    if os.path.exists(os.path.join(a.out, "manifest.json")) and not a.resume:
        raise SystemExit(f"{a.out} already holds a finished store: pass --resume to add to it, or choose another --out")
    if os.path.exists(spec_path):
        with open(spec_path, encoding="utf-8") as f:
            old = json.load(f)
        if old != spec_blob:
            raise SystemExit(f"{a.out} was started with a different capture (model, layers, kinds, positions or dtype): use a new --out, or delete {a.out}/_partial")
    else:
        with open(spec_path, "w", encoding="utf-8") as f:
            json.dump(spec_blob, f, indent=2)
    writer = StoreWriter(a.out, model_meta, spec, extra=extra, resume=a.resume, tool_version=__version__)
    done = writer.done_ids() if a.resume else set()
    todo = [it for it in items if it.id not in done]
    if a.max_prompts:
        todo = todo[:a.max_prompts]
    do_choices = a.choices == "on" or (a.choices == "auto" and any(str(t.get("name", "")).endswith(a.action_tool) for it in todo[:1] for t in (it.body.get("tools") or [])))
    hooker = Hooker(adapter, {k: v for k, v in wanted.items() if k != "attn_pattern"}, schedule).install()
    pos_names = [p.strip() for p in a.positions.split(",") if p.strip()]
    n_loud, n_skipped, t0 = 0, 0, time.time()
    skipped: list[dict] = []
    sources: dict[str, int] = {}
    modes: dict[str, int] = {}     # how many prompts were read at the model's own decision (reply) and how many at the end of the prompt
    not_template = 0     # prompts whose server text is not the chat template's text (expected for gpt-oss: harmony)
    print(f"capturing {len(todo)} prompts ({len(done)} already done) with {adapter.arch}; layers {len(wanted[next(iter(wanted))])} of {len(schedule)}; kinds {list(wanted)}; choices {'on' if do_choices else 'off'}"
          + (f"; order {a.order}" if a.order != "file" else "") + (f"; no new prompt after {a.stop_at}" if stop_at else ""), file=sys.stderr)
    attempted = len(todo)           # prompts started (read or skipped); fewer than len(todo) when --stop-at ended the run
    failed: list[dict] = []         # prompts that raised (out of memory, a shape, a full disk): recorded, the run goes on; consecutive_failures stops it when they keep coming
    consecutive_failures = 0
    # How a candidate is fed after the cached prompt: the adapter's way first; if the check against a full pass fails (the first --verify-choices prompts), the next way the adapter names. Which way
    # is exact depends on the library version, so it is measured here and written in the manifest, not assumed (evals/activations/STATUS.md, faults 5 and 7).
    feeds = [a.scoring_feed] if a.scoring_feed != "auto" else [adapter.scoring_feed] + [f for f in adapter.scoring_feed_alternatives if f != adapter.scoring_feed]
    feed_in_use: str = feeds[0]
    feed_checks: list[dict] = []        # each check that failed: the way, the prompt, how far off
    try:
        for n, it in enumerate(todo, 1):
            if stop_at is not None and time.time() >= stop_at:
                attempted = n - 1
                print(f"stopped: --stop-at {a.stop_at} reached after {attempted} of {len(todo)} prompts ({len(todo) - attempted} not run; --resume continues)", file=sys.stderr)
                break
            ts = time.time()
            r, par = render_item(tok, it, a)
            if par["banner"]:
                n_loud += par["level"] == "loud"
                print(par["banner"], file=sys.stderr)
                if a.strict_parity and par["level"] == "loud":
                    raise SystemExit("stopped: --strict-parity and the prompt we built does not match the server's count")
            # where the choice is read: after the model's own recorded reasoning and the start of its call (--decision reply), or at the end of the prompt
            forced, forced_error = None, None
            if a.decision != "prompt" and it.reply:        # the written-back turn is what makes the decision position; it does not depend on scoring the candidates (--choices off reads states and attention only)
                try:
                    forced = decision_turn(tok, r, it.reply, action_hint=a.action_tool, arg_key=a.arg_key, style=a.turn_style, drop_reasoning=a.drop_reasoning)
                except Exception as e:  # noqa: BLE001 - say why this moment could not be written back
                    forced_error = f"{type(e).__name__}: {str(e)[:300]}"
            if a.decision == "reply" and forced is None:
                n_skipped += 1
                skipped.append({"id": it.id, "reason": forced_error or "the recorded reply holds no offer_on_job call with a job id"})
                print(f"skip {it.id}: no decision to read ({forced_error or 'no recorded offer'})", file=sys.stderr)
                continue
            r_run = dataclasses.replace(r, ids=r.ids + forced.forced_ids, decision=len(r.ids) + len(forced.forced_ids) - 1) if forced is not None else r
            if a.max_tokens and r_run.n_tokens > a.max_tokens:
                n_skipped += 1
                skipped.append({"id": it.id, "n_tokens": r_run.n_tokens})
                print(f"skip {it.id}: {r_run.n_tokens} tokens > --max-tokens {a.max_tokens}", file=sys.stderr)
                continue
            try:
                ids = torch.tensor([r_run.ids], device=device)
                pos = [getattr(r_run, p) for p in pos_names]
                hooker.begin(pos, r_run.n_tokens)
                probe = None
                attn_rec: dict[int, np.ndarray] = {}
                span_ranges = [tuple(r.spans[s]) for s in r.spans]
                keep = (len(forced.forced_ids) + 1) if forced is not None else 1
                with torch.no_grad():
                    if want_attn and extra["attention"]["layers"] and span_ranges:
                        probe = AttentionProbe(model, hooker.tracker, set(extra["attention"]["layers"]), r_run.decision, span_ranges, r_run.n_tokens, per_head=a.attn_per_head)
                        probe.__enter__()
                    try:
                        try:
                            out = model(input_ids=ids, use_cache=do_choices, logits_to_keep=keep)
                        except TypeError:
                            out = model(input_ids=ids, use_cache=do_choices)
                    finally:
                        if probe is not None:
                            probe.__exit__(None, None, None)
                        hooker.end()
                recs, routers = hooker.collect()
                if probe is not None:
                    attn_rec = {v: x.numpy() for v, x in probe.records.items()}
                tensors = {(k, v): x.numpy() for (k, v), x in recs.items()}
                router_np = {v: (i.numpy(), w.numpy()) for v, (i, w) in routers.items()}
                row_extra: dict[str, Any] = {"decision_mode": forced.mode if forced is not None else "prompt", "n_prompt_tokens": r.n_tokens, "n_forced_tokens": len(forced.forced_ids) if forced else 0}
                if forced_error:
                    row_extra["decision_error"] = forced_error
                choice = None
                if do_choices:
                    try:
                        if forced is not None:
                            with torch.no_grad():
                                row_extra.update(forced_diagnostics(tok, forced.forced_ids, out.logits[0]))
                        limit = 1e-2 if model_meta["dtype"] == "float32" else 0.25      # half-precision numbers differ more between a cached step and a full pass
                        while True:
                            sc = Scorer(model, r_run.ids, out=out, layer_types=adapter.layer_types, feed=feed_in_use)
                            if forced is not None:
                                choice = score_decision(model, tok, it.body, forced, sc, candidate_ids=candidates_for(it), max_candidates=a.max_candidates, verify=n <= a.verify_choices,
                                                        arg_key=a.arg_key, action_hint=a.action_tool)
                            else:
                                choice = score_choices(model, tok, it.body, r, sc, action_hint=a.action_tool, arg_key=a.arg_key, max_candidates=a.max_candidates, candidate_ids=candidates_for(it),
                                                       verify=n <= a.verify_choices)
                            del sc
                            d = choice.get("verify_max_abs_logprob_diff")
                            if d is None or d <= limit:
                                break
                            feed_checks.append({"feed": feed_in_use, "prompt": it.id, "max_abs_logprob_diff": d, "limit": limit})
                            untried = [f for f in feeds if f not in {c["feed"] for c in feed_checks}]
                            if untried:
                                print(f"NOTE: feeding a candidate's tokens {feed_in_use} gives scores that differ from a full forward pass by {d:.3g} in log-probability for {it.id} (limit {limit}): "
                                      f"trying {untried[0]} (the manifest records it)", file=sys.stderr)
                                feed_in_use = untried[0]
                                continue
                            tried = " and ".join(dict.fromkeys(c["feed"] for c in feed_checks))
                            why = (f"the cached choice scores differ from a full forward pass by {d:.3g} in log-probability for {it.id} (limit {limit}; candidates fed {tried}): they are not the model's until "
                                   "this is explained (the cache path may not be exact for this architecture or library version)")
                            print("WARNING: " + why, file=sys.stderr)
                            if not a.allow_verify_mismatch:
                                raise SystemExit("stopped: " + why + ". What was read before it is kept. Fix the cause (the library's cached step), or give --choices off to read the states only, "
                                                 "or --allow-verify-mismatch to go on knowing the scores are off.")
                            break
                    except Exception as e:  # noqa: BLE001 - a prompt with no action tool or an unrenderable call: record why, keep the tensors
                        choice = {"candidates": [], "none_prob": None, "top": None, "entropy": None, "first_tool": {}, "error": f"{type(e).__name__}: {e}"}
                        print(f"choice scoring failed for {it.id}: {e}", file=sys.stderr)
                del out
                sources[r.source] = sources.get(r.source, 0) + 1
                mode_name = forced.mode if forced is not None else "prompt"
                modes[mode_name] = modes.get(mode_name, 0) + 1
                if r.source == "server" and r.template_text != r.text:
                    not_template += 1
                writer.add(prompt_row(it, r_run, par, tok, row_extra), tensors, choice=choice, attention=attn_rec or None, router=router_np or None)
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                extra_note = ""
                if choice and choice.get("chosen_prob") is not None:
                    extra_note = f" chosen_prob={choice['chosen_prob']:.3f} rank={choice['chosen_rank']}/{choice['n_candidates']} forced={len(forced.forced_ids)} mean_lp={row_extra.get('forced_logprob_mean', float('nan')):.2f}"
                print(f"[{n}/{len(todo)}] {it.id} tokens={r_run.n_tokens}{extra_note} {time.time() - ts:.1f}s", file=sys.stderr)
                consecutive_failures = 0
            except Exception as e:  # noqa: BLE001 - one bad prompt (memory, a shape, a full disk) must not end a long unattended run: record it, go on, stop only if they keep failing
                reason = f"{type(e).__name__}: {str(e)[:300]}"
                oom = type(e).__name__ == "OutOfMemoryError" or "out of memory" in str(e).lower()
                n_skipped += 1
                consecutive_failures += 1
                failed.append({"id": it.id, "n_tokens": r_run.n_tokens, "out_of_memory": oom, "error": reason})
                print(f"FAILED {it.id} ({r_run.n_tokens} tokens){' [out of memory]' if oom else ''}: {reason}", file=sys.stderr)
                try:
                    hooker.end()
                except Exception:  # noqa: BLE001
                    pass
                ids = out = probe = None
                if torch.cuda.is_available():
                    torch.cuda.empty_cache()
                if consecutive_failures >= a.abort_after:
                    raise SystemExit(f"stopped: {consecutive_failures} prompts in a row failed (the last: {reason}). What was read is kept; fix the cause and --resume")
    finally:
        hooker.remove()
        manifest = writer.finalize(drop_partials=False)
    manifest_path = os.path.join(a.out, "manifest.json")
    with open(manifest_path, encoding="utf-8") as f:
        man = json.load(f)
    man["capture_summary"] = {"processed": attempted - n_skipped, "skipped_too_long": skipped, "parity_loud": n_loud, "seconds": round(time.time() - t0, 1), "prompt_source": sources,
                              "decision_modes": modes, "server_text_not_the_template_text": not_template, "server_ids": ids_prov, "order": a.order,
                              "stopped_by_stop_at": attempted < len(todo), "stop_at": a.stop_at, "not_run": len(todo) - attempted, "failed": failed,
                              "scoring_feed": feed_in_use if do_choices else None, "scoring_feed_checks": feed_checks}
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(man, f, indent=2)
    if a.drop_partials and n_skipped == 0 and len(writer.done_ids()) >= len(items):
        import shutil
        shutil.rmtree(os.path.join(a.out, "_partial"), ignore_errors=True)
    print(f"done: {man['n_prompts']} prompts in {a.out}" + (f"; {n_loud} PARITY MISMATCHES (see prompts.jsonl `parity`)" if n_loud else ""), file=sys.stderr)
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = build_parser()
    a = ap.parse_args(argv)
    warnings.filterwarnings("default")
    if a.dump_modules:
        return dump_modules(a)
    if not a.requests:
        ap.error("--requests is required")
    if not a.dry_run and not a.out:
        ap.error("--out is required (except with --dry-run)")
    if a.dry_run:
        items, _ = load_items(a, limit=a.max_prompts)
        return dry_run(a, items)
    return run(a)


if __name__ == "__main__":
    sys.exit(main())
