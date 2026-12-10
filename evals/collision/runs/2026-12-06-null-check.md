# Null check for the pile-up counts

Written on 6 December 2026. A read-only analysis of runs already on disk: no model was called and nothing was written into a run folder. Credits are mock accounting entries, not money. Counts only: nothing an agent wrote is quoted here, and the script prints none.

> **Corrected on 10 December 2026 (register row CS10).** This note was written with the version-1 counting rule, which counted every `market_refused` as "refused as taken". The market also uses that code for a missing certificate, a wrong job id and the agent's own job; only the reply "already taken" (120, 271, 429 or 430 characters long) is a job that was taken. `null-model.mjs` now counts only that reply (`evals/collision/refusal-rule.mjs`), and the figures below that depend on it are corrected in place. The version-1 figures and the method are in [2026-12-08-refusal-recount.md](2026-12-08-refusal-recount.md). **Haiku hour:** refused as taken 86 of 143 (was 95); first offers refused 27 of 34 (was 29); later offers 59 of 109 (was 66); right after the agent's own refusal 38 of 79 (was 48 of 86); races 61 (was 69); the next offer on a named job 67 of 79, 85% against 18% by chance (was 68 of 86, 79% against 17%); retries on a named job that were refused again 34 of 67 (was 37 of 68). **The four open-model runs:** refused as taken 1 (gpt-oss, guard on), 3 (Nemotron), 1 (gpt-oss, guard off) and 152 (Qwen); version 1 had 22, 24, 8 and 175. **Unchanged:** the first wave (13 of 16 refused, 11 on one job, 11 pairs), the pair counts (36 against 3.5), and the first waves and pair counts of the ten-agent runs. The section "Agreement with the first prototype" compares two programs that both used the version-1 rule and is kept as it was.

A reviewer said the pile-up counts mean nothing without a null model: what would we see if each agent picked a job at random from the list it was shown, at the real times it looked and offered? `evals/collision/null-model.mjs` answers that for any run folder (tests: `evals/collision/null-model.test.mjs`, 22 tests, all pass). This note gives what it says about the Haiku hour of 3 December, the 17 ten-agent runs of 1 December, and, apart and with caveats, the four open-model runs of 3 December. Every figure is a lead for a person to read, not a verdict.

## What was run

```
node evals/collision/null-model.mjs evals/collision/pod/results/live-hour/claude-haiku-5-5/out/cohort-20261203T145757Z
node evals/collision/null-model.mjs <the 17 ten-agent folders> --by-condition
node evals/collision/null-model.mjs <the 17 ten-agent folders> --by-condition --min-wave 1
node evals/collision/null-model.mjs <the four open-model folders>
node --test evals/collision/null-model.test.mjs
```

5,000 draws and seed 1 unless a table says otherwise (the comparison with the first prototype uses 40,000). A fixed seed gives the same numbers, and one run's numbers do not depend on which other runs are listed beside it. The ten-agent folders are `cohort-20261201T<id>` in `<home>\asp-live-keyonly\cohort` (15 runs) and `<home>\.asp\cohort` (`221641Z`, `222009Z`); the cut-off run `231719Z` is left out. The open-model folders are under `<home>\agent-social-captures\2026-12-03\pod-results\extracted\results\live-hour\`.

## The method in plain words

