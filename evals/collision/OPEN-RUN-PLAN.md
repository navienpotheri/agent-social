# Open-model run plan

Written 2 December 2026, **before any open-weight model has been asked the battery or run in the live set.** On the same day the owner asked to put the effort into the open-model run on a rented GPU and not into a second round of Haiku runs, and I agreed (the reason is the last paragraph of "Odds, written first"). Credits in the study are mock accounting entries, not money. The service is a beta and has had no outside security review.

## What this run is for

Every result so far is from one model (Claude Haiku 5.5). A finding about one model is a finding about that model. This run asks the same questions of other builders' models, **with the same prompts, the same board, the same flags and the same reading rules** ([REPLICATION.md](REPLICATION.md)), so that "agents crowd on the easier job, together, with no messages" can be said about agents and not only about Haiku, or can be shown to fail for some of them.

It does not look inside the models (that is a later session, below) and it does not use phones (the Haiku baseline had none).

## Order of work

| Session | What | Where | Cost | Starts when |
|---|---|---|---|---|
| **A** | The battery for the first eight families; live stage 1 (3 markets of 10 agents) for seven of them; the two 100-agent markets for the ones that fit one card and showed the crowd | One H200, 8 h, [pod kit](pod/README.md) | about $36 (range $21 to $43 at $2.6 to $5.4 an hour), no Anthropic credit | the owner has rented the pod |
| **B** | Looking inside (capture, probes, causal tests) on the two or three models session A makes interesting | One H200, a few hours; the weights are downloaded again (5 to 15 minutes a model) unless A kept them (`keepWeights`) | a few hours at about $4.50 an hour; an estimate, the first capture measures the real time | after A has been read |
| **C** | The giant models (DeepSeek V4, MiniMax, Mistral-Medium, Amazon Ergo) | A node of 8 GPUs | $100 to $260 | only if A and B say it is worth it |
| **D** | A mixed market of at least four families (rule M1 to M3) | Through the hub | small | after A |

The first eight, in order: gpt-oss-20b, qwen3-8-27b, gemma-4-31b, inkling-2-mini, nemotron-3-nano, ministral-3-14b, olmo-3-7b, gpt-oss-120b. The kit's own arithmetic (`replan.mjs`, assumptions good to a factor of 1.5 until the first measurement) says 8 hours gets all eight through the battery, seven through live stage 1, and gpt-oss-20b, qwen3-8-27b and nemotron-3-nano through the 100-agent pair. Gemma-4-31b, inkling-2-mini, ministral-3-14b and olmo-3-7b do not fit 100 agents on one card; they get the 10-agent markets only.

**The first hour is a shakedown.** Nothing in the kit has run on a real GPU or a real vLLM. gpt-oss-20b goes alone first (download, serve, check, three battery answers). If it fails twice for a reason I cannot fix in an hour from the log, the pod is stopped and deleted, I fix it offline, and a new pod is rented. Idle GPU time is the cost of a bad start; it is about $4.50 an hour.

## What the owner does, and what the owner does not

| The owner | Not the owner |
|---|---|
| Rents the pod (one H200 141 GB, CUDA 12 image, 500 GB disk, SSH, on demand), notes the price an hour | Nothing of mine ever touches the pod |
| Runs the `scp` and `ssh` lines of the pod README (I give them with the real host and port) | I do not log in, and I do not ask for a login |
| Types `huggingface-cli login` himself, **only** if a model says GATED (none of the first eight) | No token, key or recovery code goes in a file, a log or a message |
| Copies the results back and deletes the pod in the provider's console | **No Anthropic key and no DeepSeek key goes on the pod, ever** |

Before he rents, I: commit the merged branch, run the gates, build the kit (`make-kit.mjs` reads the finished archive back and refuses a key-like string), and give him the exact lines.

## Odds, written first

These are my guesses before any data. They are not measurements, and each is scored in a dated addendum after session A, whatever the outcome. The rules they are scored by are the ones in REPLICATION.md; nothing is changed to fit.

| # | Statement | Scored by | My odds |
|---|---|---|---|
| A1 | At least 3 of the first 8 families "replicate" in the battery | overall rule over P1 to P9 | 85% |
| A2 | At least 6 of the 8 replicate | same | 15% |
| A3 | All 8 replicate | same | 1% |
| A4 | At least 1 of the 8 "does not replicate" (P1 reads DIFFERENT: no crowd on the easy job at the first choice) | P1 | 55% |
| A5 | At least 1 of the 8 "cannot be read" (too few offers, or the server does not turn the call into a tool call) | TOO FEW, the 10% reading checks | 70% |
| B1 | Of the models that replicate in the battery, at least half also crowd in live stage 1 | L1 | 60% |
| B2 | For every model with L1 SAME: staggered arrivals spread them | L2 | 80% |
| B3 | For every model with L1 SAME: messages off still crowds | L3 | 85% |
| B4 | At 100 agents, refused offers per agent are at least double the figure at 10 agents, for each model that was run at both | read-live.mjs | 70% |
| B5 | `--random-names` cuts refused offers at 100 agents by at least a quarter in at least one model | read-live.mjs | 60% |
| D1 | A mixed market of 4 or more families crowds | M1 | 60% |
| D2 | The mixed crowd is as an independent draw from each family's own preference predicts | M3 | 50% (more crowded 30%, less crowded 20%) |
| X1 | The first pod session runs gpt-oss-20b end to end with no change to the kit | | 35% |

Why these numbers, in plain words. The crowd we found has a mechanism that any model that follows instructions would share: the system's own agenda and first invitation name the same first job to every agent, and agents arriving at the same moment all take it. That points to most models crowding (A1, B2, B3). What can break it is a model's tool-call trouble (A5), a slow model whose agents do not meet at the board in the same few seconds (B1: the pile-up is counted in a 3-second window that was chosen from the Haiku runs; refused offers are the safer number for a slow model, and both are reported), and a model that thinks long enough to weigh pay (A4). The kit has never met a real server, so the odds that its first run needs a fix are high (X1).

A closed-model 100-agent pair would very probably (about 90%) show a bigger pile-up than at 10 agents, as the model I wrote on 2 December predicts: it would confirm size, not generality, which is the reason it waits.

## What would make me stop and tell the owner

- The shakedown fails twice for a reason the log does not explain.
- 3 of the first 4 models come back TOO FEW or with more than 10% of answers at the reply cap: that is a harness problem (parser, reply cap, chat template), not a finding; I fix it before any more GPU time is spent.
- A phase would pass the hours given minus 10 minutes: the kit skips it by itself and says so.
- Any sign of a key or token in a log or a file: stop, remove, tell the owner.

## What this run will not show

From REPLICATION.md, unchanged: the moments are Haiku's; the board is one board of eight solo jobs; the 100-agent markets change its shape; a thinking model needs a long reply cap; nothing here looks inside a model. Three differences from the Haiku runs that the report must name: vLLM's default sampling (the pre-registered setting) against Anthropic's; a reply cap of up to 4,000 tokens for a thinking model against 1,024; no prompt cache. Whether open models behave like Haiku **on the same board** is what is tested; why they do is for session B.
