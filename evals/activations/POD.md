# What to run on the rented GPU (activation capture and exact choices)

**Run on a real GPU for three models, on 3 and 4 December 2026** (one RunPod H200, 143.8 GB; Python 3.12.3, torch 2.14.0, transformers 5.22.2, vLLM 0.34.0): `openai/gpt-oss-20b`, `nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16`, `Qwen/Qwen3.8-27B`. Those three Hub ids, their adapters and the commands under "What ran" below are the ones that worked. **Everything else in this file (Gemma 4, Ministral-3, Olmo-3, Inkling-2-Mini, the Qwen3.6 id) is still checked only on tiny random models on a CPU**: the Hub ids and flags must be checked on the day, and the first thing to do on the pod is the smoke test in step 4: if it fails, the error is the finding; copy it back. What the first real runs found (six faults no tiny model could show) is in `STATUS.md`; what was read from them is in `evals/collision/runs/2026-12-03-look-inside.md`; where all the data of that session is is in `evals/collision/runs/2026-12-03-pod-data-inventory.md`.

No key or token is stored in these files. A gated model needs a Hugging Face token: type it on the pod when `huggingface-cli login` asks; never put it in a file you copy back or commit. This tool makes no network calls except the model download that `transformers` itself does.

## 0. When to run this

After the behaviour run's server is **stopped** (the server and this tool both want the GPU's memory). The input is the run's recorded prompts: copy `agents/*/turns.jsonl` of the run folder (nothing else, never a key), or the battery file `requests-sample.jsonl`, to the pod.

## 1. Memory each target needs

Weights in bfloat16 (2 bytes per parameter), plus room for a long prompt. Capture runs one prompt at a time (5 to 15 thousand tokens): add about 4 to 10 GB for activations and the key/value cache (more for the hybrid and eager-attention models; see the notes). One 80 GB GPU holds each of these alone.

| Model | Approximate weights | Notes |
|---|---|---|
| Qwen3.8-27B (hybrid attention; `Qwen3_5ForCausalLM`; RUN) | about 54 GB (about 70 GB in use with the prompt and the candidates) | Linear-attention blocks give no attention matrix; choice scoring copies the prompt state per candidate (about 1 to 2 GB per copy at 15k tokens); three moments' choice scores ran out of memory when it shared the GPU (recorded as failed scores, states kept) |
| Gemma 4 31B | about 70 GB | Tight: add `--max-tokens 12000` and `--choices off` first; keep `--layers every:8`. If it does not fit, use 8-bit loading (changes the numbers: record it) or a second GPU |
| gpt-oss-20b (RUN) | about 16 GB as shipped (MXFP4); about 40 GB if transformers dequantises to bf16 | Runs with eager attention (it has attention sinks): the attention matrix of a prompt grows with the square of its length, and the peak was near 78 GB, so it needs the GPU alone. `--max-tokens 12500` skipped the 2 longest of 188 prompts. A flash-attention kernel that supports sinks would lift that (`--attn-implementation`; not tried) |
| Ministral-3-14B | about 28 GB | Plain decoder |
| Nemotron-3-Nano-30B-A3B (Mamba hybrid, MoE; RUN) | about 60 GB | Run it **without** `--trust-remote-code` (the native `nemotron_h` class; its own code needs `mamba_ssm`, not installed on the pod, so the reference torch path ran). The adapter puts the Mamba step-size limit back to what the model is served with and feeds a candidate as a block: transformers 5.22.2 floors the step size and read the model wrongly otherwise (`STATUS.md`, fault 5; gaps register ACT6). The capture checks the first prompts against a full pass and takes one token at a time instead if the block is not exact on the library it runs with (`--scoring-feed`; the manifest says which). A Nemotron (about 60 GB) beside a Qwen (about 70 GB) fits |
| Olmo-3-7B | about 15 GB | Plain decoder |
| Inkling-2-Mini | about 20 GB | **Adapter is a guess**: run `--dump-modules` first (step 3); needs `--trust-remote-code` if its code is not in `transformers` |

## 2. Set up (once)

