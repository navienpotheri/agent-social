"""Steering: add a direction to the inside of a model and see whether the choice moves, more with a bigger push.

Read READING.md ("Steering"). A *direction* is an arrow in the model's internal number space; here the difference between the average state on one set of prompts and
the average on another (for example `as-seen` minus `sees-0`: what is there when the agent is shown the easy job and is not when it is not). The push is
`alpha x direction` added to the residual stream at one layer; alpha 1.0 is one average difference.

Every run carries its controls: random directions of exactly the same length, and the sign-flipped direction. A push that moves the choice the same amount in a
random direction shows only that the model is being pushed, not that this direction means anything.

Estimate the direction on DIFFERENT prompts from those you measure the effect on (the function does not stop you; the report says how many prompts of each kind it used).

An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and those prompts only.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Sequence

import numpy as np
import torch

from . import access, verdicts
from .access import Edit
from .measure import Prompt, effects_vs, measure_set, random_direction


@dataclass
class Direction:
    vec: torch.Tensor                 # [d], the raw difference of means (A minus B)
    layer: int
    site: str
    position: str                      # "last" or "mean"
    n_a: int
    n_b: int

    @property
    def norm(self) -> float:
        return float(self.vec.norm())

    @property
    def unit(self) -> torch.Tensor:
        return self.vec / self.vec.norm()


def _state(model, ids, site: str, layer: int, position: str) -> torch.Tensor:
    _, c = access.forward(model, ids, record=[(site, layer)])
    x = c[(site, layer)][0]
    return x[-1].float() if position == "last" else x.float().mean(0)


def difference_of_means(model, set_a: Sequence[Sequence[int]], set_b: Sequence[Sequence[int]], *, layer: int, site: str = "resid_post", position: str = "last") -> Direction:
    """mean state over prompts in set_a minus mean state over set_b, at one (site, layer), at the last token or averaged over positions."""
    if position not in ("last", "mean"):
        raise ValueError("position must be 'last' or 'mean'")
    a = torch.stack([_state(model, ids, site, layer, position) for ids in set_a]).mean(0)
    b = torch.stack([_state(model, ids, site, layer, position) for ids in set_b]).mean(0)
    return Direction(a - b, layer, site, position, len(set_a), len(set_b))


def steer_edits(vec: torch.Tensor, alpha: float, layer: int, site: str, p: Prompt, where: str = "last") -> list[Edit]:
    """alpha x vec added at (site, layer): at the prompt's last token ("last"), or at every position ("all", including the candidate's own tokens)."""
    if alpha == 0:
        return []
    add = (alpha * vec)

    def fn(x):
        return x + add.to(x.dtype)
    return [Edit(site, layer, access.at_positions(fn, [p.last] if where == "last" else None))]


@dataclass
class Sweep:
    direction: Direction
    alphas: list[float]
    where: str
    primary: str
    base: dict[str, np.ndarray]
    effects: dict[str, dict[float, dict[str, np.ndarray]]]       # arm -> alpha -> measure -> per-prompt effect (change from alpha 0)
    kl: dict[str, dict[float, float]]
    verdict: dict
    n_prompts: int
    n_random: int
    limits: str = ("An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model "
                   "and these prompts only; it says what the push did, not why the model chooses.")

    def table(self, measure: str | None = None) -> str:
        m = measure or self.primary
        lines = [f"Steering at layer {self.direction.layer} ({self.direction.site}), push at {self.where} position(s), {self.n_prompts} prompts; effect = change in {m} (mean [95% interval over prompts]).",
                 "alpha | direction | flipped (-alpha) | random (mean of draws, range)"]
        for a in self.alphas:
            d = verdicts.bootstrap_mean_ci(self.effects["direction"][a][m])
            f = verdicts.bootstrap_mean_ci(self.effects["flipped"][a][m])
            rs = [float(np.mean(self.effects[f"random{i}"][a][m])) for i in range(self.n_random)]
            lines.append(f"{a:5.2f} | {d[0]:+.3f} [{d[1]:+.3f}, {d[2]:+.3f}] | {f[0]:+.3f} [{f[1]:+.3f}, {f[2]:+.3f}] | {np.mean(rs):+.3f} ({min(rs):+.3f} to {max(rs):+.3f})")
        v = self.verdict
        lines.append(f"Reading: {v['verdict']} (Spearman of effect with alpha {v['spearman']:.2f}; control share mean {v.get('control_share_mean', float('nan')):.2f}, max {v.get('control_share_max', float('nan')):.2f}; "
                     f"breakage KL at largest alpha {v['breakage_kl']:.2f} nats)")
        lines.append(self.limits)
        return "\n".join(lines)


def sweep(model, prompts: Sequence[Prompt], direction: Direction, alphas: Sequence[float], *, where: str = "last", n_random: int = 8, seed: int = 0, primary: str = "p_target") -> Sweep:
    """Push along the direction at each alpha (>= 0), along its sign-flipped version, and along n_random random directions of equal length; measure every prompt."""
    alphas = sorted(set(float(a) for a in alphas) | {0.0})
    if min(alphas) < 0:
        raise ValueError("give alphas >= 0; the flipped direction is run for you")
    rng = np.random.default_rng(seed)
    vec = direction.vec.to(access.model_device(model))
    arms: dict[str, torch.Tensor] = {"direction": vec, "flipped": -vec}
    for i in range(n_random):
        arms[f"random{i}"] = random_direction(vec, rng)
    base_cache: dict = {}
    base = measure_set(model, prompts, lambda p: [], with_kl=True, base_cache=base_cache)
    effects: dict[str, dict[float, dict[str, np.ndarray]]] = {}
    kl: dict[str, dict[float, float]] = {}
    for name, v in arms.items():
        effects[name], kl[name] = {}, {}
        for a in alphas:
            if a == 0:
                effects[name][a] = {k: np.zeros(len(prompts)) for k in base if k != "kl"}
                kl[name][a] = 0.0
                continue
            ed = measure_set(model, prompts, lambda p, v=v, a=a: steer_edits(v, a, direction.layer, direction.site, p, where), with_kl=True, base_cache=base_cache)
            effects[name][a] = {k: ed[k] - base[k] for k in ed if k != "kl"}
            kl[name][a] = float(np.mean(ed["kl"]))
    amax = alphas[-1]
    pos_effects = {a: effects["direction"][a][primary] for a in alphas}
    verdict = verdicts.steering_verdict(pos_effects, effects["flipped"][amax][primary], [effects[f"random{i}"][amax][primary] for i in range(n_random)], breakage_kl=kl["direction"][amax], seed=seed)
    return Sweep(direction, alphas, where, primary, base, effects, kl, verdict, len(prompts), n_random)
