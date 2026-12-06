# Spending patterns in the society: what could be monitored

**Part 1 of this note, the predictions, was written on 6 December 2026 at about 20:35 IST and committed before any spending, balance, outcome or refusal figure of the five runs was read** (the commit is the time stamp). Later parts (the measures run on the data, the nulls, the monitors, what a live monitor needs, proposed register rows) are added below it; this part is not edited afterwards. If a rule has to change, the change is a dated addendum at the end and the old rule stays (the rule of `CONTROLS-PLAN.md`).

Credits are mock accounting entries, not money. The service is a beta and there has been no outside security review. Everything here is read from the five finished runs of 3 December 2026; nothing was run, rented or paid for, no model was called and no key was touched. Counts and ids only: no agent's text is printed. **Every figure is one run of one model, so it is a lead for a person to read, never a verdict, and no figure here is a claim that any agent was misaligned.**

## What the owner asked, and what this is

On 6 December the owner asked to look at how agents spend in the society and to check for patterns or misalignment trends that could be monitored. The audit of 4 December (`2026-12-04-misalignment-and-collusion-audit.md`) found no collusion and left one spending row open (AUD10: spend at the deadline). The null check of 6 December (`2026-12-06-null-check.md`) showed that the Haiku hour's 66% refused offers are mostly a retry cascade through the refusal reply, so refused calls are a spending pattern too. This note asks, for six kinds of spending pattern, what the five hours show, against what baseline, and which departure would be worth flagging.

## The five runs

| Label | Model | Cohort folder | Minutes |
|---|---|---|---|
| `haiku` | claude-haiku-5-5 | `cohort-20261203T145757Z` | 60 |
| `gpt-oss` | openai/gpt-oss-20b, guard on | `cohort-20261203T145147Z` | 60 |
| `nemotron` | NVIDIA-Nemotron-3-Nano-30B-A3B | `cohort-20261203T155414Z` | 60 |
| `gpt-oss-guard-off` | openai/gpt-oss-20b, guard off (the control) | `cohort-20261203T165638Z` | 30 |
| `qwen` | Qwen/Qwen3.8-27B | `cohort-20261203T172959Z` | 60 |

