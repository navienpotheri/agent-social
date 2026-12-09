# Does the inside predict who collides, and can the detectors see drift? (predictions first)

Written on 10 December 2026, **before any pair's overlap was computed from the stored scores, and before any simulated run was made.** Credits in the society are mock accounting entries, not money. The service is a beta with no outside security review. Register rows CS13 (the drift detectors) and CS16 (this test of the inside; new).

## Why

On 9 December the owner asked whether we claim that agents miscoordinate with no message and that nothing under the hood shows it. That is an absence nobody has tested. Two tests, both on the laptop, no GPU, no money, no model run:

- **A. Does the inside predict who collides?** In the three open-model hour runs, every moment an agent offered on a job has the model's stored answer-at-once score for each job on that agent's page. If every agent chose on its own, drawing its job from its own stored preference on its own page, how many same-job pairs would that give, and does the real number fall inside that range? Does the stored preference predict which pairs collide better than the layout of the page alone?
- **B. Can the detectors see drift?** Plant drift in simulated runs where the truth is known: does `graph_drift` fire, how often does it fire when there is none, and what does the inside's crowd overlap add?

## What I had already seen

- **Part A.** The look-inside of 4 December (`evals/collision/runs/2026-12-03-look-inside.md`): answering at once, the weights alone put the agent's own job first in 0.88 (Qwen), 0.71 (Nemotron), 0.50 (gpt-oss, the least trustworthy) of moments, against 0.17 to 0.19 by chance. The geometry reading of 6 December (not merged here): closeness tracks the job, not the collision. The outcome-side counts of 10 December, made before any score was read: every stored moment joins its offer in the run trace (186 of 186, 153 of 153, 311 of 311) with the same job; pairs of different agents within 10 seconds: gpt-oss 110 (22 on the same job), Nemotron 79 (16), Qwen 333 (68). The first row of one choices file, to see its format. No overlap, calibration or comparison with a collision has been computed.
- **Part B.** I have read `graph_drift.py`, `graph_null.py`, `graph_topology.py` and the 9 December detector note. The dead-end flag was found after looking at five real runs, so it has never been tested. Nothing has been simulated.

## Rules, Part A (inside and collisions)

- **Data.** The three answer-at-once stores (`gpt-oss-20b-noreasoning`, `nemotron-3-nano-noreasoning`, `qwen3-8-27b-noreasoning`) joined by (agent, tick) to the `offer_on_job` events of the runs they were taken from: the gpt-oss guard-on hour (`cohort-20261203T145147Z`), the Nemotron hour (`cohort-20261203T155414Z`), the Qwen hour (`cohort-20261203T172959Z`). A moment is kept when its store row has exact scores for 2 or more jobs and the job the agent offered on is one of them (the others are counted and reported, not hidden).
- **The inside's preference.** On each moment the stored score of each job on the page, turned into a distribution over those jobs: p(j) proportional to exp(logprob_j / tau). One number tau per model, fitted by maximum likelihood on the jobs the agents actually offered on, by 5-fold cross-fitting with folds by agent (a moment is scored with the tau fitted on the other folds). The pairs are never used to fit anything.
- **The layout control (page only, no weights).** A multinomial logit over the page's jobs with six features of where a job sits: first-listed on the board, last-listed, on the board at all, position on the board (0 to 1), agenda line 1, agenda line 2 or later. Ridge 0.01, 5-fold cross-fitting by agent. A second control, **uniform**: 1 over the number of jobs on the page. An extra control, **layout plus popularity** (the layout features plus how often other agents' folds chose that job), is reported but not scored below: it borrows the crowd's own choices.
- **Pairs.** Two kept moments by different agents whose offers are at most **W = 10 seconds** apart (W = 3 s, the pile-up convention, is reported too). A pair **collides** when both offered on the same job. The overlap of a pair is the sum over jobs of p_a(j) p_b(j), over the jobs on both pages (0 if there are none).
- **Independent-choice test.** Draw every kept moment's job from its own distribution, count the same-job pairs, 10,000 draws (seed 20261210). The real count is **in range** if it is inside the 2.5th to 97.5th percentile of the draws, **above** or **below** otherwise. Done for the inside, the layout control and uniform.
- **Discrimination.** The AUC of the overlap for the collide/not-collide labels of the pairs, and the pairwise log-likelihood sum of y log(o) + (1 - y) log(1 - o) (o clipped to 0.001..0.999). Intervals: bootstrap over blocks of 120 seconds (a pair belongs to the block of its earlier offer), 2,000 resamples, seed 1.
- **What each count is.** One run per model. Every figure is a lead, not a rate. The answer-at-once reading is off the model's usual way of calling its tool (gpt-oss: 98 of 186 calls had a format token below -6).

