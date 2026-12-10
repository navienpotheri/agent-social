"""The exact choice scorer against brute force and against sampling, on tiny models (no download)."""
import math
import warnings

import pytest
import torch

from . import render, testkit
from .adapters import adapter_for
from .choice import Scorer, brute_force_logprob, entropy_bits, render_call_continuation, resolve_action_tool, score_choices

VOCAB = 64


def build(arch, **over):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return testkit.tiny_model(arch, VOCAB, **over)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"cannot build {arch}: {e}")


def conts_for():
    g = torch.Generator().manual_seed(5)
    shared = torch.randint(4, VOCAB, (4,), generator=g).tolist()
    return [shared + torch.randint(4, VOCAB, (n,), generator=g).tolist() for n in (3, 5, 1, 6)] + [shared + [7, 8], shared + [7, 9, 9]]


@pytest.mark.parametrize("arch,mode", [("llama", "crop"), ("llama", "copy"), ("llama", "recompute"), ("qwen3", "auto"), ("gpt_oss", "auto"), ("qwen3_5_text", "auto"), ("qwen3_moe", "auto"),
                                      ("gemma3_text", "auto")])
def test_cached_scores_equal_brute_force(arch, mode):
    m = build(arch)
    ad = adapter_for(m)
    g = torch.Generator().manual_seed(2)
    prompt = torch.randint(4, VOCAB, (15,), generator=g).tolist()
    sc = Scorer(m, prompt, mode=mode, layer_types=ad.layer_types)
    conts = conts_for()
    got = sc.score(conts)
    want = [brute_force_logprob(m, prompt, c) for c in conts]
    assert max(abs(a - b) for a, b in zip(got, want)) < 1e-4, (arch, mode, got, want)
    again = sc.score(conts[::-1])                  # the prompt state is not damaged by scoring: a second call gives the same numbers
    assert max(abs(a - b) for a, b in zip(again, want[::-1])) < 1e-4
    single = sc.score([conts[0]])
    assert abs(single[0] - want[0]) < 1e-4
    assert sc.score([[conts[0][0]]])[0] == pytest.approx(brute_force_logprob(m, prompt, [conts[0][0]]), abs=1e-4)


@pytest.fixture(scope="module")
def setup():
    tok = testkit.tiny_tokenizer()
    body = testkit.synthetic_body(3)
    r = render.render_body(tok, body)
    return tok, body, r


def tiny_for(tok, arch="qwen3", **over):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return testkit.tiny_model(arch, len(tok), **over)


def test_the_call_continuation_is_a_straight_continuation_of_the_prompt(setup):
    tok, body, r = setup
    tool = resolve_action_tool(body)
    assert tool == "mcp__society__offer_on_job"
    jid = render.job_ids_in(body)[1]
    text, notes = render_call_continuation(tok, r, tool, {"job": jid}, jid)
    assert notes == [] and text.startswith("<tool_call>") and text.endswith(jid + '"')
    assert f'"name": "{tool}", "arguments": {{"job": "{jid}"' in text
    with pytest.raises(ValueError):
        resolve_action_tool({"tools": [{"name": "a"}, {"name": "b"}]})


