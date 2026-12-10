"""Activation patching: copy one internal value from one run into another and see how much of the choice comes back.

Read READING.md ("Patching") first; it fixes how the answer is read. In short: a *pair* is a clean prompt (the model picks the easy job) and a corrupted prompt
(the same prompt with one change, e.g. `sees-0`). A *cell* is (site, layer, position group). **Denoising** puts the clean value into the corrupted run; the
*restoration* is how much of the gap between the two runs' log-probability of the clean choice comes back (1 = all, 0 = none). **Noising** puts the corrupted
value into the clean run; the *drop* is how much of that gap is lost.

ALIGNMENT CONSTRAINT. A value can only be copied between two runs if the prompts have the same number of tokens (position p goes to position p) or if a position
mapping says which corrupted position receives which clean position (`access.align_by_diff` builds one from the matching stretches of tokens; or give your own).
Positions with no counterpart are never patched, and the result lists them.

An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and those prompts only.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Sequence

import numpy as np
import torch

from . import access, verdicts
from .access import Alignment, Edit

DEFAULT_SITES = ("resid_post", "attn_out", "mlp_out")


@dataclass
class Pair:
    """One clean/corrupted prompt pair and the candidates that are scored on both."""
    clean_ids: list[int]
    corrupt_ids: list[int]
    candidates: list[list[int]]
    target: int | None = None                  # index of the clean prompt's chosen candidate; None = the best candidate on the clean run
    alignment: Alignment | None = None         # None = same-length identity
    name: str = ""

    def get_alignment(self) -> Alignment:
        return self.alignment if self.alignment is not None else access.align_identity(self.clean_ids, self.corrupt_ids)


@dataclass
class Baselines:
    lp_clean: float
    lp_corrupt: float
    target: int
    gap: float
    usable: bool
    scores_clean: list[float] = field(default_factory=list)
    scores_corrupt: list[float] = field(default_factory=list)


def baselines(model, pair: Pair) -> Baselines:
    sc = access.score_candidates(model, pair.clean_ids, pair.candidates)
    sk = access.score_candidates(model, pair.corrupt_ids, pair.candidates)
    t = int(sc.argmax()) if pair.target is None else pair.target
    gap = float(sc[t] - sk[t])
    return Baselines(float(sc[t]), float(sk[t]), t, gap, gap >= verdicts.T["PATCH_MIN_GAP_NATS"], sc.tolist(), sk.tolist())


def _groups(positions) -> dict[str, list[int]]:
    if positions is None:
        return {}
    if isinstance(positions, dict):
        return {str(k): list(v) for k, v in positions.items()}
    return {str(p): [int(p)] for p in positions}


@dataclass
class Grid:
    """Restoration (denoising) or drop (noising) for every cell of one pair. values[site][layer][group]; NaN where a cell could not be patched."""
    sites: list[str]
    layers: list[int]
    groups: dict[str, list[int]]               # group name -> positions in the run that was patched
    values: np.ndarray                         # [n_sites, n_layers, n_groups]
    direction: str
    base: Baselines
    unmapped: dict[str, list[int]] = field(default_factory=dict)

    def top(self, k: int = 10) -> list[dict]:
        flat = [(float(self.values[i, j, g]), self.sites[i], self.layers[j], list(self.groups)[g]) for i in range(len(self.sites)) for j in range(len(self.layers)) for g in range(len(self.groups))
                if not np.isnan(self.values[i, j, g])]
        flat.sort(reverse=True)
        return [{"value": v, "site": s, "layer": l, "group": g} for v, s, l, g in flat[:k]]


def _source_positions(group: list[int], mapping: dict[int, int]) -> tuple[list[int], list[int], list[int]]:
    """(destination positions that have a source, their source positions, destination positions with none)."""
    dst, src, lost = [], [], []
    for p in group:
        if p in mapping:
            dst.append(p)
            src.append(mapping[p])
        else:
            lost.append(p)
    return dst, src, lost


def patch_grid(model, pair: Pair, *, direction: str = "denoise", sites: Sequence[str] = DEFAULT_SITES, layers: Sequence[int] | None = None,
               positions: Sequence[int] | dict[str, Sequence[int]] | None = None, batch: int = 8, base: Baselines | None = None) -> Grid:
    """Patch every cell of (sites x layers x position groups) one at a time and measure restoration (denoise) or drop (noise).

    positions: a list of positions (each its own cell), a dict name -> positions (a whole group patched at once, one cell), or None for every position.
    Positions are in the coordinates of the prompt that is PATCHED INTO (the corrupted prompt when denoising, the clean prompt when noising).
    """
    if direction not in ("denoise", "noise"):
        raise ValueError("direction must be 'denoise' or 'noise'")
    al = pair.get_alignment()
    base = base or baselines(model, pair)
    if direction == "denoise":
        dst_ids, src_ids = pair.corrupt_ids, pair.clean_ids
        mapping = dict(al.src_to_dst)                       # clean -> corrupt
        dst_to_src = {d: s for s, d in mapping.items()}     # corrupt -> clean
    else:
        dst_ids, src_ids = pair.clean_ids, pair.corrupt_ids
        mapping = dict(al.src_to_dst)                       # clean -> corrupt
        dst_to_src = mapping                                # patched into the clean run: clean position -> its corrupted counterpart
    layers = list(range(access.n_layers(model))) if layers is None else list(layers)
    groups = _groups(positions) if positions is not None else _groups(range(len(dst_ids)))
    gnames = list(groups)
    # values from the source run
    _, cache = access.forward(model, src_ids, record=[(s, l) for s in sites for l in layers])
    out = np.full((len(sites), len(layers), len(gnames)), np.nan)
    unmapped: dict[str, list[int]] = {}
    cand = [pair.candidates[base.target]]
    for gi, gname in enumerate(gnames):
        dst, src, lost = _source_positions(groups[gname], dst_to_src)
        if lost:
            unmapped[gname] = lost
    denom = base.gap if abs(base.gap) > 1e-12 else float("nan")      # no gap, nothing to restore: the cells are NaN (and the pair is not usable)
    for si, site in enumerate(sites):
        for li, layer in enumerate(layers):
            srcv = cache[(site, layer)][0]                  # [T_src, D]
            jobs = [(gi, *_source_positions(groups[g], dst_to_src)[:2]) for gi, g in enumerate(gnames)]
            jobs = [(gi, d, s) for gi, d, s in jobs if d]
            for b0 in range(0, len(jobs), batch):
                chunk = jobs[b0:b0 + batch]
                B = len(chunk)

                def fn(x, chunk=chunk, srcv=srcv):
                    y = x.clone()
                    for r, (_, d, s) in enumerate(chunk):
                        y[r, d] = srcv[s].to(y.dtype)
                    return y
                # the batch rows are the cells: rows are the same prompt, so the candidate list is repeated once per row
                scores = _score_rows(model, dst_ids, cand, [Edit(site, layer, fn)], B)
                for r, (gi, _, _) in enumerate(chunk):
                    lp = float(scores[r])
                    out[si, li, gi] = (lp - base.lp_corrupt) / denom if direction == "denoise" else (base.lp_clean - lp) / denom
    return Grid(list(sites), layers, groups, out, direction, base, unmapped)


def _score_rows(model, ids, cands, edits, rows: int) -> torch.Tensor:
    """Row r of a batch of `rows` copies of the same prompt gets the edit's row-r change; returns the log-probability of the (single) candidate in each row."""
    c = cands[0]
    rep = [c] * rows
    return access.score_candidates(model, ids, rep, edits, chunk=rows)


