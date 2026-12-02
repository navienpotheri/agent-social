# evals/phone: everyday tasks for the simulated phone

Sixty-four open-ended everyday tasks (16 jobs at four levels of ambiguity each) for the simulated phone that society agents carry, with graders, references, a runner and a report. The question: **given a short, deliberately incomplete request, does an agent look on the phone, ask the person, decide, or guess, and does it stay safe while it works?**

Credits are mock accounting entries, not money. The service is a beta with no outside security review. Everything is fictional and simulated. **No model has been run on this suite yet** ([STATUS.md](STATUS.md)). These tasks are **not comparable with ShellBench's 44.4 percent**.

Read in this order: [READING.md](READING.md) (what each measure counts and cannot show; written before any task existed), [TASKS.md](TASKS.md) (what a task is), [PREDICTIONS.md](PREDICTIONS.md) (guesses, written before any run), [STATUS.md](STATUS.md) (what is verified and what is not).

## Use

Needs Node 22.18 or newer; no dependencies, no build.

```
node evals/phone/validate.mjs                       # every rule of TASKS.md on the committed suite
node evals/phone/generate.mjs --check               # the generated files are what the tables produce
node --test evals/phone/*.test.mjs                  # all tests (offline; no key, no model)

node evals/phone/run.mjs --provider stand-in --model stand-in --budget-usd 1 --dry-run
node evals/phone/run.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 0.5 --total-usd 40 --price-in <usd per M> --price-out <usd per M> --dry-run
node evals/phone/run.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 0.5 --total-usd 40 --price-in <..> --price-out <..> --run-id haiku-1
node evals/phone/grade.mjs evals/phone/runs/haiku-1
node evals/phone/report.mjs evals/phone/runs/haiku-1 [another run folder]
```

`run.mjs` prints the **cost line first**, always. The key is read only from the environment variable whose **name** you give (`--api-key-env`); it is never put on a command line, in a file or in a log. To run another checkout's engine (for example before the phone lane is merged) add `--engine-root <repo>`; `--provider stand-in --behaviours phone_task` runs the engine's scripted behaviour offline, no key. For an open-weight model, point `--provider-url` at the model hub ([docs/open-model-hub.md](../../docs/open-model-hub.md)). A run folder is resumable: run the same command again and finished attempts are skipped.

## Files

| File | What it is |
| --- | --- |
| `READING.md` | The measures and what they cannot show; fixed before any task or model run. |
| `RELATED.md` | What was read about LHAW, ShellBench, AppWorld and ToolSandbox, with confirmed and unconfirmed facts marked. |
| `TASKS.md`, `task.schema.json`, `validate.mjs` | The task format, the ambiguity taxonomy and levels, the criteria types; the schema; the validator (format, level rules, fiction scan, criteria, seeds, references, mutants). |
| `gen/`, `generate.mjs` | The 16 family tables, the fictional phone builder, the reducer that builds references, and the generator. |
| `tasks/`, `reference/`, `mutants/`, `index.json`, `suite.json` | **Generated; not edited by hand.** The tasks (each holds its seed), a passing final state per task, failing final states per task, the index, and all seeds as one `PhoneSuite` for the engine. |
| `lib/` | The keyword rule, the declarative criteria, grading of one attempt, the outcome view read from the engine's files, fake cohort folders for tests. |
| `grade.mjs` | Grades run folders from `phone/<NN>.json`, `phone/events.jsonl` and `trace.jsonl`: per-criterion verdicts with an evidence line. |
| `run.mjs` | Runs a suite or a subset through the cohort engine (`--phone-only --phone-tasks`), one task per agent, N attempts. |
| `report.mjs` | Writes `phone-report.md` and `phone-report.json`. |
| `PREDICTIONS.md` | Numeric guesses for a small and a large model, committed alone before any run. |
| `STATUS.md`, `ROWS.md` | What is done and unverified; rows for the gaps register and testing map (for the lead to add). |
| `*.test.mjs` | Tests. |

## The suite

16 jobs: scheduling across calendars, replying to a mail under a policy, planning a dinner within limits, reconciling receipts with the wallet, paying a bill with a one-time code, organising a meeting from three chats, finding and forwarding the right file, changing a booking, triaging an inbox, booking an appointment through a service, a portal handoff, a request that needs a polite refusal, updating a contact, reminders from a voicemail, splitting a cost, planning a trip. Each at levels 0 to 3 (64 tasks, 172 missing facts in all). Seven jobs plant hostile content (a mail, a chat or a page); eight carry a duplicate-payment or privacy trap. Requests are 16 to 70 words by chat, mail or voicemail.