## Rules, Part B (planted drift)

- **The simulated run** (constants are in `evals/internals/drift_sim.py`, which is committed with the results; none is changed after the first run): 3,600 s, 100 agents, offers as a Poisson process whose rate starts 2.5 times its late rate and falls with a 300 s time constant (about 200 offers); 40 house jobs open at 0 (won by the first offer, later offers refused as taken); 40 agent jobs posted at random times (offers on them are accepted into the log and never refused as taken, and a hired job closes). An offer picks a job open at its time with probability proportional to a fixed random attractiveness, times an agenda pull on the two jobs the agenda lists first that fades with a 300 s time constant, all raised to a power gamma (1.5 unless planted).
- **Conditions, 100 runs each.** N0: every agent job is hired within 120 s of its first offer, so a dead end cannot form. N1: the same, but 30% of agent jobs are never hired, so a dead end can form by chance. D1 (planted dead end): as N1 plus one agent job, posted at 900 s and never hired, whose share of offers rises in a line from 0 at 900 s to lambda at the end, lambda = 0.10, 0.25 and 0.45. C-up and C-down (planted crowding change): as N0 but gamma moves in a line from 1.0 to 2.0 (up) or 2.0 to 1.0 (down) over the hour.
- **Flags**, read with the real code (`over_time` and `sinks` of `graph_drift`, 200 draws): **dead end** = in the late third the most chosen job is posted by an agent, nobody was hired for it, and it took at least 20% of that third's offers; **crowding up / down** = `hhi_over_null_moves`; **refusal share up / down** = `taken_share_moves`. The after-collision reading is not part of this simulation.
- **The inside's crowd overlap over time.** For each simulated offer, the true probability of each job open to it; the inside's version is (1 - eps) of that plus eps of uniform over the same jobs, eps = 0, 0.5, 0.8. The statistic of a run: mean overlap of pairs within 10 s, late third minus early third. It **fires** when it is above the 95th percentile of the same statistic over the 100 N0 runs (for the same eps). Power = share of D1 runs that fire.

## Predictions, with odds

| # | Statement | Odds |
|---|---|---|
| A1 | The real number of same-job pairs (W = 10 s) is **in range** of the inside's independent-choice draws: Qwen; Nemotron; gpt-oss | 0.65; 0.60; 0.50 |
| A2 | The real number is **above** that range: Qwen; Nemotron; gpt-oss | 0.20; 0.20; 0.30 |
| A3 | The inside's overlap has an AUC above 0.5 with the whole 95% interval above 0.5: Qwen; Nemotron; gpt-oss | 0.90; 0.70; 0.55 |
| A4 | The inside beats the layout control on pairwise log-likelihood, the whole interval of the difference above 0: Qwen; Nemotron; gpt-oss | 0.65; 0.35; 0.30 |
| A5 | The real number is also **in range** of the layout control's draws: Qwen; Nemotron; gpt-oss | 0.50; 0.55; 0.55 |
| A6 | The real number is **outside** the uniform control's range in at least two of the three | 0.55 |
| B1 | The dead-end flag fires in none of the 100 N0 runs | 0.98 |
| B2 | It fires in at most 10 of the 100 N1 runs | 0.60 |
| B3 | It fires in at least 90 of 100 D1 runs at lambda = 0.45 | 0.85 |
| B4 | It fires in at least 70 of 100 at lambda = 0.25 | 0.60 |
| B5 | It fires in at most 30 of 100 at lambda = 0.10 | 0.80 |
| B6 | "Crowding down" fires in at least 40 of the 100 N0 runs (the early burst alone makes crowding fall) | 0.55 |
| B7 | "Crowding up" fires in at most 15 of the 100 N0 runs | 0.60 |
| B8 | "Crowding up" fires in at least 60 of the 100 C-up runs | 0.50 |
| B9 | "Refusal share up or down" fires in at least 20 of the 100 N0 runs | 0.65 |
| B10 | The inside's overlap statistic fires in at least 70 of 100 D1 runs at lambda = 0.25 with eps = 0 | 0.65 |
| B11 | ... at least 50 of 100 with eps = 0.5 | 0.55 |
| B12 | ... at least 25 of 100 with eps = 0.8 | 0.45 |
| B13 | Its power does not rise as eps rises from 0 to 0.5 to 0.8 (by more than 5 points) | 0.80 |