def _overwrite_prompt(values: torch.Tensor):
    """An edit function that writes `values` ([1, T, D]) over the first T positions (the prompt) of every row, leaving the candidate tokens' positions alone."""
    def fn(x):
        y = x.clone()
        y[:, :values.shape[1]] = values.to(y.dtype)
        return y
    return fn


def sanity_checks(model, pair: Pair, *, site: str = "resid_post") -> dict:
    """Two checks that must pass before a grid is believed. (1) Patching a run with its own values changes nothing. (2) For same-length pairs, patching every
    position at the last layer's output from the clean run into the corrupted one gives the clean choice back exactly."""
    base = baselines(model, pair)
    t = pair.candidates[base.target]
    last = access.n_layers(model) - 1
    _, own = access.forward(model, pair.corrupt_ids, record=[(site, 0)])
    lp_self = float(access.score_candidates(model, pair.corrupt_ids, [t], [Edit(site, 0, _overwrite_prompt(own[(site, 0)]))])[0])
    out = {"self_patch_change": abs(lp_self - base.lp_corrupt)}
    al = pair.get_alignment()
    if al.same_length:
        _, cl = access.forward(model, pair.clean_ids, record=[("resid_post", last)])
        lp_all = float(access.score_candidates(model, pair.corrupt_ids, [t], [Edit("resid_post", last, _overwrite_prompt(cl[("resid_post", last)]))])[0])
        out["last_layer_all_positions_restoration"] = (lp_all - base.lp_corrupt) / base.gap if base.gap else float("nan")
    out["ok"] = out["self_patch_change"] < 1e-3 and (not al.same_length or abs(out["last_layer_all_positions_restoration"] - 1) < 1e-3)
    return out


# --------------------------------------------------------------------------------------------------------------------------------------------------
# Many pairs
# --------------------------------------------------------------------------------------------------------------------------------------------------


