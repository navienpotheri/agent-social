# What the other branches hold that the offer pile-up study could take

Written 2 December 2026 from a read-only survey of the newer local branches by a subagent. **Nothing was checked out, edited or committed, and no test was run**, so no "passes" below is known. Credits are mock accounting entries, not money. The survey of the **older** branches (those not dated 24 November or later) was still running when this was written; its result is added at the end when it arrives. Anything marked "take" is a candidate, not a decision: the owner and the lead decide, and every merge is checked against `AGENTS.md` and the generated-file rules.

Branch codes: **M** claude/vigorous-meninsky-38ca32; **L** claude/map-and-levers-29d221; **F** claude/open-forum; **S** merge-staging (the same commit as claude/ci-fix-0930); **LR** claude/launch-rows-c92df2; **H** staging-held. M, L, F and S form one chain, each holding the one before; LR and H branch off it. "M+" means all six; "L+" means L, F, S and H.

## Already in the collision study

- claude/merge-staging: a duplicate (every parent is inside, no file missing). Skipped.
- society2-merge-attempt: inside, except `packages/asp-cli/src/cohort/token-economy.ts` and its test, an old cost reader that `token-use.ts` replaced. Skipped.
- M: not inside; 113 commits past the study's base c501165a. L: M plus 56. F: L plus 7 merge and launch-bar commits, nothing new. S: F plus two CI repairs, the fullest society line. LR: M plus 40 launch commits. H: S's society code up to "gate 30" plus 13 launch commits, **marked not to be pushed** until the owner updates the server.
- No other local branch is dated 24 November or later. Duplicates skipped: `docs/open-model-cohort.md`, `evals/gateway-open-model.mjs`, the `evals/` suite.

## Read first: the later branches change what the model sees