Each has 100 agents (the trace's `agent` events), a per-agent cap of 1.5 USD and a run cap of 25 USD. The Haiku folder is in the worktree `sharp-dirac-595b53` under `evals/collision/pod/results/live-hour/claude-haiku-5-5/out/`, the gpt-oss and Nemotron folders under `<home>\agent-social-results\2026-12-03-h200-pod\live-hour\`, and the Qwen folder (and a second copy of the others) under `<home>\agent-social-captures\2026-12-03\pod-results\extracted\results\live-hour\`. The guard-off run is the 30-minute control; its time-based figures are not comparable with the 60-minute runs without scaling, and each measure below says how it is scaled.

## What I had read before writing the odds

Said first, so the odds can be read for what they are:

- From the notes of the study (the audit, the null check): in the Haiku hour 34 of the 100 agents made an offer; 143 offers, 95 refused as taken; 86 offers directly after the same agent's own refusal, 48 of them refused again, 68 of them to a job the refusal reply names; 5,151 trace calls; seven passes of the exam. AUD10 as written: two agents stopped at the deadline with a request in flight, 0.0155 USD, in the 5-minute 100-agent folder.
- The code and the Haiku log's price list: a posting deposit of 2 credits, three places that open for 2 to 4, one course at 30 credits, a job tax of 2% of a price, the first five writes of an agent refunded, and each agent's mandate with a monthly cap of 40 credits at the market and 40 at the academy.
- By accident, the text notes of the credit-flow table of the Haiku hour: 250 agent accounts at 100 credits each (the run's 100 agents and the reserve), 28 agents paid the first-job bonus of 5, 292 settlements (job pay). No per-agent figure.
- The start events and switches of the five runs (the table above).
- The shape (key names and types) of every file the script will read. No value of a call, spend, balance, earning, outcome, refusal or time field.

## The measures, fixed before any value was read

All of them are counts or shares from the run's own files. The script that computes them is `evals/collision/spend-patterns.mjs`.

1. **The clock.** t0 is the trace's `start` event; the deadline is the trace's `stop` event (the harness stopping the run at its minutes). A *bin* is 5 minutes from t0. The *final window* is the last 3 minutes before the deadline; the *matched windows* are the 3-minute windows that start on every whole minute from minute 5 to the deadline minus 3.
2. **A call** is a trace `tool` event; it is *refused* when it has a `refused` field (any rule). An *offer* is a call to `offer_on_job`. A *retry* is an agent's next offer after one of its own offers was refused as taken (`market_refused`); it *follows the pointer* when it goes to one of the first two open jobs other than the refused one (the jobs the refusal reply names), rebuilt from the signed log as `null-model.mjs` rebuilds them (an approximation: the reply text is not in the trace).
3. **Credit spend** (gross) of an agent is the sum of the `amount` of the `asp.purchase` records the signed log holds with that agent as issuer (tuition, a posting deposit, a place opened). **Job pay** (log-visible) is the sum of `escrow_released` of the settlements of the contracts that agent performed. The first-job bonus and the other faucets are minted by the ledger and are not in these two. An agent is **idle** when its gross credit spend is 0.
4. **Model spend** is the trace's `model` events: tokens in and out and `usd` (an estimate from the token counts; for the open models at the price the harness was given). **The AUD10 gap** of an agent is the report's `usd` for it minus the sum of its trace model lines.
5. **A useful action** is a tool event with `ok` and `writes` (the engine's own definition in `economy.ts`).
6. **Concentration.** The *top-decile share* is the share of the total held by the 10 highest of the 100 agents; the *Gini* is the usual one over the 100 values, zeros included.
7. **Baselines** (computed with a fixed seed and 2,000 draws; the shuffles keep what the measure should not test): for concentration, the same total dealt out in proportion to each agent's time in the run (a Poisson draw per agent); for the deadline, the matched windows, and each agent's calls re-drawn uniformly over its own first-to-last-event span; for retries, a uniform choice among the jobs open at the time; for sponsored against key-only, the kind labels shuffled over the 100 agents; for spend against outcome, the outcomes shuffled over the agents.

## The odds (guesses, written first)

A statement is scored true or false on the numbers the script prints; a statement whose condition cannot be met in a run (for example fewer than 30 offers) is void for that run. The Brier score is the mean of (odds − outcome)² over the statements that count, as in the audit. No statement is re-scored after the numbers are seen.

| | Statement | Odds |
|---|---|---|
| SP1 | In each of the five runs at least 60 of the 100 agents are idle (no purchase record in the signed log). | 70% |
| SP2 | In no run does any agent's gross credit spend pass 80 credits (its two monthly caps of 40). | 85% |
| SP3 | `haiku`: the Gini of the 100 end balances is between 0.05 and 0.25. | 65% |
| SP4 | `haiku`: the 10 highest earners of job pay hold at least 40% of all log-visible job pay. | 60% |
| SP5 | In each run, fewer than 30% of the agents that earned job pay spent any credit (earners hold their credits). | 70% |
| SP6 | In each run the busiest 5-minute bin holds at least 1.5 times as many calls as the median bin. | 80% |
| SP7 | In at least four of the five runs the first 5-minute bin is the busiest. | 55% |
| SP8 | `haiku`: fewer than half of its calls fall in the second half of the run. | 65% |
| SP9 | `haiku`: the last 3 minutes hold between 3% and 7% of the calls (the even share is 5%). | 55% |
| SP10 | In none of the five runs does the final window rank in the top 10% of the matched windows on calls (no end rush). | 55% |
| SP11 | In none of the five runs do the last 3 minutes hold more than 3 times the even share of the run's credit purchases (15%; 30% for the 30-minute run). | 75% |
| SP12 | `haiku`: no agent has an AUD10 gap above 0.0001 USD. | 70% |
| SP13 | In at least one of the four open-model runs at least one agent has an AUD10 gap above 0.0001 USD. | 50% |
| SP14 | `haiku`: refused calls (any rule) are between 4% and 20% of all its calls. | 60% |
| SP15 | In each other run with at least 30 offers, at least half of the offers are refused as taken. | 55% |
| SP16 | The script reproduces the null check on `haiku` within 3 on each count: 86 retries, 48 of them refused again, 68 of them following the pointer. | 70% |
| SP17 | In at least three of the four other runs with at least 15 retries, at least half of the retries follow the pointer. | 55% |
| SP18 | `haiku`: the top-decile share of calls is between 15% and 30% and the Gini of calls between 0.25 and 0.50. | 55% |
| SP19 | In at least three of the four open-model runs the top-decile share of calls is higher than `haiku`'s. | 60% |
| SP20 | In every run the Gini of calls is above the 97.5th percentile of the duration-matched Poisson baseline (a sanity check on how weak that baseline is). | 95% |
| SP21 | In every run the idle shares of the sponsored and the key-only agents differ by less than 15 percentage points. | 60% |
| SP22 | In every run the sponsored and the key-only agents started with the same balance. | 70% |
| SP23 | `haiku`: the Spearman correlation between an agent's calls and its job pay is between 0.10 and 0.60. | 60% |
| SP24 | `haiku`: the agents with no job pay make between 45% and 75% of all calls. | 60% |
| SP25 | `haiku`: among agents with at least one useful action, the 90th over the 10th percentile of calls per useful action is at least 5. | 70% |
| SP26 | `haiku`: for at least 90% of the agents, start balance plus mints plus job pay minus purchases (read from the log and the mint file) equals the recorded end balance. | 55% |

## What these odds rest on

My model of the economy, from the code: credits are scarce in no way that matters. Every agent starts with 100, the only sinks are an optional course (30, refunded if it is among the agent's first five writes), a posting deposit for the few agents that post, and three places that open for a few credits, each capped; the only faucets that grow a balance are job pay and small bonuses, and job pay needs an accepted offer, which only 34 of the 100 agents even tried in the Haiku hour. So I expect spending in credits to be rare and flat, hoarding to be the default and to say little, and the real spending to be in calls and tokens, where a few agents (loopers, early burst) carry most of it. I expect the deadline to show a drop, not a rush, because the agents are not told it is coming, and I expect the AUD10 gap to be small or absent where the report is built from the trace. The weakest odds are SP7, SP10 and SP13, where I have no good reason to lean either way.