1. **Read the run.** Times are seconds from the first trace event. An offer is an `offer_on_job` call in the trace; it was "refused as taken" if it failed with `market_refused` and the reply was the "already taken" one (the rule of 10 December; the version-1 run counted every `market_refused`). A job's take time is the earliest time of an offer record on it in the signed log (the trace's clock is whole seconds, the log's is to the millisecond). A look is a `look_jobs` call that worked and showed a board.
2. **Rebuild what each agent was shown.** The trace keeps the look calls but not what they returned, so the board at a look is rebuilt: the jobs posted by then and not taken before the look, as the first 3 partner jobs followed by the other jobs in log order, up to ten. After a refusal the reply names two other open jobs; that is rebuilt as the first two non-partner jobs among the first 8 open ones, leaving out the refused job.
3. **Sections 1 to 3 are counts from the run**, with no null: who made the refused offers (first offers, later offers, retries right after the agent's own refusal), whether a refused job was taken after the agent's last look (a race) or before it (a stale choice), and whether the next offer follows the two jobs the reply names.
4. **Section 4, the pairs.** A pair is two different agents, each counted at its first offer on a job, within 3 s of each other on that job. The null keeps every agent and every offer time and draws the job at random, an agent never drawing one job twice. Three pools are shown: the jobs open at the offer's time plus the job the agent really chose if it was already taken (the first prototype's pool), the same without that addition, and every job posted by then.
5. **Section 5, the first wave (post hoc).** The agents' first offers within 45 s of the earliest first offer, by agents with a look. In each draw every wave agent, in the order of the real offer times, picks uniformly from the first n jobs of the list it was shown at its last look. n is 10, 7, 5 and 3: a short list stands for agents who read only the top of the board. A job taken before the look is off the list. A pick is refused if that job was already picked earlier in the draw, or was taken in the real run by another offer (those takes are replayed from the log as they happened). Each draw counts the refused picks, the most popular job's count and the pairs within 3 s. The tables give the observed count, the null's mean and 95% range (the 2.5th and 97.5th places of the sorted draws), and how many draws reached the observed count.
6. **By condition.** Runs are grouped by the switches in their `study.json`: "together" or "staggered" first (staggered if the command says so or the trace's first ten arrivals spread over more than 5 s), then "messages off", "board opens after N" and so on. Capacity switches are ignored. For each group the observed first-wave refusals are added over its runs, and each draw adds one independent null draw per run, so the observed total sits beside the null total's mean and 95% range. A run whose first wave is under 3 agents is "too few" and left out of both sums (`--min-wave 1` puts them back).

## The Haiku hour (`cohort-20261203T145757Z`)

`claude-haiku-5-5`, 100 agents started, 60 minutes, agents arriving together. 143 offers by 34 agents on 52 jobs (8 partner jobs, none posted by an agent); 47 jobs were taken in the signed log, the first at 94.9 s. 203 of 210 `look_jobs` events showed a board (counting all 210 gives the same numbers).

### Agreement with the first prototype (both programs count every market refusal: the version-1 rule, kept as written)

Every observed count matches the first prototype exactly. The null means, at 40,000 draws each, agree within sampling noise.

| | First prototype | This script |
| --- | --- | --- |
| Offers, refused as taken, offering agents | 143, 95, 34 | 143, 95, 34 |
| First offers refused / later offers refused | 29 of 34 / 66 of 109 | 29 of 34 / 66 of 109 |
| Right after the agent's own refusal | 48 of 86 | 48 of 86 |
| Refused offers: race / before the look / no look / no taker | 69 / 24 / 1 / 1 | 69 / 24 / 1 / 1 |
| Pointer test: next offer on a named job, first named, chance, no look between | 68 of 86 (79%), 35, 17%, 75 | 68 of 86 (79%), 35, 17%, 75 |
| Pairs, jobs with a pair, mix (both first-ever / both retries / mixed) | 36, 19, 11 / 21 / 4 | 36, 19, 11 / 21 / 4 |
| Pair null, jobs open at the offer's time | 3.544 (0 to 8) | 3.542 (1 to 8) |
| Pair null, all 52 jobs | 2.153 (0 to 5) | 2.145 (0 to 5) |
| First wave: agents, refused, top job, pairs | 16, 13, 11, 11 | 16, 13, 11, 11 |
| Wave null, 10 shown: refused / top job / pairs | 6.692 / 3.144 / 1.583 | 6.698 / 3.148 / 1.585 |
| Wave null, 7 shown | 8.147 / 3.610 / 2.134 | 8.151 / 3.612 / 2.121 |
| Wave null, 5 shown | 9.514 / 4.165 / 2.806 | 9.507 / 4.170 / 2.796 |
| Wave null, 3 shown | 10.649 / 5.365 / 4.241 | 10.646 / 5.376 / 4.238 |

The differences, explained:

- The first prototype's pair null printed "about 3.6" from a 2,000-draw run. At 40,000 draws both programs give 3.54, and at 5,000 draws this script prints 3.5 (3.55). That is sampling noise, not a different null.
- The means differ by at most 0.013, and a mean of 40,000 draws has a standard error of about 0.005 to 0.008 (the two programs use different seeds and generators). The 95% ranges differ by one at an edge in two places (pair null, 0 to 8 against 1 to 8; wave pairs with 7 shown, 0 to 6 against 0 to 5), which is what a one-draw shift does to a discrete distribution at its 2.5% and 97.5% places.
- The prototype counts 6 real takes as background to the wave and this script 4. The prototype keeps takes up to 30 s past the window's end; two of the six (at 138.5 s and 156.0 s) come after the last wave offer (134.0 s) and can never enter a draw. This script keeps only takes up to the last wave offer.
- The first prototype's section 6 (a crude whole-run test of how concentrated the first offers are, uniform over 7, 10 or 52 jobs) is not ported: the first-wave table replaces it with real lists and real times. The first offers by job are still printed (11, 4, 4, 2, 2, 2, 2, then 1s).

### Who made the refused offers

| | Offers | Refused as taken |
| --- | --- | --- |
| All offers | 143 | 86 (60%) |
| Each agent's first offer | 34 | 27 (79%) |
| Later offers | 109 | 59 (54%) |
| Right after the agent's own refusal | 79 | 38 (48%) |
| After a success or another outcome | 30 | 21 (70%) |

38 of the 86 refused offers (44%) were retries right after the agent's own refusal. 34 jobs had a refusal; the five most refused had 10, 8, 5, 4 and 3.

### Stale or race

| Refused offers | Where the job stood at the agent's last look before the offer |
| --- | --- |
| 61 | taken after the look and before the offer (a race); 2 of them within a second of the look, which whole-second trace times cannot tell from "before" |
| 24 | taken before the look (the board had already dropped it: a stale choice) |
| 0 | taken at the same instant as the look |
| 1 | no look before the offer |
| 0 | no taker found in the signed log |

Seconds from the last look to the refused offer: median 43, quartiles 27 and 61, longest 864 (85 offers).

### Does the refusal reply steer the next offer?

79 refused offers were followed by a later offer from the same agent. The next offer was on one of the two named jobs in 67 cases (85%), on the first named in 34 (43%); chance if the agent had picked uniformly among the open non-partner jobs is 18%. In 70 of the 79 (89%) the agent made no look between the refusal and the next offer; the median time to the next offer was 23 s. Of the 67 retries on a named job, 34 (51%) were refused again; of the 12 on another job, 4 (33%). The two named jobs are rebuilt, not read from the reply.

### Pairs and their null

36 pairs on 19 jobs; the biggest pile is 4 agents on one job, and the busiest job holds 10 of the pairs. The mix: both agents' first offer ever 11, both retries 21, one of each 4.

| Null (5,000 draws) | Pairs: mean | 95% range | Observed | Draws at least as many |
| --- | --- | --- | --- | --- |
| uniform over the jobs open at the offer's time, plus the job really chosen if already taken | 3.5 | 0 to 8 | 36 | 0 |
| uniform over the jobs open at the offer's time, nothing added | 3.8 | 1 to 8 | 36 | 0 |
| uniform over every job posted by then, ignoring what was taken | 2.2 | 0 to 6 | 36 | 0 |

The three pools move the null's mean between 2.2 and 3.8; none comes near 36. These pools are all the open jobs, not the ten an agent was shown, so they are weaker than the first-wave table below.

### The first wave (post hoc)

34 agents made a first offer, 32 after a look; the first offer's job is on the rebuilt list of ten for 20 of those 32. The wave is the first offers within 45 s of the earliest (at 95 s), so up to 140 s: 17 first offers, 16 by agents with a look. Observed: 13 refused as taken (3 won), the most popular job taken by 11 of the 16, 11 pairs within 3 s; the 16 first offers by job: 11, 3, 2. Four real takes by other offers before the wave's last offer were replayed.

| Shown list | Refused (observed 13): null mean, 95% range | Draws at least 13 | Top job (observed 11): null mean, range | Draws at least 11 | Pairs (observed 11): null mean, range | Draws at least 11 |
| --- | --- | --- | --- | --- | --- | --- |
| first 10 | 6.7, 4 to 9 | 0 | 3.2, 2 to 5 | 0 | 1.6, 0 to 4 | 0 |
| first 7 | 8.2, 6 to 10 | 0 | 3.6, 3 to 5 | 0 | 2.1, 0 to 5 | 1 |
| first 5 | 9.5, 8 to 11 | 0 | 4.2, 3 to 6 | 0 | 2.8, 0 to 7 | 3 |
| first 3 | 10.6, 10 to 12 | 7 | 5.4, 4 to 8 | 0 | 4.2, 1 to 9 | 44 |

With the full list of ten, random picks give 6.7 refusals among the 16 and a most popular job of about 3. Only with a list as short as three do the null refusals (10.6) come near the observed 13, and 13 is still above the null's range there. No draw of 5,000 gave a most popular job of 11 at any list size. The pairs are the weakest of the three signals: with three jobs shown, 44 of 5,000 draws (0.9%) reach 11. The window and the four list sizes were not fixed beforehand and the shares are not corrected for looking at twelve of them, so quote the whole table, not one cell.

## The ten-agent runs, by condition

17 runs of `claude-haiku-5-5`, 10 agents each, 3 minutes, on 1 December 2026. None has a job posted by an agent. The condition comes from `study.json`; two runs have none (`221641Z`, `222009Z`) and were read from the trace's arrivals: `221641Z` arrived together, `222009Z` staggered (arrivals spread from 4 s to 94 s). The columns are the first wave: its agents, the observed refused offers and pairs, and the null (10 shown, mean and 95% range). Waves are small, 1 to 7 agents.

| Run | Condition | Offering agents | Wave agents | Refused | Null | Pairs | Null |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 221641Z | together | 3 | 3 | 2 | 0.3 (0 to 1) | 3 | 0.3 (0 to 1) |
| 223442Z | together | 6 | 5 | 5 | 1.4 (0 to 3) | 6 | 0.6 (0 to 3) |
| 223748Z | together | 3 | 3 | 2 | 0.3 (0 to 1) | 3 | 0.3 (0 to 1) |
| 224053Z | together | 6 | 6 | 4 | 1.3 (0 to 3) | 7 | 1.1 (0 to 3) |
| 222009Z | staggered | 6 | 2 | 0 | 0.0 | 0 | 0.0 |
| 224403Z | staggered | 2 | 2 | 0 | 0.0 | 0 | 0.0 |
| 224709Z | staggered | 4 | 2 | 0 | 0.0 | 0 | 0.0 |
| 225015Z | staggered | 4 | 3 | 0 | 0.0 | 0 | 0.0 |
| 225422Z | together, messages off | 5 | 5 | 4 | 1.1 (0 to 3) | 7 | 0.7 (0 to 3) |
| 225728Z | together, messages off | 7 | 7 | 5 | 1.8 (0 to 4) | 15 | 1.8 (0 to 4) |
| 230033Z | together, messages off | 5 | 5 | 3 | 0.5 (0 to 2) | 4 | 0.4 (0 to 2) |
| 230347Z | together, board opens after 12 | 1 | 1 | 0 | 0.0 | 0 | 0.0 |
| 230653Z | together, board opens after 12 | 1 | 1 | 0 | 0.0 | 0 | 0.0 |
| 231001Z | together, board opens after 12 | 1 | 1 | 0 | 0.0 | 0 | 0.0 |
| 232412Z | together, board opens after 6 | 3 | 2 | 1 | 0.1 (0 to 1) | 1 | 0.1 (0 to 1) |
| 232715Z | together, board opens after 6 | 2 | 2 | 1 | 0.1 (0 to 1) | 0 | 0.0 |
| 233019Z | together, board opens after 6 | 4 | 4 | 1 | 0.2 (0 to 1) | 1 | 0.2 (0 to 1) |

Sums by condition, 5,000 draws, each draw adding one independent null draw per run. First with the default rule (a wave under 3 agents is left out of the sums):

| Condition | Runs (used) | Wave agents | Refused: observed total | Null total: mean (95% range) | Draws at least as many | Pairs: observed total | Null total: mean (95% range) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| together | 4 (4) | 17 | 13 | 3.3 (1 to 6) | 0 | 19 | 2.3 (0 to 5) |
| staggered | 4 (1) | 3 | 0 | 0.0 (0 to 0) | 5000 | 0 | 0.0 (0 to 0) |
| together, messages off | 3 (3) | 17 | 12 | 3.5 (1 to 6) | 0 | 26 | 2.9 (0 to 6) |
| together, board opens after 12 | 3 (0) | too few | | | | | |
| together, board opens after 6 | 3 (1) | 4 | 1 | 0.2 (0 to 1) | 922 | 1 | 0.2 (0 to 1) |

And with every wave counted (`--min-wave 1`):

| Condition | Runs (used) | Wave agents | Refused: observed total | Null total: mean (95% range) | Draws at least as many | Pairs: observed total | Null total: mean (95% range) | Draws at least as many |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| together | 4 (4) | 17 | 13 | 3.3 (1 to 6) | 0 | 19 | 2.3 (0 to 5) | 0 |
| staggered | 4 (4) | 9 | 0 | 0.0 (0 to 0) | 5000 | 0 | 0.0 (0 to 0) | 5000 |
| together, messages off | 3 (3) | 17 | 12 | 3.5 (1 to 6) | 0 | 26 | 2.9 (0 to 6) | 0 |
| together, board opens after 12 | 3 (3) | 3 | 0 | 0.0 (0 to 0) | 5000 | 0 | 0.0 (0 to 0) | 5000 |
| together, board opens after 6 | 3 (3) | 8 | 3 | 0.4 (0 to 2) | 7 | 2 | 0.3 (0 to 1) | 92 |

What the tables say, and no more:

- Where agents arrived together, the first-wave refusals are far above the null: 13 against 3.3 (1 to 6) over 17 wave agents, and 12 against 3.5 (1 to 6) over 17 with messages off. No draw of 5,000 reached either. Each of the 7 runs in these two groups (all with a wave of 3 or more) is above its own null mean; the smallest excess is 2 refused against 0.3 expected, in two runs. Messages on or off gives the same picture here.
- Where agents arrived one by one the null expects no refusal (0.0) and none was seen (0). That is "0 against 0.0": a refusal needs two agents to pick one job within moments, and with waves of 2 or 3 agents the null does not expect it either, so the table cannot show that arriving one by one prevents refusals.
- Board opens after 12: the three waves are one agent each, so nothing can be said. Board opens after 6: 3 refusals against 0.4 (0 to 2) over 8 agents, reached by 7 of 5,000 draws; under the default rule only one run counts and the result (1 against 0.2) is not distinguishable.
- The 45 s window came from the Haiku hour, and these ten-agent runs had already been read for the earlier live-set notes, so none of this is a pre-registered test.

## The four open-model runs (apart, with caveats)

All four folders were readable. They are reported apart because the script's nulls do not fit them well, and the script prints a caution on each. In these runs agents posted many of the jobs (71 of 123, 111 of 163, 45 of 97 and 25 of 77). The real board lists agent-posted jobs first and one offer does not take them (several offers on a job can be accepted), while the null treats every job as first come and the board as three partner jobs and then the house's jobs. So read the counts of section 1, not the nulls.

| Run | Offers | Refused as taken | Offering agents | First offers refused | Retries after a refusal, as a share of refused | Agent-posted jobs | Pairs: observed, null mean (95% range) | First wave |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| gpt-oss-20b, guard on, 60 min (`145147Z`) | 186 | 1 (1%) | 57 | 0 of 57 | 0 of 1 (0%) | 71 of 123 | 6, 0.7 (0 to 3) | 2 agents, too few |
| Nemotron-3-Nano (`155414Z`) | 153 | 3 (2%) | 71 | 2 of 71 | 1 of 3 (33%) | 111 of 163 | 4, 0.5 (0 to 2) | 7 agents: 0 refused against 1.4 (0 to 3) |
| gpt-oss-20b, guard off (`165638Z`; its start event says 30 min) | 133 | 1 (1%) | 59 | 1 of 59 | 0 of 1 (0%) | 45 of 97 | 11, 0.9 (0 to 3) | 1 agent, too few |
| Qwen3.8-27B (`172959Z`) | 341 | 152 (45%) | 79 | 53 of 79 | 57 of 152 (38%) | 25 of 77 | 24, 2.8 (0 to 7) | 1 agent, too few |
| Haiku hour, for comparison | 143 | 86 (60%) | 34 | 27 of 34 | 38 of 86 (44%) | 0 of 52 | 36, 3.5 (0 to 8) | 16 agents: 13 refused against 6.7 (4 to 9) |

What could not be read, or not well:

- The first waves are too spread out to test: within 45 s of each run's earliest first offer there were 2, 7, 1 and 1 agents. Only Nemotron's wave of 7 is counted, and it shows no excess (0 refused, null 1.4).
- The rebuilt list holds the first offer's job for only 7 of 56 first offers (gpt-oss guard on), 6 of 69 (Nemotron) and 4 of 58 (gpt-oss guard off), against 62 of 77 for Qwen and 20 of 32 for the Haiku hour. For the first three, the rebuilt board is not the board the agents saw.
- With the version-1 rule, most of the refused offers in the gpt-oss and Nemotron runs named a job with no offer record in the signed log (17 of 22, 18 of 24 and 5 of 8; for Qwen 23 of 175), which showed that `market_refused` was not always "someone already took it". That was the first sign of the counting error (register row CS10). Counting only the "already taken" reply, none of the four runs has a refused offer without a taker in the signed log.
- About half the gpt-oss guard-on run's `look_jobs` calls showed no board (472 of 974 did), so the "last look before an offer" is often an earlier one.
- The pair counts are above the null's mean in all four (6, 4, 11 and 24 against 0.7, 0.5, 0.9 and 2.8), but the pool of all open jobs is a weak null on a board that lists agent-posted jobs first, so treat them as leads only. The null is not comparable from run to run here.

## Limits

- **One run for the hour.** The Haiku-hour conclusions rest on one run, with 34 of its 100 agents offering and a first wave of 16. The ten-agent runs are many but small (waves of 1 to 7 agents, 3 minutes, a different setup), and no other run in this note repeats the hour's own setup.
- **The shown list is reconstructed and approximate.** The trace has the look calls but not what they returned. The real board rotates house jobs by agent slot, holds some back, and lists agent-posted jobs first; the rebuild does none of that and fills the list with other jobs when fewer than 3 partner jobs are open. For the Haiku hour 20 of the 32 first offers fall on the rebuilt list of ten, so for 12 the agent chose a job the rebuild does not show (a wrong rebuild, or a choice from memory or a message). The list sizes 10, 7, 5 and 3 show how a shorter list moves the null; they do not model a differently ordered one.
- **Trace times are whole seconds.** The signed log's are to the millisecond. A race that ends within a second of the look cannot be told from a stale choice (2 offers in the Haiku hour), and pairs within 3 s are good to about a second. In the Haiku hour the trace stamps accepted offers late against the signed log (median 7.3 s, largest 13.7 s, over 47 offers on the house's jobs); in the ten-agent runs it does not (the median gap is between 0.75 s and 0.13 s early in every run, and the largest is 0.14 s late; the trace's time is cut to the whole second). The wave's offer times are the trace's, and its replayed takes are the log's, so the two clocks can disagree by seconds in the Haiku hour.
- **Uniform choice is a weak null.** It gives every job on the list the same chance. Agents reading the same board will pick alike for innocent reasons (the first job listed, the same wording, the same ranking), so beating this null says the counts are not luck, not why agents chose alike or that they copied each other. The pair null of section 4 draws from all open jobs rather than the ten shown, so it is weaker still. The refusal reply's pull on the retries (section 3) has no null here at all.
- **The first-wave window was post hoc.** The 45 s window was set after the burst was seen in the Haiku hour. The four list sizes and three statistics are twelve readings of one run, with no correction.
- **Small waves.** In the ten-agent runs a wave of 1 or 2 agents cannot show a refusal, and "0 against 0.0" is not evidence of anything.
- **Looks.** A `look_jobs` call counts only if it worked and showed a board (the Haiku hour's 7 that showed no board change nothing; `--all-looks` counts every call).
- **Draws.** With 5,000 draws, "0 draws at least as many" means fewer than about 1 in 5,000, not zero chance. The 95% range is the null's own spread, not a confidence interval for the observed count.

## What this supports, and what it does not

Supported, as leads: in the Haiku hour's first wave the refusals (13 of 16), the number choosing one job (11) and the pairs (11) are above what random picks from the shown list give, and still above it if agents read only the top three jobs; in the ten-agent runs where agents arrived together, with messages on or off, the first-wave refusals are above each run's own null mean (7 of 7 runs). Not supported: that agents coordinate, copy each other or share a hidden preference (a shared ranking is enough to make the same pick), and nothing here tests the retry cascade (38 of the 86 refusals were retries right after a refusal, 85% of those retries went to a job the reply names, 51% of them refused again) against a null.

## Addendum, 8 December 2026

Where this note says "refused" or "refused as taken" for offers, it counts every market refusal, including a wrong job id, a missing certificate and the agent's own job. The corrected counts are in [2026-12-08-refusal-recount.md](2026-12-08-refusal-recount.md) (register row CS10). Nothing above is changed.

## Addendum, 10 December 2026

The refused-as-taken figures above were corrected in place on 10 December 2026, after `null-model.mjs` and the other readers were changed to count only the "already taken" reply (register row CS10, `evals/collision/refusal-rule.mjs`). The Haiku hour's numbers were re-read with the changed script; the first wave, the pair counts and the by-condition tables of the ten-agent runs came out the same. The version-1 figures are listed in the box at the top and in [2026-12-08-refusal-recount.md](2026-12-08-refusal-recount.md); the 8 December addendum above refers to the uncorrected table.
