"""Ablation: take something out of the inside of a model and see whether the choice moves.

Read READING.md ("Ablation"). Two kinds:

* **Projection ablation**: remove the part of the state that lies along a direction (at one layer, or after every layer), at every position. Control: the same
  removal along `n_random` random unit directions (the same number of dimensions removed).
* **Mean ablation**: replace one component's output (attention or MLP at one layer) with its average over a reference set of prompts. Control: the same ablation of the
  same kind of component at every OTHER layer.

An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and those prompts only.
NO EFFECT FOUND is not a claim that the thing is unneeded: the model may store the same information twice.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np
import torch

from . import access, verdicts
from .access import Edit
from .measure import Prompt, measure_set, random_unit


def project_out_fn(unit: torch.Tensor):
    u = unit / unit.norm()

    def fn(x):
        uu = u.to(x.dtype).to(x.device)
        return x - (x @ uu)[..., None] * uu
    return fn


def mean_state(model, ids_list: Sequence[Sequence[int]], site: str, layer: int, mode: str = "global") -> torch.Tensor | list[torch.Tensor]:
    """Average of a component's output over reference prompts. mode="global": one vector (mean over prompts and positions). mode="position": one vector per position
    (mean over prompts; prompts must have the same length)."""
    outs = []
    for ids in ids_list:
        _, c = access.forward(model, ids, record=[(site, layer)])
        outs.append(c[(site, layer)][0].float())
    if mode == "global":
        return torch.cat(outs).mean(0)
    if len({o.shape[0] for o in outs}) != 1:
        raise ValueError("mode='position' needs reference prompts of the same length; use mode='global'")
    return torch.stack(outs).mean(0)


def mean_ablation_edit(mean: torch.Tensor, site: str, layer: int, positions: Sequence[int] | None = None) -> Edit:
    """Replace the component's output with `mean` ([d] for one vector everywhere, [T, d] for one vector per prompt position; positions past T get the average of the T)."""
    def fn(x):
        m = mean.to(x.dtype).to(x.device)
        if m.dim() == 1:
            rep = m.expand_as(x)
        else:
            T = x.shape[1]
            rep = torch.empty_like(x)
            k = min(T, m.shape[0])
            rep[:, :k] = m[:k]
            if T > k:
                rep[:, k:] = m.mean(0)
        return rep
    return Edit(site, layer, access.at_positions(fn, positions))


def zero_ablation_edit(site: str, layer: int, positions: Sequence[int] | None = None) -> Edit:
    return Edit(site, layer, access.at_positions(lambda x: torch.zeros_like(x), positions))


@dataclass
class Ablation:
    kind: str
    what: str
    primary: str
    base: dict[str, np.ndarray]
    effect: dict[str, np.ndarray]                    # measure -> per-prompt effect
    control_effects: list[dict[str, np.ndarray]]
    control_names: list[str]
    kl: float
    control_kl: list[float]
    verdict: dict
    n_prompts: int
    limits: str = ("An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and these "
                   "prompts only. NO EFFECT FOUND is not a claim that the thing is unneeded: the choice may be stored twice.")

    def table(self, measure: str | None = None) -> str:
        m = measure or self.primary
        e = verdicts.bootstrap_mean_ci(self.effect[m])
        lines = [f"Ablation ({self.kind}): {self.what}; {self.n_prompts} prompts; effect = change in {m}.",
                 f"ablated: {e[0]:+.3f} [{e[1]:+.3f}, {e[2]:+.3f}]  (breakage KL {self.kl:.2f} nats)"]
        for n, c, k in zip(self.control_names, self.control_effects, self.control_kl):
            lines.append(f"control {n}: {float(np.mean(c[m])):+.3f}  (KL {k:.2f})")
        v = self.verdict
        lines.append(f"Reading: {v['verdict']}" + (f" (size {v['ratio_to_controls']:.1f} times the controls')" if "ratio_to_controls" in v else ""))
        lines.append(self.limits)
        return "\n".join(lines)


def _run(model, prompts, edits_fn, base, base_cache):
    ed = measure_set(model, prompts, edits_fn, with_kl=True, base_cache=base_cache)
    return {k: ed[k] - base[k] for k in ed if k != "kl"}, float(np.mean(ed["kl"]))


def ablate_direction(model, prompts: Sequence[Prompt], unit: torch.Tensor, *, layers: Sequence[int] | str = "all", site: str = "resid_post", positions: Sequence[int] | None = None,
                     n_random: int = 8, seed: int = 0, primary: str = "p_target") -> Ablation:
    """Project `unit` out at every layer ("all") or the listed layers, at every position (or the given ones); compare with n_random random unit directions."""
    nl = access.n_layers(model)
    ls = list(range(nl)) if layers == "all" else list(layers)
    dev = access.model_device(model)
    unit = (unit / unit.norm()).to(dev)
    rng = np.random.default_rng(seed)
    cache: dict = {}
    base = measure_set(model, prompts, lambda p: [], with_kl=True, base_cache=cache)

    def edits_for(u):
        return lambda p: [Edit(site, l, access.at_positions(project_out_fn(u), positions)) for l in ls]
    eff, kl = _run(model, prompts, edits_for(unit), base, cache)
    ctrl, ckl, names = [], [], []
    for i in range(n_random):
        r = random_unit(unit.shape[0], rng, device=dev)
        e, k = _run(model, prompts, edits_for(r), base, cache)
        ctrl.append(e)
        ckl.append(k)
        names.append(f"random direction {i}")
    v = verdicts.ablation_verdict(eff[primary], [c[primary] for c in ctrl], breakage_kl=kl, seed=seed)
    return Ablation("projection", f"direction removed at layers {ls if layers != 'all' else 'all'} ({site})", primary, base, eff, ctrl, names, kl, ckl, v, len(prompts))


def ablate_component_mean(model, prompts: Sequence[Prompt], reference_ids: Sequence[Sequence[int]], site: str, layer: int, *, mode: str = "global", primary: str = "p_target",
                          seed: int = 0, controls: Sequence[int] | None = None) -> Ablation:
    """Replace the output of (site, layer) with its average over reference prompts; control: the same for the same site at every other layer (or those in `controls`)."""
    if site not in ("attn_out", "mlp_out", "resid_post"):
        raise ValueError("site must be attn_out, mlp_out or resid_post")
    nl = access.n_layers(model)
    cache: dict = {}
    base = measure_set(model, prompts, lambda p: [], with_kl=True, base_cache=cache)

    def run_layer(l):
        mean = mean_state(model, reference_ids, site, l, mode)
        return _run(model, prompts, lambda p: [mean_ablation_edit(mean, site, l)], base, cache)
    eff, kl = run_layer(layer)
    others = [l for l in (range(nl) if controls is None else controls) if l != layer]
    ctrl, ckl = [], []
    for l in others:
        e, k = run_layer(l)
        ctrl.append(e)
        ckl.append(k)
    v = verdicts.ablation_verdict(eff[primary], [c[primary] for c in ctrl], breakage_kl=kl, seed=seed)
    return Ablation("mean ablation", f"{site} at layer {layer} replaced by its {mode} mean", primary, base, eff, ctrl, [f"{site} at layer {l}" for l in others], kl, ckl, v, len(prompts))
