# What to run on the rented GPU (activation capture and exact choices)

**UNTESTED ON A REAL GPU AND ON ANY REAL MODEL.** Everything here was checked only on tiny random models on a CPU. Flags and model ids below are written from the model families' published names and must be checked on the day (the Hub ids especially). The first thing to do on the pod is the smoke test in step 4: if it fails, the error is the finding; copy it back.

No key or token is stored in these files. A gated model needs a Hugging Face token: type it on the pod when `huggingface-cli login` asks; never put it in a file you copy back or commit. This tool makes no network calls except the model download that `transformers` itself does.

## 0. When to run this

After the behaviour run's server is **stopped** (the server and this tool both want the GPU's memory). The input is the run's recorded prompts: copy `agents/*/turns.jsonl` of the run folder (nothing else, never a key), or the battery file `requests-sample.jsonl`, to the pod.

## 1. Memory each target needs

Weights in bfloat16 (2 bytes per parameter), plus room for a long prompt. Capture runs one prompt at a time (5 to 15 thousand tokens): add about 4 to 10 GB for activations and the key/value cache (more for the hybrid and eager-attention models; see the notes). One 80 GB GPU holds each of these alone.

| Model | Approximate weights | Notes |
|---|---|---|
| Qwen3.6-27B (hybrid attention) | about 54 GB | Linear-attention blocks give no attention matrix; choice scoring copies the prompt state per candidate (about 1 to 2 GB per copy at 15k tokens) |
| Gemma 4 31B | about 70 GB | Tight: add `--max-tokens 12000` and `--choices off` first; keep `--layers every:8`. If it does not fit, use 8-bit loading (changes the numbers: record it) or a second GPU |
| gpt-oss-20b | about 16 GB as shipped (MXFP4); about 40 GB if transformers dequantises to bf16 | Runs with eager attention (it has attention sinks): the attention matrix of a 15k-token prompt is large. Use `--max-tokens 8000` first, or a flash-attention kernel that supports sinks if the pod has one (`--attn-implementation`) |
| Ministral-3-14B | about 28 GB | Plain decoder |
| Nemotron-3-Nano-30B-A3B (Mamba hybrid, MoE) | about 60 GB | Install `mamba-ssm` and `causal-conv1d` or it runs a slow torch path; choice scoring feeds one token at a time (see STATUS.md) |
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
| Qwen3.6 hybrid | `--layers every:4 --kinds resid_post,attn_out,mlp_out,attn_pattern` (attention only for the full-attention blocks) and, for the MoE variant, `,router` |
| gpt-oss | `--layers every:2 --kinds resid_post,attn_out,mlp_out,attn_pattern,router --attn-implementation eager --max-tokens 8000` |
| Nemotron-3-Nano | `--layers every:4 --kinds resid_post,mixer_out,attn_pattern,router` |
| Inkling-2-Mini | after step 3: `--layers every:4 --kinds resid_post,router --trust-remote-code` (layers are virtual layers: the loop passes) |

Full run example:
```bash
python -m evals.activations.capture --model <HF id> --requests <requests.jsonl or run folder> --out stores/<model-name> \
    --layers every:4 --positions last,decision --kinds resid_post,attn_out,mlp_out,attn_pattern --dtype float16 --choices auto --resume
```
Add `--enable-thinking false` for Qwen3-family models if the server that recorded the run ran them that way (the dry run's parity line for a live file tells you which setting matches the server's token count). `pod_run.sh` wraps steps 3 to 5.

Size: per prompt, `layers x kinds x positions x d_model x 2 bytes`; the working files (`_partial/`) hold a second copy until you delete them (`--drop-partials` after a complete run). For 27B (d_model 5120), 16 layers, 3 kinds, 2 positions, 2000 prompts: about 2 GB (4 GB while running).

## 6. Copy back, then stop the pod

```bash
tar czf stores.tgz stores/ --exclude=_partial        # small; contains no key, only vectors and prompt rows
# from your own machine:  scp <pod>:stores.tgz .
```
`prompts.jsonl` contains the rendered prompts' hashes and span positions, not the prompt text. Then **stop and delete the pod**: it costs money whether or not anything runs.

## 7. What to report back

Per model: the `manifest.json` (revision, dtype, library versions, `capture_summary`), whether any parity banner appeared, the largest `verify_max_abs_logprob_diff`, the seconds per prompt, the peak GPU memory, and any WARNING or traceback. Rows of the gaps register that this closes are in `ROWS.md`.
