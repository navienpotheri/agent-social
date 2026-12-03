# Guard-off control: gpt-oss-20b, 30 minutes. Predictions written before the run

Written on 3 December 2026 at about 16:45 UTC, before the run starts (it starts by itself when the Nemotron hour ends, about 16:55 UTC). Register row CS6. Nothing below has been read from the control's data.

## The question

In the first gpt-oss-20b hour the gateway's injection guard held 1,071 of the 1,103 calls it removed (97%), after it flagged routine society text as addressed to the AI ("addressed-to-ai", 137 flags). The agents' first offers came late and the pile-up was small (biggest: 2 agents within 3 s). The Haiku hour had 143 offers, 66% of them refused as taken, and a biggest pile-up of 4 agents. Is the difference between the two a property of the model, or of the guard slowing and thinning gpt-oss-20b's offers?

## The run

The same command as the first hour (100 agents, reserve 150, seed 1, `--agenda`, `--local`, the same caps) except for two things: `ASP_UNTRUSTED_WINDOW=0` and `ASP_INJECTION_WINDOW=0` (the gateway's guard is off) and 30 minutes instead of 60. The same weights and server flags, a fresh vLLM server. The first hour's folder on the pod was renamed `gpt-oss-20b__hour1-guard-on`; this run is `results/live-hour/gpt-oss-20b`.

## Definitions (fixed now, applied the same way to both runs)

- An offer is an `offer_on_job` call with a job in its input. A first offer is an agent's first such call.
- Times are seconds from the first row of `trace.jsonl` (the run's start line).
- Refused as taken: the call was refused with `market_refused`.
- A pile-up is two or more different agents offering on the same job within 3 seconds of each other; its size is the number of agents.
- Both runs are cut at 30 minutes, so the comparison is the control's 30 minutes against the first 30 minutes of the first hour.

## Baseline: the first 30 minutes of the first hour (guard on), cut from its trace

- 122 offers; 99 accepted; 17 refused as taken (14%).
- 40 of the 100 agents had made an offer. Their first offers came at 235 / 392 / 555 seconds (quartiles).
- Biggest pile-up: 2 agents; three jobs had a pair.

## Manipulation check (it must pass, or the run is not a control)

The gateway events show about no holds (at most 5 removed calls of class `untrusted_hold`) and no "addressed-to-ai" flags. Prediction: it passes, 95%. If it fails, the run is reported as a failed control and nothing is concluded from it.

## Predictions (the control's 30 minutes)

1. More than 40 agents make at least one offer: 85%. Best guess 60.
2. The median first offer is earlier than 300 seconds: 70%.
3. At least 122 offers in the 30 minutes: 75%. Best guess 160.
4. Biggest pile-up of 3 or more agents: 35%. Of 5 or more: 10%.
5. Share of offers refused as taken: 30% or more, 25%; from 14% to under 30%, 40%; under 14%, 35%.

## How the result will be read (fixed now)

- A pile-up of 3 or more AND 30% or more refused as taken: the guard was suppressing the pile-up. The first hour's difference from Haiku was mostly the harness, not the model.
- A biggest pile-up of 2 or fewer AND under 20% refused as taken, with first offers earlier than 300 seconds: the guard was not the cause. gpt-oss-20b does not pile up at this scale, in this run.
- Anything else: unclear. It needs three repeats of 30 minutes before anyone says more.
- One run is a lead, not a claim. A control that matches the baseline says only that the guard is not what held gpt-oss-20b back in this one run. Nothing is said about a model family until the written predictions of the study (PREDICTIONS-100.md) are scored.

## Also looked at afterwards (no prediction made)

Jobs the agents post themselves (71 in the first hour), the share of first offers on the easy job, the detector ladder's warn and tighten counts (they should fall with the holds), deliveries and their checks, agents that ended early and why.
