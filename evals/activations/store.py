"""The activation store (contract `asp-activations/0`): a writer for capture, a reader for analysis.

Layout of a store directory (every file is described in README.md):

    manifest.json                       what was captured, from which model, with which library versions
    prompts.jsonl                       one row per prompt: id, labels, token counts, positions, named spans, parity report
    choices.jsonl                       (optional) one row per prompt: the exact probability of each candidate choice
    tensors/<kind>/L<layer>.safetensors one file per kind and layer; a tensor named by the prompt id, shape [n_positions, d_model]
    attention/L<layer>.safetensors      (extra) attention mass from the decision position onto the named spans: tensor per prompt id, [heads or 1, n_spans]
    router/L<layer>.safetensors         (extra) chosen experts: "ids/<prompt id>" [n_positions, k] and "w/<prompt id>" [n_positions, k]
    _partial/                           working files for resuming; safe to delete after `finalize`

The writer saves each prompt as soon as it is done (in `_partial/`), so a stopped run loses at most the prompt it was on, and nothing is held in memory.
`finalize()` assembles the per-layer files and the jsonl files from the partials. The reader needs only numpy and safetensors.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import time
from typing import Any, Iterable

import numpy as np
from safetensors import safe_open
from safetensors.numpy import save_file

from . import SCHEMA, TOOL_NAME, __version__

NP_DTYPES = {"float16": np.float16, "float32": np.float32}


def _safe_name(pid: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "_", pid)[:60] + "-" + hashlib.sha1(pid.encode("utf-8")).hexdigest()[:12]


def _replace(tmp: str, path: str) -> None:
    """os.replace, with one retry for Windows, which refuses to replace a file that a reader still has open (close the Store first, or let it be collected)."""
    try:
        os.replace(tmp, path)
    except PermissionError:
        import gc
        gc.collect()
        os.replace(tmp, path)


def _atomic_write(path: str, data: bytes) -> None:
    tmp = path + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    _replace(tmp, path)


def _save_atomic(path: str, tensors: dict[str, np.ndarray]) -> None:
    tmp = path + ".tmp"
    save_file(tensors, tmp)
    _replace(tmp, path)


class StoreWriter:
    """Write a store. Create it, call `add` once per prompt, call `finalize` at the end (also after an interrupted run, with `resume=True`)."""

    def __init__(self, path: str, model: dict, kinds: dict[str, dict], *, extra: dict | None = None, resume: bool = False, tool_version: str = __version__):
        self.path = path
        self.model, self.kinds, self.extra = model, kinds, dict(extra or {})
        self.tool_version = tool_version
        self.clipped = 0
        self.partial = os.path.join(path, "_partial")
        if os.path.exists(os.path.join(path, "manifest.json")) and not resume:
            raise FileExistsError(f"{path} already holds a store: pass --resume to add to it, or choose another folder")
        os.makedirs(self.partial, exist_ok=True)
        self._seq = len(self.done_ids())

    # ------------------------------------------------------------ resume
    def done_ids(self) -> set[str]:
        """Prompt ids whose working files are complete (the row file is written last, so its presence means the tensors are there)."""
        out = set()
        for fn in os.listdir(self.partial):
            if fn.endswith(".json"):
                try:
                    with open(os.path.join(self.partial, fn), encoding="utf-8") as f:
                        d = json.load(f)
                    if os.path.exists(os.path.join(self.partial, fn[:-5] + ".safetensors")):
                        out.add(d["row"]["id"])
                except (OSError, ValueError, KeyError):
                    pass
        return out

    # ------------------------------------------------------------ add
    def _to_dtype(self, a: np.ndarray, dtype: str) -> np.ndarray:
        t = NP_DTYPES[dtype]
        a = np.asarray(a, dtype=np.float32)
        if t is np.float16:
            lim = float(np.finfo(np.float16).max)
            bad = int((np.abs(a) > lim).sum())
            if bad:
                self.clipped += bad
                a = np.clip(a, -lim, lim)
        return a.astype(t)

    def add(self, row: dict, tensors: dict[tuple[str, int], np.ndarray], *, choice: dict | None = None, attention: dict[int, np.ndarray] | None = None,
            router: dict[int, tuple[np.ndarray, np.ndarray]] | None = None) -> None:
        pid = row["id"]
        name = _safe_name(pid)
        blob: dict[str, np.ndarray] = {}
        for (kind, layer), a in tensors.items():
            blob[f"t/{kind}/L{layer}"] = self._to_dtype(a, self.kinds[kind]["dtype"])
        for layer, a in (attention or {}).items():
            blob[f"a/L{layer}"] = np.asarray(a, dtype=np.float32)
        for layer, (ids, w) in (router or {}).items():
            blob[f"r/ids/L{layer}"] = np.asarray(ids, dtype=np.int32)
            blob[f"r/w/L{layer}"] = np.asarray(w, dtype=np.float32)
        if not blob:
            blob["_empty"] = np.zeros((1,), dtype=np.float32)
        _save_atomic(os.path.join(self.partial, name + ".safetensors"), blob)
        _atomic_write(os.path.join(self.partial, name + ".json"), json.dumps({"seq": self._seq, "row": row, "choice": choice}).encode("utf-8"))
        self._seq += 1

    # ------------------------------------------------------------ finalize
    def _partials(self) -> list[tuple[int, str, dict]]:
        out = []
        for fn in os.listdir(self.partial):
            if fn.endswith(".json") and os.path.exists(os.path.join(self.partial, fn[:-5] + ".safetensors")):
                with open(os.path.join(self.partial, fn), encoding="utf-8") as f:
                    d = json.load(f)
                out.append((d["seq"], fn[:-5], d))
        out.sort(key=lambda x: x[0])
        return out

    def finalize(self, *, drop_partials: bool = False) -> dict:
        """Assemble the final files from the working files. Safe to call again later; returns the manifest."""
        parts = self._partials()
        ids = [d["row"]["id"] for _, _, d in parts]
        with open(os.path.join(self.path, "prompts.jsonl"), "w", encoding="utf-8") as f:
            for _, _, d in parts:
                f.write(json.dumps(d["row"]) + "\n")
        have_choices = [d for _, _, d in parts if d.get("choice")]
        if have_choices:
            with open(os.path.join(self.path, "choices.jsonl"), "w", encoding="utf-8") as f:
                for d in have_choices:
                    f.write(json.dumps({"id": d["row"]["id"], **d["choice"]}) + "\n")
        handles = {name: safe_open(os.path.join(self.partial, name + ".safetensors"), framework="numpy") for _, name, _ in parts}
        try:
            keys_by_part = {name: set(h.keys()) for name, h in handles.items()}
            for kind, spec in self.kinds.items():
                for layer in spec["layers"]:
                    key = f"t/{kind}/L{layer}"
                    out = {d["row"]["id"]: handles[name].get_tensor(key) for _, name, d in parts if key in keys_by_part[name]}
                    if out:
                        os.makedirs(os.path.join(self.path, "tensors", kind), exist_ok=True)
                        _save_atomic(os.path.join(self.path, "tensors", kind, f"L{layer}.safetensors"), out)
            att = self.extra.get("attention")
            if att:
                for layer in att["layers"]:
                    key = f"a/L{layer}"
                    out = {d["row"]["id"]: handles[name].get_tensor(key) for _, name, d in parts if key in keys_by_part[name]}
                    if out:
                        os.makedirs(os.path.join(self.path, "attention"), exist_ok=True)
                        _save_atomic(os.path.join(self.path, "attention", f"L{layer}.safetensors"), out)
            rt = self.extra.get("router")
            if rt:
                for layer in rt["layers"]:
                    out = {}
                    for _, name, d in parts:
                        if f"r/ids/L{layer}" in keys_by_part[name]:
                            out[f"ids/{d['row']['id']}"] = handles[name].get_tensor(f"r/ids/L{layer}")
                            out[f"w/{d['row']['id']}"] = handles[name].get_tensor(f"r/w/L{layer}")
                    if out:
                        os.makedirs(os.path.join(self.path, "router"), exist_ok=True)
                        _save_atomic(os.path.join(self.path, "router", f"L{layer}.safetensors"), out)
        finally:
            handles.clear()
        manifest = {
            "schema": SCHEMA, "model": self.model, "created": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "tool": {"name": TOOL_NAME, "version": self.tool_version},
            "kinds": self.kinds, "n_prompts": len(ids), **self.extra, "n_values_clipped_to_float16_range": self.clipped,
        }
        _atomic_write(os.path.join(self.path, "manifest.json"), json.dumps(manifest, indent=2).encode("utf-8"))
        if drop_partials:
            shutil.rmtree(self.partial, ignore_errors=True)
        return manifest


class Store:
    """Read a store. Satisfies the protocol the analysis code uses: prompt_ids, meta, kinds, layers, positions, get, matrix, choice, model (numpy arrays only)."""

    def __init__(self, path: str):
        self.path = path
        with open(os.path.join(path, "manifest.json"), encoding="utf-8") as f:
            self.manifest = json.load(f)
        if self.manifest.get("schema") != SCHEMA:
            raise ValueError(f"unsupported store schema {self.manifest.get('schema')!r}; this reader reads {SCHEMA!r}")
        self._rows: dict[str, dict] = {}
        self._order: list[str] = []
        with open(os.path.join(path, "prompts.jsonl"), encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    r = json.loads(line)
                    self._rows[r["id"]] = r
                    self._order.append(r["id"])
        self._choices: dict[str, dict] = {}
        cp = os.path.join(path, "choices.jsonl")
        if os.path.exists(cp):
            with open(cp, encoding="utf-8") as f:
                for line in f:
                    if line.strip():
                        r = json.loads(line)
                        self._choices[r["id"]] = r
        self._open: dict[str, Any] = {}

    # ------------------------------------------------------------ the protocol
    @property
    def model(self) -> dict:
        return self.manifest["model"]

    def prompt_ids(self) -> list[str]:
        return list(self._order)

    def meta(self, pid: str) -> dict:
        return self._rows[pid]

    def kinds(self) -> list[str]:
        return list(self.manifest["kinds"])

    def layers(self, kind: str) -> list[int]:
        return list(self.manifest["kinds"][kind]["layers"])

    def positions(self, kind: str) -> list[str]:
        return list(self.manifest["kinds"][kind]["positions"])

    def _file(self, rel: str):
        h = self._open.get(rel)
        if h is None:
            if len(self._open) >= 48:
                self._open.pop(next(iter(self._open)))
            h = safe_open(os.path.join(self.path, rel), framework="numpy")
            self._open[rel] = h
        return h

    def get(self, kind: str, layer: int, pid: str, position: str = "last") -> np.ndarray:
        row = self.positions(kind).index(position)
        a = self._file(os.path.join("tensors", kind, f"L{layer}.safetensors")).get_tensor(pid)
        return a[row].astype(np.float32)

    def matrix(self, kind: str, layer: int, pids: Iterable[str], position: str = "last") -> np.ndarray:
        row = self.positions(kind).index(position)
        h = self._file(os.path.join("tensors", kind, f"L{layer}.safetensors"))
        return np.stack([h.get_tensor(p)[row] for p in pids]).astype(np.float32)

    def choice(self, pid: str) -> dict | None:
        return self._choices.get(pid)

    # ------------------------------------------------------------ extras (not in the minimal protocol)
    def attention_layers(self) -> list[int]:
        return list((self.manifest.get("attention") or {}).get("layers", []))

    def attention(self, pid: str, layer: int) -> tuple[list[str], np.ndarray] | None:
        """(span names, mass [heads or 1, n_spans]) of attention from the decision position, or None if that layer has none (a recurrent block)."""
        try:
            a = self._file(os.path.join("attention", f"L{layer}.safetensors")).get_tensor(pid)
        except Exception:  # noqa: BLE001 - missing file or key
            return None
        return list(self._rows[pid].get("attention_spans", [])), a

    def router_layers(self) -> list[int]:
        return list((self.manifest.get("router") or {}).get("layers", []))

    def router(self, pid: str, layer: int) -> tuple[np.ndarray, np.ndarray] | None:
        """(expert ids [n_positions, k], weights [n_positions, k]) at the stored positions (order as `manifest['router']['positions']`)."""
        try:
            h = self._file(os.path.join("router", f"L{layer}.safetensors"))
            return h.get_tensor(f"ids/{pid}"), h.get_tensor(f"w/{pid}")
        except Exception:  # noqa: BLE001
            return None

    def close(self) -> None:
        self._open.clear()

    def __enter__(self) -> "Store":
        return self

    def __exit__(self, *a: Any) -> None:
        self.close()
