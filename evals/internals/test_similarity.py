import numpy as np
import pytest

from .similarity import (centred_cosines, centroid_distance, d1_arms, d2_alike, d3_models, d4_shared_direction, linear_cka, procrustes_rotation)
from .store_api import MemoryStore
from .synth import market_store


def test_cka_basics():
    rng = np.random.default_rng(0)
    X = rng.normal(size=(60, 10))
    Q, _ = np.linalg.qr(rng.normal(size=(10, 10)))
    assert linear_cka(X, X) == pytest.approx(1.0)
    assert linear_cka(X, 3.0 * X @ Q) == pytest.approx(1.0, abs=1e-9)       # rotation and scale do not matter
    assert linear_cka(X, rng.normal(size=(60, 25))) < 0.4                   # different width, unrelated
    assert linear_cka(X, np.hstack([X, rng.normal(size=(60, 5))])) > 0.8    # different width, related


def test_procrustes_recovers_rotation():
    rng = np.random.default_rng(1)
    A = rng.normal(size=(50, 6))
    Q, _ = np.linalg.qr(rng.normal(size=(6, 6)))
    B = A @ Q.T
    R = procrustes_rotation(B, A)
    np.testing.assert_allclose(B @ R, A, atol=1e-8)


def test_centroid_and_cosines():
    rng = np.random.default_rng(0)
    a = rng.normal(size=(40, 8))
    assert centroid_distance(a, a + 0.0) == 0
    assert centroid_distance(a, a + 5.0) > 3
    C = centred_cosines(a)
    assert C.shape == (40, 40) and np.allclose(np.diag(C), 1)


def test_d1_arms_planted_and_quiet():
    shift = market_store(n_moments=30, samples=2, d=24, strength=0.0, arm_shift=6.0, seed=1)
    r = d1_arms(shift, "as-seen", "sees-0", n_perm=100)
    assert r.verdict == "DIFFERENT" and r.first_layer in (3,)
    same = market_store(n_moments=30, samples=2, d=24, strength=0.0, arm_shift=0.0, seed=1)
    r0 = d1_arms(same, "as-seen", "sees-0", n_perm=100)
    assert r0.verdict in ("SAME", "UNCLEAR") and r0.verdict != "DIFFERENT"
    assert "PRESENT" in r.markdown()
    tiny = market_store(n_moments=3, samples=2, d=8)
    assert d1_arms(tiny, "as-seen", "sees-0").verdict == "TOO FEW"


def agents_store(shared: float, n_ticks=12, n_agents=6, d=24, seed=0, n_layers=4):
    rng = np.random.default_rng(seed)
    s = MemoryStore(model={"d_model": d, "n_layers": n_layers})
    for t in range(n_ticks):
        tick_vec = rng.normal(size=(n_layers, d))
        for a in range(n_agents):
            pid = f"t{t}-a{a}"
            s.add_prompt(pid, {"source": "live", "tick": t, "agent": f"agent-{a}", "moment": f"t{t}-a{a}"})
            for L in range(n_layers):
                s.set_state("resid_post", L, pid, shared * tick_vec[L] + rng.normal(size=d))
    return s


def test_d2_agents_alike_planted_and_quiet():
    assert d2_alike(agents_store(shared=1.5), n_perm=100).verdict == "FOUND"
    assert d2_alike(agents_store(shared=0.0, seed=2), n_perm=100).verdict == "NOT FOUND"
    assert d2_alike(agents_store(shared=1.0, n_ticks=2), n_perm=50).verdict == "TOO FEW"


def two_models(related: bool, n=60, seed=0, n_layers=4):
    rng = np.random.default_rng(seed)
    dA, dB = 24, 40
    PA, PB = rng.normal(size=(6, dA)), rng.normal(size=(6, dB))
    sa, sb = MemoryStore(model={"d_model": dA}), MemoryStore(model={"d_model": dB})
    for i in range(n):
        z = rng.normal(size=6)
        easy = bool(z[0] > 0)
        for s, P, d in ((sa, PA, dA), (sb, PB, dB)):
            pid = f"p{i}"
            if pid not in s.prompt_ids():
                s.add_prompt(pid, {"moment": f"m{i // 3}", "labels": {"easy": easy}})
            for L in range(n_layers):
                zz = z if related else rng.normal(size=6)
                s.set_state("resid_post", L, pid, 2 * zz @ P + 0.3 * rng.normal(size=d))
    return sa, sb


def test_d3_cross_model_cka():
    a, b = two_models(True)
    assert d3_models(a, b, n_perm=100).verdict == "FOUND"
    a, b = two_models(False, seed=3)
    assert d3_models(a, b, n_perm=100).verdict == "NOT FOUND"
    a, b = two_models(True, n=10)
    assert d3_models(a, b).verdict == "TOO FEW"


def test_d4_shared_direction():
    a, b = two_models(True, n=90, n_layers=3)
    r = d4_shared_direction(a, b, "easy", k=8, n_perm=20, folds=4)
    assert r.verdict == "FOUND", r.rows
    a, b = two_models(False, n=90, seed=5, n_layers=3)
    r0 = d4_shared_direction(a, b, "easy", k=8, n_perm=20, folds=4)
    assert r0.verdict != "FOUND"
