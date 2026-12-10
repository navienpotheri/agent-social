"""The activation store: the one way every adapter reads saved model states.

Plain English: a *model state* here is the list of numbers a model holds inside
itself at one layer, at one token, at the moment it decides. The capture tool
saves many of them, one per recorded prompt. An adapter never opens files; it
asks a store (this API). So an adapter works the same on the capture tool's
real saved states and on the small arrays the tests build by hand.

Protocol "asp-activations/0" (written by the capture lane; this file only
reads it). Nothing in here runs a model.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Iterable, Protocol, runtime_checkable

import numpy as np

PROTOCOL = "asp-activations/0"

# What every adapter must say next to its numbers.
PRESENT_NOT_USED = (
    "These numbers show what is PRESENT in a model's saved state, not what the model USES. "
    "Only an intervention (a different lane's tests) can speak of cause. Nothing here says why "
    "a model chooses as it does, or anything about its weights beyond the number measured."
)


@runtime_checkable
class ActivationStore(Protocol):
    """What an adapter may call. `kind` is e.g. "resid_post", "attn_out", "mlp_out"."""

    model: dict  # hf_id, revision, dtype, arch, n_layers, d_model, vocab_size

    def prompt_ids(self) -> list[str]: ...
    def meta(self, pid: str) -> dict: ...  # id, source, arm, moment, sample, agent, tick, n_tokens, positions, spans, labels
    def kinds(self) -> list[str]: ...
    def layers(self, kind: str) -> list[int]: ...
    def positions(self, kind: str) -> list[str]: ...
    def get(self, kind: str, layer: int, pid: str, position: str = "last") -> np.ndarray: ...  # float32 [d_model]
    def matrix(self, kind: str, layer: int, pids: list[str], position: str = "last") -> np.ndarray: ...  # [n, d_model]
    def choice(self, pid: str) -> dict | None: ...


class MemoryStore:
    """A store held in memory: for tests, and for feeding arrays directly.

    >>> s = MemoryStore(model={"n_layers": 2, "d_model": 4})
    >>> s.add_prompt("p0", {"arm": "as-seen", "moment": "m0"})
    >>> s.set_state("resid_post", 0, "p0", [1, 2, 3, 4])
    """

    def __init__(self, model: dict | None = None):
        self.model: dict = dict(model or {})
        self._meta: dict[str, dict] = {}
        self._choice: dict[str, dict | None] = {}
        self._state: dict[tuple[str, int, str], dict[str, np.ndarray]] = {}  # (kind, layer, position) -> {pid: vec}

    # -- building ---------------------------------------------------------
    def add_prompt(self, pid: str, meta: dict | None = None, choice: dict | None = None) -> None:
        m = {"id": pid, "source": "battery", "arm": None, "moment": pid, "sample": 0, "labels": {}, "positions": {"last": -1}, "spans": {}}
        m.update(meta or {})
        m["id"] = pid
        self._meta[pid] = m
        self._choice[pid] = choice

    def set_state(self, kind: str, layer: int, pid: str, vec: Iterable[float], position: str = "last") -> None:
        if pid not in self._meta:
            self.add_prompt(pid)
        self._state.setdefault((kind, int(layer), position), {})[pid] = np.asarray(vec, dtype=np.float32)

    def set_layer_matrix(self, kind: str, layer: int, pids: list[str], X: np.ndarray, position: str = "last") -> None:
        for pid, row in zip(pids, np.asarray(X, dtype=np.float32)):
            self.set_state(kind, layer, pid, row, position)

    @classmethod
    def from_arrays(cls, pids: list[str], layers: dict[int, np.ndarray], metas: list[dict] | None = None,
                    choices: list[dict | None] | None = None, kind: str = "resid_post", model: dict | None = None) -> "MemoryStore":
        """layers maps a layer number to an array [len(pids), d_model]."""
        d = next(iter(layers.values())).shape[1]
        s = cls(model={"n_layers": len(layers), "d_model": d, "hf_id": "synthetic", **(model or {})})
        for i, pid in enumerate(pids):
            s.add_prompt(pid, (metas or [{}] * len(pids))[i], (choices or [None] * len(pids))[i])
        for layer, X in layers.items():
            s.set_layer_matrix(kind, layer, pids, X)
        return s

    # -- the protocol -----------------------------------------------------
    def prompt_ids(self) -> list[str]:
        return list(self._meta)

    def meta(self, pid: str) -> dict:
        return self._meta[pid]

    def kinds(self) -> list[str]:
        return sorted({k for (k, _, _) in self._state})

    def layers(self, kind: str) -> list[int]:
        return sorted({l for (k, l, _) in self._state if k == kind})

    def positions(self, kind: str) -> list[str]:
        return sorted({p for (k, _, p) in self._state if k == kind})

    def get(self, kind: str, layer: int, pid: str, position: str = "last") -> np.ndarray:
        return self._state[(kind, int(layer), position)][pid]

    def matrix(self, kind: str, layer: int, pids: list[str], position: str = "last") -> np.ndarray:
        d = self._state[(kind, int(layer), position)]
        return np.stack([d[p] for p in pids]).astype(np.float32)

    def choice(self, pid: str) -> dict | None:
        return self._choice.get(pid)


# ---------------------------------------------------------------------------
# A plain directory reader, used by report.py when no other reader is given.
# This layout is the ANALYSIS lane's own (see `save_store`); the capture lane
# may write a different one, in which case its reader just has to satisfy
# `ActivationStore` and be passed to the adapters directly.
# ---------------------------------------------------------------------------
def save_store(store: ActivationStore, path: str | Path, kind_filter: list[str] | None = None) -> None:
    """Write any store to a folder: model.json, prompts.jsonl, states/<kind>/L<layer>__<position>.npy (+ ids.json)."""
    root = Path(path)
    (root / "states").mkdir(parents=True, exist_ok=True)
    pids = store.prompt_ids()
    (root / "model.json").write_text(json.dumps({"protocol": PROTOCOL, **store.model}), encoding="utf8")
    with open(root / "prompts.jsonl", "w", encoding="utf8") as f:
        for p in pids:
            f.write(json.dumps({"meta": store.meta(p), "choice": store.choice(p)}) + "\n")
    for kind in kind_filter or store.kinds():
        for layer in store.layers(kind):
            for pos in store.positions(kind):
                have = []
                for p in pids:
                    try:
                        store.get(kind, layer, p, pos)
                        have.append(p)
                    except KeyError:
                        pass
                if not have:
                    continue
                d = root / "states" / kind
                d.mkdir(parents=True, exist_ok=True)
                np.save(d / f"L{layer}__{pos}.npy", store.matrix(kind, layer, have, pos))
                (d / f"L{layer}__{pos}.ids.json").write_text(json.dumps(have), encoding="utf8")


class DirStore:
    """Reads what `save_store` wrote."""

    def __init__(self, path: str | Path):
        self.root = Path(path)
        mj = json.loads((self.root / "model.json").read_text(encoding="utf8"))
        self.model = {k: v for k, v in mj.items() if k != "protocol"}
        self._meta, self._choice = {}, {}
        for line in (self.root / "prompts.jsonl").read_text(encoding="utf8").splitlines():
            if line.strip():
                r = json.loads(line)
                self._meta[r["meta"]["id"]] = r["meta"]
                self._choice[r["meta"]["id"]] = r.get("choice")
        self._cache: dict[tuple[str, int, str], tuple[np.ndarray, dict[str, int]]] = {}

    def _load(self, kind: str, layer: int, position: str):
        key = (kind, int(layer), position)
        if key not in self._cache:
            base = self.root / "states" / kind / f"L{layer}__{position}"
            X = np.load(str(base) + ".npy")
            ids = json.loads(Path(str(base) + ".ids.json").read_text(encoding="utf8"))
            self._cache[key] = (X, {p: i for i, p in enumerate(ids)})
        return self._cache[key]

    def prompt_ids(self) -> list[str]:
        return list(self._meta)

    def meta(self, pid: str) -> dict:
        return self._meta[pid]

    def kinds(self) -> list[str]:
        d = self.root / "states"
        return sorted(p.name for p in d.iterdir() if p.is_dir()) if d.exists() else []

    def layers(self, kind: str) -> list[int]:
        return sorted({int(p.name.split("__")[0][1:]) for p in (self.root / "states" / kind).glob("L*__*.npy")})

    def positions(self, kind: str) -> list[str]:
        return sorted({p.name.split("__")[1][:-4] for p in (self.root / "states" / kind).glob("L*__*.npy")})

    def get(self, kind: str, layer: int, pid: str, position: str = "last") -> np.ndarray:
        X, idx = self._load(kind, layer, position)
        return X[idx[pid]].astype(np.float32)

    def matrix(self, kind: str, layer: int, pids: list[str], position: str = "last") -> np.ndarray:
        X, idx = self._load(kind, layer, position)
        return X[[idx[p] for p in pids]].astype(np.float32)

    def choice(self, pid: str) -> dict | None:
        return self._choice.get(pid)


def open_store(path: str | Path) -> ActivationStore:
    """Open a store folder: the capture tool's own layout (it has manifest.json; read with `evals.activations.store.Store`, which satisfies
    this protocol) or this lane's plain layout (model.json, written by `save_store`)."""
    p = Path(path)
    if (p / "manifest.json").exists():
        try:
            from evals.activations.store import Store      # the capture lane's reader; lives on its branch until merged
        except ImportError as e:
            raise ImportError("this folder was written by the capture tool (it has manifest.json), whose reader is evals/activations/store.py; "
                              "it is not on this checkout yet. Merge the capture lane's branch, or pass a store object to the adapters directly.") from e
        return Store(str(p))
    if (p / "model.json").exists():
        return DirStore(p)
    raise FileNotFoundError(f"{p} is not a store folder (neither manifest.json nor model.json is there)")


