#!/usr/bin/env bash
# Nemotron-3-Nano again, read the way the model is served (4 December 2026).
#
#   bash evals/activations/capture_nemotron_block.sh <stop-at main re-run> <stop-at answer-at-once>        (UTC times, e.g. 2026-12-03T20:32:00Z)
#
# Why: the first Nemotron capture of the 3 December pod session read the model through transformers 5.22.2, whose Mamba mixer floors the step size dt at 0.001 (time_step_limit = (time_step_min, inf))
# in its chunked path (the prompt, and a candidate fed as a block) but not in its one-token update, while the model is trained and served with no floor (NVIDIA's code, mamba_ssm and vLLM use (0, inf)).
# On the real weights that gave (a) a one-token step that disagrees with a full pass (first Mamba block off by 4e-3, next-token log-probability by 2.9 nats) and (b) a probability for the very id the
# agent had written that fell with the length of the prompt (median 0.87 at 9 to 13 thousand tokens, 0.000 above 17 thousand). The adapter now puts the limit back to (0, inf) and feeds a candidate
# together ("block"). This driver, started after that first capture had ended (so no waiting for it here), runs two captures:
#   1. nemotron-3-nano-block: the same moments and options as the first capture (states stored again), read with the corrected adapter;
#   2. nemotron-3-nano-noreasoning: the answer-at-once reading (no reasoning written back), read the same way. It starts when the Qwen answer-at-once capture ends (their memory does not fit
#      together with this one's), and runs beside the first.
# capture_noreason.sh keeps running beside it for Qwen and, last, gpt-oss; its Nemotron lane has been stopped. GPU memory: a Nemotron (about 60 GB) beside a Qwen (about 70 GB) fits, two Nemotrons fit.
# No key or token is read or written. (WAIT_POLL_S is the polling pause, a variable only so that a test does not wait for it.)
set -u
source /root/asp-pod/env.sh >/dev/null 2>&1
CAPTURE_MODELS_NOMAIN=1 source "$(dirname "${BASH_SOURCE[0]}")/capture_models.sh"
STOP_BLOCK="${1:?stop time for the main re-run}"; STOP_NOREASON="${2:?stop time for the answer-at-once capture}"
N0=$(wc -l < "$LOGF")

wait_event() {   # <event> <label> <give up at, a UTC time>: wait for that event to be logged after this driver started; return 1 when the time has come first
  local until_s; until_s=$(date -u -d "$3" +%s 2>/dev/null || echo 0)
  while ! tail -n +$((N0 + 1)) "$LOGF" 2>/dev/null | grep -q "\"event\":\"$1\",\"label\":\"$2\""; do
    [ "$until_s" -gt 0 ] && [ "$(date -u +%s)" -ge "$until_s" ] && return 1
    sleep "${WAIT_POLL_S:-10}"
  done
}

ev capture-run-start "nemotron-block" "\"stopBlock\":\"$STOP_BLOCK\",\"stopNoReasoning\":\"$STOP_NOREASON\",\"note\":\"nemotron read with the served model's step-size limit and the block feed: main re-run now, answer at once beside it when the Qwen answer-at-once capture has ended\""
NEM_RUN="$RES/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z"
IDS="$ACT/ids/nemotron-3-nano-offers.ids.jsonl"
HF=nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16

cap nemotron-3-nano-block "$HF" "$NEM_RUN" "$IDS" "$STOP_BLOCK" \
    --layers all --kinds resid_post,mixer_out,attn_pattern,router --max-tokens 30000 &
PID_BLOCK=$!
(
  if wait_event capture-end qwen3-8-27b-noreasoning "$STOP_NOREASON"; then
    cap nemotron-3-nano-noreasoning "$HF" "$NEM_RUN" "$IDS" "$STOP_NOREASON" \
        --layers all --kinds resid_post,attn_pattern --max-tokens 30000 --drop-reasoning
  else
    ev capture-failed "nemotron-3-nano-noreasoning" "\"error\":\"the Qwen answer-at-once capture had not ended by $STOP_NOREASON: this one was not started\""
  fi
) &
PID_NOREASON=$!
wait $PID_BLOCK; wait $PID_NOREASON
ev capture-run-end "nemotron-block" "\"note\":\"the two Nemotron captures (served model's step-size limit) finished or stopped: copy the .tgz files in results/activations back\""
