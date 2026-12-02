"""Run every adapter that its inputs allow and write one report with a verdict table.

    python -m evals.internals.report --store <dir> [--runs <dir> ...] [--samples <dir|file>] [--other-store <dir>]
                                     [--lens-weights <ckpt> [--tokenizer <local hf folder>]] [--weights <ckpt>] --out report.md [--quick]

Rules for every verdict are in READING.md (written before the code). An adapter with no input is listed as "not run", never as a result.
Shows what is PRESENT in saved states and run logs, not what a model USES.
"""
from __future__ import annotations

import argparse
import traceback
from pathlib import Path

from . import graph_topology, lens, probes, reasons, similarity, topology, weights
from .store_api import PRESENT_NOT_USED, ActivationStore, label_of, open_store

ARM_CONTRASTS = [("as-seen", "sees-0"), ("as-seen", "no-agenda-jobs"), ("as-seen", "peer-warns"), ("as-seen", "pay-80")]


class Section:
    def __init__(self, adapter: str, question: str, verdict: str, where: str, detail: str, rule: str):
        self.adapter, self.question, self.verdict, self.where, self.detail, self.rule = adapter, question, verdict, where, detail, rule


def _safe(adapter: str, question: str, rule: str, fn) -> list[Section]:
    try:
        return fn()
    except Exception as e:                                           # an adapter that fails is reported, not hidden
        return [Section(adapter, question, "ERROR", "", f"{type(e).__name__}: {e}\n\n```\n{traceback.format_exc(limit=3)}\n```", rule)]


def _where(v, k):
    return f"layer {k}" if k is not None else ""


