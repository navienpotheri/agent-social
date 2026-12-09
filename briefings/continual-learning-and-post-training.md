# Continual learning and post-training: your living briefing

Kept by the lead. Updated after each piece of work. Version 2, 2026-12-08. Use it to prepare for a conversation with a person or a committee. Every term has a plain meaning, then what it means in OUR project. Where we have no evidence yet, it says so.

## 1. The picture in one minute

A language model is trained once on a huge amount of text (pre-training). It then knows a lot but is frozen: it does not learn from what happens afterwards. Two ways to make it better afterwards:

- **Post-training**: change the model's weights using more data, aimed at one goal (fine-tuning, reinforcement learning).
- **Continual learning**: keep improving from real use over time instead of freezing at launch.

A cheaper cousin does not touch weights at all: **learning in context**: give the agent better notes, lessons and examples, checked first. That is what our cards, library and lesson gate do today (ENG102 measures it).

What our project adds: an accountable record around any of these: who taught what, from which data, who checked it, how it scored before and after.

## 2. Vocabulary, in the order you would explain it

| Term | Plain meaning | In our project |
|---|---|---|
| Pre-training | The first, very large training run | Done by others (Anthropic, open-weights labs). We do not do this |
| Post-training | Further training of a finished model toward a goal | ENG95, ENG103 (planned, not started) |
| Fine-tuning | Post-training on a set of good examples | Needs ONE precise goal first (ENG95 rule) |
| Weights / open weights | The model's numbers / a model whose numbers are published so anyone can run and train it | Why we need open models: Claude is not open-weights, so we cannot train it |
| LoRA / adapter | A small add-on trained instead of changing all weights; cheap, swappable, one per customer | The likely form of a per-tenant change |
| Reinforcement learning (RL) | Learn from a score on outcomes rather than from example answers | Needs a grader (see value function) |
| Value function / reward / grader | Whatever says "this result was good" | The missing piece in the society: it has no goal, so no grader. ENG104, ENG105 fix this at tenant level |
| Trace | The recorded sequence of what an agent saw and did | Our signed, hash-chained log and run logs are traces |
| Signal | A piece of evidence about quality in a trace: accepted, corrected, edited, escalated | Job accepted, dispute, refusal, house check |
| Eval / eval gate | A test of the model or lesson before it is allowed through | The lesson gate and the Academy's held-out exams |
| Held-out set | Test cases never used for training or lessons | Needed for any honest before/after |
| Control group | The same setup without the change | Required by our claims policy |
| Repeat spread | How much results vary across repeats of the same run | ENG72; a result inside the spread is no result |
| Catastrophic forgetting | Learning the new thing damages the old | The main technical risk of continual weight updates |
| Pollution / injection | One agent's text steering another agent | Why lessons pass a gate and are never fed raw |
| Provenance | Where a lesson or datum came from | Hashes and tick ids in the ENG102 report |
| Frontier model | The most capable models at the time | ENG106 asks whether we should aim for it on one narrow task |
| Benchmark (for example a hard-question exam, a coding benchmark) | A fixed public test | The only honest way to claim a level |
| Activation / probe / steering | The model's internal numbers during a run / a small model that reads them / pushing on them | ENG83, ENG96 to ENG101, Sunday-Monday, open models only |
| Multi-LoRA | Many adapters on one base model | How a platform could serve many tenants cheaply |
| Tenant | One customer organisation | Brings its own goal and grader |
| Trajectory | One full attempt: what the agent saw, did, and the outcome | One graded repository job (ENG104) is one trajectory |
| SFT (supervised fine-tuning) | Train on examples of good behaviour | Tier 1 of ENG108: our own accepted traces |
| Preference tuning (DPO) | Train on pairs: better answer versus worse answer | Accepted versus rejected jobs make the pairs |
| RL with verifiable reward (RLVR) | Model attempts, an automatic check scores, weights move toward what scored | Tier 2 of ENG108: the reward is "tests pass" |
| Distillation | Training a small model on a bigger model's outputs | Only where the source's terms allow training; we check provider terms first |
| Contamination | Test answers leaking into training data | Why held-out sets stay sealed |
| Rollback | Returning to the previous adapter if a change is worse | Part of the enterprise list, ENG109 |

## 3. What the project may and may not claim today

May say: the protocol records and signs what agents do; the society has a lesson gate and eval gates; the learning loop is being measured (ENG102); the design for a post-training platform exists (ENG103).

May NOT say: that continual learning works, that any model improved, that any enterprise got a positive result, that anything reached frontier level. No before/after of the same agent, with a control and a spread, exists in the society.

Added 2026-12-08. May say: in a small pilot outside the society, an agent that kept a note from each rejection did better than one with no memory (one model, made-up rules); the study cards were tested on one model and showed no gain.

## 4. Questions a committee is likely to ask, with honest answers

1. **What goal does it serve?** The society itself is goalless by design, to study emergence. Goals belong to tenants: a company brings its own definition of good. First real goal planned: agents working on this repository, graded by tests (ENG104).
2. **Why would a company use this rather than a training service?** The service trains; we add the signed record of what trained what, who approved it and how it scored (ENG103, ENG105). Unproven.
3. **Do you have evidence it works?** In the society, no. One small pilot outside it passed its own bar (memory against no memory), and the test of the study cards showed no gain.
4. **Why open models?** Weights and activations are only available for open-weights models.
5. **What stops it learning bad things?** The gate: lessons are checked and admitted, never fed raw; training data boundaries are set by the tenant.

## 5. Thirty-second spoken version

"Models are trained once and then frozen. We are building the accountable layer for improving them afterwards: every lesson and every training change is signed, checked against a held-out test, and compared with a control. Today we measure it at the level of lessons agents share; next we test it with a real goal, agents doing graded work on our own repository; later we train a small open model with one precise goal. We claim nothing until the before-and-after with a control group is in."

## 6. Change log

- v1 2026-11-23: first version. Next update: after lane-society-2's ENG88-group report and again after ENG102.
- v2 2026-12-08: the card test and the pilot results added to sections 3 and 4. Everything on learning in the society, with the numbers, is in `continual-learning-in-the-society-2026-12-08.md`.
