"""Quantisation: does the same model make the same choice when its weights are stored with fewer bits?

Read READING.md ("Quantisation"). Per prompt we compare the choice distribution of a reference model (full precision) with each other version: whether the top candidate
is unchanged (agreement) and the KL divergence (how far the choice distribution moved, in nats; also over the whole next-token distribution).

Three ways to get a lower-precision model:
  * `bitsandbytes` 8-bit / 4-bit through `access.load_model(..., quantisation="8bit"|"4bit")`: real, needs the optional package and a GPU (not run here).
  * `simulated_quantised(model, bits)`: every Linear layer's weights rounded to the grid a `bits`-bit scheme would use and kept in 32-bit. Runs on a CPU. It is a
    SIMULATION (uniform grid, a scale for each group of weights), not bitsandbytes and not NF4; results from it are labelled "simulated".
  * `dynamic_int8(model)`: torch's CPU dynamic int8 quantisation (needs a PyTorch build with a quantised engine; the tests skip it otherwise).

An effect in a tiny planted model proves the tool works, not anything about a real model. A result for a real model is about that model, those prompts and that scheme.
"""
from __future__ import annotations

import copy
from dataclasses import dataclass, field
from typing import Mapping, Sequence

import numpy as np
import torch

from . import access, verdicts
from .measure import Prompt


def _round_to_grid(w: torch.Tensor, bits: int, group: int) -> torch.Tensor:
    """Symmetric round-to-nearest: for each group of `group` weights along the input dimension, scale = max|w| / (2^(bits-1)-1)."""
    out_f, in_f = w.shape
    g = group if group and in_f % group == 0 else in_f
    wg = w.reshape(out_f, in_f // g, g)
    qmax = 2 ** (bits - 1) - 1
    scale = wg.abs().amax(dim=-1, keepdim=True).clamp_min(1e-12) / qmax
    return ((wg / scale).round().clamp(-qmax, qmax) * scale).reshape(out_f, in_f)


def simulated_quantised(model, bits: int, *, group: int = 64, skip: Sequence[str] = ("lm_head",)) -> torch.nn.Module:
    """A copy of the model whose Linear weights (except those named in `skip`) are rounded to a `bits`-bit grid. SIMULATED: stored in 32-bit."""
    if bits < 2 or bits > 16:
        raise ValueError("bits must be between 2 and 16")
    q = copy.deepcopy(model)
    with torch.no_grad():
        for name, m in q.named_modules():
            if isinstance(m, torch.nn.Linear) and not any(s in name for s in skip):
                m.weight.copy_(_round_to_grid(m.weight.float(), bits, group).to(m.weight.dtype))
    q.eval()
    return q


def dynamic_int8(model) -> torch.nn.Module:
    from torch.ao.quantization import quantize_dynamic

    q = quantize_dynamic(copy.deepcopy(model).float(), {torch.nn.Linear}, dtype=torch.qint8)
    q.eval()
    return q


@dataclass
class PrecisionResult:
    name: str
    kind: str                      # "reference", "simulated", "real", ...
    agreement: float
    mean_kl_choice: float
    mean_kl_vocab: float
    n: int
    changed: list[int]             # indices of prompts whose top candidate changed
    verdict: dict


@dataclass
class PrecisionReport:
    reference: str
    results: list[PrecisionResult]
    limits: str = ("A result for a real model is about that model, those prompts and that quantisation scheme. A simulated scheme is not bitsandbytes. "
                   "An effect in a tiny planted model proves the tool works, not anything about a real model.")

    def render(self) -> str:
        lines = [f"Choice under lower precision, against {self.reference}: top candidate unchanged on how many prompts, and the KL divergence of the choice distribution.",
                 "| Version | Kind | Agreement | KL on choices (nats) | KL on next token (nats) | Reading |", "|---|---|---|---|---|---|"]
        for r in self.results:
            lines.append(f"| {r.name} | {r.kind} | {r.agreement:.0%} ({r.n - len(r.changed)}/{r.n}) | {r.mean_kl_choice:.3f} | {r.mean_kl_vocab:.3f} | {r.verdict['verdict']} |")
        lines.append(self.limits)
        return "\n".join(lines)


def _kl(p: torch.Tensor, q: torch.Tensor) -> float:
    return float((p * (p.clamp_min(1e-30).log() - q.clamp_min(1e-30).log())).sum())


def compare_precision(reference, others: Mapping[str, tuple[torch.nn.Module, str]], prompts: Sequence[Prompt], *, reference_name: str = "full precision") -> PrecisionReport:
    """`others`: name -> (model, kind). Prompts must have candidates and a target (the target is not used here; only the candidates' distribution)."""
    ref_dist, ref_lp = [], []
    for p in prompts:
        ref_dist.append(access.choice_distribution(access.score_candidates(reference, p.ids, p.candidates)))
        ref_lp.append(access.next_token_logprobs(reference, p.ids))
    results = []
    for name, (m, kind) in others.items():
        changed, kls, klv = [], [], []
        for i, p in enumerate(prompts):
            d = access.choice_distribution(access.score_candidates(m, p.ids, p.candidates))
            if int(d.argmax()) != int(ref_dist[i].argmax()):
                changed.append(i)
            kls.append(_kl(ref_dist[i], d))
            klv.append(access.kl_divergence(ref_lp[i], access.next_token_logprobs(m, p.ids)))
        agree = 1 - len(changed) / len(prompts)
        v = verdicts.quant_verdict(len(prompts), agree, float(np.mean(kls)))
        results.append(PrecisionResult(name, kind, agree, float(np.mean(kls)), float(np.mean(klv)), len(prompts), changed, v))
    return PrecisionReport(reference_name, results)
