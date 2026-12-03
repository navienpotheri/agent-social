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
    ap.add_argument("--positions", default="last,decision", help="comma list from: last, decision (both are the final prompt token in this tool)")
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
    ap.add_argument("--max-tokens", type=int, default=None, help="skip (and record) prompts longer than this many tokens")
    ap.add_argument("--resume", action="store_true", help="continue a stopped run in --out: prompts already done are skipped")
    ap.add_argument("--dry-run", action="store_true", help="render the prompts, count tokens, estimate size and time; load no weights, write nothing")
    ap.add_argument("--show-prompts", type=int, default=1, help="how many rendered prompts a dry run prints in full (default 1)")
    ap.add_argument("--choices", default="auto", choices=["auto", "on", "off"], help="score every candidate choice exactly (auto: when the prompts have an offer_on_job tool)")
    ap.add_argument("--action-tool", default="offer_on_job", help="the tool whose candidates are scored (matched by the end of its name)")
    ap.add_argument("--arg-key", default="job", help="the argument of that tool that names the job")
    ap.add_argument("--max-candidates", type=int, default=64)
    ap.add_argument("--verify-choices", type=int, default=2, help="re-score the top candidate by a full forward pass for the first N prompts and record the difference")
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
    return {"model": {k: model_meta[k] for k in ("hf_id", "revision", "arch", "n_layers", "d_model")}, "kinds": spec, "wanted": {k: list(v) for k, v in wanted.items()}, "dtype": a.dtype,
            "per_head": bool(a.attn_per_head), "enable_thinking": a.enable_thinking, "server_ids_sha256": (ids_prov or {}).get("file_sha256")}


def load_items(a: argparse.Namespace, limit: int | None = None) -> tuple[list[PromptItem], dict | None]:
    """(the prompts to read, the provenance of the ids file or None). With --server-ids the file is the selection (see server_ids.attach_server_ids)."""
    if a.server_ids:
        items, prov = attach_server_ids(load_requests(a.requests), a.server_ids)
        return (items[:limit] if limit else items), prov
    return load_requests(a.requests, limit=limit), None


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