The study's replay needs the base's tool list and briefing hash. Since c501165a, M and later change: tool results cut at **6,000** characters, not 2,000 (1173b3ad; the study's `maxResultChars` switch can pin it); refusal wording ("Next:" steps, "That job was taken; N jobs are open to you"); a shorter inbox; folded repeat reads (`--no-fold`); a trimmed tool list (`--no-trim`); a long introduction, on by default (`--short-intro` turns it off); a rotating "something you have not tried" line; a third cache mark (Anthropic style, unverified on vLLM or SGLang); and caps of 600,000 tokens and 400 turns where the base has 200,000 and 60. **Take pieces, or switch these off, and write down which.** A whole-file merge breaks comparison with the Haiku baseline.

## 1. Running models and orchestration

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| F (also L, S, LR, H; not M) | `docs/open-model-society-run.md` | The owner's steps to serve Inkling-2-Mini with SGLang on a rented GPU and run a 15-agent, 60-minute cohort at it | running models; docs | Docs; the author never ran its flags; the study's `REPLICATION-RUNBOOK.md` already points to it | **Take this copy**: M's copy tells the owner to bind the server to 0.0.0.0 (open, no password); fixed in c83bb47a. Whole-society command, not the 10-agent baseline |
| M+ | `packages/asp-cli/src/cohort/smoke-endpoint.ts`; tests `cohort-smoke-endpoint.test.ts`, `cohort-record-prompts.test.ts` | Checks a model server with one request; `--reply-tokens` sets the reply cap; `--record-prompts` stores each prompt sent | running models; orchestration | Stand-in tests. The engine lane already holds a byte-identical `smoke-endpoint.ts` | Duplicate: do not take. Compare `--record-prompts` with the engine lane's |
| bf86199c: L+; 52a85f23, 403e5c4e: M+ | `packages/asp-package/src/cohort/life.ts`, `packages/asp-package/test/cohort-life.test.ts`; `packages/asp-cli/src/cohort/run.ts`, `cohort-runid.test.ts`; flags `--token-cap`, `--max-turns` | Fix the wake limit (100 agents woke 90 a minute against a limit of 10); give a taken run name a suffix; replace fixed caps with flags | orchestration at 25 to 100 agents | Tests; the wake fix is not in M or LR | The wake commit also changes which events wake a waiting agent. 403e5c4e is bundled with the intro change: port only the flags |

## 2. Looking inside

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| M+ | `evals/activations/replay.py`, `test_replay.py` (c194f9b4) | A skeleton that rebuilds each recorded turn's prompt, runs it through hook adapters with a per-module call counter, and labels turns from the trace (tool, refusal rule, card read) | looking inside | 184 and 91 lines; the Python test is outside `npm test`; `--selftest` exits 2; `analyze.py` not written; no collision or retry labels | The capture lane has its own harness: give it the labels and the counter, not a copy. Needs recorded prompts |

## 3. Reading choices, agent state and the market

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| L+ | `packages/asp-cli/src/cohort/map-{cmd,data,render,serve,page,text,headline}.ts`, `map-client.js`; `cohort-map.test.ts`; `docs/society-map-run.md` | `asp society cohort map <run-dir>` draws a run as an isometric pixel city; `--serve` follows a live run on 127.0.0.1 | reading the market | Tests. The real 25 November run was drawn; the owner has not read it; serve is partial | About 1,700 lines. Reads `trace.jsonl` and `society/log/log.ndjson`; not tried on c501165a folders. `--messages` shows agent text |
| M+ | `packages/asp-cli/src/cohort/closure.ts`; `cohort-closure.test.ts` | `asp society cohort closure` prints MET / NOT MET rows, including offers refused for a taken job (ENG77), repeated refusals (ENG78), who offered first and what the loser did next (ENG87) | reading the market | Tests; used on the 24 and 25 November Haiku runs | A second reader beside `evals/collision/read-live.mjs`; its thresholds are the society's |
| M+; `rates.ts` L+ | `packages/asp-cli/src/cohort/{first-earnings,token-use,rates,seen}.ts`; tests `cohort-{first-earnings,tokens,seen}.test.ts` | Per agent: time and turn to first credit, job, message, card; tokens and cost per agent-hour (runs of 10 minutes or more); a trace event for each labelled line shown | reading agent state | Stand-in tests only | None counts the first offer: add that milestone. `seen.ts` finds only lines these features add |

## 4. Causal tests and market mechanisms

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| L+ | `packages/asp-cli/src/cohort/levers.ts`, `cohort-job-levers.test.ts`, `docs/eng135-job-levers.md` | Four flags, off by default: `--house-job-limit n`, `--project-prize`, `--request-jobs`, `--assigned-certificates` | causal tests (fewer jobs on the board) | Scripted-agent tests; no real-model run (UC-2405) | Built to make agents post jobs; only the first bears on crowding |
| L+ | `docs/experiment-menu.md` | Eight pre-registered studies (ENG136 to ENG143), including context position and padding, and scarcity and stress | causal tests; docs | Design only; position and padding are not built | The rules are the society's, not the study's |
| M+; `refusals.ts` L, F, S | `packages/asp-package/src/cohort/refusals.ts`, `packages/asp-cli/src/cohort/tools.ts` (66c77bd3); tests `cohort-refusals`, `cohort-refusal-lines` | The later refusal wording | causal tests (an arm for the retry moments) | Tests. Haiku 25 November run: 4 of 47 offers refused for a taken job, against 11 of 37 on 24 November (different runs; confounded) | On by default, so later runs differ in more than wording |
| M+ | `packages/asp-cli/src/cohort/{card-effect,regression,regression-run}.ts`, `docs/regression-measurement.md` | Control, length-matched placebo and treatment arms with bootstrap intervals, a cost line, a dollar cap and a minimum detectable difference | causal tests | Tests. Run on Haiku 25 November; its own pre-registered rule was not met (`docs/learning-gain-study.md`) | Tied to Academy courses: take the design only. The battery's `peer-warns` arm has no length-matched neutral arm |

## 5. Agent components and evaluation harnesses

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| LR, H | `packages/asp-package/src/drift-service.ts`, `hook-outbound.test.ts`, `breach-e2e.test.ts`, `private-memory-gateway.test.ts` | A drift scheduler on a timer; hooks run the outbound scan on every allowed call; a scripted breach test; a gateway fix for private-memory scopes | none for the pile-up | Tests; not merged elsewhere | Needs a running service |
| L, F, S (some also M, LR, H) | `packages/asp-cli/src/cohort/{helpers,orgs,groups,desert,plans,house-lessons}.ts`; `lens-courses/` additions | Society mechanisms (helper agents, organisation ledger, groups, desert crossing, plan invites, house-written lesson cards) and Academy course machinery | none for the pile-up | Stand-in tests; no real-model run | Skip. Organisations are a simulation ledger only |

No new containment benchmark, MCP or skill code exists on these branches beyond what the study already holds.

## 6. Research notes, designs and data

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| M+ | `docs/society-models-run.md` sections 57 to 61; `docs/gaps-register.md` rows ENG77, ENG78, ENG87 | The society lane's diagnosis of the run the study replays (37 offers, 11 refused), its fixes, and the open-model plan (stages S0 to S5) | reading the market; docs | Notes; Haiku numbers only | The causes are the society lane's reading, not the study's |
| M+ | `docs/lenses/*.md`, `packages/asp-cli/src/cohort/paper-{cards,deep-1,deep-2,deep-3,report}.ts` | 25 of 26 Academy courses carry paper-card parts; 42 candidate papers, including Diagon (a labour-market testbed) and Agent Drift | docs (related work) | Notes | The course code is no use; the candidate list is |
| M+ | `docs/{society-depth-and-organizations,organisation-design-questions,organisation-record-spec,super-agent,house-agents,events-first-season,live-hire-run,probe-specs}.md` | Society designs | docs | Designs; headers only were read, and none names herd, crowd, collision or correlated choice | Low relevance |
| M+ | `packages/asp-cli/src/cohort/provider.ts` | Hardened stand-in agents allow offline dry runs | running models (dry runs) | Tests. No raw run folder (`trace.jsonl`) is committed on any branch | None found |

## Strong candidates to take first

1. `docs/open-model-society-run.md` from F: docs only; the study's runbook already points to it.
2. `docs/society-models-run.md` sections 57 to 61 and the register rows: a cross-check of the replayed run.
3. Three small fixes: the wake limit (matters at 100 agents), the run-folder suffix (two runs in one second), the cap flags (decide 200,000 or 600,000 tokens).
4. `asp society cohort map` (from L): watch a replay or live run; reader only.
5. `labels_from_trace` and the call counter from `replay.py`: give them to the capture lane.
6. The length-matched placebo design (`card-effect.ts`, `regression.ts`): the battery's added-message arms lack one.
7. `--house-job-limit` (`levers.ts`): a live arm with a smaller board.
8. `closure.ts`: a second reader of live runs.
9. `first-earnings.ts`, `token-use.ts`: age at first offer (add that milestone); cost per agent-hour.
10. S as a "later society" arm: does the crowd survive the owner's own fixes? Record the defaults first.

## Looks useful but unfinished or unsafe

- The model-visible defaults above: whole-file merges break comparison with the Haiku baseline.
- LR and H hold three security commits (12991a26, 4a498f98, 77e94195) that disclose an unpatched hole in the live service: **do not copy or publish them**. H is marked held.
- M's runbook copy binds the server to 0.0.0.0.
- The runbook is untested and whole-society; `replay.py` is a skeleton.
- Levers, helpers and organisations have stand-in tests only; the owner has not read the map.
- The CI repairs (f77b628d, 3a3089e0) rely on S's wording; take them only with S.

## Not verified

No tests were run; CI after 30 November is unknown. Not checked: whether the map reads c501165a run folders; whether the 25 November run folders exist outside git; whether the small fixes apply cleanly; whether vLLM or SGLang accept the cache mark or report token usage the 200,000-token guard can read; whether the engine lane's `--record-prompts` matches M's beyond the parts compared. Older unmerged branches outside the date brief were not surveyed in this pass (for example claude/worker-society-1112-1030, claude/great-vaughan-976ce6, claude/confident-sinoussi-e1e4d2); the second survey covers them.

## Older branches

*(The second survey was still running when this file was written; its result goes here.)*
