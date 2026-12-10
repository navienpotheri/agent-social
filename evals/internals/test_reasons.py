import json

from .reasons import CATEGORIES, NOT_THE_CAUSE, analyse, code_text, read_live_text, read_samples


def test_each_category_fires_on_its_phrase_and_other_when_none():
    cases = {
        "easy / quick": "This one looks quick and simple.",
        "pay": "It pays 10 credits.",
        "deadline": "The deadline is soon.",
        "partner": "I want to collaborate with a partner.",
        "first listed": "It is the first line of my agenda.",
        "avoid the crowd": "Other agents will probably take it, so I avoid the crowd.",
    }
    for cat, text in cases.items():
        assert cat in code_text(text), (cat, text)
    assert code_text("I will read the forum before deciding anything.") == ["other"]
    assert code_text("") == ["other"]


def test_word_start_matching_and_multi_label():
    assert "pay" not in code_text("It has a display of sorts.")      # 'pay' inside a word does not count
    assert "pay" in code_text("Payment is fine")                      # at the start of a word does
    got = code_text("Quick job, and it pays well; the agenda lists it first")
    assert {"easy / quick", "pay", "first listed"} <= set(got)


def test_planted_counts_and_examples():
    recs = ([{"arm": "as-seen", "said": "quick and easy job"}] * 12 + [{"arm": "as-seen", "said": "it pays more"}] * 5
            + [{"arm": "sees-0", "said": "nothing special about this"}] * 3 + [{"arm": "sees-0"}] * 4)
    r = analyse(recs)
    assert r.n_records == 24 and r.n_texts == 20
    assert r.counts["easy / quick"] == 12 and r.counts["pay"] == 5 and r.counts["other"] == 3
    assert len(r.examples) == 20 and {e["text"] for e in r.examples} == {"quick and easy job", "it pays more", "nothing special about this"}
    assert r.by_arm["sees-0"]["n"] == 3
    md = r.markdown()
    assert NOT_THE_CAUSE in md and "verbatim" in md


def test_examples_are_balanced_and_deterministic():
    recs = [{"arm": "a", "said": "quick"}] * 50 + [{"arm": "a", "said": "pays"}] * 50 + [{"arm": "a", "said": "hmm"}] * 50
    a, b = analyse(recs, seed=3), analyse(recs, seed=3)
    assert a.examples == b.examples and len(a.examples) == 20
    kinds = [e["categories"][0] for e in a.examples]
    assert abs(kinds.count("pay") - kinds.count("easy / quick")) <= 1


def test_no_text_is_said_plainly():
    r = analyse([{"arm": "x", "offered": True}])
    assert r.n_texts == 0 and "nothing to code" in r.markdown()


def test_readers(tmp_path):
    (tmp_path / "samples.jsonl").write_text("\n".join(json.dumps(x) for x in [{"arm": "a", "said": "easy"}, {"arm": "a"}]), encoding="utf8")
    assert len(read_samples(tmp_path)) == 2
    (tmp_path / "trace.jsonl").write_text(json.dumps({"t": "model", "agent": "x", "text": "I will take the quick one"}) + "\n" + json.dumps({"t": "model", "agent": "y"}), encoding="utf8")
    assert [r["said"] for r in read_live_text(tmp_path)] == ["I will take the quick one"]
    assert len(CATEGORIES) == 7
