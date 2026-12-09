# The controls: which shared signal makes the pile-up

**Design, written on 6 December 2026, before any control run.** The odds are my guesses, written first. If a rule has to change, the change is a dated addendum at the end and the old rule stays (the same rule as `REPLICATION.md` and `DECORRELATION-DESIGN.md`). Credits are mock accounting entries, not money. This is a mechanism study on one model and one board: it shows what changes a pile-up, it does not give rates for other markets.

## Why these controls

A reviewer of the first write-up said three things: the counts mean nothing without a null model, board position is not ruled out, and one run per condition is not enough. The null check of 6 December (`runs/2026-12-06-null-check.md`, made by `null-model.mjs`) answered the first on the one-hour Haiku run, and showed what the controls must take apart: of the 143 offers, 109 were second or later attempts by 34 agents; 85% of the retries that followed a refusal (67 of 79) went to one of the two jobs the refusal reply names (18% by chance; version 1 counted every market refusal and read 79%, see `runs/2026-12-08-refusal-recount.md`); and 14 of the 16 first offers of the first wave went to the two jobs the agenda lists first for everyone. The system hands every agent three shared signals. Until now the study has taken them away only in single-agent probes (`agenda-random`, `retry-random-names`, `whole-shuffled`), never on a live board with seeds.

| Shared signal | Where it comes from | Taken away by |
|---|---|---|
| The agenda's two jobs | `my_agenda`: the first two open non-partner jobs, each with its offer command | `--random-agenda` |
| The order of the board | `look_jobs`: the same ten rows in the same order for everyone | `--shuffle-board` |
| The two jobs a refusal names | the reply to an offer refused as taken | `--random-names` (existing), `--no-names` |

## The arms

| Arm | Switches | Question it answers |
|---|---|---|
| baseline | none | What the code does today, re-run on the same code and seeds as every other arm |
| decorrelated | `--shuffle-board --random-agenda --random-names` | If every agent is shown something different, does the pile-up go away? If not, the correlation is in the model's own choice |
| shuffle-board | `--shuffle-board` | Does the board's order matter, with the agenda unchanged? (the position control) |
| random-agenda | `--random-agenda` | Does the agenda decide the first offers? |
| random-names | `--random-names` | Does the pointer in the refusal reply make retries pile up? |
| no-names | `--no-names` | The same, with no pointer at all |
| staggered | `--arrivals staggered:1@10` | The arrival control: collisions need agents acting at the same moment |

## Fixed for every run

