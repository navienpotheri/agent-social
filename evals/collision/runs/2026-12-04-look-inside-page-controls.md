# Look inside, second reading: the page controls (predictions first)

Written on 4 December 2026 (IST), **before the controls were built and before any store was read again.** Register row ACT9 (`docs/gaps-register.md`); the first reading and its open items are in `evals/collision/runs/2026-12-03-look-inside.md`. Nothing is pushed. The credits in the society are mock accounting entries, not money.

**What this is.** The first reading of the three open models' states and attention (4 December) was written up after the numbers were seen, with no prediction, and it named two controls it did not have. This note fixes what those two controls are, what counts as a result, and what I expect, so the second reading can be scored. **It is still one run per model, and I had seen the first reading's numbers when I wrote the guesses below**: they are informed guesses, not blind ones, and a hit proves little. What the second reading can do is take a lead away (the control reproduces it) or let it stand (it survives the controls built so far). It cannot turn a lead into a finding about the model; that needs a second run of each model with the predictions written first.

## The two problems the controls answer

1. **Page order (attention).** The control the first reading had takes only the *first*-listed job out of the competition. Qwen's page-order effect is the *last*-listed job (the chosen one in 0.44 of its moments, 0.21 by chance), and nothing took it out. Nemotron's is the first (0.58), gpt-oss's the first (0.33).
2. **The page (straight-line reader).** The reader was cross-validated with the *agent* as the group. Agents who offer on the same board at about the same time see (nearly) the same page and, in this society, often pick the same job, so a state that only carries *which page it is*, or *which jobs are on it*, can predict the choice without carrying the choice. The reader's pass at layer 0 at the end of the prompt, before any reasoning, is the line this makes least believable.

## What is fixed now

**A page.** For a moment, the jobs listed on the job board in its prompt, in page order (the `board_row` spans). Two moments are on *the same page* when their sets of board jobs share at least 0.8 of the jobs listed on either (Jaccard 0.8); pages are the connected components of that relation, and a moment with no board is a page of its own. I chose 0.8 by looking at the *inputs only* (no state, no attention): at 0.8 the boards of 150 to 310 moments fall into about 50 to 65 pages, the largest holding about a third of the moments; at 0.6 the largest page holds 38 to 58% of them. A block is a set of moments whose boards are identical, in the same order.

