"""What is measured when the inside of a model is changed (shared by steering and ablation). See READING.md.

A `Prompt` is one prompt (token ids), the candidates scored on it (each "begin an offer on job X", as token ids), and which candidate is the *target* (the job the study
asks about, usually the easy one). Optionally it carries `actions`: candidates for the model's FIRST move (an offer, a look at the board, ...) with the indices
that count as "offer at once", to measure the offer-at-once rate.

Measures, per prompt:
  p_target     probability of the target in the choice distribution (the candidates' probabilities adjusted to sum to 1)
  top_target   1 if the target is the most likely candidate, else 0
  p_offer      share of the first-move distribution on the offer candidates (only when `actions` is given)
  kl           KL divergence, in nats, between the model's next-token distribution without the change and with it (the breakage number: large = the model is damaged)
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Sequence

import numpy as np
import torch

from . import access, verdicts
from .access import Edit


@dataclass
class Prompt:
    ids: list[int]
    candidates: list[list[int]]
    target: int
    actions: list[list[int]] | None = None
    offer_idx: list[int] | None = None
    name: str = ""

    @property
    def last(self) -> int:
        return len(self.ids) - 1


MEASURES = ("p_target", "top_target", "p_offer", "kl")


def measure_prompt(model, p: Prompt, edits: Sequence[Edit] = (), base_logp: torch.Tensor | None = None) -> dict[str, float]:
    sc = access.score_candidates(model, p.ids, p.candidates, edits)
    dist = access.choice_distribution(sc)
    out = {"p_target": float(dist[p.target]), "top_target": float(int(dist.argmax()) == p.target)}
    if p.actions is not None and p.offer_idx:
        a = access.choice_distribution(access.score_candidates(model, p.ids, p.actions, edits))
        out["p_offer"] = float(a[list(p.offer_idx)].sum())
    if base_logp is not None:
        out["kl"] = access.kl_divergence(base_logp, access.next_token_logprobs(model, p.ids, edits))
    return out


def measure_set(model, prompts: Sequence[Prompt], make_edits, *, with_kl: bool = True, base_cache: dict | None = None) -> dict[str, np.ndarray]:
    """Measures for every prompt under the edits returned by make_edits(prompt) (a list of Edit, possibly empty). Returns {measure: array over prompts}."""
    rows = []
    for i, p in enumerate(prompts):
        base = None
        if with_kl:
            if base_cache is not None and i in base_cache:
                base = base_cache[i]
            else:
                base = access.next_token_logprobs(model, p.ids)
                if base_cache is not None:
                    base_cache[i] = base
        rows.append(measure_prompt(model, p, make_edits(p), base))
    keys = rows[0].keys()
    return {k: np.array([r[k] for r in rows]) for k in keys}


def effects_vs(base: dict[str, np.ndarray], edited: dict[str, np.ndarray], key: str = "p_target") -> np.ndarray:
    """Per-prompt effect = measure after the change minus measure before it."""
    return edited[key] - base[key]


def random_direction(vec: torch.Tensor, rng: np.random.Generator) -> torch.Tensor:
    """A random direction of exactly the same length (Euclidean norm) as vec."""
    r = torch.tensor(rng.standard_normal(vec.shape[0]), dtype=vec.dtype, device=vec.device)
    return r / r.norm() * vec.norm()


def random_unit(d: int, rng: np.random.Generator, device=None, dtype=torch.float32) -> torch.Tensor:
    r = torch.tensor(rng.standard_normal(d), dtype=dtype, device=device)
    return r / r.norm()
