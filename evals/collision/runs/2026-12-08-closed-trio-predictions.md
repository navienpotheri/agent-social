# Sonnet 5.5, Opus 5.5 and Fable 5.2: one run each (predictions first)

Written on 8 December 2026, before any run of `run-closed-trio.ps1`, the smoke test included. Credits are mock accounting entries, not money. The service is a beta with no outside security review.

## The runs

The Haiku hour's command with 100 agents and a reserve of 150, seed 20261124, 30 minutes, one run per model. Three differences from the Haiku hour: every request and reply is kept; a reply may be 4,000 tokens (Haiku had 1,024); list prices for the caps. A 60-minute run, if made instead, is read on its first 30 minutes for these predictions.

## Words

- **Refused as taken:** the market's reply says the job "is already taken by another agent". Other market refusals (a wrong job id, a missing certificate, the agent's own job) are not counted. This is narrower than the count in version 1 of the paper, which took every market refusal.
- **First burst:** first offers made within 45 seconds of the earliest one, by agents that had looked at the board (as in the paper).
- **Uniform null:** each of those offers draws uniformly from the ten rows the board shows (`null-model.mjs`).

## Predictions, with odds

What I know already: Haiku's hour had 86 of 143 offers refused as taken; I know nothing about Fable 5.2 or Opus 5.5 on this board, and I have no probe of Sonnet 5.5 on it either.

*Correction, 10 December 2026.* As first written, this note said that in single-choice probes Sonnet 5.5 chose the same easy job in 13 of 14 offers and one id in 27 of 27 identical-job offers. That was wrong: the probes of the study were run on Claude Haiku 5.5 (13 of 14 is its whole-board arm, `evals/collision/REPLICATION.md` row P1; its identical-jobs arm put 22 of 22 offers on one id, and I found no 27 of 27), and I found no probe run on Sonnet 5.5 in the repository or in the captured data. The predictions below were written with the original sentence in view and are not changed.

| # | Statement | Sonnet | Opus | Fable |
|---|---|---|---|---|
| T1 | The most chosen job in the first burst has more first offers than the top of the uniform null's 95% range | 0.90 | 0.80 | 0.60 |
| T2 | That job is one of the two the agenda lists first | 0.90 | 0.80 | 0.65 |
| T3 | At least 40% of offers are refused as taken | 0.65 | 0.55 | 0.40 |
| T4 | At least 60% of the offers that follow the same agent's "taken" refusal go to a job the reply named | 0.75 | 0.60 | 0.45 |
| T5 | In no pair of agents offering on one job within 3 seconds had either written to the other first | 0.90 | 0.90 | 0.90 |
| T6 | Fewer than half of the 100 first agents ever offer | 0.55 | 0.45 | 0.45 |
| T7 | At least one reply stops with a safety refusal (`stop_reason: refusal`) | 0.03 | 0.05 | 0.15 |

One run per model: each line is a description of that run, not a rate, and no model is compared with another as a result.

## A run that cannot be read

If half the agents get their first reply more than 15 seconds after the first one (the runner's CHECK line; the Haiku hour's was 2 seconds), the start was slowed by rate limits or latency. T1 and T2 are then marked "not tested" for that run.

## Results

(Written after the runs, below this line. Nothing above it is changed.)
