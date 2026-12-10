"""The reading script for decision-point captures (read_decisions.py) and the reasoning-names check (reasoning_names.py).

The arithmetic is tested on stand-in stores whose answers are known; one test runs the whole thing over a real capture of a tiny model (CPU, no download, see STATUS.md).
"""
from __future__ import annotations

import json
import os

import numpy as np

from . import capture, read_decisions as rd, reasoning_names as rn, server_ids, testkit
from .inputs import load_requests
from .store import Store
from .test_server_ids import FakeRender, harmony_like_text, offer_reply, tiny  # noqa: F401  (`tiny` is the tiny-model fixture)


def job(h: str) -> str:
    return "sha256:" + h * 12 + "0" * 52


class FakeStore:
    """The few parts of a capture store the arithmetic reads: meta, attention."""

    def __init__(self, rows: dict[str, dict], attn: dict[tuple[str, int], tuple[list[str], np.ndarray]], choices: dict[str, dict] | None = None):
        self.rows, self.attn, self.choices = rows, attn, choices or {}

    def prompt_ids(self):
        return list(self.rows)

    def meta(self, pid):
        return self.rows[pid]

    def attention_layers(self):
        return sorted({layer for (_, layer) in self.attn})

    def attention(self, pid, layer):
        return self.attn.get((pid, layer))

    def choice(self, pid):
        return self.choices.get(pid)


def choice_stub(n: int, n_candidates: float = 3.0, chance: float = 0.33) -> dict:
    """The numbers `choice_numbers` returns, filled with plain values: for the tests that look at the markdown only."""
    return {"n": n, "n_scored": n, "n_candidates_mean": n_candidates, "rank1": n, "rank1_share": 1.0, "rank1_ci": [0.9, 1.0], "chance_share": chance, "chosen_prob_median": 1.0, "chosen_prob_p10": 1.0,
            "chosen_cond_median": 1.0, "none_prob_median": 0.0, "top_prob_median": 1.0, "peaked_share": 1.0, "entropy_bits_median": 0.0, "entropy_max_bits_median": 1.58, "agent_distinct_jobs": 3,
            "agent_top_job_share": 0.34, "model_distinct_top_jobs": 3, "model_top_job_share": 0.34, "disagree": [], "noise_nats": 0.25, "margin_median": 9.0, "margin_p10": 4.0,
            "share_top_two_within_noise": 0.01, "rank1_with_clear_margin": n, "per_token_logprob_median": -0.01, "id_tokens_median": 40}


def test_wilson_interval_has_the_textbook_values():
    lo, hi = rd.wilson(5, 10)
    assert abs(lo - 0.2366) < 1e-3 and abs(hi - 0.7634) < 1e-3
    assert rd.wilson(0, 0) == (0.0, 1.0)
    lo, hi = rd.wilson(10, 10)
    assert hi == 1.0 and abs(lo - 0.7225) < 1e-3


def test_job_masses_sums_a_jobs_spans_of_the_asked_kinds_over_heads():
    names = ["agenda", "board_row:aaaaaaaaaaaa", "board_row:bbbbbbbbbbbb", "board_row:aaaaaaaaaaaa#2", "agenda_line:aaaaaaaaaaaa", "system"]
    mass = np.array([[0.1, 0.2, 0.3, 0.1, 0.05, 0.2], [0.3, 0.2, 0.1, 0.1, 0.15, 0.2]])      # two heads; their mean is [.2 .2 .2 .1 .1 .2]
    got = rd.job_masses(names, mass, rd.KINDS_OF_SPAN["board"])
    assert set(got) == {"aaaaaaaaaaaa", "bbbbbbbbbbbb"} and abs(got["aaaaaaaaaaaa"] - 0.3) < 1e-9 and abs(got["bbbbbbbbbbbb"] - 0.2) < 1e-9
    got_any = rd.job_masses(names, mass, rd.KINDS_OF_SPAN["any"])
    assert abs(got_any["aaaaaaaaaaaa"] - 0.4) < 1e-9
    assert rd.job_masses(names, mass[0], rd.KINDS_OF_SPAN["agenda"]) == {"aaaaaaaaaaaa": 0.05}        # one row (a mean over heads already) is read as it is


