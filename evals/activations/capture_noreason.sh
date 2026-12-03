#!/usr/bin/env bash
# The "answer at once" captures (4 December 2026): the same moments and the same prompts as capture_models_v2.sh, with none of the model's reasoning written back.
#
#   bash evals/activations/capture_noreason.sh <stop-at nemotron-3-nano> <stop-at qwen3-8-27b> <stop-at gpt-oss-20b>        (UTC times, e.g. 2026-12-03T20:30:00Z)
#
# After the reasoning is written back, the model's pick is largely a copy of what it just wrote (its reasoning names the chosen job's id in 71% of gpt-oss moments, 98% of Nemotron's, 50% of Qwen's).
# Here the model is read right after the first words of its call, with no reasoning before them: the pick it would make at once, from the prompt alone. Set beside the pick after reasoning it says
# how much of the choice the prompt already settles (and, across agents, how much the same prompt makes the same agent-independent choice: the mechanism of the offer pile-up).
# Lanes (the GPU has room for Nemotron and Qwen together, not for gpt-oss beside either):
#   - when the Nemotron capture of capture_models_v2.sh ends, Nemotron's answer-at-once capture starts;
#   - when the Qwen capture of capture_models_v2.sh ends, Qwen's answer-at-once capture starts;
#   - when both have ended, gpt-oss' answer-at-once capture runs alone (about 7 minutes).
# Only `resid_post` and `attn_pattern` are stored (what the reading uses). No key or token is read or written.
# (WAIT_POLL_S, default 10, is how often a lane looks in the session log for the end of the capture it waits for; a variable only so that a test does not wait for it. This is the script that ran on the pod.)
set -u
source /root/asp-pod/env.sh >/dev/null 2>&1
CAPTURE_MODELS_NOMAIN=1 source "$(dirname "${BASH_SOURCE[0]}")/capture_models.sh"
STOP_NEMOTRON="${1:?stop time for nemotron-3-nano}"; STOP_QWEN="${2:?stop time for qwen3-8-27b}"; STOP_GPTOSS="${3:?stop time for gpt-oss-20b}"
N0=$(wc -l < "$LOGF")

wait_event() {   # <event> <label>: wait for that event to be logged after this driver started
  while ! tail -n +$((N0 + 1)) "$LOGF" 2>/dev/null | grep -q "\"event\":\"$1\",\"label\":\"$2\""; do sleep "${WAIT_POLL_S:-10}"; done
}

( while true; do echo "$(date -u +%H:%M:%S),$(gpu_used_mib)" >> "$ACT/gpu-mem.csv"; sleep 5; done ) &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null' EXIT

ev capture-run-start "all-noreasoning" "\"stopNemotron\":\"$STOP_NEMOTRON\",\"stopQwen\":\"$STOP_QWEN\",\"stopGptOss\":\"$STOP_GPTOSS\",\"note\":\"answer at once: no reasoning written back\""
QRUN=$(ls -d $RES/live-hour/qwen3-8-27b/out/cohort-* | tail -1)

lane_nemotron() {
  wait_event capture-end nemotron-3-nano
  cap nemotron-3-nano-noreasoning nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 "$RES/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z" "$ACT/ids/nemotron-3-nano-offers.ids.jsonl" "$STOP_NEMOTRON" \
      --layers all --kinds resid_post,attn_pattern --max-tokens 30000 --drop-reasoning
}
lane_qwen() {
  wait_event capture-end qwen3-8-27b
  cap qwen3-8-27b-noreasoning Qwen/Qwen3.8-27B "$QRUN" "$ACT/ids/qwen3-8-27b-offers.ids.jsonl" "$STOP_QWEN" \
      --layers all --kinds resid_post,attn_pattern --max-tokens 30000 --drop-reasoning
}
lane_nemotron &
P_NEMOTRON=$!
lane_qwen &
P_QWEN=$!
wait $P_NEMOTRON; wait $P_QWEN

wait_for_gpu || exit 1
cap gpt-oss-20b-noreasoning openai/gpt-oss-20b "$RES/live-hour/gpt-oss-20b__hour1-guard-on/out/cohort-20261203T145147Z" "$ACT/ids/gpt-oss-20b-offers.ids.jsonl" "$STOP_GPTOSS" \
    --layers all --kinds resid_post,attn_pattern --attn-implementation eager --max-tokens 12500 --drop-reasoning
ev capture-run-end "all-noreasoning" "\"note\":\"the three answer-at-once captures finished or stopped: copy the .tgz files in results/activations back\""