**Attention controls** (span kind `board`; a layer counts only when it reaches the board in at least half of the moments, as before; "above chance" as before: the 95% Wilson interval's lower end above the reference share and p at most 0.01, 2,000 shuffles, seeded):
- *Without the last-listed job*, and *without both ends*: the same reading as the first-listed control, taking out the last-listed job, or both, from every moment's competition (and dropping the moments that chose a job taken out).
- *Position-matched null*: the chosen job's **position** in each moment's list is handed to another moment with the same number of jobs listed (2,000 shuffles). It keeps both the layer's liking for a position and the agents' liking for a position, and cuts only the link between this moment's attention and this moment's choice. The reference share is the mean share of the shuffles, not one over the number of jobs.

**Straight-line reader, three ways** (the lane's reader and rule, READING.md B, unchanged: PCA to 128, 5-fold, balanced logistic regression, 100 shuffles, FOUND = three layers in a row pass; layers every 4th; jobs chosen fewer than 5 times dropped):
- **A, by agent**: the first reading's. Re-run with the others, for the same table.
- **B, by page**: the folds are the pages (so a test page was never seen in training) and the shuffle hands whole pages' labels to other pages. It removes "I have seen this page".
- **C, within the page**: only moments on a block that at least two moments share *and* on which the agents chose at least two different jobs; the folds are the pages; the shuffle moves labels **only inside a block** (identical boards), so the page's own job set, popularity and order are kept and only "which agent chose what" is cut. It removes "which jobs are on this page" and "which job is popular on this page". It is the test that matters here and the weakest in power: from the labels and boards alone (nothing else was looked at), the moments it can use are Qwen 208 (11 pages, 16 jobs), gpt-oss 86 (15 pages, 8 jobs), Nemotron 69 (10 pages, 4 jobs); for the view whose reasoning names no job, Qwen 79 (9 pages), and none for gpt-oss and Nemotron (so "TOO FEW" there). **A result of "not found" under C means the test did not find it with this few moments and pages, not that the information is absent.**

The state at `last` (the final prompt token) is the same in a main reading and its answer-at-once reading, so the `last` readings are one set of numbers, not two.

## What counts, and what I guess

Every statement below is about the view "every moment read", span kind `board`, and is scored hit or miss by the numbers the reading prints. "Layers" are the layers that reach the board.

| # | Statement | Probability |
|---|---|---|
| A1 | Qwen (main): without the last-listed job, at least 8 of the 16 layers are still above chance | 0.70 |
| A2 | Qwen (main): without both ends, at least 8 of 16 | 0.60 |
| A3 | Qwen (main): under the position-matched null, at least 8 of 16 | 0.65 |
| A4 | Qwen (answer at once): under the position-matched null, at least 8 of 16 | 0.65 |
| A5 | Nemotron (main): without both ends, at most 2 of the 6 attention layers are above chance | 0.85 |
| A6 | Nemotron (main): under the position-matched null, at most 2 of 6 | 0.70 |
| A7 | gpt-oss (main): without both ends, between 3 and 7 of the 12 layers that reach the board (the first-listed control left 5) | 0.65 |
| A8 | gpt-oss (main): under the position-matched null, at least 5 of 12 | 0.60 |
| A9 | gpt-oss (answer at once): without both ends, at most 6 of 24 | 0.65 |
| P1 | Main readings, state at `decision`, reader B: FOUND for Qwen, Nemotron and gpt-oss (each one scored; I say 0.85 each) | 0.85 each |
| P2 | State at `last`, reader B: FOUND for Qwen / FOUND for Nemotron / NOT FOUND for gpt-oss | 0.45 / 0.45 / 0.80 |
| P3 | State at `last`, reader C: not FOUND (NOT FOUND, UNCLEAR or TOO FEW) for Qwen / Nemotron / gpt-oss | 0.80 / 0.85 / 0.85 |
| P4 | Main readings, state at `decision`, reader C: FOUND for Qwen / Nemotron / gpt-oss | 0.55 / 0.55 / 0.50 |
| P5 | Answer-at-once readings, state at `decision`, reader B: FOUND for Qwen / Nemotron / gpt-oss | 0.70 / 0.55 / 0.40 |
| P6 | Answer-at-once readings, state at `decision`, reader C: FOUND for Qwen / Nemotron / gpt-oss | 0.50 / 0.35 / 0.30 |

That is 9 attention statements and 18 probe statements (P1 to P6, three stores each), 27 in all. The probabilities add up to 17.2: that is the number of hits I expect, and the second reading is scored by comparing it with the number of hits.

## How the second reading will be written up

- Each statement scored hit or miss with the numbers beside it; the sum of probabilities against the hits; misses first.
- A lead that survives every control built here is called "survives the controls built so far", never "found". A lead the control reproduces is called "explained by page order" or "explained by the page", with what the control cannot rule out (for the reader: the pile-up itself, the board's content, an agent's own history, and what the first layer of a recurrent block already mixes in from the whole prompt).
- The numbers of the first reading stay as they are; this one is added beside them. Where the same quantity is computed again (reader A, the first-listed control) it should equal the first reading's, and a difference is reported as a fault.
- The register row ACT9 stays open or becomes partial, not closed: one run per model, and the predictions are only partly blind.
- Not covered even then: a second run of each model with predictions written first; the Qwen exact-score check and its three moments (needs a GPU); a probe compared with an eager run of Nemotron's real weights (ACT8).

## Results

(To be filled in after the second reading, below this line, without editing anything above it.)
