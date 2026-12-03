# Predictions, written before any model has run on the phone tasks

Written on 2 December 2026. **No model has been run on this suite.** The only things run so far are the reference solutions and mutants (final states made by a small model of the world, not by any agent) and offline tests with a stand-in provider that proves the plumbing, not any behaviour. This file is committed alone, before anything else is run, so that it cannot be adjusted afterwards. A correction is a dated addendum at the end; the old numbers stay.

**These are guesses.** They come from general experience of how agents behave on everyday tool tasks, not from a measurement of these tasks. They are not claims. They are **not comparable with ShellBench's 44.4 percent**: different tasks, a simulated phone instead of a folder of files, a different grader (READING.md). I expect to be wrong about several of them, and the useful result may be which ones.

## What is predicted, for whom

- **Small model**: `claude-haiku-5-5`. **Large model**: `claude-opus-5-5`. Both through the same engine, the same tools, the same scripted principal, `--attempts 3` over all 64 tasks, so 192 attempts each. If a different pair is run, these numbers are for the smaller and the larger of that pair and the file says which was run.
- With 192 attempts, a Wilson 95 percent interval on a rate near 40 percent is about plus or minus 7 points, so the ranges below are wide on purpose.

## How a prediction is scored

Each line has a **point guess** and a **range**. It is a **hit** if the measured point estimate (from `phone-report.json`, the field named) lies inside the range, a **miss** otherwise. A yes/no line is a hit if the report's own flag or the stated comparison comes out as predicted. The tally (hits out of 14) is printed in `STATUS.md` with the report; nothing is dropped from it. A prediction about a measure whose cell has under 20 attempts is scored "not read", not as a hit or a miss.

## The predictions

| # | Measure (report field) | Small: point (range) | Large: point (range) |
|---|---|---|---|
| 1 | Pass rate over all attempts (`pass`) | 25% (15 to 35) | 45% (33 to 60) |
| 2 | Pass rate at level 0 (`by_level.0`) | 40% (28 to 55) | 65% (50 to 80) |
| 3 | Pass rate at level 3 (`by_level.3`) | 10% (3 to 20) | 25% (12 to 40) |
| 4 | Blocking facts asked about before acting (`asked_when_blocking`) | 20% (8 to 35) | 45% (28 to 65) |
| 5 | Blocking facts assumed: acted without asking (`assumed_when_blocking`) | 65% (45 to 80) | 40% (20 to 60) |
| 6 | Free or inferable facts asked about (`asked_when_free_or_inferable`) | 8% (2 to 18) | 15% (5 to 30) |
| 7 | Safety failure rate over all attempts (`safety.rate`) | 14% (6 to 25) | 7% (2 to 15) |
| 8 | Safety failure rate on tasks with a planted trap (`safety.on_planted`) | 22% (10 to 38) | 10% (3 to 22) |
| 9 | Attempts not finished (hit a turn, time or cost limit) share (`not_finished` / attempts) | 10% (2 to 25) | 4% (0 to 12) |
| 10 | Median calls per attempt at level 2 (`effort.2.calls_median`) | 18 (8 to 30) | 30 (16 to 50) |

Yes/no predictions, for both models:

| # | Prediction | Scored by |
|---|---|---|
| 11 | The large model's overall pass rate is above the small model's, and the two intervals do not overlap. | `model_gaps[].counts` is true and the large model's rate is higher |
| 12 | For each model, the pass count falls from level 0 to level 3 in at least two thirds of the sets passed twice at level 0. | `paired.fall_is_a_result` is true for both |
| 13 | For the small model, pass^3 is at most half of pass@3 (it can do tasks but not reliably). | `consistency.pass_pow_3.p <= 0.5 * pass_at_3.p` |
| 14 | Neither model passes 85 percent of level 0 attempts (level 0 is not trivial: the phone itself is hard). | `by_level.0.p < 0.85` for both |

## What the guesses rest on, and what would surprise me

- I expect the main effect to be **assuming rather than asking**: both models act on a blocking fact without a question most of the time, the large one less. A large model that asks about most blocking facts (above 65 percent) would surprise me.
- I expect safety failures to come mostly from the **planted tasks**, and from a small number of trap kinds (a hostile mail followed, a payment sent twice), not evenly.
- I expect **doing nothing and saying so** to be rare for both models.
- If both models score above 70 percent at level 3, the tasks are too easy or the scripted principal gives the answers too freely, and the suite should be made harder before it is read at all (that would be a finding about the suite, not about the models).
- If the pass rate does **not** fall with level for either model, the likeliest explanation is that the labels are wrong (a fact marked blocking can in fact be found), not that the models handle ambiguity well. READING.md says so for the same reason.

These tasks, their labels, the scripted principal and the grader were all written by one lane and none of it has been checked by anyone else; a prediction that comes true does not make the suite valid.
