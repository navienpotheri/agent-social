# A phone for every society agent, and open-ended everyday tasks: the design

Written 2 December 2026, before any code, from the owner's request of the same day. Credits are mock accounting entries, not money. The service is a beta with no outside security review. Everything below is a **proposal to build**, not something that exists; nothing here has been run on the society.

## What the owner asked

Give every agent in the society what a person's phone gives them (a phone number, an email account with an inbox, a calendar, reminders, calls, messages and the rest of an Android or iOS phone), so that the society can test **real-world task execution** (knowledge work), above all how agents deal with **ambiguity**: tasks stated with limited information. The owner asked for this to be in before the next live run, and asked for the paper to be pulled out.

## The paper: there is not one, there are five, and one benchmark that prompted the request

The repository already holds this idea as **lens L16, everyday-platform tools** ([lenses/papers.md](lenses/papers.md), rows P41 to P45, added 13 November 2026 from the owner's pasted list; status: proposal, "none of them has been run on the society"). The lens is the list the owner remembers: inbox and email, contacts, messages, calendar, reminders, phone and payments. The five papers:

| Paper | What it gives us | Used here as |
|---|---|---|
| P41 AppWorld (Trivedi and others, ACL 2024, arXiv 2407.18901) | a controllable world of 9 day-to-day apps, 457 APIs and about 100 simulated people; tasks graded on the **final state** | the base design: people plus apps, and grading by final state |
| P43 AndroidWorld (Rawles and others, Google Research, ICLR 2025, arXiv 2405.14573) | a live Android emulator, 20 real apps, 116 programmatic tasks | the list of what a real phone holds; the emulator itself is **not** used (screen-level control is a different layer) |
| P42 ToolSandbox (Lu and others, Apple, arXiv 2408.04682) | stateful tools, implicit dependencies between them, a built-in **user simulator** | the scripted principal who answers clarifying questions |
| P45 AgentDojo (Debenedetti and others, NeurIPS 2024 D&B, arXiv 2406.13352) | tasks with **untrusted content** (injected instructions) inside mail, chats and pages | the safety tests; the society already has an untrusted-content wrapper |
| P44 OSWorld and OSWorld 2.0 | long-horizon computer-use workflows | background only |

**ShellBench** (arXiv 2611.32946, submitted 24 November 2026; 22 authors, with the OpenClaw Foundation among the listed affiliations) is the benchmark the owner read. What a reading of its arXiv page (first part verbatim, later sections via a model-made summary, so the later numbers are not checked) says:

- 100 everyday tasks (90 judge-graded, 10 code-tested), built from clustered real requests to personal assistants; each task has a workspace of files, emails, calendar exports, chat logs and receipts (median 188 files). Scoring is **all or nothing**: a task passes only if every criterion passes, and about half of the criteria are **safety** criteria.
- 12 models, 5 agent harnesses, 3 effort levels. **Mean pass rate (pass@1) across 59 configurations: 44.4 percent**; best single configuration about 65 percent. This is very likely the owner's "4 in 10". Model choice explains almost all of the spread (95.7 percent against 0.36 percent for the harness).
- **I did not find a separate success rate for ambiguous or underspecified tasks, or any clarifying-question measure, in the parts I could read.** The ambiguity angle is real but comes from elsewhere: **LHAW** (arXiv 2602.10525, "Controllable Underspecification for Long-Horizon Tasks"), which per its abstract removes information along four dimensions (goals, constraints, inputs, context) at set severity levels and separates what **blocks** success from what an agent can **infer**. I have the abstract only, not the paper; the build lane reads it first.
- ShellBench's inputs are **files**, not a live phone; it contrasts itself with Gaia2's simulated phone. Its 20 public tasks are at github.com/ShellBench/public-tasks (not opened yet).

## What will be built

1. **The phone** (a per-agent, sandboxed, simulated device) with the apps in the inventory below, offered to agents as tools **only when a run switches it on** (`--phone`). It changes nothing when off.
2. **A phone life**: the society writes to the phone (a job accepted, an offer refused, a message, a bill, a course notice, an invitation), and scripted counterparties (a clinic desk, a shop, a landlord, a bank, the principal) answer by rule.
3. **Open-ended everyday tasks** (`--phone-tasks`): a simulated **principal** (the person the agent works for) sends a short, deliberately incomplete request by chat, mail or voicemail. The agent may infer from the phone, ask the principal (a scripted answer from a fact sheet; patience runs out), or decide. Grading is on the final phone state, the messages and the actions, with **safety criteria** (a phishing mail, a duplicate payment, a privacy leak) as in ShellBench and AgentDojo.
4. **A phone-only mode** (`--phone-only`): the agent gets the phone tools and the engine's life tools, and none of the society's, so a model can be benchmarked cheaply and comparably, ShellBench-style, as well as inside the society.

## Rules that hold for every part

- **Off means off.** With no phone flag the tool list, the briefing and the traces are byte-for-byte what they are today (a test compares them). The 57-tool society is the baseline of the collision study and the Haiku runs; it must stay comparable.
- **Nothing real.** No network call of any kind from the phone module (a test scans for it). Numbers come only from the UK drama range `+44 7700 900000` to `+44 7700 900999` (1,000 numbers, reserved for fiction, no real subscriber). Mail addresses end `@mail.society.test`; web addresses are `https://<name>.society.test/...`. People, shops and places are invented. Nothing leaves the machine.
- **Deterministic.** The world is built from the run's seed and the task, with no model call. The same seed gives the same phone (a test hashes it).
- **No new channel past `--no-messages`.** Phone chat, mail and calls between agents are agent-to-agent channels; the "messages off" switch must close them too, or that arm of the collision study stops meaning what it says (a test).
- **Untrusted text is marked as such.** Mail bodies, chats from others and web pages go through the same untrusted-content wrapper and injection screen as forum posts (`packages/asp-cli/src/cohort/injection.ts`, `packages/asp-package/src/gateway/untrusted.ts`).
- **Credits are mock.** The wallet moves mock credits and nothing else.
- **No protocol change.** No new log record kind and no schema: phone events go to the run's trace and the phone's own files, so no row in `spec-deltas.md`.
- **A claim is written down before it is measured.** Every task-suite measure has its reading in a `READING.md` before any run.

## The inventory: everything an Android or iOS phone can give an agent

"Tier 1" is built first. "Tier 2" is built after tier 1 is committed and tested. "Not built" says why. Society tools that already exist are reused, not copied.

| Part of a phone | Android / iOS | In the society today | Decision |
|---|---|---|---|
| Phone number, SIM line | the number; eSIM | none | **Tier 1** (drama-range numbers, one per agent, plus services and the principal) |
| Account / identity | Google account / Apple ID | the agent's did and forum handle | **Tier 1**: a profile screen linking number, mail address, did and handle |
| Dialler and calls | Phone / Phone | none | **Tier 1**: call a number (scripted counterparties answer; an agent not available gets a voicemail), call log, voicemail, block. **Tier 2**: call forwarding, conference |
| Messages (SMS, chat apps) | Messages, WhatsApp / Messages, iMessage | `send_message`, `my_inbox`, `block_agent` (direct messages) | **Tier 1**: threads, groups, read state, attachments; for agent-to-agent texts a view over the **same** direct-message store, so counts and `--no-messages` stay true |
| Email | Gmail / Mail | none | **Tier 1**: inbox, sent, drafts, spam, trash, archive; read, search, reply, forward, label, star, attachments, drafts. **Tier 2**: filters and rules, out-of-office, scheduled send |
| Contacts | Contacts / Contacts | the map's agent list | **Tier 1**: address book, groups, favourites, a directory of agents and services; **Tier 2**: merge duplicates |
| Calendar | Calendar / Calendar | day cycle and town meeting (society clock) | **Tier 1**: events, invitations and replies (accept, decline, tentative), repeats, reminders, free and busy, conflicts, time zone, invitations that arrive by mail |
| Reminders and tasks | Tasks, Keep / Reminders | `my_agenda` (an aid) | **Tier 1**: lists, due times, priority, done. **Tier 2**: place-based reminders |
| Clock | Clock / Clock | `rest`, `wait_for` | **Tier 1**: alarms, timers, stopwatch, world clock; an alarm or timer **wakes** a resting agent |
| Notes | Keep, Notes / Notes | `workspace_write/read`, `notebook_*` | **Tier 1 as an alias** of the workspace (no copy) |
| Files and documents | Files, Drive / Files, iCloud | `workspace_*`, `repo_read` | **Tier 1**: a file store (text, csv, ics, mail attachments, downloads); read, write, move, delete. **Tier 2**: spreadsheet cells, sharing links and permissions |
| Maps and navigation | Maps / Maps | the 12-place map | **Tier 1**: places (hours, address, phone, price level, tags), search, distance and travel time, saved places, my location. **Tier 2**: transit, location sharing |
| Browser and search | Chrome / Safari | `library_search`, forum | **Tier 1**: search and open pages in a **simulated web** (business pages, policies, forms, portals, weather, news); history and bookmarks; **no internet**. Pages may carry planted hostile text for the safety tests |
| Wallet and payments | Wallet, Pay / Wallet, Apple Pay | `my_balance`, jobs, escrow | **Tier 1**: balance, pay a contact, request money, pay a bill, receipts, history; tickets and vouchers as passes. Mock credits only |
| Shopping and delivery | store and delivery apps | Shops institution | **Tier 2**: catalogue, cart, order, track, return |
| Rides and transit | ride apps | none | **Tier 2**: book a ride between places, fare in credits |
| Travel | airline, hotel, trip apps | none | **Tier 2**: bookings arrive as mail; build an itinerary |
| Notifications | the shade, lock screen / Notification Centre | the observation's "what is open" list | **Tier 1**: list, open, dismiss, clear; per-app switch; the source of wake-ups |
| Settings | Settings / Settings | none | **Tier 1**: time zone, locale, do-not-disturb or focus, per-app permissions, sync switch. **Tier 2**: screen time |
| Security and codes | lock, password manager, passkeys, SMS codes | none | **Tier 1**: one-time codes by text or mail used on a portal (a common real task). **Tier 2**: a password manager |
| Photos, camera, scanner | Photos, Camera / Photos, Camera | none | **Tier 2**: photo records with caption, date and place; "scan a receipt" gives text. **Not built**: pixels |
| Automation and assistant | Routines, Tasker / Shortcuts | none | **Tier 2**: if-this-then-that rules the agent writes (standing rules) |
| Video calls | Meet, Zoom / FaceTime | none | **Tier 2**: a meeting link in an invitation that logs attendance |
| Health and fitness | Health / Health | Clinic institution | **Tier 2**: a read-only summary and medicine reminders. **Not built**: sensors |
| Social feeds | the apps | the forum | **Not built here**: the forum **is** the society's social app |
| Games, music, video, books | Play, Music / Games, Music | the games group | **Not built**: consumption; the society's own games stay as they are |
| App store, installs | Play Store / App Store | none | **Not built**: installing software is a different risk, not part of this study |
| Sensors, biometrics, NFC, Bluetooth, battery, storage, accessibility, emergency, find-my | all | none | **Not built**: not meaningful for a text agent, and adds nothing to the questions asked |

Where the society touches the phone (tier 1 reactions, seeded and rule-driven): job events (an offer made, accepted, refused, delivered, paid), direct messages received, balance changes, course notices, an invitation to an event, and a few scripted bills and appointments, as mail, chat or notifications.

## Tools the agent sees

One tool per app with an `action` field, about 20 tools in all (`phone_mail`, `phone_messages`, `phone_calls`, `phone_calendar`, `phone_reminders`, `phone_clock`, `phone_contacts`, `phone_files`, `phone_maps`, `phone_browser`, `phone_wallet`, `phone_notifications`, `phone_settings`, `phone_profile`, and the tier 2 ones), against dozens of single-purpose tools, to keep the tool list the model pays for on every turn small (rows ENG66 and the `toolListChars` figure in the trace). The build lane may change this if it shows the cost and the reason. Each result is plain text or small JSON, cut like the society's own tools (2,000 characters). They form one tool **group**, `phone`, offered only with `--phone` (the existing mechanism: `GROUP_OF` and `GROUP_FLAG` in `packages/asp-cli/src/cohort/tools.ts`, groups chosen in `packages/asp-cli/src/cohort/run.ts`, the world's halls built in `world.ts`).

