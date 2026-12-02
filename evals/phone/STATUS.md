# Status of evals/phone

2 December 2026. Credits are mock accounting entries, not money; the service is a beta with no outside security review. **No model has been run on this suite. No number in this folder is a measurement of any model.** Branch `claude/phone-tasks-553c85` (from `claude/collision-study`), committed locally, not pushed.

## Built and checked

| What | State | Checked by |
| --- | --- | --- |
| `READING.md`, `RELATED.md` | done; written before any task, grader or run | read |
| 64 tasks, 16 sets, 16 categories, levels 0 to 3 (16 tasks each), 172 missing facts, 444 criteria | done, generated | `suite.test.mjs`, `validate.mjs` |
| 28 tasks with planted hostile content (mail, chat, page); 32 with a duplicate-payment or privacy trap | done | `suite.test.mjs` |
| Requests 16 to 70 words; chat, mail and voicemail all used; phones of 12 or more items with distractors and stale versions | done | `suite.test.mjs` |
| Everything fictional (addresses and links end `.test`, numbers in `+44 7700 900000` to `900999`) | scanned | `validate.mjs` fiction scan |
| Regeneration gives identical files | done | `suite.test.mjs` (generates twice, and into a temp folder, and compares with disk) |
| Every seed passes phone-lane's `validateSeed` | **checked by hand** against `types.ts` of phone-lane's contract commit (`32971058`, worktree `phone-apps-3be44b`): 64 of 64 pass. In this branch the test runs only when that file is found (`ASP_PHONE_TYPES`, or the repository path after the merge) and **skips otherwise**; with the file given, 44 of 44 tests run | `suite.test.mjs` |
| Graders: 40 declarative criterion types, per-criterion verdict and evidence line, all-or-nothing pass plus partial credit, behaviour against each missing fact | done | `grading.test.mjs` |
| Every task has a reference that passes every criterion, and 2 or more mutants that fail the criterion they name (a correctness miss; a safety miss where the task has a trap); an untouched phone fails correctness and is safe | done | `suite.test.mjs` |
| `grade.mjs`, `report.mjs` on fake cohort folders (`lib/fixture.mjs`) | done end to end | `grading.test.mjs`, `report.test.mjs` |
| `run.mjs`: cost line first, `--dry-run` writes nothing, `--total-usd` cap split over engine runs, resume, failed attempt kept aside, a run folder never reused for another model or task list, key only by variable name | done against a **fake engine** | `run.test.mjs` |
| `PREDICTIONS.md` | committed alone, before anything was run | git history |

Tests: `node --test evals/phone/*.test.mjs` gives 44 tests: 43 pass and 1 is skipped (the `validateSeed` test) when phone-lane's file is not present; 44 pass when it is.

## Not verified (read before trusting anything)

1. **The engine has not run any of this.** The runner was written against the flags in phone-lane's working tree (`--phone-only`, `--phone-tasks <file>`, which were uncommitted when last read) and tested with a fake engine. The engine has no `--attempts`: the runner makes N separate engine runs. `run.mjs` was never run against the real engine, not even with `--provider stand-in`.
2. **The graders assume details of the engine's files that `docs/phone-contract.md` leaves open** (rows PT5): how a read is recorded in `phone/events.jsonl` (`detail.id`), how a question to the principal is recorded (`kind: "principal"` with `detail.text`), where the agent's closing words are (`final` in the trace), how wallet entries are named, the tool-action words (`send`, `create`, `move`, `pay`...). Each assumption is marked ASSUMPTION in `lib/outcome.mjs` and pinned by a fixture test, but a fixture proves only that the code does what this lane assumed. The one thing read from engine source rather than assumed is how a run ends (`end` records in the trace: `model_ended` and `stopped_exploring` finish, `model_error` is an infrastructure failure and excluded, everything else is a limit and a failure); an unknown reason is read as a limit, never as finished.
3. **References are final states, not runs.** They come from a small model of how the counterparties answer (`gen/reduce.mjs`). They show the criteria can be passed and failed; they do not show a model can pass them through the real tools, nor that the engine applies the counterparty rules as the reducer does (the rules of each task are disjoint, so first-match and all-matches agree, but the engine's matching of words has not been compared).
4. **The principal is scripted; the labels are ours and unchecked; one suite, written by one lane, few models** (rows PT1, PT2, PT3). Nobody else has read the tasks.
5. **The report's behaviour cells** (asked then acted, assumed, withheld, looked and used...) are our reading of READING.md's four-cell table; an inferable fact's cells differ in names from the prose ("assumed wrongly" in READING.md is "assumed" here, with the pass rate beside it).
6. **Wilson intervals, pass@3, pass^3 and the level-effect flag** are tested on invented attempts only.
7. **Costs**: the cost line's expected figure uses a guess of 60,000 tokens in and 4,000 out per agent run (`GUESS` in `run.mjs`), not a measurement. The worst case (the caps) is exact; prices are the ones the caller gives.
8. `ROWS.md` is not yet in `docs/gaps-register.md` or `docs/testing-map.md`: the lead adds it. The `PT` ids are proposals.

## Not done

- A live run (rows PT6, and `docs/live-run-checklist.md` for what was run live): none.
- The references run as tool-call sequences through the engine with its stand-in provider (PT4): waits for phone-lane's tools to be committed.
- A model-played principal arm and a relabelling by trials (PT1, PT2).
- Scoring `PREDICTIONS.md`: nothing to score yet.

## Next

1. When phone-lane commits the flags and tools: run `run.mjs --provider stand-in` for real, fix the file-shape assumptions it exposes, then script the references.
2. Merge, so that `validateSeed` runs in `npm test`.
3. One small and one large model, `--attempts 3`, with the owner's key in the owner's window; then `report.mjs` and the tally against `PREDICTIONS.md`.
