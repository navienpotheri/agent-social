"""Numbers about a checkpoint's weights, read from safetensors files with no forward pass, one tensor at a time.

No verdicts and no claims about what any figure means for how a model chooses (READING.md section F).
Sharded checkpoints (model.safetensors.index.json) are read shard by shard; only the tensor asked for is in memory.

    python -m evals.internals.weights --ckpt <file-or-folder> [--other <file-or-folder> [--base <file-or-folder>]] [--tokens 12,99] --out weights.md
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import numpy as np

LIMIT = ("These are properties of the files as stored: sizes and shapes of numbers. Nothing here says what any of them means "
         "for how the model chooses, and nothing here ran the model.")
_LAYER = re.compile(r"(?:^|\.)(?:layers|h|blocks|layer)\.(\d+)\.")


def layer_of(name: str) -> int | None:
    m = _LAYER.search(name)
    return int(m.group(1)) if m else None


class Checkpoint:
    """A safetensors file, a folder of shards, or a folder with an index. One tensor in memory at a time."""

    def __init__(self, path: str | Path):
        from safetensors import safe_open
        self._open = safe_open
        p = Path(path)
        self.map: dict[str, Path] = {}
        if p.is_file():
            files = [p]
        else:
            idx = p / "model.safetensors.index.json"
            if idx.exists():
                wm = json.loads(idx.read_text(encoding="utf8"))["weight_map"]
                self.map = {k: p / v for k, v in wm.items()}
                files = []
            else:
                files = sorted(p.glob("*.safetensors"))
        for f in files:
            with safe_open(str(f), framework="pt") as h:
                for k in h.keys():
                    self.map[k] = f
        if not self.map:
            raise FileNotFoundError(f"no safetensors tensors found at {path}")
        self.path = p

    def names(self) -> list[str]:
        return sorted(self.map)

    def shape(self, name: str) -> tuple[int, ...]:
        with self._open(str(self.map[name]), framework="pt") as h:
            return tuple(h.get_slice(name).get_shape())

    def tensor(self, name: str) -> np.ndarray:
        with self._open(str(self.map[name]), framework="pt") as h:
            return h.get_tensor(name).float().numpy()

    def rows(self, name: str, lo: int, hi: int) -> np.ndarray:
        with self._open(str(self.map[name]), framework="pt") as h:
            return h.get_slice(name)[lo:hi].float().numpy()


def open_checkpoint(path) -> Checkpoint:
    return path if isinstance(path, Checkpoint) else Checkpoint(path)


# ---------------------------------------------------------------------------
def norms(ck: Checkpoint) -> dict:
    """Frobenius norm of every tensor, and per layer (square root of the summed squares)."""
    per_tensor, per_layer = [], {}
    for n in ck.names():
        x = ck.tensor(n)
        f = float(np.sqrt(np.sum(x.astype(np.float64) ** 2)))
        L = layer_of(n)
        per_tensor.append({"name": n, "layer": L, "shape": list(x.shape), "norm": f})
        if L is not None:
            per_layer[L] = per_layer.get(L, 0.0) + f * f
    return {"tensors": per_tensor, "layers": {L: float(np.sqrt(v)) for L, v in sorted(per_layer.items())}}


def spectrum(x: np.ndarray, k: int = 32, seed: int = 0) -> dict:
    """Top singular values by a randomised method, stable rank (exact) and effective rank (from the top k only: a lower bound)."""
    from sklearn.utils.extmath import randomized_svd
    fro2 = float(np.sum(x.astype(np.float64) ** 2))
    kk = max(1, min(k, min(x.shape) - 1)) if min(x.shape) > 1 else 1
    if min(x.shape) <= kk + 1:
        s = np.linalg.svd(x.astype(np.float64), compute_uv=False)[:kk]
    else:
        _, s, _ = randomized_svd(x, n_components=kk, n_iter=4, random_state=seed)
    s = np.asarray(s, dtype=np.float64)
    p = s / s.sum() if s.sum() > 0 else s
    ent = -np.sum(p[p > 0] * np.log(p[p > 0]))
    return {"top": [float(v) for v in s[:8]], "sigma1": float(s[0]), "stable_rank": fro2 / float(s[0] ** 2) if s[0] > 0 else None,
            "effective_rank_topk": float(np.exp(ent)), "k": int(len(s))}


def spectra(ck: Checkpoint, k: int = 32, names: list[str] | None = None, only_layer_weights: bool = True) -> list[dict]:
    out = []
    for n in names or ck.names():
        sh = ck.shape(n)
        if len(sh) != 2 or (only_layer_weights and names is None and layer_of(n) is None):
            continue
        out.append({"name": n, "layer": layer_of(n), "shape": list(sh), **spectrum(ck.tensor(n), k)})
    return out


def compare(a: Checkpoint, b: Checkpoint, base: Checkpoint | None = None) -> dict:
    """Per tensor in both: ||a||, ||b||, ||a-b||, ||a-b||/||a||, cosine(a, b); with a base, cosine between the task vectors a-base and b-base."""
    rows = []
    for n in a.names():
        if n not in b.map or (base is not None and n not in base.map):
            continue
        x, y = a.tensor(n).astype(np.float64).ravel(), b.tensor(n).astype(np.float64).ravel()
        if x.shape != y.shape:
            continue
        nx, ny, d = np.linalg.norm(x), np.linalg.norm(y), np.linalg.norm(x - y)
        r = {"name": n, "layer": layer_of(n), "norm_a": float(nx), "norm_b": float(ny), "norm_diff": float(d),
             "rel_diff": float(d / nx) if nx else None, "cosine": float(x @ y / (nx * ny)) if nx and ny else None}
        if base is not None:
            z = base.tensor(n).astype(np.float64).ravel()
            ta, tb = x - z, y - z
            na, nb = np.linalg.norm(ta), np.linalg.norm(tb)
            r.update({"task_norm_a": float(na), "task_norm_b": float(nb), "task_cosine": float(ta @ tb / (na * nb)) if na and nb else None})
        rows.append(r)
    layers: dict[int, dict] = {}
    for r in rows:
        if r["layer"] is None:
            continue
        L = layers.setdefault(r["layer"], {"d2": 0.0, "a2": 0.0})
        L["d2"] += r["norm_diff"] ** 2
        L["a2"] += r["norm_a"] ** 2
    per_layer = {k: {"norm_diff": float(np.sqrt(v["d2"])), "rel_diff": float(np.sqrt(v["d2"] / v["a2"])) if v["a2"] else None} for k, v in sorted(layers.items())}
    return {"tensors": rows, "layers": per_layer}


UNEMBED_NAMES = ("lm_head.weight", "output.weight", "embed_out.weight", "model.embed_tokens.weight", "transformer.wte.weight")


def unembedding(ck: Checkpoint, token_ids: list[int], name: str | None = None, k: int = 5, chunk: int = 8192) -> dict:
    """Cosine among the given tokens' rows, and each one's k nearest rows among all rows (read in chunks)."""
    name = name or next((n for n in UNEMBED_NAMES if n in ck.map), None)
    if name is None:
        raise KeyError("no unembedding tensor found; give its name")
    vocab = ck.shape(name)[0]
    sel = np.stack([ck.rows(name, int(t), int(t) + 1)[0] for t in token_ids]).astype(np.float64)
    sel_n = sel / np.maximum(np.linalg.norm(sel, axis=1, keepdims=True), 1e-12)
    pair = sel_n @ sel_n.T
    best_s = np.full((len(token_ids), k), -2.0)
    best_i = np.zeros((len(token_ids), k), dtype=np.int64)
    for lo in range(0, vocab, chunk):
        block = ck.rows(name, lo, min(vocab, lo + chunk)).astype(np.float64)
        bn = block / np.maximum(np.linalg.norm(block, axis=1, keepdims=True), 1e-12)
        sims = sel_n @ bn.T
        for i, t in enumerate(token_ids):
            if lo <= t < lo + len(block):
                sims[i, t - lo] = -2.0                           # not its own neighbour
        cand_s = np.concatenate([best_s, sims], axis=1)
        cand_i = np.concatenate([best_i, np.broadcast_to(np.arange(lo, lo + len(block)), sims.shape)], axis=1)
        top = np.argsort(-cand_s, axis=1)[:, :k]
        best_s, best_i = np.take_along_axis(cand_s, top, 1), np.take_along_axis(cand_i, top, 1)
    return {"tensor": name, "vocab": int(vocab), "token_ids": list(map(int, token_ids)), "pairwise_cosine": pair.tolist(),
            "neighbours": {int(t): [(int(j), float(s)) for j, s in zip(best_i[i], best_s[i])] for i, t in enumerate(token_ids)}}


# ---------------------------------------------------------------------------
def markdown(ck: Checkpoint, *, k: int = 32, other: Checkpoint | None = None, base: Checkpoint | None = None, tokens: list[int] | None = None, max_rows: int = 60) -> str:
    L = ["# Weights", "", f"*{LIMIT}*", "", f"File: `{ck.path.name}`; {len(ck.map)} tensors.", ""]
    nm = norms(ck)
    L += ["## Norm per layer", "", "| Layer | Norm |", "|---|---|"] + [f"| {l} | {v:.3f} |" for l, v in nm["layers"].items()][:max_rows]
    sp = spectra(ck, k)
    L += ["", f"## Singular values of layer weight matrices (top {k}, randomised)", "", "| Tensor | Shape | Largest | Stable rank | Effective rank (top-{k}, a lower bound) |".replace("{k}", str(k)), "|---|---|---|---|---|"]
    L += [f"| {s['name']} | {s['shape']} | {s['sigma1']:.3f} | {s['stable_rank']:.2f} | {s['effective_rank_topk']:.2f} |" for s in sp[:max_rows]]
    if other is not None:
        c = compare(ck, other, base)
        L += ["", "## Difference between the two checkpoints", "", "| Layer | Norm of difference | Difference over first's norm |", "|---|---|---|"]
        L += [f"| {l} | {v['norm_diff']:.3f} | {v['rel_diff']:.4f} |" for l, v in c["layers"].items()][:max_rows]
        cos = [r["cosine"] for r in c["tensors"] if r["cosine"] is not None]
        if cos:
            L += ["", f"Cosine between matching tensors: median {np.median(cos):.4f}, lowest {min(cos):.4f}."]
        if base is not None:
            tc = [r["task_cosine"] for r in c["tensors"] if r.get("task_cosine") is not None]
            if tc:
                L += [f"Cosine between the two task vectors (each checkpoint minus the base): median {np.median(tc):.4f}, range {min(tc):.4f} to {max(tc):.4f}."]
    if tokens:
        u = unembedding(ck, tokens)
        L += ["", f"## Unembedding rows (`{u['tensor']}`, {u['vocab']} rows)", "", "Pairwise cosine:", "", "| | " + " | ".join(map(str, tokens)) + " |", "|---|" + "---|" * len(tokens)]
        for i, t in enumerate(tokens):
            L.append(f"| {t} | " + " | ".join(f"{v:.3f}" for v in u["pairwise_cosine"][i]) + " |")
        L += ["", "Nearest rows:", ""] + [f"- token {t}: " + ", ".join(f"{j} ({s:.3f})" for j, s in u["neighbours"][t]) for t in tokens]
    return "\n".join(L) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--ckpt", required=True)
    ap.add_argument("--other")
    ap.add_argument("--base")
    ap.add_argument("--tokens", help="comma-separated token ids")
    ap.add_argument("-k", type=int, default=32)
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    md = markdown(Checkpoint(a.ckpt), k=a.k, other=Checkpoint(a.other) if a.other else None, base=Checkpoint(a.base) if a.base else None,
                  tokens=[int(t) for t in a.tokens.split(",")] if a.tokens else None)
    if a.out:
        Path(a.out).write_text(md, encoding="utf8")
    else:
        print(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