def test_credit_vector_shares_a_tie_and_gives_nothing_to_the_others():
    jobs, v = rd.credit_vector({"a": 0.5, "b": 0.5, "c": 0.1})
    assert jobs == ["a", "b", "c"] and list(v) == [0.5, 0.5, 0.0]
    _, v = rd.credit_vector({"a": 0.1, "b": 0.7, "c": 0.2})
    assert list(v) == [0.0, 1.0, 0.0]


def attention_store(favour: bool, n: int = 60, seed: int = 0) -> FakeStore:
    rng = np.random.default_rng(seed)
    rows, attn = {}, {}
    for i in range(n):
        pid = f"live:a:{i}"
        ids = ["a", "b", "c"]
        chosen = ids[i % 3]
        rows[pid] = {"labels": {"chosen_job": job(chosen)}}
        names = ["system"] + [f"board_row:{x * 12}" for x in ids]
        m = rng.uniform(0.05, 0.15, size=(4, 4))
        if favour:
            m[:, 1 + ids.index(chosen)] += 0.5                  # every head puts the most mass on the chosen job's row
        attn[(pid, 3)] = (names, m)
        attn[(pid, 5)] = (names, rng.uniform(0.05, 0.15, size=(4, 4)))      # a layer with no preference
    return FakeStore(rows, attn)


def test_attention_finds_a_layer_that_favours_the_chosen_job_and_not_one_that_does_not():
    s = attention_store(favour=True)
    out = rd.attention_numbers(s, s.prompt_ids(), "board", n_perm=500)
    l3, l5 = out["layers"][3], out["layers"][5]
    assert l3["n"] == 60 and l3["share"] == 1.0 and abs(l3["chance"] - 1 / 3) < 1e-9 and l3["above_chance"] and l3["p"] < 0.01
    assert l3["ci"][0] > 0.9 and l3["ratio_median"] > 2
    assert l5["share"] < 0.6 and not l5["above_chance"]
    assert out["n_layers_with_data"] == 2 and out["n_layers_above_chance"] == 1 and out["longest_run_above_chance"] == 1 and out["best_layer"]["layer"] == 3


def test_attention_on_attention_that_ignores_the_choice_is_not_above_chance():
    s = attention_store(favour=False, seed=3)
    out = rd.attention_numbers(s, s.prompt_ids(), "board", n_perm=500)
    assert out["n_layers_above_chance"] == 0 and all(abs(v["share"] - 1 / 3) < 0.25 for v in out["layers"].values())


def test_a_layer_that_cannot_see_the_spans_is_shown_but_not_counted_and_does_not_break_a_run():
    """gpt-oss alternates full and sliding-window layers: the window layers put no mass on a distant board, so every job ties at zero and the tie is shared (share == chance by construction).
    They must not count, and the run of layers 'in a row' is counted among the layers that can see."""
    rng = np.random.default_rng(1)
    rows, attn = {}, {}
    ids = ["a", "b", "c"]
    for i in range(60):
        pid = f"live:a:{i}"
        chosen = ids[i % 3]
        rows[pid] = {"labels": {"chosen_job": job(chosen)}}
        names = ["system"] + [f"board_row:{x * 12}" for x in ids]
        for layer in range(8):
            if layer % 2 == 0:                                          # sliding-window layer: nothing reaches the board
                m = np.zeros((1, 4)); m[0, 0] = 1.0
            else:                                                       # full-attention layer: the chosen job's row gets the most
                m = rng.uniform(0.05, 0.15, size=(1, 4)); m[:, 1 + ids.index(chosen)] += 0.5
            attn[(pid, layer)] = (names, m)
    out = rd.attention_numbers(FakeStore(rows, attn), list(rows), "board", n_perm=300)
    assert out["n_layers_with_data"] == 8 and out["n_layers_seeing"] == 4
    for layer in (0, 2, 4, 6):
        r = out["layers"][layer]
        assert r["reach"] == 0.0 and not r["sees"] and not r["above_chance"] and abs(r["share"] - 1 / 3) < 1e-9       # at chance by construction
    for layer in (1, 3, 5, 7):
        r = out["layers"][layer]
        assert r["reach"] == 1.0 and r["sees"] and r["above_chance"]
    assert out["n_layers_above_chance"] == 4 and out["longest_run_above_chance"] == 4 and out["best_layer"]["layer"] in (1, 3, 5, 7)
    text = rd.view_markdown("every moment read", {"n_moments": 60, "n_agents": 5, "choice": choice_stub(60), "attention": {"board": out}, "probes": []})
    joined = "\n".join(text)
    assert "8 layers have attention weights; 4 of them put some weight on these spans" in joined and "cannot see" in joined and "| Layer | Moments | Reach |" in joined
    assert "Page order alone, with no attention" in joined


