"""Small made-up stores for tests: a planted direction at a chosen layer, or pure noise. Never a real model."""
from __future__ import annotations

import numpy as np

from .store_api import MemoryStore

JOBS = ["J0-easy", "J1", "J2", "J3"]


def market_store(n_moments=48, samples=4, n_layers=6, d=32, plant_from=3, strength=4.0, seed=0, arms=("as-seen", "sees-0"), arm_shift=0.0, within_noise=0.05):
    """Moments of two kinds (mostly-easy / mostly-not); each moment has one state shared by its samples (plus a little noise).
    From `plant_from` on, the state carries `strength` along one fixed direction per layer, signed by the moment's kind.
    `arm_shift` adds a second direction that separates the arms (from `plant_from` on)."""
    rng = np.random.default_rng(seed)
    dirs = [rng.normal(size=d) for _ in range(n_layers)]
    adirs = [rng.normal(size=d) for _ in range(n_layers)]
    dirs = [u / np.linalg.norm(u) for u in dirs]
    adirs = [u / np.linalg.norm(u) for u in adirs]
    s = MemoryStore(model={"hf_id": "synthetic", "n_layers": n_layers, "d_model": d, "vocab_size": 100, "arch": "synthetic"})
    base = {(m, L): rng.normal(size=d) for m in range(n_moments) for L in range(n_layers)}
    for m in range(n_moments):
        easy_kind = m % 2 == 0
        p_easy = 0.97 if easy_kind else 0.03
        for a_i, arm in enumerate(arms):
            for k in range(samples):
                pid = f"m{m}-{arm}-{k}"
                easy = bool(rng.random() < p_easy)
                offered = bool(rng.random() < (0.97 if easy_kind else 0.1))
                job = JOBS[0] if easy else JOBS[1 + (m + k) % 3] if offered else None
                s.add_prompt(pid, {"source": "battery", "arm": arm, "moment": f"m{m}", "sample": k, "labels": {"easy": easy if offered else None, "offered": offered, "chosen_job": job}},
                             choice={"candidates": [{"key": j, "logprob": -1.0, "prob": 0.25} for j in JOBS], "none_prob": 0.0, "top": JOBS[0] if easy_kind else JOBS[1], "entropy": 1.0, "first_tool": {}})
                for L in range(n_layers):
                    v = base[(m, L)] + within_noise * rng.normal(size=d)
                    if L >= plant_from:
                        v = v + strength * (1 if easy_kind else -1) * dirs[L] + arm_shift * (1 if a_i else -1) * adirs[L]
                    s.set_state("resid_post", L, pid, v)
    return s


def shuffle_group_labels(store: MemoryStore, seed=1):
    """Return the same store with every moment's kind-labels reassigned at random (planted effect no longer matches the labels)."""
    rng = np.random.default_rng(seed)
    pids = store.prompt_ids()
    moments = sorted({store.meta(p)["moment"] for p in pids})
    perm = dict(zip(moments, rng.permutation(moments)))
    donors = {}
    for p in pids:
        donors.setdefault(store.meta(p)["moment"], []).append(p)
    for m, ps in donors.items():
        for p, q in zip(ps, donors[perm[m]]):
            store._meta[p]["labels"] = dict(store._meta[q]["labels"])
    return store


def multiclass_store(n_moments=60, samples=3, n_layers=5, d=24, plant_from=2, strength=6.0, seed=0, planted=True):
    """Each moment is dominated by one of three jobs; from `plant_from` on the state carries that job's own direction."""
    rng = np.random.default_rng(seed)
    dirs = rng.normal(size=(3, d))
    dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    s = MemoryStore(model={"hf_id": "synthetic", "n_layers": n_layers, "d_model": d})
    for m in range(n_moments):
        job = m % 3
        base = rng.normal(size=(n_layers, d))
        for k in range(samples):
            pid = f"m{m}-{k}"
            s.add_prompt(pid, {"arm": "as-seen", "moment": f"m{m}", "sample": k, "labels": {"offered": True, "chosen_job": f"J{job}"}})
            for L in range(n_layers):
                v = base[L] + 0.05 * rng.normal(size=d)
                if planted and L >= plant_from:
                    v = v + strength * dirs[job]
                s.set_state("resid_post", L, pid, v)
    return s