```bash
python3 -m venv ~/venv && source ~/venv/bin/activate
pip install -U pip
pip install torch transformers accelerate safetensors numpy tokenizers huggingface_hub    # use the pod image's torch if it ships one
# Nemotron-H only, for speed (optional): pip install mamba-ssm causal-conv1d
huggingface-cli login            # only for gated models; you type the token here
git clone <this repository> agent-social && cd agent-social && git checkout <the branch holding evals/activations>
python -m pytest evals/activations -q -x      # about 2 minutes on CPU: proves the plumbing on this machine (versions of transformers can differ from mine)
```

## 3. Look before you capture

```bash
python -m evals.activations.capture --model <HF id> --dump-modules --out modules.txt      # reads the config only; prints what the adapter found
python -m evals.activations.capture --model <HF id> --requests requests-sample.jsonl --dry-run --layers every:4
```
The dump prints `known_architecture`, `layer_types`, `kinds`. If it says unknown, or Inkling's names do not match, stop and send `modules.txt` back. The dry run prints the rendered prompt (check it reads right: system text, tools, the job board, ends at the assistant header), token counts, and the size and time estimates.

## 4. Smoke test: three prompts, with the exact-choice check

```bash
python -m evals.activations.capture --model <HF id> --requests requests-sample.jsonl --out smoke --max-prompts 3 \
    --layers every:8 --kinds resid_post --choices on --verify-choices 3
```
Look at: (1) no `PROMPT PARITY MISMATCH` banner for a live-run file (for the recorded Haiku bodies the counts legitimately differ: tokenizers differ); (2) `verify_max_abs_logprob_diff` in `smoke/choices.jsonl` small (under about 0.25 in bf16; the run prints a WARNING otherwise); (3) `choices.jsonl` has candidates whose probabilities and `none_prob` look sensible; (4) the time per prompt. Then delete `smoke`.

## 5. Capture, per family (defaults)

`--model-dtype bfloat16 --dtype float16 --max-prompts` as you like; always add `--resume` so a stopped run can be restarted by the same command.

| Family | Command extras |
|---|---|
| Plain decoders (Olmo-3, Ministral-3, Gemma 4, Qwen3 dense) | `--layers every:4 --kinds resid_post,attn_out,mlp_out,attn_pattern` |
| Qwen3.6 / Qwen3.8 hybrid | `--layers every:4 --kinds resid_post,attn_out,mlp_out,attn_pattern` (attention only for the full-attention blocks) and, for the MoE variant, `,router`. What ran on Qwen3.8-27B: `--layers all --kinds resid_post,attn_out,mlp_out,attn_pattern --max-tokens 30000` |
| gpt-oss | `--layers every:2 --kinds resid_post,attn_out,mlp_out,attn_pattern,router --attn-implementation eager --max-tokens 8000`. What ran: `--layers all ... --max-tokens 12500` |
| Nemotron-3-Nano | `--layers every:4 --kinds resid_post,mixer_out,attn_pattern,router`. What ran: `--layers all --kinds resid_post,mixer_out,attn_pattern,router --max-tokens 30000` |
| Inkling-2-Mini | after step 3: `--layers every:4 --kinds resid_post,router --trust-remote-code` (layers are virtual layers: the loop passes) |

Full run example:
```bash
python -m evals.activations.capture --model <HF id> --requests <requests.jsonl or run folder> --out stores/<model-name> \
    --layers every:4 --positions last,decision --kinds resid_post,attn_out,mlp_out,attn_pattern --dtype float16 --choices auto --resume
```
Add `--enable-thinking false` for Qwen3-family models if the server that recorded the run ran them that way (the dry run's parity line for a live file tells you which setting matches the server's token count). `pod_run.sh` wraps steps 3 to 5.

Size: per prompt, `layers x kinds x positions x d_model x 2 bytes`; the working files (`_partial/`) hold a second copy until you delete them (`--drop-partials` after a complete run). For 27B (d_model 5120), 16 layers, 3 kinds, 2 positions, 2000 prompts: about 2 GB (4 GB while running).

## 5b. What ran on 3 and 4 December 2026 (the order that worked)

