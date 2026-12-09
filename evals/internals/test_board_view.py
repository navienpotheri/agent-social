import json
from pathlib import Path

from .board_view import board_in_view, main, read_run

A, B, C = ("sha256:" + ch * 64 for ch in "abc")


def board(*ids, cut=False):
    text = '{"ok":true,"result":[' + ",".join(f'{{"job":"{j}","poster":"house","purpose":"x"}}' for j in ids)
    return text[:-10] if cut else text + "]}"


def look(call_id, text):
    return [{"role": "assistant", "content": [{"type": "tool_use", "id": call_id, "name": "mcp__society__look_jobs", "input": {}}]},
            {"role": "user", "content": [{"type": "tool_result", "tool_use_id": call_id, "content": [{"type": "text", "text": text}]}]}]


def offer(job, messages):
    return {"turn": 2, "request": {"messages": messages}, "reply": {"content": [{"type": "tool_use", "id": "o", "name": "mcp__society__offer_on_job", "input": {"job": job}}]}}


def make(tmp_path: Path, agents: dict) -> Path:
    d = tmp_path / "run"
    d.mkdir()
    (d / "trace.jsonl").write_text("", encoding="utf8")
    for name, turns in agents.items():
        folder = d / "agents" / name
        folder.mkdir(parents=True)
        (folder / "turns.jsonl").write_text("\n".join(json.dumps(t) for t in turns), encoding="utf8")
    return d


def test_the_latest_board_in_view_counts_and_a_cut_reply_is_still_read():
    messages = look("1", board(A, B)) + look("2", board(C, B, cut=True))
    assert board_in_view({"messages": messages}) == [C, B]


def test_a_refused_look_does_not_replace_the_board():
    messages = look("1", board(A, B)) + look("2", "Refused (bad_input): page is not an argument of look_jobs.")
    assert board_in_view({"messages": messages}) == [A, B]


def test_counts_beside_equal_odds(tmp_path):
    d = make(tmp_path, {
        "agent-01": [offer(A, look("1", board(A, B)))],          # first row
        "agent-02": [offer(A, look("1", board(A, B)))],          # first row
        "agent-03": [offer(B, look("1", board(A, B, C, "sha256:" + "d" * 64)))],  # second row
        "agent-04": [offer(C, [])],                              # no board in view
        "agent-05": [{"turn": 1, "request": {"messages": []}, "reply": {"content": []}}],  # never offered
    })
    r = read_run(d)
    assert (r["first_offers"], r["on_a_row_in_view"], r["most_chosen_job_first_offers"]) == (4, 3, 2)
    assert (r["first_row_taken"], r["first_row_equal_odds"]) == (2, 1.2)      # 1/2 + 1/2 + 1/4
    assert (r["most_chosen_taken"], r["most_chosen_equal_odds"]) == (2, 1.2)
    assert r["row_of_pick"] == {1: 2, 2: 1}


def posted(*rows):
    """A board with a poster on each row: (job id, poster)."""
    return '{"ok":true,"result":[' + ",".join(f'{{"job":"{j}","poster":"{p}","budget":5}}' for j, p in rows) + "]}"


def agenda(job):
    return [{"role": "assistant", "content": [{"type": "tool_use", "id": "g", "name": "mcp__society__my_agenda", "input": {}}]},
            {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "g", "content": f'{{"ok":true,"next":["A job you can do (offer_on_job {job})"]}}'}]}]


def test_every_pick_is_read_against_the_rows_left_and_by_kind_of_poster(tmp_path):
    D = "sha256:" + "d" * 64
    rows = look("1", posted((A, "ann"), (B, "bob"), (C, "house"), (D, "house")))
    d = make(tmp_path, {
        # takes the top row, then the top of what is left, then the second house job, which its agenda named
        "agent-01": [offer(A, rows), offer(B, rows), offer(D, rows + agenda(D))],
        # a retry of the same job is not a new choice; a job off the board is not a row
        "agent-02": [offer(B, rows), offer(B, rows), offer("sha256:" + "e" * 64, rows)],
    })
    e = read_run(d)["every_pick"]
    assert e["offers"] == 6
    assert (e["all"]["picks"], e["all"]["top"], e["all"]["equal_odds"]) == (4, 2, 1.3)      # 1/4 + 1/3 + 1/2 + 1/4
    assert (e["later"]["picks"], e["later"]["top"], e["later"]["equal_odds"]) == (2, 1, 0.8)  # 1/3 + 1/2
    assert (e["not_named"]["picks"], e["not_named"]["top"], e["named_picks_on_a_row"]) == (3, 2, 1)
    assert (e["agent_rows"]["picks"], e["agent_rows"]["top"], e["agent_rows"]["equal_odds"]) == (2, 1, 1.0)  # with one row of a kind left there is no choice
    assert (e["house_rows"]["picks"], e["house_rows"]["top"], e["house_rows"]["jobs_that_were_first"]) == (1, 0, 1)
    assert not e["all"]["above"]


def test_above_equal_odds_needs_more_than_two_spreads(tmp_path):
    rows = look("1", posted((A, "ann"), (B, "bob"), (C, "house")))
    d = make(tmp_path, {f"agent-{i:02d}": [offer(A, rows)] for i in range(1, 13)})
    e = read_run(d)["every_pick"]
    assert (e["all"]["top"], e["all"]["equal_odds"], e["all"]["above"]) == (12, 4.0, True)


def test_the_models_own_words_do_not_name_a_job(tmp_path):
    rows = look("1", posted((A, "ann"), (B, "bob")))
    said = [{"role": "assistant", "content": [{"type": "text", "text": f"I will offer_on_job {A}"}]}]
    d = make(tmp_path, {"agent-01": [offer(A, rows + said)]})
    assert read_run(d)["every_pick"]["named_picks_on_a_row"] == 0


def test_the_command_and_a_run_without_prompts(tmp_path, capsys):
    d = make(tmp_path, {})
    out = tmp_path / "o.json"
    assert main(["--runs", str(d), "--json", str(out)]) == 0
    assert json.loads(out.read_text(encoding="utf8"))[0]["first_offers"] == 0
    assert "no recorded prompts" in capsys.readouterr().out
