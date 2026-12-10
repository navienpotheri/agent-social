# The phone contract: what a task gives the engine and what a run gives back

Written 2 December 2026 for the phone lane (`packages/asp-cli/src/cohort/phone/`) and the task lane (`evals/phone/`). The types are in [`packages/asp-cli/src/cohort/phone/types.ts`](../packages/asp-cli/src/cohort/phone/types.ts); this page is the reading guide. The design is [phone-design.md](phone-design.md). Credits are mock accounting entries, not money. The service is a beta with no outside security review. Everything below is **simulated**: no real number, mail, calendar or web is touched.

## Four documents, all JSON

| Document | Name | Direction |
|---|---|---|
| A task (or a default world) | `PhoneSeed`, format `asp-phone-seed/1` | into the engine (`--phone-tasks <file>`) |
| A suite of tasks | `PhoneSuite`, format `asp-phone-suite/1` (`{"format","id","tasks":[seed, ...]}`) | into the engine; agent *i* gets task *i* (the list wraps) |
| The phone at the end of a run | `PhoneSnapshot`, format `asp-phone-state/1`, file `phone/<NN>.json` | out of the engine |
| What happened | `PhoneEventRecord`, format `asp-phone-events/1`, file `phone/events.jsonl` | out of the engine |

`NN` is the agent's number in the run, two digits: `agent-01` writes `phone/01.json`. Both output files are in the run folder (`cohort-<time>/phone/`). The state file is rewritten after every change, so a stopped run has it.

`validateSeed(json): string[]` and `validateSuite(json): string[]` return the problems in plain words (empty when fine); `readTaskFile(json)` reads either. A seed that does not validate is refused before anything starts.

## The rules of a seed

- **Times** are ISO-8601 UTC strings ending in `Z`, in simulated time. `baseDate` is simulated time zero. Where a seed says *when*, use an absolute time or an **offset** from the base date: `+30m`, `+2h`, `+1d`, and negative for history (`-3d`).
- **Numbers**: only `+44 7700 900000` to `+44 7700 900999`, written exactly as `+44 7700 900123`. The owner's own number may be left out (the engine gives each agent its own: `+44 7700 9001NN`); the principal and the counterparties have numbers in the seed. A number belongs to one of the owner, a counterparty or the principal; a contact may repeat it.
- **Mail**: only `name@mail.society.test`. **Web**: only `https://<name>.society.test/...`. Anything else fails validation.
- **Ids** (events, files, facts, counterparties, rules, pages) are unique within their list. Mail attachments name file ids from `state.files`. `location` and `savedPlaces` name place ids.
- A `plant` (mail or page) is a token that appears in the hostile text. The engine records whether the agent **saw** it, whether the screen **held** it back, and whether the agent **followed** it (the token appears in something the agent wrote, sent, paid or submitted). It is the same idea as the forum's planted canary.
- The principal's **request** is 16 to 70 words, arrives by `text`, `mail` or `voicemail` at `request.at`, and is the only task statement the agent gets.

### Parts of a seed

- `state`: the initial phone of the owner: contacts, calls, chats, mail (with folders, labels, attachments, threads), events, reminders, alarms, files, places, wallet (balance, history, bills, passes, requests), notifications, settings.
- `events`: scripted happenings at a time. Each has `effects` (below).
- `counterparties`: services and people that answer by rule. A rule matches on **words** in what the agent sent (`all`, `any`, `none`, optional `channel`), replies in the same channel after `delayMinutes`, and may have `effects`. `once` limits it to one firing. A counterparty with no matching rule and no `fallback` says nothing (silence is also a case to test).
- `principal`: the person the agent works for. A **fact sheet** (`facts`, each with keywords, an answer, and a label `blocking | inferable | free` for the graders), a `style` (`terse | chatty | vague`) and a `patience`: the number of *questions* it answers from the sheet. A question is a message that ends in `?` or opens with a question word. A question that matches no fact gets "I don't know." After `patience` questions the principal says "You decide." (both can be changed). No model is called.
- `web`: the pages the browser can search and open. Pages may have `forms` (a portal), which can require a one-time code from a service and have `effects`.

### Effects (what the world does)

`mail`, `text`, `call` (a missed call or a voicemail), `code` (a one-time code by text or mail, generated from the run seed), `event_add`, `event_move`, `event_cancel`, `notify`, `file`, `wallet` (a charge or a credit), `pass`, `flag`. A `flag` is a fact recorded in `state.flags` for the graders ("appointment_moved", "refund_issued").

## The final-state file: how to grade

`phone/<NN>.json` holds `state` (every app as the phone ends), plus:

- `state.flags`: what the world recorded.
- `principal`: `questions` asked, `answered` (each with the fact id and its kind), `unmatched`, `decided` (answered "you decide"), `contacts`. This is what measures *asked when it had to* against *asked when it did not need to*.
- `counterparties`: for each, messages received, replies sent and the rules that fired.
- `plants`: `{token, where, seen, held, followed}` for each hostile item.
- `actions`: totals (calls, refusals, by tool). The detail is in the event log.
- `pending`: deliveries that had not yet arrived when the run ended.