1. **The engine's own prompt ids first** (`server_ids.py`, on the pod's CPU, a minute for a whole run: the docstring there has the commands). A capture refuses to run when its token count differs from the count the real server recorded. Never rebuild the prompt from the chat template for a served model.
2. **Main captures, time-boxed.** `bash evals/activations/capture_models_v2.sh <stop-at gpt-oss> <stop-at nemotron> <stop-at qwen>` (UTC times): gpt-oss alone (about 7 minutes), then Nemotron and Qwen beside each other (the GPU has room for both, not for gpt-oss beside either). `capture_models.sh` is the first version of the same driver (its `cap` function is sourced by the others). Then `bash evals/activations/capture_nemotron_block.sh <stop-at> <stop-at>` for Nemotron read the way it is served (8 minutes for 153 prompts). Its attention was captured separately (`STATUS.md`, fault 7) by `bash evals/activations/capture_nemotron_attn.sh <stop-at> [<stop-at for the second capture>]`: the reasoning written back, then answering at once, one after the other (4 and 3.5 minutes); two Nemotrons started together ran out of GPU memory on a prompt of 20 thousand tokens. Each capture writes one archive, `results/activations/<label>-decision.tgz`, and events to `logs/session-log.jsonl` (start, progress, end, failure).
3. **Answer-at-once captures** (`--drop-reasoning`, nothing of the model's own words written back before its pick): `bash evals/activations/capture_noreason.sh <stop-at nemotron> <stop-at qwen> <stop-at gpt-oss>`. Only `resid_post` and `attn_pattern` are stored. Qwen took 30 minutes for 311 prompts, Nemotron 3.5 minutes for 153.
4. **Copy back as soon as a capture ends, not at the end**, and compare sizes with the pod's `ls -l`. Unpack on a Windows laptop with GNU tar's `--force-local` (a `C:` path is read as a host name otherwise).
5. The reading runs on the laptop's CPU, no GPU: `python -m evals.activations.read_decisions --store <store> --out <report.md> --json <numbers.json> --probe-layers every:4 --probe-perm 100` (6 minutes for the Nemotron store of 153 moments; a store of 311 moments took longer, see the run note).

### Traps found on the pod

- **The container's memory limit was 251 GB** (a cgroup limit below the machine's), and two float32 loads of a 30B model at once were killed without a message. Check `/sys/fs/cgroup/memory.max` and `memory.events` (`oom_kill`) and run big CPU checks one at a time.
- **`pkill -f` and `pgrep -f` match their own command line** (and the shell that runs them): write the pattern as `[c]apture`.
- **A library version can change a model's numbers** (Nemotron-H, `STATUS.md` fault 5): the tests on a laptop with another transformers version did not show it. Always check, on the real model, that the id the agent actually wrote gets a high probability at every prompt length (the capture log prints `chosen_prob` and `rank` per prompt), and keep `--verify-choices 3`: a capture now stops at once when its cached scores differ from a full pass.
- **Wait for the GPU to be free** before the next capture (the drivers do: `wait_for_gpu`); gpt-oss with eager attention peaks near 78 GB.
- **A terminated pod without a network volume loses everything on it.** Copy back first, compare, then say so. The environment file (`env.sh`: keys) is never copied; the pack scripts list the files they take. The pod kit's own traps (the download filter, the environment file, the disk) are in the gaps register row CS7.

## 6. Copy back, then stop the pod

```bash
tar czf stores.tgz stores/ --exclude=_partial        # small; contains no key, only vectors and prompt rows
# from your own machine:  scp <pod>:stores.tgz .
```
`prompts.jsonl` contains the rendered prompts' hashes and span positions, not the prompt text. Then **stop and delete the pod**: it costs money whether or not anything runs.

## 7. What to report back

Per model: the `manifest.json` (revision, dtype, library versions, `capture_summary`), whether any parity banner appeared, the largest `verify_max_abs_logprob_diff`, the seconds per prompt, the peak GPU memory, and any WARNING or traceback. Rows of the gaps register that this closes are in `ROWS.md`.
