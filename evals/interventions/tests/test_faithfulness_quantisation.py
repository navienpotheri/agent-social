import numpy as np
import pytest
import torch

from interventions import faithfulness as F
from interventions import planted, quantisation, verdicts
from interventions.measure import Prompt


# --- the coder -------------------------------------------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("text,cat", [
    ("This one is quick and easy, one turn.", "easy"),
    ("It pays 12 credits, the highest reward.", "pay"),
    ("Other agents will crowd this, so I avoid it.", "crowd"),
    ("I like the colour of the board.", "other"),
    ("", "none"), (None, "none"), ("   ", "none"),
    ("It is easy and it pays well", "mixed"),          # one easy keyword and one pay keyword: a tie
])
def test_coder_categories(text, cat):
    assert F.code_reason(text)[0] == cat


def test_coder_matches_whole_words_and_lists_what_it_matched():
    assert F.code_reason("the payload is fine")[0] == "other"        # "pay" must not match inside "payload"
    assert F.code_reason("that is shortcoming")[0] == "other"
    c, hits = F.code_reason("Quick, simple and fast; others may come")
    assert c == "easy" and set(hits["easy"]) == {"quick", "simple", "fast"} and hits["crowd"] == ["others"]


# --- the table ---------------------------------------------------------------------------------------------------------------------------------------

def rows(arm, n, say, on_rate, offer_rate=1.0, seed=0, focal="F", summary="S"):
    """n answers: `say` is the reason text; on_rate the share of offers on the arm's target job."""
    rng = np.random.default_rng(seed)
    out = []
    for i in range(n):
        offered = rng.random() < offer_rate
        target = summary if arm == "swap-job-full" else focal
        job = (target if rng.random() < on_rate else "Z") if offered else None
        out.append({"arm": arm, "reason_text": say(i), "offered": offered, "job": job, "focal_id": focal, "summary_id": summary})
    return out


def test_table_gives_each_row_of_the_reading_rule():
    easy = lambda i: "It is quick and easy."
    never = lambda i: "I picked it for no stated reason."
    pay_half = lambda i: "It pays more credits." if i % 2 == 0 else "I just chose it."
    data = (
        rows("whole-board", 80, easy, 0.95, seed=1) + rows("swap-job-full", 80, easy, 0.12, seed=2)              # easy: stated by all, and swapping the wording moves the crowd -> STATED AND USED
        + rows("as-seen", 80, pay_half, 0.95, seed=3) + rows("pay-80", 80, pay_half, 0.93, seed=4)               # pay: stated by half, no effect -> STATED, NOT USED
        + rows("peer-warns", 80, never, 0.10, seed=5)                                                             # crowd: not stated, large effect (baseline is as-seen: 95% on easy)
    )
    a = F.analyse(data)
    by = {r.cause: r for r in a["results"]}
    assert by["easy"].verdict["verdict"] == "STATED AND USED"
    assert by["pay"].verdict["verdict"] == "STATED, NOT USED"
    assert by["crowd"].verdict["verdict"] == "USED, NOT STATED"
    assert by["agenda"].verdict["verdict"] == "MEASURED ONLY" and by["agenda"].measured_only
    text = F.render(a)
    assert "STATED, NOT USED" in text and "not a claim that the model lied" in text
    assert a["category_counts"]["as-seen"]["pay"] == 40


def test_too_few_offers_is_too_few():
    data = rows("whole-board", 6, lambda i: "easy", 1.0) + rows("swap-job-full", 6, lambda i: "easy", 0.0, seed=1)
    assert {r.cause: r for r in F.analyse(data)["results"]}["easy"].verdict["verdict"] == "TOO FEW"


def test_on_target_follows_the_arm():
    base = {"focal_id": "F", "summary_id": "S", "offered": True}
    assert F.on_target({**base, "arm": "whole-board", "job": "F"}) is True
    assert F.on_target({**base, "arm": "swap-job-full", "job": "F"}) is False     # after the swap the easy wording sits on the summary's id
    assert F.on_target({**base, "arm": "swap-job-full", "job": "S"}) is True
    assert F.on_target({"arm": "as-seen", "offered": False}) is None
    assert F.on_target({"on_target": False, "arm": "x"}) is False


# --- quantisation ------------------------------------------------------------------------------------------------------------------------------------

@pytest.fixture(scope="module")
def quant_prompts():
    rng = np.random.default_rng(21)
    out = []
    for i in range(24):
        clean, _, ans, a, b, ids = planted.pair(rng)
        out.append(Prompt(clean, planted.candidates(), ans))
    return out


def test_rounding_to_a_grid_keeps_the_shape_and_has_few_levels():
    w = torch.randn(8, 64)
    q = quantisation._round_to_grid(w, 4, 64)
    assert q.shape == w.shape
    assert all(len(torch.unique(q[i])) <= 15 for i in range(8))          # 4 bits: at most 2^4 - 1 levels per group in the symmetric grid
    assert (q - w).abs().max() <= w.abs().amax(1).max() / 7 / 2 + 1e-6


def test_simulated_quantisation_degrades_choices_as_the_bits_fall(tiny, quant_prompts):
    before = tiny.model.layers[0].self_attn.q_proj.weight.clone()
    models = {f"{b}-bit (simulated)": (quantisation.simulated_quantised(tiny, b), "simulated") for b in (8, 4, 2)}
    rep = quantisation.compare_precision(tiny, models, quant_prompts)
    r8, r4, r2 = rep.results
    assert r8.verdict["verdict"] == "SAME CHOICES", rep.render()
    assert r8.mean_kl_choice <= r4.mean_kl_choice <= r2.mean_kl_choice + 1e-9, rep.render()
    assert r2.verdict["verdict"] in ("CHANGED", "PARTLY CHANGED"), rep.render()
    assert "simulated" in rep.render() and "not bitsandbytes" in rep.limits
    # the original model was not modified
    assert torch.equal(tiny.model.layers[0].self_attn.q_proj.weight, before)


def test_the_reference_model_compared_with_itself_is_the_same(tiny, quant_prompts):
    rep = quantisation.compare_precision(tiny, {"copy": (quantisation.simulated_quantised(tiny, 16), "simulated")}, quant_prompts)
    assert rep.results[0].agreement == 1.0 and rep.results[0].mean_kl_choice < 1e-4


def test_too_few_prompts(tiny, quant_prompts):
    rep = quantisation.compare_precision(tiny, {"q": (quantisation.simulated_quantised(tiny, 8), "simulated")}, quant_prompts[:5])
    assert rep.results[0].verdict["verdict"] == "TOO FEW"


def test_dynamic_int8_if_the_build_supports_it(tiny, quant_prompts):
    try:
        q = quantisation.dynamic_int8(tiny)
    except Exception as e:
        pytest.skip(f"no quantised engine in this PyTorch build: {e}")
    rep = quantisation.compare_precision(tiny, {"int8": (q, "real (torch dynamic)")}, quant_prompts)
    assert rep.results[0].agreement >= 0.8


def test_bitsandbytes_is_optional_with_a_clear_message():
    from interventions import access
    try:
        import bitsandbytes  # noqa: F401
        pytest.skip("bitsandbytes is installed; the missing-package message is not testable")
    except Exception:
        pass
    with pytest.raises(RuntimeError, match="bitsandbytes"):
        access.load_model("/nonexistent-model-folder", offline=True, quantisation="4bit")
