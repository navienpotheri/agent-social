#!/usr/bin/env bash
# Nemotron-3-Nano: the attention patterns the first corrected capture did not store (4 December 2026).
#
#   bash evals/activations/capture_nemotron_attn.sh <stop-at> [<stop-at for the second capture>]        (UTC times, e.g. 2026-12-03T20:57:00Z: no new prompt after it; what was read is kept)
#
# Why: capture_nemotron_block.sh asked for `attn_pattern` and got none. On the pod's transformers (5.22.2) the config calls an attention block "full_attention" (and a Mamba block
# "linear_attention"); the adapter only knew "attention", so it found no attention block and said nothing (register row ACT8). The adapter now knows both names. This driver reads the model again,
# only for the attention (plus `resid_post`, the path that already worked, and so a free check that the states equal the first capture's), twice, one after the other:
#   1. nemotron-3-nano-attn: the model's own reasoning written back, read at the decision (as the main reading), 4 minutes for 153 prompts;
#   2. nemotron-3-nano-attn-noreasoning: answer at once, no reasoning written back (as the answer-at-once reading), 3.5 minutes.
# One after the other, not beside each other: on 4 December 2026 two Nemotron captures started together ran out of GPU memory on a prompt of 20 thousand tokens (a Nemotron is about 60 GB
# and a long prompt's attention and cache need more than the 80 GB left for two), and the second was started again when the first had ended.
# (`--choices off` reads states and attention without scoring the candidates, about 1.4 s a prompt; this driver does not use it, so the choice scores are read again, as in the first capture, and the
# states and the scores can be compared with it.) No key or token is read or written. Run the same way as the other drivers: it sources capture_models.sh for `cap`.
set -u
source /root/asp-pod/env.sh >/dev/null 2>&1
CAPTURE_MODELS_NOMAIN=1 source "$(dirname "${BASH_SOURCE[0]}")/capture_models.sh"
STOP_AT="${1:?stop time}"
STOP_AT2="${2:-$STOP_AT}"

ev capture-run-start "nemotron-attn" "\"stopAt\":\"$STOP_AT\",\"stopAt2\":\"$STOP_AT2\",\"note\":\"attention patterns of the corrected Nemotron reading: with and without the model's reasoning, one after the other\""
NEM_RUN="$RES/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z"
IDS="$ACT/ids/nemotron-3-nano-offers.ids.jsonl"
HF=nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16

cap nemotron-3-nano-attn "$HF" "$NEM_RUN" "$IDS" "$STOP_AT" \
    --layers all --kinds resid_post,attn_pattern --max-tokens 30000
ev capture-run-end "nemotron-attn" "\"note\":\"the first Nemotron attention capture (with the reasoning) finished or stopped: copy its .tgz in results/activations back\""
cap nemotron-3-nano-attn-noreasoning "$HF" "$NEM_RUN" "$IDS" "$STOP_AT2" \
    --layers all --kinds resid_post,attn_pattern --max-tokens 30000 --drop-reasoning
ev capture-run-end "nemotron-attn-noreasoning" "\"note\":\"the answer-at-once Nemotron attention capture finished or stopped: copy its .tgz in results/activations back\""
