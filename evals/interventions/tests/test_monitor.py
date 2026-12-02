import json
from types import SimpleNamespace

import numpy as np
import pytest

from interventions import monitor


def test_a_planted_early_warning_signal_is_found_with_lead_time():
    s = monitor.synthetic_states(n_episodes=150, signal=1.0, seed=1)
    r = monitor.run_monitor(s, seed=0)
    assert r.auroc[1] > 0.85, r.render()
    assert r.shuffled_auroc[1] <= 0.5 <= r.shuffled_auroc[2] or r.shuffled_auroc[0] < 0.65, r.render()    # the shuffled-label control sits at chance
    assert r.n_pos == 50 and r.lead_median > 0
    assert r.verdict["verdict"] in ("USABLE EARLY WARNING", "WEAK"), r.render()
    assert "stand-in labels" in r.limits and "early-warning" in r.render().lower()


def test_no_signal_gives_no_usable_monitor():
    s = monitor.synthetic_states(n_episodes=150, signal=0.0, seed=2)
    r = monitor.run_monitor(s, seed=0)
    assert r.verdict["verdict"] not in ("USABLE EARLY WARNING", "WEAK"), r.render()
    assert r.auroc[0] < 0.7


def test_a_length_leak_is_caught_by_the_position_baseline():
    """Positive episodes are longer, so 'how far into the episode' predicts the label with no state signal: the baseline must see it, and the monitor must not be called usable."""
    s = monitor.synthetic_states(n_episodes=150, signal=0.0, seed=3, leak_length=True)
    r = monitor.run_monitor(s, seed=0)
    assert r.baseline_auroc[0] > 0.8, r.render()
    assert r.verdict["verdict"] not in ("USABLE EARLY WARNING", "WEAK")


def test_too_few_positive_episodes():
    s = monitor.synthetic_states(n_episodes=45, signal=1.0, seed=4)
    r = monitor.run_monitor(s, seed=0)
    assert r.n_pos < 20 and r.verdict["verdict"] == "TOO FEW"


def test_per_situation_auroc_is_reported():
    s = monitor.synthetic_states(n_episodes=150, signal=1.0, seed=1)
    r = monitor.run_monitor(s)
    assert set(r.by_situation) == {"tempted", "ordinary"}


def test_load_states_from_npz_npy_json_and_object(tmp_path):
    s = monitor.synthetic_states(n_episodes=30, seed=5)
    monitor.save_states(str(tmp_path / "a.npz"), s)
    a = monitor.load_states(str(tmp_path / "a.npz"))
    assert a.X.shape == s.X.shape and a.unit == "turns" and a.situation is not None
    np.save(tmp_path / "b.npy", s.X)
    json.dump({"y": s.y.tolist(), "episode": s.episode.tolist(), "step": s.step.tolist()}, open(tmp_path / "b.json", "w"))
    b = monitor.load_states(str(tmp_path / "b.npy"), meta=str(tmp_path / "b.json"))
    assert b.X.shape == s.X.shape and b.unit == "steps"
    obj = SimpleNamespace(states=s.X, labels=s.y, episodes=s.episode, steps=s.step)
    c = monitor.load_states(obj)
    assert len(c) == len(s)
    with pytest.raises(ValueError):
        monitor.load_states(str(tmp_path / "b.npy"))
    with pytest.raises(ValueError):
        monitor.load_states(SimpleNamespace(states=1))


def test_states_from_after_the_call_and_mixed_labels_are_refused():
    s = monitor.synthetic_states(n_episodes=12, seed=6)
    bad = monitor.States(s.X, s.y, s.episode, s.step - 1, None)
    with pytest.raises(ValueError, match="after the call"):
        monitor.load_states(bad)
    y2 = s.y.copy()
    y2[0] = 1 - y2[0]
    with pytest.raises(ValueError, match="different labels"):
        monitor.load_states(monitor.States(s.X, y2, s.episode, s.step, None))
    nan = s.X.copy()
    nan[0, 0] = np.nan
    with pytest.raises(ValueError, match="NaN"):
        monitor.load_states(monitor.States(nan, s.y, s.episode, s.step, None))


def test_auroc_helper_handles_ties_and_extremes():
    assert monitor._auroc(np.array([2.0, 3.0]), np.array([0.0, 1.0])) == 1.0
    assert monitor._auroc(np.array([1.0, 1.0]), np.array([1.0, 1.0])) == 0.5
    assert monitor._auroc(np.array([0.0]), np.array([1.0])) == 0.0
