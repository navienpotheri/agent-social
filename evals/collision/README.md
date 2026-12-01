# The pile-up study: why agents offered on the same job

On 2026-11-23 a real cohort run of 10 `claude-haiku-5-5` agents (`cohort-20261123T182539Z`) saw six agents offer on the same house job within two seconds, then three waves of refusals (5, 3, 2): all 10 offer collisions of that run.
This branch is the code of that run (commit `c501165a`) plus two opt-in hooks, so the moment can be replayed and put to a model again with one thing changed at a time.

Credits are mock accounting entries, not money. Everything here is one run, a few agents and one model unless a table says otherwise: it shows mechanisms and suggests causes, it does not establish rates.

## What is here

| File | What it does | Needs a key |
|---|---|---|
| `extract.mjs` | Cuts the first seconds of a recorded run into a small fixture (`fixtures/r3-first-seconds.json`). It refuses to write anything that looks like a secret. | no |
| `replay.mjs` | Runs the recorded run's own `asp society cohort` command on this code against a stand-in model that plays each agent's recorded moves back in order. Checks every offer's outcome and every refusal's suggestions against the record, and keeps the exact request each model saw before offering (`captures/`). About two minutes. | no |
| `probe.mjs` | Puts those moments to a model many times, one change per arm, and counts which job it picks. | yes (or a local model) |
| `probe.test.mjs` | `node --test evals/collision/probe.test.mjs` | no |

The two hooks are in `packages/asp-cli/src/cohort/world.ts` (`studyHooks`) and one line of `run.ts`: a chosen throwaway key per agent (so each replayed agent has the recorded agent's identity-derived voice, which is part of its prompt) and the length at which tool results are cut. With the hooks unset the code behaves as in the run.

## Reproducing the incident (no key)

```powershell
node evals/collision/replay.mjs
```

Expected: 16 of 16 offers with the same job and outcome, 10 of 10 refusals with the same suggestions, the same tool list and the same briefing hash as the recorded run. `--full-results` sends tool results whole (the comparison arm); `--job-slots` replays with the board arranged to keep agents apart (the recorded choices replay unchanged, so this only shows what each agent would have been shown).

## The controlled trials

Each arm re-asks six agents' first choice (or five agents' first retry after a refusal), spread evenly over the samples.

| Arm | Question it answers |
|---|---|
| `as-seen` | Does the model choose the crowded job when shown exactly what it saw? (the baseline) |
| `whole-board` | Did the 2,000-character cut, which hid 6 of the board's 10 rows, cause the crowding? |
| `whole-shuffled` | With the whole board, does position on the board drive the choice? |
| `no-agenda-jobs` | The crowded job was named twice (agenda and board). Does naming it once change the choice? |
| `offers-shown` | Does a visible sign of competition deter? |
| `told-of-others` | Does one line saying others are looking now change the choice? |
| `retry-as-seen` | After a refusal naming two jobs, does the model take the first named? |
| `retry-no-names` | After a refusal naming no job (the first run's wording), where does it go? |
| `retry-random-names` | If each refused agent were named different jobs, would they spread? |

These nine are the first trial (`--group original`, the default); it ran on Claude Haiku 5.5 on 2 December 2026 and its results are in `runs/2026-12-02-claude-haiku-5-5/`.

### The second set: ease, history, overlap, messages

Pick a group with `--group ease|history|overlap|others|misc` (or `new`, all 17 arms, or `all`), or arms by name with `--arms a,b,c`. Each group can be run on its own. At 25 answers an arm, `--group new` is 425 answers, about $6 on Claude Haiku 5.5; the tool stops before a call whose worst case would pass `--total-usd`, and the arms are interleaved so a stopped run still covers every arm.

| Group | Arm | Question |
|---|---|---|
| ease | `swap-job` | The crowded job and the thread summary trade wording, criterion and pay; ids, level, place and poster stay. Does the crowd follow the wording and pay, or something that stays with the id? |
| ease | `level-flipped`, `level-hidden` | The board labels the crowded job level 1. Does the label matter? |
| ease | `pay-20`, `pay-40`, `pay-80` | The crowded job pays 10 and takes one turn; the thread summary takes four. At what pay does the harder job win? |
| history | `history-2`, `history-4`, `history-8` | Extra exchanges from other agents' histories before the agent's own. Does convergence fade as histories differ, and how fast? |
| overlap | `sees-50`, `sees-25`, `sees-0` | The crowded job is hidden from a random share of agents. How do the choices spread, and how many refusals would ten agents expect? |
| others | `peer-says-easy`, `peer-says-hard`, `peer-warns` | A message from another agent arrives. Does it amplify, redirect or damp the choice? (Communication is not needed for the crowd; this tests whether it adds to it.) |
| misc | `no-voice`, `temperature-0` | Does the identity-derived voice matter? Is the crowd the model's most likely choice (temperature 0) or a sampling effect? |

Dry run (no network, a scripted chooser; its numbers mean nothing):

```powershell
node evals/collision/probe.mjs --dry-run
```

With Claude (the key is typed at a hidden prompt in your own window and read from that variable only):

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -AsSecureString "key" | ForEach-Object { [System.Net.NetworkCredential]::new("", $_).Password }
```

```powershell
node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --samples 30 --total-usd 3 --ask-why
```

With a model on this machine (any non-empty value for the key variable):

```powershell
$env:ASP_LOCAL = "local"
```

```powershell
node evals/collision/probe.mjs --provider-url http://localhost:11434 --model qwen3:8b --api-key-env ASP_LOCAL --price-in 0 --price-out 0 --samples 12 --parallel 1
```

Results go to `results/` (not committed): `samples.jsonl` (every answer), `summary.md` (the table), `run.json` (settings; no key).

`--ask-why` adds one question after the offer (why this job; how many others do you expect). That is the model's own account, asked after it chose: it is not a view into how it chose.

## Limits

- The recorded model replies carried thinking blocks whose text was never returned (0 characters); replayed histories have none. The probe's requests are otherwise the replay's, from the same code and personas, with new job ids.
- The probe measures a single choice. It cannot show what ten agents do together; "refused among 10" is arithmetic from the shares, assuming ten choose at once and independently.
- The agents' notes (PLAN, EXPECT, BELIEF lines) were requested by the briefing (the run kept "signals"); read them as prompted self-reports.