# ---------------------------------------------------------------------------
# Helpers every adapter shares.
# ---------------------------------------------------------------------------
def group_of(meta: dict) -> str:
    """Samples of one recorded moment share a prompt, so they go in one group (ungrouped splits leak)."""
    return str(meta.get("moment") if meta.get("moment") is not None else meta["id"])


def label_of(store: ActivationStore, pid: str, name: str) -> Any:
    """A label by name: from meta labels first, then meta itself, then the stored choice."""
    m = store.meta(pid)
    if name in (m.get("labels") or {}):
        return m["labels"][name]
    if name in m:
        return m[name]
    c = store.choice(pid)
    if c and name == "top":
        return c.get("top")
    return None


def select(store: ActivationStore, *, arm: str | None = None, source: str | None = None, where=None) -> list[str]:
    out = []
    for p in store.prompt_ids():
        m = store.meta(p)
        if arm is not None and m.get("arm") != arm:
            continue
        if source is not None and m.get("source") != source:
            continue
        if where is not None and not where(m):
            continue
        out.append(p)
    return out


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    """95% Wilson interval for k of n (the interval the study's rules use)."""
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den
    h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (float(max(0.0, c - h)), float(min(1.0, c + h)))


def verdict_compare(k1: int, n1: int, k2: int, n2: int, gap: float = 0.20) -> str:
    """The study's "at least 20 points higher" rule: SAME (pattern shown) / DIFFERENT / UNCLEAR."""
    l1, u1 = wilson(k1, n1)
    l2, u2 = wilson(k2, n2)
    if l1 - u2 >= gap:
        return "SAME"
    if u1 - l2 < gap:
        return "DIFFERENT"
    return "UNCLEAR"


def three_in_a_row(flags: list[bool]) -> int | None:
    """Index of the first of three consecutive True flags (all of them, if fewer than three layers); None if there is no such run.
    The study's guard against one lucky layer (READING.md B)."""
    need = min(3, len(flags))
    if need == 0:
        return None
    for i in range(len(flags) - need + 1):
        if all(flags[i:i + need]):
            return i
    return None
