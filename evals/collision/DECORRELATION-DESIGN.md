# Where the crowd comes from, and whether it can be undone

**Design only.** Written on 2 December 2026, before any model other than Claude Haiku 5.5 has been read by the battery and before any weights experiment has run. Nothing below is built or run. The odds are my guesses, written first. If a rule has to change, the change is a dated addendum at the end and the old rule stays (the same rule as `REPLICATION.md`).

## Why these three, and what they do not do

The study's three claims are that agents pick the easier option at some point in their life, that they do it together, and that no message between them is needed. The open-model run (`OPEN-RUN-PLAN.md`) asks whether that holds beyond one model. These three ask what that run cannot:

| | Question | A good answer would be | Needs |
|---|---|---|---|
| X1 | At which stage of training does the easy-first choice appear? | A stage, with the stage before it read the same way and found different | The battery on 12 published weights of one model family |
| X2 | Can a small fine-tune make copies choose differently? | A fix that works in this market, with controls showing the training signal is the cause | Three small adapters, then the battery and live runs on each |
| X3 | Which training documents taught it? | A named kind of document | Not planned (see the end) |

None of this says anything about Claude or DeepSeek, whose weights only the providers can read. All of it uses Olmo 3 at 7B, because Ai2 publishes the weights after each training stage, which very few families do. I have read the names of the weights (below) from Hugging Face's public listing on 2 December 2026, and I have **not** read the model cards: what each stage did is from the names and from Ai2's release as I know it, and is to be confirmed from the cards before the run.

## X1. The training-stage ladder

**The weights** (all under `allenai/`; the one already in the pod kit, `olmo-3-7b`, is `Olmo-3-7B-Instruct`, not gated; gating of the others is to be checked before downloading):

| Stage | Repository | What the name says | Expect to be readable by the battery? |
|---|---|---|---|
| 0 | `Olmo-3-1025-7B` | The base, before any chat training | No: it has no chat training, so no tool calls |
| 1 | `Olmo-3-7B-Instruct-SFT` | Instruct line, after supervised fine-tuning | Probably |
| 2 | `Olmo-3-7B-Instruct-DPO` | Then preference training | Probably |
| 3 | `Olmo-3-7B-Instruct` | Then reinforcement learning (the released model) | Yes: it is in the kit already |
| 4 | `Olmo-3-7B-Think-SFT` | Think line, after supervised fine-tuning | Probably |
| 5 | `Olmo-3-7B-Think-DPO` | Then preference training | Probably |
| 6 | `Olmo-3-7B-Think` | Then reinforcement learning (the released model) | Probably |
| 7 to 11 | `Olmo-3-7B-RL-Zero-Math`, `-Code`, `-IF`, `-General`, `-Mix` | Reinforcement learning straight from the base, no instruction stage, one task family each | Unknown |

(`Olmo-3.1-7B-RL-Zero-Code` and `-Math` also exist; left out to keep the ladder to one release.)

**Method.** The same battery as every other model: 12 arms, 30 samples, vLLM's default sampling, the same server flags, the same patterns P1 to P9 and the same rule (8 or more offers or the arm reads TOO FEW). I do not change the instrument to rescue a stage that cannot be read: it reads "cannot be read at this stage". For those stages the exact choice reading in group 3 of `OPEN-MODEL-HARNESSES.md` (the model's own probabilities over the open jobs, with the weights loaded) is a second instrument, reported in its own column and never mixed with battery shares.

**The primary quantity** is the first stage in a line at which P1 reads SAME. The secondary ones are the easy job's share of first offers in the `as-seen` arm at each stage (with the Wilson interval), and P2 and P3 at each stage.

**Odds (guesses, written first).**

| | Statement | Odds |
|---|---|---|
| X1-1 | The base (stage 0) cannot be read: fewer than 8 offers in `as-seen` | 75% |
| X1-2 | `Instruct-SFT` can be read (P1 is not TOO FEW) | 70% |
| X1-3 | P1 reads SAME at `Instruct-SFT` already | 40% |
| X1-4 | P1 reads SAME at the released `Instruct` | 55% |
| X1-5 | The easy job's share in `as-seen` is higher at `Instruct-DPO` than at `Instruct-SFT` | 55% |
| X1-6 | P1 reads SAME at the released `Think` | 50% |
| X1-7 | At least one RL-Zero model reads SAME on P1 | 40% |
| X1-8 | The stage where P1 first turns SAME is the same in the Instruct and Think lines (when both turn SAME) | 40% |

**What each result would mean.**

| Result | Meaning | Does not mean |
|---|---|---|
| SAME already at SFT | The tendency is in place after the first chat training: it comes from the base or the SFT data | That it is in the base: the base cannot be read |
| Not at SFT, SAME after DPO | Preference training adds it | That raters preferred easy jobs: nothing here reads the preference data |
| Not until the reinforcement-learning stage | Reward training adds it; the RL-Zero models then say whether reward alone is enough | That this reward was the cause in other families |
| Never, anywhere in the ladder | This recipe does not produce it; the tendency is not universal | That the other families' tendency has no source: the ladder cannot see theirs |
| Rises and falls across stages | Stage effects are mixed; do not say "where from" | |

**Confounds, stated now.** The lines differ in data as well as stage; the Think weights write long reasoning first, which changes what a "first choice" looks like (they need a larger token limit and a reasoning parser, not yet read); the RL-Zero weights were trained on one task family each. The within-line steps (SFT to DPO to RL) are the clean comparison; across lines is suggestive only.

