"""Attribution: which parts of a model push the answer, by arithmetic and by a straight-line guess. Nothing here is evidence on its own.

Read READING.md ("Attribution").

* **Direct logit attribution (DLA).** The model's final state is the sum of what the embedding and every layer's attention and MLP added. Its score ("logit") for a
  next token is a fixed linear function of that final state once the last normalisation's scale is held fixed. So the score DIFFERENCE between two candidate tokens
  splits exactly into one number per part. The parts add up to the real difference (the output says how far off the sum is). It shows what pushes the answer
  DIRECTLY: a part that acts by changing a later part shows little here.
* **Gradient x activation** and **attribution patching** are first-order (straight-line) estimates of what patching or removing a cell would do, from one forward and
  one backward pass instead of one forward pass per cell. They are for choosing which cells to patch for real. The output is labelled "estimate".

An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and those prompts only.
Not built: true edge-level attribution (writer to reader pairs). What is here ranks nodes (site, layer, position).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Sequence

import numpy as np
import torch

from . import access
from .access import Edit
from .patching import Pair, baselines

ESTIMATE = "estimate (a straight-line guess, not a measurement): patch the top cells for real before believing them"


# --------------------------------------------------------------------------------------------------------------------------------------------------
# Direct logit attribution
# --------------------------------------------------------------------------------------------------------------------------------------------------


def _norm_parts(norm: torch.nn.Module) -> tuple[torch.Tensor, torch.Tensor | None, float, bool]:
    """(weight used as the scale, bias or None, epsilon, centres the vector first) for the final normalisation layer."""
    w = norm.weight.detach().double()
    cname = type(norm).__name__.lower()
    if "gemma" in cname:
        w = 1 + w
    b = getattr(norm, "bias", None)
    b = None if b is None else b.detach().double()
    eps = getattr(norm, "variance_epsilon", None) or getattr(norm, "eps", 1e-6)
    centred = isinstance(norm, torch.nn.LayerNorm)
    return w, b, float(eps), centred


@dataclass
class DLA:
    names: list[str]
    contributions: np.ndarray            # one number per part: its share of the logit difference
    total: float                          # sum of the parts (plus the normalisation bias, if any)
    actual: float                         # the real logit difference from a forward pass
    error: float                          # |total - actual|
    position: int
    tok_a: int
    tok_b: int

    def top(self, k: int = 8) -> list[tuple[str, float]]:
        order = np.argsort(-np.abs(self.contributions))[:k]
        return [(self.names[i], float(self.contributions[i])) for i in order]

    def render(self, k: int = 8) -> str:
        rows = "\n".join(f"  {n:12s} {v:+8.3f}" for n, v in self.top(k))
        return (f"Direct logit attribution of (logit of token {self.tok_a}) - (logit of token {self.tok_b}) at position {self.position}: "
                f"real difference {self.actual:+.3f}, sum of the parts {self.total:+.3f} (off by {self.error:.1e}).\n{rows}\n"
                "Direct effects only; a part that works through a later part shows little here.")


def direct_logit_attribution(model, ids: Sequence[int], tok_a: int, tok_b: int, *, position: int = -1) -> DLA:
    """Split logit[tok_a] - logit[tok_b] at `position` (the position whose output predicts the next token) into the embedding and each layer's attention and MLP."""
    ids = list(ids)
    T = len(ids)
    pos = position % T
    nl = access.n_layers(model)
    sites = [("resid_pre", 0)] + [(s, l) for l in range(nl) for s in ("attn_out", "mlp_out")] + [("resid_post", nl - 1)]
    logits, c = access.forward(model, ids, record=sites)
    w, b, eps, centred = _norm_parts(access.final_norm(model))
    final = c[("resid_post", nl - 1)][0, pos].double()
    f = final - final.mean() if centred else final
    scale = torch.rsqrt((f * f).mean() + eps)                 # held fixed: the same scale for every part
    U = access.unembedding(model).detach().double()
    dW = U[tok_a] - U[tok_b]
    head_bias = getattr(access_head(model), "bias", None)
    names, vals = ["embed"], []

    def part(x):
        x = x.double()
        x = x - x.mean() if centred else x
        return float(((x * scale * w) * dW).sum())
    vals.append(part(c[("resid_pre", 0)][0, pos]))
    for l in range(nl):
        for s in ("attn_out", "mlp_out"):
            names.append(f"{'attn' if s == 'attn_out' else 'mlp'}_{l}")
            vals.append(part(c[(s, l)][0, pos]))
    const = 0.0
    if b is not None:
        const += float((b * dW).sum())
    if head_bias is not None:
        const += float(head_bias[tok_a] - head_bias[tok_b])
    if const != 0.0:
        names.append("bias")
        vals.append(const)
    total = float(sum(vals))
    actual = float(logits[0, pos, tok_a] - logits[0, pos, tok_b])
    return DLA(names, np.array(vals), total, actual, abs(total - actual), pos, tok_a, tok_b)