def test_score_choices_agrees_with_brute_force_and_is_a_distribution(setup):
    tok, body, r = setup
    m = tiny_for(tok)
    sc = Scorer(m, r.ids)
    row = score_choices(m, tok, body, r, sc, verify=True)
    assert row["n_candidates"] == 3 and row["action_tool"] == "mcp__society__offer_on_job"
    total = sum(c["prob"] for c in row["candidates"])
    assert 0 <= total <= 1 and row["none_prob"] == pytest.approx(1 - total) and row["verify_max_abs_logprob_diff"] < 1e-3   # float32 sums of ~40 log-probabilities of a random model (about -700)
    ids = render.job_ids_in(body)
    for c, jid in zip(row["candidates"], ids):
        assert c["key"] == f"offer_on_job(job={jid})"
        text, _ = render_call_continuation(tok, r, row["action_tool"], {"job": jid}, jid)
        want = brute_force_logprob(m, r.ids, tok(text, add_special_tokens=False)["input_ids"])
        assert c["logprob"] == pytest.approx(want, abs=1e-3) and c["prob"] == pytest.approx(math.exp(want), rel=1e-3, abs=1e-12)
    # first tool: every tool listed, each a probability; the action tool's mass is at least the sum over its candidates (they are a subset of its calls)
    assert set(row["first_tool"]) == {t["name"] for t in body["tools"]}
    assert row["offer_prob"] + 1e-6 >= total
    assert row["first_tool_other"] == pytest.approx(1 - sum(row["first_tool"].values()), abs=1e-9)
    assert all(c["cond"] is None or c["cond"] <= 1 + 1e-4 for c in row["candidates"])
    assert row["top"] in [c["key"] for c in row["candidates"]] and row["entropy"] <= math.log2(3) + 1e-9
    assert entropy_bits([1, 1, 1, 1]) == pytest.approx(2.0)


def test_prompt_without_a_job_board_has_no_candidates(setup):
    tok, _, _ = setup
    body = testkit.synthetic_body(3)
    body["messages"] = [{"role": "user", "content": "hello"}]
    r = render.render_body(tok, body)
    m = tiny_for(tok)
    row = score_choices(m, tok, body, r, Scorer(m, r.ids))
    assert row["candidates"] == [] and row["none_prob"] == 1.0 and row["top"] is None and row["entropy"] == 0.0 and row["first_tool"]


def short_body():
    """A short prompt with three jobs named J1..J3 (short ids keep the toy training fast), two tools."""
    return {"system": "You pick a job.", "tools": [{"name": "mcp__society__offer_on_job", "input_schema": {}}, {"name": "mcp__society__rest", "input_schema": {}}],
            "messages": [{"role": "user", "content": [{"type": "text", "text": "Open jobs: J1 (verse), J2 (count), J3 (tidy). Choose."}]}]}


