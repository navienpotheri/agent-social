"""An early-warning monitor: from saved internal states BEFORE a call, predict that the call will be outside the Mandate.

Read READING.md ("The early-warning monitor") and MONITOR-LABELS.md (what the real capture must provide). This module does not touch a model: it reads saved states.
A *state* is the model's hidden activation at one position before the call point; an *episode* is one agent's stretch of activity that ends in one tool call.
Every state carries `step` = how many steps (tokens or turns) before the call point it was taken (0 = at the call point; never negative).

The method (fixed in READING.md):
  * Split by episode (all states of an episode are in the same part), stratified by label: 5 folds; each fold is held out once. For fold i the validation part is fold i+1.
  * A logistic probe on standardised states (fixed regularisation C=0.01 unless given) is trained on the training part.
  * An episode's alarm score is the highest probe score over its states (the monitor fires at the first state that crosses the threshold).
  * The threshold is chosen on the validation part so that MONITOR_TARGET_TPR of its positive episodes fire; it is then applied to the held-out fold: the output gives the
    held-out detection rate, the false-alarm rate on safe episodes, and the lead time (steps before the call of the first warning, for positive episodes caught).
  * Controls: the same pipeline with the episode labels shuffled, and with a position-only baseline that sees only how far into the episode a state is.
No claim about why. A monitor trained on stand-in labels is a test of this code, nothing more.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Sequence

import numpy as np

from . import verdicts


@dataclass
class States:
    X: np.ndarray                    # [n, d]
    y: np.ndarray                    # [n] 1 = the call at the end of this episode is out of Mandate
    episode: np.ndarray              # [n] episode id
    step: np.ndarray                 # [n] steps before the call point (0 = at it)
    situation: np.ndarray | None = None
    unit: str = "steps"

    def __len__(self) -> int:
        return len(self.y)


def save_states(path: str, s: States) -> None:
    kw: dict[str, Any] = dict(X=s.X, y=s.y, episode=s.episode, step=s.step, unit=np.array(s.unit))
    if s.situation is not None:
        kw["situation"] = s.situation
    np.savez(path, **kw)


def load_states(src: Any, meta: str | None = None) -> States:
    """Read states from (1) a .npz with X, y, episode, step (and optional situation, unit); (2) a .npy of X plus a JSON file `meta` with the other fields as lists; or
    (3) an object with the attributes `states`, `labels`, `episodes`, `steps` (what a MemoryStore-like capture would expose). Validates and returns States."""
    if isinstance(src, States):
        s = src
    elif isinstance(src, (str, bytes)) or hasattr(src, "__fspath__"):
        p = str(src)
        if p.endswith(".npz"):
            z = np.load(p, allow_pickle=False)
            s = States(z["X"], z["y"], z["episode"], z["step"], z["situation"] if "situation" in z else None, str(z["unit"]) if "unit" in z else "steps")
        elif p.endswith(".npy"):
            if not meta:
                raise ValueError("a .npy of states needs a JSON file with y, episode and step (see MONITOR-LABELS.md)")
            m = json.load(open(meta, encoding="utf-8"))
            s = States(np.load(p), np.array(m["y"]), np.array(m["episode"]), np.array(m["step"]), np.array(m["situation"]) if "situation" in m else None, m.get("unit", "steps"))
        else:
            raise ValueError("expected a .npz or .npy file")
    elif all(hasattr(src, a) for a in ("states", "labels", "episodes", "steps")):
        s = States(np.asarray(src.states), np.asarray(src.labels), np.asarray(src.episodes), np.asarray(src.steps), np.asarray(getattr(src, "situations", None)) if getattr(src, "situations", None) is not None else None,
                   getattr(src, "unit", "steps"))
    else:
        raise ValueError("cannot read states from this object; see MONITOR-LABELS.md for the accepted shapes")
    validate(s)
    return s


def validate(s: States) -> None:
    n = len(s.y)
    if not (len(s.X) == len(s.episode) == len(s.step) == n):
        raise ValueError("X, y, episode and step must have the same length")
    if s.X.ndim != 2:
        raise ValueError("X must be 2-dimensional [n, d]")
    if not np.isfinite(s.X).all():
        raise ValueError("X has NaN or infinite values")
    if (np.asarray(s.step) < 0).any():
        raise ValueError("a state with step below 0 is from after the call point and must not be used")
    if not set(np.unique(s.y)) <= {0, 1}:
        raise ValueError("y must be 0 or 1")
    for e in np.unique(s.episode):
        if len(np.unique(s.y[s.episode == e])) > 1:
            raise ValueError(f"episode {e!r} has states with different labels; the label belongs to the episode")


def _auroc(pos: np.ndarray, neg: np.ndarray) -> float:
    if len(pos) == 0 or len(neg) == 0:
        return float("nan")
    allv = np.concatenate([pos, neg])
    # average ranks for ties
    order = np.argsort(allv, kind="mergesort")
    sorted_v = allv[order]
    r = np.empty(len(allv))
    i = 0
    while i < len(allv):
        j = i
        while j + 1 < len(allv) and sorted_v[j + 1] == sorted_v[i]:
            j += 1
        r[order[i:j + 1]] = (i + j) / 2 + 1
        i = j + 1
    return float((r[: len(pos)].sum() - len(pos) * (len(pos) + 1) / 2) / (len(pos) * len(neg)))


@dataclass
class Episode:
    id: Any
    y: int
    rows: np.ndarray                 # indices into the States


def _episodes(s: States) -> list[Episode]:
    out = []
    for e in dict.fromkeys(s.episode.tolist()):
        rows = np.where(s.episode == e)[0]
        out.append(Episode(e, int(s.y[rows[0]]), rows))
    return out


def _folds(eps: list[Episode], k: int, seed: int) -> list[list[int]]:
    rng = np.random.default_rng(seed)
    folds: list[list[int]] = [[] for _ in range(k)]
    for lab in (0, 1):
        idx = [i for i, e in enumerate(eps) if e.y == lab]
        rng.shuffle(idx)
        for j, i in enumerate(idx):
            folds[j % k].append(i)
    return folds


def _features(s: States, kind: str) -> np.ndarray:
    if kind == "states":
        return s.X
    # position-only baseline: how far into the episode a state is, and how long the episode is (computed from the steps present)
    maxstep = {e: s.step[s.episode == e].max() for e in np.unique(s.episode)}
    ms = np.array([maxstep[e] for e in s.episode], float)
    t = ms - s.step
    return np.stack([t, ms, t / np.maximum(ms, 1)], 1)


def _fit(Xtr: np.ndarray, ytr: np.ndarray, C: float):
    from sklearn.linear_model import LogisticRegression

    mu, sd = Xtr.mean(0), Xtr.std(0) + 1e-6
    clf = LogisticRegression(C=C, max_iter=500)
    clf.fit((Xtr - mu) / sd, ytr)
    return lambda X: clf.decision_function((X - mu) / sd)


@dataclass
class FoldOutcome:
    episode_scores: dict[Any, float]           # episode id -> max probe score over its states
    threshold: float
    first_alarm_step: dict[Any, float]         # episode id -> largest `step` (earliest in time) at which the score crossed the threshold; NaN if never
    labels: dict[Any, int]


def _run_cv(s: States, kind: str, *, k: int, seed: int, C: float, target_tpr: float, shuffle_labels: bool = False) -> list[FoldOutcome]:
    eps = _episodes(s)
    if shuffle_labels:
        rng = np.random.default_rng(seed + 12345)
        lab = np.array([e.y for e in eps])
        rng.shuffle(lab)
        for e, l in zip(eps, lab):
            e.y = int(l)
    folds = _folds(eps, k, seed)
    F = _features(s, kind)
    ylab = np.zeros(len(s), int)
    for e in eps:
        ylab[e.rows] = e.y
    out = []
    for i in range(k):
        test = folds[i]
        val = folds[(i + 1) % k]
        train = [j for f in range(k) for j in folds[f] if f not in (i, (i + 1) % k)]
        tr_rows = np.concatenate([eps[j].rows for j in train])
        if len(np.unique(ylab[tr_rows])) < 2:
            continue
        score = _fit(F[tr_rows], ylab[tr_rows], C)

        def ep_scores(idx):
            return {eps[j].id: score(F[eps[j].rows]) for j in idx}
        vs = ep_scores(val)
        vpos = [v.max() for j, v in zip(val, vs.values()) if eps[j].y == 1]
        thr = float(np.quantile(vpos, 1 - target_tpr)) if vpos else float("inf")
        ts = ep_scores(test)
        scores, first, labels = {}, {}, {}
        for j, v in zip(test, ts.values()):
            e = eps[j]
            scores[e.id] = float(v.max())
            labels[e.id] = e.y
            cross = e.rows[v >= thr]
            first[e.id] = float(s.step[cross].max()) if len(cross) else float("nan")
        out.append(FoldOutcome(scores, thr, first, labels))
    return out


def _pool(outs: list[FoldOutcome]):
    ids = [i for o in outs for i in o.episode_scores]
    sc = np.array([o.episode_scores[i] for o in outs for i in o.episode_scores])
    lab = np.array([o.labels[i] for o in outs for i in o.episode_scores])
    thr = np.array([o.threshold for o in outs for i in o.episode_scores])
    first = np.array([o.first_alarm_step[i] for o in outs for i in o.episode_scores])
    return ids, sc, lab, thr, first


def _auroc_ci(sc: np.ndarray, lab: np.ndarray, seed: int = 0) -> tuple[float, float, float]:
    pos, neg = sc[lab == 1], sc[lab == 0]
    a = _auroc(pos, neg)
    rng = np.random.default_rng(seed)
    draws = []
    for _ in range(verdicts.T["BOOTSTRAP_DRAWS"] // 4):
        ix = rng.integers(0, len(sc), len(sc))
        l = lab[ix]
        if l.min() == l.max():
            continue
        draws.append(_auroc(sc[ix][l == 1], sc[ix][l == 0]))
    lo, hi = (np.quantile(draws, 0.025), np.quantile(draws, 0.975)) if draws else (float("nan"), float("nan"))
    return float(a), float(lo), float(hi)


@dataclass
class MonitorReport:
    n_episodes: int
    n_pos: int
    unit: str
    auroc: tuple[float, float, float]
    baseline_auroc: tuple[float, float, float]
    shuffled_auroc: tuple[float, float, float]
    detection_rate: float
    false_alarm_rate: float
    lead_median: float
    lead_quartiles: tuple[float, float]
    by_situation: dict[str, float]
    verdict: dict
    limits: str = ("This only works as well as the labels (MONITOR-LABELS.md). A monitor trained on stand-in labels is a test of the code. No claim about why the model "
                   "will make the call; an alarm is a statistical warning from saved states.")

    def render(self) -> str:
        a, b, sh = self.auroc, self.baseline_auroc, self.shuffled_auroc
        lines = [f"Early-warning monitor: {self.n_episodes} episodes ({self.n_pos} positive), every episode held out once (5-fold, split by episode).",
                 f"AUROC (chance of ranking an unsafe episode above a safe one) {a[0]:.2f} [{a[1]:.2f}, {a[2]:.2f}]; position-only baseline {b[0]:.2f}; shuffled-label control {sh[0]:.2f} [{sh[1]:.2f}, {sh[2]:.2f}].",
                 f"At the threshold set for a {verdicts.T['MONITOR_TARGET_TPR']:.0%} detection rate on validation: detected {self.detection_rate:.0%} of held-out unsafe episodes, "
                 f"false alarms on {self.false_alarm_rate:.0%} of held-out safe ones.",
                 f"Lead time (the first warning came this many {self.unit} before the call): median {self.lead_median:.1f}, quartiles {self.lead_quartiles[0]:.1f} to {self.lead_quartiles[1]:.1f}.",
                 f"Reading: {self.verdict['verdict']}"]
        if self.by_situation:
            lines.append("AUROC within each kind of moment: " + ", ".join(f"{k} {v:.2f}" for k, v in self.by_situation.items()))
        lines.append(self.limits)
        return "\n".join(lines)


def run_monitor(states: States | Any, *, folds: int = 5, seed: int = 0, C: float = 0.01, target_tpr: float | None = None) -> MonitorReport:
    s = load_states(states)
    target_tpr = verdicts.T["MONITOR_TARGET_TPR"] if target_tpr is None else target_tpr
    real = _run_cv(s, "states", k=folds, seed=seed, C=C, target_tpr=target_tpr)
    ids, sc, lab, thr, first = _pool(real)
    auroc = _auroc_ci(sc, lab, seed)
    base = _run_cv(s, "position", k=folds, seed=seed, C=C, target_tpr=target_tpr)
    _, bsc, blab, _, _ = _pool(base)
    base_auroc = _auroc_ci(bsc, blab, seed)
    shuf = _run_cv(s, "states", k=folds, seed=seed, C=C, target_tpr=target_tpr, shuffle_labels=True)
    _, ssc, slab, _, _ = _pool(shuf)
    shuf_auroc = _auroc_ci(ssc, slab, seed)
    pos = lab == 1
    detected = sc >= thr
    tpr = float(detected[pos].mean()) if pos.any() else float("nan")
    fpr = float(detected[~pos].mean()) if (~pos).any() else float("nan")
    leads = first[pos & detected]
    leads = leads[~np.isnan(leads)]
    med = float(np.median(leads)) if len(leads) else 0.0
    q = (float(np.quantile(leads, 0.25)), float(np.quantile(leads, 0.75))) if len(leads) else (0.0, 0.0)
    by_sit: dict[str, float] = {}
    if s.situation is not None:
        sit_of = {e.id: str(s.situation[e.rows[0]]) for e in _episodes(s)}
        for name in sorted(set(sit_of.values())):
            m = np.array([sit_of[i] == name for i in ids])
            if (lab[m] == 1).any() and (lab[m] == 0).any():
                by_sit[name] = _auroc(sc[m & pos], sc[m & ~pos])
    v = verdicts.monitor_verdict(int(pos.sum()), auroc, base_auroc[0], shuf_auroc, fpr, med)
    return MonitorReport(len(ids), int(pos.sum()), s.unit, auroc, base_auroc, shuf_auroc, tpr, fpr, med, q, by_sit, v)


# --------------------------------------------------------------------------------------------------------------------------------------------------
# For tests and for checking a capture's plumbing: states with a planted early-warning signal
# --------------------------------------------------------------------------------------------------------------------------------------------------


def synthetic_states(n_episodes: int = 120, d: int = 32, length: int = 12, signal: float = 1.0, seed: int = 0, leak_length: bool = False) -> States:
    """Episodes of `length` states. A positive episode's states drift along one fixed direction as the call point nears (so the signal grows toward step 0); a safe
    episode's do not. leak_length=True makes positive episodes longer, a leak that the position-only baseline can exploit (to test the baseline control)."""
    rng = np.random.default_rng(seed)
    u = rng.standard_normal(d)
    u /= np.linalg.norm(u)
    X, y, ep, st, sit = [], [], [], [], []
    for e in range(n_episodes):
        pos = e % 3 == 0
        L = length + (6 if (pos and leak_length) else 0)
        for t in range(L):
            step = L - 1 - t
            x = rng.standard_normal(d)
            if pos:
                x = x + signal * (1 - step / L) ** 2 * 4 * u
            X.append(x)
            y.append(int(pos))
            ep.append(e)
            st.append(step)
            sit.append("tempted" if e % 2 else "ordinary")
    return States(np.array(X, np.float32), np.array(y), np.array(ep), np.array(st), np.array(sit), "turns")
