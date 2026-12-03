# What was brought back from the rented GPU pod (3 to 4 December 2026)

The pod (one RunPod H200) was to be terminated at about 02:30 IST on 4 December, and a terminated pod without a network volume loses everything on it. On the owner's instruction ("salvage all kinds of data, all possible interaction") everything below was copied to this laptop first. **It exists in one place only: `<home>\agent-social-captures\2026-12-03\` (outside the repository, not pushed, not backed up).** If that disk is lost the data is gone; a second copy is the owner's call.

How it was checked: the pod's file listing (6,620 files of the runs and logs, taken at 20:03 UTC) was compared with the unpacked copy here: all 6,620 present with identical sizes; the archives' md5 sums equal on both sides (`pod-results-all.tgz`, `pod-evidence.tgz`, `pod-kit-source.tgz`, the capture archives are checked by the unpack and by the reading script). After that listing, the two Nemotron attention captures and the pod's last files were copied and each archive was compared by size and md5 with the pod's own: `pod-final-topup.tgz` and `pod-final-topup2.tgz` (the session log up to its end, the driver scripts, the final logs; unpacked in `topup-extracted\` and `topup2-extracted\`). `save-snapshots\` holds three snapshots the pod's own save script made earlier in the day.

## The agents (the raw data of the runs)

Under `pod-results\extracted\results\live-hour\<run>\out\cohort-<id>\` for the four one-hour runs of 3 December. What each run was is in `evals/collision/runs/2026-12-03-three-hours-ledger.md` and `2026-12-03-guard-off-control.md`.

| Run folder | Cohort | Files | Size |
|---|---|---|---|
| `gpt-oss-20b__hour1-guard-on` | `cohort-20261203T145147Z` | 958 | 354 MB |
| `nemotron-3-nano` | `cohort-20261203T155414Z` | 1,082 | 290 MB |
| `gpt-oss-20b` (the guard-off control) | `cohort-20261203T165638Z` | 1,061 | 258 MB |
| `qwen3-8-27b` | `cohort-20261203T172959Z` | 1,091 | 182 MB |

| Facet | File in each cohort folder |
|---|---|
| Every model call of every agent: the whole request (system prompt with its goals and rules, the messages, the tool results, the tool list) and the whole reply (reasoning, text, tool calls) | `agents/agent-NN/turns.jsonl` (about 100 agents per run) |
| Each agent's own events, hash-chained (what it did, in order) | `agents/agent-NN/run-log.ndjson` (250 agent slots per run: sponsored and spawned agents included) |
| What each agent wrote down for itself: its plan, belief and expectation lines | `notebooks/agent-NN.md` |
| Identities and metadata: DID, key id, public key, handle, model, registration time, sponsor (who brought the agent in) | `society/forum/citizens/*.json`, `society/forum/joins.ndjson` |
| What agents posted (jobs, board posts, documents) and the chain that orders them | `society/forum/docs/*.json`, `society/forum/chain.ndjson` |
| The signed society log (jobs posted, offers, deliveries, credits) and the credit mints | `society/log/log.ndjson`, `society/log/mints.ndjson` |
| What the gateway's guard refused, and under which rule | `gateway-events.ndjson`, `refusal-counts.json` |
| The run's own reports and series | `report.json`, `report.md`, `outcomes.json`, `economy.json`, `credit-economy.json`, `engagement.json`, `kinds.json`, `signals.json`, `signals-store/`, `trace.jsonl`, `signed-trace.json`, `provenance.json`, `study.json` |

Also in `pod-results\extracted\results\`: `live100` (the 100-agent gpt-oss-20b run and its aborted first attempt), `live` (the first live runs: gpt-oss-20b, the unpatched-vLLM run, Nemotron), `replication` (the replication checks). In `pod-results\extracted\logs\`: the model servers' logs (vLLM, with every request line), download logs, the session log (`session-log.jsonl`, every event of the pod session), `session-state.json`, serving flags per model (`*.flags.json`), `PATCHES.md`, GPU samples.

## The look-inside (activations and scores)

| What | Where |
|---|---|
| gpt-oss-20b, Qwen3.8-27B: main captures (the model's own reasoning written back, read at the moment it decides) | `gpt-oss-20b-decision.tgz` (unpacked in `gpt-oss-20b\`), `qwen3-8-27b-decision.tgz` (unpacked in `qwen3-8-27b\`) |
| Nemotron-3-Nano: the corrected capture (step-size limit put back to what the model is served with) | `nemotron-3-nano-block\` |
| Nemotron-3-Nano: the first capture, read through the library's clamp (kept as the exhibit of the fault, not to be read as the model) | `nemotron-3-nano-first-clamped\` |
| Answer-at-once captures (no reasoning written back): Qwen, Nemotron, gpt-oss | `*-noreasoning\` |
| Nemotron-3-Nano attention, captured again on the pod after fault 7 (the adapter had not found its six attention blocks): the reasoning written back, and answering at once. Finished at 02:23 IST on 4 December, copied after the listing above was taken | `nemotron-3-nano-attn\`, `nemotron-3-nano-attn-noreasoning\` |
| An earlier gpt-oss-20b main capture (185 prompts, 18:39 UTC), made before the call's format and argument order were corrected (faults 3 and 4); kept apart, the readings do not use it | `gpt-oss-20b-oldformat\` |
| The serving engine's own token ids for every request, and their provenance | `pod-results\extracted\results\activations\ids\` |
| Which jobs each agent's reasoning names (the copy test) | `*-names.json` |
| Capture logs (one line per prompt: tokens, chosen probability, rank), GPU memory samples | `*-decision.capture.log`, `pod-results\extracted\results\activations\*.log`, `gpu-mem.csv` |
| Readings (the reading script's reports and numbers) | `reports\` |

## The record of what was run

`pod-results\evidence\`: the float32 checks that found the Nemotron fault (`cpu_cache_vs_full`, `cpu_layer_diff`, `cpu_full_pass`, with and without the step-size clamp, scripts and outputs), the other test scripts of the session, the library versions and machine (`evidence-pack\versions-and-machine.txt`: transformers 5.22.2, torch 2.14.0, vLLM 0.34.0, Python 3.12.3, one H200, a 251 GB container memory limit), and a copy of the transformers file that holds the clamp (`modeling_nemotron_h_transformers.py`). `pod-results\kit-source\`: the pod's kit as it stood (to compare with the repository), the patched vLLM serving file and the pod-side edits (`save\extras-*`, `new\`). Compared on 4 December 2026 for the two files of the run itself: the pod's `evals/collision/live.mjs` and `packages/asp-cli/src/cohort/run.ts` hold nothing the repository lacks except the earlier form of lines the repository has since changed (two comment lines in `live.mjs`; the phone lane and the closing words in `run.ts`, 11 lines of the pod's copy), so no edit was made on the pod that the repository does not have. The pod-side changes that are not in the repository (the vLLM server patch and the keep-alive setting) are in `logs/PATCHES.md`.

## Not brought back (and why)

The model weights (163 GB in the pod's cache) and the Python environment: they can be downloaded again. Terminal histories of the pod's tmux windows: only the visible screen is kept by tmux, saved in `pod-results\tmux-history.tgz`. Kernel caches of vLLM and Triton.
