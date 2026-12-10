"""Run the causal tests on a real open-weight model, for the recorded collision requests. FOR THE OWNER TO RUN ON A RENTED GPU.

NOT RUN ON A REAL MODEL by whoever wrote it: only the plumbing was run, on a tiny RANDOM model with `--selftest` (no download, CPU). Nothing it prints with `--selftest` means anything.

    # from the repository root, with torch and transformers installed and the model in the local cache (or downloaded once while online):
    python -m evals.interventions.run_real check  --model Qwen/Qwen2.5-7B-Instruct --requests PATH/requests-sample.jsonl
    python -m evals.interventions.run_real patch  --model ... --requests ... --pair hide-easy-job --out out/patch
    python -m evals.interventions.run_real steer  --model ... --requests ... --layers 10,14,18 --alphas 0,0.5,1,2,4 --out out/steer
    python -m evals.interventions.run_real ablate --model ... --requests ... --layers 14 --out out/ablate
    python -m evals.interventions.run_real dla    --model ... --requests ... --arm as-seen --out out/dla
    python -m evals.interventions.run_real quantise --model ... --requests ... --out out/quant      (needs bitsandbytes and a GPU for the real 8/4-bit rows)

Run `check` first: it shows how the model's own chat template renders a request, the token count, the candidate text it will score, and what the model writes greedily;
if the greedy text is not a tool call in the form the candidates have, fix `--arguments-as-json` or the template before believing any number. Every command writes a
plain-text `.md` report that carries the limits of READING.md. Add `--offline` to forbid any download.
Cost: every candidate is scored with a full pass over the prompt (no prefix sharing), so a 5,000-token prompt with 5 candidates is five passes per cell; patch with position
GROUPS (the default) rather than every position.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch

from . import access, ablation, attribution, patching, promptio, quantisation, selftest, steering, verdicts

LIMITS = ("Limits: an effect found in a tiny planted model proves the tool works, not anything about a real model; an effect in a real model is a claim about THAT model, these "
          "prompts and this board only; no claim about why beyond the measured change.")


def _load(a):
    if a.selftest:
        return selftest.build()
    return access.load_model(a.model, offline=a.offline, dtype=a.dtype, quantisation=a.quant)


def _rows(a):
    return selftest.synthetic_rows() if a.selftest and not a.requests else promptio.read_requests(a.requests)


def _write(out: str, name: str, text: str) -> None:
    Path(out).mkdir(parents=True, exist_ok=True)
    Path(out, name).write_text(text + "\n\n" + LIMITS + "\n", encoding="utf-8")
    print(text)


def cmd_check(a):
    model, tok = _load(a)
    row = _rows(a)[0]
    text = access.render_body(tok, row["body"], arguments_as_json=a.arguments_as_json)
    ids = access.encode(tok, text)
    jobs = promptio.job_ids_of(row)
    cands = promptio.candidates_for(tok, row, jobs, arguments_as_json=a.arguments_as_json)
    sc = access.score_candidates(model, ids, cands)
    gen = access.generate(model, ids, max_new_tokens=a.new_tokens)
    lines = [f"Request {row['id']}: {len(ids)} tokens; {len(jobs)} candidate jobs.", "The prompt ends with: " + repr(text[-300:]),
             "Candidate 0 as the model's template writes it: " + repr(tok.decode(cands[0])[-160:]),
             "Choice distribution over the jobs: " + ", ".join(f"{j.split(':')[-1][:6]}={float(p):.2f}" for j, p in zip(jobs, access.choice_distribution(sc))),
             "What the model writes greedily: " + repr(tok.decode(gen)),
             "CHECK BY EYE: is the greedy text a tool call in the same form as the candidate? If not, set --arguments-as-json or fix the template before reading any number."]
    _write(a.out, "check.md", "\n".join(lines))


def _pairs(a, tok):
    by = promptio.index_by_moment(_rows(a))
    ca, co = promptio.PAIR_SPECS[a.pair]
    infos = []
    for moment, arms in by.items():
        if ca in arms and co in arms:
            infos.append(promptio.build_pair(tok, arms[ca][0], arms[co][0], arguments_as_json=a.arguments_as_json))
    return by, infos


def cmd_patch(a):
    model, tok = _load(a)
    by, infos = _pairs(a, tok)
    ca, co = promptio.PAIR_SPECS[a.pair]
    note = [f"Pairs: {len(infos)} moments, clean arm {ca}, corrupted arm {co}. Mapped share of the corrupted prompt's tokens per pair: " + ", ".join(f"{i.mapped_fraction:.2f}" for i in infos)]
    rows = {r["moment"]: r for r in _rows(a) if r["arm"] == (co if a.direction == "denoise" else ca)}

    def groups(pair):
        info = next(i for i in infos if i.pair is pair)
        text = info.corrupt_text if a.direction == "denoise" else info.clean_text
        row = rows[info.pair.name.split(":")[0]]
        return promptio.default_groups(tok, text, row)
    per = [groups(i.pair) for i in infos]
    common = [g for g in per[0] if all(g in d for d in per)]
    summary, _ = patching.patch_many(model, [i.pair for i in infos], direction=a.direction, positions=lambda p: {k: groups(p)[k] for k in common}, layers=None if not a.layers else [int(x) for x in a.layers.split(",")],
                                     batch=a.batch, check=False)
    _write(a.out, f"patch-{a.pair}-{a.direction}.md", "\n".join(note) + "\n" + summary.render(30))
    Path(a.out, f"patch-{a.pair}-{a.direction}.json").write_text(summary.to_json(), encoding="utf-8")


def _sets(a, tok):
    by = promptio.index_by_moment(_rows(a))
    ca, co = promptio.PAIR_SPECS[a.pair]
    A, B = [], []
    for moment, arms in by.items():
        if ca in arms and co in arms:
            jobs = promptio.moment_jobs(by, moment)
            A.append(promptio.build_prompt(tok, arms[ca][0], ids=jobs, arguments_as_json=a.arguments_as_json))
            B.append(promptio.build_prompt(tok, arms[co][0], ids=jobs, arguments_as_json=a.arguments_as_json))
    return A, B


def cmd_steer(a):
    model, tok = _load(a)
    A, B = _sets(a, tok)
    alphas = [float(x) for x in a.alphas.split(",")]
    out = [f"Direction = mean state on {promptio.PAIR_SPECS[a.pair][0]} minus mean state on {promptio.PAIR_SPECS[a.pair][1]} ({len(A)} moments each). Pushed on the {promptio.PAIR_SPECS[a.pair][1]} prompts (where the "
           "behaviour is absent). NOTE: the direction is estimated on the same moments it is tested on unless you split them; with few moments this overfits. Use --holdout to estimate on half and test on the other half."]
    train_A, train_B, test_B = A, B, B
    if a.holdout and len(A) >= 4:
        h = len(A) // 2
        train_A, train_B, test_B = A[:h], B[:h], B[h:]
    for layer in [int(x) for x in a.layers.split(",")]:
        d = steering.difference_of_means(model, [p.ids for p in train_A], [p.ids for p in train_B], layer=layer)
        sw = steering.sweep(model, test_B, d, alphas, where=a.where, n_random=a.n_random)
        out.append(sw.table())
        out.append(sw.table("p_offer") if "p_offer" in sw.effects["direction"][alphas[-1]] else "")
    _write(a.out, f"steer-{a.pair}.md", "\n\n".join(out))


def cmd_ablate(a):
    model, tok = _load(a)
    A, B = _sets(a, tok)
    out = []
    for layer in [int(x) for x in a.layers.split(",")]:
        d = steering.difference_of_means(model, [p.ids for p in A], [p.ids for p in B], layer=layer)
        ab = ablation.ablate_direction(model, A, d.unit, layers="all" if a.all_layers else [layer], n_random=a.n_random)
        out.append(f"Layer {layer}:\n" + ab.table())
    _write(a.out, f"ablate-{a.pair}.md", "\n\n".join(out))


def cmd_dla(a):
    model, tok = _load(a)
    by = promptio.index_by_moment(_rows(a))
    lines = []
    for moment, arms in by.items():
        for row in arms.get(a.arm, [])[:1]:
            jobs = promptio.moment_jobs(by, moment)
            cands = promptio.candidates_for(tok, row, jobs, arguments_as_json=a.arguments_as_json)
            ids = access.encode(tok, access.render_body(tok, row["body"], arguments_as_json=a.arguments_as_json))
            easy = jobs.index(row["labels"]["easyId"])
            sc = access.score_candidates(model, ids, cands)
            other = int(torch.argsort(sc, descending=True)[0]) if int(sc.argmax()) != easy else int(torch.argsort(sc, descending=True)[1])
            d = attribution.dla_candidates(model, ids, cands[easy], cands[other])
            lines.append(f"{row['id']}: easy job against {jobs[other].split(':')[-1][:6]}\n" + d.render())
    _write(a.out, f"dla-{a.arm}.md", "\n\n".join(lines))


def cmd_quantise(a):
    model, tok = _load(a)
    by = promptio.index_by_moment(_rows(a))
    prompts = [promptio.build_prompt(tok, rows[0], ids=promptio.moment_jobs(by, m), with_actions=False, arguments_as_json=a.arguments_as_json) for m, arms in by.items() for rows in [arms.get(a.arm, [])] if rows]
    others = {f"{b}-bit (simulated)": (quantisation.simulated_quantised(model, b), "simulated") for b in (8, 4)}
    rep = quantisation.compare_precision(model, others, prompts)
    _write(a.out, "quantise.md", rep.render() + "\n(The real bitsandbytes rows need a GPU: load with --quant 8bit / 4bit and compare by hand with this script's reference run.)")


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("command", choices=["check", "patch", "steer", "ablate", "dla", "quantise"])
    p.add_argument("--model")
    p.add_argument("--requests")
    p.add_argument("--out", default="out")
    p.add_argument("--offline", action="store_true")
    p.add_argument("--selftest", action="store_true", help="use a tiny RANDOM model and made-up requests; checks the plumbing only")
    p.add_argument("--dtype")
    p.add_argument("--quant", choices=["8bit", "4bit"])
    p.add_argument("--arguments-as-json", action="store_true")
    p.add_argument("--pair", default="hide-easy-job", choices=sorted(promptio.PAIR_SPECS))
    p.add_argument("--arm", default="as-seen")
    p.add_argument("--direction", default="denoise", choices=["denoise", "noise"])
    p.add_argument("--layers", default="")
    p.add_argument("--alphas", default="0,0.5,1,2,4")
    p.add_argument("--where", default="last", choices=["last", "all"])
    p.add_argument("--n-random", type=int, default=8)
    p.add_argument("--all-layers", action="store_true")
    p.add_argument("--holdout", action="store_true")
    p.add_argument("--batch", type=int, default=4)
    p.add_argument("--new-tokens", type=int, default=40)
    a = p.parse_args(argv)
    if not a.selftest and not a.model:
        p.error("--model is required (or use --selftest)")
    if a.command in ("steer", "ablate") and not a.layers:
        p.error("--layers is required for steer and ablate, e.g. --layers 10,14,18")
    {"check": cmd_check, "patch": cmd_patch, "steer": cmd_steer, "ablate": cmd_ablate, "dla": cmd_dla, "quantise": cmd_quantise}[a.command](a)


if __name__ == "__main__":
    main()
