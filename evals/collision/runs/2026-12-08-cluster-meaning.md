# What the groups in the saved states stand for: the job, the board or the agent (predictions first)

Written on 8 December 2026, **before any saved state was read for this question.** Credits are mock accounting entries, not money. The service is a beta with no outside security review. No GPU, no model call, nothing spent: this reads the stores already on this laptop. One run per model, so every reading is **a lead**. What a state holds is not what the model uses.

## The question

The third reading (6 December, branch `claude/zen-elbakyan-4ff021`) found groups of states in all three open models and said: "What the clusters are (jobs, boards, agents) I did not test."

## What I had seen before writing this

- That reading's results: at the moment of choice, closeness goes with the job; before it (`last`), Qwen's closeness is explained by the page the agents shared; the same agent's states are closer in Qwen and, after the reasoning, in Nemotron, and not in gpt-oss.
- Its stored cluster numbers: most of what it called clusters is one large group (median share of the states in the largest group: 0.76 to 0.97) and small ones beside it.
- Counts of the labels, no state read: gpt-oss 186 moments, 47 jobs, 56 boards, 57 agents; Nemotron 153, 45, 29, 71; Qwen 311, 50, 33, 79. In 15, 29 and 35 moments no board is in view.

## Rules

**Moments** with a board in view. **Labels:** the job the agent chose; the board (the same job rows in the same order); the agent. **States:** `resid_post`, every stored layer, centred, with a smooth function of the prompt's length taken out (as the third reading did for its collision test), scaled to unit length. Three readings: `last` (main store, before any reasoning), `decision` answering at once, `decision` after the written reasoning.

**Three gaps**, each a difference of mean cosines, with the other labels held apart:

| Gap | Pairs that share | Against pairs that |
|---|---|---|
| job | the job, not the board | share neither |
| board | the board, not the job | share neither |
| agent | the agent, neither job nor board | share none of the three |

The null shuffles the one label over the moments (500 times, seed 0). A layer is marked when p is at most 0.05 and the gap is at least 0.05; **FOUND** needs three adjacent stored layers, **NOT FOUND** is no layer with p at most 0.05, and the rest is **UNCLEAR**.

**The groups themselves** are the third reading's (single linkage cut at the 10th percentile of distances, no length taken out). The largest group is set aside. Of the pairs that share a smaller group: the share with the same job, the same board, the same agent, each over the same share among all pairs (its **lift**), with the same shuffles.

## Predictions, with odds (gpt-oss / Nemotron / Qwen)

| # | Statement | Odds |
|---|---|---|
| B1 | Board gap FOUND at `last` | 0.50 / 0.80 / 0.90 |
| J1 | Job gap FOUND at `last` | 0.15 / 0.30 / 0.20 |
| A1 | Agent gap FOUND at `last` | 0.15 / 0.30 / 0.80 |
| B2 | Board gap FOUND at `decision`, answering at once | 0.40 / 0.75 / 0.85 |
| J2 | Job gap FOUND at `decision`, answering at once | 0.20 / 0.50 / 0.40 |
| J3 | After the written reasoning, the job gap is the largest of the three (median over layers) | 0.80 / 0.90 / 0.65 |
| C1 | At `last`, in the small groups, the board has the highest lift of the three (median over layers) | 0.50 / 0.70 / 0.75 |

21 statements. The odds add up to **11.5**: the number that I expect to hold.

## Results

(Written after the reading, below this line. Nothing above it is changed.)

Read on 8 December 2026 with `python -m evals.activations.cluster_meaning --out evals/collision/runs/2026-12-08-cluster-meaning-data` (numbers in `numbers.json` there). Moments with a board in view: gpt-oss 171 of 186, Nemotron 124 of 153, Qwen 276 of 311. **12 of 21 held (11.5 expected).**