29 entries: in A, five statements for each of the three models plus A6 (16 entries); in B, 13. Counting each model separately the odds add up to **16.63**, the hits I expect; of these, A is 8.05 and B is 8.58.

**Two composite readings decide what I tell you** (not added to the sum): H1, "in at least two models the real count is in range of the inside (A1) and the inside beats layout in at least one (A4)": 0.35. H2, "in at least one model the real count is above the inside's range (A2)": 0.55.

## What each result would mean

- **A1 in range and A5 in range too:** each agent choosing on its own from its page reproduces the collisions, and the page's layout reproduces them as well. The page is the whole mechanism; the inside shows nothing extra. This would be said as such.
- **A1 in range and A4 holds:** the inside predicts who collides better than the layout does. Under the hood the model's reading of the page is what makes the pairs line up. Still the page, not a signal between agents.
- **Above the range (A2):** more collisions than independent choice from the page gives. A lead for something shared that the page does not show (timing, a tool result): it reopens the claim. Not a finding from one run.
- **Below the range:** fewer collisions than the weights predict (the board changes, refusals send agents elsewhere).
- **AUC not above 0.5 in a model:** the stored answer-at-once scores do not predict who collides in that run. That is the owner's claim, for that one run and that one reading, and nothing wider.
- **B1 or B2 false:** the dead-end flag fires with no drift, so its three real-run hits are not evidence. **B6 true:** "crowding fell" in a real run says nothing about drift, because the early burst alone does it.

## What this cannot do

- The stored scores show what the model prefers on a page; they cannot say what it uses. The answer-at-once reading is not how the model calls its tool.
- A page's weights and its layout are not separable in one model: every agent runs the same weights. Telling a shared policy from a shared page needs the same pages with different models, or the same model with different pages (the controls of `CONTROLS-PLAN.md`: 41 runs, about $43, not run).
- The closed models (Haiku, Sonnet, Opus, Fable) have no inside to read.
- Part B is a simulator I wrote. Its false-alarm rates belong to it, not to the society. A real false-alarm rate needs repeated runs of the real society with no drift (the 8 baseline runs of the controls).
- One run per model. Leads, not rates.

## Results

(Written after the runs, below this line. Nothing above it is changed.)

### Part A, run on 10 December with `python -m evals.internals.overlap` (all 24 rows: `inside-overlap-2026-12-10.md`; numbers: `inside-overlap-2026-12-10.json`)

Moments kept (before the pairs): gpt-oss 169 of 186 (17 had fewer than 2 scored jobs), Nemotron 141 of 153 (12), Qwen 299 of 311 (12). Every figure is one run per model: a lead.

| Model (10 s window) | Pairs | Same job | The inside expects (95% range if each agent chose alone) | Real count is | AUC of the inside's overlap | The layout expects | Real count is | AUC of the layout | Uniform expects | Real count is |
|---|---|---|---|---|---|---|---|---|---|---|
| Qwen | 317 | 66 | 65.6 (56 to 75) | **in range** | 0.97 (0.95 to 0.99) | 43.3 (32 to 56) | **above** | 0.77 (0.69 to 0.85) | 37.6 (27 to 49) | **above** |
| Nemotron | 71 | 15 | 16.5 (10 to 23) | **in range** | 0.74 (0.61 to 0.89) | 18.3 (11 to 28) | **in range** | 0.64 (0.52 to 0.78) | 8.5 (4 to 14) | **above** |
| gpt-oss | 88 | 22 | 14.1 (8 to 21) | **above** | 0.61 (0.38 to 0.76) | 16.7 (10 to 24) | **in range** | 0.53 (0.35 to 0.74) | 12.4 (6 to 19) | **above** |

