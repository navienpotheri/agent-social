"""Qwen3.5 / Qwen3.6 / Qwen3-Next: a hybrid of full attention blocks and "linear attention" blocks (a gated delta-rule recurrent layer), plus a mixture-of-experts variant.

Config `layer_types` says per block: "full_attention" (a normal attention block, has an attention matrix) or "linear_attention" (a recurrent block: it has no attention
matrix; its running state replaces one). The block's token-mixing part is called `self_attn` or `linear_attn` accordingly; `attn_out` reads whichever it is.
The MoE variant has `mlp.gate` (a router returning (all scores, chosen weights, chosen ids)) and a shared expert that is always on.
"""
from __future__ import annotations

from .base import ModelAdapter


class QwenHybridAdapter(ModelAdapter):
    arch = "qwen hybrid attention"
    model_types = ("qwen3_5", "qwen3_5_text", "qwen3_5_moe", "qwen3_5_moe_text", "qwen3_next", "qwen3_6", "qwen3_6_moe")
    attn_names = ("self_attn", "linear_attn", "attn")
    router_names = ("gate", "router")

    def __init__(self, model):
        super().__init__(model)
        n_lin = sum(1 for t in self.layer_types if t == "linear_attention")
        self.notes.append(f"{n_lin} of {self.n_layers} blocks are linear-attention (recurrent): they give attn_out but no attention matrix; the full-attention blocks give both")
        self.notes.append("a recurrent state cannot be cropped back to the prompt: choice.py copies the prompt state for each candidate instead")

    def has_attention_matrix(self, i: int) -> bool:
        return self.layer_types[i] == "full_attention" and getattr(self.blocks[i], "self_attn", None) is not None
