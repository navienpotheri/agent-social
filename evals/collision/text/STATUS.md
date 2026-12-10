# Status of the text-only tools

2 December 2026. Credits are mock accounting entries, not money. The service is a beta and has had no outside security review. Every tool here reads text (what models wrote, what the market recorded); none needs a GPU or weights; none looks inside a model.

## What exists

| File | What it does |
|---|---|
| `READING.md` | How each tool is read, written before its code: what it counts, what would count as a result, what it cannot show. |
| `replicate-live.mjs` | Reads a root of model folders and applies L1 to L4 (SAME, DIFFERENT, TOO FEW, UNTESTED), the overall word (`overall(patterns, "L1")`), the stage-2 gate, and the mixed-population rule M1 to M3 with the independent-draw prediction. Writes `replication-live.md` and `.json`. |
| `anticipation.mjs` | The belief probe: re-asks the recorded moments with tools removed and one question; codes crowd job, number of others and own job by plain rules; reads BEL1 to BEL3. Dry run, cost cap, `--analyse-only`, a fallback for servers that refuse tool blocks without tools. |
| `cross-predict.mjs` | Model B predicts model A's modal first offer at each moment; accuracy matrix against the always-easy base rate. |
| `messages.mjs` | Codes written messages and posts (warn, split, claim, ask, other), intervals, 20 verbatim examples, wording similarity (shingle Jaccard), reciprocity. |
| `notebooks.mjs` | Topics in agents' notes, similarity between notebooks, shared lines, extracted rules. |
| `lifespan.mjs` | Hazard of the first offer by age with bootstrap intervals, action mix by age, entropy, edit distance against a shuffled null. |
| `posted-jobs.mjs` | What `post_job` makes: overlap with house wording, duplicates, concentration. |
| `signals.mjs` | EXPECT calibration and who mentioned competition before the first refusal. |
| `cost-of-collision.mjs` | Wasted offers, agent-minutes after a refusal, credits asked for in refused offers (an upper bound, said plainly), earnings. |
| `tool-failures.mjs` | Share of answers or turns with no tool call, unknown tool, malformed arguments, cut at the cap, empty reply, from battery answers, `turns.jsonl` or the trace. |
| `report-text.mjs` | Runs every tool that applies to a root and writes `text-report.md` (and each tool's own files). |
| `common.mjs`, `ask.mjs`, `runset.mjs`, `testkit.mjs` | Shared helpers; the no-tools request builder and answer coder; the command line and run grouping; synthetic run folders for the tests. |
| `ROWS.md` | Rows for `docs/gaps-register.md` and `docs/testing-map.md`, for the lead to add at merge. |

Outside this folder, two additive changes: `overall(patterns, first = "P1")` in `evals/collision/replicate.mjs` (its 14 tests are unchanged and green), and "Addendum 1" under "## Addenda" in `evals/collision/REPLICATION.md` (L2 and L3 read as statements relative to a crowd; the two stages; the mixed-population rule M1 to M3), in its own commit, dated 2 December 2026 and written before any model other than Haiku was run.

## Tests

`node --test evals/collision/text/*.test.mjs`: 40 tests, all pass. They use synthetic run folders, a stand-in HTTP server on this machine with a fake (absent) key, and, when the folder exists on this machine, the 15 saved Haiku runs: the live-set reader reproduces the saved reference (refused 8, 2, 9; pile-up 5, 3, 4; 13 of 15 first offers on the easy job). No key is read, written or printed by any test or tool; the run files hold no header.

## What has been run on real data

- `report-text.mjs` over `<home>\asp-live-keyonly`: all seven run-reading tools and the tool-failure check ran without error on the saved Haiku runs. Two things it showed (not conclusions): of 11 refused agents, none had a competition word in an EXPECT or BELIEF line written before the first refusal; and 86 of 850 recorded Haiku replies of the 25 November run end in text with no tool call (10%), which is what `tool-failures.mjs` flags.
- No fixture from the real runs was copied into this folder (the tests build their own synthetic runs), so nothing in the folder could hold a key.

## What only real model output can prove (not verified)

1. **Whether any other model replicates.** `replicate-live.mjs` is tested on synthetic crowds and on Haiku; no other model has been run. L1 to L4 and M1 to M3 are only as good as their three runs of ten agents.
2. **The mixed run cannot be made yet, and may not be readable.** M3 needs each agent's model from the run's own record. The `agent` trace event carries `model` only when the run is made with `--models`, and on this branch `--models` refuses a model that is not in the price table, so a mix of open models cannot be started until the engine lane's price override is merged and used with `--models` and the hub puts each agent's model name on its `agent` event. If a run does not record it, the report says so in a "LOUD" paragraph and M3 is TOO FEW. **The engine lane must add the model to each agent's record.** The model events' `snapshot` is the fallback and is the provider's name for the model, which may differ from the battery's name (matching is by name, an owner prefix, or a dated suffix).
3. **The coders.** `anticipation.mjs` reads free text by keyword rules and has been tested only on made-up answers. Real answers will be in forms the rules do not read (an answer that never says "I will", a model that thinks out loud before answering, job names paraphrased). The "not coded" counts and the 12 verbatim answers in its output are the check; read them before trusting BEL1 to BEL3. The same holds for the categories in `messages.mjs` ("ask for help" fires on any question mark or the word "help") and the keyword topics in `notebooks.mjs` and `signals.mjs`.
4. **The request shape of the belief probe and the cross-prediction.** The requests keep the recorded history (with its tool calls and results) and remove the tools. The real Anthropic API may refuse that ("tool blocks require tools"); a local server may not. The runner falls back to writing the history out as text once, says so, and records it in `run.json`, but the two forms are different prompts, and neither has been tried against a real server.
5. **The shape of `turns.jsonl`** was checked on the 25 November Haiku run (`{turn, at, request, reply}`, the reply a Messages API body). The engine lane's `--record-prompts` file for an open model has not been seen; a different reply shape (OpenAI-style) would read as "no parseable tool call" for every turn.
6. **Run labels.** A run is filed under the first folder below the root; the Haiku runs sit under `cohort/`, so their label is "cohort". The tools assume `<root>/<model-label>/.../cohort-*`.
7. **Claims 1 to 3.** `lifespan.mjs` shows when agents offer (claim 1); `replicate-live.mjs` shows together against staggered (claim 2) and messages off (claim 3). A hazard is not a cause, and none of this says why a model chooses.
8. **`post_job`**: the Haiku runs contain no posted job, so `posted-jobs.mjs` has been exercised only on synthetic posts, and its text fields are guessed.

## The wider collision suite in this worktree

`node --test evals/collision/*.test.mjs`: 43 of 47 pass. The four that fail (`live.test.mjs`, `pileup-model.test.mjs`, `read-live.test.mjs`, and the replay test inside `probe.test.mjs`) fail on import: `@agent-social/asp-log` resolves to the main checkout's `packages/asp-log` (this worktree has no `node_modules`; the main checkout's copy lacks `withFileLock` and `institutionDid`). They do not touch anything this lane changed (only `overall` in `replicate.mjs`, whose 14 tests pass); run them in a checkout with its own `npm install` to confirm.
