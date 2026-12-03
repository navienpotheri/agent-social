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
    # Measured on the REAL weights (4 Dec 2026, float32 on the CPU, evals/activations/STATUS.md): in transformers 5.22.2 the cached ONE-token step of the torch Mamba path and the chunked path
    # (the prompt, and a candidate fed as a block) disagree: the first Mamba block's output is off by 4e-3 at the first step and 4.5e-2 after eight, the next-token log-probability by 2.9 nats, while the
    # cached multi-token step equals a full pass (1.5e-4). The cause is the step-size clamp below: only the chunked path applies it. A tiny random model had shown the opposite (one token at a time
    # exact, a block 0.3 off): a test on a tiny model does not decide this; the real checkpoint does. With the clamp gone the two paths are the same maths, and the candidate is fed together anyway.
    # So the capture does not assume it: it checks the first prompts against a full pass and, if the block is not exact on the library it runs with (transformers 5.10.2 on a tiny model: 0.3 off), takes
    # one token at a time instead, and writes which in the manifest (`capture_summary.scoring_feed`).
    scoring_feed = "block"
    scoring_feed_alternatives = ("single",)
    # What the model was trained and is served with: NVIDIA's own code, mamba_ssm and vLLM all use dt_limit = (0, inf), i.e. no clamp. transformers 5.22.2 builds the Mamba mixer with
    # `time_step_limit = (config.time_step_min, inf)` = (0.001, inf) and applies it in the chunked path only (the prompt, a multi-token step), not in the one-token update: so every prompt this
    # library reads is read by a model with a floor on dt that the served model does not have, and its probability for the very id the agent wrote falls with the length of the prompt (median 0.87 at
    # 9 to 13 thousand tokens, 0.000 above 17 thousand, bfloat16 and float32 alike).
    served_dt_limit = (0.0, float("inf"))

    def __init__(self, model):
        super().__init__(model)
        self.dt_limit_was = self.use_served_dt_limit()
        if self.dt_limit_was:
            self.notes.append(f"the Mamba step-size clamp of this transformers version was {sorted(self.dt_limit_was)} on {sum(self.dt_limit_was.values())} mixers and is now {self.served_dt_limit} (what the model is served with): "
                              "see STATUS.md, a model read with the library's clamp is not the served model")
        self.notes.append("exact choice scoring feeds a candidate's tokens together; the capture records the difference from a full pass for the first prompts")
        self.notes.append("Mamba blocks keep a running state instead of an attention matrix: residual stream and mixer output only; without the `mamba-ssm` kernels the slow torch path runs")

    def use_served_dt_limit(self) -> dict[tuple[float, float], int]:
        """Put the step-size limit of every Mamba mixer to what the model is served with. Returns {old limit: number of mixers} for the mixers that were changed (empty if this library already matches)."""
        changed: dict[tuple[float, float], int] = {}
        for m in self.model.modules():
            lim = getattr(m, "time_step_limit", None)
            if lim is None:
                continue
            lim = (float(lim[0]), float(lim[1]))
            if lim != self.served_dt_limit:
                m.time_step_limit = self.served_dt_limit
                changed[lim] = changed.get(lim, 0) + 1
        return changed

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

    # The config names an attention block "attention" (transformers 5.10: layers_block_type) or "full_attention" (5.22: layer_types, which also calls a Mamba block "linear_attention"):
    # comparing with one name only found no attention block on the pod's library, so no attention pattern was stored for Nemotron-3-Nano (register row ACT8).
    ATTENTION_NAMES = ("attention", "full_attention")

    def attn_module(self, i: int):
        return self.blocks[i].mixer if self.layer_types[i] in self.ATTENTION_NAMES else None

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
        return self.layer_types[i] in self.ATTENTION_NAMES

    def available_kinds(self) -> list[str]:
        out = ["resid_pre", "resid_post", "mixer_out"]
        if any(self.has_attention_matrix(i) for i in range(self.n_layers)):
            out.append("attn_pattern")
        if self.is_moe():
            out.append("router")
        return out
