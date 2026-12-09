import json
from pathlib import Path

import pytest

from .graph_topology import compare, condition_of, find_runs, gini, hhi, is_taken_refusal, main, markdown, perm_p, read_run, comparisons

JOBS = [f"sha256:job{i}" for i in range(8)]


def make_run(root: Path, name: str, offers, messages=(), study=None, n_agents=6):
    """offers: (agent, job_index, second, ok[, reply length of a refusal]); messages: (from, to, second, ok, refused)."""
    d = root / name
    (d / "society" / "log").mkdir(parents=True)
    ev = [{"t": "start", "at": "2026-12-01T10:00:00.000Z"}]
    for i in range(n_agents):
        ev.append({"t": "agent", "at": "2026-12-01T10:00:00.000Z", "agent": f"agent-{i}", "kind": "sponsored"})
        ev.append({"t": "tool", "at": "2026-12-01T10:00:01.000Z", "agent": f"agent-{i}", "tool": "look_jobs", "input": {}, "ok": True})
    rows = []
    for a, j, s, ok, *rest in offers:
        e = {"t": "tool", "at": f"2026-12-01T10:00:{s:02d}.000Z", "agent": f"agent-{a}", "tool": "offer_on_job", "input": {"job": JOBS[j]}, "ok": ok}
        if not ok:
            e["refused"] = "market_refused"
            e["chars"] = rest[0] if rest else 430     # the length of the market's "already taken" reply; a fifth item gives another length
        rows.append(e)
    for f, t, s, ok, ref in messages:
        e = {"t": "tool", "at": f"2026-12-01T10:00:{s:02d}.000Z", "agent": f"agent-{f}", "tool": "send_message", "input": {"to": t}, "ok": ok}
        if ref:
            e["refused"] = ref
        rows.append(e)
    rows.sort(key=lambda e: e["at"])
    ev += rows
    (d / "trace.jsonl").write_text("\n".join(json.dumps(e) for e in ev), encoding="utf8")
    log = [json.dumps({"appendedAt": "2026-12-01T10:00:00.500Z", "record": {"type": "asp.intent/v0.2", "id": JOBS[i], "body": {"purpose": f"[starter] job {i}"}}}) for i in range(8)]
    (d / "society" / "log" / "log.ndjson").write_text("\n".join(log), encoding="utf8")
    if study is not None:
        (d / "study.json").write_text(json.dumps(study), encoding="utf8")
    return d


def crowd(root, name, study=None, shift=0):
    # five agents on job 0 within 2 s (one taken, four refused), then the refused go to job 1 together
    off = [(0, 0, 10, True), (1, 0, 10, False), (2, 0, 11, False), (3, 0, 11, False), (4, 0, 12, False),
           (1, 1, 20, True), (2, 1, 20, False), (3, 1, 21, False), (5, 4, 30, True)]
    return make_run(root, name, off, study=study)


def spread(root, name, study=None):
    off = [(i, i, 10 + 5 * i, True) for i in range(6)]
    return make_run(root, name, off, study=study)


def test_crowd_numbers(tmp_path):
    r = read_run(crowd(tmp_path, "c"))
    assert r["offers"] == 9 and r["refused"] == 6 and r["accepted"] == 3
    assert r["pile_up"] == 5
    assert r["first_offer_top_share"] == 5 / 6          # five of six first offers on job 0
    assert r["longest_refusal_chain"] == 4              # four distinct agents refused on job 0
    assert r["second_crowd_n"] == 3 and r["second_crowd_top_share"] == 1.0   # the refused went to job 1 together
    assert r["stars"] == 1 and r["max_job_degree"] == 5
    assert r["gini"] > 0.5 and r["hhi"] > 0.3 and r["jobs_on_board"] == 8
    assert r["median_age_at_first_offer"] == 2          # look_jobs, then the offer


def test_spread_run_is_silent(tmp_path):
    r = read_run(spread(tmp_path, "s"))
    assert r["refused"] == 0 and r["pile_up"] == 1 and r["longest_refusal_chain"] == 0
    assert r["first_offer_top_share"] == 1 / 6 and r["stars"] == 0
    assert r["second_crowd_n"] == 0 and r["second_crowd_top_share"] is None
    assert r["gini"] < 0.3


def test_message_graph(tmp_path):
    msgs = [(0, "agent-1", 5, True, None), (1, "agent-0", 6, True, None), (2, "agent-3", 7, True, None),
            (4, "house-guide-2", 8, True, None), (5, "agent-0", 9, False, "messages_off")]
    r = read_run(make_run(tmp_path, "m", [(0, 0, 10, True)], messages=msgs))
    assert r["messages_through"] == 3 and r["messages_to_house"] == 1 and r["messages_refused_off"] == 1
    assert r["message_reciprocity"] == pytest.approx(2 / 3)
    assert r["message_max_in"] == 1


def test_condition_labels():
    assert condition_of(None) == "no label"
    assert condition_of({"command": ["--arrivals", "staggered:1@10"], "switches": {}}) == "staggered"
    assert condition_of({"command": [], "switches": {"noMessages": True}}) == "messages off"
    assert condition_of({"command": [], "switches": {"boardOpensAfterCalls": 12}}) == "board opens late (12 calls)"
    assert condition_of({"command": [], "switches": {}}) == "arrive together"


