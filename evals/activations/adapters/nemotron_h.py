"""NVIDIA Nemotron-H (Nemotron-3-Nano-30B-A3B): a Mamba-2 / attention / MLP / mixture-of-experts hybrid.

Each block is `norm` then `mixer`, and the mixer is one of: a Mamba-2 state-space layer, a self-attention layer, a plain MLP or a mixture-of-experts layer (see
`config.layers_block_type`). There is no separate attention and MLP part in a block, so this adapter gives the residual stream (`resid_pre`, `resid_post`) and the
mixer's own output (`mixer_out`); `attn_out` and `mlp_out` are not defined. Attention matrices exist only in the attention blocks. The router of an MoE block is
found by weight shape inside the mixer; the tiny test model has no MoE block, so that part is untested even on a tiny model.
"""
from __future__ import annotations

from torch import nn

from .base import ModelAdapter


class NemotronHAdapter(ModelAdapter):
    arch = "nemotron-h (mamba hybrid)"
    model_types = ("nemotron_h",)
    kinds = ("resid_pre", "resid_post", "mixer_out", "attn_pattern", "router")
    block_paths = ("model.layers", "backbone.layers")
    scoring_feed = "single"          # measured: the cached multi-token step of the torch Mamba path is not exact (see choice.Scorer)

    def __init__(self, model):
        super().__init__(model)
        self.notes.append("exact choice scoring feeds tokens one at a time here (cached multi-token steps of the plain-torch Mamba path were measured inexact on a tiny model); the capture records the difference from a full pass for the first prompts")
        self.notes.append("Mamba blocks keep a running state instead of an attention matrix: residual stream and mixer output only; without the `mamba-ssm` kernels the slow torch path runs")

    def find_layer_types(self) -> list[str]:
        t = getattr(self.config, "layers_block_type", None) or getattr(self.config, "layer_types", None)
        if t and len(t) == len(self.blocks):
            return [str(x) for x in t]
        return [str(getattr(b, "block_type", "mixer")) for b in self.blocks]

    def final_norm(self):
        r = self.root
        for n in ("norm_f", "norm", "final_layernorm"):
            m = getattr(r, n, None)
            if isinstance(m, nn.Module):
                return m
        return None

    def attn_module(self, i: int):
        return self.blocks[i].mixer if self.layer_types[i] == "attention" else None

    def mlp_module(self, i: int):
        return None

    def mixer(self, i: int):
        return self.blocks[i].mixer

    def router_module(self, i: int):
        if self.layer_types[i] != "moe" or not self.n_experts():
            return None
        for n, m in self.blocks[i].mixer.named_modules():
            w = getattr(m, "weight", None)
            if n and ("gate" in n or "router" in n) and w is not None and w.dim() == 2 and self.n_experts() in w.shape and "proj" not in n:
                return m
        return None

    def is_moe(self) -> bool:
        return any(t == "moe" for t in self.layer_types) and bool(self.n_experts())

    def module_for(self, kind: str, i: int):
        if kind == "mixer_out":
            return self.mixer(i), "output"
        return super().module_for(kind, i)

    def has_attention_matrix(self, i: int) -> bool:
        return self.layer_types[i] == "attention"

    def available_kinds(self) -> list[str]:
        out = ["resid_pre", "resid_post", "mixer_out"]
        if any(self.has_attention_matrix(i) for i in range(self.n_layers)):
            out.append("attn_pattern")
        if self.is_moe():
            out.append("router")
        return out
