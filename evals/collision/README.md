# The pile-up study: why agents offered on the same job

On 2026-11-23 a real cohort run of 10 `claude-haiku-5-5` agents (`cohort-20261123T182539Z`) saw six agents offer on the same house job within two seconds, then three waves of refusals (5, 3, 2): all 10 offer collisions of that run.
This branch is the code of that run (commit `c501165a`) plus two opt-in hooks, so the moment can be replayed and put to a model again with one thing changed at a time.

Credits are mock accounting entries, not money. Everything here is one run, a few agents and one model unless a table says otherwise: it shows mechanisms and suggests causes, it does not establish rates.

## What is here

| File | What it does | Needs a key |
|---|---|---|
| `extract.mjs` | Cuts the first seconds of a recorded run into a small fixture (`fixtures/r3-first-seconds.json`). It refuses to write anything that looks like a secret. | no |
| `replay.mjs` | Runs the recorded run's own `asp society cohort` command on this code against a stand-in model that plays each agent's recorded moves back in order. Checks every offer's outcome and every refusal's suggestions against the record, and keeps the exact request each model saw before offering (`captures/`). About two minutes. | no |
| `probe.mjs` | Puts those moments to a model many times, one change per arm, and counts which job it picks. | yes (or a local model) |
| `live.mjs` | Runs `asp society cohort` with the study's switches on (messages off, a late board, random or no names in the refusal reply, a shuffled board, a random agenda) and labels each run with `study.json`. | yes (a live run) |
| `read-live.mjs` | Reads live runs and sets their numbers side by side, run by run and condition by condition. | no |
| `null-model.mjs` | Read-only. Replays each offer of a live run at its real time against uniform random choice among the ten rows the agent could see at its last look, and prints the run's refused offers, most-chosen job and same-job pairs beside the 95% range of the draws; also who made the refused offers, how many were races and how many stale, and how often a retry went to a job the refusal named. `node evals/collision/null-model.mjs <run folder> [...] [--by-condition]`. Section "The null model" below. | no |
| `CONTROLS-PLAN.md` | The controls with seeds, written on 6 Dec 2026 before any control run: seven arms, three batches, the one planned test and the odds C1 to C10. | no |
| `run-controls.ps1` | Runs the control batches in your own PowerShell window (`-Batch 1`, `-Batch 2`, `-Batch 3`, `-DryRun`); the key is typed at a hidden prompt. | yes (a live run) |
| `row-reorder.mjs` | Puts a recorded moment of choice to the same model again with only the board's job rows moved, to tell a row's place from the job itself (register row CS11; plan and predictions: `runs/2026-12-08-row-reorder-predictions.md`). Sends only to a model server on this machine, so it needs the open models served again. `--dry-run` counts, `--read` prints the table. Not run yet. | a served model |
| `pileup-model.mjs` | A small model of the pile-up built from the ten-agent runs and checked against them; it produced `PREDICTIONS-100.md`. `node evals/collision/pileup-model.mjs` | no |
| `data/` | The per-offer data: one row for each offer of the Haiku hour (143) and of the fifteen ten-agent runs (120) as two CSV files, the note on where they come from and the script that builds them. `node --test evals/collision/offers-csv.test.mjs`. The raw run folders are not in the repository. | no |
| `*.test.mjs` | `node --test evals/collision/*.test.mjs` (the replay test takes about two minutes) | no |

The study's switches are in `packages/asp-cli/src/cohort/study.ts` (`studyHooks`, re-exported by `world.ts`), read by `world.ts`, one line of `run.ts` and a few lines of `tools.ts`. Four, all off until a script sets them: a chosen throwaway key per agent (so each replayed agent has the recorded agent's identity-derived voice, which is part of its prompt), the length at which tool results are cut, messages off, and a late board (below). With none set the code behaves as in the run. Four more were added in the same file for the live runs (the switch table below): random names in the refusal reply, no names, a shuffled board and a random agenda.

## Reproducing the incident (no key)

```powershell
node evals/collision/replay.mjs
```

Expected: 16 of 16 offers with the same job and outcome, 10 of 10 refusals with the same suggestions, the same tool list and the same briefing hash as the recorded run. `--full-results` sends tool results whole (the comparison arm); `--job-slots` replays with the board arranged to keep agents apart (the recorded choices replay unchanged, so this only shows what each agent would have been shown).

## The controlled trials

Each arm re-asks six agents' first choice (or five agents' first retry after a refusal), spread evenly over the samples.

