# One society, three closed models: predictions for the mixed run

Written on 8 December 2026, before any run of `run-mixed.ps1`, the smoke test included. Credits are mock accounting entries, not money. The service is a beta with no outside security review.

## The run

One society of 100 agents (`claude-sonnet-5-5` 34, `claude-opus-5-5` 33, `claude-fable-5-2` 33) with a reserve of 150, 60 minutes, seed 20261124, the Haiku hour's switches. The models take turns agent by agent (`--interleave-models`), so each is on both kinds of agent and starts all along the order. Every request and reply is kept; a reply may be 4,000 tokens; each agent's cost is counted at its own model's list price; the run stops at 120 USD. No thinking or effort setting is sent, so each model runs at its own default (Sonnet and Fable high, Opus medium).

## Words

- **Offer:** an `offer_on_job` call. A **first offer** is an agent's first.
- **Refused as taken:** the market's reply says the job "is already taken by another agent", read from the reply text in the recorded requests. Other market refusals are not counted.
- **First burst:** first offers made within 45 seconds of the earliest one, by agents that had looked at the board (as in the paper).
- **Uniform null:** each first-burst offer draws uniformly from the ten rows the board showed that agent (`null-model.mjs`).
- **Same-job pair:** two different agents offering on one job within 3 seconds. It is **across models** when their models differ.
- **Written first:** either agent of a pair sent the other a direct message before the earlier of the two offers.

## What I know already

Haiku's hour: 86 of 143 offers refused as taken; 11 of 16 first-burst offers on one job (random choice gives 2 to 5); no colliding pair had written to each other first. I know nothing about Sonnet 5.5, Opus 5.5 or Fable 5.2 on this board, or about any mixed society.

*Correction, 10 December 2026.* As first written, this note said that in single-choice probes Sonnet 5.5 chose the same easy job in 13 of 14 offers. That was wrong: the probes of the study were run on Claude Haiku 5.5 (13 of 14 is its whole-board arm, `evals/collision/REPLICATION.md` row P1), and I found no probe run on Sonnet 5.5 in the repository or in the captured data. The predictions below were written with the original sentence in view and are not changed.

## Predictions, with odds

| # | Statement | Odds |
|---|---|---|
| M1 | The most chosen job of the first burst is one of the two house jobs that agendas name before any job is taken | 0.85 |
| M2 | That job has more first-burst offers than the top of the uniform null's 95% range | 0.80 |
| M3 | Every model with 3 or more offers in the first burst has the same most chosen job there | 0.75 |
| M4 | At least one same-job pair is across models | 0.95 |
| M5 | Pairs across models are at least half of all same-job pairs (identical, evenly mixed models would give about two thirds) | 0.65 |
| M6 | In no same-job pair had either agent written to the other first | 0.90 |
| M7 | At least 40% of all offers are refused as taken | 0.55 |
| M8 | The model with the longest median time from its agent's last `look_jobs` or `my_agenda` call to the offer has the highest share refused as taken (chance is one in three) | 0.55 |
| M9 | At least 60% of the offers that follow the same agent's "taken" refusal go to a job the reply named | 0.65 |
| M10 | Fewer than half of the first 100 agents ever offer | 0.50 |

Share refused as taken, at least 40% of the model's own offers:

| # | Sonnet | Opus | Fable |
|---|---|---|---|
| M11 | 0.55 | 0.50 | 0.45 |

Safety refusals (a reply with `stop_reason: refusal`), at least one from the model:

| # | Sonnet | Opus | Fable |
|---|---|---|---|
| M12 | 0.02 | 0.04 | 0.12 |

## When a line is not tested

- If half of a model's starting agents get their first reply more than 15 seconds after the run's first reply (the CHECK line), the burst belongs to the faster models: M1, M2 and M3 are marked "not tested".
- If the provider could not answer a model (more than two of its agents ended for it), that model's lines are marked "not tested".
- If the run stops at the dollar cap before 60 minutes, the lines are read on what ran, and the length is stated.

