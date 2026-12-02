import numpy as np
import pytest
import torch

from interventions import access, planted
from interventions.access import Edit


def prompt(seed=0):
    rng = np.random.default_rng(seed)
    clean, corrupt, ans, a, b, ids = planted.pair(rng)
    return clean, corrupt, ans, a, b


def test_find_blocks_and_parts(tiny):
    blocks = access.find_blocks(tiny)
    assert len(blocks) == 3
    attn, mlp = access.block_parts(blocks[0])
    assert attn is not None and mlp is not None
    assert access.d_model(tiny) == 48 and access.n_layers(tiny) == 3
    assert access.final_norm(tiny) is not None


def test_find_blocks_other_layouts():
    class M(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.transformer = torch.nn.Module()
            self.transformer.h = torch.nn.ModuleList([torch.nn.Linear(2, 2)])
    assert len(access.find_blocks(M())) == 1
    with pytest.raises(ValueError):
        access.find_blocks(torch.nn.Linear(2, 2))


@pytest.mark.parametrize("site", access.SITES)
def test_zero_intervention_leaves_output_unchanged(tiny, site):
    clean, *_ = prompt()
    base = access.forward(tiny, clean)
    for layer in range(3):
        out = access.forward(tiny, clean, [Edit(site, layer, lambda x: x + 0.0)])
        assert torch.equal(out, base), (site, layer)
        out2 = access.forward(tiny, clean, [Edit(site, layer, access.at_positions(lambda x: x * 1.0, [0, 5, -1]))])
        assert torch.allclose(out2, base, atol=1e-6)


def test_hooks_are_removed_after_use(tiny):
    clean, *_ = prompt()
    base = access.forward(tiny, clean)
    with pytest.raises(RuntimeError):
        with access.hooked(tiny, [Edit("resid_post", 0, lambda x: x * 0)]):
            raise RuntimeError("boom")
    assert torch.equal(access.forward(tiny, clean), base)
    assert all(len(b._forward_hooks) == 0 and len(b._forward_pre_hooks) == 0 for b in access.find_blocks(tiny))


def test_a_real_edit_changes_the_output_and_record_sees_the_edit(tiny):
    clean, *_ = prompt()
    base = access.forward(tiny, clean)
    logits, cache = access.forward(tiny, clean, [Edit("resid_post", 1, lambda x: x * 0)], record=[("resid_post", 1), ("resid_pre", 2)])
    assert not torch.allclose(logits, base)
    assert torch.count_nonzero(cache[("resid_post", 1)]) == 0
    assert torch.count_nonzero(cache[("resid_pre", 2)]) == 0           # layer 2 begins where layer 1 ended


def test_sites_add_up(tiny):
    """resid_post[l] = resid_pre[l] + attn_out[l] + mlp_out[l]  (the structure direct logit attribution relies on)."""
    clean, *_ = prompt()
    sites = [("resid_pre", 1), ("attn_out", 1), ("mlp_out", 1), ("resid_post", 1)]
    _, c = access.forward(tiny, clean, record=sites)
    assert torch.allclose(c[("resid_pre", 1)] + c[("attn_out", 1)] + c[("mlp_out", 1)], c[("resid_post", 1)], atol=1e-5)


def test_score_candidates_matches_manual_logprob(tiny):
    clean, *_ = prompt()
    cands = planted.candidates()
    s = access.score_candidates(tiny, clean, cands)
    lp = torch.log_softmax(access.forward(tiny, clean)[0, -1].double(), -1)
    for k in range(planted.N_IDS):
        assert abs(float(s[k]) - float(lp[planted.id_token(k)])) < 1e-4
    p = access.choice_distribution(s)
    assert abs(float(p.sum()) - 1) < 1e-9


def test_score_candidates_multi_token_equals_chain(tiny):
    clean, *_ = prompt()
    two = [planted.id_token(3), planted.id_token(5)]
    s = float(access.score_candidates(tiny, clean, [two])[0])
    lp1 = torch.log_softmax(access.forward(tiny, clean)[0, -1].double(), -1)[two[0]]
    lp2 = torch.log_softmax(access.forward(tiny, clean + [two[0]])[0, -1].double(), -1)[two[1]]
    assert abs(s - float(lp1 + lp2)) < 1e-4
    both = access.score_candidates(tiny, clean, [two, [two[0]]])
    assert abs(float(both[0]) - s) < 1e-4 and abs(float(both[1]) - float(lp1)) < 1e-4


def test_planted_model_solves_task(tiny):
    for seed in range(5):
        clean, _, ans, *_ = prompt(seed)
        assert int(access.forward(tiny, clean)[0, -1].argmax()) == planted.id_token(ans)


def test_generate_applies_edits_each_step(tiny):
    clean, *_ = prompt()
    out = access.generate(tiny, clean, max_new_tokens=3)
    assert out[0] == int(access.forward(tiny, clean)[0, -1].argmax())
    e = [Edit("resid_post", 2, lambda x: x * 0)]
    out2 = access.generate(tiny, clean, e, max_new_tokens=2)
    assert out2[0] == int(access.forward(tiny, clean, e)[0, -1].argmax())
    a = access.generate(tiny, clean, e, max_new_tokens=2, temperature=1.0, seed=3)
    b = access.generate(tiny, clean, e, max_new_tokens=2, temperature=1.0, seed=3)
    assert a == b


def test_alignment_identity_and_diff():
    a = [1, 2, 3, 4, 5]
    b = [1, 2, 9, 4, 5]
    al = access.align_identity(a, b)
    assert al.same_length and al.src_to_dst[2] == 2
    assert access.differing_positions(a, b) == [2]
    with pytest.raises(access.AlignmentError):
        access.align_identity(a, [1, 2, 3])
    c = [1, 2, 7, 7, 3, 4, 5]
    al2 = access.align_by_diff(a, c)
    assert not al2.same_length
    assert al2.src_to_dst[0] == 0 and al2.src_to_dst[1] == 1 and al2.src_to_dst[2] == 4 and al2.src_to_dst[4] == 6
    assert al2.unmapped_corrupt == [2, 3]
    d = [1, 2, 8, 4, 5]
    assert access.align_by_diff(a, d).src_to_dst[2] == 2


# --- rendering with a real (offline, tiny) tokenizer that has a chat template -----------------------------------------------------------------------

TEMPLATE = (
    "{% if tools %}<tools>{% for t in tools %}{{ t.function.name }}:{{ t.function.description }};{% endfor %}</tools>{% endif %}"
    "{% for m in messages %}<{{ m.role }}>{{ m.content }}"
    "{% if m.tool_calls %}{% for c in m.tool_calls %}<call>{{ c.function.name }} {{ c.function.arguments | tojson }}</call>{% endfor %}{% endif %}"
    "</{{ m.role }}>{% endfor %}{% if add_generation_prompt %}<assistant>{% endif %}"
)


@pytest.fixture(scope="module")
def tok():
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast

    chars = sorted(set("".join(chr(i) for i in range(32, 127)) + "\n"))
    vocab = {"<unk>": 0, **{c: i + 1 for i, c in enumerate(chars)}}
    t = Tokenizer(models.WordLevel(vocab, unk_token="<unk>"))
    t.pre_tokenizer = pre_tokenizers.Split("", "isolated")
    f = PreTrainedTokenizerFast(tokenizer_object=t, unk_token="<unk>")
    f.chat_template = TEMPLATE
    return f


BODY = {
    "system": [{"type": "text", "text": "You work in a market.", "cache_control": {"type": "ephemeral"}}],
    "tools": [{"name": "mcp__society__offer_on_job", "description": "offer", "input_schema": {"type": "object", "properties": {"job": {"type": "string"}}}}],
    "messages": [
        {"role": "user", "content": "Pick a job."},
        {"role": "assistant", "content": [{"type": "text", "text": "Looking."}, {"type": "tool_use", "id": "t1", "name": "look_jobs", "input": {}}]},
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": [{"type": "text", "text": "job A, job B"}]}, {"type": "text", "text": "go"}]},
    ],
}


def test_body_to_chat_shapes():
    msgs, tools = access.body_to_chat(BODY)
    assert [m["role"] for m in msgs] == ["system", "user", "assistant", "tool", "user"]
    assert msgs[2]["tool_calls"][0]["function"]["name"] == "look_jobs"
    assert msgs[3]["name"] == "look_jobs" and msgs[3]["content"] == "job A, job B"
    assert tools[0]["function"]["parameters"]["type"] == "object"


def test_render_body_uses_template_with_tools(tok):
    text = access.render_body(tok, BODY)
    assert text.startswith("<tools>mcp__society__offer_on_job:offer;</tools><system>You work in a market.")
    assert text.endswith("<assistant>") and "<call>look_jobs {}</call>" in text and "cache_control" not in text
    ids = access.encode(tok, text)
    assert tok.decode(ids).replace(" ", "") == text.replace(" ", "")


def test_candidate_continuations_are_cut_after_the_job_id(tok):
    cands = access.candidate_continuations(tok, BODY, [("mcp__society__offer_on_job", {"job": "sha256:aa"}, "sha256:aa"), ("mcp__society__offer_on_job", {"job": "sha256:bb"}, "sha256:bb")])
    texts = [tok.decode(c).replace(" ", "") for c in cands]
    assert texts[0].endswith("sha256:aa") and texts[1].endswith("sha256:bb")
    assert texts[0].startswith("<call>mcp__society__offer_on_job") and "</call>" not in texts[0]
    assert len(cands[0]) == len(cands[1])
    with pytest.raises(ValueError):
        access.candidate_continuations(tok, BODY, [("x", {"job": "q"}, "nope")])


def test_positions_of_substring(tok):
    text = access.render_body(tok, BODY)
    pos = access.positions_of_substring(tok, text, "job A")
    assert pos and tok.decode([access.encode(tok, text)[p] for p in pos]).replace(" ", "") == "jobA"


def test_plain_template_fallback():
    class Bare:
        chat_template = None
    s = access.render_body(Bare(), BODY)
    assert "[user] Pick a job." in s and s.rstrip().endswith("[assistant]")
