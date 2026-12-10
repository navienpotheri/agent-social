# The phone: what exists and what has been checked

Written 2 December 2026 by the phone lane. Credits are mock accounting entries, not money. The service is a beta. There has been no outside security review. Everything on the phone is simulated.

**In one line:** the phone is built, wired behind switches that are off by default, and tested offline (stand-in agents, a fake upstream, no network). **No real model has used it yet.** Everything below that says "works" means "works as the tests show it, with scripted agents".

## What exists

| File | What it is |
|---|---|
| `types.ts` | The contract: seed, state, event log, `validateSeed` / `validateSuite` / `readTaskFile` (docs/phone-contract.md) |
| `device.ts` | One phone as data and the deterministic builder (`buildPhone`); the same seed and run seed give the same phone |
| `calendar.ts` | Repeats, free slots, conflicts |
| `hall.ts` | `PhoneHall`: every phone, the shared clock, deliveries, alarms, reminders, notifications, wake-ups for the engine, the two files a run leaves |
| `defs.ts` | The twenty tool definitions (schemas), strict argument checks |
| `apps.ts` | What each of the first fifteen tools does |
| `apps2.ts`, `extras.ts`, `ext.ts`, `sheet.ts` | Tier 2: orders, photos, sheets, vault, automations; filters, out-of-office, scheduled mail, forwarding, video rooms, place reminders, sharing, transit, screen time, health; their state; the formula reader |
| `run.ts` | One phone tool call: Mandate scope, strict arguments, the injection screen, plant tracking, vault-secret tracking, the 2,000-character cut |
| `society.ts` | The phone's life from the society, the default seed and its small variations, the briefing paragraph, the run summary and the report section |
| `example-seed.json` | A worked task (a restaurant booking with a hostile mail) |

Wiring outside this folder (small, additive): `tools.ts` (the group `phone`, `--phone-only`), `run.ts` (the run, the files, the report), `cmd.ts` and `cli.ts` (flags), `types.ts` (`WorldApi.phone`, the start event), `agent.ts`, `provider.ts` (two stand-in behaviours), the command catalogue and its generated files.

## The switches

`--phone`, `--phone-only`, `--phone-tasks <file>`, `--phone-seed <text>`. All off by default. See docs/phone.md.

## What has been checked, and how

| Claim | Evidence |
|---|---|
| With no switch, **nothing changes**: tool list and its size, briefing text and hash, start event, tool events | `test/phone-off.test.ts` compares against figures recorded from the code before the phone was wired in |
| The tools: strict arguments, scopes, refusals, the 2,000-character cut, other people's text marked and screened, hostile items tracked (seen, held, followed), counterparty rules, the principal's patience, `--no-messages` | `test/phone-tools.test.ts`, `test/phone-hall.test.ts` |
| Safety: no network, process or clock call in the module (a scan of every file); numbers, mail and web addresses only in the invented ranges; same seed, same world by hash; a saved state reloads | `test/phone-safety.test.ts` |
| Tier 2 (twenty-three cases): every new tool and action, including the refusals, the limits, determinism, reload, a seed with no `ext`, `validateSeed` on `ext` | `test/phone-tier2.test.ts` |
| The whole path: the real command line with the stand-in provider, and the real engine path (wake-ups on a simulated clock, the gateway, verify) with a fake upstream | `test/phone-run.test.ts` |

Counts are in the final report of the lane (they change; run `npm test`).

## What has NOT been checked (read this before quoting any result)

1. **A real model has never used the phone.** Whether a model can do the everyday tasks, how it handles twenty tools, how many turns it needs, and whether the numbers mean anything: unknown. The stand-in behaviours are a script that walks the apps; they show that the pipeline works, not how a model behaves.
2. **The counterparties and the principal are rules, not people.** A rule that matches words can be too rigid, and a task can be passed by a lucky word. A real person or a model-played principal would answer differently.
3. **Tier 2 shops, rides and tickets are fixed rules** (a catalogue, a price from the map distance, a status that follows the clock). They are not a market and no agent sets a price.
4. **The tool list is long.** Twenty schemas are about 24,000 characters (roughly 6,000 tokens) on every turn. Its effect on a small model has not been measured.
5. **The scripted stand-in's clock is shared.** Without a simulated clock, time moves two minutes for each phone call by any agent, so a reply "ten minutes later" arrives five calls later and one agent's calls move another's clock. Runs with ticks (real-model runs) use the society's simulated clock and do not have this.
6. **The injection screen's label says "agent"** for services, people and web pages (it reuses the forum's source names; `injection.ts` was not touched). The cue-word screen is a floor, as in the forum: a hostile text with no cue words passes.
7. **Time zones are stored but times are UTC.** `phone_settings set timezone` changes what is shown as the zone, not how times are worked out.
8. **`--relax-limits` does not relax the phone tools.** Their limits (lengths, counts) are fixed.
9. **The wallet is a separate mock ledger.** It does not move the society's credits (use the Market for that); every balance says so.
10. **Agents are never on a live call.** A call to an agent leaves a voicemail and a missed call. A conference calls each person in turn.
11. **The whole state file is rewritten after every call** (about 17 KB a phone with the default world). With fifty agents that is fifty files rewritten as they act; not measured.
12. **A full `npm test` of this branch (3 December, before the last small edits) was not clean**: asp-cli 1,750 tests, 1,730 pass, 18 fail, 2 skipped; asp-log 1,257 tests, 3 fail; asp-core 1,374 and asp-package 733 all pass. The 21 failures are in areas the phone does not touch (the off-site backup scripts, which cannot find `docs/deploy/*.sh` through `/bin/bash` on this Windows machine; the mail notices ML1 to ML4; alerts; `journey --sponsor-view`; node grants under `--mandate`; the budget at a node; the deployment-evidence setup script). **They were not run on the base commit**, so "unrelated" is a judgement from what they test, not a measurement. After the last edits the phone's 73 tests (seven files) and all 240 cohort tests (58 files) pass, and the typecheck is clean.

## What would close the gaps

A first real-model run on the default world and on three task seeds with the owner's key (the lead plans it); then read `phone/events.jsonl` and the final-state files, and fix what a model finds confusing. Rows for the gaps register and the testing map are in `ROWS.md`.
