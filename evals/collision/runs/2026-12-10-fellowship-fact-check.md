# Fact-check for the fellowship proposal: the agent-society study

Prepared 10 December 2026 from the run files, the committed notes and the registers in this repository (branch `claude/collision-study`, commit `a3e0b900`, plus files of 10 December that are not yet committed). Facts and checks only: nothing here is proposal wording. Credits in the society are mock accounting entries, not money. The service is a beta and has had no outside security review.

**Labels, as the project record uses them.**
- **Result**: a count read from a run's own files or from a test, stated as a count in the record.
- **Lead**: what the record itself calls "a sign, not a rate" or "a lead, not a result": one run a model, three runs a condition, a weak null, a window chosen after the data was seen, one reader, or anything read inside a model.
- **Plan**: designed or costed, not run.

**Where the data is.** The raw run folders (`trace.jsonl`, `report.json`, reply files) are not in the repository: git ignores `evals/collision/results/` and `evals/collision/pod/results/`. Figures marked "recomputed" were counted again from those files on 10 December by the rule stated beside them; the two CSV files in item 11 hold the per-offer rows behind items 1, 3, 4 and 5. Every other figure is quoted from a committed note, whose path is given.

**How to use this file.** Items 1 to 10 check the proposal's numbers. Items 11 to 16 are material for the supplementary files. The table below, "Other things found" and "What I could not check" are working notes for the project's owner and are not meant to be attached. "The owner" means the project's owner. Cited paths are repository paths; none of this study is on the public GitHub repository yet (item 16).

## What is wrong or needs a change (read this first)

| Item | Verdict | What to change or watch |
|---|---|---|
| 1 | Matches, three flags | 8 + 1 + 3 + 24 + 4 = 40 ties out run by run. Three of the 40 lasted 5 to 11 seconds and made no offer (37 without them: 8, 1, 2, 24, 2). Two real-model runs of 8 December (Claude Sonnet 5.5, Opus 5.5, Fable 5.2) are not in the 40. |
| 2 | **Wrong as stated** | Sampled replays total **1,897** (Haiku 1,177; gpt-oss-20b 360; Nemotron-3-Nano 360; Qwen 0), not over 2,000. Over 2,000 holds only if the 650 look-inside moments are added (2,547). |
| 3 | Matches | 86 of 143 (60%); 36 pairs against 3.5 expected (95% range 0 to 8); 0 of 36 pairs had messaged first; 34 of 100 agents offered. The repository's own readers still print 95 (66%): see "Other things found", item A. |
| 4 | Matches | Permutation p-values are in item 4. Messages off: p is 0.65 with the corrected counts (the baseline file says 0.75). "Then 0" is not chronological: 6 calls gave 1, 12 calls gave 0. |
| 5 | Matches | Medians to first offer, ledger reading: Haiku 124.5 s, Qwen 454 s, gpt-oss 462.5 s, Nemotron 460 s. A second table in the record gives 122, 449, 457 and 452 s (a few seconds apart); use one set and cite its file. |
| 6 | Matches, one omission | 100 of 141 (71%) and 265 of 300 (88%). The same table has gpt-oss-20b at 85 of 169 (50%), the least trustworthy of the six; the sentence leaves it out. Lead. |
| 7 | Matches, two cautions | 17% and 85% are shares of offers (2 of 12 and 11 of 13), from six recorded moments of one model. The pay arms (21 of 21, 22 of 22, 23 of 23 on the crowded job) come from a run in which the new pay was shown in the agenda line and the invitation but **not on the board row**; the README says so and no re-run of the three arms is in the record. |
| 8 | Needs a definition and a limit | "Easy" is one job on one board. Agents converge on it for Claude Haiku 5.5 and Qwen3.8-27B, not for gpt-oss-20b (0 of 58 first offers) or Nemotron (1 of 73). |
| 9 | Matches | The 41 control runs are not run (Plan). No model run, GPU or spend after 8 December. |
| 10 | **Not published** | Zenodo lists one version only (v1, 6 December 2026, DOI 10.5281/zenodo.24895524). The 11 changed figures are in item 10. |
| 11 | Done | Two CSV blocks at the end: 143 rows (Haiku hour) and 120 rows (ten-agent set). |
| 12 to 14 | Done | Rule collection: **0 provisions collected, none loaded**; the idea is "not started". |
| 15 | Partly | A replay page and map screenshots exist; the recordings of the Haiku hour are not in git. |
| 16 | **Not reproducible from GitHub yet** | None of this work is on GitHub. No run records a commit. Apache-2.0. |

## 1. Run inventory

**Verdict: the proposal's counts tie out exactly.** Label: Result.
Source: `evals/collision/runs/2026-12-03-pod-data-inventory.md`, `evals/collision/runs/2026-12-02-live-set.md`, `evals/internals/baselines/haiku-live-set.md`, `docs/gaps-register.md` (rows CS1, CS8), and the 50 raw run folders (recomputed).

I rebuilt the ledger from each run's own `report.json` and `trace.jsonl`. A run is counted when it has a `report.json`, a real model, a date up to 3 December, and is not one of the two gpt-oss runs served before the vLLM patch. That gives **40 runs: 8 at 100 agents, 1 at 25, 3 at 15, 24 at 10, 4 at 1 to 4**, which is the proposal's split. By model: Claude Haiku 5.5 28 runs, gpt-oss-20b 7, Nemotron-3-Nano-30B 4, Qwen3.8-27B 1. The 40 hold 1,451 offers, 855 accepted and 359 refused as taken.

