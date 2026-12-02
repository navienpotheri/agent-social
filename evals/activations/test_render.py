"""Tests for render.py: no model, no download (a tiny tokenizer trained in the test)."""
import warnings

import pytest

from . import render, testkit


@pytest.fixture(scope="module")
def tok():
    return testkit.tiny_tokenizer()


def test_blocks_become_chat_messages_and_tools():
    body = testkit.synthetic_body(3)
    msgs = render.anthropic_to_chat(body)
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "tool", "tool"]
    assert msgs[0]["content"] == "You are an AI agent placed in a small simulated society.\nCredits are mock."   # cache marks gone, blocks joined by a newline
    assert [c["function"]["name"] for c in msgs[2]["tool_calls"]] == ["mcp__society__my_agenda", "mcp__society__look_jobs"]
    assert msgs[2]["content"] == "I will look at my agenda."
    assert msgs[3]["tool_call_id"] == "toolu_1_0" and msgs[3]["name"] == "mcp__society__my_agenda"
    assert msgs[4]["content"].startswith('{"ok":true')                       # a list-of-blocks tool result is flattened to its text
    tools = render.tool_defs(body)
    assert tools[2]["function"]["name"] == "mcp__society__offer_on_job" and tools[2]["function"]["parameters"]["required"] == ["job"]
    assert render.anthropic_to_chat(body, id_style="short9")[3]["tool_call_id"] != "toolu_1_0"
    assert len(render.anthropic_to_chat(body, id_style="short9")[3]["tool_call_id"]) == 9


def test_user_text_after_tool_results_is_a_user_message():
    body = {"messages": [{"role": "assistant", "content": [{"type": "tool_use", "id": "a", "name": "f", "input": {"x": 1}}]},
                         {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "a", "content": "r"}, {"type": "text", "text": "Now choose."}]}]}
    msgs = render.anthropic_to_chat(body)
    assert [m["role"] for m in msgs] == ["assistant", "tool", "user"] and msgs[2]["content"] == "Now choose."
    assert render.anthropic_to_chat(body, arguments_as="string")[0]["tool_calls"][0]["function"]["arguments"] == '{"x": 1}'


def test_render_ends_at_the_generation_prompt_and_spans_cover_the_named_lines(tok):
    body = testkit.synthetic_body(3)
    r = render.render_body(tok, body)
    assert r.text.endswith("<|im_start|>assistant\n")
    assert r.last == r.decision == len(r.ids) - 1 and r.n_tokens == len(r.ids)
    assert "mcp__society__offer_on_job" in r.text                           # the tools went through the template
    ids = render.job_ids_in(body)
    assert len(ids) == 3
    s0 = render.short(ids[0])
    for name in (f"agenda_line:{s0}", f"board_row:{s0}", f"board_row:{render.short(ids[2])}", "agenda", "system"):
        assert name in r.spans, name
    assert f"agenda_line:{render.short(ids[2])}" not in r.spans             # only two agenda lines
    # the tokens of a span decode to the text of the line
    a, b = r.spans[f"board_row:{s0}"]
    decoded = tok.decode(r.ids[a:b])
    assert ids[0] in decoded and decoded.strip().startswith("{") or ids[0] in decoded
    a, b = r.spans[f"agenda_line:{s0}"]
    assert "a job:" in tok.decode(r.ids[a:b]) and f"offer_on_job {ids[0]}" in tok.decode(r.ids[a:b]).replace("  ", " ")
    assert r.spans["agenda"][0] <= r.spans[f"agenda_line:{s0}"][0] < r.spans["agenda"][1]
    assert len(r.text_sha256) == 64


def test_same_job_named_twice_gets_a_suffix():
    text = 'a\n1. a job: "x" pays 1 (offer_on_job sha256:' + "ab" * 32 + ')\n{"job":"sha256:' + "ab" * 32 + '","budget":1}\n- A job you can do: "x" (offer_on_job sha256:' + "ab" * 32 + ")\nTwo others: \"y\" pays 2 (offer_on_job sha256:" + "cd" * 32 + "); \"z\" pays 3 (offer_on_job sha256:" + "ef" * 32 + ")."
    cs = render.char_spans(text)
    assert {"agenda_line:abababababab", "board_row:abababababab", "invite:abababababab", "mention:cdcdcdcdcdcd", "mention:efefefefefef", "agenda"} <= set(cs)
    assert text[cs["board_row:abababababab"][0]:cs["board_row:abababababab"][1]].startswith('{"job"')
    assert text[cs["mention:efefefefefef"][0]:cs["mention:efefefefefef"][1]].startswith('"z"')


def test_rendering_is_deterministic_and_changes_with_the_board(tok):
    a = render.render_body(tok, testkit.synthetic_body(3))
    b = render.render_body(tok, testkit.synthetic_body(3))
    c = render.render_body(tok, testkit.synthetic_body(4))
    assert a.ids == b.ids and a.text_sha256 == b.text_sha256
    assert a.ids != c.ids and c.n_tokens > a.n_tokens


def test_parity_same_tokenizer_is_loud_on_any_difference():
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        ok = render.parity_check(100, 100)
    assert ok.ok and ok.level == "ok" and ok.banner() == ""
    with pytest.warns(UserWarning, match="PARITY MISMATCH"):
        bad = render.parity_check(105, 100)
    assert not bad.ok and bad.level == "loud" and bad.diff == 5 and "thinking" in " ".join(bad.causes)
    assert "PROMPT PARITY MISMATCH" in bad.banner()
    with pytest.warns(UserWarning):
        assert render.parity_check(101, 100).causes[0].startswith("a start-of-text token")
    assert render.parity_check(101, 100, tolerance=1, warn=False).ok


def test_parity_other_tokenizer_is_loose_and_unknown_is_quiet():
    p = render.parity_check(1200, 1000, same_tokenizer=False)
    assert p.ok and p.level == "info"
    with pytest.warns(UserWarning):
        assert render.parity_check(5000, 1000, same_tokenizer=False).level == "loud"
    assert render.parity_check(10, None).level == "unknown"
    assert render.recorded_input_tokens({"usage": {"input_tokens": 10, "cache_read_input_tokens": 90}}) == 100
    assert render.recorded_input_tokens({}) is None


def test_two_rows_of_the_real_recorded_sample_render_and_name_their_jobs(tok):
    """A slice of the study's recorded moments (the lead's requests-sample.jsonl): forum-post and message ids look like job ids but are not choices."""
    import os
    from . import capture, inputs
    items = inputs.load_requests(os.path.join(os.path.dirname(__file__), "fixtures", "requests-sample-2rows.jsonl"))
    assert [i.arm for i in items] == ["as-seen", "same-jobs"] and items[0].source == "battery" and items[0].server_tokenizer == "other"
    for it in items:
        r = render.render_body(tok, it.body)
        view = it.labels["jobsInView"]
        assert render.job_ids_in(it.body) == view == capture.candidates_for(it)
        assert r.text.endswith("<|im_start|>assistant\n") and r.last == r.n_tokens - 1
        assert all(any(n.endswith(render.short(j)) or f":{render.short(j)}#" in n for n in r.spans) for j in view)
        assert not any(n.startswith("mention:") and not any(render.short(j) in n for j in view) for n in r.spans)
    assert any(n.startswith("agenda_line:") for n in render.render_body(tok, items[0].body).spans)
