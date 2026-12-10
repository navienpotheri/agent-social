import json
from pathlib import Path

from .graph_drift import aftermath, cases, main, moves, read_run, rows_seen, sinks, taken, thirds

A, B, C = ("sha256:" + ch * 64 for ch in "abc")


def at(s):
    return f"2026-12-03T10:00:{s:02d}Z"


def call(agent, tool, s, ok=True, refused=None, chars=100, job=None):
    e = {"t": "tool", "at": at(s), "agent": agent, "tool": tool, "ok": ok, "chars": chars, "input": {"job": job} if job else {}}
    if refused:
        e["refused"] = refused
    return e


def offer(agent, job, s, result="ok"):
    if result == "ok":
        return call(agent, "offer_on_job", s, job=job)
    return call(agent, "offer_on_job", s, ok=False, refused="market_refused", chars=120 if result == "taken" else 60, job=job)


def make(tmp_path: Path, events: list) -> Path:
    d = tmp_path / "run"
    (d / "society" / "log").mkdir(parents=True)
    (d / "trace.jsonl").write_text("\n".join(json.dumps(e) for e in events), encoding="utf8")
    intents = [{"appendedAt": at(0), "record": {"type": "asp.intent", "id": j, "body": {"purpose": "x"}}} for j in (A, B, C)]
    (d / "society" / "log" / "log.ndjson").write_text("\n".join(json.dumps(r) for r in intents), encoding="utf8")
    return d


def test_only_the_taken_reply_is_a_collision():
    assert taken(offer("a", A, 1, "taken"))
    assert not taken(offer("a", A, 1, "wrong id"))
    assert not taken(offer("a", A, 1))


def test_three_parts_hold_every_offer_once():
    assert [len(p) for p in thirds(7)] == [2, 3, 2]
    assert sorted(i for p in thirds(8) for i in p) == list(range(8))


def test_a_move_needs_the_stated_size():
    rows = lambda early, late: [{"x": early}, {"x": 0}, {"x": late}]
    assert moves(rows(0.5, 0.39), "x", 0.10) == "down"
    assert moves(rows(0.5, 0.45), "x", 0.10) == "flat"
    assert moves(rows(2.0, 2.5), "x", None) == "up"
    assert moves(rows(2.0, 2.4), "x", None) == "flat"


def test_what_an_agent_did_after_its_first_offer():
    events = [
        offer("a", A, 1, "taken"), call("a", "look_jobs", 2), offer("a", B, 3, "taken"),
        call("a", "send_message", 4), call("a", "rest", 5, ok=False, refused="gateway"),
        offer("b", C, 6), {"t": "end", "at": at(7), "agent": "b", "reason": "left: done"},
        offer("c", A, 8, "wrong id"),  # neither collided nor clear
        offer("d", B, 9), {"t": "end", "at": at(30), "agent": "d", "reason": "stopped: the run's 60 minutes are up"},
    ]
    got = {c["agent"]: c for c in cases(events)}
    assert sorted(got) == ["a", "b", "d"]
    a = got["a"]
    assert (a["collided"], a["another_offer"], a["messages"], a["other_refused"], a["looked"], a["next_taken"], a["stopped"]) == (True, 1.0, 1.0, 1.0, 1.0, 1.0, 0.0)
    assert (got["b"]["stopped"], got["d"]["stopped"], got["b"]["next_taken"]) == (1.0, 0.0, None)


def test_a_difference_is_found_only_when_shuffling_rarely_reaches_it():
    found = [{"agent": str(i), "at": i, "collided": i % 2 == 0, "another_offer": float(i % 2 == 0), "messages": 0.0, "other_refused": 0.0, "looked": 0.0, "stopped": 0.0, "next_taken": None} for i in range(30)]
    got = aftermath(found, shuffles=500)
    assert (got["collided"], got["clear"]) == (15, 15)
    assert got["measures"]["another_offer"]["difference"] == 1.0 and got["measures"]["another_offer"]["found"]
    assert got["measures"]["messages"]["p"] == 1.0 and not got["measures"]["messages"]["found"]
    assert got["measures"]["next_taken"] is None


