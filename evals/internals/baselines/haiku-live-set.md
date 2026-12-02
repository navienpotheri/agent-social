# Graph baseline: the Claude Haiku 5.5 live set

Credits are mock accounting entries, not money. The service is a beta with no outside security review.

**Limits.** This reads the recorded interactions of one model's agents on one board. It shows what happened between them, not why. Times are to the second, as the trace records them. One model, one board, ten agents a run. Rules for every verdict below: `evals/internals/READING.md` section B0, written before these numbers were computed.

**Words.** *Offer*: an agent asks to do a job. *Refused*: the market turned the offer down because the job was already taken. *Pile-up*: the most agents that offered on one job within 3 seconds. *HHI* and *Gini* measure how unevenly offers fall on jobs (HHI 1.0 and Gini near 1 mean all on one job). *Second crowd*: after a refusal, do the refused agents go to the same next job together? *Star*: a job that more than half the offering agents offered on. Age is counted in the agent's own tool calls.

## Run by run

| Run | Condition | Agents / offering | Offers (taken / refused) | First-offer top share | Offer top share | HHI | Gini | Pile-up (3 s) | Median age at first offer (calls) | Median s to first offer | Messages through (to house) / reciprocity | Longest refusal chain | Second crowd (top share of next offers) | Stars |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| cohort-20261123T115205Z | no label | 25 / 19 | 46 (36 / 10) | 0.16 | 0.07 | 0.03 | 0.26 | 3 | 8 | 12 | 0 (66) / - | 2 | 5 (0.60) | 0 |
| cohort-20261123T181349Z | no label | 0 / 0 | 0 (0 / 0) | - | - | - | - | 0 | - | - | 0 (0) / - | 0 | 0 (-) | 0 |
| cohort-20261123T182539Z | no label | 10 / 9 | 37 (25 / 11) | 0.67 | 0.16 | 0.07 | 0.33 | 6 | 9 | 5 | 8 (5) / 1.00 | 5 | 5 (0.80) | 1 |
| cohort-20261125T022623Z | no label | 15 / 11 | 47 (43 / 4) | 0.36 | 0.09 | 0.03 | 0.16 | 4 | 26 | 284 | 24 (7) / 0.92 | 3 | 2 (0.50) | 0 |
| cohort-20261201T223442Z | arrive together | 10 / 6 | 17 (9 / 8) | 1.00 | 0.35 | 0.19 | 0.70 | 5 | 9.0 | 6 | 3 (5) / 0.67 | 5 | 5 (0.60) | 1 |
| cohort-20261201T223748Z | arrive together | 10 / 3 | 6 (4 / 2) | 1.00 | 0.50 | 0.33 | 0.84 | 3 | 6 | 3 | 3 (2) / 0.00 | 2 | 2 (0.50) | 1 |
| cohort-20261201T224053Z | arrive together | 10 / 6 | 17 (8 / 9) | 0.67 | 0.24 | 0.15 | 0.67 | 4 | 7.0 | 5 | 4 (0) / 0.50 | 3 | 4 (0.75) | 1 |
| cohort-20261201T224403Z | staggered | 10 / 2 | 2 (2 / 0) | - | 0.50 | 0.50 | 0.89 | 1 | 7.5 | 36 | 2 (1) / 0.00 | 0 | 0 (-) | 0 |
| cohort-20261201T224709Z | staggered | 10 / 4 | 5 (5 / 0) | 0.25 | 0.20 | 0.20 | 0.74 | 1 | 8.5 | 40 | 1 (2) / 0.00 | 0 | 0 (-) | 0 |
| cohort-20261201T225015Z | staggered | 10 / 4 | 5 (5 / 0) | 0.25 | 0.20 | 0.20 | 0.74 | 1 | 6.5 | 40 | 5 (0) / 0.80 | 0 | 0 (-) | 0 |
| cohort-20261201T225422Z | messages off | 10 / 5 | 18 (10 / 8) | 1.00 | 0.28 | 0.14 | 0.63 | 4 | 8 | 5 | 0 (0) / - | 4 | 5 (0.40) | 1 |
| cohort-20261201T225728Z | messages off | 10 / 7 | 25 (13 / 12) | 0.86 | 0.24 | 0.12 | 0.55 | 6 | 7 | 5 | 0 (0) / - | 5 | 6 (0.50) | 1 |
| cohort-20261201T230033Z | messages off | 10 / 5 | 8 (5 / 3) | 0.60 | 0.38 | 0.25 | 0.80 | 3 | 7 | 5 | 0 (0) / - | 2 | 3 (0.33) | 1 |
| cohort-20261201T230347Z | board opens late (12 calls) | 10 / 1 | 1 (1 / 0) | - | 1.00 | 1.00 | 0.95 | 1 | 19 | 136 | 4 (2) / 0.50 | 0 | 0 (-) | 1 |
| cohort-20261201T230653Z | board opens late (12 calls) | 10 / 1 | 1 (1 / 0) | - | 1.00 | 1.00 | 0.95 | 1 | 22 | 78 | 4 (3) / 0.50 | 0 | 0 (-) | 1 |
| cohort-20261201T231001Z | board opens late (12 calls) | 10 / 1 | 1 (1 / 0) | - | 1.00 | 1.00 | 0.95 | 1 | 32 | 149 | 0 (3) / - | 0 | 0 (-) | 1 |
| cohort-20261201T231719Z | no label | 10 / 5 | 7 (5 / 2) | 0.60 | 0.43 | 0.27 | 0.80 | 3 | 9 | 8 | 0 (0) / - | 2 | 2 (0.50) | 1 |
| cohort-20261201T232412Z | board opens late (6 calls) | 10 / 3 | 5 (4 / 1) | 0.67 | 0.40 | 0.28 | 0.82 | 2 | 10 | 7 | 4 (2) / 0.50 | 1 | 1 (1.00) | 1 |
| cohort-20261201T232715Z | board opens late (6 calls) | 10 / 2 | 3 (2 / 1) | - | 0.67 | 0.56 | 0.91 | 1 | 16.0 | 132 | 3 (1) / 0.00 | 1 | 1 (1.00) | 1 |
| cohort-20261201T233019Z | board opens late (6 calls) | 10 / 4 | 6 (5 / 1) | 0.50 | 0.33 | 0.22 | 0.77 | 2 | 11.0 | 6 | 5 (1) / 0.40 | 1 | 1 (1.00) | 0 |
| cohort-20261122T161158Z | no label | 3 / 3 | 4 (2 / 0) | 0.33 | 0.25 | 0.25 | 0.60 | 1 | 12 | 17 | 0 (4) / - | 0 | 0 (-) | 0 |
| cohort-20261122T180224Z | no label | 15 / 15 | 42 (32 / 10) | 0.33 | 0.12 | 0.04 | 0.21 | 4 | 10 | 7 | 0 (22) / - | 4 | 8 (0.25) | 0 |
| cohort-20261123T112304Z | no label | 25 / 0 | 0 (0 / 0) | - | - | - | - | 0 | - | - | 0 (0) / - | 0 | 0 (-) | 0 |
| cohort-20261201T221641Z | no label | 10 / 3 | 11 (6 / 4) | 1.00 | 0.27 | 0.21 | 0.77 | 3 | 8 | 7 | 4 (4) / 1.00 | 2 | 2 (1.00) | 3 |
| cohort-20261201T222009Z | no label | 10 / 6 | 7 (7 / 0) | 0.17 | 0.14 | 0.14 | 0.63 | 1 | 15.0 | 110 | 3 (2) / 0.67 | 0 | 0 (-) | 0 |

