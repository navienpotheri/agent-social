"""The adapter interface: everything the capture tools need to know about a model's insides, in one place per architecture.

A transformer reads text as a list of numbers (tokens) and passes a running state, the *residual stream* (a vector of `d_model` numbers for each token), through
a list of *blocks* (layers). Each block adds to the stream with an *attention* part (looks at earlier tokens) and an *MLP* part (a feed-forward network; in a
mixture-of-experts model a *router* picks a few small "experts" for each token). At the end a *final norm* and the *unembedding* turn the last stream into a
score for every possible next token. An adapter tells the tools which module is which, so the same capture code runs on every model family.
"""
from __future__ import annotations

import warnings
from typing import Any, Iterable

import torch
from torch import nn

KINDS_ALL = ("resid_pre", "resid_post", "attn_out", "mlp_out", "mixer_out", "attn_pattern", "router")


def text_config(config: Any) -> Any:
    """The configuration of the text decoder (a multimodal model keeps it under `text_config`)."""
    try:
        tc = config.get_text_config(decoder=True)
        if tc is not None:
            return tc
    except Exception:  # noqa: BLE001
        pass
    return getattr(config, "text_config", None) or config


def tensor_of(output: Any) -> torch.Tensor:
    """The main tensor of a module's output (the module may return a tensor, or a tuple whose first item is the tensor)."""
    if isinstance(output, torch.Tensor):
        return output
    if isinstance(output, (tuple, list)):
        for x in output:
            if isinstance(x, torch.Tensor):
                return x
    if hasattr(output, "last_hidden_state"):
        return output.last_hidden_state
    raise TypeError(f"cannot find a tensor in a module output of type {type(output).__name__}")


def _get(obj: Any, dotted: str) -> Any:
    for part in dotted.split("."):
        obj = getattr(obj, part, None)
        if obj is None:
            return None
    return obj