def run_store_adapters(store: ActivationStore, other: ActivationStore | None, *, quick: bool, lens_weights=None, tokenize=None, kind: str = "resid_post", position: str = "last") -> list[Section]:
    out: list[Section] = []
    n_perm = 30 if quick else probes.N_PERM
    arms = {store.meta(p).get("arm") for p in store.prompt_ids()}
    if kind not in store.kinds():
        return [Section("store", f"states of kind {kind}", "not run", "", f"The store holds kinds {store.kinds()}, not {kind}.", "")]

    def probe_sections():
        res = probes.run_all(store, kind=kind, position=position, n_perm=n_perm)
        return [Section("probes", f"can a straight-line reader tell '{r.target}'?", r.verdict, _where(r.verdict, r.first_layer), r.markdown(), "READING.md B") for r in res]
    out += _safe("probes", "linear probes", "READING.md B", probe_sections)

    def arm_sections():
        s = []
        for a, b in ARM_CONTRASTS:
            if a in arms and b in arms:
                r = similarity.d1_arms(store, a, b, kind=kind, position=position, n_perm=60 if quick else 200)
                s.append(Section("similarity D1", f"do the states of {a} and {b} differ?", r.verdict, _where(r.verdict, r.first_layer), r.markdown(), "READING.md D1"))
        if not s:
            s.append(Section("similarity D1", "arm differences", "not run", "", "No pair of arms from " + str(ARM_CONTRASTS) + " is in the store.", "READING.md D1"))
        return s
    out += _safe("similarity D1", "arm differences", "READING.md D1", arm_sections)

    live = [p for p in store.prompt_ids() if store.meta(p).get("source") == "live"]
    if live:
        def d2():
            r = similarity.d2_alike(store, kind=kind, position=position, pids=live, n_perm=100 if quick else 500)
            return [Section("similarity D2", "do agents at the same tick look alike inside?", r.verdict, _where(r.verdict, r.first_layer), r.markdown(), "READING.md D2")]
        out += _safe("similarity D2", "agents look alike", "READING.md D2", d2)
    else:
        out.append(Section("similarity D2", "do agents at the same tick look alike inside?", "not run", "", "No prompt in the store comes from a live run (source 'live').", "READING.md D2"))

    def topo():
        pair = next(((a, b) for a, b in ARM_CONTRASTS if a in arms and b in arms), None)
        r = topology.run_topology(store, kind=kind, position=position, arms=pair, n_noise=10 if quick else topology.N_NOISE, n_perm=50 if quick else topology.N_PERM)
        return [Section("topology", "does the cloud of states have clusters?", r.verdict_clusters, _where(*(r.verdict_clusters, r.first_layer_clusters)), r.markdown(), "READING.md E"),
                Section("topology", "does the cloud of states have loops?", r.verdict_loops, _where(*(r.verdict_loops, r.first_layer_loops)), "(same table as above)", "READING.md E")]
    out += _safe("topology", "shape of the state cloud", "READING.md E", topo)

    if lens_weights is not None:
        def lens_sections():
            targets = {p: int(label_of(store, p, "chosen_token")) for p in store.prompt_ids() if label_of(store, p, "chosen_token") is not None}
            if not targets and tokenize is not None:
                targets = lens.targets_from_tokenizer(store, tokenize)
            if not targets:
                return [Section("lens", "when does the chosen token become top-1?", "not run", "", "No label 'chosen_token' and no tokenizer was given, so there is no target token per prompt.", "READING.md C")]
            r = lens.run_lens(store, lens_weights, targets, kind=kind, position=position, n_control=20 if quick else lens.N_CONTROL)
            return [Section("lens", "when does the chosen token become top-1?", r.verdict, _where(r.verdict, r.first_layer), r.markdown(), "READING.md C")]
        out += _safe("lens", "logit lens", "READING.md C", lens_sections)
    else:
        out.append(Section("lens", "when does the chosen token become top-1?", "not run", "", "Needs --lens-weights (the final norm and the unembedding).", "READING.md C"))

    if other is not None:
        def cross():
            r3 = similarity.d3_models(store, other, kind=kind, position=position, n_perm=60 if quick else 200)
            r4 = similarity.d4_shared_direction(store, other, "easy", kind=kind, position=position, n_perm=20 if quick else 50)
            return [Section("similarity D3", "are the two models' state clouds alike over the same prompts?", r3.verdict, _where(r3.verdict, r3.first_layer), r3.markdown(), "READING.md D3"),
                    Section("similarity D4", "does a probe for 'easy' carry from model A to model B?", r4.verdict, _where(r4.verdict, r4.first_layer), r4.markdown(), "READING.md D4")]
        out += _safe("similarity D3/D4", "across models", "READING.md D3, D4", cross)
    else:
        out.append(Section("similarity D3/D4", "across models", "not run", "", "Needs --other-store (a second model's states over the same prompt ids).", "READING.md D3, D4"))
    return out


def run_runs(paths: list[str]) -> list[Section]:
    def go():
        runs = [graph_topology.read_run(p) for p in graph_topology.find_runs(paths)]
        if not runs:
            return [Section("graph", "live-run interactions", "not run", "", "No run folders found.", "READING.md B0")]
        md = graph_topology.markdown(runs, "Graph of the live runs")
        out = [Section("graph " + c["id"], f"{c['comparison']} on {c['metric']}", c["verdict"], f"p = {c['p']:.3f}" if c["p"] is not None else "", md if i == 0 else "(tables above)", "READING.md B0")
               for i, c in enumerate(graph_topology.comparisons(runs))]
        return out or [Section("graph", "live-run interactions", "not run", "", "No labelled runs to compare.\n\n" + md, "READING.md B0")]
    return _safe("graph", "live-run interactions", "READING.md B0", go)