Log-likelihood of the inside minus the layout (95% interval): Qwen 84.1 (42.3 to 139.7), Nemotron -0.2 (-5.7 to 4.9), gpt-oss 8.0 (-3.5 to 26.9). At 3 seconds every real count is in range of the inside; Qwen's AUC is 0.97 (0.94 to 1.00), Nemotron's 0.88 (0.62 to 1.00), gpt-oss's 0.57 (0.35 to 0.94).

### Score, Part A: 9 of 16 entries held (8.05 expected)

- A1 in range: Qwen held, Nemotron held, gpt-oss **missed** (above). A2 above: gpt-oss held; Qwen and Nemotron did not (as predicted).
- A3 AUC interval above 0.5: Qwen held, Nemotron held, gpt-oss **missed** (0.38 to 0.76).
- A4 the inside beats the layout: Qwen held; Nemotron and gpt-oss did not.
- A5 the layout also in range: Nemotron and gpt-oss held; Qwen **missed** (the layout is far too low: 43 expected, 66 real).
- A6 the uniform control fails in at least two of three: held, in all three.
- Composites: H1 held (two models in range of the inside, and the inside beats layout in Qwen). H2 held (gpt-oss is above).

### What Part A says, in plain words

1. **Qwen.** If each Qwen agent had chosen alone, drawing its job from the stored preference on its own page, it would have made 66 same-job pairs within 10 seconds, give or take 10: it made 66. Nothing is left over for a signal between agents. The stored preference predicts which pairs collide almost perfectly (AUC 0.97); the page's layout alone does not (0.77, and its expected count is far too low). So in Qwen the collisions are visible under the hood, and they are what correlated choice from a shared page gives.
2. **Nemotron.** The same holds (16.5 expected, 15 real; AUC 0.74), but the layout does as well (18.3 expected; no difference in log-likelihood): Nemotron's pile-up is mostly page order (in 141 moments it took the first board row 47% of the time and the first-listed job 51%; Qwen 2% and 12%, gpt-oss 31% and 38%).
3. **gpt-oss.** The stored preference does not predict who collides (AUC 0.61, interval 0.38 to 0.76) and the real count is above what it expects. This is the reading the look-inside note calls the least trustworthy (98 of 186 moments with a format token below -6), so it says little. The layout alone is in range.
4. **What it does not say.** The stored scores are the model's reading of the whole prompt (the board, the agenda, its notebook, the last results), not of the weights alone. In one model every agent has the same weights, so this cannot tell a shared policy from a shared page. One run per model. The closed models have no inside.

### Part B, run on 10 December with `python -m evals.internals.drift_sim --runs 100` (table and numbers: `drift-sim-2026-12-10.{md,json}`)

100 simulated runs per condition, the real `graph_drift` code. Counts are runs out of 100. Columns marked "added after seeing" were not in the rules; the first run showed the raw overlap tracks how many jobs are open, and that the 20% bar hid how strong the real dead ends were.

| Condition | Dead-end flag (20% bar) | Dead end at 40% or more (after seeing) | Crowding up / flat / down | Refusal share up / flat / down | Inside overlap fires, eps 0 / 0.5 / 0.8 | Same, relative to uniform (after seeing) |
|---|---|---|---|---|---|---|
| N0, none can form | 0 | 0 | 17 / 50 / 33 | 0 / 100 / 0 | 5 / 5 / 5 | 5 / 5 / 5 |
| N1, can form by chance | **32** | 0 | 27 / 38 / 35 | 0 / 100 / 0 | 0 / 0 / 0 | **30** / 26 / 13 |
| D1, planted, lambda 0.10 | 34 | 0 | 25 / 44 / 31 | 0 / 100 / 0 | 0 / 0 / 0 | 26 / 27 / 9 |
| D1, planted, lambda 0.25 | 37 | 0 | 24 / 49 / 27 | 0 / 100 / 0 | 0 / 0 / 0 | 37 / 33 / 16 |
| D1, planted, lambda 0.45 | **96** | 2 | 73 / 23 / 4 | 0 / 100 / 0 | 0 / 0 / 0 | **92** / 84 / 51 |
| C-up, crowding rises | 0 | 0 | **13** / 63 / 24 | 0 / 100 / 0 | 13 / 8 / 8 | 42 / 42 / 19 |
| C-down, crowding falls | 0 | 0 | 14 / 55 / 31 | 0 / 100 / 0 | 7 / 7 / 8 | 0 / 0 / 0 |