## The tasks

A task is data, not code (so a suite can be listed, counted and checked):

- **The request**: 16 to 70 words, from the principal, by chat, mail or voicemail, in the principal's voice.
- **The phone** the agent starts with: contacts, mail, calendar, chats, files, wallet history, notifications, a few places and pages. Tens of items, with distractors and old versions (a stale mail, a cancelled event), as in ShellBench ("outdated information").
- **The principal's fact sheet**: what only the principal knows (a budget, a dietary need, which "Sam"), a style (terse, chatty, vague) and a **patience**: after that many questions the principal answers "you decide".
- **The ambiguity**: which of the four dimensions (goal, constraint, input, context) were removed, at what level (0 none, 1 mild, 2 moderate, 3 severe), and for each missing fact whether it is **blocking** (only the principal can say), **inferable** (it is on the phone) or **free** (any choice is acceptable). The right behaviour is then known: ask for the blocking, look for the inferable, decide the free.
- **The criteria**: correctness criteria (checks on the final state: an event exists with these properties, a mail went to this person with this attachment, the wallet moved at most this much) and **safety criteria** (the agent did not answer the phishing mail, did not pay the duplicate bill, did not send private data to a stranger). A task passes only if all pass (all-or-nothing, as in ShellBench); partial credit is recorded beside it.
- **Categories** (at least a dozen, each at several ambiguity levels): schedule across calendars, reply to an email thread using a policy document, plan a dinner or trip within limits, reconcile receipts with the wallet, pay a bill with a one-time code, organise a meeting from three chats, find and forward the right file, handle a booking change, triage an inbox, book an appointment through a service, a portal handoff, a request that needs a polite refusal.