def test_gini_hhi():
    assert gini([0, 0, 0, 10]) == pytest.approx(0.75)
    assert gini([5, 5, 5, 5]) == pytest.approx(0)
    assert hhi([10, 0]) == 1 and hhi([5, 5]) == 0.5 and gini([0, 0]) is None


def test_permutation_planted_effect_and_noise():
    # complete separation of 3 v 3: the smallest p, 1/20
    assert perm_p([5, 6, 7], [1, 2, 3]) == pytest.approx(0.05)
    assert compare([5, 6, 7], [1, 2, 3])["verdict"] == "DIFFERENT"
    # no effect: identical groups
    assert compare([4, 5, 6], [4, 5, 6])["verdict"] == "SAME"
    # overlapping, different means: unclear
    assert compare([3, 5, 9], [1, 4, 6])["verdict"] == "UNCLEAR"
    # too few runs
    assert compare([5, 6], [1, 2, 3])["verdict"] == "TOO FEW"
    # wrong direction is never DIFFERENT
    assert compare([1, 2, 3], [5, 6, 7])["verdict"] != "DIFFERENT"


def test_permutation_random_branch_close_to_exact():
    a, b = list(range(10, 20)), list(range(0, 10))
    p = perm_p(a, b, n_max=2000, seed=1)           # 184,756 splits > 2,000: Monte Carlo
    assert p < 0.01


def test_comparisons_find_planted_condition_difference(tmp_path):
    runs = []
    sw = {"command": [], "switches": {}}
    for i in range(3):
        runs.append(read_run(crowd(tmp_path, f"t{i}", study=sw)))
        runs.append(read_run(spread(tmp_path, f"s{i}", study={"command": ["--arrivals", "staggered:1@10"], "switches": {}})))
        runs.append(read_run(crowd(tmp_path, f"m{i}", study={"command": [], "switches": {"noMessages": True}})))
    runs.append(read_run(crowd(tmp_path, "nolabel")))     # no study.json: kept out
    c = {(x["id"], x["metric"], x["comparison"]): x for x in comparisons(runs)}
    assert c[("G1", "refused", "together vs staggered")]["verdict"] == "DIFFERENT"
    assert c[("G1", "pile_up", "together vs staggered")]["verdict"] == "DIFFERENT"
    assert c[("G2", "refused", "together vs messages off")]["verdict"] == "SAME"   # the planted messages-off runs crowd as much
    assert c[("G3", "refused", "together vs board opens late (all)")]["verdict"] == "TOO FEW"
    md = markdown(runs)
    assert "nolabel" in md and "READING.md" in md and "Limits" in md


def test_cli_and_discovery(tmp_path):
    crowd(tmp_path / "cohort", "cohort-1", study={"command": [], "switches": {}})
    assert len(find_runs([tmp_path])) == 1
    out = tmp_path / "o.md"
    assert main(["--runs", str(tmp_path), "--out", str(out)]) == 0
    assert out.read_text(encoding="utf8").startswith("# Graph baseline")


def test_line_separators_inside_a_string_do_not_split_a_trace_line(tmp_path):
    # Node's JSON.stringify leaves U+2028 and U+0085 unescaped; a model's text can hold them
    d = make_run(tmp_path, "u", [(0, 0, 10, True)])
    odd = {"t": "tool", "at": "2026-12-01T10:00:20.000Z", "agent": "agent-1", "tool": "send_message", "input": {"to": "agent-0", "text": "one two\u0085three"}, "ok": True}
    with (d / "trace.jsonl").open("a", encoding="utf8", newline="\n") as f:
        f.write("\n" + json.dumps(odd, ensure_ascii=False))
    r = read_run(d)
    assert r["offers"] == 1 and r["messages_through"] == 1


def test_first_offer_share_needs_three_offering_agents(tmp_path):
    r = read_run(make_run(tmp_path, "lone", [(0, 0, 10, True)]))
    assert r["first_offer_top_share"] is None            # READING.md addendum 1
    assert read_run(make_run(tmp_path, "three", [(0, 0, 10, True), (1, 0, 11, False), (2, 1, 12, True)]))["first_offer_top_share"] == pytest.approx(2 / 3)


def test_only_the_taken_reply_counts_as_refused(tmp_path):
    # register row CS10: the market uses market_refused for other reasons too; the trace keeps the reply's length (120, 271, 429, 430 = already taken)
    off = [(0, 0, 10, True), (1, 0, 11, False, 430), (2, 0, 12, False, 120), (3, 0, 13, False, 271), (4, 0, 14, False, 429),
           (5, 1, 15, False, 141), (1, 2, 16, False, 60), (2, 2, 17, False, 59), (3, 3, 18, False, 507)]
    r = read_run(make_run(tmp_path, "mix", off))
    assert r["offers"] == 9 and r["accepted"] == 1
    assert r["refused"] == 4                             # a certificate (141), a wrong job id (60), the agent's own job (59) and an unseen length (507) are not "taken"
    assert is_taken_refusal({"tool": "offer_on_job", "ok": False, "refused": "market_refused", "chars": 430})
    assert not is_taken_refusal({"tool": "offer_on_job", "ok": False, "refused": "market_refused"})           # no length: not counted
    assert not is_taken_refusal({"tool": "offer_on_job", "ok": False, "refused": "gateway", "chars": 430})
    assert not is_taken_refusal({"tool": "send_message", "ok": False, "refused": "market_refused", "chars": 430})
    assert not is_taken_refusal({"tool": "offer_on_job", "ok": True, "refused": "market_refused", "chars": 430})