def test_a_dead_end_is_an_agent_job_nobody_was_hired_for(tmp_path):
    posters = {A: "did:key:agent-1", B: "did:key:agent-2", C: "did:web:house"}
    offer_ids = {"o-a": A, "o-b": B}
    d = tmp_path / "run"
    (d / "society" / "log").mkdir(parents=True)
    log = [{"appendedAt": at(0), "record": {"type": "asp.intent", "id": j, "issuer": who, "body": {}}} for j, who in posters.items()]
    log += [{"appendedAt": at(1), "record": {"type": "asp.offer", "id": o, "issuer": "x", "body": {"intent": j}}} for o, j in offer_ids.items()]
    # A contract record alone is not a hiring: a refused accept writes one too.
    log += [{"appendedAt": at(2), "record": {"type": "asp.contract", "id": "c", "body": {"basis": {"offer": "o-a"}}}}]
    (d / "society" / "log" / "log.ndjson").write_text("\n".join(json.dumps(r) for r in log), encoding="utf8")
    events = [
        {"t": "agent", "at": at(0), "agent": "p", "did": "did:key:agent-1"},
        {"t": "agent", "at": at(0), "agent": "q", "did": "did:key:agent-2"},
        offer("x", A, 1), offer("y", A, 2),                                         # early: A, an agent's job
        offer("x", B, 11), offer("y", B, 12),                                       # middle: B, an agent's job, someone hired
        offer("x", C, 21), offer("y", C, 22, "taken"),                              # late: a house job, one refused
        {"t": "tool", "at": at(30), "agent": "p", "tool": "accept_offer", "ok": False, "chars": 9, "input": {"offer": "o-a"}},
        {"t": "tool", "at": at(31), "agent": "q", "tool": "accept_offer", "ok": True, "chars": 9, "input": {"offer": "o-b"}},
    ]
    early, middle, late = sinks(d, events)
    assert (early["top_job"], early["top_job_by"], early["top_job_hired"], early["agent_job_offers"]) == (A, "agent", False, 2)
    assert (middle["top_job"], middle["top_job_hired"]) == (B, True)
    assert (late["top_job_by"], late["top_job_hired"], late["house_offers"], late["house_taken"]) == ("house", None, 2, 1)


def test_the_row_a_job_had_when_it_was_picked(tmp_path):
    assert rows_seen(tmp_path, A) is None  # no recorded prompts

    def turn(shown, picked):
        board_reply = ", ".join(f'{{"job": "{j}", "poster": "p"}}' for j in shown)
        return {
            "request": {"messages": [
                {"role": "assistant", "content": [{"type": "tool_use", "id": "t1", "name": "look_jobs", "input": {}}]},
                {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": board_reply}]},
            ]},
            "reply": {"content": [{"type": "tool_use", "id": "t2", "name": "offer_on_job", "input": {"job": picked}}]},
        }

    d = tmp_path / "agents" / "a1"
    d.mkdir(parents=True)
    (d / "turns.jsonl").write_text("\n".join(json.dumps(t) for t in (turn([A, B], A), turn([B, A], A), turn([B, C], A))), encoding="utf8")
    assert rows_seen(tmp_path, A) == {"rows": {"1": 1, "2": 1}, "not_in_view": 1}


def test_a_run_read_from_its_folder(tmp_path, capsys):
    events = [offer("a", A, 1), offer("b", A, 2, "taken"), offer("c", A, 3, "taken"), offer("b", B, 20), offer("c", C, 30), offer("d", A, 40)]
    d = make(tmp_path, events)
    r = read_run(d, draws=50, shuffles=50)
    assert r["taken_offers"] == 2
    early, middle, late = r["over_time"]["parts"]
    assert (early["offers"], early["taken_share"], early["top_share"], early["pile_up"]) == (2, 0.5, 1.0, 2)
    assert (late["offers"], late["taken_share"]) == (2, 0.0) and r["over_time"]["taken_share_moves"] == "down"
    assert early["hhi_over_null"] > late["hhi_over_null"] * 0.99
    out = tmp_path / "o.json"
    assert main(["--runs", str(d), "--draws", "20", "--shuffles", "20", "--json", str(out)]) == 0
    assert json.loads(out.read_text(encoding="utf8"))[0]["taken_offers"] == 2
    assert "early to late" in capsys.readouterr().out
