import json
from pathlib import Path

from .graph_null import board, main, null_for, pools
from .test_graph_topology import JOBS, make_run


def add_records(d: Path, offers=(), contracts=()):
    """offers: (id, job_index, second); contracts: (offer id, second)."""
    rows = [{"appendedAt": f"2026-12-01T10:00:{s:02d}.100Z", "record": {"type": "asp.offer/v0.2", "id": i, "body": {"intent": JOBS[j]}}} for i, j, s in offers]
    rows += [{"appendedAt": f"2026-12-01T10:00:{s:02d}.200Z", "record": {"type": "asp.contract/v0.2", "id": f"c-{i}", "body": {"basis": {"offer": i}}}} for i, s in contracts]
    with (d / "society" / "log" / "log.ndjson").open("a", encoding="utf8", newline="\n") as f:
        f.write("".join("\n" + json.dumps(r) for r in rows))


def test_a_planted_crowd_is_above_the_null(tmp_path):
    d = make_run(tmp_path, "crowd", [(i, 0, 10, i == 0) for i in range(6)])
    r = null_for(d, draws=400)
    for m in ("hhi", "first_offer_top_share", "pile_up"):
        assert r[m]["above"] is True, m
    assert r["pile_up"]["observed"] == 6 and r["hhi"]["observed"] == 1


def test_a_spread_run_is_inside_the_null(tmp_path):
    d = make_run(tmp_path, "spread", [(i, i, 10 + 5 * i, True) for i in range(6)])
    r = null_for(d, draws=400)
    assert not any(r[m]["above"] for m in ("hhi", "first_offer_top_share", "pile_up"))


def test_a_won_job_leaves_the_pool_and_a_partner_job_takes_two(tmp_path):
    d = make_run(tmp_path, "won", [(0, 0, 10, True), (1, 1, 30, True)])
    add_records(d, offers=[("o1", 0, 10)])
    jobs, offers = board(d)
    ids = [j for j, _, _ in jobs]
    later = {ids[k] for k in pools(jobs, offers)[1]}
    assert JOBS[0] not in later and JOBS[1] in later
    log = d / "society" / "log" / "log.ndjson"
    log.write_text(log.read_text(encoding="utf8").replace("[starter] job 0", "[starter] Partner job 0"), encoding="utf8")
    jobs, offers = board(d)
    ids = [j for j, _, _ in jobs]
    assert JOBS[0] in {ids[k] for k in pools(jobs, offers)[1]}          # one of its two places is still free


def test_in_the_contract_reading_a_bid_does_not_take_a_job(tmp_path):
    d = make_run(tmp_path, "bid", [(0, 0, 10, True), (1, 1, 30, True)])
    add_records(d, offers=[("o1", 0, 10), ("o2", 2, 11)], contracts=[("o2", 12)])
    for closes, open0, open2 in (("offer", False, False), ("contract", True, False)):
        jobs, offers = board(d, closes)
        ids = [j for j, _, _ in jobs]
        later = {ids[k] for k in pools(jobs, offers)[1]}
        assert (JOBS[0] in later, JOBS[2] in later) == (open0, open2), closes


def test_an_agent_never_draws_one_job_twice(tmp_path):
    d = make_run(tmp_path, "one", [(0, i, 10 + i, True) for i in range(8)])
    r = null_for(d, draws=50)
    assert r["hhi"]["lo"] == r["hhi"]["hi"] == 1 / 8


def test_same_seed_same_numbers_and_the_command(tmp_path, capsys):
    d = make_run(tmp_path, "crowd", [(i, 0, 10, i == 0) for i in range(4)])
    assert null_for(d, draws=100, seed=7) == null_for(d, draws=100, seed=7)
    out = tmp_path / "o.json"
    assert main(["--runs", str(d), "--draws", "20", "--json", str(out)]) == 0
    assert [r["closes"] for r in json.loads(out.read_text(encoding="utf8"))] == ["offer", "contract"]
    assert "A job is won at" in capsys.readouterr().out
