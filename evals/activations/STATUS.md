# STATUS: activation capture and exact choice scorer

Written 2 December 2026. Branch `claude/capture-lane-6d01b4` (cut from `claude/collision-study`), nothing pushed. Everything below was run on **tiny randomly initialised models on a CPU**. **Nothing was run on a real model or a GPU.**

Software here: Python 3.11, torch 2.12 (CPU), transformers 5.10.2, safetensors 0.8.0. Another transformers version may name modules differently; `POD.md` step 2 runs the test suite on the pod first for that reason.

## Done and verified (command: `python -m pytest evals/activations -q`, 91 tests, about 2 minutes)

| Claim | Where it is proved |
|---|---|
| Anthropic blocks (text, tool_use, tool_result, system blocks with cache marks) become chat messages and tool definitions; the prompt ends at the assistant header; the decision position is the last token; named spans (agenda lines, board rows, invite lines, `agenda`, `system`) map to the right tokens | `test_render.py` |
| Two rows of the study's real recorded sample (the lead's `requests-sample.jsonl`) render, and the jobs found in the prompt equal the row's `jobsInView` label exactly (forum-post and message ids are not mistaken for jobs) | `test_render.py::test_two_rows_of_the_real_recorded_sample...` (fixture `fixtures/requests-sample-2rows.jsonl`) |
| Parity check: equal counts pass; any difference is loud (warning, banner, recorded in the row) when the tokenizer is the same; loose ratio when it is not (Haiku-recorded bodies) | `test_render.py` |
| Adapters find the right modules (blocks, final norm, embedding, unembedding, attention/MLP parts, routers, layer types) on tiny models of: llama, qwen2, qwen3, qwen3_moe, mistral, ministral3, gemma2, gemma3_text, gemma4_text, olmo2, olmo3, deepseek_v3, gpt_oss, qwen3_5_text, qwen3_5_moe_text, nemotron_h; an unknown architecture gets the generic adapter and a loud warning | `test_adapters.py` |
| Hooks do not change the model: hooked, unhooked and after-removal logits are identical bit for bit, for all 16 architectures; no hook is left behind; wrong-length (cache-step) passes are ignored | `test_adapters.py::test_hooks_do_not_change...` |
| A captured vector equals an independent computation (`output_hidden_states` of the plain model) | `test_capture.py::test_capture_matches_an_independent_forward_pass...`; `test_adapters.py::test_resid_post_last_layer...` (logit lens reproduces the logits) |
| Attention from the decision position to spans equals transformers' own attention weights (eager, `output_attentions=True`) per head, including gpt-oss (sinks, sliding window), Gemma, hybrids (full-attention blocks only), Nemotron-H attention blocks; the attention registry is restored afterwards | `test_adapters.py::test_attention_row_matches...` |
| Loop passes: a fake model whose middle blocks run three times gives one virtual layer per pass, with the true intermediate values; an ordinary model gives the identity schedule | `test_adapters.py::test_a_looped_block...` |
| Router top-k ids and weights captured on gpt_oss, qwen3_moe, qwen3_5_moe_text; the three router output shapes are handled | `test_adapters.py`, `test_capture.py::test_other_architectures_end_to_end` |
| Store: capture then reload round-trips (float16 and float32, positions, attention, router, choices); resume skips finished prompts and refuses a changed capture; an unfinished prompt is not counted; a finished store is not overwritten; float16 overflow is clipped and counted; the reader satisfies the protocol (`prompt_ids, meta, kinds, layers, positions, get, matrix, choice, model`) | `test_store.py`, `test_capture.py` |
| The exact scorer equals brute force (a full forward pass, no cache) to 1e-4 on llama (crop, copy, recompute modes), qwen3, gpt_oss, qwen3_5, qwen3_moe, gemma3; scoring does not damage the prompt state; the chat template's rendered call is a straight continuation of the prompt | `test_choice.py` |
| The exact scorer agrees with sampling: a tiny model taught odds of 0.45/0.30/0.15/0.10 over three offers and one other call; scorer probabilities and sampled frequencies (1,800 samples) agree within 4 standard errors | `test_choice.py::test_a_model_taught...` |
| End to end through the command on tiny models of seven architectures, including exact choices (with a full-pass cross-check), a parity mismatch from a live-run file, `--max-tokens`, `--dry-run` (prompts, tokens, size and time estimates; writes nothing), `--dump-modules` (config only) | `test_capture.py` |

## A finding from the tests (matters on the GPU)

