"""Generic decoder-only adapter: Llama, Qwen2/3 (dense and the Qwen3 mixture-of-experts), Mistral/Ministral, Gemma 2/3/4, Olmo 2/3, DeepSeek and its distills.

All of them keep their blocks at `model.layers` (or `model.language_model.layers` for the multimodal wrappers such as Gemma 3 or Mistral 3) with parts named
`self_attn` and `mlp`. Where the architecture has a router (Qwen3-MoE: `mlp.gate`), the base class finds it by its weight shape.
"""
from __future__ import annotations

from .base import ModelAdapter


class GenericDecoderAdapter(ModelAdapter):
    arch = "decoder"
    model_types = (
        "llama", "qwen2", "qwen3", "qwen3_moe", "mistral", "mixtral", "ministral", "ministral3", "mistral3", "mistral4", "gemma", "gemma2", "gemma3", "gemma3_text", "gemma4", "gemma4_text",
        "olmo", "olmo2", "olmo3", "olmoe", "deepseek_v2", "deepseek_v3", "phi3", "nemotron",
    )
    router_names = ("gate", "router")

    def __init__(self, model):
        super().__init__(model)
        if self.model_type.startswith("gemma"):
            self.notes.append("Gemma blocks add extra norms around attention and MLP (pre/post feed-forward norms); `attn_out` and `mlp_out` are read after the module, before those post-norms")
        if self.model_type in ("gemma3n", "gemma4", "gemma4_text"):
            self.notes.append("per-layer input embeddings exist in this family: the residual stream is read as usual, they are not captured separately")
        if "deepseek" in self.model_type:
            self.notes.append("DeepSeek blocks use multi-head latent attention: attention-to-span capture needs the plain query/key form and is not supported; `attn_pattern` is skipped")

    def has_attention_matrix(self, i: int) -> bool:
        if "deepseek" in self.model_type:
            return False
        return super().has_attention_matrix(i)
