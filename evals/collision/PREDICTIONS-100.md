# What a 100-agent run should show: predictions written before any run

Written on 2 December 2026 and committed before the calibration runs, the rungs below 100 and the 100-agent runs themselves, so that the commit is the time stamp. Credits are mock accounting entries, not money. Everything here is a model's output: it says what follows if agents at 100 behave as the agents at 10 did, on the board the engine builds for 100. It is not a measurement, and one model (Claude Haiku 5.5) and one board are all it speaks for.

## What is being tested

The ten-agent live set (`runs/2026-12-02-live-set.md`) found that the pile-up on the easy job needs the agents to decide in the same few seconds and does not need messages; staggering arrivals or opening the board late removed it. The open question is whether the pile-up **scales with the number of agents** the way the mechanism says, and whether the one fix that changes only what a refused agent is told holds at scale.

Two arms, same everything else:

- **baseline**: a refused agent is told the first two open jobs in release order, which are the same two for every refused agent (the engine as it is).
- **random-names**: a refused agent is told two open solo jobs drawn at random for it, in the same words (`--random-names`).

The setting follows the owner's wish that the agents start together and are not spread over the map: the flags of the ten-agent live set without `--orientation` and `--markers`, 100 agents (50 sponsored, 50 key-only), 5 minutes. The engine's board for 100 agents has **44 solo jobs and 8 partner jobs**, six of the solo jobs at level 1, and every agent is shown the same top ten rows and, near the start, the same two agenda jobs. Real-model runs start all agents at the same instant (the 0.4 s start spacing of the scripted path does not apply to them).

## What the model is, and what it was built from

Every agent that goes for a job early looks at the board, and one model turn later offers; the house takes the first offer on a job; a refused agent is told two jobs and offers on one of them a turn later. The model replays that with the values measured on six live runs of ten agents arriving together (three with messages on, three off; they behave alike here):

| Measured on the ten-agent runs | Value used |
|---|---|
| Agents that make a first offer, all in the first 15 s | 32 of 60 (53%) |
| Seconds from the start to a first offer | median 5, 10th to 90th percentile 4 to 9 (the 32 values are in the model) |
| Seconds from the agent's last look at the board to its first offer | median 2.6, 25th to 75th 2.1 to 3.1 (this is the window in which another offer can take its job) |
| First offers made while the top job was still open at the agent's last look that went to it | 27 of 28 |
| After a refusal: next offer to the first named job / the second / another job | 22 / 18 / 0 of 40; every refused agent offered again, a median 1.4 s later |

