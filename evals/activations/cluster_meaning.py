"""What the groups in the saved model states stand for: the job chosen, the board in view, or the agent. Read-only, no model.

The rules, and the predictions written first, are in evals/collision/runs/2026-12-08-cluster-meaning.md.

    python -m evals.activations.cluster_meaning --out <folder> [--captures <folder>] [--only qwen ...]
"""
from __future__ import annotations

import argparse
import json
import os
from typing import Any

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import pdist

from evals.internals import topology
from evals.internals.store_api import three_in_a_row

from .store import Store

CAPTURES = os.environ.get("ASP_CAPTURES", os.path.join(os.path.expanduser("~"), "agent-social-captures", "2026-12-03"))
MODELS = {  # (the main store, the answer-at-once store)
    "gpt-oss": (("gpt-oss-20b", "gpt-oss-20b-decision"), ("gpt-oss-20b-noreasoning", "gpt-oss-20b-noreasoning-decision")),
    "nemotron": (("nemotron-3-nano-block", "nemotron-3-nano-block-decision"), ("nemotron-3-nano-noreasoning", "nemotron-3-nano-noreasoning-decision")),
    "qwen": (("qwen3-8-27b", "qwen3-8-27b-decision"), ("qwen3-8-27b-noreasoning", "qwen3-8-27b-noreasoning-decision")),
}
READINGS = (("last", 0, "last"), ("once", 1, "decision"), ("decision", 0, "decision"))  # name, which store, which position
KIND, N_PERM, P_MAX, GAP_MIN, SCALE_Q = "resid_post", 500, 0.05, 0.05, 0.10
LABELS = ("job", "board", "agent")
HELD_APART = {"job": ("board",), "board": ("job",), "agent": ("job", "board")}


def labels_of(meta: dict) -> dict[str, str]:
    """The job chosen, the board in view (its job rows in order; empty when there is none) and the agent of one stored prompt, and whether an agenda line names the job."""
    spans = meta.get("attention_spans") or list(meta.get("spans") or {})

    def named_by(kind: str) -> list[str]:
        return list(dict.fromkeys(str(n).split(":", 1)[1].split("#")[0] for n in spans if str(n).startswith(f"{kind}:")))

    job = str((meta.get("labels") or {}).get("chosen_job"))
    return {"job": job, "board": " ".join(named_by("board_row")), "agent": str(meta.get("agent")), "agenda_names_job": job.split(":")[-1][:12].lower() in named_by("agenda_line")}


def unit_states(X: np.ndarray, tokens: np.ndarray) -> np.ndarray:
    """Centred, with a smooth function of the prompt's length taken out, scaled to unit length."""
    x = np.log(tokens)
    x = (x - x.mean()) / (x.std() or 1.0)
    A = np.stack([np.ones_like(x), x, x * x], axis=1)
    R = X - A @ np.linalg.lstsq(A, X, rcond=None)[0]
    return R / np.maximum(np.linalg.norm(R, axis=1, keepdims=True), 1e-12)


def _p(observed: float, null: np.ndarray) -> float | None:
    null = null[~np.isnan(null)]
    if not len(null) or np.isnan(observed):
        return None
    return (1 + int((null >= observed - 1e-12).sum())) / (len(null) + 1)


def _over(total: np.ndarray, count: np.ndarray) -> np.ndarray:
    return np.where(count > 0, total / np.maximum(count, 1), np.nan)


class Pairs:
    """Which pairs of moments share each label: as observed (row 0), and with that label shuffled over the moments (rows 1 on)."""

    def __init__(self, labels: list[dict], n_perm: int = N_PERM, seed: int = 0):
        self.i, self.j = np.triu_indices(len(labels), 1)
        rng = np.random.default_rng(seed)
        self.same: dict[str, np.ndarray] = {}
        for name in LABELS:
            codes = np.unique([row[name] for row in labels], return_inverse=True)[1]
            draws = [codes] + [rng.permutation(codes) for _ in range(n_perm)]
            self.same[name] = np.stack([d[self.i] == d[self.j] for d in draws]).astype(np.float32)
        self.contrasts: dict[str, tuple[np.ndarray, np.ndarray]] = {}
        for name in LABELS:
            apart = np.ones(len(self.i), np.float32)
            for other in HELD_APART[name]:
                apart *= 1 - self.same[other][0]
            self.contrasts[name] = (self.same[name] * apart, (1 - self.same[name]) * apart)

    def gaps(self, cosines: np.ndarray) -> dict[str, dict]:
        """For each label: the mean cosine of pairs that share it minus that of pairs that do not, the other labels held apart."""
        out = {}
        for name, (shared, not_shared) in self.contrasts.items():
            gap = _over(shared @ cosines, shared.sum(axis=1)) - _over(not_shared @ cosines, not_shared.sum(axis=1))
            out[name] = {"gap": float(gap[0]), "p": _p(gap[0], gap[1:]), "pairs": int(shared[0].sum())}
        return out

    def lifts(self, together: np.ndarray) -> dict[str, dict | None]:
        """Of the pairs marked in `together`: the share that has each label in common, over that share among all pairs."""
        out: dict[str, Any] = {}
        n = float(together.sum())
        for name in LABELS:
            base = float(self.same[name][0].mean())
            if not n or not base:
                out[name] = None
                continue
            share = (self.same[name] @ together) / n
            out[name] = {"share": float(share[0]), "base": base, "lift": float(share[0]) / base, "p": _p(share[0], share[1:])}
        return out