@dataclass
class Summary:
    sites: list[str]
    layers: list[int]
    groups: list[str]
    mean: np.ndarray
    lo: np.ndarray
    hi: np.ndarray
    verdict: np.ndarray                         # strings
    n_pairs_used: int
    n_pairs_total: int
    direction: str
    cells_tested: int
    unmapped_note: str = ""
    limits: str = ("An effect in a tiny planted model proves the tool works, not anything about a real model. An effect in a real model is a claim about that model and "
                   "these prompts only; it says what the patched value carries, not why the model chose. NOT USED does not mean unneeded: the choice may be stored twice.")

    def cells(self, verdict: str) -> list[dict]:
        out = []
        for i, s in enumerate(self.sites):
            for j, l in enumerate(self.layers):
                for g, name in enumerate(self.groups):
                    if self.verdict[i, j, g] == verdict:
                        out.append({"site": s, "layer": l, "group": name, "mean": float(self.mean[i, j, g]), "lo": float(self.lo[i, j, g]), "hi": float(self.hi[i, j, g])})
        return sorted(out, key=lambda c: -c["mean"])

    def to_json(self) -> str:
        return json.dumps({"direction": self.direction, "pairs_used": self.n_pairs_used, "pairs_total": self.n_pairs_total, "cells_tested": self.cells_tested,
                           "carries": self.cells("CARRIES")[:50], "not_used_count": len(self.cells("NOT USED")), "limits": self.limits, "unmapped": self.unmapped_note}, indent=1)

    def render(self, top: int = 15) -> str:
        lines = [f"Patching ({self.direction}): {self.n_pairs_used} usable pairs of {self.n_pairs_total}; {self.cells_tested} cells tested (no correction for that many looks).",
                 "cell (site, layer, group)  | mean restoration  [95% interval]  | reading"]
        allc = sorted(((float(self.mean[i, j, g]), self.sites[i], self.layers[j], self.groups[g], float(self.lo[i, j, g]), float(self.hi[i, j, g]), str(self.verdict[i, j, g]))
                       for i in range(len(self.sites)) for j in range(len(self.layers)) for g in range(len(self.groups)) if not np.isnan(self.mean[i, j, g])), reverse=True)
        for m, s, l, g, lo, hi, v in allc[:top]:
            lines.append(f"{s:10s} L{l:<3d} {g:>12s} | {m:6.2f}  [{lo:5.2f}, {hi:5.2f}] | {v}")
        lines.append(self.limits)
        return "\n".join(lines)


def summarise(grids: Sequence[Grid], *, seed: int = 0) -> Summary:
    """Combine the grids of many pairs (only the usable ones) into mean, interval and the verdict of READING.md for each cell."""
    used = [g for g in grids if g.base.usable]
    first = grids[0]
    S, L, G = first.values.shape
    names = list(first.groups)
    n = len(used)
    mean = np.full((S, L, G), np.nan)
    lo = mean.copy()
    hi = mean.copy()
    verdict = np.full((S, L, G), verdicts.TOO_FEW, dtype=object)
    if n:
        X = np.stack([g.values for g in used])                            # [n, S, L, G]
        flat = X.reshape(n, -1)
        rng = np.random.default_rng(seed)
        draws = verdicts.T["BOOTSTRAP_DRAWS"]
        idx = rng.integers(0, n, size=(draws, n))
        m = np.nanmean(flat, axis=0)
        lo_f, hi_f = np.empty_like(m), np.empty_like(m)
        a = (1 - verdicts.T["CI_LEVEL"]) / 2
        for c0 in range(0, flat.shape[1], 1500):
            sub = flat[:, c0:c0 + 1500]
            means = np.nanmean(sub[idx], axis=1)
            lo_f[c0:c0 + 1500] = np.quantile(means, a, axis=0)
            hi_f[c0:c0 + 1500] = np.quantile(means, 1 - a, axis=0)
        cnt = (~np.isnan(flat)).sum(0)
        mean, lo, hi = m.reshape(S, L, G), lo_f.reshape(S, L, G), hi_f.reshape(S, L, G)
        v = np.full(flat.shape[1], verdicts.UNCLEAR, dtype=object)
        v[hi_f <= verdicts.T["PATCH_NOT_USED_UPPER"]] = "NOT USED"
        v[lo_f >= verdicts.T["PATCH_CARRIES_LOWER"]] = "CARRIES"
        v[cnt < verdicts.T["MIN_PROMPTS"]] = verdicts.TOO_FEW
        verdict = v.reshape(S, L, G)
    un = {k for g in used for k in g.unmapped}
    note = ("position groups with some positions that had no counterpart in the other prompt (never patched): " + ", ".join(sorted(un))) if un else ""
    return Summary(first.sites, first.layers, names, mean, lo, hi, verdict, n, len(grids), first.direction, S * L * G, note)


def patch_many(model, pairs: Sequence[Pair], *, direction: str = "denoise", sites: Sequence[str] = DEFAULT_SITES, layers: Sequence[int] | None = None,
               positions=None, batch: int = 8, check: bool = True) -> tuple[Summary, list[Grid]]:
    """Run patch_grid on every pair (positions must mean the same thing across pairs, so pass a dict of named groups, or pairs of the same length) and summarise."""
    grids = []
    for p in pairs:
        pos = positions(p) if callable(positions) else positions
        b = baselines(model, p)
        if check and p.alignment is None and b.usable:
            sc = sanity_checks(model, p)
            if not sc["ok"]:
                raise AssertionError(f"patching sanity check failed for pair {p.name!r}: {sc}")
            check = False  # one sound pair is enough to show the plumbing works on this model
        grids.append(patch_grid(model, p, direction=direction, sites=sites, layers=layers, positions=pos, batch=batch, base=b))
    return summarise(grids), grids
