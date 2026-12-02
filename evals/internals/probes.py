"""Linear probes per layer, with cross-validation grouped by moment and a permutation chance level.

Rules for the verdict: READING.md section B (written first). Shows what is PRESENT in a saved state,
not what the model USES. Never runs a model.
"""
from __future__ import annotations

import warnings
from dataclasses import dataclass, field

import numpy as np
from sklearn.decomposition import PCA
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score
from sklearn.preprocessing import StandardScaler

from .store_api import PRESENT_NOT_USED, ActivationStore, group_of, label_of

PCA_DIM = 128
FOLDS = 5
N_PERM = 100
N_BOOT = 200
MIN_SAMPLES, MIN_GROUPS, MIN_CLASS = 20, 5, 5
MARGIN = 0.05


# ---------------------------------------------------------------------------
# Targets
# ---------------------------------------------------------------------------
def build_target(store: ActivationStore, name: str, *, pids: list[str] | None = None, arm_a: str | None = None, arm_b: str | None = None):
    """Return (pids, labels, notes). `name` is easy | offered | which_job | arm."""
    pids = pids if pids is not None else store.prompt_ids()
    keep, y, notes = [], [], []
    for p in pids:
        m = store.meta(p)
        if name == "arm":
            if m.get("arm") not in (arm_a, arm_b):
                continue
            keep.append(p); y.append(0 if m.get("arm") == arm_a else 1)
        elif name in ("easy", "offered"):
            v = label_of(store, p, name)
            if v is None:
                continue
            keep.append(p); y.append(int(bool(v)))
        elif name == "which_job":
            v = label_of(store, p, "chosen_job")
            if v is None:
                continue
            keep.append(p); y.append(str(v))
        else:
            raise ValueError(f"unknown target {name!r}")
    y = np.asarray(y)
    if name == "which_job" and len(y):
        vals, counts = np.unique(y, return_counts=True)
        small = [v for v, c in zip(vals, counts) if c < MIN_CLASS]
        if small:
            notes.append(f"dropped {len(small)} job classes with fewer than {MIN_CLASS} samples")
            mask = ~np.isin(y, small)
            keep = [p for p, k in zip(keep, mask) if k]
            y = y[mask]
    return keep, y, notes


# ---------------------------------------------------------------------------
# The probe itself
# ---------------------------------------------------------------------------
class LinearProbe:
    """Standardise, PCA to at most `pca_dim`, balanced logistic regression. `direction()` maps back to the state's own axes."""

    def __init__(self, pca_dim: int | None = PCA_DIM, C: float = 1.0):
        self.pca_dim, self.C = pca_dim, C

    def fit(self, X: np.ndarray, y: np.ndarray) -> "LinearProbe":
        self.sc = StandardScaler().fit(X)
        Z = self.sc.transform(X)
        self.pca = PCA(n_components=min(self.pca_dim, Z.shape[0] - 1, Z.shape[1]), random_state=0).fit(Z) if self.pca_dim else None
        Z = self.pca.transform(Z) if self.pca else Z
        self._single = None
        if len(np.unique(y)) < 2:
            self._single = y[0]
            self.classes_ = np.array([y[0]])
            return self
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", ConvergenceWarning)
            self.lr = LogisticRegression(C=self.C, class_weight="balanced", max_iter=300).fit(Z, y)
        self.classes_ = self.lr.classes_
        return self

    def _z(self, X):
        Z = self.sc.transform(X)
        return self.pca.transform(Z) if self.pca else Z

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self._single is not None:
            return np.full(len(X), self._single)
        return self.lr.predict(self._z(X))

    def decision(self, X: np.ndarray) -> np.ndarray:
        return self.lr.decision_function(self._z(X))

    def direction(self) -> np.ndarray:
        """Unit vector in the state's own axes along which the (binary) probe reads; for the shared-direction test."""
        w = self.lr.coef_[0] if self.lr.coef_.shape[0] == 1 else self.lr.coef_[0] - self.lr.coef_[1:].mean(0)
        if self.pca is not None:
            w = self.pca.components_.T @ w
        w = w / self.sc.scale_
        return (w / (np.linalg.norm(w) + 1e-12)).astype(np.float32)


def _bal(y, pred):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)
        return balanced_accuracy_score(y, pred)


