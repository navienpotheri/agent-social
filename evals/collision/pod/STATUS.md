# Status of the pod kit (2 December 2026)

Built and tested on a Windows laptop with no GPU. **45 tests pass** (`node --test evals/collision/pod/*.test.mjs`: 12 in `serving.test.mjs`, 11 in `serve.test.mjs`, 13 in `session.test.mjs`, 4 in `replan.test.mjs`, 5 in `kit.test.mjs`). `gpu-plan.test.mjs` (8 tests) still passes; `gpu-plan.mjs` gained only an exported `DEFAULT_OPTIONS`, a `plan(..., { measured })` option and a scale inside `timeline` that is exactly 1 without it (a test shows the whole plan is unchanged without `measured`).

## What the tests prove

- `serving.json` has a record for each of the 29 labels of `model-facts.json`, agreeing with the facts on repo id, thinking, gating, reply cap (4000 if the model thinks, else 2000), `tp` at least what `gpu-plan.mjs` says, `--max-model-len` within the model's positions, and thinking-switch names found in its chat template.
- Every command carries `--generation-config vllm` unless `--vendor-sampling`; three commands are snapshot-tested (gpt-oss-20b, Gemma 4, DeepSeek-V4-Pro), with the cumulative remedies and the Docker line for Ergo.
- `serve`, wait and `stop` touch only their own process (a bystander process survives; a port someone else answers on is refused); autodiscovery picks the second parser; an unknown parser name moves on without remedies; out of memory tries each remedy in order; early exits give the right message with the log tail.
- `session.mjs`: `--resume` skips finished phases (and finished live runs); the budget guard skips a phase that would overrun and a later short phase still runs; rule L1 decides live2; a whole small session runs against the stand-ins and logs timestamps and a measured speed.
- `make-kit.mjs`: the real kit holds the study and the engine and no results, no `node_modules`, no tests, no recorded runs, no key-like string; a planted key or results folder makes it refuse and delete the archive. (By hand I also unpacked the kit, linked `node_modules`, and ran `live.mjs` with the cohort's offline stand-in model from the unpacked folder: it works.)

## What only a real GPU can prove (UNTESTED)

1. **Every `vllm serve` line.** The verified lines are copied from recipe pages, docs pages and model cards read on 2 December 2026 (by me and by the `web-fetch` agent); none has run. `serving.json` marks each model's `verified` block: `serve: false` for inkling-2-mini, olmo-3-7b, olmo-3-1-32b, lfm2-5-24b, sarvam-30b, apertus-8b, falcon-h1-34b, phi-4 and ergo; `parsers: false` for olmo-3-1-32b, lfm2-5-24b, kimi-linear-48b, sarvam-30b, falcon-h1-34b and phi-4 (guessed names, listed so autodiscovery can try them). A parser name that is on a page I read is `verified: true` even for a model whose line has not run.
2. **Autodiscovery** against a real server: the stand-in fails parsers on request; a real vLLM may fail in ways it does not (a model that answers a tool call in text with the right words, a parser that accepts the name and silently drops calls). The check (`replicate.mjs --check`) is the judge; its verdicts are the runner's, already tested.
3. **The failure classifier** (`classifyFailure` in `lib.mjs`) matches the error messages I know vLLM and PyTorch print; a message worded differently falls to "LOAD FAILURE", which still stops with the log tail.
4. **`bootstrap.sh`**: checked with `bash -n`, a dry run and a static scan for tokens; never run end to end. The vLLM install lines (`pip install vllm`; `pip install --pre vllm --extra-index-url https://wheels.vllm.ai/nightly`) are the documented forms and may change. The Node download is checked against nodejs.org's own SHA-256 list.
5. **The download patterns.** The Mistral models (Ministral-3-14B, Mistral-Medium-3.5) rely on file names (`consolidated*.safetensors`, `params.json`, `tekken.json`) that are Mistral's usual layout and were **not read from those repos**; if they match nothing, `session.mjs` notices that no `.safetensors` arrived and repeats the download without filters (tested), which for Mistral-Medium means 267 GB. `original/` and `metal/` for gpt-oss are likewise from memory of the repo layout.
6. **The speed measure.** The "measured decode speed" is the battery's output tokens divided by its wall time, then divided by the 8 requests in flight: it includes prefill and tool latency, so it under-states pure decode. It is a conservative planning number, not a benchmark.
7. **The thinking switch.** serving.json records how to switch each model (names from the chat template facts). The kit applies it only through `serve.mjs --thinking on|off`, which passes `--default-chat-template-kwargs`; that flag name and the values are not verified. The battery itself does not send per-request `chat_template_kwargs` (the runner has no such option); the pre-registered setting is the server's default.
8. **Live runs.** The command is the Haiku baseline pointed at the local server, plus `--reply-tokens`, `--record-prompts` and `--model-price`, which exist only on the engine lane's branch `claude/engine-lane-6a7684`. **Until that is merged, the real live phase fails with the cohort's "unknown option" error** (the message says so). Tested only with a stand-in `live.mjs`. `--max-model-len 65536` is my choice from the Haiku runs' 19,000 to 20,500 token prompts; it has not been measured on an open model. The stale-pid protection (`/proc/<pid>/stat` start time) cannot be exercised on Windows.
9. **Ergo on H200 is UNRESOLVED**: its weights are MXFP4; SGLang's page says that needs Blackwell; vLLM's presets are 4 x GB300, 8 x B300 and `h200_dep2_tp4`. Its Docker route (image `vllm/vllm-openai:amazon-fmr-ergo`) is built from the recipe and untested. Sarvam-30B needs a vLLM fork or a patched 0.15 and is not automated.
10. **Models that need a nightly** (inkling-2-mini, glm-4-7-flash, lfm2-5-24b, mistral-medium-3-5, ergo) are served from `venv-nightly` (`bootstrap.sh --nightly`, found through `ASP_POD_ROOT`); that path is untested. Inkling asks for vLLM 0.35 per its recipe, which I could not confirm exists as a nightly.
11. **Time estimates** come from `gpu-plan.mjs`'s assumptions until the first battery measures a speed. Download time uses `neededGB` from `serving.json` at the assumed 200 MB/s.

## Not done

- No per-request thinking switch in the battery; no automatic second (vendor-sampling) pass in `session.mjs` (the README gives the two commands).
- `make-kit.mjs` builds from a commit; with uncommitted changes it warns.
- The kit does not include the engine lane's changes (not merged here): after the merge, rebuild it.

## For the lead at merge

Rows to add are in `ROWS.md`. Nothing outside `evals/collision/pod/` changed except the additive exports in `evals/collision/gpu-plan.mjs`. No token, key or recovery code is in any file, test or log; the tests use made-up strings (named as such in `kit.test.mjs`) to check that the scanner finds them.