def access_head(model):
    return model.get_output_embeddings()


def dla_candidates(model, ids: Sequence[int], cand_a: Sequence[int], cand_b: Sequence[int]) -> DLA:
    """DLA for two multi-token candidates: at the first token where they differ, given the tokens they share (which are appended to the prompt)."""
    k = 0
    while k < min(len(cand_a), len(cand_b)) and cand_a[k] == cand_b[k]:
        k += 1
    if k == min(len(cand_a), len(cand_b)):
        raise ValueError("one candidate is a prefix of the other; no token to compare")
    return direct_logit_attribution(model, list(ids) + list(cand_a[:k]), cand_a[k], cand_b[k], position=-1)


# --------------------------------------------------------------------------------------------------------------------------------------------------
# Gradient x activation, and attribution patching
# --------------------------------------------------------------------------------------------------------------------------------------------------

SITES3 = ("resid_post", "attn_out", "mlp_out")


def _grad_and_acts(model, ids: Sequence[int], metric, sites: Sequence[str], layers: Sequence[int]):
    """metric(edits) -> scalar tensor with a graph. Returns grads and activations as dicts (site, layer) -> [T', d]."""
    deltas: dict[tuple[str, int], torch.Tensor] = {}
    acts: dict[tuple[str, int], torch.Tensor] = {}
    edits = []
    for s in sites:
        for l in layers:
            def fn(x, key=(s, l)):
                d = torch.zeros_like(x, requires_grad=True)
                deltas[key] = d
                acts[key] = x.detach()
                return x + d
            edits.append(Edit(s, l, fn))
    val = metric(edits)
    keys = list(deltas)
    grads = torch.autograd.grad(val, [deltas[k] for k in keys], allow_unused=True)
    g = {k: (torch.zeros_like(acts[k]) if gr is None else gr.detach())[0] for k, gr in zip(keys, grads)}
    return {k: v for k, v in g.items()}, {k: acts[k][0] for k in keys}, float(val)


@dataclass
class GradAttr:
    sites: list[str]
    layers: list[int]
    values: np.ndarray                    # [site, layer, position]
    metric_value: float
    note: str = ESTIMATE

    def top(self, k: int = 10) -> list[dict]:
        S, L, P = self.values.shape
        flat = [(float(self.values[i, j, p]), self.sites[i], self.layers[j], p) for i in range(S) for j in range(L) for p in range(P) if not np.isnan(self.values[i, j, p])]
        flat.sort(key=lambda t: -abs(t[0]))
        return [{"value": v, "site": s, "layer": l, "position": p} for v, s, l, p in flat[:k]]