def make_folds(groups: list[str], k: int, seed: int) -> np.ndarray:
    """Fold number per sample; every sample of a group lands in the same fold; folds balanced by size."""
    g = np.asarray(groups)
    ug, cnt = np.unique(g, return_counts=True)
    k = max(2, min(k, len(ug)))
    rng = np.random.default_rng(seed)
    order = rng.permutation(len(ug))
    order = order[np.argsort(-cnt[order], kind="stable")]
    load = np.zeros(k)
    fold_of = {}
    for i in order:
        f = int(np.argmin(load))
        fold_of[ug[i]] = f
        load[f] += cnt[i]
    return np.array([fold_of[x] for x in g])


def _fold_features(X, folds, pca_dim):
    """Label-independent part, computed once per layer: standardised, reduced train/test blocks per fold."""
    out = []
    for f in np.unique(folds):
        tr, te = folds != f, folds == f
        sc = StandardScaler().fit(X[tr])
        Ztr, Zte = sc.transform(X[tr]), sc.transform(X[te])
        if pca_dim:
            pca = PCA(n_components=min(pca_dim, Ztr.shape[0] - 1, Ztr.shape[1]), random_state=0).fit(Ztr)
            Ztr, Zte = pca.transform(Ztr), pca.transform(Zte)
        out.append((tr, te, Ztr, Zte))
    return out


def _oof(blocks, y, n):
    pred = np.empty(n, dtype=y.dtype)
    for tr, te, Ztr, Zte in blocks:
        ytr = y[tr]
        if len(np.unique(ytr)) < 2:
            pred[te] = ytr[0]
            continue
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", ConvergenceWarning)
            pred[te] = LogisticRegression(C=1.0, class_weight="balanced", max_iter=100, tol=1e-3).fit(Ztr, ytr).predict(Zte)
    return pred


def permute_labels_by_group(y: np.ndarray, g: np.ndarray, rng) -> np.ndarray:
    """The null (READING.md B, addendum 2): each moment is handed another moment's labels, whole. Labels keep their clustering by
    moment (a shuffle over single samples would make chance look tighter than it is); the link between a moment's state and its labels is cut."""
    ug = np.unique(g)
    idx = {u: np.where(g == u)[0] for u in ug}
    donor = rng.permutation(len(ug))
    out = np.empty_like(y)
    for i, u in enumerate(ug):
        src = y[idx[ug[donor[i]]]]
        n = len(idx[u])
        out[idx[u]] = rng.permutation(src) if len(src) == n else rng.choice(src, n, replace=True)
    return out


def probe_layer(X: np.ndarray, y: np.ndarray, groups: list[str], *, n_perm=N_PERM, n_boot=N_BOOT, folds=FOLDS, pca_dim=PCA_DIM, seed=0, grouped=True) -> dict:
    """Balanced accuracy with a bootstrap interval over moments, and a permutation chance level. `grouped=False` exists only to show leakage in tests."""
    n = len(y)
    fo = make_folds(groups if grouped else [str(i) for i in range(n)], folds, seed)
    blocks = _fold_features(X, fo, pca_dim)
    pred = _oof(blocks, y, n)
    acc = _bal(y, pred)
    rng = np.random.default_rng(seed + 1)
    g = np.asarray(groups)
    null = np.array([_bal(yp, _oof(blocks, yp, n)) for yp in (permute_labels_by_group(y, g, rng) for _ in range(n_perm))])
    p = (1 + int((null >= acc - 1e-12).sum())) / (n_perm + 1)
    ug = np.unique(g)
    idx = {u: np.where(g == u)[0] for u in ug}
    boots = []
    for _ in range(n_boot):
        pick = np.concatenate([idx[u] for u in rng.choice(ug, len(ug))])
        boots.append(_bal(y[pick], pred[pick]))
    lo, hi = np.percentile(boots, [2.5, 97.5])
    return {"acc": float(acc), "lo": float(lo), "hi": float(hi), "null_mean": float(null.mean()), "null_p95": float(np.percentile(null, 95)), "p": float(p),
            "passes": bool(p <= 0.05 and acc >= null.mean() + MARGIN)}