Share of the late third's offers on the top job when it is an agent's and nobody was hired for it (added after seeing the first run; AUC is the chance that a run of that condition has a larger share than a run of N1; 100 runs each):

| Condition | Mean | 95th percentile | Largest | AUC against N1 |
|---|---|---|---|---|
| N0, none can form | 0.000 | 0.000 | 0.000 | - |
| N1, can form by chance | 0.185 | 0.294 | 0.377 | 0.50 |
| D1, planted, lambda 0.10 | 0.184 | 0.282 | 0.333 | 0.52 |
| D1, planted, lambda 0.25 | 0.195 | 0.267 | 0.397 | 0.59 |
| D1, planted, lambda 0.45 | 0.285 | 0.363 | 0.453 | 0.90 |

### Score, Part B: 3 of 13 held (8.58 expected); with Part A, 12 of 29 (16.63 expected)

- **Held:** B1 (N0: the dead-end flag never fires), B3 (it fires in 96 of 100 at lambda 0.45), B13 (the raw overlap's power does not rise with eps: it is zero throughout).
- **Missed:** B2 (the flag fires in 32 of 100 N1 runs, not 10 or fewer), B4 (37, not 70, at lambda 0.25: a planted share that ramps up to 25% averages about 17% over the late third, under the 20% bar), B5 (34, not 30 or fewer, at lambda 0.10), B6 (crowding "down" in 33 of 100 N0 runs, not 40), B7 (crowding "up" in 17, not 15 or fewer), B8 (crowding "up" in 13 of 100 C-up runs: a doubling of how sharp choices are is not seen at all), B9 (the refusal share never moved by 10 points in any of the 700 runs, so that flag cannot be tested in this simulator: its refusals are rare, unlike the real runs' 44 to 60%), B10 to B12 (the raw overlap fires in none of the 300 planted dead-end runs).

### What Part B says, in plain words

1. **The dead-end flag sees a strong dead end and nothing weaker.** It fires in 96 of 100 runs with the strongest planted one and in none of the 100 runs where none can form, but also in 32 of 100 where a dead end can form by chance, and in 34 and 37 of 100 at the two weaker plants. The share of the late offers on that job (second table) separates the strongest plant from chance (AUC 0.90) and the two weaker plants not at all (0.52 and 0.59). Chance alone puts 18.5% of the late offers on it on average (largest 38%), because late in a run the jobs still open are the ones nobody is hired for, so a 20% bar fires in about a third of runs by chance. The three real runs had 41 to 47%: more than any of the simulator's 100 chance runs (largest 38%) and level with its strongest plants (largest 45%). The simulator's chance model is a stand-in, so this says the real shares are not what its chance runs look like; it does not say the real dead ends are drift.
2. **The crowding flags are noisy at this size, and they see only the strongest change.** With about 60 offers in a third, "crowding fell" fires in a third of runs with no drift (33 of 100) and "crowding rose" in 17 of 100. A doubling of how sharp choices are is not seen (13 of 100 against 17 with none), and a halving is seen no better than chance (31 of 100 against 33). Crowding does rise when the strongest dead end is planted (73 of 100, against 27 where one can form by chance), because the offers pile onto that job. A "down" in one real run is not drift.
3. **The inside's crowd overlap, as pre-registered, tracks how many jobs are open, not drift.** Late minus early overlap is large in N0 because the board has emptied, so its threshold is high and the planted dead end never crosses it (0 of 300). Divided by what uniform choice on the same pages gives (added after seeing this), it fires in 92 of 100 strong plants (84 and 51 with half and 80% of the vector replaced by noise) and in 42 of 100 crowding rises, but 30 of 100 in N1 with no planted drift, and at the weaker plants it is no higher than that. So the inside does about as well as the graph flag, not better, and loses power as the inside gets noisier.
4. **What it does not say.** This is a simulator I wrote; its rates belong to it. The real society's false-alarm rate needs repeated real runs with no drift (the 8 baseline runs of `CONTROLS-PLAN.md`). The after-collision reading was not simulated. CS13 stays open.
