# The row-reorder test: is it the row's place or the job? (predictions first, NOT RUN)

Written on 8 December 2026, before any run of `row-reorder.mjs` against a model. Register row CS11. Credits are mock accounting entries, not money. The service is a beta with no outside security review.

## What it does

It takes a moment where an agent offered on a job that was a row of the board in its prompt, and puts that exact request to the same model again, with only the board's job rows moved. The text of each row, its offer count and the note above the rows stay as they were.

| Arm | The rows of the latest board |
|---|---|
| `as-seen` | unchanged (the model samples, so this is the comparison and not the recorded answer) |
| `top-to-bottom` | the first row moved to the last place |
| `reversed` | in the opposite order |
| `shuffled` | in a random order, drawn afresh for each sample |

Every board reply in the same prompt is put in the same order. A row that the 2,000-character cut broke stays where it was, last. By default: each agent's first pick, 60 moments a run at most, 5 samples an arm, so at most 1,200 requests a run.

**What there is to replay** (dry run, nothing sent): gpt-oss 44 moments (guard on) and 52 (guard off), Nemotron 59, Qwen only 9, because most of Qwen's picks went to the row that the cut broke, which cannot be moved. R6 is therefore weak.

**How to read it.** If the row's place matters, the row **shown first** keeps more than equal odds when the rows move. If the job matters (its words, its pay, the offers already on it), the job that **was first** keeps more than equal odds wherever it stands.

## What I know already

gpt-oss and Nemotron keep taking the top row left of the boards they saw, also among agent-posted jobs alone (`hour-runs-2026-12-08.md`). The board lists the oldest open job first, so row and age are one thing there. Age is not written on a row; the number of offers on the job is. Qwen did not take the top row: it took the job its agenda names. In the Haiku probes of 2 December, with every job worded alike, shuffling the rows did not move the choice: the agenda decided it.

## Predictions, with odds

"Above equal odds" means more than 2 standard deviations above, over the offers that went to a row.

| # | Statement | gpt-oss | Nemotron |
|---|---|---|---|
| R1 | `as-seen`: the first row is taken above equal odds again | 0.90 | 0.90 |
| R2 | `top-to-bottom`: the new first row is above equal odds | 0.75 | 0.80 |
| R3 | `top-to-bottom`: the old first job, now last, is still above equal odds | 0.35 | 0.35 |
| R4 | `shuffled`: the row shown first is above equal odds | 0.70 | 0.75 |
| R5 | `shuffled`: the job that was first is above equal odds | 0.30 | 0.30 |

For Qwen: no arm puts the row shown first above equal odds (R6, 0.80).

11 statements. The odds add up to **6.8**: the number that I expect to hold.

## Limits

The recorded moments are those where the model did take a row, so this says how a choice among rows is made, not how often a model chooses from the board. The note "Two-agent jobs are listed first" can become untrue when rows move. One run per model gave the moments: a lead.

## How to run it (not done; it needs the model served again)

Serve the model as in the pod session (`pod/serve.mjs`, vLLM's `/v1/messages`) and run this on the pod, or tunnel the port to this laptop where the run folders are. Dry run first:

```
node evals/collision/row-reorder.mjs --runs <cohort run folder> --dry-run
node evals/collision/row-reorder.mjs --runs <cohort run folder> --provider-url http://127.0.0.1:8000 --out evals/collision/results/row-reorder-<model>
node evals/collision/row-reorder.mjs --read evals/collision/results/row-reorder-<model>
```

## Results

(Written after the run, below this line. Nothing above it is changed.)
