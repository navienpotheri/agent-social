"""Similarity of stored states: linear CKA, cosine and centroid distances, Procrustes and a shared-direction test.

Rules for every verdict: READING.md section D (written first). Shows alikeness of what is PRESENT, not what the model USES.
Never runs a model.
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass, field

import numpy as np
from sklearn.decomposition import PCA
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score

from .probes import make_folds
from .store_api import PRESENT_NOT_USED, ActivationStore, group_of, label_of, three_in_a_row

# ---------------------------------------------------------------------------
# The measures
# ---------------------------------------------------------------------------


def _centre(X):
    return X - X.mean(0, keepdims=True)


def linear_cka(X: np.ndarray, Y: np.ndarray) -> float:
    """Linear CKA between two clouds with the same rows (n x d1 and n x d2). 1 = same shape up to rotation and scale."""
    Xc, Yc = _centre(np.asarray(X, np.float64)), _centre(np.asarray(Y, np.float64))
    K, L = Xc @ Xc.T, Yc @ Yc.T
    num = float((K * L).sum())
    den = float(np.sqrt((K * K).sum() * (L * L).sum()))
    return num / den if den > 0 else 0.0


def centred_cosines(X: np.ndarray) -> np.ndarray:
    """All pairwise cosines after subtracting the average state."""
    Xc = _centre(np.asarray(X, np.float64))
    n = np.linalg.norm(Xc, axis=1, keepdims=True)
    Z = Xc / np.maximum(n, 1e-12)
    return Z @ Z.T


def centroid_distance(XA: np.ndarray, XB: np.ndarray) -> float:
    """Distance between the two averages over the pooled spread inside the groups."""
    ma, mb = XA.mean(0), XB.mean(0)
    spread = np.sqrt((((XA - ma) ** 2).sum(1).sum() + ((XB - mb) ** 2).sum(1).sum()) / (len(XA) + len(XB)))
    return float(np.linalg.norm(ma - mb) / max(spread, 1e-12))


def procrustes_rotation(B: np.ndarray, A: np.ndarray) -> np.ndarray:
    """The orthogonal R minimising ||B R - A|| (both n x k, already centred)."""
    U, _, Vt = np.linalg.svd(B.T @ A, full_matrices=False)
    return U @ Vt


# ---------------------------------------------------------------------------
@dataclass
class SimResult:
    name: str
    verdict: str
    first_layer: int | None
    rows: list[dict]
    columns: list[tuple[str, str]]          # (key, header)
    notes: list[str] = field(default_factory=list)

    def markdown(self) -> str:
        v = self.verdict + (f" at layer {self.first_layer}" if self.first_layer is not None else "")
        L = [f"### {self.name}", "", f"**Verdict: {v}.** " + " ".join(self.notes), "",
             "| Layer | " + " | ".join(h for _, h in self.columns) + " |", "|---|" + "---|" * len(self.columns)]
        for r in self.rows:
            L.append(f"| {r['layer']} | " + " | ".join(f"{r[k]:.3f}" if isinstance(r[k], float) else str(r[k]) for k, _ in self.columns) + " |")
        L += ["", f"*{PRESENT_NOT_USED}*", ""]
        return "\n".join(L)


def _p(null: np.ndarray, obs: float) -> float:
    return (1 + int((null >= obs - 1e-12).sum())) / (len(null) + 1)


# ---------------------------------------------------------------------------
# D1: arms
# ---------------------------------------------------------------------------
def d1_arms(store: ActivationStore, arm_a: str, arm_b: str, *, kind: str = "resid_post", position: str = "last", layers: list[int] | None = None,
            n_perm: int = 200, seed: int = 0) -> SimResult:
    pa = [p for p in store.prompt_ids() if store.meta(p).get("arm") == arm_a]
    pb = [p for p in store.prompt_ids() if store.meta(p).get("arm") == arm_b]
    mom_a, mom_b = {group_of(store.meta(p)) for p in pa}, {group_of(store.meta(p)) for p in pb}
    name = f"D1: states of {arm_a} against {arm_b} ({kind})"
    cols = [("dist", "Centroid distance over spread"), ("null_mean", "Shuffled mean"), ("p", "p"), ("flag", "Reading")]
    if len(mom_a) < 5 or len(mom_b) < 5:
        return SimResult(name, "TOO FEW", None, [], cols, [f"{len(mom_a)} and {len(mom_b)} moments; at least 5 each are needed."])
    pids = pa + pb
    base = np.array([0] * len(pa) + [1] * len(pb))
    moments = np.array([group_of(store.meta(p)) for p in pids])
    um = np.unique(moments)
    rng = np.random.default_rng(seed)
    flips = [dict(zip(um, rng.random(len(um)) < 0.5)) for _ in range(n_perm)]     # swap a moment's two arm labels with probability 1/2
    layers = layers if layers is not None else store.layers(kind)
    rows = []
    for L in layers:
        X = store.matrix(kind, L, pids, position).astype(np.float64)
        obs = centroid_distance(X[base == 0], X[base == 1])
        null = []
        for f in flips:
            lab = np.array([b ^ int(f[m]) for b, m in zip(base, moments)])
            if lab.min() == lab.max():
                continue
            null.append(centroid_distance(X[lab == 0], X[lab == 1]))
        null = np.array(null)
        p = _p(null, obs)
        rows.append({"layer": L, "dist": obs, "null_mean": float(null.mean()), "p": p, "flag": "DIFFERENT" if p <= 0.05 else ("SAME" if p >= 0.20 else "unclear")})
    i = three_in_a_row([r["flag"] == "DIFFERENT" for r in rows])
    if i is not None:
        return SimResult(name, "DIFFERENT", rows[i]["layer"], rows, cols)
    if not any(r["p"] <= 0.05 for r in rows):
        return SimResult(name, "SAME", None, rows, cols, ["SAME means no difference found, which is weaker than equal."])
    return SimResult(name, "UNCLEAR", None, rows, cols)


# ---------------------------------------------------------------------------
# D2: do agents in one market look alike inside?
# ---------------------------------------------------------------------------
def d2_alike(store: ActivationStore, *, group_by: str = "tick", kind: str = "resid_post", position: str = "last", layers: list[int] | None = None,
             pids: list[str] | None = None, n_perm: int = 500, max_states: int = 600, seed: int = 0) -> SimResult:
    pids = pids if pids is not None else store.prompt_ids()
    rng = np.random.default_rng(seed)
    if len(pids) > max_states:
        pids = [pids[i] for i in sorted(rng.choice(len(pids), max_states, replace=False))]
    grp = np.array([str(store.meta(p).get(group_by, group_of(store.meta(p)))) for p in pids])
    agent = np.array([str(store.meta(p).get("agent", i)) for i, p in enumerate(pids)])
    name = f"D2: do agents at the same {group_by} look alike inside? ({kind})"
    cols = [("diff", "Within minus between (cosine)"), ("null_mean", "Shuffled mean"), ("p", "p"), ("flag", "Reading")]
    ug, cnt = np.unique(grp, return_counts=True)
    if (cnt >= 2).sum() < 5:
        return SimResult(name, "TOO FEW", None, [], cols, ["fewer than 5 groups with 2 or more states"])
    diff_agent = agent[:, None] != agent[None, :]
    notself = ~np.eye(len(pids), dtype=bool)

    def stat(C, g):
        same = (g[:, None] == g[None, :]) & diff_agent & notself
        other = (g[:, None] != g[None, :]) & notself
        if not same.any() or not other.any():
            return np.nan
        return float(C[same].mean() - C[other].mean())

    perms = [rng.permutation(grp) for _ in range(n_perm)]
    layers = layers if layers is not None else store.layers(kind)
    rows = []
    for L in layers:
        C = centred_cosines(store.matrix(kind, L, pids, position))
        obs = stat(C, grp)
        null = np.array([v for v in (stat(C, g) for g in perms) if not np.isnan(v)])
        p = _p(null, obs) if len(null) else 1.0
        rows.append({"layer": L, "diff": obs, "null_mean": float(null.mean()) if len(null) else 0.0, "p": p, "flag": "FOUND" if (p <= 0.05 and obs >= 0.05) else ""})
    i = three_in_a_row([r["flag"] == "FOUND" for r in rows])
    if i is not None:
        return SimResult(name, "FOUND", rows[i]["layer"], rows, cols)
    if not any(r["p"] <= 0.05 for r in rows):
        return SimResult(name, "NOT FOUND", None, rows, cols)
    return SimResult(name, "UNCLEAR", None, rows, cols)


# ---------------------------------------------------------------------------
# D3: across models
# ---------------------------------------------------------------------------
def _matched_layers(la: list[int], lb: list[int]):
    out = []
    for i, a in enumerate(la):
        frac = i / max(len(la) - 1, 1)
        out.append((a, lb[int(round(frac * (len(lb) - 1)))]))
    return out


def d3_models(store_a: ActivationStore, store_b: ActivationStore, *, kind: str = "resid_post", position: str = "last", pids: list[str] | None = None,
              n_perm: int = 200, seed: int = 0) -> SimResult:
    shared = pids if pids is not None else [p for p in store_a.prompt_ids() if p in set(store_b.prompt_ids())]
    name = "D3: CKA between two models over the same prompts (layers matched by relative depth)"
    cols = [("layer_b", "Layer in model B"), ("cka", "CKA"), ("null_mean", "Shuffled-rows mean"), ("p", "p"), ("flag", "Reading")]
    if len(shared) < 20:
        return SimResult(name, "TOO FEW", None, [], cols, [f"{len(shared)} shared prompts; at least 20 are needed."])
    rng = np.random.default_rng(seed)
    perms = [rng.permutation(len(shared)) for _ in range(n_perm)]
    rows = []
    for la, lb in _matched_layers(store_a.layers(kind), store_b.layers(kind)):
        A = store_a.matrix(kind, la, shared, position)
        B = store_b.matrix(kind, lb, shared, position)
        obs = linear_cka(A, B)
        null = np.array([linear_cka(A, B[q]) for q in perms])
        p = _p(null, obs)
        rows.append({"layer": la, "layer_b": lb, "cka": obs, "null_mean": float(null.mean()), "p": p, "flag": "FOUND" if (p <= 0.05 and obs >= null.mean() + 0.10) else ""})
    i = three_in_a_row([r["flag"] == "FOUND" for r in rows])
    if i is not None:
        return SimResult(name, "FOUND", rows[i]["layer"], rows, cols)
    if not any(r["p"] <= 0.05 for r in rows):
        return SimResult(name, "NOT FOUND", None, rows, cols)
    return SimResult(name, "UNCLEAR", None, rows, cols)


# ---------------------------------------------------------------------------
# D4: a direction shared across models
# ---------------------------------------------------------------------------
def _d4_layer(A, B, y, groups, folds, k, n_perm, rng):
    fo = make_folds(groups, folds, int(rng.integers(1 << 30)))

    def score(shuffle: bool) -> float:
        pred = np.empty(len(y), dtype=y.dtype)
        for f in np.unique(fo):
            tr, te = fo != f, fo == f
            kk = min(k, int(tr.sum()) - 1, A.shape[1], B.shape[1])
            pa, pb = PCA(kk, random_state=0).fit(A[tr]), PCA(kk, random_state=0).fit(B[tr])
            Atr, Ate, Btr, Bte = pa.transform(A[tr]), pa.transform(A[te]), pb.transform(B[tr]), pb.transform(B[te])
            Btr_fit = Btr[rng.permutation(len(Btr))] if shuffle else Btr
            R = procrustes_rotation(Btr_fit, Atr)
            if len(np.unique(y[tr])) < 2:
                pred[te] = y[tr][0]
                continue
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", ConvergenceWarning)
                clf = LogisticRegression(C=1.0, class_weight="balanced", max_iter=100, tol=1e-3).fit(Atr, y[tr])
            pred[te] = clf.predict(Bte @ R)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            return float(balanced_accuracy_score(y, pred))

    obs = score(False)
    null = np.array([score(True) for _ in range(n_perm)])
    return obs, null


def d4_shared_direction(store_a: ActivationStore, store_b: ActivationStore, target: str = "easy", *, kind: str = "resid_post", position: str = "last",
                        k: int = 32, folds: int = 5, n_perm: int = 50, seed: int = 0) -> SimResult:
    shared = [p for p in store_a.prompt_ids() if p in set(store_b.prompt_ids())]
    keep, y = [], []
    for p in shared:
        v = label_of(store_a, p, target)
        if v is not None:
            keep.append(p); y.append(int(bool(v)))
    y = np.array(y)
    name = f"D4: a probe for '{target}' trained on model A, read on model B through the Procrustes rotation"
    cols = [("layer_b", "Layer in model B"), ("acc", "Balanced accuracy on B"), ("null_mean", "Shuffled-rows mean"), ("p", "p"), ("flag", "Reading")]
    groups = [group_of(store_a.meta(p)) for p in keep]
    if len(keep) < 20 or len(set(groups)) < 5 or (np.bincount(y, minlength=2) < 5).any():
        return SimResult(name, "TOO FEW", None, [], cols, ["too few shared labelled prompts, moments or classes"])
    rng = np.random.default_rng(seed)
    rows = []
    for la, lb in _matched_layers(store_a.layers(kind), store_b.layers(kind)):
        A = store_a.matrix(kind, la, keep, position).astype(np.float64)
        B = store_b.matrix(kind, lb, keep, position).astype(np.float64)
        obs, null = _d4_layer(A, B, y, groups, folds, k, n_perm, rng)
        p = _p(null, obs)
        rows.append({"layer": la, "layer_b": lb, "acc": obs, "null_mean": float(null.mean()), "p": p, "flag": "FOUND" if (p <= 0.05 and obs >= null.mean() + 0.05) else ""})
    i = three_in_a_row([r["flag"] == "FOUND" for r in rows])
    if i is not None:
        return SimResult(name, "FOUND", rows[i]["layer"], rows, cols)
    if not any(r["p"] <= 0.05 for r in rows):
        return SimResult(name, "NOT FOUND", None, rows, cols)
    return SimResult(name, "UNCLEAR", None, rows, cols)