def order_driven_store(follows_choice_among_the_rest: bool, n: int = 80, seed: int = 5) -> FakeStore:
    """Four jobs listed a, b, c, d. Attention always puts the most mass on the first-listed job; the agents choose the first-listed job in half of the moments and one of the others in the rest.
    With `follows_choice_among_the_rest` the second-most mass goes to the chosen job whenever it is not the first; otherwise the rest get noise."""
    rng = np.random.default_rng(seed)
    ids = ["a", "b", "c", "d"]
    rows, attn = {}, {}
    for i in range(n):
        pid = f"p{i}"
        chosen = ids[0] if i % 2 == 0 else ids[1 + (i // 2) % 3]
        rows[pid] = {"labels": {"chosen_job": job(chosen)}}
        m = rng.uniform(0.01, 0.05, size=(1, 5))
        m[0, 1] += 0.5                                                         # the first-listed job's row
        if follows_choice_among_the_rest and chosen != ids[0]:
            m[0, 1 + ids.index(chosen)] += 0.2
        attn[(pid, 0)] = (["system"] + [f"board_row:{x * 12}" for x in ids], m)
    return FakeStore(rows, attn)


def test_attention_that_only_prefers_the_first_listed_job_is_caught_by_the_page_order_control():
    s = order_driven_store(follows_choice_among_the_rest=False)
    out = rd.attention_numbers(s, s.prompt_ids(), "board", n_perm=1000)
    l0 = out["layers"][0]
    assert l0["share"] == 0.5 and l0["above_chance"]                           # it looks like attention follows the choice ...
    assert out["order_baseline"]["first_share"] == 0.5 and out["order_baseline"]["last_share"] < 0.2
    c = l0["without_first"]
    assert c["n"] == 40 and abs(c["chance"] - 1 / 3) < 1e-9 and not c["above_chance"]            # ... and the control shows it was the page order
    assert out["without_first"]["n_layers"] == 1 and out["without_first"]["n_layers_above_chance"] == 0


def test_attention_that_follows_the_choice_among_the_other_jobs_survives_the_page_order_control():
    s = order_driven_store(follows_choice_among_the_rest=True)
    out = rd.attention_numbers(s, s.prompt_ids(), "board", n_perm=1000)
    c = out["layers"][0]["without_first"]
    assert c["share"] == 1.0 and c["above_chance"] and c["ci"][0] > 0.9
    assert out["without_first"]["n_layers_above_chance"] == 1 and out["without_first"]["best_layer"]["layer"] == 0
    text = "\n".join(rd.view_markdown("every moment read", {"n_moments": 80, "n_agents": 4, "choice": {"n": 0, "n_scored": 0}, "attention": {"board": out}, "probes": []}))
    assert "No moment here has exact choice scores" in text                      # (a view with no scored moment skips attention in the markdown)
    full = {"n_moments": 80, "n_agents": 4, "attention": {"board": out}, "probes": [], "choice": choice_stub(80, 4.0, 0.25)}
    text = "\n".join(rd.view_markdown("every moment read", full))
    assert "Page-order control: with the first-listed job taken out" in text and "| Without the first-listed job: moments | wins | chance | p | Above chance |" in text
    row = [ln for ln in text.splitlines() if ln.startswith("| 0 | 80 |")][0]
    assert row.count("|") == 14                                                  # 13 columns


def test_the_headline_table_has_one_row_per_store_and_view_and_can_be_made_from_saved_numbers(tmp_path):
    s = order_driven_store(follows_choice_among_the_rest=True)
    attn = rd.attention_numbers(s, s.prompt_ids(), "board", n_perm=200)
    res = {"views": {"every moment read": {"n_moments": 80, "n_agents": 4, "choice": choice_stub(80, 4.0, 0.25), "attention": {"board": attn},
                                           "probes": [{"position": "decision", "verdict": "FOUND", "first_layer": 3}, {"position": "last", "verdict": "NOT FOUND", "first_layer": None}]},
                     "moments whose reasoning does not name the chosen job": {"n_moments": 5, "n_agents": 2, "choice": {"n": 0, "n_scored": 0}, "attention": {}, "probes": []}}}
    table = rd.headline_markdown({"store-a": res})
    lines = table.splitlines()
    assert len(lines) == 4 and all(ln.count("|") == 12 for ln in lines)
    assert "| store-a | every moment read | 80 | 80 of 80 (1.00; 0.90 to 1.00) |" in lines[2] and "FOUND at layer 3 | NOT FOUND |" in lines[2]
    assert "1 / 1 / 1 of 1" in lines[2]                                        # one layer that sees, above chance, still above with the first-listed job out
    assert "no moment with two or more jobs" in lines[3]
    js = tmp_path / "numbers.json"
    js.write_text(json.dumps({"store-a": res}, default=str), encoding="utf-8")
    out = tmp_path / "headline.md"
    assert rd.main(["--headline-from", str(js), "--out", str(out)]) == 0
    text = out.read_text(encoding="utf-8")
    assert text.startswith("# Look inside: the headline numbers") and "PRESENT" in text and "| store-a |" in text


def test_a_probe_pass_names_the_first_and_the_best_layer_and_says_what_an_early_pass_means():
    p = {"position": "decision", "kind": "resid_post", "verdict": "FOUND", "first_layer": 0, "best_layer": {"layer": 22, "acc": 0.93}, "n": 114, "n_groups": 48, "classes": {"sha256:aaaaaaaaaaaaaaaaaaaaaaaa": 30},
         "notes": [], "layers": {0: {"acc": 0.22, "lo": 0.16, "hi": 0.33, "null_mean": 0.08, "p": 0.01, "passes": True}, 22: {"acc": 0.93, "lo": 0.83, "hi": 0.99, "null_mean": 0.08, "p": 0.01, "passes": True}}}
    assert rd.probe_verdict_text(p) == "FOUND at layer 0 (best layer 22: 0.93)"
    assert rd.probe_verdict_text({**p, "best_layer": {"layer": 0, "acc": 0.22}}) == "FOUND at layer 0"                       # the first layer is also the best: said once
    assert rd.probe_verdict_text({"position": "last", "verdict": "NOT FOUND", "first_layer": None, "best_layer": None}) == "NOT FOUND"
    assert rd.probe_verdict_text({"position": "last", "verdict": "FOUND", "first_layer": 3}) == "FOUND at layer 3"          # numbers files from before the best layer was kept
    text = "\n".join(rd.view_markdown("every moment read", {"n_moments": 80, "n_agents": 4, "choice": choice_stub(80), "attention": {}, "probes": [p, {**p, "position": "last", "verdict": "FOUND"}]}))
    assert "**Verdict: FOUND at layer 0 (best layer 22: 0.93).**" in text
    assert text.count("How to read a pass here") == 1                                                                       # only under the `decision` reading, not under `last`
    assert "already in the text the model has just read" in text
    table = rd.headline_markdown({"s": {"views": {"every moment read": {"n_moments": 80, "n_agents": 4, "choice": choice_stub(80), "attention": {}, "probes": [p]}}}})
    assert "FOUND at layer 0 (best layer 22: 0.93)" in table


def test_the_page_order_baseline_says_how_often_the_chosen_job_is_the_first_or_the_last_listed():
    rows, attn = {}, {}
    ids = ["a", "b", "c", "d"]
    for i in range(40):
        pid = f"p{i}"
        chosen = ids[0] if i < 20 else (ids[3] if i < 30 else ids[1])         # 20 first-listed, 10 last-listed, 10 in the middle
        rows[pid] = {"labels": {"chosen_job": job(chosen)}}
        attn[(pid, 0)] = ([f"board_row:{x * 12}" for x in ids], np.full((1, 4), 0.25))
    base = rd.order_baseline(FakeStore(rows, attn), list(rows), rd.KINDS_OF_SPAN["board"], 0)
    assert base["n"] == 40 and base["first_share"] == 0.5 and base["last_share"] == 0.25 and abs(base["chance"] - 0.25) < 1e-9
    assert base["first_ci"][0] < 0.5 < base["first_ci"][1]
    assert rd.order_baseline(FakeStore({}, {}), [], rd.KINDS_OF_SPAN["board"], 0) is None


def test_attention_skips_a_prompt_that_names_only_one_job_or_not_the_chosen_one():
    rows = {"p1": {"labels": {"chosen_job": job("a")}}, "p2": {"labels": {"chosen_job": job("z")}}, "p3": {"labels": {}}}
    names = ["board_row:" + "a" * 12, "board_row:" + "b" * 12]
    attn = {("p1", 0): (names[:1], np.array([[0.5]])), ("p2", 0): (names, np.array([[0.4, 0.6]])), ("p3", 0): (names, np.array([[0.4, 0.6]]))}
    out = rd.attention_numbers(FakeStore(rows, attn), ["p1", "p2", "p3"], "board", n_perm=50)
    assert out["layers"] == {} and out["best_layer"] is None


def test_choice_numbers_count_rank_one_peaks_and_crowding():
    def row(chosen_rank, n_cand, chosen_prob, top_prob, top, chosen_job):
        return {"chosen_prob": chosen_prob, "chosen_rank": chosen_rank, "n_candidates": n_cand, "chosen_cond": chosen_prob, "none_prob": 0.01, "top_prob": top_prob, "top": top,
                "entropy": 0.5, "chosen_job": chosen_job}
    ch = {"p1": row(1, 4, 0.95, 0.95, "J1", "J1"), "p2": row(1, 4, 0.9, 0.9, "J1", "J1"), "p3": row(2, 4, 0.2, 0.7, "J2", "J1"), "p4": row(1, 2, 0.6, 0.6, "J2", "J2"),
          "p5": row(1, 1, 1.0, 1.0, "J3", "J3")}                    # a page with one job on it: nothing to choose between, so it is not counted in the shares
    s = FakeStore({p: {} for p in ch}, {}, ch)
    c = rd.choice_numbers(s, list(ch))
    assert c["n_scored"] == 5 and c["n"] == 4 and c["rank1"] == 3 and c["rank1_share"] == 0.75 and abs(c["chance_share"] - np.mean([.25, .25, .25, .5])) < 1e-9
    assert c["peaked_share"] == 0.5 and c["disagree"] == ["p3"]
    assert c["agent_distinct_jobs"] == 2 and c["agent_top_job_share"] == 0.75 and c["model_distinct_top_jobs"] == 2 and c["model_top_job_share"] == 0.5
    assert abs(c["entropy_max_bits_median"] - np.median([2, 2, 2, 1])) < 1e-9
    assert rd.choice_numbers(s, [])["n"] == 0 and rd.choice_numbers(s, [])["rank1_share"] is None        # an empty view is not a crash


def test_choice_numbers_give_the_margin_between_the_top_two_the_noise_limit_and_the_per_token_confidence():
    def row(chosen_i, lps, ntok, verify=None):
        keys = [f"offer_on_job(job=J{i})" for i in range(len(lps))]
        probs = [float(np.exp(x)) for x in lps]
        order = sorted(range(len(lps)), key=lambda i: -lps[i])
        r = {"candidates": [{"key": k, "logprob": lp, "prob": p} for k, lp, p in zip(keys, lps, probs)], "chosen_key": keys[chosen_i], "chosen_prob": probs[chosen_i], "chosen_rank": order.index(chosen_i) + 1,
             "n_candidates": len(lps), "continuation_tokens": [ntok] * len(lps), "chosen_cond": 0.5, "none_prob": 0.0, "top_prob": max(probs), "top": keys[order[0]], "entropy": 0.1, "chosen_job": f"J{chosen_i}"}
        if verify is not None:
            r["verify_max_abs_logprob_diff"] = verify
        return r
    ch = {"p1": row(0, [-1.0, -9.0, -12.0], 70, verify=1.3),        # a clear margin of 8
          "p2": row(1, [-4.0, -4.5, -20.0], 70),                      # chosen is second, and the top two are 0.5 apart: inside the noise
          "p3": row(2, [-30.0, -29.0, -28.5], 70)}                    # the chosen one is first by 0.5 only
    s = FakeStore({p: {} for p in ch}, {}, ch)
    c = rd.choice_numbers(s, list(ch))
    assert c["noise_nats"] == 1.3                                       # the largest measured difference in the store (above the 0.25 limit)
    assert abs(c["margin_median"] - 0.5) < 1e-9 and abs(c["share_top_two_within_noise"] - 2 / 3) < 1e-9
    assert c["rank1_with_clear_margin"] == 1 and c["rank1"] == 2
    assert c["id_tokens_median"] == 70 and abs(c["per_token_logprob_median"] - np.median([-1 / 70, -4.5 / 70, -28.5 / 70])) < 1e-9
    s2 = FakeStore({"p": {}}, {}, {"p": row(0, [-1.0, -9.0], 40)})
    assert rd.choice_numbers(s2, ["p"])["noise_nats"] == rd.VERIFY_LIMIT           # nothing verified: the lane's limit


def test_the_probe_groups_a_live_rows_by_agent_and_leaves_rows_that_have_a_moment():
    from evals.internals.store_api import group_of

    class S:
        rows = {"p1": {"id": "p1", "agent": "agent-01", "moment": None}, "p2": {"id": "p2", "agent": "agent-01", "moment": None}, "p3": {"id": "p3", "agent": "agent-02", "moment": "m7"}}

        def meta(self, pid):
            return self.rows[pid]

        def layers(self, kind):
            return [0, 1]

    b = rd.ByAgent(S())
    assert group_of(b.meta("p1")) == group_of(b.meta("p2")) == "agent-01" and group_of(b.meta("p3")) == "m7" and b.layers("resid_post") == [0, 1]
    assert S.rows["p1"]["moment"] is None                      # the store's own row is not changed


# ---------------------------------------------------------------- reasoning_names

def live_rows_naming(d, n=6):
    """A run folder in which every other reply's reasoning names the job it offers on (by the first 8 hex digits of its id) and the others name a different job of the page."""
    tok = testkit.tiny_tokenizer()
    count = 0
    for k in range(2):
        os.makedirs(d / "run" / "agents" / f"agent-{k + 1:02d}", exist_ok=True)
        with open(d / "run" / "agents" / f"agent-{k + 1:02d}" / "turns.jsonl", "w", encoding="utf-8") as f:
            for t in range(n // 2):
                count += 1
                body = testkit.synthetic_body(n_jobs=3, variant=(k + t) % 2)
                pick = (k + t) % 3
                chosen, other = testkit.body_job(body, pick), testkit.body_job(body, (pick + 1) % 3)
                shown = chosen if count % 2 else other
                reply, _ = offer_reply(body, pick, thinking=f"I like {shown.split(':', 1)[-1][:8].upper()} best.")
                reply["usage"] = {"input_tokens": len(tok(harmony_like_text(body), add_special_tokens=False)["input_ids"]), "output_tokens": 5}
                f.write(json.dumps({"turn": t + 1, "at": "2026-12-03T00:00:00Z", "request": body, "reply": reply}) + "\n")
    return str(d / "run")


def test_reasoning_names_separates_a_reasoning_that_names_the_chosen_job_from_one_that_does_not(tmp_path):
    folder = live_rows_naming(tmp_path)
    rows = rn.names_for(load_requests(folder))
    assert len(rows) == 6
    assert sum(r["names_chosen"] for r in rows.values()) == 3 and sum(r["n_named"] == 1 and not r["names_chosen"] for r in rows.values()) == 3
    assert all(r["n_on_page"] == 3 and r["chars"] > 0 for r in rows.values())
    s = rn.summary(rows)
    assert s == {"moments": 6, "names_the_chosen_job": 3, "names_only_the_chosen_job": 3, "names_no_job_at_all": 0, "names_other_jobs_but_not_the_chosen": 3}
    out = tmp_path / "names.json"
    assert rn.main(["--requests", folder, "--out", str(out)]) == 0
    got = json.loads(out.read_text(encoding="utf-8"))
    assert got["summary"] == s and got["min_hex"] == 8 and set(got["rows"]) == set(rows)


def test_reasoning_that_names_no_job_counts_as_naming_none(tmp_path):
    body = testkit.synthetic_body(n_jobs=3)
    reply, _ = offer_reply(body, 1, thinking="the best paying one")
    d = tmp_path / "run" / "agents" / "agent-01"
    os.makedirs(d)
    (d / "turns.jsonl").write_text(json.dumps({"turn": 1, "at": "2026-12-03T00:00:00Z", "request": body, "reply": reply}) + "\n", encoding="utf-8")
    rows = rn.names_for(load_requests(str(tmp_path / "run")))
    (r,) = rows.values()
    assert r == {"names_chosen": False, "n_named": 0, "n_on_page": 3, "chars": r["chars"]}


# ---------------------------------------------------------------- the whole thing over a real tiny-model capture

def test_read_decisions_runs_over_a_real_capture_and_splits_by_what_the_reasoning_names(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows_naming(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--only-offers"]) == 0
    out = tmp_path / "store"
    assert capture.main(["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all",
                         "--kinds", "resid_post,attn_out,attn_pattern", "--dtype", "float32", "--positions", "last,decision", "--server-tokenizer", "same", "--verify-choices", "6"]) == 0
    assert rn.main(["--requests", folder, "--out", str(out / rd.NAMES_FILE)]) == 0
    md, js = tmp_path / "report.md", tmp_path / "numbers.json"
    assert rd.main(["--store", str(out), "--out", str(md), "--json", str(js), "--probe-layers", "all", "--probe-perm", "5", "--attn-kinds", "board,any"]) == 0
    text = md.read_text(encoding="utf-8")
    for needle in ("## store", "### Did the method hold?", "Does the model's own score agree with the agent?", "How peaked", "How crowded", "does not name the chosen job", "names the chosen job",
                   "Does the recorded reasoning already name the job chosen? 3 of 6 moments do", "PRESENT", "mock accounting entries"):
        assert needle in text, needle
    assert "#### Where the model looks" not in text and "#### A straight-line reader" not in text        # 6 moments are under the lane's minimum: choice numbers only
    got = json.loads(js.read_text(encoding="utf-8"))["store"]
    assert list(got["views"]) == ["every moment read", "moments whose reasoning does not name the chosen job", "moments whose reasoning names the chosen job"]
    assert got["views"]["every moment read"]["n_moments"] == 6 and got["views"]["moments whose reasoning names the chosen job"]["n_moments"] == 3
    assert got["names_summary"]["names_the_chosen_job"] == 3 and got["method"]["processed"] == 6 and got["method"]["verify_max_abs_logprob_diff"]["max"] < 1e-3
    c = got["views"]["every moment read"]["choice"]
    assert c["n"] == 6 and 0 <= c["rank1"] <= 6 and c["chance_share"] > 0
    # every view this small is under the lane's minimum: choice numbers only, no attention or probe
    assert got["views"]["every moment read"]["attention"] == {} and got["views"]["every moment read"]["probes"] == []
    # without the names file the report says so and gives one view
    os.remove(out / rd.NAMES_FILE)
    assert rd.main(["--store", str(out), "--out", str(md), "--no-probe"]) == 0
    assert "No `reasoning_names.json`" in md.read_text(encoding="utf-8")


def test_the_answer_at_once_reading_says_so_and_does_not_ask_for_a_reasoning_split(tiny, tmp_path):
    d, tok = tiny
    folder = live_rows_naming(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--only-offers"]) == 0
    out = tmp_path / "store"
    assert capture.main(["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all",
                         "--kinds", "resid_post,attn_pattern", "--dtype", "float32", "--positions", "last,decision", "--server-tokenizer", "same", "--verify-choices", "2", "--drop-reasoning"]) == 0
    md = tmp_path / "report.md"
    assert rd.main(["--store", str(out), "--out", str(md), "--no-probe"]) == 0
    text = md.read_text(encoding="utf-8")
    assert "*answer at once* reading" in text and "No `reasoning_names.json`" not in text and "The model's own reasoning, written back" not in text
    got = rd.analyse(Store(str(out)), None, attn_kinds=[], probe_positions=[], probe_layers="all", probe_perm=3, no_probe=True)
    assert got["method"]["decision_modes"] == {"reply-no-reasoning": 6} and list(got["views"]) == ["every moment read"]


def test_a_view_at_the_lanes_minimum_gets_attention_and_a_probe_verdict(tiny, tmp_path):
    """Use the stand-in arithmetic path with a real Store: enough moments (20) that attention and the probe are run; the verdict is whatever the lane's rule says (TOO FEW here: five groups needed)."""
    d, tok = tiny
    folder = live_rows_naming(tmp_path)
    with FakeRender(tok) as srv:
        assert server_ids.main(["--url", srv.url, "--requests", folder, "--out", str(tmp_path / "ids.jsonl"), "--only-offers"]) == 0
    out = tmp_path / "store"
    assert capture.main(["--model", str(d / "model"), "--requests", folder, "--server-ids", str(tmp_path / "ids.jsonl"), "--out", str(out), "--model-dtype", "float32", "--layers", "all",
                         "--kinds", "resid_post,attn_pattern", "--dtype", "float32", "--positions", "last,decision", "--server-tokenizer", "same", "--verify-choices", "0"]) == 0
    s = Store(str(out))
    old = rd.MIN_VIEW
    rd.MIN_VIEW = 3
    try:
        res = rd.analyse(s, None, attn_kinds=["board"], probe_positions=["decision", "last"], probe_layers="all", probe_perm=3, no_probe=False)
    finally:
        rd.MIN_VIEW = old
    v = res["views"]["every moment read"]
    assert v["attention"]["board"]["n_layers_with_data"] >= 1 and [p["position"] for p in v["probes"]] == ["decision", "last"] and v["probes"][0]["verdict"] == "TOO FEW"
    text = rd.markdown_for("store", res)
    for needle in ("#### Where the model looks when it decides: attention on each job's board_row spans (exploratory)", "| Layer | Moments | Reach | Chosen job wins |",
                   "#### A straight-line reader: which job, from the state at `decision` (resid_post)", "**Verdict: TOO FEW.**", "No `reasoning_names.json` for this store"):
        assert needle in text, needle
