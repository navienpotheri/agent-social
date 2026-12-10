"""Mixture-of-experts router capture: which experts each token was sent to.

In a mixture-of-experts (MoE) model each block holds many small "expert" networks and a *router* that picks a few (the top-k) for each token. Which experts the
router picks at the decision position is part of what the model is doing there. We store, for each MoE block and each requested position, the ids of the top-k
experts (integers) and the weights the router gave them.

Routers in transformers 5 return (scores for all experts [tokens, n_experts], weights of the chosen experts [tokens, k], ids of the chosen experts [tokens, k]);
older or other code may return only the scores. `extract_topk` handles both.
"""
from __future__ import annotations

from typing import Any

import torch


def extract_topk(output: Any, top_k: int, n_experts: int) -> tuple[torch.Tensor, torch.Tensor]:
    """(ids [tokens, k] int64, weights [tokens, k] float32) from whatever a router module returned."""
    tensors = [output] if isinstance(output, torch.Tensor) else [t for t in output if isinstance(t, torch.Tensor)]
    ids = next((t for t in tensors if not t.is_floating_point() and t.shape[-1] == top_k), None)
    w = next((t for t in tensors if t.is_floating_point() and t.shape[-1] == top_k and top_k != n_experts), None)
    logits = next((t for t in tensors if t.is_floating_point() and t.shape[-1] == n_experts), None)
    if ids is not None:
        ids = ids.reshape(-1, top_k)
        if w is None and logits is not None:
            w = torch.softmax(logits.reshape(-1, n_experts).float(), -1).gather(-1, ids)
        if w is None:
            w = torch.full(ids.shape, float("nan"))
        return ids.long(), w.reshape(-1, top_k).float()
    if logits is None:
        raise TypeError("cannot read a router output: no tensor of expert ids, weights or scores found")
    lg = logits.reshape(-1, n_experts).float()
    vals, idx = torch.topk(lg, top_k, dim=-1)
    return idx, torch.softmax(vals, -1)


def sizes_ok(adapter: Any) -> bool:
    return bool(adapter.top_k() and adapter.n_experts())