def small_groups(X: np.ndarray) -> np.ndarray:
    """The third reading's groups (single linkage at the 10th percentile of distances) with the largest set aside: a group number per moment, -1 in the largest."""
    d = pdist(topology.prepare(X))
    group = fcluster(linkage(d, "single"), t=np.quantile(d, SCALE_Q), criterion="distance")
    return np.where(group == np.bincount(group).argmax(), -1, group)


def summarise(layers: list[dict]) -> dict[str, dict]:
    out = {}
    for name in LABELS:
        gaps = [x["gaps"][name] for x in layers]
        marked = [g["p"] is not None and g["p"] <= P_MAX and g["gap"] >= GAP_MIN for g in gaps]
        at = three_in_a_row(marked)
        known = [g["gap"] for g in gaps if g["p"] is not None]
        verdict = "TOO FEW" if not known else "FOUND" if at is not None else "UNCLEAR" if any(g["p"] is not None and g["p"] <= P_MAX for g in gaps) else "NOT FOUND"
        groups = [x["groups"][name] for x in layers if x["groups"][name]]
        out[name] = {"verdict": verdict, "from_layer": layers[at]["layer"] if at is not None else None, "layers_marked": int(sum(marked)),
                     "median_gap": float(np.median(known)) if known else None, "median_lift": float(np.median([g["lift"] for g in groups])) if groups else None,
                     "median_share": float(np.median([g["share"] for g in groups])) if groups else None, "base_share": groups[0]["base"] if groups else None,
                     "layers_lift_p05": sum(1 for g in groups if g["p"] is not None and g["p"] <= P_MAX), "layers_with_groups": len(groups)}
    return out


def read(store: Any, position: str, *, layers: list[int] | None = None, n_perm: int = N_PERM, seed: int = 0, skip_agenda_named: bool = False) -> dict:
    pids = store.prompt_ids()
    labels = [labels_of(store.meta(p)) for p in pids]
    keep = np.array([k for k, row in enumerate(labels) if row["board"] and not (skip_agenda_named and row["agenda_names_job"])])
    tokens = np.array([store.meta(pids[k]).get("n_prompt_tokens") or store.meta(pids[k]).get("n_tokens") for k in keep], float)
    pairs = Pairs([labels[k] for k in keep], n_perm, seed)
    rows = []
    for layer in layers if layers is not None else store.layers(KIND):
        X = np.asarray(store.matrix(KIND, layer, pids, position), np.float64)
        U = unit_states(X[keep], tokens)
        group = small_groups(X)[keep]  # the groups are found among all moments, as in the third reading
        together = ((group[pairs.i] == group[pairs.j]) & (group[pairs.i] >= 0)).astype(np.float32)
        rows.append({"layer": int(layer), "gaps": pairs.gaps((U @ U.T)[pairs.i, pairs.j].astype(np.float32)), "groups": pairs.lifts(together)})
    return {"moments": len(pids), "with_a_board": int(len(keep)), "position": position, "n_perm": n_perm, "seed": seed, "summary": summarise(rows), "layers": rows}


def table(results: dict) -> str:
    def gap(s: dict) -> str:
        return s["verdict"] if s["median_gap"] is None else f"{s['verdict']} ({s['median_gap']:+.2f}; {s['layers_marked']})"

    def lift(s: dict) -> str:
        return "-" if s["median_lift"] is None else f"{s['median_lift']:.1f}"

    lines = ["| Model | Reading | Layers | Job gap | Board gap | Agent gap | Small groups, lift: job / board / agent |", "|---|---|---|---|---|---|---|"]
    for model, readings in results.items():
        for name, r in readings.items():
            s = r["summary"]
            lines.append(f"| {model} | {name} | {len(r['layers'])} | " + " | ".join(gap(s[k]) for k in LABELS) + f" | {' / '.join(lift(s[k]) for k in LABELS)} |")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--captures", default=CAPTURES, help="the folder with the stores (read only)")
    ap.add_argument("--out", required=True, help="where numbers.json goes")
    ap.add_argument("--only", nargs="*", choices=sorted(MODELS))
    ap.add_argument("--layers", nargs="*", type=int)
    ap.add_argument("--n-perm", type=int, default=N_PERM)
    ap.add_argument("--skip-agenda-named", action="store_true", help="leave out the moments whose agenda lines name the chosen job (a check added after the first reading)")
    a = ap.parse_args(argv)
    results: dict[str, dict] = {}
    for model, stores in MODELS.items():
        if a.only and model not in a.only:
            continue
        for name, which, position in READINGS:
            store = Store(os.path.join(a.captures, *stores[which]))
            results.setdefault(model, {})[name] = read(store, position, layers=a.layers, n_perm=a.n_perm, skip_agenda_named=a.skip_agenda_named)
            print(f"read {model} {name}: {results[model][name]['with_a_board']} of {results[model][name]['moments']} moments used", flush=True)
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(a.out, "numbers-without-agenda-names.json" if a.skip_agenda_named else "numbers.json"), "w", encoding="utf-8") as f:
        json.dump(results, f)
    print(table(results))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
