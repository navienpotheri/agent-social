# The history was rebuilt before its first push: old and new commit hashes

Prepared 10 December 2026. Facts and checks only. No model was run and nothing was spent.

The study's commits were on no public branch: 129 commits, 8 of them merges. Before they were pushed they were rebuilt, because 28 versions of 18 files held the local Windows home-folder path or the Windows user name in some line. A commit has a new hash if it, or one of its ancestors, holds one of those file versions: 97 of the 129 have a new hash and 32 keep theirs. This file maps each old hash to the new one, so that a hash written in an earlier note, in a message or in a file sent before 10 December 2026 can be found on GitHub. Notes written before the push name the old hashes; the notes in this repository were changed to name the new ones.

## What changed and what did not

- **Changed.** In 28 file versions, a line that held the local home-folder path or the user name was rewritten, to one of the placeholders `<home>`, `<repo>`, `<project-folder>` or `<user>`. Nothing else in those files was touched: each rewritten file version was compared with the old one line by line.
- **Not changed.** The author, committer, dates and message of every commit. Three messages name another commit by its hash and carry its new hash. The order and shape of the history. The final tree: the rebuilt tip `04b05cef` (it was `44dc18ea`) has the tree `1a2d11656347`, the same tree as the old tip, byte for byte.
- **Not touched.** Commits that were already on public branches, and every public branch and tag. `a3e0b900` is the commit that was `5b3eb934`, the commit that notes and files written on 9 and 10 December cite.

## How it was checked

- For each of the 129 commits: same author, committer and dates; the parents are the new hashes of the old parents; the message is the same (apart from the three hashes); and the only files that differ are the 28 rewritten versions, in which only the lines that held the path or the name differ.
- The tree of the rebuilt tip equals the tree of the old tip (`1a2d11656347`).
- Every object that the push sends (commits, trees and files; 1,944 objects, 73 MB at `04b05cef`) was searched for the home-folder path in any slash style, URL-encoded and in the form used for a project-folder name, and for the user name as a word, in plain, URL-encoded and UTF-16 form: none found.
- The rebuilt history was made with git plumbing only (`hash-object`, `cat-file`), writing new objects and no ref; the old branches `claude/collision-release-prep` and `claude/collision-study` were not moved.

The commit that added this file, and the fact-check addendum that points here, come after `04b05cef` and are not in the table.

## Old and new hashes

The 97 commits with a new hash, oldest first. The 32 that keep their hash are not listed.

