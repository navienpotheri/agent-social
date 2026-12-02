import numpy as np
import pytest

from .probes import LinearProbe, make_folds, probe_layer, run_all, run_probe, verdict_from_layers
from .store_api import MemoryStore
from .synth import market_store, multiclass_store, shuffle_group_labels


PLANT = dict(n_moments=80, samples=3, d=24, strength=6.0, arms=("as-seen",))
FAST = dict(n_perm=30, folds=5, pca_dim=12)


def test_planted_direction_found_at_its_layer():
    r = run_probe(market_store(**PLANT), "easy", **FAST)
    # planted at layer 3; a chance pass at layer 2 (1 in 30 shuffles) may start the run one layer early, never earlier
    assert r.verdict == "FOUND" and r.first_layer in (2, 3)
    assert r.rows[4]["acc"] > r.rows[0]["acc"] + 0.15
    assert "PRESENT" in r.markdown() and "USES" in r.markdown()


@pytest.mark.parametrize("seed", [3, 4, 5])
def test_noise_is_silent(seed):
    r = run_probe(market_store(**{**PLANT, "strength": 0.0}, seed=seed), "easy", **FAST)
    assert r.verdict in ("NOT FOUND", "UNCLEAR")                      # never FOUND
    assert not any(r.rows[i]["passes"] and r.rows[i + 1]["passes"] for i in range(len(r.rows) - 1))


def test_shuffled_labels_give_chance():
    st = shuffle_group_labels(market_store(seed=4, **PLANT))
    assert run_probe(st, "easy", **FAST).verdict != "FOUND"


def test_arm_contrast_and_offered():
    st = market_store(n_moments=40, samples=2, d=24, strength=0.0, arm_shift=6.0, seed=5)
    r = run_probe(st, "arm", arm_a="as-seen", arm_b="sees-0", **FAST)
    assert r.verdict == "FOUND" and r.first_layer in (2, 3)
    quiet = market_store(n_moments=40, samples=2, d=24, strength=0.0, arm_shift=0.0, seed=5)
    assert run_probe(quiet, "arm", arm_a="as-seen", arm_b="sees-0", **FAST).verdict != "FOUND"


def test_which_job_planted_and_not():
    r = run_probe(multiclass_store(), "which_job", **FAST)
    assert r.verdict == "FOUND" and r.first_layer == 2 and len(r.classes) == 3
    assert run_probe(multiclass_store(planted=False, seed=1), "which_job", **FAST).verdict != "FOUND"


def test_grouping_matters():
    # every moment has its own random state and its own label: an ungrouped split recognises the moment, a grouped one cannot
    rng = np.random.default_rng(0)
    n_m, per = 30, 8
    X = np.repeat(rng.normal(size=(n_m, 40)), per, axis=0) + 0.01 * rng.normal(size=(n_m * per, 40))
    y = np.repeat(rng.integers(0, 2, n_m), per)
    groups = [f"m{i}" for i in range(n_m) for _ in range(per)]
    kw = dict(n_perm=20, n_boot=20, pca_dim=None)
    assert probe_layer(X, y, groups, grouped=False, **kw)["acc"] > 0.9
    assert probe_layer(X, y, groups, grouped=True, **kw)["acc"] < 0.7


def test_folds_keep_groups_together():
    groups = [f"g{i % 10}" for i in range(100)]
    f = make_folds(groups, 5, 0)
    for g in set(groups):
        assert len({f[i] for i, x in enumerate(groups) if x == g}) == 1
    assert len(set(f)) == 5


def test_too_few():
    st = MemoryStore.from_arrays([f"p{i}" for i in range(10)], {0: np.random.default_rng(0).normal(size=(10, 4))},
                                 [{"moment": f"m{i % 3}", "labels": {"easy": i % 2 == 0}} for i in range(10)])
    assert run_probe(st, "easy", **FAST).verdict == "TOO FEW"


def test_verdict_rule_edges():
    ok = lambda l, p=True: {"layer": l, "acc": 0.9 if p else 0.5, "null_mean": 0.5, "passes": p}
    cl = {"0": 20, "1": 20}
    assert verdict_from_layers([ok(0), ok(1, False), ok(2), ok(3)], 40, 10, cl) == ("UNCLEAR", None)
    assert verdict_from_layers([ok(0, False), ok(1), ok(2), ok(3)], 40, 10, cl) == ("FOUND", 1)
    assert verdict_from_layers([ok(0, False), ok(1, False)], 40, 10, cl)[0] == "NOT FOUND"
    assert verdict_from_layers([ok(0)], 40, 10, cl) == ("FOUND", 0)       # fewer than three layers: all of them must pass
    assert verdict_from_layers([ok(0)], 40, 4, cl)[0] == "TOO FEW"


def test_direction_matches_planted_axis():
    rng = np.random.default_rng(0)
    u = rng.normal(size=32); u /= np.linalg.norm(u)
    y = np.repeat([0, 1], 100)
    X = rng.normal(size=(200, 32)) + 3 * np.outer(2 * y - 1, u)
    d = LinearProbe(pca_dim=16).fit(X, y).direction()
    assert abs(float(d @ u)) > 0.8


def test_run_all_includes_arm_contrast():
    res = run_all(market_store(n_moments=12, samples=2, d=24, n_layers=3, plant_from=1), **FAST)
    assert [r.target for r in res][:3] == ["easy", "offered", "which_job"] and "arm" in res[-1].target
