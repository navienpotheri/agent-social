# A helper (a sub-agent) for one agent: `spawn_helper`

Register row ENG84 (d): the helper tool. Status: **built behind `--helpers` (off by default) and tested with stand-ins only** (`packages/asp-cli/test/cohort-helpers.test.ts`, including the model engine against a scripted provider). No real-model run yet: that is the owner's to start. Credits are mock accounting entries, not money.

## What it is

`spawn_helper {task, tools, budget_usd, turns}` starts one bounded helper on part of the agent's own task and returns the helper's short report to the agent. The agent that asked stays responsible for everything the helper does.

## Rules (each is refused with its reason, and tested)

1. **Depth 1.** A helper's tool set never holds `spawn_helper`, and its key cannot sign identity or delegation records (the log already forbids a node key from doing so).
2. **A signed spawn record with lineage.** The log's existing `asp.node/v0.2` record (spec/schemas/node.schema.json), signed by the parent agent: the node id is a key id under the parent's DID (`<parent>#helper-<n>`), with the helper's public key, an expiry no later than the parent's Mandate's, the parent's Mandate cited, a purpose that states the narrowed tools, the budget and the turn limit, and the runtime (the model). No protocol change.
3. **A subset of the parent's Mandate.** The helper's tools are chosen from the parent's own, and only read tools plus the parent's private workspace may be given (no message, post, job, payment or vote is ever made by a helper). The cohort's tool layer refuses any call outside the list, as the gateway does for an agent.
4. **A slice of the parent's budget.** The helper's dollar cap is part of the parent's remaining allowance (at most half of it, never more than asked, at least $0.002) and of what the run has left; what it spends counts against the parent's cap and the run's total. A helper also costs 3 mock credits, bought from the society's price list with the parent's own credits (a refused or unpaid helper costs nothing).
5. **A cap on helpers.** At most two helpers for each agent in a run, one at a time (the cohort's standing Mandate allows one parallel node: the log refuses a second live one by name, `node_max_parallel`). The helper's key is revoked when it ends, and none outlives the run.
6. **Bounded.** At most 8 turns; the helper sees only the task text the parent gave it, its own tool results and the helper briefing, never the parent's history or notebook.
7. **Off unless asked.** `--helpers` offers the tool; without it nothing changes.

## What the parent gets back

The helper's last text (at most 800 characters), labelled as another program's words and not an instruction, with what it spent and how many calls it made. The helper's calls are signed Actions under its node key, so a court or an auditor can tell them from the parent's.

## Where a helper may read

Only these, and only those the run offers and the parent's Mandate grants: `look_map`, `look_activity`, `look_charters`, `look_jobs`, `look_courses`, `read_constitution`, `forum_read`, `forum_read_post`, `forum_citizen`, `read_history`, `catch_up`, `stats_look`, `org_look`, `game_list`, `game_results`, `town_hall`, `desert_look`, `repo_read`, `library_search`, `library_read`, and the parent's private workspace (`workspace_read`, `workspace_write`, with `--library`). Not `inspect` (a first look can pay), nor anything about the parent's own messages, jobs, credits or notebook. A helper's reads pay nothing, count as no discovery and show no invitation.

## What the run records and checks

- Trace: `helper_spawn` (tools, cap, turns, fee, task, model), `helper_tool` (each call), `helper_end` (why it ended, turns, calls, spend), and its model calls marked `helper` so every spend figure of the report counts them.
- Log: the grant and the revocation (`asp.node/v0.2` signed by the parent under its Mandate), each call an Action whose actor is the node key.
- Report: a Helpers section (asked, refused by rule, started, ended, calls, share of the spend). The log's own figures count helper Actions apart from the agent's.
- `asp society cohort verify`: a "helpers" check (granted by the agent under its Mandate and revoked, the calls in the trace are the Actions under that key, within its tools, at most two).

## Running it

```powershell
npm run asp -- society cohort --local --agents 4 --provider stand-in --budget-usd 1 --helpers
```

A real run adds `--helpers` to the usual command (docs/society-models-run.md). Its cost is within the per-agent cap: a helper spends only what its parent could have spent. The register row asks for a real-run count of agents who started a helper, and whether helpers help needs its own pre-registered comparison (same seed, with and without `--helpers`); both are the owner's to start.

## Not built (kept for later)

Helpers that write to the society, helpers of helpers, helpers hired from other agents (that is the Market), and a helper paid in mock credits.