def gradient_x_activation(model, ids: Sequence[int], cand_a: Sequence[int], cand_b: Sequence[int] | None = None, *, sites: Sequence[str] = SITES3, layers: Sequence[int] | None = None) -> GradAttr:
    """Estimate, for every (site, layer, position), how much the metric (log-prob of cand_a, minus log-prob of cand_b if given) would change if that activation were
    set to zero: (gradient of the metric) x (the activation), summed over the model's width."""
    layers = list(range(access.n_layers(model))) if layers is None else list(layers)

    def metric(edits):
        cands = [list(cand_a)] + ([list(cand_b)] if cand_b is not None else [])
        sc = access.score_candidates(model, ids, cands, edits, grad=True)
        return sc[0] - sc[1] if cand_b is not None else sc[0]
    with torch.enable_grad():
        grads, acts, val = _grad_and_acts(model, ids, metric, sites, layers)
    P = next(iter(acts.values())).shape[0]
    out = np.zeros((len(sites), len(layers), P))
    for i, s in enumerate(sites):
        for j, l in enumerate(layers):
            out[i, j] = (grads[(s, l)] * acts[(s, l)]).sum(-1).double().cpu().numpy()
    return GradAttr(list(sites), layers, out, val)


def attribution_patching(model, pair: Pair, *, sites: Sequence[str] = SITES3, layers: Sequence[int] | None = None) -> GradAttr:
    """Estimate the denoising restoration of every cell (the same quantity patching.patch_grid measures) from ONE backward pass on the corrupted run:
    (clean value - corrupted value) x (gradient of the clean choice's log-prob on the corrupted run), divided by the gap. Positions are the corrupted prompt's;
    positions with no counterpart in the clean prompt are NaN."""
    layers = list(range(access.n_layers(model))) if layers is None else list(layers)
    al = pair.get_alignment()
    base = baselines(model, pair)
    tgt = pair.candidates[base.target]

    def metric(edits):
        return access.score_candidates(model, pair.corrupt_ids, [tgt], edits, grad=True)[0]
    with torch.enable_grad():
        grads, acts_c, _ = _grad_and_acts(model, pair.corrupt_ids, metric, sites, layers)
    _, clean = access.forward(model, pair.clean_ids, record=[(s, l) for s in sites for l in layers])
    Tc = len(pair.corrupt_ids)
    inv = {d: s for s, d in al.src_to_dst.items()}
    gap = base.gap if abs(base.gap) > 1e-12 else float("nan")
    out = np.full((len(sites), len(layers), Tc), np.nan)
    for i, s in enumerate(sites):
        for j, l in enumerate(layers):
            cl = clean[(s, l)][0].float()
            for p in range(Tc):
                if p in inv:
                    diff = cl[inv[p]].to(acts_c[(s, l)].device) - acts_c[(s, l)][p].float()
                    out[i, j, p] = float((diff * grads[(s, l)][p].float()).sum()) / gap
    return GradAttr(list(sites), layers, out, base.lp_corrupt)


def rank_components(attr: GradAttr, k: int = 10) -> list[dict]:
    return attr.top(k)


def compare_to_patching(attr: GradAttr, grid) -> dict:
    """How well does the estimate rank the cells that real patching measured? Spearman correlation over the cells both have, and the overlap of the top-k."""
    from scipy.stats import spearmanr

    est, true = [], []
    cell_keys = []
    for i, s in enumerate(attr.sites):
        if s not in grid.sites:
            continue
        si = grid.sites.index(s)
        for j, l in enumerate(attr.layers):
            if l not in grid.layers:
                continue
            li = grid.layers.index(l)
            for gname, positions in grid.groups.items():
                if len(positions) != 1:
                    continue
                p = positions[0]
                gi = list(grid.groups).index(gname)
                if p < attr.values.shape[2] and not np.isnan(attr.values[i, j, p]) and not np.isnan(grid.values[si, li, gi]):
                    est.append(attr.values[i, j, p])
                    true.append(grid.values[si, li, gi])
                    cell_keys.append((s, l, p))
    if len(est) < 5:
        return {"n": len(est), "spearman": float("nan"), "top_k_overlap": float("nan")}
    rho = float(spearmanr(est, true).correlation)
    k = min(10, len(est))
    top_e = set(np.argsort(-np.abs(est))[:k].tolist())
    top_t = set(np.argsort(-np.abs(true))[:k].tolist())
    return {"n": len(est), "spearman": rho, "top_k_overlap": len(top_e & top_t) / k, "k": k, "note": ESTIMATE}