`node evals/collision/pileup-model.mjs --draws 3000 --seed 5` prints everything below. The uncertain values are drawn too in the predictions: the share that go early (40% to 65%), the share that take the top job when it is open (85% to 100%), how much slower the agents get under load (1 to 2 times), and which rule picks a job once the top one is gone (the first open job in the board's order, or the easier of the first two on the agenda).

### The check against the ten-agent runs

| | Model: median (5th to 95th percentile) | Observed, six runs |
|---|---|---|
| Refused offers per run, together | 4 (1 to 12) | 8, 2, 9, 7, 11, 3 (mean 6.7) |
| Biggest pile-up in 3 s | 4 (2 to 6) | 5, 3, 4, 4, 6, 3 (mean 4.2) |
| Refused offers per run, one agent every 10 s | 0 (0 to 1) | 0, 0, 0 |

*Corrected on 10 December 2026 (register row CS10): the fourth and fifth observed values were 8 and 12 (mean 7.0) when every market refusal was counted as taken; the corrected count is 7 and 11 (`runs/2026-12-08-refusal-recount.md`). The six runs are still inside the model's range. The predictions below were written before any 100-agent run and are not changed.*

The model reproduces the pile-up and the staggered result, and **runs low on refusals**: at a fixed number of agents going early it gives about 75% to 85% of what the runs showed. The limits below are widened for that.

## The predictions

By number of agents (median, then the 5th to 95th percentile over 3000 runs with the uncertain values drawn):

**25 agents** (29 solo jobs, 5 partner jobs)

| Arm | Refused offers in all | Of them in the first minute | Biggest pile-up in 3 s | Holding a job at 1 min | at 5 min | Never got one | Most refusals on one agent |
|---|---|---|---|---|---|---|---|
| baseline | 28 (9 to 57) | 27 (8 to 56) | 7 (4 to 11) | 12 (7 to 17) | 13 (8 to 18) | 12 (7 to 17) | 6 (3 to 9) |
| random-names | 11 (5 to 17) | 11 (5 to 17) | 7 (4 to 11) | 13 (8 to 18) | 13 (8 to 18) | 12 (7 to 17) | 2 (1 to 3) |

**50 agents** (44 solo jobs, 8 partner jobs)

| Arm | Refused offers in all | Of them in the first minute | Biggest pile-up in 3 s | Holding a job at 1 min | at 5 min | Never got one | Most refusals on one agent |
|---|---|---|---|---|---|---|---|
| baseline | 112 (47 to 199) | 109 (46 to 194) | 14 (8 to 20) | 24 (16 to 30) | 26 (18 to 34) | 24 (16 to 32) | 11 (7 to 15) |
| random-names | 25 (15 to 38) | 25 (15 to 37) | 13 (7 to 20) | 25 (18 to 34) | 26 (18 to 34) | 24 (16 to 32) | 2 (2 to 4) |

**100 agents** (44 solo jobs, 8 partner jobs)

| Arm | Refused offers in all | Of them in the first minute | Biggest pile-up in 3 s | Holding a job at 1 min | at 5 min | Never got one | Most refusals on one agent |
|---|---|---|---|---|---|---|---|
| baseline | 415 (224 to 647) | 403 (215 to 630) | 26 (18 to 36) | 41 (32 to 44) | 44 (38 to 44) | 56 (56 to 62) | 20 (15 to 23) |
| random-names | 80 (43 to 117) | 78 (42 to 114) | 26 (17 to 37) | 44 (37 to 44) | 44 (38 to 44) | 56 (56 to 62) | 5 (3 to 7) |

In words:

1. **The baseline's refusals grow faster than the number of agents**: per agent 0.4 at ten (the model; 0.7 observed), 1.1 at 25, 2.2 at 50, 4.2 at 100. Every refused agent is sent to the same two jobs, so each wave of refusals feeds the next.
2. **Random names removes about four fifths of the refusals at 100** (415 to 80) and leaves them at about 0.5 to 0.8 per agent at every size. It does **not** change the biggest pile-up (26 against 26): the first choices are made before any refusal, so this fix cannot touch them.
3. **The board is the limit, not the fix.** Only 44 solo jobs exist for 100 agents; in both arms about 44 agents hold a job within five minutes and the rest never get one (about half of them never offered in the first place). A fix that spreads the refusals does not make more jobs.

## How each result will be read

The model runs low at ten, so each band below is the model's 5th to 95th percentile widened by 1.5 times each way, and a result inside it counts as agreeing.

| | Prediction | Agrees if | If outside |
|---|---|---|---|
| R1 | Baseline refusals at 100: 415 | 150 to 970 | Under 150: the agents fall out of step at scale (load, or fewer going early) and the pile-up is not growing with the square. Over 970: a stronger convoy effect than the ten-agent runs show. |
| R2 | Random names cut the refusals by about 80% | at least 60% fewer, and no more than 200 | A smaller cut: the cascade is not the shared fallback alone. |
| R3 | Refusals per agent grow with the number of agents (baseline) | at 100 at least 3 times the ten-agent figure (0.7), that is at least 2.1 | Less: the growth is closer to linear than the mechanism says. |
| R4 | Biggest pile-up in 3 s at 100: 26 in both arms | 12 to 54 in the baseline; the random-names figure within 30% of the baseline's | A smaller pile-up with random names: the fix also changed first choices (through the agenda, say). |
| R5 | Agents holding a job by 5 minutes: 44 in both arms (the 44 solo jobs) | 30 to 52 (52 is every job on the board, partner jobs included) | More than 52: the supply of jobs is not what the board listing says. Fewer than 30: agents give up or are slow. |
| R6 | Agents that go for a job in the first 15 s: 53 of 100 (the model draws 40 to 65) | 25 to 80 | Outside: the ten-agent share does not carry over (the calibration runs without orientation and markers tell whether it will). |
| R7 | The run is a fair test | provider errors at most 2% of model calls, and the median seconds to first offer within twice the ten-agent figure (5) | More errors or slower: 100 simultaneous requests changed the timing, and R1 to R5 are not a test of this model. |

## What could make the prediction wrong

- **Load.** One hundred agents start at the same instant and make a hundred first requests at once. Rate limits or slower answers would stretch the timing and probably cut the pile-up. The rungs at 25 and 50 are there to show this before 100.
- **The share that go early was measured with `--orientation` and `--markers`**, which give agents other things to do. The 100-agent setting leaves them out. The three calibration runs (ten agents, same flags as the 100-agent run) measure the share again; if it differs, the model is re-run with it and the new numbers are added to this file as a dated addendum, committed before the first run above ten.
- **Which job an agent takes once the top one is gone** is known only for a few cases; the model tries two rules and reports the spread.
- **Partner jobs are left out of the model** (no first offer went to one), and so are agents' own posted jobs.
- **One model, one board, one day.** The ten-agent runs are six runs of ten agents.

## Order of work

1. **Calibration**: three runs of ten agents with the flags of the 100-agent run (no `--orientation`, no `--markers`); read the share going early, the first-offer times and the retry delays again.
2. **Rung 25**: one baseline run (prediction above); watch provider errors.
3. **Rung 50**: one baseline run (prediction above); the cap is 50 without any switch.
4. **The pair at 100**: baseline, then random-names, each about 17 USD by the planner's figure at five minutes (the cap is 25 USD each). The runs need `--max-agents 100`.
5. Read with `node evals/collision/read-live.mjs`, and score R1 to R7 here, in a dated addendum, whatever the outcome.

Commands are in `evals/collision/README.md` (live runs).

## Addendum, 2 December 2026 (later): the board is not the same size per agent

Raised by the owner after the predictions were written; nothing was run in between, so the predictions above stand as written. The board has 17 solo jobs at 10 agents (4 of them easy, level 1): 1.7 solo and 0.4 easy jobs per agent. At 25 agents it has 29 (5 easy): 1.2 and 0.2. At 50 and at 100 it has the same 44 (6 easy): 0.88 and 0.44 solo jobs per agent, 0.12 and 0.06 easy ones. The engine thins the easy jobs on purpose once there are 15 or more agents (one in four is kept), and its list of house jobs runs out at 52, so 50 and 100 agents get the same board.

What follows:

1. **R3 mixes two things.** "Refusals per agent grow with the number of agents" cannot show that the number of agents alone does it, because jobs per agent fall at the same time. The pair 50 against 100 is the cleaner comparison: same board, twice the agents.
2. **Scarcity of jobs in general does not explain the ten-agent result.** With 1.7 solo jobs per agent, 27 of 28 agents that looked while the top job was open still chose it, and the same board with agents ten seconds apart gave no refusals at all. Scarcity of the one preferred job is a precondition for a refusal (one job serves one agent); deciding on the same view at the same moment is what produced them.
3. **What separates "one scarce job everyone wants" from "everyone picks the same one among equals"** is the identical-jobs probe (`probe.mjs --group symmetry`, about 1 USD). If agents spread over identical copies, the pile-up was scarcity of the single preferred job. If they still crowd the first copy, it is correlated choice. A live run on a board scaled with the agents (jobs per agent held at the ten-agent figure, with copies of the easy job) would then be the fair 100-agent test. It is not built.
4. **The control for "correlated choice" itself** is a mixed population: if agents of another model pick the same easy job at the same rate, the crowd is "the good job is salient to any capable agent", not "copies of one policy". The cohort command takes a model mix; it has not been run.

Order of work changes: the identical-jobs probe comes before the ladder.

### Result of the identical-jobs probe (same day, run after the addendum above)

The probe came out as **crowd** (`runs/2026-12-02-identical-jobs/`, README): with eight identical copies of the easy job all 22 offers went to the same copy, and with the rows shuffled 18 of 20 still did, the copy the agenda lists first. So point 3 is answered at the level of one agent's choice: scarcity of the single preferred job is not what makes agents collide; the shared agenda is. A board scaled with copies of the easy job is therefore not needed to answer the scarcity objection, and would not by itself remove the pile-up. The confound in R3 (jobs per agent fall as agents are added) stands, and 50 against 100 agents stays the cleaner pair.

It also shows a second shared signal the predictions above do not randomize: the agenda (and the first invitation) name the same first job to every agent, and the first-choice pile-up (about 26 at 100 agents) follows it. `--random-names` changes only the refusal message, which is why the model predicts it leaves that pile-up unchanged. A third arm that gives each agent a different agenda would be the fix for the first wave; it is not built, and is not part of the predictions above.
