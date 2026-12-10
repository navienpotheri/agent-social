# The per-offer data of the collision study, and where it comes from

Two CSV files hold one row for every offer an agent made in the Haiku one-hour run and in the fifteen ten-agent runs. They are the public per-offer data: the raw run folders are **not** in this repository (git ignores `evals/collision/results/` and `evals/collision/pod/results/`), so a reader who wants to recount an offer count starts here. Credits in these runs are mock accounting entries, not money.

| File | Rows | SHA-256 |
|---|---|---|
| `haiku-hour-offers.csv` | 143 rows (and a header line) | `ccab15a6cf68eb75542afe47b21386f777797018303406b7cdeeaaec22181f28` |
| `ten-agent-offers.csv` | 120 rows (and a header line) | `3cd63de09c33532255e1438c39443bbf3a9eb67fb50153bf154a3fb5b7a6ab01` |

## Where each file comes from

| File | Run | Model and setting | Source |
|---|---|---|---|
| `haiku-hour-offers.csv` | run `20261203T145757Z`, started 3 December 2026 | Claude Haiku 5.5, 100 agents, one hour, all starting together, mock credits | `trace.jsonl` of the run folder `cohort-20261203T145757Z` |
| `ten-agent-offers.csv` | the fifteen runs `20261201T223442Z` to `20261201T233019Z`, 1 December 2026 | Claude Haiku 5.5, 10 agents (5 sponsored, 5 key-only), 3 minutes each, mock credits; five conditions, three runs each | `trace.jsonl` of the fifteen run folders `cohort-<id>`; the set is described in `../runs/2026-12-02-live-set.md` |

One row is one call of the tool `offer_on_job` in a run's trace. Nothing else of a run is written to these files: no message, no reply text, no prompt, no board, no key, no address and no path.

## Columns

| Column | Meaning |
|---|---|
| `run_id` | (ten-agent file only) the run's id, the part of the folder name after `cohort-` |
| `condition` | (ten-agent file only) `together`, `staggered`, `messages off`, `board opens after 12 calls` or `board opens after 6 calls` |
| `timestamp_utc` | when the call was made, to the second, UTC |
| `seconds_from_start` | seconds from the first event of that run's trace to the call |
| `agent_id` | the agent's label in that run (`agent-57`), not an identity |
| `job_id` | the first 12 hexadecimal characters of the job's id; it names one job within a run (the build stops if two jobs of a run share the 12) |
| `outcome` | `accepted` (the call succeeded), `refused_as_taken` (refused with the reply "already taken") or `other` (every other refusal or failure: a certificate needed, a wrong job id, the agent's own job, and so on) |

## The counting rule

`refused_as_taken` follows register row CS10 (`../refusal-rule.mjs`): a market refusal whose reply was 120, 271, 429 or 430 characters long, because the trace keeps only the length of the reply and these four are the lengths of "already taken". Version 1 of the paper (Zenodo, DOI 10.5281/zenodo.24895524) counted every market refusal, which gave 95 (66%) for the Haiku hour; this file gives 86 of 143 (60%). The recount and its method are in `../runs/2026-12-08-refusal-recount.md`.

## What the files show

| | Offers | Refused as taken, run by run |
|---|---|---|
| Haiku hour | 143 (47 accepted, 86 refused as taken, 10 other), from 34 of the 100 agents, on 48 jobs | one run |
| Ten agents, together | 17, 6, 17 | 8, 2, 9 |
| Ten agents, staggered | 2, 5, 5 | 0, 0, 0 |
| Ten agents, messages off | 18, 25, 8 | 7, 11, 3 |
| Ten agents, board opens after 12 calls | 1, 1, 1 | 0, 0, 0 |
| Ten agents, board opens after 6 calls | 5, 3, 6 | 1, 1, 1 |

The last column is the table in `../README.md`. In total the ten-agent file has 75 accepted, 43 refused as taken and 2 other.

## Limits

- Derived data, one step removed from the runs. The files can be rebuilt only by someone who holds the run folders; the script `build-offers-csv.py` shows exactly how (`python build-offers-csv.py <out-folder> <folder holding the run folders>`). The rebuild on 10 December 2026 gave these two files byte for byte.
- One run for the hour and three for each ten-agent condition, on one model and one board: they show a mechanism, not a rate.
- The ten-agent runs are three minutes long and the hour run has 34 offering agents out of 100; neither says anything about other models. The other models' hours (gpt-oss, Nemotron, Qwen) are not in these files.
- The `outcome` is read from the trace's own fields, and for "already taken" from the reply's length, not from the market's reason.

## Checks

`node --test evals/collision/offers-csv.test.mjs` checks the row counts, the figures above, the shape of every field, that the script and the readers use the same four reply lengths, and that this note holds each file's SHA-256.