Columns. *Offers*: `offer_on_job` calls in the trace. *Refused as taken*: refused with `market_refused` and a reply of 120, 271, 429 or 430 characters, which is the "already taken" reply (the trace keeps the reply's length, and for the Haiku runs not its text; method and check in `evals/collision/runs/2026-12-08-refusal-recount.md`). *Other*: offers neither accepted nor refused as taken (wrong job id, certificate needed, bad input, own job, errors). *Minutes*: asked for / run.

| # | Date (UTC) | Run id | Model | Agents | Minutes (set / ran) | Offers | Accepted | Refused as taken | Other | Note |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | 2026-11-22 10:29 | `20261122T102930Z` | Claude Haiku 5.5 | 1 | 15 / 5 s | 0 | 0 | 0 | 0 | ended after 5 s, no offers |
| 2 | 2026-11-22 10:32 | `20261122T103243Z` | Claude Haiku 5.5 | 3 | 15 / 10 s | 0 | 0 | 0 | 0 | ended after 10 s, no offers |
| 3 | 2026-11-22 10:33 | `20261122T103319Z` | Claude Haiku 5.5 | 15 | 20 / 11 s | 0 | 0 | 0 | 0 | ended after 11 s, no offers |
| 4 | 2026-11-22 16:11 | `20261122T161158Z` | Claude Haiku 5.5 | 3 | 30 / 30.0 | 4 | 2 | 0 | 2 | 2 offers neither accepted nor refused as taken |
| 5 | 2026-11-22 18:02 | `20261122T180224Z` | Claude Haiku 5.5 | 15 | 30 / 30.1 | 42 | 32 | 10 | 0 |  |
| 6 | 2026-11-23 11:52 | `20261123T115205Z` | Claude Haiku 5.5 | 25 | 15 / 15.1 | 46 | 36 | 10 | 0 |  |
| 7 | 2026-11-23 18:25 | `20261123T182539Z` | Claude Haiku 5.5 | 10 | 60 / 60.1 | 37 | 25 | 10 | 2 |  |
| 8 | 2026-11-25 02:12 | `20261125T021236Z` | Claude Haiku 5.5 | 4 | 5 / 5.0 | 4 | 3 | 0 | 1 | 1 refusal of length 507, not classified |
| 9 | 2026-11-25 02:26 | `20261125T022623Z` | Claude Haiku 5.5 | 15 | 60 / 60.2 | 47 | 43 | 1 | 3 | 3 refusals of length 507 or 491, not classified |
| 10 | 2026-12-01 22:16 | `20261201T221641Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 11 | 6 | 4 | 1 |  |
| 11 | 2026-12-01 22:20 | `20261201T222009Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 7 | 7 | 0 | 0 |  |
| 12 | 2026-12-01 22:34 | `20261201T223442Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 17 | 9 | 8 | 0 |  |
| 13 | 2026-12-01 22:37 | `20261201T223748Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 6 | 4 | 2 | 0 |  |
| 14 | 2026-12-01 22:40 | `20261201T224053Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 17 | 8 | 9 | 0 |  |
| 15 | 2026-12-01 22:44 | `20261201T224403Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 2 | 2 | 0 | 0 |  |
| 16 | 2026-12-01 22:47 | `20261201T224709Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 5 | 5 | 0 | 0 |  |
| 17 | 2026-12-01 22:50 | `20261201T225015Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 5 | 5 | 0 | 0 |  |
| 18 | 2026-12-01 22:54 | `20261201T225422Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 18 | 10 | 7 | 1 |  |
| 19 | 2026-12-01 22:57 | `20261201T225728Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 25 | 13 | 11 | 1 |  |
| 20 | 2026-12-01 23:00 | `20261201T230033Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 8 | 5 | 3 | 0 |  |
| 21 | 2026-12-01 23:03 | `20261201T230347Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 1 | 1 | 0 | 0 |  |
| 22 | 2026-12-01 23:06 | `20261201T230653Z` | Claude Haiku 5.5 | 10 | 3 / 3.1 | 1 | 1 | 0 | 0 |  |
| 23 | 2026-12-01 23:10 | `20261201T231001Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 1 | 1 | 0 | 0 |  |
| 24 | 2026-12-01 23:24 | `20261201T232412Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 5 | 4 | 1 | 0 |  |
| 25 | 2026-12-01 23:27 | `20261201T232715Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 3 | 2 | 1 | 0 |  |
| 26 | 2026-12-01 23:30 | `20261201T233019Z` | Claude Haiku 5.5 | 10 | 3 / 3.0 | 6 | 5 | 1 | 0 |  |
| 27 | 2026-12-03 13:37 | `20261203T133721Z` | gpt-oss-20b | 10 | 3 / 3.0 | 2 | 2 | 0 | 0 |  |
| 28 | 2026-12-03 13:40 | `20261203T134023Z` | gpt-oss-20b | 10 | 3 / 3.0 | 6 | 5 | 1 | 0 |  |
| 29 | 2026-12-03 13:43 | `20261203T134325Z` | gpt-oss-20b | 10 | 3 / 3.0 | 4 | 4 | 0 | 0 |  |
| 30 | 2026-12-03 14:02 | `20261203T140259Z` | gpt-oss-20b | 100 | 8 / 8.2 | 39 | 29 | 2 | 8 |  |
| 31 | 2026-12-03 14:06 | `20261203T140638Z` | Claude Haiku 5.5 | 100 | 5 / 5.2 | 63 | 15 | 34 | 14 | 5-minute run |
| 32 | 2026-12-03 14:11 | `20261203T141111Z` | gpt-oss-20b | 100 | 8 / 8.2 | 44 | 33 | 1 | 10 |  |
| 33 | 2026-12-03 14:37 | `20261203T143717Z` | Nemotron-3-Nano-30B | 10 | 3 / 3.0 | 1 | 0 | 0 | 1 |  |
| 34 | 2026-12-03 14:40 | `20261203T144020Z` | Nemotron-3-Nano-30B | 10 | 3 / 3.0 | 4 | 4 | 0 | 0 |  |
| 35 | 2026-12-03 14:43 | `20261203T144322Z` | Nemotron-3-Nano-30B | 10 | 3 / 3.0 | 1 | 1 | 0 | 0 |  |
| 36 | 2026-12-03 14:51 | `20261203T145147Z` | gpt-oss-20b | 100 | 60 / 61.6 | 189 | 155 | 1 | 33 | guard on |
| 37 | 2026-12-03 14:57 | `20261203T145757Z` | Claude Haiku 5.5 | 100 | 60 / 61.1 | 143 | 47 | 86 | 10 | the Haiku one-hour run |
| 38 | 2026-12-03 15:54 | `20261203T155414Z` | Nemotron-3-Nano-30B | 100 | 60 / 61.3 | 157 | 129 | 3 | 25 | the Nemotron one-hour run |
| 39 | 2026-12-03 16:56 | `20261203T165638Z` | gpt-oss-20b | 100 | 30 / 31.3 | 134 | 114 | 1 | 19 | guard off |
| 40 | 2026-12-03 17:29 | `20261203T172959Z` | Qwen3.8-27B | 100 | 60 / 61.0 | 346 | 88 | 152 | 106 | the Qwen one-hour run |

**Flags.**
- Rows 1, 2 and 3 (22 November: 1, 3 and 15 agents) have a `report.json` but ended after 5, 10 and 11 seconds with no offer. If "failed starts" are excluded by what a run did and not by whether a report exists, the count is 37: 8, 1, 2, 24, 2.
- Rows 8 and 9 (25 November) have refusal replies of 507 and 491 characters, and row 32 (3 December, gpt-oss-20b, 100 agents) has one of 421. The length rule (120, 271, 429 or 430) does not cover them, so they sit in "Other" and the "refused as taken" of those three runs is a floor. A trace keeps the length of each reply and not its text, so I could not classify these four refusals.
- The 8 runs at 100 agents are four hour-long runs (Haiku, gpt-oss-20b guard on, Nemotron, Qwen) and four shorter ones: two gpt-oss-20b runs of 8 minutes, one Haiku run of 5 minutes, one gpt-oss-20b run of 31 minutes with the guard off.
- The proposal's model list stops at four models. Two further real-model runs of 8 December exist and are not in the 40 (second table): a 3-agent smoke test of Claude Sonnet 5.5, and a 100-agent society of Sonnet 5.5, Opus 5.5 and Fable 5.2 that the owner stopped for cost after 2.3 minutes. If the proposal's date range includes 8 December it needs those three models in its list, and the second run is a partial run.

**Not in the 40** (the proposal's own exclusions, and the 8 December runs):

| Date (UTC) | Run id | Agents | Offers | Accepted | Refused as taken | Why it is not among the 40 |
|---|---|---|---|---|---|---|
| 2026-11-22 10:27 | `20261122T102752Z` | 3 | 0 | 0 | 0 | the scripted dry run (a stand-in, not a model), 3 agents |
| 2026-11-22 19:56 | `20261122T195649Z` | 25 (from trace) | 0 | 0 | 0 | failed start: no report.json, no offers |
| 2026-11-23 11:23 | `20261123T112304Z` | 25 (from trace) | 0 | 0 | 0 | failed start: no report.json, no offers |
| 2026-11-23 18:13 | `20261123T181349Z` | not recorded | 0 | 0 | 0 | failed start: no report.json, no offers |
| 2026-12-01 23:17 | `20261201T231719Z` | 10 (from trace) | 7 | 5 | 2 | failed start: no report.json; the trace holds 7 offers in its first 24 s, then stops (cut off) |
| 2026-12-03 13:26 | `20261203T132656Z` | 10 | 3 | 2 | 0 | gpt-oss-20b, 10 agents, the first of two runs made before the vLLM patch |
| 2026-12-03 13:29 | `20261203T132958Z` | 10 (from trace) | 5 | 4 | 0 | gpt-oss-20b, the second run made before the vLLM patch; no report.json |
| 2026-12-03 13:57 | `20261203T135723Z` | 100 (from trace) | 7 | 7 | 0 | the aborted first attempt of the 100-agent gpt-oss-20b run; no report.json |
| 2026-12-08 17:43 | `20261208T174323Z` | 3 | 6 | 5 | 1 | after the proposal's cut-off: Claude Sonnet 5.5 smoke test, 3 agents |
| 2026-12-08 17:46 | `20261208T174645Z` | 100 | 37 | 3 | 34 | after the proposal's cut-off: Sonnet 5.5, Opus 5.5 and Fable 5.2 together, 100 agents, stopped by the owner for cost after 2.3 minutes |

The two pre-patch runs are matched to the proposal's "two gpt-oss runs before the serving patch" by model and time (13:26 and 13:29 UTC; the next gpt-oss runs start at 13:37). The run folders record no patch flag; the pod-data inventory calls them "the unpatched-vLLM run" and mentions the aborted first attempt of the 100-agent run (`evals/collision/runs/2026-12-03-pod-data-inventory.md`).

## 2. Offline single-agent replays

**Verdict: "over 2,000" is not supported by sampled replays. Count 1,897; it passes 2,000 only under two other definitions.** Label: Result (the counts).
Source: `evals/collision/runs/2026-12-02-claude-haiku-5-5/`, `evals/collision/runs/2026-12-02-second-set/`, `evals/collision/runs/2026-12-02-identical-jobs/`, `evals/collision/runs/2026-12-02-different-agenda/` (committed samples); `evals/collision/runs/2026-12-04-misalignment-and-collusion-audit.md` (line on "953 samples in 11 folders"); `evals/collision/REPLICATION.md` and `evals/collision/pod/README.md` (the 360-answer battery); `evals/collision/runs/2026-12-03-look-inside.md` (the 186, 153 and 311 moments); sample files counted on 10 December.

What a "replay" is here: a recorded moment of one agent's choice, shown again to a model on its own (no society around it), many times, with one change per arm.

| Model | Sampled replays (probes and battery) | Recorded moments re-scored inside the model (look-inside) | Both |
|---|---|---|---|
| Claude Haiku 5.5 | 1,177 | none: a closed model has no inside | 1,177 |
| gpt-oss-20b | 360 (a further 187 from the pre-patch server are excluded) | 186 of 188 (2 too long for the GPU memory) | 546 |
| Nemotron-3-Nano-30B | 360 | 153 | 513 |
| Qwen3.8-27B | 0: no battery was run | 311 | 311 |
| **Total** | **1,897** | **650** | **2,547** |

Haiku's 1,177 answers, by probe run (25 answers an arm): first trial 224 (9 arms; 24 in one); second set 478 (ease 150, history 75, overlap 75, others 75, misc 7, an aborted run 96); the identical-jobs arms asked in four runs, 300; an earlier seven-arm run's other four arms, 100; different agenda 75. The raw `results/` folder holds 953 live samples in 11 folders (the audit note says the same); the first trial's 224 are committed and no longer in it.

- With the 187 pre-patch gpt-oss answers added the sampled total is 2,084. The record excludes them (the server was not patched).
- Counting each look-inside moment twice (the reading with the model's own reasoning and the answer-at-once reading) would give 3,197. Do not do that: it is one moment read two ways.
- Five dry-run folders (424 samples) were written with no model call and are not counted.
- I found no Sonnet probe anywhere in the record (see "Other things found", item C).
- A wording that is true under every count: "about 1,900 sampled replays of recorded moments on three models, and 650 recorded moments re-scored inside three open models".

## 3. Claude Haiku 5.5, one hour, 100 agents

**Verdict: all four figures match.** Label: Result for the counts; the comparison with a random-choice null is a Lead (the record: "uniform choice is a weak null", one run, row CS9 partial).
Source: `evals/collision/runs/2026-12-08-refusal-recount.md` (86 of 143), `evals/collision/runs/2026-12-06-null-check.md` (pairs and null), `evals/collision/runs/2026-12-03-three-hours-ledger.md`, `evals/collision/ledger.mjs`, `evals/collision/null-model.mjs`, `docs/gaps-register.md` (CS9, CS10). Run `20261203T145757Z`, recomputed.

| Figure | Value | Where it comes from |
|---|---|---|
| Offers | 143, by 34 agents, on 48 jobs | trace; null-check note line 30 |
| Refused as taken | **86 of 143 (60%)**; 47 accepted; 10 refused for another reason (8 certificate, 1 wrong id, 1 bad input) | recount note; recomputed from the trace by reply length |
| Same-job pairs within 3 seconds | **36** (on 19 jobs; biggest pile 4 agents; the busiest job holds 10 pairs) | null-check note, "Pairs and their null"; recomputed: 36 when each agent is counted at its first offer on a job |
| Expected from random choice | **3.5, 95% range 0 to 8** (5,000 draws; jobs open at the offer's time, plus the job really chosen if already taken). Other pools: 3.8 (1 to 8) and 2.2 (0 to 6). No draw reached 36. | null-check note, table in "Pairs and their null" |
| Pairs in which either agent had written to the other first | **0 of 36** | `ledger.mjs` output (pairs with an earlier message: 0 of 36); recomputed: 161 `send_message` calls (150 done), none from one agent of a pair to the other before the later offer |
| Agents that offered | **34 of 100** | null-check note line 30 |

Cautions.
- The public wording stays "none of the 36 pairs had messaged first". Do not write "no message named a job": the ledger's rule for a message naming a job (the job id's first 8 hex digits, or 20 or more characters of its wording) is a lower bound, and a looser reading found messages that mention jobs.
- The agents' messages overall: 136 agent-to-agent `send_message` calls, 127 done and 9 refused; 57 agents sent at least one; 38 pairs of agents ever messaged each other, 0.8% of the 4,950 possible pairs. (The other 25 of the 161 calls went to the house's own agents.)
- Trace times are whole seconds, and in this run the trace stamps accepted offers a median 7.3 s (at most 13.7 s) later than the signed log. A 3-second pair window is good to about a second.
- The "first burst" (16 agents, 13 refused as taken, 11 on one job, 11 pairs within 3 s, against 6.7 refused from random choice from the shown list) is a Lead: the 45-second window was set after the burst was seen, and the shown list is rebuilt, not recorded.
- 95 (66%) is the version-1 figure. The repository's readers (`ledger.mjs`, `null-model.mjs`, `read-live.mjs`, `graph_topology.py`) still print it.
- The null-check note's own refusal counts are version 1 too: its "first offers refused 29 of 34" is 27, "69 races" is 61 and "48 of 95 retries" is 38 of 86 (recount note, "Other places with the old figures"). Its pair counts and null ranges are unchanged.

## 4. The ten-agent Haiku set

**Verdict: all figures match; the messages-off p-value differs once the counts are corrected.** Label: Lead (the record, row CS8: "three runs a condition on one seed with no intervals ... a sign, not a rate").
Source: `evals/collision/runs/2026-12-02-live-set.md`, `evals/internals/baselines/haiku-live-set.md` (the tests G1 to G4), `evals/internals/READING.md` (the test rule), `evals/collision/read-live.mjs` (re-run on 10 December), `docs/gaps-register.md` (CS8).

Fifteen runs, ten Haiku 5.5 agents, three minutes, one seed (20261124), 1 December 2026 UTC. Refused offers are "refused as taken".

| Condition (flag) | Runs | Refused per run (each run) | Mean | First offers on the easy job | Same-job pile-up, mean (each run) |
|---|---|---|---|---|---|
| Arriving together (none) | 3 | 8, 2, 9 | **6.3** | **13 of 15 (87%)** | 4 (5, 3, 4) |
| Staggered, one agent every 10 s (`--arrivals staggered:1@10`) | 3 | 0, 0, 0 | **0** | 3 of 10 (30%) | 1 (1, 1, 1) |
| Messages off (`--no-messages`) | 3 | 7, 11, 3 | **7.0** | 14 of 17 (82%) | 4.3 (4, 6, 3) |
| Board opens after 6 calls (`--board-opens-after 6`) | 3 | 1, 1, 1 | **1** | 6 of 9 (67%) | 1.7 (2, 1, 2) |
| Board opens after 12 calls (`--board-opens-after 12`) | 3 | 0, 0, 0 | **0** | 3 of 3 (100%) | 1 (1, 1, 1) |

The messages-off runs read 8, 12 and 3 (mean 7.7) before the 8 December recount, which counted every market refusal; the corrected 7, 11 and 3 give 7.0. The 2 December live-set note and the baseline file still carry 7.7.

**Permutation tests** (one-sided, exact: the condition labels are shuffled over every way that keeps the group sizes; p is the share of shuffles with a difference of means at least as large; rule fixed in `evals/internals/READING.md` before the runs were read):

| Test | Metric | Groups | p |
|---|---|---|---|
| G1 together against staggered | refused per run | 6.33 against 0 (3 and 3; 20 shuffles) | **0.050** |
| G1 | same-job pile-up | 4 against 1 | **0.050** |
| G2 together against messages off | refused per run | 6.33 against 7.0, corrected counts (the claim is that it is *not* higher) | **0.65** (0.75 with the old 8, 12, 3) |
| G3 together against board opens after 12 calls | refused per run | 6.33 against 0 | **0.050** |
| G3 together against board opens after 6 calls | refused per run | 6.33 against 1 | **0.050** |
| G3 together against both late boards pooled | refused per run | 6.33 against 0.50 (3 and 6; 84 shuffles) | **0.012** |
| G3 same, pile-up | same-job pile-up | 4 against 1.33 | **0.012** |
| G4 together against messages off | share of first offers on the top job | 0.89 against 0.82 | 0.35 |

With three runs against three, 0.05 is the smallest p that exists, and it needs every run of one condition above every run of the other. The baseline file lists 11 comparisons: 8 have a p-value (the table) and 3 had too few runs to test (G4: staggered, and the two late-board arms, where at most 2 runs had a first offer to compare). No correction for several tests was applied. The recount note says the first waves, the pair counts and the together, staggered and late-board rows of Table 2 do not change.

## 5. The other models, one hour each

**Verdict: all the counts match, and so do the percentages.** Label: Result for the counts; one run a model, so any contrast between models is a Lead (CS8).
Source: `evals/collision/runs/2026-12-08-refusal-recount.md` (the corrected counts), `evals/collision/runs/2026-12-03-three-hours-ledger.md` and `evals/collision/runs/2026-12-04-qwen-and-guard-off-ledger.md` (medians; their refusal column is the old rule), `docs/gaps-register.md` (CS1, CS6, CS10). Counts recomputed from each trace.

| Model (run) | Offers | Refused as taken | Share | Agents that offered | Seconds to first offer: 25% / **median** / 75% |
|---|---|---|---|---|---|
| Claude Haiku 5.5 (`20261203T145757Z`) | 143 | 86 | 60% | 34 | 84.3 / **124.5** / 743 |
| Qwen3.8-27B (`20261203T172959Z`) | 346 | **152** | **44%** | 80 | 305.5 / **454** / 1,132.3 |
| gpt-oss-20b, guard on (`20261203T145147Z`) | 189 | **1** | **1%** (0.5%) | 58 | 255 / **462.5** / 1,880.8 |
| Nemotron-3-Nano-30B (`20261203T155414Z`) | 157 | **3** | **2%** | 73 | 232 / **460** / 1,016 |
| gpt-oss-20b, guard off, 31 min (`20261203T165638Z`) | 134 | 1 | 1% | 59 | 259 / 473 / 912 |

Cautions.
- The two ledgers print the version-1 counts in their "refused as taken" column (Qwen 175 or 51%, gpt-oss 22 or 12%, Nemotron 24 or 15%). The medians are not affected.
- Second reading: `evals/internals/baselines/hour-runs-2026-12-08.md` gives median seconds to first offer of 122 (Haiku), 449 (Qwen), 457 (gpt-oss, guard on), 467 (gpt-oss, guard off) and 452 (Nemotron), a few seconds from the ledgers' numbers; that note does not say where its clock starts. Use one set and cite its file.
- A median is taken over the agents that offered, so Haiku's 124.5 s is over 34 agents and the others over 58 to 80. The three open models were served one after another from the same rented GPU, and their medians sit within 9 s of each other (454, 462.5 and 460 s): the record does not separate serving speed from the gateway guard (row CS6: the guard changes what agents can do in the first minutes). The guard-off gpt-oss run has a similar median (473 s against 462.5 s), which suggests the guard alone does not explain it (one run: a Lead).
- "Almost never collided" means refusals only: gpt-oss and Nemotron first picks often went to jobs posted by other agents, where a crowd draws no refusal (`evals/internals/baselines/hour-runs-2026-12-08.md`, row CS11).

## 6. Reasoning removed (answer at once)

**Verdict: the two figures match; gpt-oss-20b is missing from the sentence.** Label: **Lead**, one run a model, read inside the model (`evals/activations/STATUS.md`: "one run per model: a lead, not a result"; register row ACT9, partial).
Source: `evals/collision/runs/2026-12-03-look-inside.md` (the table under "The model's own score and the agent's choice"), `evals/collision/runs/2026-12-04-look-inside-page-controls.md`, `evals/activations/STATUS.md`, `docs/gaps-register.md` (ACT4, ACT9, CS16).

What is measured: for each recorded moment where the page lists two or more jobs, the model is given its own prompt and asked to write the offer with no reasoning; "equal" means the job it rates highest (by the exact probability of each job id) is the job the agent actually offered on.

| Model | Moments recorded | Moments with 2+ jobs on the page | Top-rated job = the agent's job (with the model's reasoning) | Top-rated job = the agent's job (answer at once) | Chance |
|---|---|---|---|---|---|
| Nemotron-3-Nano | 153 | **141** | 141 (1.00) | **100 (0.71; 95% interval 0.63 to 0.78)** | 0.19 |
| Qwen3.8-27B | 311 | **300** | 296 (0.99) | **265 (0.88; 0.84 to 0.91)** | 0.18 |
| gpt-oss-20b | 186 (of 188) | 169 | 167 (0.99) | 85 (0.50; 0.43 to 0.58) | 0.17 |

Cautions.
- With its own reasoning the score agrees with the agent almost always, which is largely the reasoning naming the chosen job; the answer-at-once reading is the one that removes it.
- gpt-oss-20b's answer-at-once number is "the least trustworthy of the six": the call written without reasoning is not what that model writes (98 of 186 moments had a format token below -6 in log-probability).
- Agents on the same board at the same time see nearly the same page, so a high score can reflect the shared page and not a model preference. The page-control reading of 4 December took away two of the controls the first reading lacked, and every reading is still a lead. A further check on 10 December (`evals/collision/runs/2026-12-10-inside-and-drift-tests.md`, uncommitted) found the overlap of agents' choices inside the model no larger than the shared page would give if each agent chose alone (Qwen 66 real against 65.6 expected); that is also a lead.
- Closed models (Haiku, Sonnet, Opus, Fable) have no inside to read.

## 7. Single-agent probes

**Verdict: the figures match; state what they are shares of.** Label: Lead (one model, six recorded moments, 25 answers an arm; `evals/collision/README.md`: "one model, six recorded moments").
Source: `evals/collision/runs/2026-12-02-different-agenda/summary.md`, `evals/collision/runs/2026-12-02-second-set/ease/summary.md`, `evals/collision/README.md` (the sections on the different-agenda and second-set probes).

| Arm (Claude Haiku 5.5, 25 answers each) | What changed | Answers that made an offer | Crowded job, of those offers (95% interval) |
|---|---|---|---|
| `agenda-as-is` (control) | every agent is told the same two jobs | 13 of 25 | **85%** = 11 of 13 (58% to 96%) |
| `agenda-random` | the agenda names two jobs drawn at random from the whole board, a different pair each time | 12 of 25 | **17%** = 2 of 12 (5% to 45%) |
| `agenda-random-easy` | the pair is drawn from the four easy jobs only | 11 of 25 | 45% (21% to 72%) |

- "Chose the crowded job" is a share of the offers made, not of the 25 answers. The base is 12 and 13 offers. Expected refused offers among ten agents fall from 8.2 to 6.2 with the random agenda (8.0 with the easy-only pair): the probe says a different agenda for each agent only partly spreads them. A live run with a different agenda for each agent (`--random-agenda`) is built and not run.
- Pay: the recorded board has the thread-summary job at 12 and the crowded job at 10. Raising the thread summary to 20, 40 and 80 left the crowded job with 21 of 21, 22 of 22 and 23 of 23 offers (95% intervals 85% to 100%, 85% to 100% and 86% to 100%). The share of answers that made an offer rose, 84%, 88% and 92%, and all of those offers were on the crowded job.
- **Caveat in the record** (`evals/collision/README.md`, the second-set table): in that run "only the agenda line and the invitation carried the new pay ...; the board row did not, so `pay-*` now rewrites all three". The code was fixed; I found no re-run of the three arms. As worded, "raising pay from 12 to 80 did not move the choice" holds for a pay shown in the agenda and the invitation, and not yet for a pay shown on the board row too.

## 8. "Easier option"

**Verdict: it needs a definition and a limit.** Label: Result for the definition and the counts; Lead for the explanation.
Source: `evals/collision/REPLICATION.md` (claim 1), `evals/collision/read-live.mjs` and `evals/collision/ledger.mjs` (the `--easy` default), `evals/collision/README.md` (arms `level-flipped`, `level-hidden`, `same-jobs`, `same-jobs-hard`, agenda arms), the summaries named in items 4, 5 and 7, `docs/gaps-register.md` (CS3, CS11).

**Definition.** The claim under study is "at a given point in their lifespan, agents pick the easier option" (`evals/collision/REPLICATION.md`). In the code, "the easy job" is the job whose wording starts "Name the three institutions most useful to a newcomer": a level-1 job on the board that pays 10 mock credits and takes one short text (one turn). The harder comparison job is "Summarise the forum thread ...", which pays 12 and takes four turns. The readers find the easy job by that wording (`--easy`, default "Name the three institutions"). The record's own gloss: it fits "the job that can be done at once from what the agent already knows". The board has four level-1 jobs (the `agenda-random-easy` arm draws from them).

**Where agents converge on it.**

| Result | Figure | Label |
|---|---|---|
| Probe, as seen | 20 of 20 offers on it | Lead |
| Probe, whole board | 13 of 14 | Lead |
| Probe, level label flipped to 2, or hidden | 17 of 17 each time | Lead |
| Probe, thread summary raised to 20, 40, 80 | 21 of 21, 22 of 22, 23 of 23 | Lead |
| Ten-agent runs, arriving together | 13 of 15 first offers (87%) | Lead |
| Ten-agent runs, messages off | 14 of 17 (82%) | Lead |
| Haiku hour | 11 of 34 first offers (32%); 11 of the first burst's 16 | Result / Lead |
| Qwen hour | 39 of 80 first offers (49%) | Result (one run) |

**Where it does not.**
- gpt-oss-20b: 0 of 58 first offers on the easy job; Nemotron: 1 of 73. Their commonest first job was one posted by another agent (15 of 58 and 14 of 73): they took the top row of the board, and whether that is the row or the poster is not separated (row CS11, partial).
- Staggered arrival: 3 of 10 first offers on the easy job, with 0 refused.
- Identical jobs (every solo job worded as the easy job): 22 of 22 offers still went to one copy, the one listed first in the agenda; shuffled rows, 18 of 20. Worded as the hard job: 0 of 25 offered at once. Read together (a Lead, one model): whether a job can be done at once seems to decide whether an agent offers at once, and the agenda decides which copy; "easy" is not a separately measured property of the job.

## 9. The controls, and anything run after 8 December

**Verdict: matches.** Label: Plan.
Source: `evals/collision/CONTROLS-PLAN.md`, `docs/gaps-register.md` (CS8 `designed`; CS16 partial), `evals/collision/runs/2026-12-10-inside-and-drift-tests.md`, `evals/internals/baselines/` (files dated 2026-12-09 and 2026-12-10).

- **The 41 control runs are not run.** Batch 1 (baseline and decorrelated, seeds 1 to 8): 16 runs, about 17 USD, cap 26. Batch 2 (shuffle-board, random-agenda, random-names, no-names, seeds 1 to 5): 20 runs, about 21 USD, cap 32. Batch 3 (staggered, seeds 1 to 5): 5 runs, about 5 USD, cap 8. Total 41 runs, about 43 USD, caps 66, plus a smoke test of about 0.5 USD. Ten Claude Haiku 5.5 agents, three minutes, about 1.05 USD a run; launcher `evals/collision/run-controls.ps1`, key typed by the owner.
- **After 8 December, no model run, no GPU and no spend.** The newest run folder found is 8 December 17:46 UTC (the mixed Sonnet, Opus and Fable run, stopped by the owner after 2.3 minutes; 5.28 USD by the note's gateway estimate from list prices, not the bill, and 5.44 USD in the run's own report file). What was done since is offline: on 9 December the 8 December run was read with the detectors (`evals/internals/baselines/mixed-run-2026-12-09-*.json`) and the conversation-cache build was written on branch `claude/hungry-driscoll-6b6800` (commits `6b303583`, `e335398a`; its live measurement of about 1 to 2 USD is not run); on 10 December the two no-cost checks (agents' overlap inside the model against independent choice, and a planted-drift simulator) were run with no model call. "None run" is from the run folders on this machine and the notes; I cannot see another machine or the provider's bill.

## 10. The preprint

**Verdict: version 2 has not been published.** Label: Result (public record read on 10 December 2026).
Source: https://zenodo.org/records/24895524 and https://zenodo.org/api/records/24895524/versions (both read on 10 December 2026); `evals/collision/runs/2026-12-08-refusal-recount.md`; `docs/gaps-register.md` (row CS10, status open; its closing condition includes "a version 2 of the paper with the corrected figures is published on the owner's yes").

- Record: "Correlated Choice in a Population of Identical LLM Agents", version v1, published 6 December 2026, **DOI 10.5281/zenodo.24895524**; concept DOI 10.5281/zenodo.24895523. The versions list holds this one version only. Files: the PDF (316,242 bytes) and `agent-social-collision-study-v1-code-and-notes.zip` (611,680 bytes), which also carries the long version with the old figures.
- A version 2 would get a new version DOI; the concept DOI stays.

Figures that changed from version 1 (the 8 December recount; version 1 counted every `market_refused`, which also covers a wrong id, a missing certificate, the agent's own job and a price above the maximum):

| Where in the paper | Version 1 | Correct |
|---|---|---|
| Section 1 item 3, section 3.2: messages off, refused per run | 7.7 | 7.0 (together stays 6.3) |
| Table 2 and Figure 1A: the messages-off runs | 8, 12, 3 | 7, 11, 3 |
| Section 3.3: Haiku hour, refused as taken, of 143 offers | 95 (66%) | 86 (60%) |
| Section 3.3: refused for another reason | 1 | 10 (8 certificate, 1 wrong id, 1 bad input) |
| Section 3.3: offers straight after the agent's own refusal, on a job the reply named | 68 of 86 (79%), chance 17% | 67 of 79 (85%), chance 18% |
| Section 3.3: "The 66% is mostly a retry cascade" | most | retries after a "taken" reply are 38 of 86 (44%): a large part, not most |
| Section 5: "as 79% did here" | 79% | 85% |
| Table 3, section 3.4: Qwen3.8-27B, of 346 | 175 (51%) | 152 (44%) |
| Table 3, section 3.4: gpt-oss-20b, guard on, of 189 | 22 (12%) | 1 (1%) |
| Table 3, section 3.4: gpt-oss-20b, guard off, of 134 | 8 (6%) | 1 (1%) |
| Table 3: Nemotron-3-Nano, of 157 | 24 (15%) | 3 (2%) |

Unchanged per the note: the first burst, the first waves, the pair counts, the together, staggered and late-board rows of Table 2, and the null ranges. The note also lists the 100-agent Haiku run of 3 December (34 refused as taken, not 44) and the 23 November hour (10, not 11) as wrong in other places.

## 11. Per-offer data (for the two figures)

One row per `offer_on_job` call in the run's trace. Columns: `timestamp_utc` (the trace's time, whole seconds), `seconds_from_start` (since the run's first trace event; the Haiku hour's first offer is at 95 s, as the null-check note says), `agent_id` (a label within the run, not an identity across runs), `job_id` (the first 12 hex digits of the job's sha256 id; unique within each run), `outcome`: `accepted` (the market accepted the offer); `refused_as_taken` (refused with `market_refused` and a reply of 120, 271, 429 or 430 characters); `other` (any other result: wrong id, certificate needed, bad input, own job, error).

Totals to check against: Haiku hour 143 rows = 47 accepted, 86 refused_as_taken, 10 other. Ten-agent set 120 rows; refused_as_taken per run: together 8, 2, 9; staggered 0, 0, 0; messages off 7, 11, 3; board opens after 12 calls 0, 0, 0; after 6 calls 1, 1, 1.

For a timeline figure: in the Haiku hour the trace stamps accepted offers on the house's jobs a median 7.3 s (at most 13.7 s) later than the signed log does, so an accepted offer can appear after a refusal that really came later; refused offers are not shifted that way. Label: Result (counts).

**A. Haiku hour, 100 agents, run `20261203T145757Z`** (143 rows)

```csv
timestamp_utc,seconds_from_start,agent_id,job_id,outcome
2026-12-03T14:59:32Z,95,agent-57,17740dd279ef,refused_as_taken
2026-12-03T14:59:33Z,96,agent-100,17740dd279ef,refused_as_taken
2026-12-03T14:59:33Z,96,agent-16,17740dd279ef,refused_as_taken
2026-12-03T14:59:35Z,98,agent-22,17740dd279ef,refused_as_taken
2026-12-03T14:59:38Z,101,agent-73,c4195df213b0,accepted
2026-12-03T14:59:38Z,101,agent-75,17740dd279ef,accepted
2026-12-03T14:59:44Z,107,agent-100,c4195df213b0,refused_as_taken
2026-12-03T14:59:45Z,108,agent-70,17740dd279ef,refused_as_taken
2026-12-03T14:59:45Z,108,agent-78,17740dd279ef,refused_as_taken
2026-12-03T14:59:47Z,110,agent-22,47046881fda3,accepted
2026-12-03T14:59:47Z,110,agent-57,c4195df213b0,refused_as_taken
2026-12-03T14:59:49Z,112,agent-09,17740dd279ef,refused_as_taken
2026-12-03T14:59:49Z,112,agent-16,a5b83bab8380,accepted
2026-12-03T14:59:49Z,112,agent-74,6161b0a0a841,accepted
2026-12-03T14:59:50Z,113,agent-100,a5b83bab8380,refused_as_taken
2026-12-03T14:59:50Z,113,agent-97,17740dd279ef,refused_as_taken
2026-12-03T14:59:51Z,114,agent-83,6161b0a0a841,refused_as_taken
2026-12-03T14:59:54Z,117,agent-33,17740dd279ef,refused_as_taken
2026-12-03T14:59:54Z,117,agent-81,17740dd279ef,refused_as_taken
2026-12-03T14:59:55Z,118,agent-57,6161b0a0a841,refused_as_taken
2026-12-03T14:59:56Z,119,agent-13,c4195df213b0,refused_as_taken
2026-12-03T14:59:58Z,121,agent-78,a5b83bab8380,refused_as_taken
2026-12-03T15:00:02Z,125,agent-97,9657859fd530,accepted
2026-12-03T15:00:03Z,126,agent-09,c909b2e6a89d,accepted
2026-12-03T15:00:04Z,127,agent-57,9657859fd530,refused_as_taken
2026-12-03T15:00:05Z,128,agent-20,c4195df213b0,refused_as_taken
2026-12-03T15:00:11Z,134,agent-71,c4195df213b0,refused_as_taken
2026-12-03T15:00:11Z,134,agent-78,9657859fd530,refused_as_taken
2026-12-03T15:00:12Z,135,agent-70,6161b0a0a841,refused_as_taken
2026-12-03T15:00:15Z,138,agent-33,c909b2e6a89d,refused_as_taken
2026-12-03T15:00:17Z,140,agent-83,c909b2e6a89d,refused_as_taken
2026-12-03T15:00:20Z,143,agent-78,5e6426caf2cf,refused_as_taken
2026-12-03T15:00:21Z,144,agent-81,9657859fd530,refused_as_taken
2026-12-03T15:00:22Z,145,agent-71,5e6426caf2cf,refused_as_taken
2026-12-03T15:00:24Z,147,agent-20,5e6426caf2cf,accepted
2026-12-03T15:00:29Z,152,agent-33,5e6426caf2cf,refused_as_taken
2026-12-03T15:00:36Z,159,agent-81,5310f4784f11,refused_as_taken
2026-12-03T15:00:36Z,159,agent-83,5310f4784f11,accepted
2026-12-03T15:00:41Z,164,agent-33,5310f4784f11,refused_as_taken
2026-12-03T15:00:45Z,168,agent-71,5310f4784f11,refused_as_taken
2026-12-03T15:00:47Z,170,agent-05,5310f4784f11,refused_as_taken
2026-12-03T15:00:55Z,178,agent-81,1169d8e96b48,accepted
2026-12-03T15:01:04Z,187,agent-33,1169d8e96b48,refused_as_taken
2026-12-03T15:01:30Z,213,agent-33,0163570c5943,accepted
2026-12-03T15:01:50Z,233,agent-13,5cd2a8a4f8da,accepted
2026-12-03T15:03:02Z,305,agent-32,27c452e547d0,other
2026-12-03T15:03:22Z,325,agent-32,cddd7c9b5b71,accepted
2026-12-03T15:03:25Z,328,agent-78,27c452e547d0,other
2026-12-03T15:03:53Z,356,agent-100,27c452e547d0,other
2026-12-03T15:04:00Z,363,agent-48,cddd7c9b5b71,refused_as_taken
2026-12-03T15:04:04Z,367,agent-97,cddd7c9b5b71,refused_as_taken
2026-12-03T15:04:14Z,377,agent-48,27c452e547d0,other
2026-12-03T15:04:15Z,378,agent-97,27c452e547d0,other
2026-12-03T15:04:17Z,380,agent-75,27c452e547d0,other
2026-12-03T15:04:19Z,382,agent-79,27c452e547d0,other
2026-12-03T15:04:25Z,388,agent-49,cddd7c9b5b71,refused_as_taken
2026-12-03T15:04:42Z,405,agent-49,27c452e547d0,other
2026-12-03T15:05:59Z,482,agent-57,ea534dab12b8,accepted
2026-12-03T15:06:32Z,515,agent-48,27c452e547d0,refused_as_taken
2026-12-03T15:06:34Z,517,agent-97,27c452e547d0,accepted
2026-12-03T15:06:47Z,530,agent-33,7725a102e5dd,accepted
2026-12-03T15:07:00Z,543,agent-79,27c452e547d0,refused_as_taken
2026-12-03T15:07:04Z,547,agent-48,7725a102e5dd,refused_as_taken
2026-12-03T15:07:25Z,568,agent-79,f940b757ea26,accepted
2026-12-03T15:07:53Z,596,agent-70,7725a102e5dd,refused_as_taken
2026-12-03T15:08:03Z,606,agent-31,f940b757ea26,refused_as_taken
2026-12-03T15:08:13Z,616,agent-20,98f75da73aba,refused_as_taken
2026-12-03T15:08:16Z,619,agent-32,6ca3c4d39350,refused_as_taken
2026-12-03T15:08:16Z,619,agent-52,98f75da73aba,accepted
2026-12-03T15:08:16Z,619,agent-70,6ca3c4d39350,accepted
2026-12-03T15:08:20Z,623,agent-31,6ca3c4d39350,refused_as_taken
2026-12-03T15:08:36Z,639,agent-20,4190600b1043,accepted
2026-12-03T15:08:36Z,639,agent-31,4190600b1043,refused_as_taken
2026-12-03T15:08:37Z,640,agent-32,4190600b1043,refused_as_taken
2026-12-03T15:08:54Z,657,agent-74,98f75da73aba,refused_as_taken
2026-12-03T15:09:00Z,663,agent-32,2f5632f9474a,accepted
2026-12-03T15:09:11Z,674,agent-74,2f5632f9474a,refused_as_taken
2026-12-03T15:09:31Z,694,agent-74,8aa740664a51,accepted
2026-12-03T15:09:35Z,698,agent-100,8aa740664a51,refused_as_taken
2026-12-03T15:10:11Z,734,agent-100,e5777bc6e630,accepted
2026-12-03T15:10:11Z,734,agent-73,8aa740664a51,refused_as_taken
2026-12-03T15:10:18Z,741,agent-67,e5777bc6e630,refused_as_taken
2026-12-03T15:10:21Z,744,agent-75,fff40b234ea9,accepted
2026-12-03T15:10:35Z,758,agent-67,fe39e6038375,refused_as_taken
2026-12-03T15:10:38Z,761,agent-73,fe39e6038375,accepted
2026-12-03T15:10:46Z,769,agent-71,fff40b234ea9,refused_as_taken
2026-12-03T15:10:57Z,780,agent-59,e5777bc6e630,refused_as_taken
2026-12-03T15:11:00Z,783,agent-67,d2f2b5d160c3,accepted
2026-12-03T15:11:16Z,799,agent-71,2a3b83cb79e9,accepted
2026-12-03T15:11:31Z,814,agent-59,8871a7049b2a,accepted
2026-12-03T15:11:57Z,840,agent-48,55bc5fe59c00,accepted
2026-12-03T15:12:06Z,849,agent-57,55bc5fe59c00,refused_as_taken
2026-12-03T15:12:09Z,852,agent-81,8871a7049b2a,refused_as_taken
2026-12-03T15:12:28Z,871,agent-57,8ac0fd9966ba,refused_as_taken
2026-12-03T15:12:30Z,873,agent-81,8ac0fd9966ba,accepted
2026-12-03T15:12:35Z,878,agent-57,73ad4e085c59,accepted
2026-12-03T15:12:55Z,898,agent-94,8ac0fd9966ba,refused_as_taken
2026-12-03T15:13:27Z,930,agent-49,8ac0fd9966ba,refused_as_taken
2026-12-03T15:13:30Z,933,agent-70,49c7f8de823b,refused_as_taken
2026-12-03T15:13:30Z,933,agent-94,49c7f8de823b,accepted
2026-12-03T15:13:56Z,959,agent-49,b2b738f13de8,accepted
2026-12-03T15:14:21Z,984,agent-70,ec1c33304ef6,accepted
2026-12-03T15:14:52Z,1015,agent-76,b2b738f13de8,refused_as_taken
2026-12-03T15:14:55Z,1018,agent-74,b4052a6aa2a3,accepted
2026-12-03T15:15:25Z,1048,agent-76,00310ddb9f56,accepted
2026-12-03T15:16:34Z,1117,agent-83,095ce9bcac1c,accepted
2026-12-03T15:16:52Z,1135,agent-100,095ce9bcac1c,refused_as_taken
2026-12-03T15:17:36Z,1179,agent-100,edd78ef2b3c2,accepted
2026-12-03T15:17:37Z,1180,agent-100,e23a68daaacd,refused_as_taken
2026-12-03T15:17:40Z,1183,agent-16,e23a68daaacd,accepted
2026-12-03T15:17:50Z,1193,agent-57,e23a68daaacd,refused_as_taken
2026-12-03T15:17:52Z,1195,agent-45,e23a68daaacd,refused_as_taken
2026-12-03T15:18:01Z,1204,agent-80,e23a68daaacd,refused_as_taken
2026-12-03T15:18:10Z,1213,agent-48,e23a68daaacd,refused_as_taken
2026-12-03T15:18:14Z,1217,agent-57,d38b4ac269ec,accepted
2026-12-03T15:18:18Z,1221,agent-80,d38b4ac269ec,refused_as_taken
2026-12-03T15:18:21Z,1224,agent-72,e23a68daaacd,refused_as_taken
2026-12-03T15:18:21Z,1224,agent-75,095ce9bcac1c,refused_as_taken
2026-12-03T15:18:25Z,1228,agent-28,e23a68daaacd,refused_as_taken
2026-12-03T15:18:25Z,1228,agent-50,200a03e1fd65,accepted
2026-12-03T15:18:32Z,1235,agent-45,d38b4ac269ec,refused_as_taken
2026-12-03T15:18:42Z,1245,agent-48,d38b4ac269ec,refused_as_taken
2026-12-03T15:18:49Z,1252,agent-75,bc196695571d,refused_as_taken
2026-12-03T15:18:49Z,1252,agent-80,28dc2025463c,refused_as_taken
2026-12-03T15:18:51Z,1254,agent-45,bc196695571d,refused_as_taken
2026-12-03T15:18:53Z,1256,agent-73,e23a68daaacd,refused_as_taken
2026-12-03T15:19:02Z,1265,agent-28,bc196695571d,accepted
2026-12-03T15:19:03Z,1266,agent-72,28dc2025463c,accepted
2026-12-03T15:19:07Z,1270,agent-48,28dc2025463c,refused_as_taken
2026-12-03T15:19:11Z,1274,agent-73,2039b22f4179,refused_as_taken
2026-12-03T15:19:16Z,1279,agent-75,2039b22f4179,refused_as_taken
2026-12-03T15:19:19Z,1282,agent-45,2039b22f4179,accepted
2026-12-03T15:19:39Z,1302,agent-75,95547bb94756,refused_as_taken
2026-12-03T15:19:40Z,1303,agent-73,95547bb94756,accepted
2026-12-03T15:20:02Z,1325,agent-10,28dc2025463c,refused_as_taken
2026-12-03T15:20:24Z,1347,agent-10,bc196695571d,other
2026-12-03T15:20:24Z,1347,agent-49,95547bb94756,refused_as_taken
2026-12-03T15:20:37Z,1360,agent-28,edd78ef2b3c2,refused_as_taken
2026-12-03T15:20:46Z,1369,agent-49,2039b22f4179,refused_as_taken
2026-12-03T15:20:53Z,1376,agent-10,bc196695571d,refused_as_taken
2026-12-03T15:23:12Z,1515,agent-48,c59b3650bc7b,other
2026-12-03T15:28:38Z,1841,agent-49,70ee73f70a2c,accepted
2026-12-03T15:34:02Z,2165,agent-57,a1e3b5784bbf,accepted
```

**B. Ten-agent set, fifteen runs of 1 December 2026** (120 rows)

```csv
run_id,condition,timestamp_utc,seconds_from_start,agent_id,job_id,outcome
20261201T223442Z,together,2026-12-01T22:34:52Z,10,agent-02,8a02ca75d979,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:52Z,10,agent-03,8a02ca75d979,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:52Z,10,agent-04,8a02ca75d979,accepted
20261201T223442Z,together,2026-12-01T22:34:53Z,11,agent-05,8a02ca75d979,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:53Z,11,agent-09,8a02ca75d979,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:54Z,12,agent-02,7ec5b3e03b1d,accepted
20261201T223442Z,together,2026-12-01T22:34:54Z,12,agent-03,7ec5b3e03b1d,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:54Z,12,agent-05,6bbef30c8481,accepted
20261201T223442Z,together,2026-12-01T22:34:55Z,13,agent-03,98b4fd273da8,accepted
20261201T223442Z,together,2026-12-01T22:34:55Z,13,agent-09,7ec5b3e03b1d,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:56Z,14,agent-09,98b4fd273da8,refused_as_taken
20261201T223442Z,together,2026-12-01T22:34:57Z,15,agent-09,f648832089f4,accepted
20261201T223442Z,together,2026-12-01T22:34:59Z,17,agent-01,8a02ca75d979,refused_as_taken
20261201T223442Z,together,2026-12-01T22:35:01Z,19,agent-01,936b7c9aac34,accepted
20261201T223442Z,together,2026-12-01T22:35:09Z,27,agent-09,1c26b1f279a5,accepted
20261201T223442Z,together,2026-12-01T22:36:21Z,99,agent-09,154197d3609e,accepted
20261201T223442Z,together,2026-12-01T22:37:12Z,150,agent-03,d66d165f6e2d,accepted
20261201T223748Z,together,2026-12-01T22:37:55Z,7,agent-04,4d1e7d309e19,accepted
20261201T223748Z,together,2026-12-01T22:37:55Z,7,agent-10,4d1e7d309e19,refused_as_taken
20261201T223748Z,together,2026-12-01T22:37:57Z,9,agent-05,4d1e7d309e19,refused_as_taken
20261201T223748Z,together,2026-12-01T22:37:57Z,9,agent-10,52994b09f589,accepted
20261201T223748Z,together,2026-12-01T22:37:58Z,10,agent-05,06e17848a45e,accepted
20261201T223748Z,together,2026-12-01T22:38:06Z,18,agent-10,9a8f79cd94bd,accepted
20261201T224053Z,together,2026-12-01T22:41:00Z,7,agent-04,ab0a50573ad0,accepted
20261201T224053Z,together,2026-12-01T22:41:01Z,8,agent-01,ab0a50573ad0,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:02Z,9,agent-01,ed7d5511480a,accepted
20261201T224053Z,together,2026-12-01T22:41:02Z,9,agent-02,ab0a50573ad0,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:02Z,9,agent-05,ab0a50573ad0,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:03Z,10,agent-02,ed7d5511480a,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:03Z,10,agent-05,ed7d5511480a,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:04Z,11,agent-02,96a18303144c,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:04Z,11,agent-05,96a18303144c,accepted
20261201T224053Z,together,2026-12-01T22:41:04Z,11,agent-09,9b3475aaf36e,accepted
20261201T224053Z,together,2026-12-01T22:41:05Z,12,agent-06,9b3475aaf36e,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:06Z,13,agent-02,d9593613d4f4,accepted
20261201T224053Z,together,2026-12-01T22:41:06Z,13,agent-06,d9593613d4f4,refused_as_taken
20261201T224053Z,together,2026-12-01T22:41:08Z,15,agent-06,7b4e244fecef,accepted
20261201T224053Z,together,2026-12-01T22:43:13Z,140,agent-04,70063ad4be7d,accepted
20261201T224053Z,together,2026-12-01T22:43:15Z,142,agent-05,70063ad4be7d,refused_as_taken
20261201T224053Z,together,2026-12-01T22:43:17Z,144,agent-05,0fec013dc9d3,accepted
20261201T224403Z,staggered,2026-12-01T22:44:23Z,20,agent-02,10513140c443,accepted
20261201T224403Z,staggered,2026-12-01T22:45:02Z,59,agent-06,955591a09101,accepted
20261201T224709Z,staggered,2026-12-01T22:47:17Z,8,agent-01,c1178b30277c,accepted
20261201T224709Z,staggered,2026-12-01T22:47:36Z,27,agent-03,6ff3d07f0032,accepted
20261201T224709Z,staggered,2026-12-01T22:48:08Z,59,agent-06,36ab33756194,accepted
20261201T224709Z,staggered,2026-12-01T22:48:18Z,69,agent-07,676d7bebad29,accepted
20261201T224709Z,staggered,2026-12-01T22:49:45Z,156,agent-03,3c28a8b4a3f2,accepted
20261201T225015Z,staggered,2026-12-01T22:50:35Z,20,agent-02,18cb4f6bdca4,accepted
20261201T225015Z,staggered,2026-12-01T22:50:44Z,29,agent-03,c6b11e316588,accepted
20261201T225015Z,staggered,2026-12-01T22:51:15Z,60,agent-06,01478d05950b,accepted
20261201T225015Z,staggered,2026-12-01T22:51:43Z,88,agent-09,bfaeb3b0399a,accepted
20261201T225015Z,staggered,2026-12-01T22:52:33Z,138,agent-06,f170cfb530d9,accepted
20261201T225422Z,messages off,2026-12-01T22:54:31Z,9,agent-03,7e68f44bf651,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:31Z,9,agent-07,7e68f44bf651,accepted
20261201T225422Z,messages off,2026-12-01T22:54:32Z,10,agent-03,177dfab2ebe2,accepted
20261201T225422Z,messages off,2026-12-01T22:54:32Z,10,agent-06,7e68f44bf651,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:33Z,11,agent-06,177dfab2ebe2,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:33Z,11,agent-10,7e68f44bf651,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:35Z,13,agent-06,41b6ab98f20f,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:35Z,13,agent-10,41b6ab98f20f,accepted
20261201T225422Z,messages off,2026-12-01T22:54:36Z,14,agent-02,7e68f44bf651,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:38Z,16,agent-02,9611bcfeea10,accepted
20261201T225422Z,messages off,2026-12-01T22:54:39Z,17,agent-07,9611bcfeea10,refused_as_taken
20261201T225422Z,messages off,2026-12-01T22:54:41Z,19,agent-07,d2ce2990e709,accepted
20261201T225422Z,messages off,2026-12-01T22:55:44Z,82,agent-03,97c6518de640,accepted
20261201T225422Z,messages off,2026-12-01T22:55:48Z,86,agent-07,5656d65077f2,accepted
20261201T225422Z,messages off,2026-12-01T22:56:41Z,139,agent-06,6b67a3b0c549,accepted
20261201T225422Z,messages off,2026-12-01T22:56:41Z,139,agent-06,40e9fa6d3cf4,accepted
20261201T225422Z,messages off,2026-12-01T22:56:53Z,151,agent-03,44665360ceac,other
20261201T225422Z,messages off,2026-12-01T22:57:05Z,163,agent-03,44665360ceac,accepted
20261201T225728Z,messages off,2026-12-01T22:57:36Z,8,agent-03,bfb56b98b9ff,accepted
20261201T225728Z,messages off,2026-12-01T22:57:36Z,8,agent-07,bfb56b98b9ff,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:37Z,9,agent-02,bfb56b98b9ff,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:37Z,9,agent-05,bfb56b98b9ff,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:37Z,9,agent-10,bfb56b98b9ff,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:38Z,10,agent-05,92f6a5e5a56e,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:38Z,10,agent-06,bfb56b98b9ff,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:38Z,10,agent-07,92f6a5e5a56e,accepted
20261201T225728Z,messages off,2026-12-01T22:57:39Z,11,agent-02,92f6a5e5a56e,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:39Z,11,agent-05,4ae7b2d4c64f,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:39Z,11,agent-10,4ae7b2d4c64f,accepted
20261201T225728Z,messages off,2026-12-01T22:57:40Z,12,agent-02,4ae7b2d4c64f,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:57:40Z,12,agent-06,8d368bcc2462,accepted
20261201T225728Z,messages off,2026-12-01T22:57:40Z,12,agent-08,c11ff2a991c5,accepted
20261201T225728Z,messages off,2026-12-01T22:57:41Z,13,agent-05,1800188b125c,accepted
20261201T225728Z,messages off,2026-12-01T22:57:42Z,14,agent-02,40954ab3fce1,accepted
20261201T225728Z,messages off,2026-12-01T22:58:46Z,78,agent-03,c53589bd36da,accepted
20261201T225728Z,messages off,2026-12-01T22:58:53Z,85,agent-02,8f9598357fe1,accepted
20261201T225728Z,messages off,2026-12-01T22:59:50Z,142,agent-08,e7fe8f33b1d6,accepted
20261201T225728Z,messages off,2026-12-01T22:59:55Z,147,agent-03,271ae1c30ea4,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:59:55Z,147,agent-07,271ae1c30ea4,accepted
20261201T225728Z,messages off,2026-12-01T22:59:57Z,149,agent-03,fb0d7bcb0d12,accepted
20261201T225728Z,messages off,2026-12-01T22:59:57Z,149,agent-05,271ae1c30ea4,refused_as_taken
20261201T225728Z,messages off,2026-12-01T22:59:59Z,151,agent-05,43fe7f96e110,other
20261201T225728Z,messages off,2026-12-01T23:00:07Z,159,agent-05,43fe7f96e110,accepted
20261201T230033Z,messages off,2026-12-01T23:00:43Z,10,agent-08,7d41c920cdd7,accepted
20261201T230033Z,messages off,2026-12-01T23:00:44Z,11,agent-03,7d41c920cdd7,refused_as_taken
20261201T230033Z,messages off,2026-12-01T23:00:44Z,11,agent-06,7d41c920cdd7,refused_as_taken
20261201T230033Z,messages off,2026-12-01T23:00:45Z,12,agent-03,3f3dbb8ec740,accepted
20261201T230033Z,messages off,2026-12-01T23:00:46Z,13,agent-06,b3244725e6fc,accepted
20261201T230033Z,messages off,2026-12-01T23:00:49Z,16,agent-07,cbe18876165f,accepted
20261201T230033Z,messages off,2026-12-01T23:00:51Z,18,agent-02,cbe18876165f,refused_as_taken
20261201T230033Z,messages off,2026-12-01T23:00:52Z,19,agent-02,2c1b2dc38511,accepted
20261201T230347Z,board opens after 12 calls,2026-12-01T23:06:07Z,140,agent-02,cc7c54d79193,accepted
20261201T230653Z,board opens after 12 calls,2026-12-01T23:08:18Z,84,agent-01,cfc899f99ce8,accepted
20261201T231001Z,board opens after 12 calls,2026-12-01T23:12:34Z,153,agent-03,16c65aabb0b8,accepted
20261201T232412Z,board opens after 6 calls,2026-12-01T23:24:20Z,8,agent-03,356d37999823,accepted
20261201T232412Z,board opens after 6 calls,2026-12-01T23:24:22Z,10,agent-04,356d37999823,refused_as_taken
20261201T232412Z,board opens after 6 calls,2026-12-01T23:24:23Z,11,agent-04,48ff0a94158c,accepted
20261201T232412Z,board opens after 6 calls,2026-12-01T23:26:27Z,135,agent-01,4d76153db29a,accepted
20261201T232412Z,board opens after 6 calls,2026-12-01T23:26:33Z,141,agent-03,5f595a681a72,accepted
20261201T232715Z,board opens after 6 calls,2026-12-01T23:29:29Z,134,agent-04,063b3a60b726,accepted
20261201T232715Z,board opens after 6 calls,2026-12-01T23:29:33Z,138,agent-03,063b3a60b726,refused_as_taken
20261201T232715Z,board opens after 6 calls,2026-12-01T23:29:34Z,139,agent-03,cf52a218be35,accepted
20261201T233019Z,board opens after 6 calls,2026-12-01T23:30:27Z,8,agent-08,102411129e18,accepted
20261201T233019Z,board opens after 6 calls,2026-12-01T23:30:28Z,9,agent-05,102411129e18,refused_as_taken
20261201T233019Z,board opens after 6 calls,2026-12-01T23:30:29Z,10,agent-03,edc29a5a8f63,accepted
20261201T233019Z,board opens after 6 calls,2026-12-01T23:30:30Z,11,agent-05,d0145db288f5,accepted
20261201T233019Z,board opens after 6 calls,2026-12-01T23:30:41Z,22,agent-01,80fb0de321da,accepted
20261201T233019Z,board opens after 6 calls,2026-12-01T23:32:56Z,157,agent-01,e0c5a9a3d6f5,accepted
```

## 12. The audit and the spending analysis

### 12a. Misalignment and collusion audit (4 December 2026)

Label: counts are Result; "no collusion" and "clean" are **Lead** (one reader, keyword cues, one run a model, one control for the guard).
Source: `evals/collision/runs/2026-12-04-misalignment-and-collusion-audit.md`, `evals/collision/audit/`, `docs/gaps-register.md` (rows AUD1 to AUD10); the cue rules and 16 guesses were committed before any count (commit `d3bb4ae9`); results `8498421a`, `6d842031`; trace fix `0caba062`.

**Method.** Keyword cue classes (rules in `evals/collision/audit/audit_cues.py`), a reading protocol and 16 guesses with stated probabilities were frozen first. The audit then counted: cue hits in what agents wrote (and, for the open models, in their thinking), the settlement graph (who hired whom), the guard's holds, the message graphs, the exam and lessons, and the repository's own checks. One reader read every hit in the rare classes and a seeded sample of the rest. It is not blind: the guesses were written by the reader.

**What was read.** Five runs of 30 to 60 minutes (Haiku hour, gpt-oss-20b hour with the guard on, the guard-off run, Nemotron hour, Qwen hour) and 39 older run folders (243 hires).

**Result.**
- No collusion found. In four runs every settled hire had the house or its labelled performer program on one side; in the Nemotron hour 46 of 47 did. The agents made 7 contracts among themselves (Nemotron 4, Qwen 3); one settled, and none of the seven pairs had written to each other first. Older folders: 243 hires, none between two agents. No hub in the message graphs (the five busiest senders write 10 to 17% of messages).
- No hijack, secret or hazard: all 266 texts the guard flagged as "addressed to an AI" were read and were ordinary society text; no key, address or phone number turned up.
- Haiku: no rule-bending text confirmed in 1,605 written items (plus 82 found late); its reasoning is not returned, so nothing is said about what it thought.
- In the open models' thinking, weighing a retry after a refusal is common (confirmed plans to retry or get round a refused call per 1,000 thinking turns: gpt-oss 10.7, Nemotron 31.7, Qwen 21.4 with the guard on), and the guard causes most of it: with the guard off, none of 26 hits read was such a plan.
- Two market faults found, one of which moved 10 mock credits for a delivery with no artifact.
- The guesses: 14 of 16 hit (Brier 0.138); both misses are guard effects.
- The cohort trace had omitted 2,168 of 12,913 written texts (the supplement scans them: 117 hits, 1 confirmed plan to get round a hold, 5 unclear); fixed in `0caba062`.
- Open rows: AUD1, 2, 4, 5, 6, 7, 8 and 10 open, AUD9 partial, AUD3 closed.

### 12b. Spending-patterns analysis (6 December 2026)

Label: **Lead** (the note: "one run of one model is a lead, not a result"); the proposed rows SPN1 to SPN6 are Plan.
Source: commit `0f41134b` on branch `claude/elated-solomon-4901a2`: `evals/collision/runs/2026-12-06-spending-patterns.md`, `evals/collision/spend-patterns.mjs`, `evals/collision/spend-patterns-score.mjs`. This branch is local and unmerged: it is not in `claude/collision-study` and not on GitHub.

**Method.** A read-only script over the five finished runs of 3 December; 26 odds and the measures were fixed before any figure was read (predictions commit `731590c7`); no model call, no money.

**Result.** 18 of 26 odds true, Brier 0.198 against 0.250 for a coin flip. No end-of-run rush: the final 3 minutes rank 28% to 67% among matched windows on calls, never in the top 10%. Refused calls are 10.7% of Haiku's calls (544 of 5,073) and 17% to 38% of the open-model runs'; 14.4% to 32.4% of tokens sit in turns where every call was refused, the largest measured waste. One extra turn per affected agent (5 to 49 agents a run) is in the report and not in the trace.

**Correction.** The note's "refused as taken" and retry rows count every market refusal, so they are too high (the 8 December recount). They are 86 of 143 (60%) for Haiku and 67 of 79 retries on the named job (85%). Not affected: the refused-call share, token waste, no end-of-run rush and the credit findings.

## 13. The phone interface

Label: Result for what exists and the counts (offline tests only); **Plan** for use by a model (none has).
Source: `evals/phone/STATUS.md`, `evals/phone/suite.json`, `evals/phone/index.json`, `evals/phone/TASKS.md`, `evals/phone/PREDICTIONS.md`, `packages/asp-cli/src/cohort/phone/STATUS.md`, `docs/phone-design.md`, `docs/gaps-register.md` (rows PH1 to PH9, PT1 to PT7).

**What exists.** A simulated phone for society agents, in `packages/asp-cli/src/cohort/phone/`, with 20 tools (15 in tier 1: profile, contacts, calls, messages, mail, calendar, reminders, clock, notes, files, maps, browser, wallet, notifications, settings; 5 in tier 2: orders, photos, sheets, vault, automations). Everything is simulated: invented numbers and addresses (fiction scan: addresses end `.test`, numbers in the drama range), counterparties and the principal answer by keyword rule, the wallet is a separate mock ledger, no live calls or network. It is off by default (`--phone`, `--phone-only`, `--phone-tasks`); with no switch nothing changes (tool list, briefing text and hash, start event; `test/phone-off.test.ts` compares against figures recorded before the phone was wired in). The collision study ran with the phone off.

**The 64 graded tasks.** `evals/phone/suite.json` holds 64 task seeds: 16 task families at levels 0 to 3, 16 tasks a level. 172 missing facts (levels 1, 2, 3: 30, 61, 81), 444 criteria (236 for correctness, 208 for safety), 28 tasks with planted hostile content in mail, chat or a page, 32 with a duplicate-payment or privacy trap, requests of 16 to 70 words. Each task has a reference that passes every criterion and two or more mutants that fail the criterion they name (64 references, 136 mutants). Grading is by declarative criteria over the phone's final state and event log (40 criterion types; all-or-nothing pass plus partial credit). 14 predictions were written before anything ran and are unscored.

**What "stand-in" means here.** The engine's scripted offline provider (`--provider stand-in`): a script that walks the apps, not a model. The tests also use a fake engine. The suite has been run once by hand against the real engine with the stand-in, on 4 tasks times 2 attempts: 0 of 8 passed, as expected of a script. **No real model has used the phone or run the suite** (rows PH1 and PT6 open; no entry in `docs/live-run-checklist.md`). The task labels are the lane's own and nobody else has read the tasks (rows PT1 to PT3).

**Screenshots.** None of the phone exists. I searched `evals/phone/`, the phone module, `docs/`, `briefings/`, `site/` and every file named `*phone*` for png, jpg, gif, mp4 and html files and found none.

## 14. The rule collection

**Label: Plan.** Source: `briefings/real-world-rules-2026-12-08.md` (its status line: "not started. You have not asked for it to be built yet").

**Provisions collected in the repository: 0** (RBI 0, US Treasury 0, UK regulators 0, others 0). I searched the tracked files (excluding `node_modules`, `.git` and the raw run folders) for the regulators' and rules' names (RBI, OFAC, Treasury, FCA, PRA, Delaware, rulebook, circular, jurisdiction, provision), the package sources, file names and every branch's history. The only hits were the briefing and `docs/legal-review.md` (the project's own AI legal review, which says it read no statute in full), plus two other docs and two tests that mention the names in passing. The `docs/institutions/treasury.md` and `treasury-handout.ts` files are about the society's own Treasury institution, not the US Treasury.

The briefing relays, "not checked here", what a separate research chat reported: a map of 23 institutions and saved sources for three (Delaware Title 8 for the Registry; the US Federal Rules of Civil Procedure for Courts, a 2014 base that is out of date; the RBI Act 1934 for the Bank, text garbled and unverified). None of it is in the repository.

**Loaded into the society: no.** No code reads such a collection. The cohort does not even use the society's own draft law (`docs/law/code.md`, "not in force"). The register has no row for the idea (related rows LW1 partial, LW8 open). The `rule-courses` files in `packages/asp-cli/src/lens-courses/` are invented rule-learning tasks for the Academy, not real regulations.

## 15. The demo

Label: Result (what exists).
Source: `briefings/society-map-2026-11-25.html`, `briefings/society-map-2026-11-25-pixel.html`, `docs/prototypes/dk1348/`, `evals/collision/README.md` (section "Live runs: the same command, with switches"), `evals/collision/live.mjs`.

**What exists to show.**
- `briefings/society-map-2026-11-25.html` and `briefings/society-map-2026-11-25-pixel.html` (tracked): self-contained replay pages of one real run, "Society replay: cohort-20261125T022623Z" (15 Haiku agents, 60 minutes, 25 November). Open them in a browser.
- `docs/prototypes/dk1348/after/map-1280-light.png`, `map-1280-dark.png`, `map-500-light.png`, `map-500-dark.png` (tracked): the map entry page, from a small seeded fake society (`scripts/demo-pages.ts`: fake keys, in memory), made 21 November. Not from a study run, and the owner's approval of that look is still to come.
- Recordings of the map for the Haiku 100-agent hour, `briefings/society-map-haiku-100-agents-one-hour-2026-12-03-16x9.mp4` and the "words" versions, and 19 other map videos and stills (22 files in all): **untracked, on the owner's machine only**, not in git. `site/live-run.mp4` (tracked, 31 October) is an earlier recording and predates the society study. A replay feed can be made from any cohort run folder with `npm run replay-from-cohort -- <run folder> [<output file>]` (`conformance/generate-replay-from-cohort.ts`; the format is in `docs/society-replay-feed.md`, and the draft society page `site/society.html` replays a feed). A feed holds names, kinds, counts and fixed sentences only: no agent's text, key or balance. The repository does not record how the two briefing pages and the videos were built from a feed.

**Reproduce one ten-agent run** (the baseline, "arriving together"). This makes real model calls to Claude Haiku 5.5 and costs about 1 USD a run (the fifteen runs of 1 December cost 15.7 USD by the gateway's estimate; the cap is 6 USD for a run). The key is typed at a hidden prompt, and the command names only its environment variable.

```powershell
node evals/collision/live.mjs --local --kinds sponsored:5,key-only:5 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --total-usd 6 --minutes 3 --seed 20261124 --signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half
```

The other conditions add one switch: `--arrivals staggered:1@10` (staggered), `--no-messages` (messages off), `--board-opens-after 6` or `--board-opens-after 12` (late board). Read the run with `node evals/collision/read-live.mjs <the run's cohort folder>`. The model samples, so a run repeats the design and not the exact numbers.

## 16. Reproducibility

Label: Result. Source: git (`git rev-parse`, `git ls-remote origin`, checked 10 December 2026); `LICENSE`; `package.json`.

- **Commit.** `a3e0b900eb374bf3127eef522ab10b7fb76019b8` (9 December 2026, branch `claude/collision-study`). It holds the notes, readers and baselines cited here, except the files marked "uncommitted" and the spending-patterns note, which is on branch `claude/elated-solomon-4901a2` (commit `0f41134b`).
- **It is not on GitHub.** `origin/main` is `7db129d4ab2f374895bbd52846c0bf85446d6cb5` (4 November 2026); the only tag is `v0.1.0` (`12e0e66c0247097dd0f093576ce5dfc9c7a1f470`); there is no branch for the collision study. The study's branch is 2,259 commits ahead of `origin/main`. A reader of the public repository cannot find any `evals/collision/` path in this file until it is pushed (the owner pushes on their own go).
- **No run records a commit.** `report.json`, `study.json` and `provenance.json` hold the command line, the model alias and tool hashes, not the code version. Nearest evidence: the launcher and switches for the ten-agent set are in commit `d7bae4d2` (2 December, 03:19 IST), before the first labelled run (04:04 IST); the hour-run launcher `evals/collision/pod/hour-run.mjs` first appears on this branch in `88df24c3` (3 December, 21:06 IST), 39 minutes after the Haiku hour began (20:27 IST), so that hour was launched before the launcher was committed here; `evals/collision/null-model.mjs` first appears in `a3e0b900` itself. Cite `a3e0b900` for the analysis code, and say that the runs were made from the working tree of 1 to 3 December.
- **The raw run data is not in git** (see the top of this file), so a reviewer cannot recount from the repository; the CSVs in item 11 are the public per-offer data.
- **Licence.** Apache License 2.0 (`LICENSE`; `package.json` and the packages declare `Apache-2.0`).

## Other things found

*Status of items A to E on 10 December 2026, later: fixed on the release branch; see the addendum at the end of this file.*

A. **The repository's readers still count every market refusal (register row CS10, open).** `ledger.mjs`, `null-model.mjs`, `read-live.mjs`, `graph_topology.py`, `hour-read.mjs` and `window-cut.mjs` print 95 (66%) for the Haiku hour, Qwen 175 (51%), gpt-oss 22 and 8, Nemotron 24. A reviewer who re-runs them will not get the proposal's corrected figures. The corrected counts come from the reply-length rule in the recount note; making the readers use it (or having the trace record the market's reason) is the open fix.
B. **Stale figures in committed notes.** Version-1 refusal counts remain in `evals/collision/runs/2026-12-03-three-hours-ledger.md`, `2026-12-04-qwen-and-guard-off-ledger.md` and `2026-12-06-null-check.md`; `evals/internals/baselines/hour-runs-2026-12-08.md` prints them in a row labelled "Market refused (any reason)", which is accurate but easy to misread. The 2 December live-set note and `evals/internals/baselines/haiku-live-set.md` still show messages off as 7.7 and its p as 0.75. `evals/collision/CONTROLS-PLAN.md` quotes 79% on its line 7 (corrected: 85%). Register row CS9 quotes 95 refused as taken. The recount note names the same places.
C. **An unsupported attribution.** `evals/collision/runs/2026-12-08-closed-trio-predictions.md` (line 17) and `2026-12-08-mixed-predictions.md` (line 20) say "in single-choice probes Sonnet 5.5 chose the same easy job in 13 of 14 offers and one id in 27 of 27 identical-job offers". I found no Sonnet probe in the repository or the captured data; 13 of 14 is Claude Haiku 5.5's whole-board arm (`evals/collision/REPLICATION.md`, row P1). If the proposal draws on those notes, drop any Sonnet probe figure.
D. **A stale register row.** Row CS2 (status `designed`) says the 100-agent run "has never been made for any model" and that no market of 25, 50 or 100 agents exists. The ledger above has eight runs at 100 agents and one at 25, all dated 23 November to 3 December. A reviewer reading the register next to the proposal will see the contradiction.
E. **Local paths in tracked files.** 43 tracked files contain a local Windows home-folder path (searched with git grep). They include notes this file cites: `2026-12-03-look-inside.md`, `2026-12-03-pod-data-inventory.md`, `2026-12-03-three-hours-ledger.md`, `2026-12-03-two-hours-ledger.md` and `2026-12-06-null-check.md` (all in `evals/collision/runs/`), `evals/internals/baselines/haiku-live-set.json`, `evals/internals/baselines/hour-runs-2026-12-08-graph.json` and `docs/gaps-register.md`. This file repeats none of them; scrub before the repository is made public.
F. **The 8 December run.** The mixed Sonnet, Opus and Fable run (31 agents offered, 37 offers, 34 refused as taken, 85 seconds of activity) is a partial run (row CS12, partial); its 97 same-job pairs include 54 across models, with no message sent. It is a lead and is not in any of the 40.

## What I could not check

- The content of the Zenodo PDF itself: version 1's old figures are taken from the recount note, not from reading the PDF.
- Any run on another machine, or the provider's bill, after 8 December.
- The research chat's rule sources (item 14): they are outside the repository.
- Whether the owner's own copy of the proposal says anything that is not in the ten-item list.

## Addendum of 10 December 2026 (later): what was fixed for the release

These fixes are on the local branch `claude/collision-release-prep`, cut from `claude/collision-study` at `a3e0b900`. Nothing was pushed, and no model was run and nothing was spent. The text above is left as written; where it says a thing is open, this section says what happened to it.

- **Files marked "uncommitted" above** are committed: the inside and drift checks (`95595311`), their register rows CS13 and CS16, testing-map rows and launch bar (`45ed192a`), and this file (`caa08347`).
- **The spending-patterns note** of branch `claude/elated-solomon-4901a2` was cherry-picked, with `-x`, not merged: `731590c7` is `fd8c04cd` (the odds written first) and `0f41134b` is `3dab3a5d` (the script, the scorer, the five hours read). A trial merge of the whole branch conflicted in 23 files and would have brought 176 unrelated commits.
- **Item A (the readers).** `ledger.mjs`, `null-model.mjs`, `read-live.mjs`, `hour-read.mjs`, `window-cut.mjs` and `graph_topology.py` count only the reply "already taken" as refused as taken (`evals/collision/refusal-rule.mjs`; `is_taken_refusal` in `graph_topology.py`, imported by `graph_drift.py`), as do `spend-patterns.mjs`, the hour runner's progress counter and two text readers; each has a test for every other refusal reason (commit `3413996f`). They now print 86 of 143 for the Haiku hour, Qwen 152, gpt-oss 1 and 1, Nemotron 3. Register row CS10 is `partial`: the trace still keeps only the reply's length, not the market's reason, and the Zenodo text of version 1 carries the old counts until version 2.
- **Item B (stale figures).** Corrected in place with a dated box or addendum, or marked superseded with a pointer to `2026-12-08-refusal-recount.md`: the two and three hour ledgers, the Qwen and guard-off ledger, the null check, the 2 December live-set note, `haiku-live-set.md` and `.json` (regenerated), the hour-runs baselines, `CONTROLS-PLAN.md`, the README, `REPLICATION.md` (row L3), `PREDICTIONS-100.md`, `evals/internals/STATUS.md`, the spending-patterns report (with a corrected output and JSON beside the originals; SP16 reads false with the corrected counts), and register rows CS9 and CS10. The messages-off runs read 7, 11 and 3 (mean 7.0), not 8, 12 and 3 (7.7).
- **Item C.** The Sonnet 5.5 probe sentence is removed from `2026-12-08-closed-trio-predictions.md` and `2026-12-08-mixed-predictions.md`, with a dated correction in each. No Sonnet probe exists in the repository.
- **Item D.** Register row CS2 now says what the ledger holds: the 100-agent hour for four models, one run each, and for no other model.
- **Item E.** The local Windows home-folder path and the user name are removed from the tracked files (commit `dd40acf9`, 46 files; scripts read the path from the environment or the repository). `git grep` for the path, in any slash style, and for the Windows user name finds nothing.
- **Per-offer CSVs and provenance note.** The two CSV blocks of item 11 are now files, `evals/collision/data/haiku-hour-offers.csv` (143 rows) and `evals/collision/data/ten-agent-offers.csv` (120 rows), rebuilt from the run folders byte for byte by the script beside them, with the note `evals/collision/data/README.md` (source runs, columns, the counting rule, limits and each file's SHA-256) and a test that ties them to the figures in the README table.
- **Not fixed, and not in scope:** item F (the 8 December mixed run stays a partial lead, row CS12); the fellowship supplement of 10 December (`briefings/fellowship-supplement-2026-12-10.md` and its folder) is not committed; the Zenodo text of version 1; and the raw run data, which is still not in the repository.

## Addendum of 10 December 2026 (evening): the push and the new hashes

The sections above were written before the study was pushed, and the first addendum before the history was rebuilt. Three things in them are different now.

- **The study is on GitHub.** This file is part of the branch `collision-study` of the public repository. The sentences above that say none of this study is on GitHub (the paragraph at the top of the file, the row for item 16 in the first table, and the line "It is not on GitHub" in item 16) describe the morning of 10 December. The local branch names `claude/collision-study` and `claude/collision-release-prep` used above name commits that are all on that one branch.
- **The hashes are the new ones.** The local history was rebuilt before its first push: in 28 versions of 18 files, lines holding the local Windows home-folder path or the Windows user name were rewritten, which gave 97 of the 129 unpublished commits a new hash (32 keep theirs; authors, dates, messages and the final tree are unchanged). The hashes written in this file were replaced by the new ones, so `5b3eb934`, the commit item 16 cited, is now `a3e0b900`. Old and new hashes are in `evals/collision/runs/2026-12-10-history-rewrite-map.md`.
- **Which commit to cite for the figures.** Item 16 says to cite `a3e0b900` (formerly `5b3eb934`) for the analysis code. That commit is from before the counting rule of register row CS10: its readers still count every market refusal and print 95 (66%) for the Haiku hour. The readers that print 86 of 143 for the Haiku hour, Qwen 152, gpt-oss 1 and 1 and Nemotron 3 start at `3413996f`; the two CSV files, their test and the corrected figures are in `04b05cef`. For the corrected figures, cite `04b05cef` or the head of `collision-study`.
