import json

import numpy as np

from .cluster_meaning import Pairs, labels_of, main, read, small_groups, table
from .store import Store, StoreWriter

LAYERS = [0, 1, 2]


def make_store(path, labels, states):
    """states[position] is (moments, hidden); every layer holds the same states."""
    positions = list(states)
    w = StoreWriter(str(path), {"hf_id": "stand-in"}, {"resid_post": {"layers": LAYERS, "positions": positions, "dtype": "float32"}})
    for n, (agent, job, board) in enumerate(labels):
        row = {"id": f"p{n:03d}", "agent": agent, "labels": {"chosen_job": job}, "n_prompt_tokens": 1000 + 7 * (n % 11),
               "spans": {f"board_row:{r}": [0, 1] for r in board.split()}}
        w.add(row, {("resid_post", layer): np.stack([states[p][n] for p in positions]) for layer in LAYERS})
    w.finalize()
    return Store(str(path))


def crossed(n=60):
    """Jobs, boards and agents crossed, so that each can be told from the others."""
    return [(f"agent-{k % 7}", f"job{k % 5}", ["aa bb", "bb aa", "cc dd"][(k // 5) % 3]) for k in range(n)]


def planted(labels, key, rng, dim=24):
    """States that depend on one label (0 agent, 1 job, 2 board) and on noise."""
    values = sorted({row[key] for row in labels})
    centre = {v: rng.normal(size=dim) * 3 for v in values}
    return np.stack([centre[row[key]] + rng.normal(size=dim) for row in labels])


def test_the_labels_of_a_stored_prompt():
    meta = {"agent": "agent-01", "labels": {"chosen_job": "sha256:ab"}, "spans": {"board_row:aaa#0": 1, "board_row:aaa#1": 1, "board_row:bbb": 1, "agenda_line:ccc": 1}}
    assert labels_of(meta) == {"job": "sha256:ab", "board": "aaa bbb", "agent": "agent-01", "agenda_names_job": False}
    assert labels_of({**meta, "labels": {"chosen_job": "sha256:ccc"}})["agenda_names_job"]
    assert labels_of({"agent": "a"})["board"] == ""


def test_each_planted_label_is_found_and_the_others_are_not(tmp_path):
    rng = np.random.default_rng(1)
    labels = crossed()
    store = make_store(tmp_path / "s", labels, {"last": planted(labels, 1, rng), "decision": planted(labels, 2, rng)})
    job = read(store, "last", n_perm=100)["summary"]
    board = read(store, "decision", n_perm=100)["summary"]
    assert job["job"]["verdict"] == "FOUND" and job["board"]["verdict"] != "FOUND" and job["agent"]["verdict"] != "FOUND"
    assert board["board"]["verdict"] == "FOUND" and board["job"]["verdict"] != "FOUND"
    assert job["job"]["median_gap"] > 0.5 > abs(job["board"]["median_gap"])


def test_a_moment_without_a_board_is_left_out(tmp_path):
    labels = crossed(30) + [("agent-x", "job0", "")]
    store = make_store(tmp_path / "s", labels, {"last": planted(labels, 1, np.random.default_rng(2))})
    r = read(store, "last", n_perm=20)
    assert (r["moments"], r["with_a_board"]) == (31, 30)


def test_a_contrast_with_no_pairs_reads_too_few(tmp_path):
    labels = [(f"agent-{k}", f"job{k % 5}", ["aa", "bb", "cc"][k % 3]) for k in range(30)]  # no agent acts twice
    store = make_store(tmp_path / "s", labels, {"last": planted(labels, 1, np.random.default_rng(5))})
    agent = read(store, "last", n_perm=20)["summary"]["agent"]
    assert (agent["verdict"], agent["median_gap"]) == ("TOO FEW", None)


def test_the_contrasts_hold_the_other_labels_apart():
    pairs = Pairs([{"job": "j1", "board": "b1", "agent": "a"}, {"job": "j1", "board": "b1", "agent": "a"}, {"job": "j1", "board": "b2", "agent": "c"}], n_perm=0)
    shared, not_shared = pairs.contrasts["job"]
    # pairs (0,1) (0,2) (1,2): the first shares the board too, so it counts for neither side of the job contrast
    assert shared[0].tolist() == [0, 1, 1] and not_shared[0].tolist() == [0, 0, 0]


def test_a_small_group_of_one_job_is_lifted_over_chance():
    rng = np.random.default_rng(3)
    X = np.concatenate([rng.normal(size=(30, 8)) * 0.01, rng.normal(size=(6, 8)) * 0.001 + 10])
    group = small_groups(X)
    assert len(set(group[30:])) == 1 and group[30] >= 0 and (group[:30] == -1).sum() > 20
    labels = [{"job": f"j{k % 5}", "board": f"b{k % 3}", "agent": f"a{k % 10}"} for k in range(30)] + [{"job": "mine", "board": f"b{k % 3}", "agent": f"z{k}"} for k in range(6)]
    pairs = Pairs(labels, n_perm=200)
    together = ((group[pairs.i] == group[pairs.j]) & (group[pairs.i] >= 0)).astype(np.float32)
    lifts = pairs.lifts(together)
    assert lifts["job"]["lift"] > 3 and lifts["job"]["p"] < 0.05 and lifts["agent"]["share"] == 0


def test_the_command_writes_the_numbers_and_the_table(tmp_path, capsys):
    labels = crossed(30)
    rng = np.random.default_rng(4)
    for folder, name in (("qwen3-8-27b", "qwen3-8-27b-decision"), ("qwen3-8-27b-noreasoning", "qwen3-8-27b-noreasoning-decision")):
        make_store(tmp_path / folder / name, labels, {"last": planted(labels, 1, rng), "decision": planted(labels, 1, rng)})
    assert main(["--captures", str(tmp_path), "--out", str(tmp_path / "out"), "--only", "qwen", "--n-perm", "50"]) == 0
    numbers = json.loads((tmp_path / "out" / "numbers.json").read_text(encoding="utf8"))
    assert list(numbers["qwen"]) == ["last", "once", "decision"]
    assert "| qwen | once | 3 |" in capsys.readouterr().out
    assert "FOUND" in table(numbers)
