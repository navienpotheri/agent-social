"""gpt-oss (OpenAI's open mixture-of-experts models, 20B and 120B): alternating sliding-window and full attention, learned attention "sinks", a router in every block.

The router module (`mlp.router`) returns (all expert scores, the weights of the chosen experts, the ids of the chosen experts) for every token; the MLP returns
(output, router weights). Both are handled by taking the first tensor / the integer tensor. The model "thinks" in a separate channel before it calls a tool; the chat
template's tool-call rendering is handled in choice.py, which says what it assumes.
"""
from __future__ import annotations

from .base import ModelAdapter


class GptOssAdapter(ModelAdapter):
    arch = "gpt-oss (mixture of experts)"
    model_types = ("gpt_oss",)
    router_names = ("router",)

    def __init__(self, model):
        super().__init__(model)
        self.notes.append("attention has learned sink logits and sliding windows on alternate layers: both are handled by attention.py (checked against transformers' own attention weights on a tiny model)")
        self.notes.append("the 20B and 120B weights ship in MXFP4; transformers dequantises to bf16 on load unless the GPU supports the quantised kernels")