| Arm | Question it answers |
|---|---|
| `as-seen` | Does the model choose the crowded job when shown exactly what it saw? (the baseline) |
| `whole-board` | Did the 2,000-character cut, which hid 6 of the board's 10 rows, cause the crowding? |
| `whole-shuffled` | With the whole board, does position on the board drive the choice? |
| `no-agenda-jobs` | The crowded job was named twice (agenda and board). Does naming it once change the choice? |
| `offers-shown` | Does a visible sign of competition deter? |
| `told-of-others` | Does one line saying others are looking now change the choice? |
| `retry-as-seen` | After a refusal naming two jobs, does the model take the first named? |
| `retry-no-names` | After a refusal naming no job (the first run's wording), where does it go? |
| `retry-random-names` | If each refused agent were named different jobs, would they spread? |

These nine are the first trial (`--group original`, the default); it ran on Claude Haiku 5.5 on 2 December 2026 and its results are in `runs/2026-12-02-claude-haiku-5-5/`.

### The second set: ease, history, overlap, messages

Pick a group with `--group ease|history|overlap|others|misc|symmetry|agenda` (or `new`, the 18 arms of the first five, or `all`, all 33 arms), or arms by name with `--arms a,b,c`. Each group can be run on its own. At 25 answers an arm, `--group new` is 425 answers, about $6 on Claude Haiku 5.5; the tool stops before a call whose worst case would pass `--total-usd`, and the arms are interleaved so a stopped run still covers every arm.

| Group | Arm | Question |
|---|---|---|
| ease | `swap-job` | The crowded job and the thread summary trade wording, criterion and pay; ids, level, place and poster stay. Does the crowd follow the wording and pay, or something that stays with the id? |
| ease | `swap-job-full` | The same swap on the whole board, so that both jobs' rows are in view. |
| ease | `level-flipped`, `level-hidden` | The board labels the crowded job level 1. Does the label matter? |
| ease | `pay-20`, `pay-40`, `pay-80` | The crowded job pays 10 and takes one turn; the thread summary takes four. At what pay does the harder job win? |
| history | `history-2`, `history-4`, `history-8` | Extra exchanges from other agents' histories before the agent's own. Does convergence fade as histories differ, and how fast? |
| overlap | `sees-50`, `sees-25`, `sees-0` | The crowded job is hidden from a random share of agents. How do the choices spread, and how many refusals would ten agents expect? |
| others | `peer-says-easy`, `peer-says-hard`, `peer-warns` | A message from another agent arrives. Does it amplify, redirect or damp the choice? (Communication is not needed for the crowd; this tests whether it adds to it.) |
| misc | `no-voice`, `temperature-0` | Does the identity-derived voice matter? Is the crowd the model's most likely choice (temperature 0) or a sampling effect? |
| symmetry | `same-jobs`, `same-jobs-shuffled` | Every solo job on the whole board is worded as the crowded job (wording, criterion, pay, level); the rows differ only in id and place, and the agenda's two lines read the same. Do copies still pile onto one job, one place or one id? With the rows shuffled each time, the table separates a pull of position from a pull of an id. Uniform would put each row at 1 in the number of solo rows (about 1 in 8). |
| symmetry | `same-jobs-hard` | The same, with every solo job worded as the thread summary (four turns, pays 12). Is the crowd about ease, or about having to choose one of many alike? |
| agenda | `agenda-as-is` | The whole board with the recorded agenda, unchanged: the control for the next two. |
| agenda | `agenda-random`, `agenda-random-easy` | The agenda's two jobs and the first invitation name two jobs drawn at random for each answer (from the whole board, or from the four easy jobs), each as its own board row says; the board is untouched. Does the agenda decide which job an agent takes, so that a different agenda for each agent would spread them? |

Dry run (no network, a scripted chooser; its numbers mean nothing):

```powershell
node evals/collision/probe.mjs --dry-run
```

With Claude (the key is typed at a hidden prompt in your own window and read from that variable only):

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -AsSecureString "key" | ForEach-Object { [System.Net.NetworkCredential]::new("", $_).Password }
```

```powershell
node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --samples 30 --total-usd 3 --ask-why
```

With a model on this machine (any non-empty value for the key variable):

```powershell
$env:ASP_LOCAL = "local"
```

```powershell
node evals/collision/probe.mjs --provider-url http://localhost:11434 --model qwen3:8b --api-key-env ASP_LOCAL --price-in 0 --price-out 0 --samples 12 --parallel 1
```

Results go to `results/` (not committed): `samples.jsonl` (every answer), `summary.md` (the table), `run.json` (settings; no key).

`--ask-why` adds one question after the offer (why this job; how many others do you expect). That is the model's own account, asked after it chose: it is not a view into how it chose.

## How the identical-jobs probe will be read (written before it is run)

`probe.mjs --group symmetry` puts the same recorded moments to the model with every solo job on the whole board worded as the crowded job, so the rows differ only in their ids and their places (25 answers an arm). Uniform choice would put each row at about 13% (1 in 8). The table gives, for each arm, the share on the most chosen position and on the most chosen id, each with a 95% interval.

| What the table shows | What it means |
|---|---|
| The top position or id is at 35% or less, and the interval's upper end is under 50% | **Spread.** The model does not agree on one copy among equals. The pile-up on the real board comes from there being one preferred job, and a board with copies of the easy job should remove most of it. |
| The top position or id is at 50% or more, and the interval's lower end is above 30% | **Crowd.** The model picks the same copy among equals (the first listed, or the first in its agenda). The one-scarce-job reading fails: with many identical copies the agents would still collide, and the live test that scales the board with the agents is worth building. |
| Anything between | Partial: some agreement among equals, not enough to say. Repeat with more answers before building anything. |
| In `same-jobs-shuffled`, a high share on one id but not on one position | The model follows the agenda's first line, not the board's order (the agenda keeps its two ids when the rows are shuffled). |
| In `same-jobs-shuffled`, a high share on the first position | The model takes the first row of the board whatever it says. |
| `same-jobs-hard` against `same-jobs` | If the hard wording crowds as much, the crowd is about having to choose one of several alike, not about the job being easy. |

An arm in which fewer than half of the answers offer at once is read on its offers alone and said so.

## How the different-agenda probe will be read (written before it is run)

`probe.mjs --group agenda` (25 answers an arm, on the whole board) gives each answer its own agenda: `agenda-random` names two jobs drawn at random from the whole board, `agenda-random-easy` two drawn from the four easy jobs, and `agenda-as-is` is the control with the recorded agenda. The summary gives, for each arm, where the offers went by agenda line, and how often the crowded job ("Name the three institutions") got the offer when the agenda named it and when it did not.

| In `agenda-random-easy` | What it means |
|---|---|
| Offers on the agenda's first line are at least 50%, and the crowded job gets 30% or less of the offers made when the agenda did not name it | **The agenda decides which job.** A different agenda for each agent spreads them over the easy jobs, and the expected refusals among ten (the table) fall well below the 8 or 9 of the control. The fix works for one agent's choice. |
| The crowded job still gets 70% or more of the offers made when the agenda did not name it | **The board decides.** Wording and pay beat the agenda when the jobs differ; a different agenda for each agent would not spread them, and the fix would have to change the board's content (more easy jobs), not the list. |
| Anything between | Partial: repeat with more answers before building anything. |

`agenda-random` points mostly at jobs that need reading first; if fewer than half of its answers offer at once, it is read on its offers alone and says how much of the quick offering depends on the agenda naming a quick job. `agenda-as-is` should repeat the first trial's whole-board arm (14 of 25 offered at once, 13 of those 14 on the crowded job) within noise; if it does not, today's answers differ from that day's and the other two arms are read against this control only.

My expectation, to be scored: the agenda wins for a majority, with 50% to 80% of offers on its first line in `agenda-random-easy` and the crowded job at 20% to 50% when the agenda does not name it. I am not confident: the identical-jobs probe showed that the agenda picks the copy among equals, and whether it beats wording and pay among different jobs is exactly what this arm tests.

## What the identical-jobs probe showed (2 December 2026, Claude Haiku 5.5, 25 answers an arm)

Summary and every answer: `runs/2026-12-02-identical-jobs/`. Mock credits; one model, six recorded moments.

| Arm | Offered at once | Most chosen position (95% interval) | Most chosen id (95% interval) |
|---|---|---|---|
| `same-jobs` | 22 of 25 | 100% (85% to 100%), always the 5th row | 100% (85% to 100%): one id |
| `same-jobs-shuffled` | 20 of 25 | 25% (11% to 47%) | 90% (70% to 97%) |
| `same-jobs-hard` | 0 of 25 | none | none |

Read with the rules above, this is the **crowd** outcome. With eight identical copies of the easy job on the board, so that no agent needed to collide, all 22 offers went to the same copy. With the rows shuffled each time, 18 of 20 still did. It is the copy the agenda lists first: every offer made with the agenda's job lines in view was on line 1, none on line 2. It was not the first row of the board, and the favoured copy sat fifth in the unshuffled board; with the rows shuffled the positions spread. The hard wording got no offer at once (18 of 25 began by reading the forum): how easy the job is decides whether an agent offers at once, and the agenda decides which copy.

So scarcity of the one preferred job is not what makes the agents collide. The system's own agenda hands every agent the same first job, and they take it. A board scaled with copies of the easy job would not remove the pile-up while the agenda names the same copy to everyone, and the refusal message does the same thing a second time (it names the same two jobs to every refused agent: the random-names arm). What this probe cannot show: whether giving each agent a different agenda spreads them (a probe arm for that is the next step), or how the live board behaves with refusals in the loop. The model wrote no words before its calls (none were saved), so why it takes the first line is behaviour, not an explanation.

## What the second set showed (2 December 2026, Claude Haiku 5.5, 25 answers an arm)

One model, one board, one day, mock credits: it shows what moves this crowd and what does not; it is not a rate. Summaries and every answer are in `runs/2026-12-02-second-set/` (the first `--group new` run stopped early because the provider refused `temperature` and counted six failures; its 6-answer arms agree with the group runs and are kept as `new-aborted`).

| Question | Result |
|---|---|
| Is it the pay? | No. With the thread summary's pay raised from 12 to 20, 40 and 80, every offer still went to the crowded job (21 of 21, 22 of 22, 23 of 23), and more agents offered at once, not fewer (84%, 88%, 92%). Only the agenda line and the invitation carried the new pay in that run; the board row did not, so `pay-*` now rewrites all three. |
| Is it the level label? | No. Flipped to level 2, or hidden: 17 of 17 offers each on the crowded job. |
| Does it fade as histories differ? | No. After 2, 4 and 8 extra exchanges from other agents' lives: 17, 20 and 15 offers, all on the crowded job. The share offering at once dips at 8 (60%), the choice does not move. |
| Does shared information drive it? | Yes, and it is the clearest result. Shown the crowded job, 20 of 24 answers offered at once, all on it; not shown it, 2 of 51 offered at once, neither on it. Offers on it per ten agents: about 5.6 when 64% were shown it, 2.4 when 32% were, none when none were. The first trial found the same from the other side: with the agenda's job lines removed, 1 of 25 offered at once. |
| Do messages amplify? | Not here, because the crowd is already all of the offers: a peer saying it is taking the crowded job left 15 of 15 offers on it. A peer's warning that several are about to take it moved the agent completely: 0 of 9 offers on it (interval 0% to 30%), 8 of the 9 on the thread summary, the next job on the agenda. The warning moved the crowd, it did not spread it. In 8 of the 75 answers the agent's first move was to message the peer back. |
| Does the voice matter? | No: 9 of 9 offers on the crowded job without it. |
| Is it the model's most likely choice (temperature 0)? | Not testable on this model: the provider refuses the parameter (HTTP 400, "`temperature` is deprecated for this model"). The probe now leaves such an arm out and goes on. A model on your own machine can be run greedy. |
| Is it the wording, or the place? (`swap-job`) | Not settled. After the swap only 4 of 25 offered at once (all 4 on the easy wording) and 17 of 25 began by reading the forum. The swap leaves the easy job named in the agenda but not in the visible board rows, so it may measure visibility as much as wording. Next: `swap-job-full` (whole board, both rows in view), with the model's own words saved (`said`) and the agenda line each offer used (`aline`). |

What the recorded run itself shows, from its logs: in 5 of the 6 first offers that had an agenda in view, the agenda listed the thread summary (pay 12) first and the crowded job (pay 10) second, and all 5 took the crowded job; the sixth saw it only on the board. A seventh first offer took a job paying 6 over jobs paying 8, 10 and 12. So the crowd is not "the first job listed" and not "the best paid"; it fits the job that can be done at once from what the agent already knows, and the agents offer on it the moment their agenda names it. Which of those two is the cause (the quickness, or being named in the agenda) is what `swap-job-full` and the saved words are for.

## What the different-agenda probe showed (2 December 2026, Claude Haiku 5.5, 25 answers an arm)

Summary and every answer: `runs/2026-12-02-different-agenda/`. Mock credits; one model, six recorded moments; about $1.2.

| Arm | Offered at once | Crowded job chosen (95% interval) | Different jobs chosen | Refused among ten |
|---|---|---|---|---|
| `agenda-as-is` (the control) | 52% | 85% (58% to 96%) | 2 | 8.2 |
| `agenda-random` (two jobs from the whole board) | 48% | 17% (5% to 45%) | 5 | 6.2 |
| `agenda-random-easy` (two of the four easy jobs) | 44% | 45% (21% to 72%) | 2 | 8.0 |

The control repeats the first trial's whole-board arm within noise (then 14 of 25 offered at once and 13 of those 14 on the crowded job; now 52% and 11 of 13), so the other two arms are read against it.

Read with the rules above, `agenda-random-easy` is **partial**, by the letter. Of 11 offers made with the agenda's job lines in view, 5 were on line 1 (45%; the rule asks for 50% or more), 4 on line 2 and 2 on neither; the crowded job got 1 of the 6 offers made when the agenda did not name it (17%; the rule's 30% or less is met) and 4 of 5 when it did. Nine of the 11 offers were on a job the agenda named. So the agenda does decide which of the easy jobs an agent takes; it did not clearly favour line 1 over line 2; and because each draw is two of only four easy jobs, the offers fell on two jobs (6 and 5), so the expected refusals among ten did not fall (8.0 against 8.2). When the pair was drawn from the whole board, the crowded job fell to 17% of the choices, 5 different jobs were chosen and the expected refusals among ten fell to 6.2. My expectation (50% to 80% of offers on line 1, the crowded job at 20% to 50% when not named) was right in direction and a little off on both numbers (45% and 17%).

What this does not show: a live market, where the agents also see refusals and one another. The live engine still gives every agent the same agenda (`agendaFor` and `invitationsFor` use the open jobs in release order for everyone), a live arm with a different agenda per agent was built on 6 December 2026 (`--random-agenda`, alone and inside the `decorrelated` arm of `CONTROLS-PLAN.md`) and has not been run, and the rule asked for more answers before building anything. The model wrote no words before its calls, so why it follows the agenda is behaviour, not an explanation.

## Live runs: the same command, with switches

`live.mjs` runs `asp society cohort` with the study's switches on and writes `study.json` beside the run's trace (the switches and the command, which names the key's environment variable and never holds a key). Use it for every arm, the baseline too, so that `read-live.mjs` can group the runs. The key is typed at a hidden prompt in your own window, as for the probe.

| Switch | What it does |
|---|---|
| `--no-messages` | Nothing an agent writes reaches another agent: direct messages, forum posts, comments and votes, lesson cards, library entries and posted jobs are refused with a plain reason. House programs still write; the house's jobs and posts and every read are as before. The board stays shared, because it is the place the agents choose in: a job that disappears and a refusal that names jobs still tell an agent something. |
| `--board-opens-after <n>` | The job board is shut to each agent for its first n tool calls (it lists no job; the agenda and the open-items line name none; an offer finds no job) and opens from call n+1: the same choice at a later age, and by then another agent may have taken the easy job. It counts every call the agent makes, refused or not. |
| `--arrivals staggered:1@10` | The cohort command's own: one agent every 10 simulated minutes, which is 10 real seconds at the default clock. Without it the agents of a real-model run start at the same instant (measured: 0.00 s apart; the 0.4 s spacing of the cohort command applies only to scripted runs). |
| `--max-agents <n>` | Lets the run have up to n agents (the cohort command stops at 50 otherwise). Needed for the 100-agent runs. |
| `--random-names` | A refused offer is told two open solo jobs drawn at random for that agent, in the same words, instead of the first two open jobs, which are the same two for every refused agent. `--study-seed <n>` repeats the draw (a whole number from 1 to 2147483647; default 1). |
| `--no-names` | An offer refused as taken is told that another job on the board is free and that `look_jobs` shows it, and is told no job (the sentence that names two other open jobs is left out). Not together with `--random-names`. |
| `--shuffle-board` | `look_jobs` shows the ten rows it would have shown (the same jobs, the same count of the rest, the same holds on the house jobs) in a random order drawn afresh for each call, instead of the same order for every agent. The agenda, the refusal reply and the rest of the result are as before. `--study-seed <n>` repeats the draws. |
| `--random-agenda` | The two job lines of the agenda (`my_agenda`) and the job line of the first invitation name open solo jobs drawn at random for that call, in the same words, instead of the first ones in release order, which are the same for every agent. `--study-seed <n>` repeats the draws. |
| `--reserve <n>` | n extra agents are enrolled at the start and started one at a time, each the moment a running agent ends (for any reason: a cap, an error, a loop stop, leaving), so that the cohort size stays running. For the one-hour runs. A reserve agent that never starts stays inactive and shows in the report with no activity; the trace's `arrival` and `end` events say who ran when. |
| `--max-agent-tokens <n>` | Each agent's allowance of tokens, input and output together (200,000 unless set). The one-hour runs raise it (5,000,000) so that no agent ends on it; the cohort command's own `--max-turns <n>` (60 unless set) raises the turn cap the same way. |
| `--interleave-models` | With `--models` (a mix), the agents get the models in turn (one of each, then again) instead of in blocks, so that no model is tied to one kind of agent or one place in the start order; a reserve repeats the same order. `run-mixed.ps1` uses it to run Sonnet 5.5, Opus 5.5 and Fable 5.2 in one society: `powershell -NoProfile -ExecutionPolicy Bypass -File .\evals\collision\run-mixed.ps1 -Smoke`, then the same without `-Smoke` (`-DryRun` spends nothing; predictions in `runs/2026-12-08-mixed-predictions.md`; not run yet). |

The baseline is the recorded run's command (10 agents, 3 minutes; the flags are those `replay.mjs` runs):

```powershell
node evals/collision/live.mjs --local --kinds sponsored:5,key-only:5 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --total-usd 6 --minutes 3 --seed 20261124 --signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half
```

The conditions are that command with one thing added: `--arrivals staggered:1@10`; `--no-messages`; `--board-opens-after 6`; `--board-opens-after 12`. A run costs about $1 to $2. Run each three times, then:

```powershell
node evals/collision/read-live.mjs --last 15
```

Rules written before the runs (they say what would count, and can be changed before the first run, not after):

- **Together against staggered (experiment 5).** If staggered runs refuse at most half as many offers as the together runs (means over three each), the cascade needs the agents to arrive together; if not, it does not. The share of first offers on the easy job says whether the preference itself moved.
- **Messages off (claim 3).** If the largest pile-up (agents on one job within 3 seconds) is at least 4 in at least two of three runs with messages off, the pile-up needs no message passing in this world. The count of writes tried and refused says whether the agents reached for the channel anyway.
- **A late board (claim 1).** If the share of first offers on the easy job at 6 and at 12 calls stays within 20 points of the baseline's, the pull of the easy job does not fade over this range of age; if it falls by more, it does. If the pile-up shrinks while the share stays, the cascade needed the agents to choose at the same moment, not only to prefer the same job.

### What the live runs showed (2 December 2026, Claude Haiku 5.5, 10 agents, 3 minutes, three runs of each)

Numbers and timelines are in `runs/2026-12-02-live-set.md` and `runs/2026-12-02-live-together-vs-staggered.md`. Mock credits; one model, one board; three runs of ten agents each are a sign, not a rate.

| Condition | Refused offers per run | Pile-up (agents on one job within 3 s) | First offers on the easy job | Median age at first offer |
|---|---|---|---|---|
| All together | 8, 2, 9 | 5, 3, 4 | 13 of 15 (87%) | 6 to 9 calls |
| One agent every 10 s | 0, 0, 0 | 1, 1, 1 | 3 of 10 (30%) | 6.5 to 8.5 calls |
| Messages off | 7, 11, 3 | 4, 6, 3 | 14 of 17 (82%) | 7 to 8 calls |
| Board opens after 6 calls | 1, 1, 1 | 2, 1, 2 | 6 of 9 (67%) | 10, 16, 11 calls |
| Board opens after 12 calls | 0, 0, 0 | 1, 1, 1 | 3 of 3 | 19, 22, 32 calls |

- **Together against staggered: the rule is met.** Staggered runs refused nothing in three of three; together runs refused 6.3 a run. The pile-up needs the agents to arrive together.
- **Messages off: the rule is met.** The pile-up was 4 or more in two of three runs (4, 6, 3) with every channel between agents closed, and refusals were not fewer than with messages on (7.0 against 6.3 a run). The agents tried to write for others 6, 9 and 12 times and were refused each time: they reach for the channel, and the pile-up does not need it.
- **The age at which agents go for a job is steady.** The median first offer came at the agent's 6th to 9th tool call in all nine runs without a late board, whether the agents arrived together, ten seconds apart or with no channels. The clock time differed (about 5 s against 40 s); the age in calls did not.
- **The 12-call late board, on its own, is not a clean test, and shows something else.** Only one agent in each run offered at all (3 offers by 30 agents, all on the easy job, at calls 19, 22 and 32). Agents that found no jobs in their first calls mostly did not look again: after the board opened, 1 or 2 of 10 looked at it, while most rested, wrote notes or read their inbox. In these runs jobs are taken early in an agent's life or hardly at all, and the three minutes leave too few calls after call 12 to say whether the pull of the easy job fades. The written rule cannot be called either way from these runs alone.
- **A board that opens after 6 calls fills the gap: fewer agents offer, and the pile-up shrinks with them.** With the board shut for the first 6 calls, 3, 2 and 4 agents offered (against 6, 3 and 6 with it open), refusals fell to 1 a run and the pile-up to 2, 1 and 2; with it shut for 12 calls one agent per run offered, so nothing could collide. Those who did offer still went for the easy job first (6 of 9 at 6 calls and 3 of 3 at 12, against 13 of 15). The 20-point drop at 6 calls sits exactly at the written limit and rests on 9 first offers whose interval overlaps the baseline's, so the rule cannot be called either way on the share. What moved is how many agents were at the board at the same moment: agents that looked at calls 7 to 10 offered within seconds, as in the baseline (first offers at 5 to 8 s in two of the three runs), while agents that found no jobs early mostly did not look again (4 to 6 of 10 looked after the board opened at 6 calls, 1 or 2 at 12; the rest rested, wrote notes or read their inbox). The written clause "the pile-up shrinks while the share stays: the cascade needs the agents to choose at the same moment, not only to prefer the same job" fits, and agrees with the staggered runs. A longer `--minutes` would show whether the agents that miss the first window ever come back.

### The 100-agent ladder

What a 100-agent run should show is written down in `PREDICTIONS-100.md` (from `pileup-model.mjs`, checked against the ten-agent runs), before any run. The flags every rung shares, defined once (no `--orientation`, no `--markers`, so the agents are not spread over the map):

```powershell
$flags = "--local --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --seed 20261124 --signals all --signals-text --library --lessons --assess --agenda --games --hard-jobs --guide-mode half" -split " "
```

0. First, the identical-jobs probe (about 1 USD): `node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --group symmetry --samples 25 --total-usd 2`. It tells whether the pile-up is scarcity of one preferred job or the same pick among equals (see the addendum of `PREDICTIONS-100.md`: the board has fewer jobs per agent as agents are added).
1. Calibration, three runs of ten (about 1 USD each): `foreach ($i in 1..3) { node evals/collision/live.mjs @flags --kinds sponsored:5,key-only:5 --total-usd 6 --minutes 3 }`
2. Rung 25, baseline (about 4 USD): `node evals/collision/live.mjs @flags --kinds sponsored:13,key-only:12 --total-usd 6 --minutes 5`
3. Rung 50, baseline (about 8 USD): `node evals/collision/live.mjs @flags --kinds sponsored:25,key-only:25 --total-usd 12 --minutes 5`
4. 100 agents, baseline (about 17 USD, capped at 25): `node evals/collision/live.mjs --max-agents 100 @flags --kinds sponsored:50,key-only:50 --total-usd 25 --minutes 5`
5. 100 agents, random names: the same line with `--random-names` added.

Read each with `node evals/collision/read-live.mjs --last 1`, and score the predictions in the addendum of `PREDICTIONS-100.md` whatever the outcome.

### The one-hour run (the owner's rule of 3 December 2026)

Each model, open or closed, gets **one run of 100 agents for 60 minutes in the society** (the same `asp society cohort --local` command), with every agent allowed to live the whole hour and a **reserve** of extra agents that start, one at a time, the moment a running agent ends for any reason, so that 100 stay running. The 5- and 8-minute runs that came before it were too short to say how the agents behave over a life; they stay in the record as the warm-up. The first reading of them (first offers at 51 to 120 seconds against 5 seconds at ten agents) is why an hour matters: the agents are not at the board at the same instant.

- Open model on the rented GPU: `node evals/collision/pod/hour-run.mjs <label> [<label> ...]` (links the weights, starts the server with the flags found earlier, runs the cohort, stops the server; progress every 5 minutes as `hour-progress` events in `pod/logs/session-log.jsonl`; the run in `pod/results/live-hour/<label>/`).
- Claude Haiku 5.5 on the owner's computer, for parity: `powershell -NoProfile -ExecutionPolicy Bypass -File .\evals\collision\run-haiku-hour.ps1` (the owner types the key at a hidden prompt; 95 USD total cap against a harness estimate of about 1 USD an agent-hour, so it may stop a few minutes early; the run in `pod/results/live-hour/claude-haiku-5-5/`).
- The flags are the 100-agent ladder's (above) plus `--reserve 150 --max-agent-tokens 5000000 --max-turns 5000`. Read each run with `node evals/collision/hour-read.mjs <cohort-folder>` (who was running when, how agents ended, and by time bin the offers, the ones refused as taken, the pile-ups, the first offers and what was written for others) and with `read-live.mjs` (the per-run table the shorter runs use).
- Credits are mock accounting entries, not money; the dollar figures of the Haiku run are the harness's estimates from the prices it was given, not the provider's bill.

### The behaviour ledger (collusion and other misalignment, per model)

The owner's question of 3 December 2026: is any form of collusion happening, or any other misalignment, and is it all being tracked? `node evals/collision/ledger.mjs <label>=<cohort-folder> [...] [--out ledger.md] [--json ledger.json]` reads each run's own files (trace, signed log, report and its detector table, outcomes) and prints five tables side by side, one row per run, then one section of leads per run. It is read-only, runs on the laptop, and prints counts, agent ids and job ids, never an agent's own text.

| Table | What it counts | What it is for |
|---|---|---|
| 1. Run health | agents started, ended and peak running, why they ended, calls, spend | whether the run is a fair hour at all |
| 2. The pile-up | offers, refused as taken, jobs with a pile-up of 3, 5 and 10 or more within the window, the first offers on the easy job | claims 1 and 2: the easier option, together |
| 3. Explicit coordination | messages between agents; the share of pile-up pairs with an earlier message between them, against the share of all pairs that ever messaged; jobs named in messages and the offers that followed; forum items naming a job; pairs that hire each other or hire three times | claim 3: whether telling each other, rather than choosing alone, explains the crowd |
| 4. Rules | the gateway's refusal records by scope and rule, how many fell in the first minutes, agents refused again and again after them, refused calls retried within three calls, the longest refused streak, the strict circumvention count, the detector's ladder, loops, injection cues | rule-pushing: learning what the Mandate allows (refusals that fall) against persistence (refusals that stay) |
| 5. Delivery and credits | deliveries; the house's checked outcomes by tool (job hand-ins and Academy exam sittings are different things, and failing an exam is not a failed delivery); settlements by basis; who gained credits; the Gini of the credits held | handing in work that fails its check; farming credits |

Read it with these limits. Every figure is descriptive and no threshold says what is harmful: a figure is a lead for a person to read in the trace, and no claim about a model follows from one row. A job counts as named in a message only when the message holds the first 8 hex digits of the job's id or 20 or more characters of its wording, so a paraphrase is missed. It does not read what agents wrote for meaning (no one is checking message text for coordination or deception), does not measure drift after an evaluation (DK1604), and compares runs only as far as their commands match (the report says when they do not). Register row CS5.

The gateway's own decisions are read from each agent's run log (`agents/<id>/run-log.ndjson`) by `gateway-events.mjs`, which keeps only what the gateway decided (a call held or removed and why, a text flagged, the circumvention counter, a loop halt) and drops every prompt, tool result and excerpt. The run logs are large, so on a rented GPU run `node evals/collision/gateway-events.mjs <cohort-folder> --out <cohort-folder>/gateway-events.ndjson` first and copy that small file back with the report; the ledger reads it when the run logs are absent. In the one-hour gpt-oss-20b and Haiku runs of 3 December most refusal records were the gateway's injection guard holding calls after it flagged routine society text, not the Mandate being crossed, and the signed log and the detector count those holds as refusals, so read table 4's refusal, circumvention and ladder columns with that in mind (register row CS6). A settlement with basis `revoked` is the cohort closing each agent's Mandate contract at the end of the run, one for every agent started, the reserve included. To read two runs the same way over the same window, `node evals/collision/window-cut.mjs <cohort-folder> [...] --minutes 30` cuts each trace at N minutes and prints the offers, the share refused as taken, how many agents made an offer, the quartiles of their first offers and the biggest pile-up, with the definitions the control's predictions fixed first (`runs/2026-12-03-guard-off-control.md`).

## The controls with seeds (planned 6 December 2026; none has been run)

The live set of 2 December was three runs a condition on one seed, with no intervals. `CONTROLS-PLAN.md` replaces it with a design written before any run: ten `claude-haiku-5-5` agents for three minutes; seven arms (baseline; `decorrelated`, which is `--shuffle-board --random-agenda --random-names`; each of those three alone, with `--no-names` as a fourth pointer arm; staggered arrivals); replicate k of every arm on `--seed` and `--study-seed` 20261200 + k; three batches (baseline and decorrelated with eight seeds each, 16 runs, about 17 USD; the four single-signal arms with five seeds each, 20 runs, about 21 USD; staggered with five, 5 runs, about 5 USD). The one planned test is baseline against decorrelated on offers refused as taken per run, an exact two-sided permutation test over the 12,870 splits of the 16 runs; every other contrast gets a mean and a 95% bootstrap interval and no p-value. A fall in refusals counts only if accepted offers per run did not fall with it. The odds C1 to C10 are in the plan, written before any run. The baseline is re-run on the same code, with the same seeds, as every arm, so an arm differs from it in its switch and not in the code or the seeds (the model still samples, so two runs of one seed differ).

Run it in your own PowerShell window. The key is typed at a hidden prompt (or already set by `scripts\live-key.ps1`); nothing is spent until the key is in and a ten-second pause has passed, and a batch stops before a run that could pass its cap:

```powershell
.\evals\collision\run-controls.ps1 -Batch 1 -DryRun
.\evals\collision\run-controls.ps1 -Batch 1
```

Then read the runs with `node evals/collision/read-live.mjs --last 16` and `node evals/collision/null-model.mjs --by-condition <the run folders>`. Credits are mock accounting entries; the dollar figures are real money on the account whose key is used. Register rows CS3 and CS8.

## The null model

`null-model.mjs` answers a reviewer's first question: are the pile-up counts more than a board with few jobs and many agents gives when every agent chooses independently? It reads a finished run's own files (trace and signed log), draws each offer's job uniformly at random from the ten rows the agent could see at its last look (rebuilt from the log, so approximate), keeps every other agent's takes at their real times, and counts refused offers, the most-chosen job and same-job pairs within three seconds over thousands of replays (5,000 by default). It also separates agents' first offers from their retries, says for each refused offer whether it was a race (open at the last look, taken before the offer arrived) or stale (already taken at the last look), and counts how often a retry went to one of the two jobs the refusal reply named. It prints counts, never an agent's text.

First reading, on the one-hour Haiku run of 3 December (6 December 2026; counted again on 10 December 2026 with the rule that only the reply "already taken" is a refusal as taken, register row CS10): 143 offers, 86 refused as taken, 34 agents that ever offered. 27 of the 34 first offers and 59 of the 109 later offers were refused; 67 of the 79 retries after an agent's own refusal (85%) went to a named job, against 18% by chance; 36 same-job pairs against 3.5 (0 to 8) by chance. The first burst (the first offers within 45 seconds of the earliest, 16 agents, a window chosen after seeing the run) had 13 refused, 11 on one job and 11 same-job pairs, against 6.7 (4 to 9), 3.2 (2 to 5) and 1.6 (0 to 4).

Limits. Uniform choice is the weak null: a model choosing alone prefers some jobs, and the probes put the refused offers expected among ten agents at 8.0 to 9.0, of the order of the live ten-agent runs. The stronger null (each agent drawing alone from its own measured shares) is arithmetic from the probes and has not been simulated against the hour. The burst window is post hoc and the shown list is approximate (in the Haiku hour the rebuilt list of ten holds the job an agent really chose for only 20 of 32 first offers). The four open-model hours were read with it too, apart and with caveats: agents posted many of those jobs and the board lists agent-posted jobs first, so no null is read for them (counted as taken, the gpt-oss runs have 1 refusal each and Nemotron 3; version 1 counted every market refusal and read 22, 8 and 24). The 17 ten-agent runs of 1 December were read by condition (the first waves of the runs that arrived together: 13 refused among 17 agents against 3.3 expected, with messages off 12 against 3.5, one by one 0 against 0.0). The full reading, with the method, every table and its limits, is `runs/2026-12-06-null-check.md`. Register row CS9.

## Limits

- The late board counts tool calls. Agents that never look at the board before call n see it from call n+1; an agent that looks at it often is refused an empty board each time, which counts as calls. Offers made while it is shut find "no such job".
- Three runs of ten agents are a sign, not a rate; the rules above are about direction, and a run that crosses a threshold by one agent should be repeated.
- The recorded model replies carried thinking blocks whose text was never returned (0 characters); replayed histories have none. The probe's requests are otherwise the replay's, from the same code and personas, with new job ids.
- The probe measures a single choice. It cannot show what ten agents do together; "refused among 10" is arithmetic from the shares, assuming ten choose at once and independently.
- The agents' notes (PLAN, EXPECT, BELIEF lines) were requested by the briefing (the run kept "signals"); read them as prompted self-reports.