def verdict_from_layers(rows: list[dict], n: int, n_groups: int, classes: dict) -> tuple[str, int | None]:
    """READING.md B: TOO FEW / FOUND at layer k / NOT FOUND / UNCLEAR."""
    ok_classes = [c for c, k in classes.items() if k >= MIN_CLASS]
    if n < MIN_SAMPLES or n_groups < MIN_GROUPS or len(ok_classes) < 2 or not rows:
        return "TOO FEW", None
    flags = [r["passes"] for r in rows]
    need = min(3, len(rows))
    for i in range(len(rows) - need + 1):
        if all(flags[i:i + need]):
            return "FOUND", rows[i]["layer"]
    best = max(rows, key=lambda r: r["acc"])
    if not any(flags) and best["acc"] < best["null_mean"] + MARGIN:
        return "NOT FOUND", None
    return "UNCLEAR", None


@dataclass
class ProbeResult:
    target: str
    kind: str
    position: str
    n: int
    n_groups: int
    classes: dict
    rows: list[dict]
    verdict: str
    first_layer: int | None
    notes: list[str] = field(default_factory=list)

    def markdown(self) -> str:
        v = self.verdict + (f" at layer {self.first_layer}" if self.first_layer is not None else "")
        L = [f"### Probe: {self.target} ({self.kind}, position {self.position})", "",
             f"**Verdict: {v}.** {self.n} samples from {self.n_groups} moments; classes: " + ", ".join(f"{c} ({k})" for c, k in self.classes.items()) + ". " + " ".join(self.notes), "",
             "| Layer | Balanced accuracy (95% interval) | Shuffled-label mean | Shuffled 95th percentile | p | Passes |", "|---|---|---|---|---|---|"]
        for r in self.rows:
            L.append(f"| {r['layer']} | {r['acc']:.2f} ({r['lo']:.2f} to {r['hi']:.2f}) | {r['null_mean']:.2f} | {r['null_p95']:.2f} | {r['p']:.3f} | {'yes' if r['passes'] else ''} |")
        L += ["", f"*{PRESENT_NOT_USED}*", ""]
        return "\n".join(L)


def run_probe(store: ActivationStore, target: str, *, kind: str = "resid_post", position: str = "last", layers: list[int] | None = None,
              arm_a: str | None = None, arm_b: str | None = None, n_perm: int = N_PERM, folds: int = FOLDS, pca_dim: int | None = PCA_DIM, seed: int = 0,
              pids: list[str] | None = None, n_jobs: int = 1) -> ProbeResult:
    keep, y, notes = build_target(store, target, pids=pids, arm_a=arm_a, arm_b=arm_b)
    name = target if target != "arm" else f"arm: {arm_a} vs {arm_b}"
    classes = {str(c): int(k) for c, k in zip(*np.unique(y, return_counts=True))} if len(y) else {}
    groups = [group_of(store.meta(p)) for p in keep]
    ng = len(set(groups))
    layers = layers if layers is not None else store.layers(kind)
    ok = len(keep) >= MIN_SAMPLES and ng >= MIN_GROUPS and sum(k >= MIN_CLASS for k in classes.values()) >= 2
    rows = []
    if ok:
        def one(L):
            return {"layer": L, **probe_layer(store.matrix(kind, L, keep, position), y, groups, n_perm=n_perm, folds=folds, pca_dim=pca_dim, seed=seed)}
        if n_jobs == 1:
            rows = [one(L) for L in layers]
        else:
            from joblib import Parallel, delayed
            rows = Parallel(n_jobs=n_jobs, prefer="threads")(delayed(one)(L) for L in layers)
    v, k = verdict_from_layers(rows, len(keep), ng, classes)
    return ProbeResult(name, kind, position, len(keep), ng, classes, rows, v, k, notes)


STANDARD_TARGETS = ["easy", "offered", "which_job"]


def run_all(store: ActivationStore, **kw) -> list[ProbeResult]:
    """The standard targets, plus as-seen against sees-0 when both arms are in the store."""
    out = [run_probe(store, t, **kw) for t in STANDARD_TARGETS]
    arms = {store.meta(p).get("arm") for p in store.prompt_ids()}
    if {"as-seen", "sees-0"} <= arms:
        out.append(run_probe(store, "arm", arm_a="as-seen", arm_b="sees-0", **kw))
    return out