def test_a_model_taught_to_choose_gives_probabilities_that_match_sampling(setup):
    """Teach a tiny model to pick between three offers and one other call with known odds, then compare the scorer's probabilities with how often sampling picks each.
    Both read the same trained model, so what is tested is that the scorer measures what sampling does (the training only has to make the numbers non-trivial)."""
    tok, _, _ = setup
    body = short_body()
    r = render.render_body(tok, body)
    torch.manual_seed(0)
    m = tiny_for(tok, hidden_size=64, intermediate_size=128, num_hidden_layers=2)
    m.train()
    tool = resolve_action_tool(body)
    ids = ["J1", "J2", "J3"]
    texts = [render_call_continuation(tok, r, tool, {"job": j}, j)[0] for j in ids] + [render_call_continuation(tok, r, "mcp__society__rest", {}, "mcp__society__rest")[0]]
    conts = [tok(t, add_special_tokens=False)["input_ids"] for t in texts]
    odds = torch.tensor([0.45, 0.30, 0.15, 0.10])
    opt = torch.optim.AdamW(m.parameters(), lr=5e-3)
    P = len(r.ids)
    for step in range(250):
        choice = torch.multinomial(odds, 12, replacement=True).tolist()
        L = max(len(conts[c]) for c in choice)
        x = torch.zeros((12, P + L), dtype=torch.long)
        y = torch.full((12, P + L), -100)
        for b, c in enumerate(choice):
            seq = r.ids + conts[c]
            x[b, :len(seq)] = torch.tensor(seq)
            y[b, P:len(seq)] = torch.tensor(conts[c])
        logits = m(input_ids=x).logits
        loss = torch.nn.functional.cross_entropy(logits[:, :-1].reshape(-1, logits.shape[-1]), y[:, 1:].reshape(-1), ignore_index=-100)
        opt.zero_grad()
        loss.backward()
        opt.step()
    m.eval()
    sc = Scorer(m, r.ids)
    row = score_choices(m, tok, body, r, sc, verify=True, candidate_ids=ids)
    probs = [c["prob"] for c in row["candidates"]]
    rest = row["first_tool"]["mcp__society__rest"]
    assert sum(probs) > 0.5 and row["verify_max_abs_logprob_diff"] < 1e-3, f"the toy model did not learn the task (probs {probs}): the test cannot judge the scorer"
    N, L = 1800, max(len(c) for c in conts)
    counts = [0] * 4
    torch.manual_seed(11)
    with torch.no_grad():
        for _ in range(3):
            out = m.generate(input_ids=torch.tensor([r.ids]), do_sample=True, top_k=0, top_p=1.0, temperature=1.0, max_new_tokens=L, num_return_sequences=N // 3, pad_token_id=0)
            for s in out[:, P:].tolist():
                for k, c in enumerate(conts):
                    if s[:len(c)] == c:
                        counts[k] += 1
    # the rest call is scored by name (first_tool), the offers by id: both are prefixes of the sampled text
    for k, (p, c) in enumerate(zip(probs + [rest], counts)):
        f = c / N
        assert abs(f - p) <= 4 * math.sqrt(max(p * (1 - p), 1e-4) / N) + 0.01, f"outcome {k}: scorer says {p:.3f}, sampling says {f:.3f}"


def test_the_nemotron_adapter_scores_candidates_as_a_block_and_serves_the_model_without_the_step_size_clamp():
    """transformers 5.22.2 builds the Mamba mixer with `time_step_limit = (time_step_min, inf)` = (0.001, inf) and applies it in the chunked path only; the model is trained and served with (0, inf)
    (NVIDIA's code, mamba_ssm, vLLM). Read with the library's floor, the model gives the very id its agent wrote a probability that falls with the length of the prompt (evals/activations/STATUS.md)."""
    m = build("nemotron_h")
    mixers = [x for x in m.modules() if hasattr(x, "time_step_limit")]
    assert mixers, "this transformers version has no step-size limit on its Mamba mixers: read the adapter's comment before trusting this test"
    for x in mixers:
        x.time_step_limit = (0.001, float("inf"))                    # what transformers 5.22.2 builds
    ad = adapter_for(m)
    assert ad.scoring_feed == "block" and ad.scoring_feed_alternatives == ("single",)       # measured on the real weights; the capture falls back to one token at a time if a library's block is not exact
    assert all(tuple(x.time_step_limit) == (0.0, float("inf")) for x in mixers)
    assert ad.dt_limit_was == {(0.001, float("inf")): len(mixers)}
    assert any("step-size clamp" in n and str(len(mixers)) in n for n in ad.notes)
    again = adapter_for(m)                                           # already what the model is served with: nothing to change, nothing to say
    assert again.dt_limit_was == {} and not any("step-size clamp" in n for n in again.notes)
    for x in mixers:                                                 # a library that leaves it unset (None) is left alone
        x.time_step_limit = None
    assert adapter_for(m).dt_limit_was == {} and all(x.time_step_limit is None for x in mixers)


def test_for_a_mamba_hybrid_at_least_one_way_of_feeding_a_candidate_is_exact_on_this_library():
    """Which of the two is exact depends on the transformers version (5.10.2: one token at a time; 5.22.2 on the real weights: together, and with the step-size clamp removed both). If neither is, the
    cached scores of this library are not the model's: do not read a Nemotron capture made with it."""
    m = build("nemotron_h")
    ad = adapter_for(m)
    g = torch.Generator().manual_seed(2)
    prompt = torch.randint(4, VOCAB, (14,), generator=g).tolist()
    conts = conts_for()
    want = [brute_force_logprob(m, prompt, c) for c in conts]
    worst = {f: max(abs(a - b) for a, b in zip(Scorer(m, prompt, layer_types=ad.layer_types, feed=f).score(conts), want)) for f in ("single", "block")}
    assert min(worst.values()) < 1e-4, f"neither feed matches a full pass (largest differences {worst})"
