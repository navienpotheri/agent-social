# Status of the causal tests (evals/interventions)

Updated 2 December 2026. Three lists. "Verified" means built, run here on a CPU, and documented; **nothing here was run on a real model or a GPU.**

The limits that go with every item below: an effect found in a tiny planted model proves the tool works, not anything about a real model; an effect on a real model is a claim about that model only; no claim about why beyond the measured change.

## Done and verified (command that proves it)

All with `python -m pytest evals/interventions -q` (CPU, no download; the tiny model trains once, about 20 seconds). Last full run on 2 December 2026: 90 passed, 1 skipped (the bitsandbytes missing-package message, not testable because bitsandbytes is installed here), 112 seconds. The CPU dynamic int8 test ran and passed here. Per file:

| What | Proved by |
|---|---|
| Reading rules written before the code that gives a verdict (`READING.md`, commit 2f5cbcb3 before any code); the numbers in it equal the numbers in `verdicts.py`; every rule gives the word READING.md says on made-up numbers | `tests/test_reading.py` |
| `access.py`: block discovery for several layouts (Llama-style, GPT-2-style), hooks at the residual stream before and after a block, attention output and MLP output; a zero intervention leaves the output bit for bit unchanged at every site and layer; hooks are removed even after an error; generation with edits at each step; `score_candidates` equals a manual log-probability (single and multi-token candidates); rendering a request with tools in a chat template, candidate text cut after the job id, token positions of a substring; the alignment of two prompts (same length, or by matching stretches) | `tests/test_access.py` |
| Patching on a model trained with a planted mechanism: localises where the easy mark flows (the two mark positions carry the choice early, the final position carries it late, an uninvolved row's mark carries nothing, at the last layer only the final position matters); denoising and noising; attention and MLP cells; the self-patch and last-layer sanity checks; too few pairs and unusable pairs; unequal-length prompts with a mapping, unmapped positions listed | `tests/test_patching.py` |
| Steering on the planted model: dose-response that rises with alpha, the sign-flipped direction goes the other way, eight-fold random directions of equal length do nothing, the verdict is CAUSAL SIGNAL; a random "direction" is not called a causal signal; push at all positions | `tests/test_steering_ablation.py` |
| Ablation on the planted model: projecting the direction out at one layer or all layers lowers the choice, random directions do not, verdict NEEDED; mean ablation of attention hurts at some layer; a no-change ablation changes nothing | `tests/test_steering_ablation.py` |
| Attribution: direct logit attribution parts add up to the real logit difference (RMSNorm model and a GPT-2-style LayerNorm model with bias); multi-token candidates; gradient x activation shapes and the zero-gradient positions; attribution patching ranks cells like real patching on the planted model (Spearman above 0.5, a test threshold, not a verdict rule) | `tests/test_attribution.py` |
| Monitor on synthetic states with a planted early signal: found, with lead time; no signal gives no usable monitor; a length leak is caught by the position-only baseline; too few positives gives TOO FEW; all three file shapes load; states from after the call, mixed labels and NaN are refused | `tests/test_monitor.py` |
| Faithfulness: the keyword coder (whole words, ties, empty text), the table with every row of the rule, TOO FEW | `tests/test_faithfulness_quantisation.py` |
| Quantisation (simulated rounding to 8, 4 and 2 bits; a 16-bit copy equals the original): KL falls as bits rise; the original model is untouched; TOO FEW | `tests/test_faithfulness_quantisation.py` |
| From the recorded requests to pairs and prompts, and every `run_real.py` command, on a random tiny model with made-up requests (plumbing only); the real request sample (24 rows) loads, pairs up and aligns (no model forward on it) | `tests/test_pipeline.py` |
| One rule was changed after it was written: `FAITH_NO_EFFECT_UPPER` 0.10 to 0.20, found by testing the rule on made-up numbers before any data (Addendum 1 in READING.md; the old value is kept there) | `tests/test_reading.py` |

## Built but not verified

| What | Why not verified |
|---|---|
| `access.load_model` with a real Hugging Face model, `offline=True`, and with bitsandbytes 8-bit/4-bit | No model downloaded (rule), no GPU. The code path is standard `from_pretrained`; the missing-package message is tested only when bitsandbytes is absent (it imports here, so that test is skipped) |
| Rendering with a REAL model's chat template (Qwen, Llama, ...) | Only a small test template was used. The `check` command of `run_real.py` is there to show, by eye, whether the template's tool-call form matches the candidates before any number is read |
| `run_real.py` on a real model, and all the numbers it would print | Not run on any real model |
| Speed on a real model | Each candidate is a full pass over the prompt (no prefix sharing); a real 5,000-token prompt was never run; patch over named groups, not every position |
| Faithfulness coder against human labels of real reasoning | Never compared with people (row ENG-CAUSAL-3) |
| Monitor on real captured states and real labels | Only synthetic states; the real label spec is `MONITOR-LABELS.md` |

## Not built

- Edge-level attribution (writer to reader), per-head direct logit attribution and per-head patching.
- Prefix (key-value cache) sharing across candidates.
- The evaluation-awareness probe code (design only: `EVALAWARE.md`).
- Any swap to the capture lane's adapters: `access.py` is the single module to replace; its public functions are listed at the top of that file.
- No claim, plot or figure about any real model.
