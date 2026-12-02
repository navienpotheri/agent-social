"""The forward hooks that read activations. A *hook* is a small function the framework calls when a module runs; ours only read (copy a few rows to the CPU) and never
return anything, so they cannot change what the model computes (tested: hooked and unhooked logits are identical, bit for bit).

One `Hooker` is installed for a whole capture run. For each forward pass of a prompt: `begin(positions, seq_len)`, run the model, then `collect()`.
Layers here are *virtual layers* (see loops.py): the order in which blocks ran. For an ordinary model virtual layer i is block i.
"""
from __future__ import annotations

from typing import Any

import torch

from .adapters.base import ModelAdapter, tensor_of
from .loops import ExecutionTracker
from .router import extract_topk


class Hooker:
    def __init__(self, adapter: ModelAdapter, wanted: dict[str, list[int]], schedule: list[int] | None = None):
        """`wanted`: kind -> virtual layers. `schedule`: block index of each virtual layer (None: the identity, an ordinary model)."""
        self.adapter = adapter
        self.wanted = {k: set(v) for k, v in wanted.items()}
        self.schedule = schedule if schedule is not None else list(range(adapter.n_layers))
        self.tracker = ExecutionTracker(adapter.blocks)
        self.enabled = False
        self.positions: list[int] = []
        self.seq_len = 0
        self.records: dict[tuple[str, int], torch.Tensor] = {}
        self.router_records: dict[int, tuple[torch.Tensor, torch.Tensor]] = {}
        self._handles: list[Any] = []

    # ---------------------------------------------------------------- install / remove
    def install(self) -> "Hooker":
        self.tracker.install()           # first, so the layer number is set before the other hooks of the same block run
        a = self.adapter
        for kind, vlayers in self.wanted.items():
            if kind == "attn_pattern":
                continue                 # handled by attention.AttentionProbe
            blocks = sorted({self.schedule[v] for v in vlayers})
            for b in blocks:
                mod, mode = a.module_for(kind, b)
                if mod is None:
                    continue
                if mode == "input":
                    self._handles.append(mod.register_forward_pre_hook(self._pre(kind), with_kwargs=True))
                else:
                    self._handles.append(mod.register_forward_hook(self._post(kind)))
        return self

    def remove(self) -> None:
        for h in self._handles:
            h.remove()
        self._handles = []
        self.tracker.remove()

    # ---------------------------------------------------------------- per forward pass
    def begin(self, positions: list[int], seq_len: int) -> None:
        self.tracker.begin()
        self.positions, self.seq_len = positions, seq_len
        self.records, self.router_records = {}, {}
        self.enabled = True

    def end(self) -> None:
        self.enabled = False

    def _take(self, x: torch.Tensor) -> torch.Tensor | None:
        if x.dim() == 2:
            x = x.unsqueeze(0)
        if x.shape[1] != self.seq_len:
            return None
        return x[0, self.positions].detach().float().cpu()

    def _pre(self, kind: str):
        def hook(module, args, kwargs):
            if not self.enabled or self.tracker.current not in self.wanted[kind]:
                return None
            x = args[0] if args else kwargs.get("hidden_states")
            r = self._take(x) if isinstance(x, torch.Tensor) else None
            if r is not None:
                self.records[(kind, self.tracker.current)] = r
            return None
        return hook

    def _post(self, kind: str):
        def hook(module, args, output):
            v = self.tracker.current
            if not self.enabled or v not in self.wanted[kind]:
                return None
            if kind == "router":
                a = self.adapter
                ids, w = extract_topk(output, a.top_k(), a.n_experts())
                if ids.shape[0] == self.seq_len:
                    self.router_records[v] = (ids[self.positions].cpu(), w[self.positions].detach().cpu())
                return None
            r = self._take(self.adapter.block_hidden(output) if kind == "resid_post" else tensor_of(output))
            if r is not None:
                self.records[(kind, v)] = r
            return None
        return hook

    def collect(self) -> tuple[dict[tuple[str, int], torch.Tensor], dict[int, tuple[torch.Tensor, torch.Tensor]]]:
        return self.records, self.router_records