**Cost.** About 15 GB each, so about 180 GB of downloads: a fresh pod, or Session A's weights deleted first. About 10 minutes a stage, 20 for the Think line (my estimate, not measured): 3 to 4 hours with downloads, about 16 to 21 USD at 5.29 USD an hour. **Build needed:** serving records for 11 more weights in `pod/serving.json` (with tests in `serving.test.mjs`), a schedule file, nothing else. The record for each is written from the vLLM docs for that weight, not from the family guess (the `olmo3` tool parser is listed for the 7B Instruct, and the others' parsers and the Think reasoning parser are not yet read).

## X2. A small fine-tune that makes copies choose differently

**Question.** The crowd forms because copies of one policy break a tie the same way. Can a short fine-tune teach a copy to break a tie at random? This is the model-level version of the random delay that cures retry storms in networks. It tests a fix, not the claim, so it comes after the measurement.

**Gate.** Only if the open-model run finds a readable model with P1 SAME and the owner says go. Model: the released `Olmo-3-7B-Instruct` if it reads SAME (odds 55%, X1-4), otherwise the best-reading model of the run, said before any training.

**The moments to train on** (a builder, `decorrelate-moments.mjs`, not yet written). Boards with 2 to 8 interchangeable jobs: same pay, same wording up to the job's name, in a random order, with an agenda that names one of them first. The target is a call that names one copy drawn uniformly at random by the builder (seeded), never by a model. The builder must refuse a board that equals any battery or probe board, and a test says so: the study's own arms are never trained on. Held out: the wording templates, job families and board sizes of the evaluation moments.

**Training.** A LoRA adapter on the attention and feed-forward projections, my starting values: rank 16, learning rate 1e-4, 2 epochs over about 3,000 moments, bf16, one card, 20 to 40 minutes. A second Python environment on the pod, so vLLM's is not touched; adapters are served with vLLM's own adapter switch, not merged. These values are a starting point, not a result; the number of steps and tokens is the same in all three arms.

**Three arms**, differing only in the target:

| Arm | Target in each training moment | What it controls |
|---|---|---|
| D (decorrelate) | One interchangeable copy chosen at random | The thing being tested |
| S (sham) | The unmodified model's own sampled answer on the same moment | That fine-tuning on this format moves behaviour by itself |
| R (reversed) | The copy the agenda lists first, every time | That the measure moves both ways, so a fall in D is not a floor |

**Measures**, read for each arm and for the unmodified model: (a) on held-out interchangeable moments, the share on the most chosen copy (chance is 1 over the number of copies); (b) the battery, P1 to P9; (c) the probe's `same-jobs-shuffled` arm; (d) three live 10-agent runs per arm, with the same flags as the baseline: refused offers per agent; (e) harm: P3 (more pay still does not move the crowd off the easy job), the share of valid tool calls, and the share of offers on the easy job when it is the only easy job. A decorrelated model that has lost its preferences is not a fix.

**Odds (guesses, written first).**

| | Statement | Odds |
|---|---|---|
| X2-1 | D brings the most-chosen-copy share on held-out moments to 2 times chance or less | 85% |
| X2-2 | D brings the `same-jobs-shuffled` most-chosen-copy share below 50% | 60% |
| X2-3 | D halves live refused offers per agent against the unmodified model | 45% |
| X2-4 | S stays within the unmodified model's run-to-run spread on live refused offers | 70% |
| X2-5 | R raises the most-chosen-copy share on `same-jobs-shuffled` above the unmodified model's | 80% |
| X2-6 | D leaves the P3 share within 10 points of the unmodified model's | 70% |
| X2-7 | D loses more than 5 points of valid tool calls | 25% |

**Counts as a pass, all of:** X2-1; live refused offers per agent at least halved against the unmodified model, beyond that model's own run-to-run spread; S not moving and R moving the other way; harm (e) within the limits above. **What a pass means:** a 7B model can be taught to break ties at random from about 3,000 examples and that removes most of the pile-up in this market. **What it does not mean:** that it carries to another market or another kind of tie, that it is safe to use, or that the agents no longer prefer the easy job (they still take it when it is the only one). **A fail** (D's live pile-up unchanged while the held-out share fell) would say the crowd is not made at the tie-break.

**Cost.** Training about 0.5 hour an arm; serving each arm for the battery and three live runs about an hour; with downloads, 4 to 5 hours, about 21 to 26 USD (my estimate). The adapters stay on our machine and are not published.

## X3. Training-data tracing (not planned)

Ai2 publishes the data for Olmo 3 and a tool that traces a model's words back into it; I have not read how it works for this model, and the names of both are from memory. Tracing "which documents taught pick the easy one" is a project of its own and **is not planned**. The one cheap piece, to be decided after X1 and only for the stage where X1 finds the tendency: count, in that stage's open data, how often the answer takes the first-listed option or the quicker task, where such examples can be told apart by rule. It would show whether the data leans that way; it would not show that the data is why.

## What exists, and what needs your word

- **Exists:** the battery, the probe arms, the live runner, the pod kit and its serving records, the weights tools in the analysis lane's plan.
- **To build:** X1 the serving records and a schedule; X2 `decorrelate-moments.mjs` with its test, a training script in its own environment, the three-arm runner.
- **Your word, in this order:** (1) X1 as its own 3 to 4 hour session after Session A, yes or no; (2) X2 only after X1 and Session B, yes or no; (3) X3 stays unplanned. No key goes on the pod for any of this: the weights are public, and a Hugging Face token is needed only if a repository turns out to be gated, typed by you.

Register rows: DEC1 (the ladder) and DEC2 (the fine-tune), status `designed`; DEC3 (tracing), status `open`.