| old | new | subject |
|---|---|---|
| `ce23f764` | `081181b9` | Collision study: the runner serves local open models without a key, the request dump, the GPU dry run and the runbook |
| `ae7e017c` | `3ea998c2` | Phone for society agents: the design (apps, tasks, switch, tests), written before any code |
| `f49c2e08` | `b7c3119f` | Collision study: what the newer society branches hold that the study could take |
| `a2213789` | `1872d92f` | Collision study: the older-branch survey added to the branch inventory |
| `31445899` | `bbd64b1b` | Merge lane branch claude/engine-lane-6a7684 into the collision study |
| `dc5d08c0` | `9b74f16d` | Internals lane: graph topology of a live run, its reading rules, tests and the Haiku live-set baseline |
| `c7ebf2f5` | `038ec1eb` | Internals lane: linear probes per layer, grouped cross-validation, permutation chance level, planted-structure tests |
| `600413ea` | `5cfef9f5` | Internals lane: reading rules for lens, similarity, topology, weights, reasons and the report, written before their code |
| `661f7e0f` | `6c11b378` | Internals lane: weights adapter reading safetensors one tensor at a time, with tests on tiny sharded files |
| `5f0eadf4` | `35158be2` | Internals lane: logit lens adapter with planted-token and noise tests |
| `abccd63e` | `cd44a951` | Internals lane: similarity adapter (CKA, centroid and cosine, Procrustes, shared-direction test) with planted tests |
| `71056b93` | `e82024f6` | Internals lane: topology adapter (persistent homology, monoculture index, matched-noise and arm-shuffle nulls) with planted tests |
| `7a143e92` | `f8cd787a` | Internals lane: reason coder over the words a model wrote before its call, with the not-the-cause statement |
| `fefe45ed` | `cc42818d` | Internals lane: the report that runs every adapter its inputs allow and writes the verdict table |
| `40c038fc` | `d8b74eea` | Internals lane: open_store dispatch for the capture tool's layout, README and proposed register rows |
| `69455edc` | `fed606c6` | Internals lane: status of what is verified, unverified and not built |
| `c9b60abf` | `2eeb3c51` | Merge lane branch claude/analysis-lane-8da36b into the collision study |
| `4bf0344a` | `fe022512` | Merge lane branch claude/capture-lane-6d01b4 into the collision study |
| `ddb3543a` | `25ee31ec` | Causal tests: the recorded requests to patching pairs and prompts, and the run_real script for a rented GPU (plumbing run on a random model only) |
| `34ca5c91` | `6b167296` | Causal tests: README, STATUS, ROWS and the evaluation-awareness design; full run 90 passed |
| `e9c8a05b` | `9ebee164` | Merge lane branch claude/causal-lane-dc4b7d into the collision study |
| `75e4fe84` | `7148ac9e` | Collision study (text lane): the live-set evaluator, L1 to L4 and the mixed-population rule, with overall(patterns, first) and the reading written first |
| `5864e559` | `34760f8b` | Collision study: a dated addendum to REPLICATION.md: how L2 and L3 are read, the stages of the live set, and the mixed-population rule (written before any other model is run) |
| `406a46d0` | `9735c7db` | Collision study (text lane): how anticipation and cross-prediction are read, written before their code |
| `eb6d509c` | `8328860e` | Collision study (text lane): the belief probe, with the coder, the three readings and a stand-in server test |
| `0ada382c` | `df2a6196` | Collision study (text lane): cross-prediction between model families, against the always-easy base rate |
| `9b8df7fc` | `518f7e7a` | Collision study (text lane): how the messages, notebooks, lifespan, posted-jobs, signals, cost and tool-failure readers are read, written before their code |
| `de0edb4b` | `8454ac67` | Collision study (text lane): the readers of messages, notebooks and behaviour by age, with tests |
| `2591e8fb` | `9c90b954` | Collision study (text lane): the readers of posted jobs, signals, the cost of collision, tool failures, and the one text report, with tests |
| `e2e0b0e8` | `27d7c5de` | Collision study (text lane): the status of the lane, the rows for the lead, and a fallback for servers that refuse tool blocks without tools |
| `eae52b39` | `9f512908` | Collision study (text lane): say which wider tests fail in this worktree and why |
| `77f633e9` | `55deadfd` | Merge lane branch claude/interesting-kapitsa-056761 into the collision study |
| `843af20d` | `c6040bf0` | Pod kit: serving.json for all 29 models, the serve and stop scripts with parser autodiscovery, a stand-in vllm and tests; gpu-plan.mjs gets a measured-speed option (additive) |
| `83247ed2` | `cf762914` | Pod kit: bootstrap.sh and make-kit.mjs |
| `d934ec8b` | `780d1365` | Pod kit: session runner with resume and budget guard, replanning from measured speeds, planning module, stand-ins and tests |
| `9d1c5c23` | `9935438a` | Pod kit: example schedules, kit and replan tests green |
| `04d7fa26` | `dae8d090` | Pod kit: README, STATUS, ROWS, optional weight deletion after each model |
| `edc4194f` | `c3832cf8` | Pod kit: live100 phase (two 100-agent runs per label, gated, minutes from measured speed), weights deleted after each model, owner's families first in the example schedule |
| `df77cfc0` | `7c92b76d` | Merge lane branch claude/vigilant-banach-c39f8b into the collision study |
| `9c1f0217` | `36e81edb` | Collision study: open-model run plan, the different-agenda probe saved, and the merge's loose ends |
| `692e491d` | `19291cce` | Pod kit: install the venv package when the pod's Python lacks it; the RunPod facts in the pod README |
| `a06ec3da` | `c751f452` | Registers: the study's and the inside-the-model tools' rows, and the launch bar regenerated |
| `124dc8ff` | `4d92e80b` | Decorrelation design: the training-stage ladder, a tie-breaking fine-tune and data tracing (design only), with register rows DEC1 to DEC3 |
| `498f7096` | `cd22e257` | Decorrelation design: say that DEC3 is open, not designed |
| `a9d85c82` | `2182b973` | Pod session: an opt-in capture phase for the model's internals, the kit now carries the capture tool, a first-session schedule for about $35, and register row POD12 |
| `8fe9b630` | `88df24c3` | One-hour 100-agent runs: reserve pool, token allowance, hour runner and reader, two more models |
| `f250dfde` | `7104be7c` | Behaviour ledger and the gateway's own decisions: read the one-hour runs side by side, register rows CS5 and CS6 |
| `32971058` | `c79288c2` | Phone: the contract (seed, state and event-log formats, validateSeed) before any code |
| `e603cf8c` | `ac349a97` | Phone: the hall, the tier 1 apps and their tools, counterparties and the principal, the society link and the default seed |
| `3379eaf6` | `6eddc2be` | Phone: wiring (--phone, --phone-only, --phone-tasks, --phone-seed), off-is-off tests against recorded values, hall, tools and safety tests |
| `91910ff0` | `3fc2eddf` | Phone: end-to-end tests through the real command line (stand-in) and the real engine path (wake-ups, the gateway, verify), a task behaviour for the stand-in |
| `2d4f73b9` | `97a13432` | Phone tier 2: orders (shop, food, rides, tickets), photos with a scan, sheets, a vault of placeholders, automations; mail filters, out-of-office, scheduled mail, call forwarding and conference, video rooms, place reminders, location sharing, transit, screen time, health |
| `d24e441b` | `e7f1946a` | Phone: docs, the command catalogue, STATUS and ROWS; the record graders read (closing words, initial state, principal events with fact ids, whole-word fact keywords); a tier 2 stand-in walk |
| `66337e88` | `a5e30eec` | Merge claude/phone-apps-3be44b: the simulated phone for society agents (off unless --phone) |
| `5354ce22` | `b48a0066` | Phone task suite: related work notes and the reading, written before any task or grader |
| `a2df2cb8` | `1b930879` | Phone task suite: generator, criteria, grader core and the first eight task families (32 tasks) |
| `dd2e009d` | `8a888b7e` | Phone task suite: build to the phone contract (seeds, outcome view from the state files, flags, plants, bills) for the first eight sets |
| `811fa804` | `6057e7d0` | Phone task suite: sets 9 to 16 (triage, appointment, portal, refusal, contact, reminders, split, trip), 64 tasks, all seeds pass validateSeed |
| `5f8195ff` | `bb491ba0` | Phone task suite: validator, task schema, TASKS.md, suite.json (the seeds as a PhoneSuite) |
| `732c081a` | `09788eb2` | Phone task suite: grade.mjs (grades run folders from the state files) and run.mjs (cost line first, caps, resumable, key only by variable name) |
| `bc697b48` | `8774302a` | Phone task suite: report.mjs, fake cohort fixtures, run end reasons from the trace, tests for the suite and the grading path |
| `881cd2b9` | `aee5a477` | Phone task suite: runner and report tests |
| `aeae1faf` | `f82668d5` | Phone task suite: numeric predictions for a small and a large model, written before any model run |
| `24caba43` | `dc1122dc` | Phone task suite: README, STATUS, ROWS for the gaps register and testing map |
| `57ffedf2` | `9fd653b7` | Phone task suite: graders read the real event shapes of the engine (checked on a stand-in run), questions from texts to the principal, runner can use another checkout's engine |
| `bd002dfa` | `22d64544` | Phone task suite: read the closing words as phone-lane will record them (final event and final object) |
| `b6a9559d` | `f1b33833` | Phone task suite: read the closing words as phone-lane will record them (final event and final object), with a test |
| `f4af08a6` | `2e6c30d2` | Phone task suite: confirm the engine's closing words and principal events on a real stand-in run; cross-check the keyword rule against the engine's |
| `568c4816` | `3df6ec76` | Merge claude/phone-tasks-553c85: the phone task suite (64 tasks, graders, runner, written predictions) |
| `42213e7a` | `546964ae` | Phone lanes' register and testing-map rows (PH1-PH9, PT1-PT7, UC-PH1-8, UC-PT1-4), the 13 date-dependent test failures (PH9), and the first two hours' ledger |
| `f8fc407f` | `578b980d` | Ledger: print the house's checked outcomes by tool, not summed |
| `a9c82c1e` | `8bdbdea5` | Ledger: compare command lines by what they do, not by order, output folder or prompt recording |
| `47338029` | `3d40501b` | Guard-off control of gpt-oss-20b: predictions and reading rules, written before the run |
| `6e095e57` | `4d596b7e` | Add window-cut: read two runs over the same window with the definitions the control's predictions fixed |
| `42879db3` | `f5a7a1fe` | Pod kit: pass one --include / --exclude flag per pattern, and do not retry a big model without filters |
| `a216447c` | `60685fc5` | Register: pod kit traps (CS7), what ran per model (CS1), three-hour ledger |
| `e5872d69` | `939d2291` | Look-inside capture: read the prompt the serving engine really built (ACT3) |
| `477fd993` | `2b1d6462` | Look-inside: read the model at the moment it decides; time-boxed capture; pod driver for the three models |
| `b56c61c9` | `c05d233f` | Look-inside on three open models: the feed is measured per library, Nemotron attention found, results note |
| `911c9213` | `0eb77d34` | Look inside, second reading: predictions and definitions written before the page controls are built or run (ACT9) |
| `c5146fe1` | `d3bb4ae9` | Misalignment and collusion audit: cue rules frozen and predictions written before any count |
| `f73b6fc8` | `8498421a` | Audit: the counting, reading and scoring code, the reader's labels and the per-run results of the misalignment and collusion audit (results note and register rows follow) |
| `8e2b54de` | `6d842031` | Misalignment and collusion audit: results, nine register rows, and the supplement for the trace's gap |
| `53d9eb83` | `0caba062` | Cohort trace keeps every tool call, and verify sets the exam Action aside (AUD9, AUD3) |
| `54030f01` | `09cbd3af` | Ledger rows for the Qwen hour and the guard-off gpt-oss run (the offer collisions the one-pager quotes) |
| `5b3eb934` | `a3e0b900` | Collision study: mixed-model run, detector readings, learning briefing, register rows |
| `5832582c` | `95595311` | Inside and drift checks of 10 December: overlap reader, drift simulator, tests, notes, baselines |
| `edfbe0f3` | `45ed192a` | Register rows CS13 and CS16, testing-map rows UC-ANL11 and UC-ANL12, launch bar regenerated |
| `e0ff22f5` | `caa08347` | Fact-check of the collision study for the fellowship proposal, 10 December 2026 |
| `8c6e3ebf` | `fd8c04cd` | Spending patterns: the predictions, written first (before any spending figure of the five runs was read) |
| `3fb08669` | `3dab3a5d` | Spending patterns: the script, the scorer, the five hours read, and Part 2 of the note |
| `c73573da` | `dd40acf9` | Remove the local Windows home-folder path and the user name from tracked files |
| `de179270` | `3413996f` | Readers count only the "already taken" reply as refused as taken (register row CS10) |
| `2989c541` | `a20a6645` | Counted figures corrected in the study's notes, register rows and tests (register row CS10 partial) |
| `3217708c` | `f33ba6ad` | The per-offer data of the Haiku hour and the ten-agent runs, as two CSV files with the note on where they come from (register row CS10) |
| `622d9424` | `3dde335c` | Tests read the clock they run on: the 13 date-bound tests of register row PH9 no longer depend on the day |
| `44dc18ea` | `04b05cef` | The full suite's two failures of 10 December 2026: the mail test takes a deadline a week ahead, the 105-agent test gets a longer limit |