def prompt_row(it: PromptItem, r: Rendered, par: dict, tok: Any) -> dict:
    row = {"id": it.id, "source": it.source, "arm": it.arm, "moment": it.moment, "sample": it.sample, "agent": it.agent, "tick": it.tick, "n_tokens": r.n_tokens, "text_sha256": r.text_sha256,
           "positions": {"last": r.last, "decision": r.decision}, "spans": r.spans, "labels": it.labels,
           "attention_spans": list(r.spans), "jobs": {short(j): j for j in job_ids_in(it.body)}, "parity": {k: v for k, v in par.items() if k != "banner"},
           "render_notes": r.notes, "chat_template_sha256": hashlib.sha256(str(getattr(tok, "chat_template", "")).encode()).hexdigest(),
           "prompt_source": r.source, "ids_sha256": ids_digest(r.ids)}
    if r.source == "server":
        row["server_text_equals_template_text"] = bool(r.template_text) and r.template_text == r.text     # False for gpt-oss (harmony), usually True for a model the server renders with its template
    return row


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
    total_tokens, shown, loud = 0, 0, 0
    print(f"DRY RUN: {len(items)} prompts, model {a.model} ({getattr(cfg, 'model_type', '?')}; text decoder {n_layers} blocks, d_model {d_model}); nothing is loaded or written\n")
    for it in items:
        r, par = render_item(tok, it, a)
        total_tokens += r.n_tokens
        flag = "  PARITY " + par["level"].upper() if par["level"] == "loud" else ""
        loud += par["level"] == "loud"
        print(f"  {it.id:40.40s} arm={str(it.arm):22.22s} tokens={r.n_tokens:6d} spans={len(r.spans):3d} jobs={len(job_ids_in(it.body))}{flag}")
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
    from .choice import Scorer, score_choices
    from .hooks import Hooker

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
    extra: dict[str, Any] = {"virtual_layers": virtual_table(schedule), "looped": looped, "positions": {"last": "the final prompt token", "decision": "the final prompt token (the token whose next-token answer is the choice)"},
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
    not_template = 0     # prompts whose server text is not the chat template's text (expected for gpt-oss: harmony)
    print(f"capturing {len(todo)} prompts ({len(done)} already done) with {adapter.arch}; layers {len(wanted[next(iter(wanted))])} of {len(schedule)}; kinds {list(wanted)}; choices {'on' if do_choices else 'off'}", file=sys.stderr)
    try:
        for n, it in enumerate(todo, 1):
            ts = time.time()
            r, par = render_item(tok, it, a)
            if par["banner"]:
                n_loud += par["level"] == "loud"
                print(par["banner"], file=sys.stderr)
                if a.strict_parity and par["level"] == "loud":
                    raise SystemExit("stopped: --strict-parity and the prompt we built does not match the server's count")
            if a.max_tokens and r.n_tokens > a.max_tokens:
                n_skipped += 1
                skipped.append({"id": it.id, "n_tokens": r.n_tokens})
                print(f"skip {it.id}: {r.n_tokens} tokens > --max-tokens {a.max_tokens}", file=sys.stderr)
                continue
            sources[r.source] = sources.get(r.source, 0) + 1
            if r.source == "server" and r.template_text != r.text:
                not_template += 1
            ids = torch.tensor([r.ids], device=device)
            pos = [getattr(r, p) for p in pos_names]
            hooker.begin(pos, r.n_tokens)
            probe = None
            attn_rec: dict[int, np.ndarray] = {}
            span_ranges = [tuple(r.spans[s]) for s in r.spans]
            with torch.no_grad():
                if want_attn and extra["attention"]["layers"] and span_ranges:
                    probe = AttentionProbe(model, hooker.tracker, set(extra["attention"]["layers"]), r.decision, span_ranges, r.n_tokens, per_head=a.attn_per_head)
                    probe.__enter__()
                try:
                    try:
                        out = model(input_ids=ids, use_cache=do_choices, logits_to_keep=1)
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
            choice = None
            if do_choices:
                try:
                    sc = Scorer(model, r.ids, out=out, layer_types=adapter.layer_types, feed=adapter.scoring_feed)
                    choice = score_choices(model, tok, it.body, r, sc, action_hint=a.action_tool, arg_key=a.arg_key, max_candidates=a.max_candidates, candidate_ids=candidates_for(it),
                                           verify=n <= a.verify_choices)
                    del sc
                    d = choice.get("verify_max_abs_logprob_diff")
                    limit = 1e-2 if model_meta["dtype"] == "float32" else 0.25      # half-precision numbers differ more between a cached step and a full pass
                    if d is not None and d > limit:
                        print(f"WARNING: the cached choice scores differ from a full forward pass by {d:.3g} in log-probability for {it.id} (limit {limit}): do not trust them until "
                              "this is explained (the cache path may not be exact for this architecture)", file=sys.stderr)
                except Exception as e:  # noqa: BLE001 - a prompt with no action tool or an unrenderable call: record why, keep the tensors
                    choice = {"candidates": [], "none_prob": None, "top": None, "entropy": None, "first_tool": {}, "error": f"{type(e).__name__}: {e}"}
                    print(f"choice scoring failed for {it.id}: {e}", file=sys.stderr)
            del out
            writer.add(prompt_row(it, r, par, tok), tensors, choice=choice, attention=attn_rec or None, router=router_np or None)
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            print(f"[{n}/{len(todo)}] {it.id} tokens={r.n_tokens} {time.time() - ts:.1f}s", file=sys.stderr)
    finally:
        hooker.remove()
        manifest = writer.finalize(drop_partials=False)
    manifest_path = os.path.join(a.out, "manifest.json")
    with open(manifest_path, encoding="utf-8") as f:
        man = json.load(f)
    man["capture_summary"] = {"processed": len(todo) - n_skipped, "skipped_too_long": skipped, "parity_loud": n_loud, "seconds": round(time.time() - t0, 1), "prompt_source": sources,
                              "server_text_not_the_template_text": not_template, "server_ids": ids_prov}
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
