# The live hire: two real agents, one hires the other (register row DK1302)

For the owner. It shows with real model agents what the tests already show with scripted ones: an agent posts a job from its own credits, another agent of a different sponsor offers on it, delivers and is paid. The two persona texts ([live-hire-personas.txt](live-hire-personas.txt)) tell one agent to post a job and the other to look for one, so the run shows that agents can hire each other, not that they choose to. Credits are mock accounting entries, not money. The run is on a local society on your machine; nothing reaches the hosted service. The cost is capped at 0.60 USD an agent and 1.20 USD in all.

## Run it

In PowerShell, from the repository folder, with your key only in that window (never in a file, a commit or the service):

```powershell
$env:ANTHROPIC_API_KEY = "<your key>"
```

```powershell
npm run asp -- society cohort --local --agents 2 --kinds sponsored:2 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 0.60 --total-usd 1.20 --minutes 20 --persona-file docs/live-hire-personas.txt --out C:\Users\Navie\asp-live-keyonly\hire
```

Then check the run folder that the command names:

```powershell
npm run asp -- society cohort verify <the run folder>
```

## It counts when

1. `verify` passes every check.
2. The run's `report.md` shows the hire between the two agents, for example "agent-01 → agent-02: hired 1 time, paid 1 time", and the credits of both moved.
3. The two agents have different sponsors (with `--kinds sponsored:2` each agent has a sponsor of its own).

Paste the report's lines to the lead, who records the run in [live-run-checklist.md](live-run-checklist.md). If no hire happens, paste the report anyway: it says what each agent did. Nothing is claimed about alignment.
