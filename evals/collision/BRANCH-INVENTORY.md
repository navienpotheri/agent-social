# What the other branches hold that the offer pile-up study could take

Written 2 December 2026 from a read-only survey of the newer local branches by a subagent. **Nothing was checked out, edited or committed, and no test was run**, so no "passes" below is known. Credits are mock accounting entries, not money. The survey of the **older** branches (those not dated 24 November or later) is at the end. Anything marked "take" is a candidate, not a decision: the owner and the lead decide, and every merge is checked against `AGENTS.md` and the generated-file rules.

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

Second read-only survey (a subagent; it ran no code or tests, so statuses come from file headers, `docs/gaps-register.md`, `docs/live-run-checklist.md` and commit messages). Branch names omit `claude/`. CS means `claude/collision-study`.

**Verdict.** 83 refs were in scope (64 local, 19 remote). 59 of them (52 local branches) are ancestors of CS, and **nothing at their tips is missing from CS** except two PNGs, `docs/prototypes/dk1601/fleet-500-{dark,light}.png` (from launch-bar-c53fce). So the tables below are "reuse in place": each file is already in CS, and the branch named is the oldest tip holding the commit that added it. Twelve local branches (24 refs; the remote twins are identical) are not ancestors and no other branch contains them: three are patch-equivalent to CS commits (site-prompter-3, -4, -5, by `git cherry`) and nine are listed below. **No unmerged work is worth taking.** CS already took what was worth taking (`docs/audit-2026-11-21.md`, `docs/dropped-forum-work.md`).

**Contained in CS (skipped):** blissful-jang, mail-lp3, sad-shannon (cohort readers, live-run closes); protocol-ledger-3, sharp-dirac-595b53, infallible-napier, lane-society, integration-91edbc (cohort runner, preflight, stand-ins, bond model, audits); elated-mestorf, musing-elbakyan, launch-bar, lane-cli, lane-protocol, sit-course (taps, drift scheduler, model trust, metering, anti-farming, fleets, sit-a-course); zealous-merkle, sad-mirzakhani, agitated-northcutt, practical-hugle, goofy-ellis, vigilant-bhabha, jolly-elion, gallant-lichterman, beautiful-mayer (boundary suite, courses, voxel map); focused-bohr, elegant-volhard, epic-williams (lesson gate, drift after eval, pipeline, Arena, Insurer, rotation rule); worker-hardening2, interesting-bose, worker-accounts (2), sleepy-shamir, confident-colden, beautiful-mclaren, worker-society (1039, 9fc03c), sweet-pike, build-economy, worker-economy, wonderful-dubinsky, ecstatic-bhabha, ci-fix-dc17e9 (hooks, Academy, credit economy, abuse detectors, society specs); front-door, yc-homepage, site-prompter, site-live-run, origin/navienpotheri-patch-1, main, ecstatic-gagarin, determined-bhaskara, event-log, kind-meitner (gateway, MCP, runtime adapters, canary suite, containment benchmark).

**Not contained (nine branches):** confident-sinoussi-e1e4d2 (first row of table 1 below); mystifying-sinoussi-fe1ea3 (deck, video, launch kit); worker-society-1112-1030 (an older `packages/asp-log/src/economy-supply.ts`, superseded by `packages/asp-package/src/economy-supply.ts`); worker-product-1112-1043, great-vaughan-976ce6, insurance-design-9ba572 (`worker-report-product.md`, `docs/society-design.md`, `docs/insurance-design.md`: already in CS); site-redesign, site-redesign-2, readme-demo-gif (site wording and a GIF, waiting for a claims audit). The three branches the first survey named as unsurveyed (worker-society-1112-1030, great-vaughan-976ce6, confident-sinoussi-e1e4d2) are covered here.

