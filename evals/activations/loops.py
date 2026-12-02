"""Loop passes: tagging every block call with the order it ran in.

A *looped* model runs some of its blocks more than once in a single forward pass (Inkling-2-Mini's middle blocks run several times). A tool that stores "the output
of block 7" would then keep only the last pass or mix the passes up. So every block call is numbered in the order it happens during the forward pass: the number is
the block's **virtual layer**. In an ordinary model virtual layer i is block i. In a looped model with blocks [0, 1, 2, 3] run as 0, 1, 2, 1, 2, 1, 2, 3 the virtual
layers are 0..7, and the table says which block each is and which pass (0, 1, 2...) of that block it is.

This is the idea of the per-module call counter in the first replay prototype (`replay.py`, `HookBook`), moved to one counter over all blocks.
Tested on a fake looped model and on ordinary models (where the table is the identity). Not tested on the real Inkling model.
"""
from __future__ import annotations

from typing import Any

import torch


class ExecutionTracker:
    """Numbers every call of every block during a forward pass. Install once; call `begin()` before each forward pass."""

    def __init__(self, blocks: list[torch.nn.Module]):
        self.blocks = blocks
        self.current = -1
        self.schedule: list[int] = []          # block index of each virtual layer, in the order they ran
        self._handles: list[Any] = []

    def install(self) -> "ExecutionTracker":
        for b, blk in enumerate(self.blocks):
            self._handles.append(blk.register_forward_pre_hook(self._make(b)))
        return self

    def _make(self, b: int):
        def pre(module, args):
            self.current += 1
            self.schedule.append(b)
        return pre

    def begin(self) -> None:
        self.current = -1
        self.schedule = []

    def remove(self) -> None:
        for h in self._handles:
            h.remove()
        self._handles = []


def virtual_table(schedule: list[int]) -> list[dict]:
    """[{layer: virtual layer, block: block index, pass: how many times this block has run before (0 for the first)}]."""
    seen: dict[int, int] = {}
    out = []
    for v, b in enumerate(schedule):
        p = seen.get(b, 0)
        seen[b] = p + 1
        out.append({"layer": v, "block": b, "pass": p})
    return out


def is_looped(schedule: list[int]) -> bool:
    return len(set(schedule)) != len(schedule)


def probe_schedule(model: torch.nn.Module, blocks: list[torch.nn.Module], input_ids: torch.Tensor) -> list[int]:
    """Run a short forward pass and return which block ran at each virtual layer."""
    tr = ExecutionTracker(blocks).install()
    try:
        tr.begin()
        with torch.no_grad():
            model(input_ids=input_ids[:, :8], use_cache=False)
        return list(tr.schedule)
    finally:
        tr.remove()


def parse_layers(spec: str, n: int) -> list[int]:
    """`all`, `every:N` (0, N, 2N, ... and the last), or a list such as `0,5,10-20,-1` (negative counts from the end) -> sorted unique layer numbers below n."""
    spec = spec.strip()
    if spec in ("all", "*"):
        return list(range(n))
    if spec.startswith("every:"):
        k = max(1, int(spec.split(":", 1)[1]))
        return sorted(set(list(range(0, n, k)) + [n - 1]))
    out: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part[1:]:
            a, b = part.split("-", 1) if not part.startswith("-") else (part, None)
            if b is not None:
                lo, hi = int(a), int(b)
                out.update(range(lo, hi + 1))
                continue
        i = int(part)
        out.add(i + n if i < 0 else i)
    bad = [i for i in out if not 0 <= i < n]
    if bad:
        raise ValueError(f"layers {sorted(bad)} are outside 0..{n - 1}")
    return sorted(out)
