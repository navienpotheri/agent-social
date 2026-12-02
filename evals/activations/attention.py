"""Attention from the decision position to the named parts of the prompt.

*Attention* is how a token looks back at earlier tokens: each head gives every earlier token a weight, the weights add to 1. We ask: when the model is about to
choose, how much of its attention (in each layer) lands on each job line of the agenda, each row of the board, and so on?

A full attention matrix for a 15,000-token prompt is far too large to keep (about 30 GB per layer), so nothing here keeps one. While the normal forward pass runs we
recompute only the one row we need, the row of the decision position: its query against all earlier keys, with the same scaling, sliding window, logit
soft-cap and learned "sink" logit that the model uses, and add up the weights over each named span. Checked against transformers' own attention weights on tiny models
(eager attention, `output_attentions=True`), including a gpt-oss style model with sinks and sliding windows.

Result for one layer: a tensor [heads, spans] (or [1, spans] when averaged over heads) of attention mass; the spans are in the order of `spans` given.
Not covered: models whose attention is not query-key softmax (linear-attention and Mamba blocks have no matrix at all; DeepSeek's latent attention is skipped), and any
extra mask beyond causal order and sliding windows (there is none for a single text prompt).
"""
from __future__ import annotations

import sys
from typing import Any

import torch


def attention_row(query: torch.Tensor, key: torch.Tensor, pos: int, scaling: float, sliding_window: int | None = None, sinks: torch.Tensor | None = None,
                  softcap: float | None = None) -> torch.Tensor:
    """The attention weights of the query at position `pos`: [heads, keys]. query [1, H, T, D], key [1, Hkv, T, D]. Weights over keys after `pos` are 0.

    With `sinks` (one learned logit per head) the softmax has one extra column that soaks up weight; that column is dropped, so a row may sum to less than 1.
    """
    q = query[0, :, pos, :].float()                       # [H, D]
    k = key[0].float()                                    # [Hkv, T, D]
    H, Hkv = q.shape[0], k.shape[0]
    g = H // Hkv
    scores = torch.einsum("kgd,ktd->kgt", q.reshape(Hkv, g, -1), k).reshape(H, -1) * scaling   # [H, T]
    if softcap:
        scores = torch.tanh(scores / softcap) * softcap
    T = scores.shape[-1]
    idx = torch.arange(T, device=scores.device)
    allowed = idx <= pos
    if sliding_window:
        allowed &= idx > pos - sliding_window
    scores = scores.masked_fill(~allowed, float("-inf"))
    if sinks is not None:
        s = sinks.float().reshape(H, 1)
        full = torch.cat([scores, s], dim=-1)
        full = full - full.max(dim=-1, keepdim=True).values
        return torch.softmax(full, dim=-1)[:, :-1]
    return torch.softmax(scores, dim=-1)


def span_mass(weights: torch.Tensor, spans: list[tuple[int, int]], per_head: bool) -> torch.Tensor:
    """Attention mass on each span: [heads, n_spans], or [1, n_spans] averaged over heads."""
    cols = [weights[:, a:b].sum(dim=-1) for a, b in spans]
    m = torch.stack(cols, dim=-1) if cols else weights.new_zeros((weights.shape[0], 0))
    return m if per_head else m.mean(dim=0, keepdim=True)


class AttentionProbe:
    """Context manager: while active, every attention call whose query length equals `seq_len` also records the decision row's mass on the spans.

    `tracker` is the `loops.ExecutionTracker` (its `current` is the virtual layer of the running block). `wanted` is the set of virtual layers to record.
    Records land in `self.records[virtual_layer] -> tensor [heads or 1, n_spans]` on the CPU.
    """

    def __init__(self, model: Any, tracker: Any, wanted: set[int], pos: int, spans: list[tuple[int, int]], seq_len: int, per_head: bool = False):
        self.model, self.tracker, self.wanted, self.pos, self.spans, self.seq_len, self.per_head = model, tracker, wanted, pos, spans, seq_len, per_head
        self.records: dict[int, torch.Tensor] = {}
        self.active = True
        self.impl = "sdpa"
        self._restore: list[Any] = []

    def _record(self, module: Any, query: torch.Tensor, key: torch.Tensor, kw: dict) -> None:
        v = self.tracker.current
        if v not in self.wanted or query.shape[2] != self.seq_len:
            return
        # the soft-cap is applied by the eager and flash code paths, not by sdpa: mirror whatever the model really runs
        softcap = kw.get("softcap") if self.impl not in ("sdpa",) else None
        scaling = kw.get("scaling")
        if scaling is None:
            scaling = getattr(module, "scaling", None) or query.shape[-1] ** -0.5
        sw = kw.get("sliding_window", getattr(module, "sliding_window", None))
        sinks = kw.get("s_aux", getattr(module, "sinks", None))
        w = attention_row(query, key, self.pos, float(scaling), sw, sinks, softcap)
        self.records[v] = span_mass(w, self.spans, self.per_head).detach().cpu()

    def __enter__(self) -> "AttentionProbe":
        from transformers.modeling_utils import ALL_ATTENTION_FUNCTIONS

        impl = getattr(getattr(self.model, "config", None), "_attn_implementation", None) or "sdpa"
        try:
            impl = self.model.config.get_text_config(decoder=True)._attn_implementation or impl
        except Exception:  # noqa: BLE001
            pass
        probe = self
        self.impl = impl
        original = ALL_ATTENTION_FUNCTIONS.get_interface(impl, None)

        def wrapper(module, query, key, value, attention_mask, *args, **kw):
            fn = original
            if fn is None:   # "eager": each model file has its own function of that name
                fn = getattr(sys.modules[type(module).__module__], "eager_attention_forward")
            out = fn(module, query, key, value, attention_mask, *args, **kw)
            if probe.active:
                probe._record(module, query, key, kw)
            return out

        local = ALL_ATTENTION_FUNCTIONS._local_mapping if hasattr(ALL_ATTENTION_FUNCTIONS, "_local_mapping") else None
        had_global = impl in ALL_ATTENTION_FUNCTIONS._global_mapping
        prev = ALL_ATTENTION_FUNCTIONS._global_mapping.get(impl)
        ALL_ATTENTION_FUNCTIONS._global_mapping[impl] = wrapper
        self._restore.append((ALL_ATTENTION_FUNCTIONS, impl, had_global, prev, local))
        return self

    def __exit__(self, *exc: Any) -> None:
        self.active = False
        for reg, impl, had, prev, local in self._restore:
            if had:
                reg._global_mapping[impl] = prev
            else:
                reg._global_mapping.pop(impl, None)
        self._restore = []