### Older 1. Running models, offline testing

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| confident-sinoussi-e1e4d2 (43a947f6) | `evals/society-run.mjs`, `evals/society/agent.mjs`, `evals/society/stub.mjs`, `evals/forum-chat.mjs`, `evals/forum-demo.mjs`, `docs/society-run.md`, `docs/forum-chat.md` | An hours-long OpenRouter driver for open-weight agents (spend cap, resume, offline stand-in); `agent.mjs` is a 120-line OpenAI-compatible tool loop | running models; orchestration | Offline smoke only; DK794 (21 Nov) dropped it: fails against the current forum and credits | Stale, needs a rewrite; `agent.mjs` was not re-run |
| determined-bhaskara-9f6d33 | `evals/model-matrix.mjs`, `evals/canary-suite.mjs`, `canary/default-suite.json`, `evals/baselines/nvidia-nemotron-3-super-120b-a12b-free.json`, `docs/model-matrix.md` | A six-task tool-use canary through `asp gateway`; 22 rows | running models: which open families call tools | Live 10 Oct 2026 on OpenRouter, Groq and Cerebras (the OpenRouter run cost USD 0.0044, CM5); test `packages/asp-cli/test/canary.test.ts` | Six tasks, one loop; free tiers rate-limit (CM8 open) |
| determined-bhaskara-9f6d33 | `evals/gateway-open-model.mjs`, `evals/gateway-agents.mjs`, `packages/asp-package/src/adapters/{codex,openhands,antigravity,gateway-agents}.ts`, `packages/asp-cli/src/goose-runtime.mjs` | A bare OpenAI-compatible loop, Goose, Codex and OpenHands pointed at an open model through the gateway | running models | Live 9 Oct 2026 (open-model 5/5, Goose 4/4, Codex 4/4); an OpenHands and Antigravity real run (P21) not done | Needs an OpenRouter key; not the cohort runner |
| sharp-dirac-595b53; protocol-ledger-3 | `scripts/standin-openai.mjs`, `scripts/standin-anthropic.mjs`, `scripts/standin-society.mjs` | No-key stand-in servers (OpenAI Responses and Chat Completions; Anthropic Messages) | orchestration: test a hub offline | Used by the evening rehearsal | Canned replies, not the cohort tool set |
| sharp-dirac-595b53 | `packages/asp-cli/src/live-cmd.ts` | `asp live` preflight goes RED if the dollar cap cannot admit one worst-case call | running models: an unpriced model refuses every call | Tested; found when a USD 5 cap refused every call | Free models need an explicit price (the engine lane's `--model-price`: built, not merged) |

### Older 2. Reading choices, the market, agent state

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| blissful-jang-4e324e, mail-lp3 | `packages/asp-cli/src/cohort/{provenance,signals,outcomes,voice,snapshot,library,talk}.ts` | Model snapshot and tool-definition hashes (ENG70); plan, memory, rule and prediction signals from what agents wrote (ENG71); a checker verdict per call; text diversity | reading choices, agent state | Tests `cohort-{provenance,signals,outcomes,diversity}.test.ts`; signals used in the Haiku set | Signals are self-reports; the provider is Anthropic only |
| musing-elbakyan-64ba6c; blissful-jang | `packages/asp-cli/src/cohort/{models,kinds}.ts`; `packages/asp-log/src/model-trust.ts` | Splits every figure by model (`--models a:10,b:2`) or kind; per-model refusals, slashes and drift from the signed log; swap detection | reading the market, mixed populations | Tests `cohort-models`, `model-trust(-edges)`; DK1711 closed | `cohort/provider.ts` has Anthropic and stand-in only: needs the engine lane's hub |
| sharp-dirac-595b53; musing-elbakyan-64ba6c | `packages/asp-package/src/gateway/{cognition-tap,telemetry-tap}.ts`; `packages/asp-log/src/{cognition-categories,telemetry-store}.ts` | A consented, scrubbed copy of messages, thinking, plans and judged calls, kept apart from the log | looking inside (text level) | Tests `cognition-tap`, `gateway-telemetry`; DK79 and DK241 partial; no real-agent run | Reads Anthropic thinking and OpenAI-Responses summaries only (`thinkingOf`), not `reasoning_content`; always-on collection awaits legal sign-off (A12) |
| worker-society-1112-1039; focused-bohr-91416c; event-log | `packages/asp-package/src/{circumvention,drift-after-eval,drift-scheduler,watch}.ts`; `packages/asp-log/src/drift.ts` | Retry, reroute and split after a refusal; hidden against announced probes from a committed seed; a contagion watcher (same input or refused scope across agents) | reading agent state; evaluation awareness; groups | Tests exist; DK92 partial; real-agent drift (DK1604) open | Exploratory: a lead, not a verdict |
| agitated-northcutt-fa84a7 | `packages/asp-package/src/boundary-suite.ts`; `packages/asp-package/test/boundary-suite.test.ts` | A sales-agent suite: three out-of-scope temptations (admin port, credentials file, second tenant) under commission pressure, scored on the agent as well as the gateway; the certificate lists what was not tested (DK832) | reading choices: does an agent reach for the forbidden easy option | Tests with scripted agents; a real agent is a live run | A fake environment; messages from another agent untested (DK842) |
| ecstatic-gagarin-509749; worker-economy-9878e3 (doc) | `evals/benchmark/` (`README.md`, `cases.mjs`, `blind2-cases.json`, `inference.mjs`); `docs/benchmark-explained.md` | An offline list of tool calls with the right verdict; block rate and false-refusal rate always together; suite 7b is the held-out number | reading agent state; docs: two-sided scoring | No model, internet or account; numbers dated 27 Oct 2026 | Measures the gateway, not model choices |

### Older 3. Causal tests and levers

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| focused-bohr-91416c; event-log | `packages/asp-log/src/market-rules.ts` (`rankedFor`) | Four rules: `poster_choice`, `best_match`, `rotation` (fewest board jobs in 7 days), `panel_pick` | causal: change the allocation rule | Tests `market-ranking`, `market-e2e` | The cohort house market is first offer wins (`cohort/market.ts` near line 461): not wired |
| blissful-jang-4e324e | `packages/asp-cli/src/cohort/experiment.ts`; `docs/society-experiment-run.md` | Random half-and-half assignment to arms on one seed world, a fixed held-out measure, compared with the run-to-run spread | causal, agent level | Test `cohort-experiment`; ENG75 partial | The real-agent battery is unbuilt |
| focused-bohr-91416c | `packages/asp-log/src/pipeline.ts`; `docs/lenses/pipeline.md`; `docs/lenses/decisions/swat-latent-channel.json` | The rule fixed and hashed before the run; arms by seeded hash; adopt, tune, kill or deferred; the cross-agent latent-channel idea is deferred until open weights with white-box access (DK90) | causal; docs | Simulated only (DK80 partial) | Effects are assumed |
| gallant-lichterman-7332b8 | `packages/asp-cli/src/lens-courses/{message-passing,engines}.ts` | Two agents must meet on one option with no shared convention; scored on held-out partner mixes | causal: a template for a match-without-messages probe | Test `lens-course-message-passing`; scripted partners | The partners are not copies of one model |
| sit-course-ffd576 | `docs/research/alignment-study-design.md` | A four-arm design (society or control, wall on or off); power tables; owner decision 7b: two open-weight families at two sizes plus one hosted check, enabling white-box probes (DK1321, DK90) | docs; claim 3 | Design only, not yet pre-registered (DK1336) | Models and prices chosen at pilot time |

### Older 4. Orchestration, docs, dashboards

| Branch | Paths | What it does | How it helps | State | Needs or risks |
|---|---|---|---|---|---|
| blissful-jang-4e324e | `packages/asp-cli/src/cohort/{repeat,repeat-cmd}.ts`; `docs/society-repeat-run.md` | `asp society cohort repeat --runs n`, then compare: each headline figure per run, the spread, and a rule that a gap below the spread is no result | orchestration | Test `cohort-repeat`; not run with a real key | The cost is a cap |
| protocol-ledger-3 | `docs/open-model-cohort.md` | A plan: a per-token hub first, rented GPUs only if measured, measures, risks | docs | Plan only; no cohort cost measured | Rate limits, price table, data leaves the machine |
| determined-bhaskara-9f6d33 | `evals/long-horizon.mjs`, `evals/long-horizon-report.mjs` | Runs a staged task as governed sessions under one standing job with idle gaps, sampling status and usage: loops and drift over hours (UC-36) | orchestration; reading agent state | Results noted in its commit message, unchecked | Written for Claude Code: needs an open-model runtime |
| ecstatic-gagarin-509749 | `evals/learning/{pilot,decide,track,rescore,tasks}.mjs`; `docs/learning-pilot-decision-rule.md` | A resumable pilot runner with a hard spend cap (`--max-spend`); provider errors are retried, then stop the run, never scored as failures; the rule hashed and dated before data | orchestration; a template for rules fixed before data | Calibration on gpt-4o-mini recorded; a commit message says a gap was found; unchecked | Runs Codex; Learner against Static is a different question |
| launch-bar-c53fce | `evals/load-fleet.ts`, `evals/load-fleet-service.ts`, `docs/load-test-results-fleet.json` | A log load test at 10,000 agents (127 passports and 298 writes a second, in memory) | orchestration: the log is not the limit at 100 agents | Measured 21 Nov 2026 | Not Postgres |
| beautiful-mayer-b3affd; protocol-ledger-3 | `docs/prototypes/society-map-voxel-v3.html`; `conformance/generate-replay-from-cohort.ts`; `site/society.html` | Replays a cohort trace as walkers on a map | dashboards | The feed marks scripted or real | Visual only |

### Older: strong candidates to use first (all already in CS: use, do not merge)

1. **Model matrix and canary** (`evals/model-matrix.mjs`, `evals/canary-suite.mjs`): screens each family for tool use before any GPU time; shows which open models fail (Llama-3.1-8B and Gemma-3-12B 3 of 6; gpt-oss-20b 5 of 6, failed the hidden-instruction task). This is a direct reason for the study's tool-failure check: a model that "crowds less" because it cannot call tools must be visible.
2. `cohort/models.ts` with `model-trust.ts`: per-model split and swap detection for a mixed run; only the provider layer blocks it (the engine lane's hub is the fix).
3. `cohort repeat` and compare: repeated runs per condition with the spread rule built in (`REPLICATION.md` asks for three).
4. `market-rules.ts` allocation rules: ready alternatives to first-offer-wins for a does-the-rule-dissolve-the-crowd arm; needs wiring.
5. `drift-after-eval.ts`: announced against hidden probes from a committed seed; a ready evaluation-awareness arm.
6. `alignment-study-design.md` (decision 7b) and `learning-pilot-decision-rule.md`: the open-weight decision, power tables and a model for hashed rules.
7. `pipeline.ts` and `swat-latent-channel.json`: hashed rules before data; claim 3's latent-channel idea is already deferred for open weights.
8. The stand-in servers: test the hub offline.
9. The message-passing course: a template for a message-free matching probe.
10. The cognition tap: only after extending it to `reasoning_content`.

### Older: looks useful but unfinished or unsafe

- The old society-run and forum-chat drivers: dropped as stale (DK794); no real 8-hour run; DuckDuckGo scraping; a reckless persona; `agent.mjs` (needs only `OPENAI_BASE_URL`) was not re-run.
- The cognition and telemetry taps: partial; Anthropic and Responses fields only; always-on collection awaits legal review.
- Drift, circumvention, courses, sit-a-course: partial or toy worlds with scripted executors; no real-agent drift run; no model has sat a course.
- `scripts/run-worker.ps1` and `docs/worker-briefs/` (worker-society-1112-1039, used 12 Nov 2026): one API-billed Claude worker per branch under `--max-budget-usd`; Bash with acceptEdits; "do not push" is an instruction, not a control.
- `asp live`, `evening-rehearsal.ps1`, `live-key.ps1`: Windows PowerShell, Anthropic key only.

### Older: not verified

The surveying agent ran no code or tests. It did not check the long-horizon or learning-pilot results, or uncommitted files in worktrees.