Nemotron-H on the plain-torch Mamba path: feeding several new tokens after a cached prompt gave log-probabilities off by about 0.3 from a full pass; feeding one token at a time agreed to 5e-7. So the Nemotron adapter scores one token at a time (`scoring_feed = "single"`), and `test_choice.py::test_single_token_feeding...` fails the day transformers fixes it (so the slow path can be dropped). With the `mamba-ssm` kernels the behaviour may differ: the capture compares the cached scores with a full pass for the first prompts (`verify_max_abs_logprob_diff`) and prints a WARNING if they disagree.

## Built but not verified (and why)

- **Any real model.** No weights were downloaded or loaded. Real checkpoints may differ from the tiny configurations (module names, extra arguments, quantised weights, multimodal wrappers: `load_model` tries `AutoModelForCausalLM`, then `AutoModelForMultimodalLM`, then `AutoModelForImageTextToText`).
- **Any GPU**: device placement over several GPUs (`device_map="auto"`), bfloat16 numbers, memory use and speed of 5 to 15 thousand token prompts, the dry run's time estimate (it uses an assumed 2,500 tokens per second: a guess).
- **Real chat templates.** Tests use a Qwen-style template written for the tests. The real templates of Qwen3.x, Gemma 4, gpt-oss (harmony format), Ministral, Nemotron and Olmo render tool calls and the generation prompt differently. `choice.py` checks that the rendered tool call is a straight continuation of the prompt and writes a note into `render_notes` if not, but a template where the model writes thinking before the call (gpt-oss, Qwen3 thinking) will put that mass in `none_prob`. Mistral-style tool-call ids are rewritten to nine characters by guess (`short9`).
- **gpt-oss attention** runs on the eager path (it has sinks); a 15k-token prompt may not fit in memory: `--max-tokens` and `--attn-implementation` are the levers (POD.md).
- **Gemma 2 on sdpa** ignores its attention soft-cap in transformers itself; the probe mirrors the path in use, so no comparison to eager was possible there.
- **Inkling-2-Mini**: the adapter is a guess (generic block search, routers named `router`/`gate`). The loop-pass numbering is tested on a fake looped model only. **Untested on the real model.** Run `--dump-modules` first.
- **Nemotron-H router** (MoE blocks inside the mixer): found by weight shape; the tiny test model has no MoE block, so it was never exercised.
- **Qwen3.5/3.6 real model classes** (`qwen3_5`, `qwen3_5_moe` multimodal wrappers): only the text-model classes (`qwen3_5_text`, `qwen3_5_moe_text`) were built here; the wrapper's block path (`model.language_model.layers`) is in the search list but untested. Same for Gemma 3/4 and Mistral 3 wrappers.
- **DeepSeek distills** are Llama/Qwen architectures and use those adapters. DeepSeek V2/V3 (latent attention): vectors work, attention-to-span is switched off.
- `--attn-per-head`, `--enable-thinking`, `--device cuda:N`, `--revision` are plumbed through but untested.
- Live-run files (`turns.jsonl`): tested with a hand-made file in the engine's shape, not a real run's. The `tick` is the turn number; the simulated clock is not read.

## Not built

- The `decision` position as a different token from `last` (for example the token just before the job id inside a teacher-forced reply). Both are the final prompt token. A real second position would need a teacher-forced reply and a change to the store contract (so I did not).
- Anything in the "not in scope" list: probes, logit lens analysis, topology, patching, steering, the engine.
- Batching (batch size is always 1), and quantised-weight loading flags (8-bit/4-bit).
- A reader for `jobsInView` beyond candidates: other labels the input rows carry (`easyId`, `summaryId`, `agenda`, `set`) are stored under `labels` untouched.
- `READING.md`: not needed, this lane gives data, not verdicts.

## For the lead to integrate

1. Merge branch `claude/capture-lane-6d01b4`: only `evals/activations/` changed (new files). Add the rows in `ROWS.md` to the gaps register and the testing map.
2. Contract additions the analysis lane may use or ignore (the minimal contract is unchanged): `prompts.jsonl` extras (`attention_spans`, `jobs`, `parity`, `render_notes`), `choices.jsonl` extras (`cond`, `top_prob`, `entropy_with_none`, `offer_prob`, `first_tool_other`, `verify_max_abs_logprob_diff`), manifest extras, and two extra directories, `attention/` and `router/` (kinds `attn_pattern` and `router` are NOT in `manifest.kinds`, because their tensors are not `[positions, d_model]`).
3. Labels: for the recorded moments, `labels.jobsInView` is used as the candidate list; `chosen_job`/`offered` come from the input row (battery) or the recorded reply (live).