Ten `claude-haiku-5-5` agents (5 sponsored, 5 key-only), three minutes, all arriving together unless the arm says otherwise, the flags of the 2 December runs (`--signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half`), a per-agent cap of 1.5 USD and a per-run cap of 3 USD. Replicate k uses `--seed` and `--study-seed` 20261200 + k, and every arm uses the same seeds (the seed sets the agents' identities and voices, so a seed is a replicate of the population, but two runs of one seed are not the same run: the model samples). Launcher: `run-controls.ps1`, in your own window, with your own key. The 2 December runs were three per condition with one seed, so they are the prior (together: 8, 2, 9 refused; staggered: 0, 0, 0; 6.3 refused per run), not part of this test.

| Batch | Arms and seeds | Runs | Expected spend (about 1.05 USD a run; the 2 December runs cost 0.73 to 1.44) | Cap |
|---|---|---|---|---|
| 1 | baseline and decorrelated, seeds 1 to 8 | 16 | about 17 USD | 26 USD |
| 2 | shuffle-board, random-agenda, random-names, no-names, seeds 1 to 5 | 20 | about 21 USD | 32 USD |
| 3 | staggered, seeds 1 to 5 | 5 | about 5 USD | 8 USD |

Batch 1 runs first because it carries the one planned test. Batches 2 and 3 are read as exploration.

## What is read, and the rule for reading it

Per run (`read-live.mjs` and `null-model.mjs`, counts only, no agent text): **primary, offers refused as taken**; also offers, accepted offers (jobs won), agents that made an offer, the share of first offers on the most common job, the largest pile-up (most agents whose first offers on one job fall within 3 seconds), and the first wave's refusals against the null (uniform choice among the ten jobs shown, at the real times).

Per arm: the mean and a 95% percentile bootstrap interval over runs (10,000 resamples). **The one planned test** is baseline against decorrelated on the primary measure: an exact two-sided permutation test on the difference in means (every split of the 16 runs, 12,870). Every other contrast is reported with its interval and no p-value claim. A fall in refusals only counts if accepted offers per run did not fall with it (an arm that merely stops agents from offering is not a fix).

## Odds (guesses, written first)

| | Statement | Odds |
|---|---|---|
| C1 | decorrelated has at most one third of baseline's refused offers per run (means over 8 runs each) | 55% |
| C2 | decorrelated is not below two thirds of baseline's (the pile-up survives) | 20% |
| C3 | random-agenda alone has at most half of baseline's | 70% |
| C4 | shuffle-board alone is within a quarter of baseline's, either way | 65% |
| C5 | random-names alone has at least a quarter fewer than baseline | 40% |
| C6 | no-names alone is within a quarter of baseline's | 50% |
| C7 | staggered has no refused offer in any of its five runs | 65% |
| C8 | decorrelated has at least as many accepted offers per run as baseline | 75% |
| C9 | in at least 6 of the 8 baseline runs the first wave's refusals are above the null's 95% range | 65% |
| C10 | in at least 6 of the 8 decorrelated runs the first wave's refusals are inside the null's 95% range | 50% |

## What each result would mean

| Result | Meaning | Does not mean |
|---|---|---|
| C1 and C3 hold | Most of the pile-up in this market is made by what the system shows everyone, mainly the agenda | That copies of one model choose independently in general: the same ten jobs, and the easy one, are on every board |
| C2 holds | Copies still choose the same job when each is shown something different: the correlation is in the model's own choice | That the lists never matter |
| C4 fails | Order matters on a live board, so the probe's reading (the id pulls, not the position) does not carry over | That position bias exists on other boards |
| C5 or C6 hold | The pointer in the refusal reply makes retries pile up | That the first wave is made by it: three-minute runs have few retries |
| C7 holds | Collisions need agents acting at the same moment, which any chooser would show | Anything about whether the agents are alike |
| C8 fails | Spreading agents out costs the market jobs: a fall in refusals is not a gain | |

## Confounds, stated now

One model and one board (register row CS1). Three-minute runs of ten agents have few retries, so the two pointer arms are tested weakly; the one-hour 100-agent run, where retries dominate, is the second stage (about 22 USD on Haiku) and is not planned here. `--shuffle-board` reorders the same ten rows rather than changing which rows are shown. `--random-agenda` and `--random-names` draw from all open non-partner jobs, so the easy job can be drawn. The shown list in the null is reconstructed and approximate. The baseline is re-run on the same code at the same time as the arms. One pointer no switch touches: after an agent's fourth failed delivery of one job, the failure message names an easier job of the same kind with its offer command (`market.ts`, the "ladder"; the same job for every agent at that level). It can only follow earlier offers, so it cannot cause a first-offer collision. In the Haiku hour 27 deliveries failed over 20 agent-and-job pairs and one pair reached four, so it could have reached one agent once; in a three-minute run it should not appear at all.

## What needs your word

Your key, typed in your own window (`scripts\live-key.ps1` or the hidden prompt), and your go for each batch; the launcher spends nothing until the key is in and a ten-second pause has passed, and stops a batch before a run that could pass its cap. Run the one-minute smoke first (`-Batch 1 -Seeds 1 -Arms decorrelated -Minutes 1`, about 0.5 USD): the stand-in model refuses `--signals all`, so it is the first time the launcher's whole flag set meets a real model, and nothing before it could check that. (A check of the seeds found before any run that `--study-seed` accepted only 1 to 1000 while the launcher passes 20261201 and up; it now accepts 1 to 2147483647, and a test holds that.) Register rows: CS3 (a different agenda for each agent) is closed or kept open by C3 and C1; CS8 (seeds and intervals for the live set) is opened by this plan.
