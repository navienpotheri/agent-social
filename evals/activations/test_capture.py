"""End to end: save a tiny random model and tokenizer to a folder, run the capture command on it, read the store back, resume, dry-run. CPU, no download."""
import json
import os
import warnings

import numpy as np
import pytest
import torch

from . import capture, render, testkit
from .store import Store


@pytest.fixture(scope="module")
def tiny_dir(tmp_path_factory):
    d = tmp_path_factory.mktemp("tiny")
    tok = testkit.tiny_tokenizer()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        m = testkit.tiny_model("qwen3", len(tok), seed=3)
    m.save_pretrained(str(d / "model"))
    tok.save_pretrained(str(d / "model"))
    rows = testkit.synthetic_requests(4, n_jobs=3)
    testkit.write_jsonl(str(d / "requests.jsonl"), rows)
    return d


def args(d, out, *extra):
    return ["--model", str(d / "model"), "--requests", str(d / "requests.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all", *extra]


def test_capture_matches_an_independent_forward_pass_and_choices_are_stored(tiny_dir, tmp_path):
    out = tmp_path / "store"
    assert capture.main(args(tiny_dir, out, "--kinds", "resid_post,resid_pre,attn_out,mlp_out,attn_pattern", "--dtype", "float32", "--positions", "last,decision", "--attn-per-head")) == 0
    s = Store(str(out))
    assert s.model["hf_id"].endswith("model") and s.model["n_layers"] == 3 and s.model["d_model"] == 32 and s.model["vocab_size"] > 0 and s.model["revision"]
    man = s.manifest
    assert man["schema"] == "asp-activations/0" and man["n_prompts"] == 4 and man["tool"]["name"] and man["capture"]["versions"]["torch"]
    assert s.kinds() == ["resid_post", "resid_pre", "attn_out", "mlp_out"] and s.layers("resid_post") == [0, 1, 2] and s.positions("resid_post") == ["last", "decision"]
    assert s.prompt_ids() == ["as-seen/m0/s0", "as-seen/m1/s1", "as-seen/m0/s2", "as-seen/m1/s3"]
    meta = s.meta("as-seen/m0/s0")
    assert meta["source"] == "battery" and meta["arm"] == "as-seen" and meta["positions"]["last"] == meta["n_tokens"] - 1 == meta["positions"]["decision"]
    assert any(k.startswith("agenda_line:") for k in meta["spans"]) and meta["labels"]["offered"] is True and meta["parity"]["level"] == "unknown"
    # independent: re-render, run the plain model, compare the hidden states at the last token
    tok = testkit.tiny_tokenizer()
    from transformers import AutoModelForCausalLM, AutoTokenizer
    m = AutoModelForCausalLM.from_pretrained(str(tiny_dir / "model"), dtype=torch.float32).eval()
    tk = AutoTokenizer.from_pretrained(str(tiny_dir / "model"))
    for pid in s.prompt_ids()[:2]:
        body = next(r["body"] for r in testkit.synthetic_requests(4, n_jobs=3) if r["id"] == pid)
        r = render.render_body(tk, body)
        assert r.n_tokens == s.meta(pid)["n_tokens"] and r.text_sha256 == s.meta(pid)["text_sha256"]
        with torch.no_grad():
            hs = m(torch.tensor([r.ids]), output_hidden_states=True).hidden_states
        for layer in (0, 1):
            assert np.allclose(s.get("resid_post", layer, pid), hs[layer + 1][0, -1].numpy(), atol=1e-5)
            assert np.allclose(s.get("resid_pre", layer, pid, "decision"), hs[layer][0, -1].numpy(), atol=1e-5)
        assert np.allclose(s.get("resid_post", 0, pid, "last"), s.get("resid_post", 0, pid, "decision"))
    # attention: [heads, spans], one column per named span, in the row's order, mass in [0, 1]
    names, att = s.attention("as-seen/m0/s0", 1)
    assert names == list(meta["spans"]) and att.shape == (4, len(names)) and (att >= 0).all() and (att <= 1.0001).all()
    # exact choices
    c = s.choice("as-seen/m0/s0")
    assert len(c["candidates"]) == 3 and c["none_prob"] == pytest.approx(1 - sum(x["prob"] for x in c["candidates"])) and c["verify_max_abs_logprob_diff"] < 1e-3
    assert set(c["first_tool"]) == {t["name"] for t in testkit.TOOLS} and c["action_tool"].endswith("offer_on_job") and c["top"].startswith("offer_on_job(job=sha256:")
    assert os.path.exists(out / "_partial") and Store(str(out)).prompt_ids()


def test_resume_does_nothing_twice_and_refuses_a_different_capture(tiny_dir, tmp_path):
    out = tmp_path / "store"
    base = args(tiny_dir, out, "--kinds", "resid_post", "--choices", "off")
    assert capture.main(base + ["--max-prompts", "2"]) == 0
    assert Store(str(out)).prompt_ids() == ["as-seen/m0/s0", "as-seen/m1/s1"]
    with pytest.raises(SystemExit):
        capture.main(base)                                   # a finished store: needs --resume
    assert capture.main(base + ["--resume"]) == 0
    s = Store(str(out))
    assert s.prompt_ids() == ["as-seen/m0/s0", "as-seen/m1/s1", "as-seen/m0/s2", "as-seen/m1/s3"]
    first = s.get("resid_post", 1, "as-seen/m0/s0").copy()
    s.close()                                                 # Windows will not replace a file that a reader holds open
    assert capture.main(base + ["--resume"]) == 0           # nothing left to do
    s2 = Store(str(out))
    assert np.array_equal(s2.get("resid_post", 1, "as-seen/m0/s0"), first)
    s2.close()
    with pytest.raises(SystemExit, match="different capture"):
        capture.main(args(tiny_dir, out, "--kinds", "resid_post", "--choices", "off", "--dtype", "float32", "--resume"))
    assert Store(str(out)).choice("as-seen/m0/s0") is None


def test_float16_storage_and_layer_selection(tiny_dir, tmp_path):
    out = tmp_path / "store"
    assert capture.main(["--model", str(tiny_dir / "model"), "--requests", str(tiny_dir / "requests.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "0,-1",
                         "--kinds", "resid_post", "--positions", "last", "--choices", "off"]) == 0
    s = Store(str(out))
    assert s.layers("resid_post") == [0, 2] and s.positions("resid_post") == ["last"] and s.manifest["kinds"]["resid_post"]["dtype"] == "float16"
    assert s.matrix("resid_post", 2, s.prompt_ids()).shape == (4, 32)


def test_unavailable_kind_is_skipped_with_a_note(tiny_dir, tmp_path, capsys):
    out = tmp_path / "store"
    assert capture.main(args(tiny_dir, out, "--kinds", "resid_post,router,mixer_out", "--choices", "off")) == 0
    err = capsys.readouterr().err
    assert "not available" in err and Store(str(out)).kinds() == ["resid_post"]


def test_dry_run_prints_prompts_tokens_and_estimates_and_writes_nothing(tiny_dir, tmp_path, capsys):
    out = tmp_path / "never"
    assert capture.main(["--model", str(tiny_dir / "model"), "--requests", str(tiny_dir / "requests.jsonl"), "--out", str(out), "--dry-run", "--layers", "every:2", "--kinds", "resid_post,attn_out"]) == 0
    text = capsys.readouterr().out
    assert "DRY RUN: 4 prompts" in text and "tokens=" in text and "estimated store size" in text and "estimated time" in text and "<|im_start|>assistant" in text
    assert not out.exists()


def test_a_parity_mismatch_is_loud_and_recorded(tiny_dir, tmp_path, capsys):
    rows = testkit.synthetic_requests(2)
    rows2 = []
    for r in rows:   # a live-turn shaped file whose recorded count is wrong
        rows2.append({"turn": len(rows2) + 1, "at": "x", "request": {**r["body"], "model": "qwen-local"}, "reply": {"content": [{"type": "tool_use", "id": "t", "name": "mcp__society__offer_on_job", "input": {"job": r["labels"]["chosen_job"]}}],
                                                                                                                             "usage": {"input_tokens": 7, "output_tokens": 3}}})
    os.makedirs(tmp_path / "run" / "agents" / "agent-01")
    testkit.write_jsonl(str(tmp_path / "run" / "agents" / "agent-01" / "turns.jsonl"), rows2)
    out = tmp_path / "store"
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert capture.main(["--model", str(tiny_dir / "model"), "--requests", str(tmp_path / "run"), "--out", str(out), "--model-dtype", "float32", "--layers", "all", "--choices", "off"]) == 0
    err = capsys.readouterr().err
    assert "PROMPT PARITY MISMATCH" in err
    s = Store(str(out))
    assert s.prompt_ids() == ["live:agent-01:1", "live:agent-01:2"] and s.meta("live:agent-01:1")["parity"]["level"] == "loud" and s.meta("live:agent-01:1")["parity"]["recorded"] == 7
    m = s.meta("live:agent-01:1")
    assert m["source"] == "live" and m["agent"] == "agent-01" and m["tick"] == 1 and m["labels"]["offered"] is True and m["labels"]["chosen_job"].startswith("sha256:")
    assert s.manifest["capture_summary"]["parity_loud"] == 2
    with pytest.raises(SystemExit):
        capture.main(["--model", str(tiny_dir / "model"), "--requests", str(tmp_path / "run"), "--out", str(tmp_path / "strict"), "--model-dtype", "float32", "--strict-parity", "--choices", "off"])


def test_max_tokens_skips_and_records_long_prompts(tiny_dir, tmp_path):
    out = tmp_path / "store"
    assert capture.main(args(tiny_dir, out, "--kinds", "resid_post", "--choices", "off", "--max-tokens", "50")) == 0
    s = Store(str(out))
    assert s.prompt_ids() == [] and len(s.manifest["capture_summary"]["skipped_too_long"]) == 4


def test_dump_modules_loads_the_config_only(tiny_dir, tmp_path, capsys):
    assert capture.main(["--model", str(tiny_dir / "model"), "--dump-modules", "--out", str(tmp_path / "modules.txt")]) == 0
    assert "model.layers.0.self_attn.q_proj" in open(tmp_path / "modules.txt").read() and '"n_layers": 3' in capsys.readouterr().out


@pytest.mark.parametrize("arch,kinds", [
    ("gpt_oss", "resid_post,attn_out,mlp_out,attn_pattern,router"),
    ("qwen3_5_moe_text", "resid_post,attn_out,mlp_out,attn_pattern,router"),
    ("qwen3_moe", "resid_post,mlp_out,attn_pattern,router"),
    ("gemma3_text", "resid_post,attn_out,mlp_out,attn_pattern"),
    ("nemotron_h", "resid_post,mixer_out,attn_pattern"),
])
def test_other_architectures_end_to_end(arch, kinds, tmp_path):
    """Hybrid, mixture-of-experts and Mamba models through the whole command, including exact choices (the prompt state is copied, not cropped, for these)."""
    tok = testkit.tiny_tokenizer()
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            m = testkit.tiny_model(arch, len(tok), seed=1)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"cannot build {arch}: {e}")
    d = tmp_path / "m"
    m.save_pretrained(str(d))
    tok.save_pretrained(str(d))
    testkit.write_jsonl(str(tmp_path / "r.jsonl"), testkit.synthetic_requests(2, n_jobs=2))
    out = tmp_path / "store"
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        assert capture.main(["--model", str(d), "--requests", str(tmp_path / "r.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all", "--kinds", kinds,
                             "--dtype", "float32", "--positions", "last"]) == 0
    s = Store(str(out))
    pid = s.prompt_ids()[0]
    assert s.model["n_layers"] == 3 and len(s.prompt_ids()) == 2
    for k in kinds.split(","):
        if k in ("attn_pattern", "router"):
            continue
        assert k in s.kinds(), (k, s.kinds())
        assert s.get(k, s.layers(k)[0], pid).shape == (32,) and np.isfinite(s.get(k, s.layers(k)[0], pid)).all()
    c = s.choice(pid)
    assert len(c["candidates"]) == 2 and c["verify_max_abs_logprob_diff"] < 1e-3 and "error" not in c, c.get("error")
    if "router" in kinds:
        assert s.router_layers() == [0, 1, 2]
        ids, w = s.router(pid, 1)
        assert ids.shape == (1, 2) and w.shape == (1, 2) and ((ids >= 0) & (ids < 4)).all()
    if arch in ("qwen3_5_moe_text", "nemotron_h"):
        assert s.attention_layers() == [1]                 # only the full-attention / attention block has an attention matrix
    elif "attn_pattern" in kinds:
        assert s.attention_layers() == [0, 1, 2]
    if "attn_pattern" in kinds:
        names, att = s.attention(pid, s.attention_layers()[0])
        assert att.shape == (1, len(names)) and (att >= 0).all()