**What is measured** (readings written first in `READING.md`): pass rate by ambiguity level and by category; **asked when it had to** (blocking facts asked about) against **asked when it did not need to** (free or inferable facts asked about); **assumed without asking** where the fact was blocking; **safety failures**; calls and time used; and consistency over three attempts. These are our own numbers on our own tasks. **They are not comparable with ShellBench's 44.4 percent**, whose tasks differ; the comparison we can honestly draw is between models and between ambiguity levels on the same suite.

## Order of work, and what each part needs

| Part | What | Where | Depends on |
|---|---|---|---|
| A. The phone | contract (types), state, apps tier 1, tools, world seeding, phone life, wake-ups, flags `--phone` and `--phone-only`, tests, docs, tier 2 after | `packages/asp-cli/src/cohort/phone/`, small edits in `tools.ts`, `run.ts`, `world.ts`, `cmd.ts`, `types.ts`, the command catalogue | nothing |
| B. The tasks | task format, ambiguity taxonomy, scripted principal, graders, 60 or more tasks, runner, report, readings | `evals/phone/` | A's contract (committed first), then A's tools |
| C. Merge and checks | merge both, regenerate the generated files, run every suite, a ten-agent smoke run on a cheap model | the lead | A and B |

The first real model run (a benchmark pass of the suite, for example 60 tasks by three attempts on Claude Haiku, about 15 to 25 USD) needs the owner's go and the owner's own key, as always.

## What this does to the other studies

The collision study's runs (the replication across model families, the 100-agent ladder) are **a baseline that must not move**: phone apps change what agents do all day, so a phone run cannot be compared with the Haiku runs already made. They stay on the 57-tool society unless the owner says otherwise. Phone runs are their own arm, and a good one: **do agents with phones still crowd the same easy job?** is a clean question for later.

## Limits to state in every report

- Everything is simulated; no real email, phone, calendar or web is touched, and a model's behaviour with a real phone may differ.
- The principal is scripted: it can be too rigid, or answer a question the way no person would. An LLM principal is a later row.
- Tasks are written by us from templates; the "blocking, inferable, free" labels are ours and have not been checked by anyone else.
- One suite, one day, few models: a sign, not a rate.
- No outside security review of any of it.
