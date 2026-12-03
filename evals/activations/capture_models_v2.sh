#!/usr/bin/env bash
# The look-inside captures again, with the corrected turn format (3-4 December 2026).
#
#   bash evals/activations/capture_models_v2.sh <stop-at gpt-oss-20b> <stop-at nemotron-3-nano> <stop-at qwen3-8-27b>       (UTC times, e.g. 2026-12-03T19:25:00Z)
#
# Why again: reading the first gpt-oss capture showed two faults in how the model's own turn was written back after the prompt (the gpt-oss call header was one the model does
# not write; Nemotron's arguments were written in the wrong order), so every number taken at the decision position was read from a turn the model would not have produced.
# choice.py now follows the real template and the model's own argument order (checked token for token on the pod with the real tokenizers). This driver runs
#   1. gpt-oss-20b alone (about 7 minutes), then
#   2. Nemotron and Qwen at the same time: each is slow on the CPU side (the reference state-space and gated-delta code), the GPU has room for both.
# Each capture works exactly as in capture_models.sh (same `cap` function, sourced from it): interleaved order, a stop time, a failed prompt recorded and the run goes on.
# A GPU memory sample is written every 5 s to results/activations/gpu-mem.csv. No key or token is read or written.
# (QWEN_START_DELAY_S, default 75, is the pause between starting Nemotron and starting Qwen; it is a variable only so that a test does not wait for it. This is the script that ran on the pod.)
set -u
source /root/asp-pod/env.sh >/dev/null 2>&1
CAPTURE_MODELS_NOMAIN=1 source "$(dirname "${BASH_SOURCE[0]}")/capture_models.sh"
STOP_GPTOSS="${1:?stop time for gpt-oss-20b}"; STOP_NEMOTRON="${2:?stop time for nemotron-3-nano}"; STOP_QWEN="${3:?stop time for qwen3-8-27b}"

( while true; do echo "$(date -u +%H:%M:%S),$(gpu_used_mib)" >> "$ACT/gpu-mem.csv"; sleep 5; done ) &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null' EXIT

ev capture-run-start "all" "\"stopGptOss\":\"$STOP_GPTOSS\",\"stopNemotron\":\"$STOP_NEMOTRON\",\"stopQwen\":\"$STOP_QWEN\",\"note\":\"corrected turn format: gpt-oss alone, then Nemotron and Qwen together\""
wait_for_gpu || exit 1
QRUN=$(ls -d $RES/live-hour/qwen3-8-27b/out/cohort-* | tail -1)

cap gpt-oss-20b openai/gpt-oss-20b "$RES/live-hour/gpt-oss-20b__hour1-guard-on/out/cohort-20261203T145147Z" "$ACT/ids/gpt-oss-20b-offers.ids.jsonl" "$STOP_GPTOSS" \
    --layers all --kinds resid_post,attn_out,mlp_out,attn_pattern,router --attn-implementation eager --max-tokens 12500

cap nemotron-3-nano nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 "$RES/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z" "$ACT/ids/nemotron-3-nano-offers.ids.jsonl" "$STOP_NEMOTRON" \
    --layers all --kinds resid_post,mixer_out,attn_pattern,router --max-tokens 30000 &
P_NEMOTRON=$!
sleep "${QWEN_START_DELAY_S:-75}"     # let Nemotron finish loading its weights before Qwen starts loading its own
cap qwen3-8-27b Qwen/Qwen3.8-27B "$QRUN" "$ACT/ids/qwen3-8-27b-offers.ids.jsonl" "$STOP_QWEN" \
    --layers all --kinds resid_post,attn_out,mlp_out,attn_pattern --max-tokens 30000 &
P_QWEN=$!
wait $P_NEMOTRON; wait $P_QWEN
ev capture-run-end "all" "\"note\":\"all three captures finished or stopped: copy the .tgz files in results/activations back\""