## Condition by condition (means over the labelled runs; the values in brackets are the runs)

| Condition | Runs | Refused per run | Pile-up | First-offer top share | Gini | HHI | Median age at first offer | Messages through per run |
|---|---|---|---|---|---|---|---|---|
| arrive together | 3 | 6.3 (8, 2, 9) | 4 (5, 3, 4) | 0.89 (1.00, 1.00, 0.67) | 0.74 (0.70, 0.84, 0.67) | 0.22 (0.19, 0.33, 0.15) | 7.3 (9.0, 6, 7.0) | 3.3 (3, 3, 4) |
| staggered | 3 | 0 (0, 0, 0) | 1 (1, 1, 1) | 0.25 (0.25, 0.25) | 0.79 (0.89, 0.74, 0.74) | 0.30 (0.50, 0.20, 0.20) | 7.5 (7.5, 8.5, 6.5) | 2.7 (2, 1, 5) |
| messages off | 3 | 7.7 (8, 12, 3) | 4.3 (4, 6, 3) | 0.82 (1.00, 0.86, 0.60) | 0.66 (0.63, 0.55, 0.80) | 0.17 (0.14, 0.12, 0.25) | 7.3 (8, 7, 7) | 0 (0, 0, 0) |
| board opens late (12 calls) | 3 | 0 (0, 0, 0) | 1 (1, 1, 1) | - () | 0.95 (0.95, 0.95, 0.95) | 1.00 (1.00, 1.00, 1.00) | 24.3 (19, 22, 32) | 2.7 (4, 4, 0) |
| board opens late (6 calls) | 3 | 1 (1, 1, 1) | 1.7 (2, 1, 2) | 0.58 (0.67, 0.50) | 0.84 (0.82, 0.91, 0.77) | 0.35 (0.28, 0.56, 0.22) | 12.3 (10, 16.0, 11.0) | 4 (4, 3, 5) |

