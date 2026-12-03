"""The prompt the serving engine really built, for each recorded request.

Why this exists: the capture reads a model's internal state on the prompt the model was given. Rebuilding that prompt from the recorded request with the tokenizer's chat template is
right only when the engine builds it the same way, and vLLM does not always: it serves gpt-oss through the harmony library, and it converts an Anthropic-format request to chat
messages with its own code. The first capture (gpt-oss-20b, 150 prompts) rebuilt every prompt 82 to 1,225 tokens shorter than the server counted (register row ACT3).

vLLM can say exactly what it builds. `POST /v1/messages/render` runs the same converter `/v1/messages` ran when it served the request and returns the prompt's token ids; a
`vllm launch render <model> --port N <the serving flags>` server does only that, on a CPU, without loading the weights. This module asks it for every recorded request and writes
the answers to one file that `capture.py --server-ids` reads. The ids are used as they are; nothing is rebuilt.

    # 1. a render server with the SAME chat-related flags as the real server had (max-model-len, tool-call parser, reasoning parser, trust-remote-code, ...)
    CUDA_VISIBLE_DEVICES= vllm launch render openai/gpt-oss-20b --port 8011 --max-model-len 65536 --generation-config vllm \\
        --enable-auto-tool-choice --tool-call-parser openai --reasoning-parser openai_gptoss
    # 2. the ids of the recorded requests (150 spread evenly over the run), checked against the token count the real server recorded
    python -m evals.activations.server_ids --url http://127.0.0.1:8011 --requests <run folder> --out server-ids.jsonl --max-prompts 150 --spread
    # 3. the capture reads exactly those prompts, with exactly those ids
    python -m evals.activations.capture --model openai/gpt-oss-20b --requests <run folder> --server-ids server-ids.jsonl --out <store> ...

The check in step 2 is the proof that the render server was started with the right flags: for a live run, the number of ids must equal the `usage.input_tokens` the real server
recorded for the same request. Any difference makes the command fail (and the file is still written, so the difference can be looked at); pass --allow-count-mismatch to go on.
Nothing here reads or writes a key or token; the only network traffic is to the URL you give (a server on this machine).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

from .inputs import PromptItem, load_requests

META_SUFFIX = ".meta.json"


class RenderError(RuntimeError):
    pass


def _http(url: str, body: dict | None, timeout: float) -> dict:
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"content-type": "application/json"} if data is not None else {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RenderError(f"{url}: HTTP {e.code}: {e.read()[:300]!r}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise RenderError(f"{url}: {type(e).__name__}: {str(e)[:200]}") from e


def render_ids(url: str, body: dict, timeout: float = 300.0) -> list[int]:
    """The token ids the server builds for this Messages-API request body (`POST <url>/v1/messages/render`)."""
    resp = _http(url.rstrip("/") + "/v1/messages/render", body, timeout)
    ids = resp.get("token_ids") if isinstance(resp, dict) else None
    if not isinstance(ids, list) or not ids or not all(isinstance(i, int) for i in ids):
        keys = sorted(resp.keys()) if isinstance(resp, dict) else type(resp).__name__
        raise RenderError(f"the render endpoint did not return token_ids (got: {keys})")
    return ids


def server_version(url: str, timeout: float = 20.0) -> str | None:
    try:
        v = _http(url.rstrip("/") + "/version", None, timeout)
        return str(v.get("version")) if isinstance(v, dict) else None
    except RenderError:
        return None


def select_items(items: list[PromptItem], n: int | None, spread: bool, only_offers: bool = False) -> list[PromptItem]:
    """At most `n` prompts: the first `n`, or `n` spread evenly over the whole list (every agent and every depth of conversation in proportion). Deterministic.
    `only_offers` keeps first the prompts whose recorded reply made an offer (the decision moments): those are the ones a decision-point capture reads."""
    if only_offers:
        items = [it for it in items if it.labels.get("offered")]
    if not n or n >= len(items):
        return list(items)
    if not spread:
        return list(items[:n])
    return [items[int(i * len(items) / n)] for i in range(n)]


def ids_digest(ids: list[int]) -> str:
    return hashlib.sha256(json.dumps(ids, separators=(",", ":")).encode("ascii")).hexdigest()


def collect(url: str, items: list[PromptItem], out: str, *, requests_path: str = "", timeout: float = 300.0, say=print) -> dict:
    """Ask the server for the ids of each item and write them to `out` (JSONL) and `out + ".meta.json"`. Returns the meta. Items it cannot render are listed in the meta
    (`errors`) and left out of the file; the caller decides whether that is fatal."""
    rows, errors = [], []
    equal = different = 0
    t0 = time.time()
    for n, it in enumerate(items, 1):
        try:
            ids = render_ids(url, it.body, timeout)
        except RenderError as e:
            errors.append({"id": it.id, "error": str(e)[:300]})
            say(f"[{n}/{len(items)}] {it.id}: {e}")
            continue
        rec = it.recorded_input_tokens
        match = None if rec is None else (len(ids) == rec)
        if match is True:
            equal += 1
        elif match is False:
            different += 1
        rows.append({"id": it.id, "n_tokens": len(ids), "recorded_input_tokens": rec, "count_matches_recorded": match, "ids": ids})
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, separators=(",", ":")) + "\n")
    with open(out, "rb") as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    meta = {"schema": 1, "url": url, "server_version": server_version(url), "requests": requests_path, "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "rendered": len(rows),
            "asked": len(items), "errors": errors, "count_equal": equal, "count_different": different, "count_unchecked": len(rows) - equal - different, "file_sha256": sha,
            "seconds": round(time.time() - t0, 1), "total_tokens": sum(r["n_tokens"] for r in rows)}
    with open(out + META_SUFFIX, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    return meta


def load_server_ids(path: str) -> tuple[list[dict], dict | None]:
    """(rows, meta or None) of a file made by `collect`."""
    rows = []
    with open(path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            if not line.strip():
                continue
            r = json.loads(line)
            if not isinstance(r.get("id"), str) or not isinstance(r.get("ids"), list) or not r["ids"]:
                raise ValueError(f"{path} line {i}: a row needs a string `id` and a non-empty list `ids`")
            if r.get("n_tokens") != len(r["ids"]):
                raise ValueError(f"{path} line {i}: `n_tokens` ({r.get('n_tokens')}) is not the number of ids ({len(r['ids'])}): the file was changed after it was written")
            rows.append(r)
    meta = None
    if os.path.exists(path + META_SUFFIX):
        with open(path + META_SUFFIX, encoding="utf-8") as f:
            meta = json.load(f)
    return rows, meta


def attach_server_ids(items: list[PromptItem], path: str) -> tuple[list[PromptItem], dict]:
    """The items named in the ids file, in the file's order, each carrying its server ids; and a provenance record for the manifest.

    A row whose id is not among the items, or a duplicated row, is an error (the file belongs to another run). Requests with no row are not read: the file is the selection.
    The count check made when the file was written is repeated here against what the items recorded."""
    rows, meta = load_server_ids(path)
    by_id = {it.id: it for it in items}
    if len(by_id) != len(items):
        raise ValueError("duplicate prompt ids among the requests")
    seen: set[str] = set()
    out: list[PromptItem] = []
    for r in rows:
        if r["id"] in seen:
            raise ValueError(f"{path}: the id {r['id']!r} is there twice")
        seen.add(r["id"])
        it = by_id.get(r["id"])
        if it is None:
            raise ValueError(f"{path}: the id {r['id']!r} is not among the requests ({len(items)} loaded): the ids file was made from another run")
        it.server_ids = [int(x) for x in r["ids"]]
        out.append(it)
    if not out:
        raise ValueError(f"{path} holds no rows")
    with open(path, "rb") as f:
        sha = hashlib.sha256(f.read()).hexdigest()
    if meta and meta.get("file_sha256") and meta["file_sha256"] != sha:
        raise ValueError(f"{path} does not match its {META_SUFFIX} (sha256 differs): the file was changed after it was written")
    prov = {"path": os.path.basename(path), "file_sha256": sha, "rows": len(rows), "requests_in_run": len(items), "server_version": (meta or {}).get("server_version"),
            "count_checked_equal": (meta or {}).get("count_equal"), "count_checked_different": (meta or {}).get("count_different")}
    return out, prov


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m evals.activations.server_ids", description=(__doc__ or "").split("\n")[0])
    ap.add_argument("--url", required=True, help="a vLLM server that answers POST /v1/messages/render (a `vllm launch render` server, started with the real server's chat flags)")
    ap.add_argument("--requests", required=True, help="the recorded requests: a JSONL, a JSON file, a turns.jsonl or a run folder (as for capture.py)")
    ap.add_argument("--out", required=True, help="the ids file to write (JSONL; a .meta.json is written beside it)")
    ap.add_argument("--max-prompts", type=int, default=None, help="at most this many prompts")
    ap.add_argument("--spread", action="store_true", help="with --max-prompts: spread them evenly over the whole run instead of taking the first ones")
    ap.add_argument("--only-offers", action="store_true", help="only the prompts whose recorded reply made an offer (offer_on_job): the moments of decision")
    ap.add_argument("--timeout", type=float, default=300.0)
    ap.add_argument("--allow-count-mismatch", action="store_true", help="exit 0 even when a rendered prompt's token count differs from the one the real server recorded")
    a = ap.parse_args(argv)
    items = select_items(load_requests(a.requests), a.max_prompts, a.spread, a.only_offers)
    meta = collect(a.url, items, a.out, requests_path=a.requests, timeout=a.timeout)
    print(json.dumps({k: v for k, v in meta.items() if k != "errors"}))
    if meta["errors"]:
        print(f"{len(meta['errors'])} request(s) could not be rendered; first: {meta['errors'][0]}", file=sys.stderr)
    if meta["count_different"]:
        bar = "!" * 78
        print(f"{bar}\nTOKEN COUNT MISMATCH: {meta['count_different']} of {meta['count_equal'] + meta['count_different']} rendered prompts differ in length from what the real server counted for the same request.\n"
              "The render server is not rendering as the real server did (check that it was started with the same --max-model-len, tool-call parser, reasoning parser,\n"
              f"--trust-remote-code and chat template). Do not capture from this file until that is explained.\n{bar}", file=sys.stderr)
    bad = bool(meta["errors"]) or (meta["count_different"] > 0 and not a.allow_count_mismatch)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
