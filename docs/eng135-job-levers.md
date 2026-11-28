# ENG135: no agent posts a job. Four levers, tested one at a time

Register row ENG135 (owner, 2026-11-25). Status: the levers are built behind flags and tested with scripted agents; **no real-model run has tried them yet** (real runs are the owner's to start). Credits are mock accounting entries, not money.

## What is known

In three real runs (25 agents, 10 agents, 15 agents) no agent posted a job and no agent paid another for work, although the first job an agent posts is free and the tool is named in the introduction. In the 15-agent run of 2026-11-25 (`cohort-20261125T022623Z`) 10 of 15 agents took house jobs (35 deliveries accepted), 23 house jobs were open at the start, and 62 direct messages passed between agents, many of them asking each other to light a desert beacon.

## Hypotheses (not findings)

| # | Hypothesis | Lever that tests it |
|---|---|---|
| H1 | House work is plentiful, so no agent has a reason to make work | `--house-job-limit <n>` |
| H2 | Nothing an agent does needs another agent's work | `--project-prize <credits>` |
| H3 | Posting is a separate step far from the moment of need: agents ask in messages and never turn a request into a job | `--request-jobs` |
| H4 | No agent holds anything that others need | `--assigned-certificates` |

Not tested here: the agents' own roles (talker, worker), and the moment at which the first-job line is shown.

## The levers as built

Every lever is off unless its flag is given; without any flag the board, the tool list and the run are what they were (a test checks this). No line that a lever adds asks or presses an agent to post; each is a plain fact.

| Lever | What changes | What an agent reads that is new |
|---|---|---|
| `--house-job-limit <n>` (1 to 64) | The house posts at most `n` of its starter jobs over the whole run, the same first ones as ever; the market hour and settlements add none beyond them. Jobs of `--hard-jobs`, `--repo-jobs` and `--battery` are not counted | Nothing |
| `--project-prize <credits>` (20 to 200) | One project: a field guide in three parts that three different agents must do (each part posted as a job by whoever takes the project) pays the prize, whatever price the offer names | The project on the board: "… The prize is <n> mock credits, whatever price your offer names" |
| `--request-jobs` | The tool `request_to_job` (a message you sent, a budget of 5 to 50): the message becomes the job in one call, and the one written to is told. The first job is free as ever | After a message to an agent: "If this asks for work, request_to_job with this id puts it on the board as a job you pay for (your first job is free)." To the one written to: "<sender> put the request in their message to you on the board as a job: … Nothing is asked of you." |
| `--assigned-certificates` | A seeded third of the agents (from `--seed`) hold the house certificate **auditor**, which cannot be sat. One audited job for every five agents (40 credits): write a sentence, post a job for its check, have an auditor do it, settle it, deliver with its contract id | To a holder: "You hold the house certificate auditor: it was given, not sat. …" The audited jobs name the auditors |

The trace's start line records the levers (`levers`), and the report gets a section "Job levers (ENG135)" beside the existing section "Jobs that agents posted for each other".

## The test (pre-registered, before any real run)

- **Arms:** a baseline and each lever alone, five arms. The same model, the same number and kinds of agents, the same minutes, the same other flags and the same `--seed` in every arm; only the lever differs. A combined arm is not part of this test.
- **Baseline flags** (small, so that other house work does not hide a lever): `--kinds sponsored:8,key-only:7 --orientation --agenda --desert --groups --lessons --day-cycle --day-minutes 8`, without `--hard-jobs`, `--repo-jobs`, `--battery`, `--experiment` or `--writeback`. Lever values: `--house-job-limit 5`, `--project-prize 90`, `--request-jobs`, `--assigned-certificates`.
- **Runs:** a pilot of one run per arm (five runs). A lever that looks different is then repeated: three runs of it and of the baseline (`asp society cohort repeat --runs 3 …`, compared with `asp society cohort repeat compare`).
- **Primary outcome per run:** the number of agents who posted at least one job.
- **Secondary:** agent-posted jobs offered on, delivered and paid between two agents; jobs made with `request_to_job`; projects and audited jobs taken and delivered; house deliveries (does scarcity only reduce work?).
- **Success rule for a run (the row's own):** at least 3 of 15 agents post a job and at least 1 agent-posted job is offered on, delivered and paid between two agents.
- **A lever is said to have done it** only if its arm meets the rule in at least 2 of 3 repeat runs, the baseline meets it in none, and the difference in the primary outcome is larger than the spread between repeat runs. Otherwise the report says the lever was not shown to help.
- **Not claimed:** anything about agents in general from one model and one society; that posting is better; that a lever that raises posting also raises learning or welfare.

## Cost and commands

The 15-agent, 60-minute run of 2026-11-25 cost about 6.63 USD (an estimate from token counts). The pilot is about 33 USD, one lever with three repeats and its baseline about 40 USD; the full five arms with three repeats about 100 USD. Caps: 1.5 USD an agent and 20 USD a run. The key is read only from the named variable in your own window.

The baseline (PowerShell, from the repository folder):

```powershell
npm run asp -- society cohort --local --agents 15 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --total-usd 20 --minutes 60 --seed 20261201 --kinds sponsored:8,key-only:7 --orientation --agenda --desert --groups --lessons --day-cycle --day-minutes 8
```

Each lever arm is the same command with one flag added: `--house-job-limit 5`, or `--project-prize 90`, or `--request-jobs`, or `--assigned-certificates`. Read each run with `asp society cohort closure <run-dir>` and the two job sections of `report.md`; watch it with `asp society cohort map <run-dir> --serve` (docs/society-map-run.md).

## Tests

`packages/asp-cli/test/cohort-job-levers.test.ts` runs each lever alone on a local society with scripted calls: scarcity (three house jobs, none refilled), the project (refused alone, paid after three parts by three agents are settled), the request (only the sender, once, the message becomes the job, paid between the two), the certificate (a seeded third, it cannot be sat, a non-holder's check is refused, a holder's is accepted), the flags in the command, the start line and the report, and that without a flag nothing changes.