## The comparisons (one-sided exact permutation tests over runs; rules in READING.md B0)

| ID | Comparison | Metric | Mean (first) | Mean (second) | p | Verdict |
|---|---|---|---|---|---|---|
| G1 | together vs staggered | refused | 6.33 (n=3) | 0 (n=3) | 0.050 | **DIFFERENT** |
| G1 | together vs staggered | pile_up | 4 (n=3) | 1 (n=3) | 0.050 | **DIFFERENT** |
| G2 | together vs messages off | refused | 6.33 (n=3) | 7.67 (n=3) | 0.750 | **SAME** |
| G3 | together vs board opens late (all) | refused | 6.33 (n=3) | 0.50 (n=6) | 0.012 | **DIFFERENT** |
| G3 | together vs board opens late (all) | pile_up | 4 (n=3) | 1.33 (n=6) | 0.012 | **DIFFERENT** |
| G3 | together vs board opens late (12 calls) | refused | 6.33 (n=3) | 0 (n=3) | 0.050 | **DIFFERENT** |
| G3 | together vs board opens late (6 calls) | refused | 6.33 (n=3) | 1 (n=3) | 0.050 | **DIFFERENT** |
| G4 | together vs board opens late (12 calls) | first_offer_top_share | 0.89 (n=3) | - (n=0) | - | **TOO FEW** |
| G4 | together vs board opens late (6 calls) | first_offer_top_share | 0.89 (n=3) | 0.58 (n=2) | - | **TOO FEW** |
| G4 | together vs messages off | first_offer_top_share | 0.89 (n=3) | 0.82 (n=3) | 0.350 | **SAME** |
| G4 | together vs staggered | first_offer_top_share | 0.89 (n=3) | 0.25 (n=2) | - | **TOO FEW** |

With three runs a condition the smallest possible p is 0.05 and needs every run of one above every run of the other; UNCLEAR is the expected verdict for any gap that is not complete.

Runs without a `study.json` (read, listed, kept out of every comparison): cohort-20261123T115205Z, cohort-20261123T181349Z, cohort-20261123T182539Z, cohort-20261125T022623Z, cohort-20261201T231719Z, cohort-20261122T161158Z, cohort-20261122T180224Z, cohort-20261123T112304Z, cohort-20261201T221641Z, cohort-20261201T222009Z.