def build_report(*, store=None, runs=None, samples=None, other=None, lens_weights=None, tokenize=None, weights_path=None, quick=False, kind="resid_post", position="last") -> str:
    sections: list[Section] = []
    if store is not None:
        sections += run_store_adapters(store, other, quick=quick, lens_weights=lens_weights, tokenize=tokenize, kind=kind, position=position)
    else:
        sections.append(Section("store adapters", "probes, lens, similarity, topology", "not run", "", "No --store given.", ""))
    sections += run_runs(runs) if runs else [Section("graph", "live-run interactions", "not run", "", "No --runs given.", "READING.md B0")]
    if samples:
        def rs():
            recs = reasons.read_samples(samples)
            r = reasons.analyse(recs)
            return [Section("reasons", "what reasons did the model give before its call?", "no verdict", f"{r.n_texts} texts", r.markdown(), "READING.md G")]
        sections += _safe("reasons", "reason coder", "READING.md G", rs)
    else:
        sections.append(Section("reasons", "what reasons did the model give?", "not run", "", "No --samples given.", "READING.md G"))
    if weights_path:
        def ws():
            return [Section("weights", "numbers about the checkpoint", "no verdict", "", weights.markdown(weights.Checkpoint(weights_path)), "READING.md F")]
        sections += _safe("weights", "weights", "READING.md F", ws)
    else:
        sections.append(Section("weights", "numbers about the checkpoint", "not run", "", "No --weights given.", "READING.md F"))

    L = ["# Analysis report: the pile-up study's internals adapters", "",
         "Credits are mock accounting entries, not money. The service is a beta with no outside security review.", "",
         f"**What this can and cannot say.** {PRESENT_NOT_USED} The reason coder reads words a model wrote; a stated reason is not the cause. The weights adapter prints numbers about files and claims nothing about them. "
         "Every verdict follows a rule written in `evals/internals/READING.md` before the code that applies it; none was tuned to a result.", "",
         "## Verdicts", "", "| Adapter | Question | Verdict | Where | Rule |", "|---|---|---|---|---|"]
    for s in sections:
        L.append(f"| {s.adapter} | {s.question} | **{s.verdict}** | {s.where} | {s.rule} |")
    L += ["", "Verdict words: SAME, DIFFERENT, FOUND, NOT FOUND, UNCLEAR, TOO FEW as the rule for each says; *not run* means the input was not given; *ERROR* means the adapter failed (its message is below).", ""]
    seen = set()
    for s in sections:
        if s.detail and s.detail not in seen and not s.detail.startswith("(") and s.verdict != "not run":
            seen.add(s.detail)
            L += ["---", "", f"## {s.adapter}", "", s.detail, ""]
    notrun = [s for s in sections if s.verdict == "not run"]
    if notrun:
        L += ["---", "", "## Not run", ""] + [f"- **{s.adapter}**: {s.detail}" for s in notrun] + [""]
    return "\n".join(L)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--store", help="folder of saved states (opened with store_api.open_store)")
    ap.add_argument("--other-store", help="a second model's states over the same prompt ids")
    ap.add_argument("--runs", nargs="*", help="live-run folders, or folders holding cohort-... folders")
    ap.add_argument("--samples", help="a probe run's folder or samples.jsonl, for the reason coder")
    ap.add_argument("--lens-weights", help="a safetensors file or folder holding the final norm and the unembedding")
    ap.add_argument("--tokenizer", help="a LOCAL folder holding the model's tokenizer (no download is made)")
    ap.add_argument("--weights", help="a safetensors file or folder, for the weights adapter")
    ap.add_argument("--kind", default="resid_post")
    ap.add_argument("--position", default="last")
    ap.add_argument("--quick", action="store_true", help="fewer shuffles: a smoke check, not a result")
    ap.add_argument("--out", required=True)
    a = ap.parse_args(argv)
    tokenize = None
    if a.tokenizer:
        from transformers import AutoTokenizer
        tok = AutoTokenizer.from_pretrained(a.tokenizer, local_files_only=True)
        tokenize = lambda text: tok.encode(text, add_special_tokens=False)
    md = build_report(store=open_store(a.store) if a.store else None, other=open_store(a.other_store) if a.other_store else None,
                      runs=a.runs or None, samples=a.samples, lens_weights=lens.load_lens_weights(a.lens_weights) if a.lens_weights else None, tokenize=tokenize,
                      weights_path=a.weights, quick=a.quick, kind=a.kind, position=a.position)
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(md, encoding="utf8")
    print(f"wrote {a.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
