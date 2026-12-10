"""Topology of the cloud of decision states: persistent homology per layer, a monoculture index, and two nulls.

Rules for the verdicts: READING.md section E (written first). Shows what shape is PRESENT, not what the model USES.
Needs `ripser` (installed here). Never runs a model.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import pdist

from .store_api import PRESENT_NOT_USED, ActivationStore, group_of, three_in_a_row

MAX_POINTS = 400
MAX_DIM = 50
N_NOISE = 50
N_PERM = 200
MIN_STATES = 20
SCALE_QUANTILES = (0.05, 0.10, 0.25)


def _ripser(Z: np.ndarray):
    try:
        from ripser import ripser
    except ImportError as e:                                  # pragma: no cover
        raise ImportError("topology.py needs the `ripser` package (pip install ripser)") from e
    return ripser(Z, maxdim=1)["dgms"]


def prepare(X: np.ndarray, max_dim: int = MAX_DIM) -> np.ndarray:
    """Centre, then PCA to at most `max_dim` directions (scores)."""
    Xc = np.asarray(X, np.float64) - np.mean(X, axis=0, keepdims=True)
    k = min(max_dim, Xc.shape[0] - 1, Xc.shape[1])
    U, S, Vt = np.linalg.svd(Xc, full_matrices=False)
    return U[:, :k] * S[:k]


def summarise(Z: np.ndarray) -> dict:
    h0, h1 = _ripser(Z)
    fin0 = h0[np.isfinite(h0[:, 1])]
    pers0 = fin0[:, 1] - fin0[:, 0]
    pers1 = h1[:, 1] - h1[:, 0] if len(h1) else np.zeros(0)
    return {"h0": h0, "h1": h1, "fin0_deaths": fin0[:, 1], "pers1": pers1,
            "total_h0": float(pers0.sum()), "total_h1": float(pers1.sum()), "max_h1": float(pers1.max()) if len(pers1) else 0.0,
            "max_h0_death": float(fin0[:, 1].max()) if len(fin0) else 0.0}


def betti(summary: dict, eps: float) -> tuple[int, int]:
    h0, h1 = summary["h0"], summary["h1"]
    b0 = int((h0[:, 1] > eps).sum())                          # includes the bar that never dies
    b1 = int(((h1[:, 0] <= eps) & (h1[:, 1] > eps)).sum()) if len(h1) else 0
    return b0, b1


def monoculture_index(Zlink, eps: float, members: np.ndarray | None = None) -> float | None:
    """Share of pairs (within `members`, or all) that fall in one single-linkage cluster at scale eps."""
    lab = fcluster(Zlink, t=eps, criterion="distance")
    if members is not None:
        lab = lab[members]
    n = len(lab)
    if n < 2:
        return None
    _, c = np.unique(lab, return_counts=True)
    return float((c * (c - 1) / 2).sum() / (n * (n - 1) / 2))


@dataclass
class TopologyResult:
    kind: str
    position: str
    n: int
    rows: list[dict]
    verdict_clusters: str
    first_layer_clusters: int | None
    verdict_loops: str
    first_layer_loops: int | None
    arm_rows: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def markdown(self) -> str:
        def v(a, b):
            return a + (f" at layer {b}" if b is not None else "")
        L = ["### Topology of the decision states", "",
             f"**Clusters: {v(self.verdict_clusters, self.first_layer_clusters)}. Loops: {v(self.verdict_loops, self.first_layer_loops)}.** {self.n} states ({self.kind}, position {self.position}). "
             "A cluster or loop counts only if its bar is longer than every such bar in matched Gaussian noise (same spread along each direction). " + " ".join(self.notes), "",
             "| Layer | Significant H0 bars (clusters) | Significant H1 bars (loops) | Total persistence H0 | Total persistence H1 | Betti 0 at 5/10/25% scales | Betti 1 at 5/10/25% scales | Monoculture index (all) | by arm |",
             "|---|---|---|---|---|---|---|---|---|"]
        for r in self.rows:
            L.append(f"| {r['layer']} | {r['sig_h0']} | {r['sig_h1']} | {r['total_h0']:.2f} | {r['total_h1']:.2f} | {'/'.join(map(str, r['betti0']))} | {'/'.join(map(str, r['betti1']))} | {r['mono_all']:.3f} | "
                     + ", ".join(f"{a}: {x:.3f}" for a, x in r["mono_by_arm"].items()) + " |")
        if self.arm_rows:
            L += ["", "Monoculture index, gap between two arms (arm labels swapped per moment, 200 shuffles):", "", "| Layer | Arm A | Arm B | Gap | p |", "|---|---|---|---|---|"]
            L += [f"| {r['layer']} | {r['idx_a']:.3f} | {r['idx_b']:.3f} | {r['gap']:.3f} | {r['p']:.3f} |" for r in self.arm_rows]
        L += ["", f"*{PRESENT_NOT_USED}*", ""]
        return "\n".join(L)


def _verdict(flags, rows, any_hint) -> tuple[str, int | None]:
    i = three_in_a_row(flags)
    if i is not None:
        return "FOUND", rows[i]["layer"]
    return ("UNCLEAR" if any_hint else "NOT FOUND"), None


def run_topology(store: ActivationStore, *, kind: str = "resid_post", position: str = "last", layers: list[int] | None = None, pids: list[str] | None = None,
                 arms: tuple[str, str] | None = None, max_points: int = MAX_POINTS, max_dim: int = MAX_DIM, n_noise: int = N_NOISE, n_perm: int = N_PERM, seed: int = 0) -> TopologyResult:
    pids = pids if pids is not None else store.prompt_ids()
    rng = np.random.default_rng(seed)
    if len(pids) > max_points:
        pids = [pids[i] for i in sorted(rng.choice(len(pids), max_points, replace=False))]
    layers = layers if layers is not None else store.layers(kind)
    n = len(pids)
    if n < MIN_STATES or not layers:
        return TopologyResult(kind, position, n, [], "TOO FEW", None, "TOO FEW", None)
    arm_of = np.array([str(store.meta(p).get("arm")) for p in pids])
    arm_names = [a for a in dict.fromkeys(arm_of) if a != "None"]
    moments = np.array([group_of(store.meta(p)) for p in pids])
    rows, arm_rows = [], []
    for L in layers:
        Z = prepare(store.matrix(kind, L, pids, position), max_dim)
        s = summarise(Z)
        sd = Z.std(0)
        noise_h0, noise_h1 = 0.0, 0.0
        for _ in range(n_noise):
            ns = summarise(rng.normal(size=Z.shape) * sd)
            noise_h0, noise_h1 = max(noise_h0, ns["max_h0_death"]), max(noise_h1, ns["max_h1"])
        sig0 = 1 + int((s["fin0_deaths"] > noise_h0).sum())
        sig1 = int((s["pers1"] > noise_h1).sum())
        d = pdist(Z)
        scales = [float(np.quantile(d, q)) for q in SCALE_QUANTILES]
        bt = [betti(s, e) for e in scales]
        link = linkage(d, "single")
        eps = scales[1]
        mono_all = monoculture_index(link, eps) or 0.0
        by_arm = {a: (monoculture_index(link, eps, arm_of == a) or 0.0) for a in arm_names}
        rows.append({"layer": L, "sig_h0": sig0, "sig_h1": sig1, "total_h0": s["total_h0"], "total_h1": s["total_h1"], "betti0": [b[0] for b in bt], "betti1": [b[1] for b in bt],
                     "mono_all": mono_all, "mono_by_arm": by_arm, "noise_max_h0": noise_h0, "noise_max_h1": noise_h1})
        if arms and all(a in arm_names for a in arms):
            ia = monoculture_index(link, eps, arm_of == arms[0])
            ib = monoculture_index(link, eps, arm_of == arms[1])
            if ia is not None and ib is not None:
                gap = abs(ia - ib)
                um = np.unique(moments)
                null = []
                for _ in range(n_perm):
                    flip = dict(zip(um, rng.random(len(um)) < 0.5))
                    lab = np.array([(a == arms[1]) ^ bool(flip[m]) for a, m in zip(arm_of, moments)])
                    isel = [monoculture_index(link, eps, lab == v) for v in (False, True)]
                    if None not in isel:
                        null.append(abs(isel[0] - isel[1]))
                p = (1 + int((np.array(null) >= gap - 1e-12).sum())) / (len(null) + 1) if null else 1.0
                arm_rows.append({"layer": L, "idx_a": ia, "idx_b": ib, "gap": gap, "p": p})
    vc, kc = _verdict([r["sig_h0"] >= 2 for r in rows], rows, any(r["sig_h0"] >= 2 for r in rows))
    vl, kl = _verdict([r["sig_h1"] >= 1 for r in rows], rows, any(r["sig_h1"] >= 1 for r in rows))
    return TopologyResult(kind, position, n, rows, vc, kc, vl, kl, arm_rows,
                          [f"The noise null here used {n_noise} clouds."])