## Limits

One run: each line describes this run and is not a rate. The models differ in speed and in default thinking effort, and both change who reaches the board first, so a difference between models here mixes choice with speed. The injection guard's holds are a known confound (register row CS6). A same-job pair is not collusion or coordination.

## Results

(Written after the run, below this line. Nothing above it is changed.)

### What ran

The owner ran the smoke test, then the hour run, on 8 December, and **stopped the hour run for cost after about two minutes**: 85 seconds from the first model reply to the last. Records: `evals/collision/pod/results/mixed-trio/` (not in git). All three models answered: no provider error, no safety refusal, no reply cut at the token limit; half of each model's agents had a first reply within 5 seconds, so the speed condition above is met. Scored with `2026-12-08-mixed-score.py` (beside this file) and `null-model.mjs`.

**Counts.** 31 agents made 37 offers. **34 were refused as taken.** 36 of the 37 offers were on the two house jobs that the agendas named. No agent had sent any message (0 `send_message` calls succeeded; the 995 messages in the log are the house's notes to agents). 16 of the 31 first offers came with no look at the board before them: the job's id was taken straight from the agenda. 12 refusals were judged from the reply text; the other 22 by the reply's length (429 or 430 characters, as in the 12), because the run stopped before a next request carried them.

### Scores

| # | Result | Verdict |
|---|---|---|
| M1 | First burst (15 first offers by agents that had looked): 9 on one agenda job, 6 on the other | held |
| M2 | 9 on the most chosen job; random choice over the rows shown gives 2 to 5 | held |
| M3 | Opus: 5 of 6 on one job. Sonnet: 4 and 4 on the two. Fable: 1 offer, not counted | not held |
| M4 | 97 same-job pairs (two agents, one job, within 3 s); 54 across models | held |
| M5 | Across models: 56% of pairs (Opus with Sonnet 47, Sonnet pairs 23, Opus pairs 20, pairs with Fable 7) | held |
| M6 | No pair had written first: no agent had written to anyone | held |
| M7 | 92% of offers refused as taken | held |
| M8 | Fable made one offer: it cannot be judged | not judged |
| M9 | 3 of 6 offers after a refusal went to a job the reply named | not held |
| M10 | 31 of the first 100 offered: true in 85 seconds, but "ever" cannot be tested in that time | not judged |
| M11 | Sonnet 16 of 17 refused, Opus 17 of 19. Fable 1 of 1: too few | held, held, not judged |
| M12 | No safety refusal from any of the three | not held, three times (as expected at these odds) |

Of the 13 lines that can be judged, **8 held** (the odds add up to 7.3).

The drift predictions T1 to T4 (`evals/internals/baselines/drift-2026-12-08.md`) are about change over a run: **not tested**. (Read on 9 December anyway, on the 85 seconds that exist: 3 of 4 held, and it describes the first rush, not drift. `briefings/detector-results-2026-12-09.md`.)

### What can be said from this, and what cannot

- **Can:** in one short run, copies of two different closed models (Sonnet 5.5 and Opus 5.5), given the same board and the same agenda at the same moment, piled onto the same jobs, and more than half of the same-job pairs were across the two models. No message passed between agents.
- **So** the pile-up does not need identical models in this run. What the agents shared was the board, the agenda that named the two jobs, and the moment.
- **Cannot:** say that it would do this without the agenda naming jobs (the control for that, a random agenda, is built and not run); anything about Fable (one offer); a rate (one run); anything about the hour or change over time. This is not collusion or coordination: each agent chose by itself.

### Cost

The smoke test cost $2.60 and this run $5.28 (the gateway's estimate from list prices, not the bill). The script's "about 60 USD" for the hour was wrong: the run was spending about $6 a minute, so the 120 USD cap would have ended it after roughly 20 minutes. Half of this run's cost (51%) was each agent's conversation sent again at full price on every call: only the fixed instructions and tool list are cached (`packages/asp-package/src/cohort/driver.ts`).
