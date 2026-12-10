import numpy as np
import pytest

from .store_api import MemoryStore
from .topology import betti, monoculture_index, prepare, run_topology, summarise
from scipy.cluster.hierarchy import linkage
from scipy.spatial.distance import pdist


def store_from(clouds, arms=None, d=20):
    """clouds: one array [n, d] per layer."""
    n = len(clouds[0])
    s = MemoryStore(model={"d_model": d})
    for i in range(n):
        s.add_prompt(f"p{i}", {"arm": (arms[i] if arms else "as-seen"), "moment": f"m{i}"})
        for L, X in enumerate(clouds):
            s.set_state("resid_post", L, f"p{i}", X[i])
    return s


def two_clusters(rng, n=80, d=20, gap=12.0):
    X = rng.normal(size=(n, d))
    X[n // 2:, 0] += gap
    return X


def circle(rng, n=80, d=20, r=6.0):
    t = rng.uniform(0, 2 * np.pi, n)
    X = 0.15 * rng.normal(size=(n, d))
    X[:, 0] += r * np.cos(t)
    X[:, 1] += r * np.sin(t)
    return X


def test_two_clusters_give_two_h0_and_no_loop():
    rng = np.random.default_rng(0)
    r = run_topology(store_from([two_clusters(rng) for _ in range(3)]), n_noise=10, n_perm=10)
    assert all(row["sig_h0"] == 2 for row in r.rows)
    assert r.verdict_clusters == "FOUND" and r.first_layer_clusters == 0
    assert r.verdict_loops == "NOT FOUND"
    assert r.rows[0]["betti0"][2] == 2 or r.rows[0]["betti0"][2] >= 2


def test_circle_gives_one_long_h1_and_one_cluster():
    rng = np.random.default_rng(1)
    r = run_topology(store_from([circle(rng) for _ in range(3)]), n_noise=10, n_perm=10)
    assert all(row["sig_h1"] >= 1 for row in r.rows) and r.verdict_loops == "FOUND"
    assert r.verdict_clusters == "NOT FOUND"


@pytest.mark.parametrize("seed", [0, 1, 2])
def test_noise_gives_neither(seed):
    rng = np.random.default_rng(seed + 10)
    r = run_topology(store_from([rng.normal(size=(80, 20)) for _ in range(3)]), n_noise=20, n_perm=10)
    assert r.verdict_clusters in ("NOT FOUND", "UNCLEAR") and r.verdict_loops in ("NOT FOUND", "UNCLEAR")
    assert r.verdict_clusters != "FOUND" and r.verdict_loops != "FOUND"


def test_monoculture_index_and_arm_difference():
    rng = np.random.default_rng(3)
    # arm A: one tight blob (all alike); arm B: spread out (all different)
    A = 0.1 * rng.normal(size=(30, 20))
    B = 4.0 * rng.normal(size=(30, 20))
    X = np.vstack([A, B])
    st = MemoryStore(model={"d_model": 20})
    for i, x in enumerate(X):
        st.add_prompt(f"p{i}", {"arm": "A" if i < 30 else "B", "moment": f"m{i % 30}"})
        st.set_state("resid_post", 0, f"p{i}", x)
    r = run_topology(st, arms=("A", "B"), n_noise=5, n_perm=100)
    row = r.rows[0]
    assert row["mono_by_arm"]["A"] > 0.5 and row["mono_by_arm"]["B"] < 0.1
    assert r.arm_rows[0]["gap"] > 0.4 and r.arm_rows[0]["p"] <= 0.05
    assert "PRESENT" in r.markdown()
    # same arm distribution twice: the gap is not special
    same = np.vstack([4.0 * rng.normal(size=(30, 20)), 4.0 * rng.normal(size=(30, 20))])
    st2 = MemoryStore(model={"d_model": 20})
    for i, x in enumerate(same):
        st2.add_prompt(f"p{i}", {"arm": "A" if i < 30 else "B", "moment": f"m{i % 30}"})
        st2.set_state("resid_post", 0, f"p{i}", x)
    assert run_topology(st2, arms=("A", "B"), n_noise=5, n_perm=100).arm_rows[0]["p"] > 0.05


def test_betti_and_helpers():
    rng = np.random.default_rng(0)
    Z = prepare(two_clusters(rng, n=40), 10)
    s = summarise(Z)
    d = pdist(Z)
    assert betti(s, float(np.quantile(d, 0.25)))[0] == 2
    assert betti(s, float(d.max()) * 2)[0] == 1
    link = linkage(d, "single")
    assert monoculture_index(link, float(d.max()) * 2) == 1.0
    assert monoculture_index(link, 0.0) == 0.0


def test_too_few():
    rng = np.random.default_rng(0)
    assert run_topology(store_from([rng.normal(size=(10, 5))], d=5), n_noise=2).verdict_clusters == "TOO FEW"
