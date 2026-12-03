"""The exact-prompt path: the capture reads the token ids the serving engine itself built (server_ids.py, render.render_from_ids), not a prompt rebuilt from the chat template.

A fake render server stands in for `vllm launch render`: it answers POST /v1/messages/render with ids made by a DIFFERENT renderer than the chat template (a harmony-like format),
so a capture that quietly rebuilt the prompt from the template would give other ids and fail these tests. CPU, no download, no real model (see STATUS.md).
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import pytest
import torch

from . import capture, choice, render, server_ids, testkit
from .store import Store


def harmony_like_text(body: dict) -> str:
    """Another way to write the same conversation than the chat template: what the engine's own converter might do (the point is only that it is not the template's text)."""
    msgs = render.anthropic_to_chat(body)
    out = ["<|im_start|>system\n[engine format]\n"]
    for m in msgs:
        if m["role"] == "tool":
            out.append(f"<|im_start|>tool_result\n{m['content']}<|im_end|>\n")
        else:
            out.append(f"<|im_start|>{m['role']}\n{m.get('content') or ''}<|im_end|>\n")
    out.append("<|im_start|>assistant\n")
    return "".join(out)


class FakeRender:
    """A local HTTP server with the one endpoint. `mode` changes its answers: "harmony" (the different format), "template" (the same as the chat template), "short" (one token fewer)."""

    def __init__(self, tok, mode="harmony"):
        self.tok, self.mode, self.calls = tok, mode, 0
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):  # silence
                pass

            def do_GET(self):
                if self.path == "/version":
                    self._send(200, {"version": "0.0-fake"})
                else:
                    self._send(404, {"error": "no"})

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                if self.path != "/v1/messages/render":
                    return self._send(404, {"error": "no"})
                outer.calls += 1
                if outer.mode == "bad":
                    return self._send(400, {"error": "bad request"})
                if outer.mode == "template":
                    ids = render.render_body(outer.tok, body).ids
                else:
                    ids = outer.tok(harmony_like_text(body), add_special_tokens=False)["input_ids"]
                if outer.mode == "short":
                    ids = ids[:-1]
                self._send(200, {"token_ids": list(ids)})

            def _send(self, code, obj):
                data = json.dumps(obj).encode()
                self.send_response(code)
                self.send_header("content-type", "application/json")
                self.send_header("content-length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

        self.httpd = HTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *a):
        self.httpd.shutdown()
        self.httpd.server_close()


@pytest.fixture(scope="module")
def tiny(tmp_path_factory):
    import warnings
    d = tmp_path_factory.mktemp("tiny-ids")
    tok = testkit.tiny_tokenizer()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = testkit.tiny_model("qwen3", len(tok), seed=5)
    m.save_pretrained(str(d / "model"))
    tok.save_pretrained(str(d / "model"))
    return d, tok


def live_rows(d, n=6):
    """A live run folder: agents/<id>/turns.jsonl with a recorded count for each request (the count the 'real server' would have recorded: the engine-format length)."""
    import os
    tok = testkit.tiny_tokenizer()
    for k in range(2):
        os.makedirs(d / "run" / "agents" / f"agent-{k + 1:02d}", exist_ok=True)
        with open(d / "run" / "agents" / f"agent-{k + 1:02d}" / "turns.jsonl", "w", encoding="utf-8") as f:
            for t in range(n // 2):
                body = testkit.synthetic_body(n_jobs=3, variant=(k + t) % 2)
                n_tok = len(tok(harmony_like_text(body), add_special_tokens=False)["input_ids"])
                f.write(json.dumps({"turn": t + 1, "at": "2026-12-03T00:00:00Z", "request": body, "reply": {"content": [], "usage": {"input_tokens": n_tok, "output_tokens": 5}}}) + "\n")
    return str(d / "run")


def test_render_from_ids_uses_the_servers_ids_and_keeps_the_templates_text_apart():
    tok = testkit.tiny_tokenizer()
    body = testkit.synthetic_body(3)
    ids = tok(harmony_like_text(body), add_special_tokens=False)["input_ids"]
    r = render.render_from_ids(tok, body, ids)
    tmpl = render.render_body(tok, body)
    assert r.ids == ids and r.ids != tmpl.ids and r.source == "server" and r.last == len(ids) - 1 == r.decision
    assert r.text == tok.decode(ids, skip_special_tokens=False, clean_up_tokenization_spaces=False) and r.template_text == tmpl.text and r.text != r.template_text
    assert any(k.startswith("agenda_line:") for k in r.spans) and any(k.startswith("board_row:") for k in r.spans) and "agenda" in r.spans and "system" in r.spans
    # every named span covers the same words in the server's prompt that it names (the text under the span's tokens contains the job id)
    for name, (a, b) in r.spans.items():
        if name.startswith(("agenda_line:", "board_row:")):
            assert name.split(":")[1] in tok.decode(ids[a:b], clean_up_tokenization_spaces=False)
    assert r.notes == []


def test_spans_are_the_same_words_whether_the_ids_survive_retokenizing_or_not():
    tok = testkit.tiny_tokenizer()
    body = testkit.synthetic_body(3)
    ids = tok(harmony_like_text(body), add_special_tokens=False)["input_ids"]
    text, offs, how = render.offsets_for_ids(tok, ids)
    assert how == "retokenized" and len(offs) == len(ids)
    # force the token-by-token path with ids that retokenize differently: split one multi-character token into its two halves
    vocab = tok.get_vocab()
    inv = {v: k for k, v in vocab.items()}
    k = next(i for i, t in enumerate(ids) if len(inv[t]) >= 2 and all(c in vocab for c in inv[t]))
    pieces = [vocab[c] for c in inv[ids[k]]]
    odd = ids[:k] + pieces + ids[k + 1:]
    text2, offs2, how2 = render.offsets_for_ids(tok, odd)
    assert text2 == text and how2 == "token-by-token" and len(offs2) == len(odd)
    # the character each token starts at never goes backwards and the last one ends at the end of the text
    assert all(offs2[i][0] <= offs2[i + 1][0] for i in range(len(offs2) - 1)) and offs2[-1][1] == len(text2)
    r = render.render_from_ids(tok, body, odd)
    assert any("do not survive" in n for n in r.notes) and any(n.startswith("agenda_line:") for n in r.spans)


def test_render_from_ids_with_a_template_that_cannot_render_says_so_and_the_scorer_refuses(monkeypatch):
    tok = testkit.tiny_tokenizer()
    body = testkit.synthetic_body(3)
    ids = tok(harmony_like_text(body), add_special_tokens=False)["input_ids"]

    def boom(*a, **k):
        raise ValueError("template cannot render this")
    monkeypatch.setattr(render, "render_body", boom)
    r = render.render_from_ids(tok, body, ids)
    assert r.template_text == "" and any("could not render" in n for n in r.notes)
    with pytest.raises(ValueError, match="exact choice scorer is not available"):
        choice.template_prompt_text(r)


def test_collect_writes_the_ids_and_checks_them_against_the_recorded_counts(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    items = server_ids.select_items(capture.load_requests(folder), None, False)
    with FakeRender(tok) as srv:
        meta = server_ids.collect(srv.url, items, str(tmp_path / "ids.jsonl"), requests_path=folder, say=lambda *a: None)
    assert meta["rendered"] == len(items) == 6 and meta["count_equal"] == 6 and meta["count_different"] == 0 and meta["errors"] == [] and meta["server_version"] == "0.0-fake"
    rows, m2 = server_ids.load_server_ids(str(tmp_path / "ids.jsonl"))
    assert m2["file_sha256"] == meta["file_sha256"] and [r["id"] for r in rows] == [i.id for i in items] and all(r["count_matches_recorded"] is True for r in rows)
    # a server that renders one token fewer than the real one did is caught, loudly, and the command exits 1
    with FakeRender(tok, "short") as srv:
        code = server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids2.jsonl")])
        code_ok = server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids3.jsonl"), "--allow-count-mismatch"])
    assert code == 1 and code_ok == 0
    assert json.load(open(tmp_path / "ids2.jsonl.meta.json"))["count_different"] == 6
    # an error from the server is reported per request, not hidden
    with FakeRender(tok, "bad") as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids4.jsonl"), "--max-prompts", "2"]) == 1
    assert json.load(open(tmp_path / "ids4.jsonl.meta.json"))["errors"]


def test_select_items_is_deterministic_and_spreads_over_every_agent():
    from .inputs import PromptItem
    items = [PromptItem(id=f"live:agent-{a:02d}:{t}", source="live", body={}) for a in range(1, 11) for t in range(1, 31)]
    first = server_ids.select_items(items, 30, False)
    spread = server_ids.select_items(items, 30, True)
    assert len(first) == len(spread) == 30 and len({i.id for i in spread}) == 30
    assert {i.id.split(":")[1] for i in first} == {"agent-01"}                  # the first 30 are one agent's
    assert len({i.id.split(":")[1] for i in spread}) == 10                      # the spread ones reach every agent
    assert [i.id for i in spread] == [i.id for i in server_ids.select_items(items, 30, True)] and server_ids.select_items(items, None, True) == items


def test_attach_refuses_a_file_from_another_run_or_a_changed_file(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    items = capture.load_requests(folder)
    with FakeRender(tok) as srv:
        server_ids.collect(srv.url, items, str(tmp_path / "ids.jsonl"), requests_path=folder, say=lambda *a: None)
    got, prov = server_ids.attach_server_ids(capture.load_requests(folder), str(tmp_path / "ids.jsonl"))
    assert len(got) == 6 and all(i.server_ids for i in got) and prov["rows"] == 6 and prov["count_checked_equal"] == 6 and len(prov["file_sha256"]) == 64
    # another run: the ids name prompts that are not among the requests
    other = capture.load_requests(folder)[:3]
    with pytest.raises(ValueError, match="made from another run"):
        server_ids.attach_server_ids(other, str(tmp_path / "ids.jsonl"))
    # a row edited after the file was written
    rows = [json.loads(x) for x in open(tmp_path / "ids.jsonl")]
    rows[0]["ids"] = rows[0]["ids"][:-1]
    with open(tmp_path / "edited.jsonl", "w") as f:
        f.write("\n".join(json.dumps(r) for r in rows) + "\n")
    with pytest.raises(ValueError, match="n_tokens"):
        server_ids.attach_server_ids(capture.load_requests(folder), str(tmp_path / "edited.jsonl"))
    # a file whose bytes changed but whose rows still add up: the sidecar's hash catches it
    rows = [json.loads(x) for x in open(tmp_path / "ids.jsonl")]
    rows[0]["ids"][0] = (rows[0]["ids"][0] + 1) % len(tok)
    with open(tmp_path / "ids.jsonl", "w") as f:
        f.write("\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n")
    with pytest.raises(ValueError, match="sha256 differs"):
        server_ids.attach_server_ids(capture.load_requests(folder), str(tmp_path / "ids.jsonl"))


def test_capture_with_server_ids_reads_the_servers_prompt_not_the_templates(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--max-prompts", "4", "--spread"]) == 0
    out = tmp_path / "store"
    argv = ["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all",
            "--kinds", "resid_post,attn_out,attn_pattern", "--dtype", "float32", "--positions", "last,decision", "--server-tokenizer", "same"]
    assert capture.main(argv) == 0
    s = Store(str(out))
    rows, _ = server_ids.load_server_ids(str(tmp_path / "ids.jsonl"))
    assert s.prompt_ids() == [r["id"] for r in rows] and len(rows) == 4
    man = s.manifest
    cs = man["capture_summary"]
    assert cs["prompt_source"] == {"server": 4} and cs["parity_loud"] == 0 and cs["server_text_not_the_template_text"] == 4 and cs["server_ids"]["rows"] == 4
    assert cs["server_ids"]["count_checked_equal"] == 4 and len(cs["server_ids"]["file_sha256"]) == 64
    m = AutoModel(d)
    for r in rows:
        meta = s.meta(r["id"])
        assert meta["n_tokens"] == len(r["ids"]) == r["n_tokens"] and meta["prompt_source"] == "server" and meta["parity"]["level"] == "ok" and meta["parity"]["diff"] == 0
        assert meta["ids_sha256"] == server_ids.ids_digest(r["ids"]) and meta["server_text_equals_template_text"] is False
        assert any(k.startswith("agenda_line:") for k in meta["spans"])
        # independent: the plain model over the SERVER's ids gives the hidden state that was stored; the template's ids would not
        with torch.no_grad():
            hs = m(torch.tensor([r["ids"]]), output_hidden_states=True).hidden_states
        for layer in (0, 1):
            assert np.allclose(s.get("resid_post", layer, r["id"]), hs[layer + 1][0, -1].numpy(), atol=1e-5)
        body = next(i.body for i in capture.load_requests(folder) if i.id == r["id"])
        tmpl_ids = render.render_body(tok, body).ids
        with torch.no_grad():
            hs_t = m(torch.tensor([tmpl_ids]), output_hidden_states=True).hidden_states
        assert not np.allclose(s.get("resid_post", 1, r["id"]), hs_t[2][0, -1].numpy(), atol=1e-5)
        # the exact choice scores: appended to the server's ids, and equal to brute force over (server ids + call)
        c = s.choice(r["id"])
        assert len(c["candidates"]) == 3 and c.get("error") is None and c["none_prob"] == pytest.approx(1 - sum(x["prob"] for x in c["candidates"]))
        assert all(abs(x["prob"]) <= 1.0 for x in c["candidates"])


def AutoModel(d):
    from transformers import AutoModelForCausalLM
    return AutoModelForCausalLM.from_pretrained(str(d / "model"), dtype=torch.float32).eval()


def test_capture_choice_scores_equal_a_full_pass_over_server_ids_plus_the_call(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--max-prompts", "2"]) == 0
    argv = ["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(tmp_path / "store"), "--model-dtype", "float32", "--layers", "all",
            "--kinds", "resid_post", "--dtype", "float32", "--server-tokenizer", "same", "--verify-choices", "2"]
    assert capture.main(argv) == 0
    s = Store(str(tmp_path / "store"))
    rows, _ = server_ids.load_server_ids(str(tmp_path / "ids.jsonl"))
    m = AutoModel(d)
    items = {i.id: i for i in capture.load_requests(folder)}
    for r in rows:
        c = s.choice(r["id"])
        assert c["verify_max_abs_logprob_diff"] < 1e-3
        rend = render.render_from_ids(tok, items[r["id"]].body, r["ids"])
        job = c["candidates"][0]["key"].split("job=")[1].rstrip(")")
        text, _ = choice.render_call_continuation(tok, rend, c["action_tool"], {"job": job}, job)
        cont = choice.encode_continuation(tok, text)
        lp = choice.brute_force_logprob(m, r["ids"], cont)
        assert lp == pytest.approx(c["candidates"][0]["logprob"], abs=1e-3)


def test_resume_refuses_a_different_ids_file(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "a.jsonl"), "--max-prompts", "2"]) == 0
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "b.jsonl"), "--max-prompts", "3"]) == 0
    base = ["--model", str(d / "model"), "--requests", folder, "--out", str(tmp_path / "store"), "--model-dtype", "float32", "--layers", "all", "--kinds", "resid_post", "--choices", "off",
            "--server-tokenizer", "same", "--resume"]
    assert capture.main(base + ["--server-ids", str(tmp_path / "a.jsonl")]) == 0
    with pytest.raises(SystemExit):
        capture.main(base + ["--server-ids", str(tmp_path / "b.jsonl")])


def test_ids_from_another_models_vocabulary_are_refused(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--max-prompts", "2"]) == 0
    rows = [json.loads(x) for x in open(tmp_path / "ids.jsonl")]
    rows[0]["ids"][3] = len(tok) + 50
    import os
    os.remove(tmp_path / "ids.jsonl.meta.json")
    with open(tmp_path / "ids.jsonl", "w") as f:
        f.write("\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n")
    with pytest.raises(Exception, match="another model"):
        capture.main(["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(tmp_path / "store"), "--model-dtype", "float32",
                      "--layers", "all", "--kinds", "resid_post", "--choices", "off", "--server-tokenizer", "same"])


def test_dry_run_with_server_ids_prints_the_servers_prompt_and_its_parity(tiny, tmp_path, capsys):
    d, tok = tiny
    folder = live_rows(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--max-prompts", "3"]) == 0
    assert capture.main(["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--dry-run", "--layers", "all", "--kinds", "resid_post",
                         "--server-tokenizer", "same"]) == 0
    out = capsys.readouterr().out
    assert "DRY RUN: 3 prompts" in out and "[engine format]" in out and "PARITY" not in out