| # | Statement, short | gpt-oss | Nemotron | Qwen |
|---|---|---|---|---|
| B1 | board gap FOUND at `last` | no | no | held |
| J1 | job gap FOUND at `last` | no | no | held |
| A1 | agent gap FOUND at `last` | no | no | held |
| B2 | board gap FOUND, answering at once | held | held | held |
| J2 | job gap FOUND, answering at once | held | held | held |
| J3 | job gap the largest after the reasoning | held, narrowly (0.032 to board 0.029) | no, a tie (agent 0.0358, job 0.0355) | held |
| C1 | board has the highest lift in small groups at `last` | held (all near chance) | no (job) | no (agent) |

Each gap cell: the verdict, the median gap over layers in cosine units, and the layers marked. `once` is `decision` answering at once; `decision` is after the written reasoning.

| Model | Reading | Layers | Job gap | Board gap | Agent gap | Small groups, lift: job / board / agent |
|---|---|---|---|---|---|---|
| gpt-oss | last | 24 | NOT FOUND (+0.00; 0) | UNCLEAR (+0.02; 1) | NOT FOUND (-0.02; 0) | 0.9 / 1.1 / 0.7 |
| gpt-oss | once | 24 | FOUND (+0.03; 3) | FOUND (+0.05; 9) | NOT FOUND (-0.01; 0) | 0.9 / 1.3 / 1.0 |
| gpt-oss | decision | 24 | FOUND (+0.03; 7) | FOUND (+0.03; 3) | UNCLEAR (+0.00; 1) | 0.0 / 2.8 / 0.0 |
| Nemotron | last | 52 | NOT FOUND (-0.00; 0) | UNCLEAR (+0.03; 2) | NOT FOUND (-0.04; 0) | 3.1 / 1.5 / 0.0 |
| Nemotron | once | 52 | FOUND (+0.01; 10) | FOUND (+0.03; 10) | NOT FOUND (+0.00; 0) | 0.3 / 0.5 / 0.0 |
| Nemotron | decision | 52 | FOUND (+0.04; 12) | UNCLEAR (+0.02; 0) | FOUND (+0.04; 19) | 0.5 / 0.7 / 0.0 |
| Qwen | last | 64 | FOUND (+0.07; 53) | FOUND (+0.04; 26) | FOUND (+0.04; 12) | 2.2 / 1.1 / 4.2 |
| Qwen | once | 64 | FOUND (+0.12; 64) | FOUND (+0.02; 6) | FOUND (+0.03; 25) | 4.0 / 1.4 / 0.0 |
| Qwen | decision | 64 | FOUND (+0.11; 61) | FOUND (+0.03; 4) | FOUND (+0.03; 26) | 0.0 / 1.2 / 0.0 |

**What it says.**

1. **The groups do not stand for one thing.** The third reading's small groups line up with a label beyond chance (p at most 0.05) in more than a quarter of the layers in only four places: Nemotron at `last` with the job (24 of 51 layers), Qwen at `last` with the agent (19 of 60), and Qwen answering at once with the job (19 of 35) and the board (14 of 35). Everywhere else they are about what shuffled labels give.
2. **Qwen's states follow the job most.** The same job puts two states closer than the same board or the same agent does, before any reasoning (0.07) and at the choice (0.11 to 0.12).
3. **In gpt-oss and Nemotron every closeness is small** (median gaps of 0.05 or less), whichever label.

**A check added after the results (not predicted, not scored).** In 85 of Qwen's 276 moments an agenda line names the chosen job, so the job gap could have been those words. Without those moments (`--skip-agenda-named`, 191 moments, `numbers-without-agenda-names.json`) the gap did not shrink: 0.10 at `last` (from 0.07), 0.16 answering at once (from 0.12) and 0.15 after the reasoning (from 0.11), still the largest of the three. So the agenda's naming is not what puts Qwen's states together by job.

**Limits.** One run per model: **leads**. What a state holds is not what the model uses; no causal test was run. Two agents who chose the same job both had its words somewhere in their prompts, so "the job" here cannot be told from "the same words on both pages".
