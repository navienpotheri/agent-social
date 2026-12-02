"""Inkling-2-Mini (Thinking Machines): a looped mixture-of-experts model whose middle blocks run several times in one forward pass.

UNTESTED ON THE REAL MODEL. This file was written without access to its code or weights: it assumes the blocks are found by the generic search (the longest list of
identical blocks) and that routers sit at `mlp.gate` or `mlp.router`. Run `python -m evals.activations.capture --dump-modules --model thinkingmachines/Inkling-2-Mini`
on the pod first and fix `block_paths` / `router_names` below from the printed names.

Loop passes need no knowledge of the schedule: `loops.ExecutionTracker` counts every block call in a forward pass, so a block that runs three times appears as three
"virtual layers", numbered in the order they ran (the same idea as the per-module call counter in the first replay prototype, `replay.py` in the open-forum
worktree). A short probe forward pass at the start of capture records which block ran at each virtual layer, and the store's manifest keeps that table.
"""
from __future__ import annotations

from .base import ModelAdapter


class InklingAdapter(ModelAdapter):
    arch = "inkling-2 (looped mixture of experts)"
    model_types = ("inkling", "inkling2", "inkling_2", "inkling-2")
    tested = False
    router_names = ("router", "gate")

    def __init__(self, model):
        super().__init__(model)
        self.notes.append("UNTESTED on the real model: module names are guesses; run --dump-modules on the pod and adjust. Loop passes are found by counting block calls (loops.py), tested only on a fake looped model")