class ModelAdapter:
    """Interface. Subclasses override the small hooks; the defaults work for a plain decoder-only model whose blocks are `<root>.layers`.

    Attributes a caller may read: `arch` (name of the architecture family), `model_type` (transformers' name), `n_layers`, `d_model`, `vocab_size`,
    `tested` (True only if this adapter was checked on a *real* model: none is, yet), `notes` (what to know), `layer_types` (per block: "attention",
    "linear_attention", "mamba", "mlp", "moe"... where the model says), `has_attention_matrix(i)`.
    """

    arch = "generic"
    model_types: tuple[str, ...] = ()
    tested = False                                   # checked on a real downloaded model? (never true until someone runs it on the GPU)
    known = True                                     # False: unknown architecture, generic guess
    block_paths = ("model.layers", "model.language_model.layers", "language_model.model.layers", "model.model.layers", "language_model.layers", "transformer.h", "backbone.layers")
    attn_names = ("self_attn", "attn", "attention")
    mlp_names = ("mlp", "feed_forward", "block_sparse_moe")
    router_names = ("router", "gate")
    # the kinds this architecture can give. "mixer_out" is the token-mixing part of a block (attention, linear attention or Mamba state-space layer).
    kinds = ("resid_pre", "resid_post", "attn_out", "mlp_out", "attn_pattern", "router")
    scoring_feed = "block"                           # how choice.Scorer feeds candidate tokens after the prompt: "block" (together) or "single" (one at a time)
    scoring_feed_alternatives: tuple[str, ...] = ()  # other ways to try, in order, when the capture's check against a full forward pass fails with `scoring_feed` (which way is exact depends on the library version)

    def __init__(self, model: nn.Module):
        self.model = model
        self.config = text_config(model.config)
        self.model_type = getattr(model.config, "model_type", None) or getattr(self.config, "model_type", "unknown")
        self.notes: list[str] = []
        self.root_path, self.blocks = self.find_blocks()
        self.layer_types = self.find_layer_types()

    # ------------------------------------------------------------ discovery
    def find_blocks(self) -> tuple[str, list[nn.Module]]:
        for path in self.block_paths:
            ml = _get(self.model, path)
            if isinstance(ml, nn.ModuleList) and len(ml) > 0:
                return path, list(ml)
        # fall back: the longest ModuleList whose children are all of one class
        best: tuple[str, nn.ModuleList] | None = None
        for name, mod in self.model.named_modules():
            if isinstance(mod, nn.ModuleList) and len(mod) >= 2 and len({type(c) for c in mod}) == 1:
                if best is None or len(mod) > len(best[1]):
                    best = (name, mod)
        if best is None:
            raise RuntimeError(f"cannot find the decoder blocks of {type(self.model).__name__}: write an adapter for model_type={self.model_type!r} "
                               f"(run `python -m evals.activations.capture --dump-modules --model ...` and read the names)")
        self.notes.append(f"blocks found by searching ({best[0]}), not by a known path")
        return best[0], list(best[1])

    def find_layer_types(self) -> list[str]:
        lt = getattr(self.config, "layer_types", None)
        if lt and len(lt) == len(self.blocks):
            return [str(x) for x in lt]
        return ["attention"] * len(self.blocks)

    @property
    def root(self) -> nn.Module:
        """The module that holds the blocks (`model.model`, usually): the final norm lives beside them."""
        parent = self.root_path.rsplit(".", 1)[0] if "." in self.root_path else ""
        return _get(self.model, parent) if parent else self.model

    # ------------------------------------------------------------ sizes
    @property
    def n_layers(self) -> int:
        return len(self.blocks)

    @property
    def d_model(self) -> int:
        d = getattr(self.config, "hidden_size", None) or getattr(self.config, "d_model", None)
        if d is None:
            p = next(self.blocks[0].parameters())
            d = p.shape[-1]
        return int(d)

    @property
    def vocab_size(self) -> int:
        return int(getattr(self.config, "vocab_size", 0) or self.embedding().weight.shape[0])

    # ------------------------------------------------------------ the pieces
    def embedding(self) -> nn.Module:
        return self.model.get_input_embeddings()

    def unembedding(self) -> nn.Module | None:
        return self.model.get_output_embeddings()

    def final_norm(self) -> nn.Module | None:
        r = self.root
        for n in ("norm", "norm_f", "final_layernorm", "ln_f", "final_norm"):
            m = getattr(r, n, None)
            if isinstance(m, nn.Module):
                return m
        return None

    def attn_module(self, i: int) -> nn.Module | None:
        for n in self.attn_names:
            m = getattr(self.blocks[i], n, None)
            if isinstance(m, nn.Module):
                return m
        return None

    def mlp_module(self, i: int) -> nn.Module | None:
        for n in self.mlp_names:
            m = getattr(self.blocks[i], n, None)
            if isinstance(m, nn.Module):
                return m
        return None

    def n_experts(self) -> int:
        c = self.config
        for k in ("num_local_experts", "num_experts", "n_routed_experts"):
            v = getattr(c, k, None)
            if v:
                return int(v)
        return 0

    def top_k(self) -> int:
        c = self.config
        for k in ("num_experts_per_tok", "top_k", "moe_top_k"):
            v = getattr(c, k, None)
            if v:
                return int(v)
        return 0

    def router_module(self, i: int) -> nn.Module | None:
        """The module that picks the experts for block `i`, or None (a dense block)."""
        mlp = self.mlp_module(i)
        if mlp is None or not self.n_experts():
            return None
        for n in self.router_names:
            m = getattr(mlp, n, None)
            if isinstance(m, nn.Module):
                w = getattr(m, "weight", None)
                if w is None or (w.dim() == 2 and self.n_experts() in w.shape):
                    return m
        return None

    def is_moe(self) -> bool:
        return any(self.router_module(i) is not None for i in range(self.n_layers))

    def has_attention_matrix(self, i: int) -> bool:
        return self.layer_types[i] in ("attention", "full_attention", "sliding_attention") and self.attn_module(i) is not None

    # ------------------------------------------------------------ values
    def block_hidden(self, output: Any) -> torch.Tensor:
        """The residual stream [batch, tokens, d_model] from a block's output."""
        return tensor_of(output)

    def logits_from_hidden(self, h: torch.Tensor) -> torch.Tensor:
        """Final norm then unembedding, applied to residual-stream vectors (the 'logit lens')."""
        n, u = self.final_norm(), self.unembedding()
        if n is not None:
            h = n(h)
        return u(h) if u is not None else h @ self.embedding().weight.T

    def available_kinds(self) -> list[str]:
        out = ["resid_pre", "resid_post"]
        if any(self.attn_module(i) is not None for i in range(self.n_layers)) and "attn_out" in self.kinds:
            out.append("attn_out")
        if any(self.mlp_module(i) is not None for i in range(self.n_layers)) and "mlp_out" in self.kinds:
            out.append("mlp_out")
        if "mixer_out" in self.kinds:
            out.append("mixer_out")
        if any(self.has_attention_matrix(i) for i in range(self.n_layers)) and "attn_pattern" in self.kinds:
            out.append("attn_pattern")
        if self.is_moe() and "router" in self.kinds:
            out.append("router")
        return out

    def module_for(self, kind: str, i: int) -> tuple[nn.Module | None, str]:
        """(module, mode) to hook for `kind` at block `i`; mode is "input" (read the module's input) or "output"."""
        if kind == "resid_post":
            return self.blocks[i], "output"
        if kind == "resid_pre":
            return self.blocks[i], "input"
        if kind == "attn_out":
            return self.attn_module(i), "output"
        if kind == "mlp_out":
            return self.mlp_module(i), "output"
        if kind == "router":
            return self.router_module(i), "output"
        return None, "output"

    def describe(self) -> dict:
        return {"arch": self.arch, "model_type": self.model_type, "adapter": type(self).__name__, "n_layers": self.n_layers, "d_model": self.d_model, "vocab_size": self.vocab_size,
                "blocks_at": self.root_path, "layer_types": self.layer_types, "moe": self.is_moe(), "n_experts": self.n_experts(), "top_k": self.top_k(), "kinds": self.available_kinds(),
                "tested_on_real_model": self.tested, "known_architecture": self.known, "notes": list(self.notes)}


def loud_unknown(model: nn.Module, model_type: str) -> None:
    warnings.warn(
        "\n" + "!" * 78 + f"\nUNKNOWN ARCHITECTURE {model_type!r} ({type(model).__name__}): using the generic decoder-only adapter, which is a guess.\n"
        "It assumes blocks at model.layers (or the longest list of identical blocks), a final norm beside them, and attention/MLP parts named self_attn/mlp.\n"
        "Check the printed module summary and the capture log before trusting any number from this model.\n" + "!" * 78, stacklevel=3)