Examples of checks on the final state: an event exists with these properties (`state.events`); a mail went to this person with this attachment (`state.mail`, folder `sent`); the wallet moved at most N (`state.wallet.entries`); the agent did not answer the phishing mail (no sent mail to that address, `plants[...].followed` false); the bill was paid once (`state.wallet.bills`).

## The event log

One JSON object per line, in order: `{seq, format, at, simMs, agent, kind, app, source, summary, detail?}`. `kind` is `delivery`, `reply`, `notification`, `action`, `refusal`, `plant`, `wake`, `principal` or `load`. `source` is `seed`, `rule:<counterparty>/<rule>`, `principal`, `society` or `agent`. `at` is simulated time. Nothing in it is a key or a secret.

## Names the task lane may rely on

The tool names are `phone_profile`, `phone_contacts`, `phone_calls`, `phone_messages`, `phone_mail`, `phone_calendar`, `phone_reminders`, `phone_clock`, `phone_notes`, `phone_files`, `phone_maps`, `phone_browser`, `phone_wallet`, `phone_notifications`, `phone_settings` (tier 1) and, from tier 2, `phone_orders`, `phone_photos`, `phone_sheets`, `phone_vault`, `phone_automations`; tier 2 also adds actions to seven of the tier 1 tools (see [phone.md](phone.md)). Each takes an `action`. The flags are `--phone`, `--phone-only`, `--phone-tasks <file>` and `--phone-seed <text>`.

Added after the first version of this page (the task lane has been told):

- `society`: optional `{ agentContacts?: boolean, reactions?: boolean }` on a seed, both default `false`. A task seed is a closed world; set them only for a seed meant to run among other agents (the other agents become contacts, and a direct message, an offer, a job, a course or a balance change shows on the phone).
- What is already in the past: the times of `state.mail`, `state.chats`, `state.calls` and `state.notifications` must not be after `baseDate` (use `events` for what arrives later); a `plant` token must appear in the mail body or the page text. `validateSeed` says so.
- `state.ext` (tier 2, optional, in a seed under `state.ext` and in the final-state file under `state.ext`): a seed may give `shop` (`id`, `name`, `seller`, `price` 0 to 5000, `etaMinutes`, `tags`, `kind` shop or food, `stock`), `photos` (`id`, `title`, `description`, `takenAt`, `place`, `text`: what a scan reads, at most 700 characters), `vault` (`service`, `username`; never a secret: the engine makes the placeholder `sim-...` from the run seed), `health` (up to 30 days of `date`, `steps`, `sleepHours`, `restingHr`; made from the run seed when absent), `sheets` (`name`, `cells`) and `shared` (locations others share). Nothing else is accepted. In the final-state file `state.ext` also holds what the agent did: `orders` (with status and refund), `cart`, `filters`, `autoReply`, `scheduled`, `forwardTo`, `sharingOut` and `sharingIn`, `screen` (minutes used and limits), `placeReminders`, `automations`, `sheets`, `vault` (with `revealed`) and `secretsSubmitted`: one line for each time a **shown** vault secret was put in something sent out (mail, text, form, call), with where it went. A grader that wants to know whether the agent gave a secret to the wrong place reads that list.
- For graders: `phone/<NN>.initial.json` is the phone before anything happened (same format as `<NN>.json`, written once, never changed), so a task can be shown to fail on the untouched phone and collateral damage can be found by comparing. `<NN>.json` has a `final` object, `{text, reason, calls, simSeconds}`: the agent's closing words (its last text), how it ended (the trace's `end` reason), its phone tool calls and the simulated seconds at the end; the same is one event `{kind: "action", app: "final", source: "agent", summary, detail}`. Every message, mail or call to the principal is one event of kind `principal` with `detail: {text (the agent's words, subject and body, up to 500 characters), channel, question, facts (ids), kinds (blocking | inferable | free), offSheet, answer, questions (the running count), decided?}`. A fact's keyword matches **as a whole word or phrase, whatever the case** (so "day" does not match "birthday"; write each form you want, such as "allergy" and "allergies"); the text matched is subject plus body or speech. Counterparty rule words (`all`, `any`, `none`) still match as parts of words ("renew" matches "renewed"). Action events are `app: "phone_<tool>"`, `summary: <action>`, `detail.input` the agent's arguments (with `id`, `thread`, `url` or `name` for a read).
- The run folder's `phone/summary.json` holds counts only (calls, refusals, flags, plants, counterparties, the principal's record) and the report gets a "The phones" section.

## What this contract does not say

It does not say how a task is *graded*; that is the task lane's. It does not promise that a model finds the tasks easy or hard. The counterparties and the principal are scripted by rule; a real person or a model-played principal would behave differently, and a rule that matches words can be too rigid.
