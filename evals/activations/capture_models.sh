#!/usr/bin/env bash
# The look-inside captures of the three one-hour runs, one model after another, on the pod, once the GPU is free (3 December 2026).
#
#   bash evals/activations/capture_models.sh <stop-at gpt-oss-20b> <stop-at nemotron-3-nano> <stop-at qwen3-8-27b>        (UTC times, e.g. 2026-12-03T18:55:00Z)
#
# For each model: the capture reads the recorded OFFER moments of the model's one-hour run, with the serving engine's own prompt ids (rendered on the CPU by a GPU-less vLLM render
# server and checked token for token against the counts the real server recorded), writes the model's own recorded reasoning and the start of its call back after the prompt
# (teacher forcing), and reads the model at the token before the job id: the moment it decides. Prompts are read in an interleaved order and no new prompt starts after the
# model's stop time, so a run that is cut by the clock still holds an even sample of the whole hour. A prompt that fails is recorded and the run goes on.
# It writes events to the session log (capture-start, capture-progress, capture-end, capture-failed) and one tar.gz per model next to the store. No key or token is read or written.
# CPU rendering and the weights are needed on the pod already (the prompts of a run that is still going are rendered only once its `hour-end` is in the session log).
set -u
[ "${CAPTURE_MODELS_NOMAIN:-}" = 1 ] || source /root/asp-pod/env.sh >/dev/null 2>&1       # (a test sources this file with CAPTURE_MODELS_NOMAIN=1 and its own paths)
export HF_HUB_OFFLINE=1 PYTHONPATH=/root/asp-pod/kit PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True
KIT=${KIT:-/root/asp-pod/kit}
cd "$KIT" 2>/dev/null || true
RES=${RES:-$KIT/evals/collision/pod/results}
ACT=${ACT:-$RES/activations}
LOGF=${LOGF:-$KIT/evals/collision/pod/logs/session-log.jsonl}
PROGRESS_EVERY_S=${PROGRESS_EVERY_S:-150}
mkdir -p "$ACT/ids" "$(dirname "$LOGF")"

ev() {   # ev <event> <label> <json fields without braces>
  printf '{"at":"%s","event":"%s","label":"%s"%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "${3:+,$3}" >> "$LOGF"
  echo "$(date -u +%H:%M:%S) $1 [$2] ${3:-}"
}

gpu_used_mib() { nvidia-smi --query-gpu=memory.used --format=csv,noheader,nounits 2>/dev/null | head -1 | tr -d ' '; }

wait_for_gpu() {   # the Qwen hour must have ended and its server stopped: the capture and a server both want the GPU's memory
  local waited=0
  while true; do
    local used; used=$(gpu_used_mib); used=${used:-99999}
    if ! pgrep -f 'vllm serve' >/dev/null 2>&1 && [ "$used" -lt 4000 ]; then ev capture-gpu-free "all" "\"usedMiB\":$used,\"waitedS\":$waited"; return 0; fi
    sleep 15; waited=$((waited + 15))
    if [ $((waited % 300)) -eq 0 ]; then ev capture-waiting "all" "\"usedMiB\":$used,\"waitedS\":$waited"; fi
    if [ $waited -ge 3600 ]; then ev capture-failed "all" "\"error\":\"the GPU was not free after 60 minutes\""; return 1; fi
  done
}

wait_for_hour_end() {   # <label>: its run folder is final once hour-end is logged
  local waited=0
  while ! { grep '"hour-end"' "$LOGF" 2>/dev/null | grep -q "\"$1\""; }; do
    sleep 15; waited=$((waited + 15)); [ $waited -ge 3600 ] && { ev capture-failed "$1" "\"error\":\"no hour-end for $1 after 60 minutes\""; return 1; }
  done
  return 0
}

cap() {   # cap <label> <hf id> <requests folder> <ids file> <stop-at> <extra capture options...>
  local label=$1 hf=$2 req=$3 ids=$4 stop=$5; shift 5
  local out=$ACT/$label-decision clog=$ACT/$label-decision.capture.log
  [ -f "$ids" ] || { ev capture-failed "$label" "\"error\":\"no ids file $ids\""; return 1; }
  ev capture-start "$label" "\"model\":\"$hf\",\"stopAt\":\"$stop\",\"ids\":\"$(basename "$ids")\",\"rows\":$(wc -l < "$ids")"
  local t0; t0=$(date +%s)
  python -m evals.activations.capture --model "$hf" --requests "$req" --server-ids "$ids" --server-tokenizer same --decision reply --order interleaved \
    --positions last,decision --dtype float16 --model-dtype bfloat16 --verify-choices 3 --stop-at "$stop" --out "$out" --resume "$@" > "$clog" 2>&1 &
  local pid=$!
  while kill -0 $pid 2>/dev/null; do
    for _ in $(seq $((PROGRESS_EVERY_S / 5 + 1))); do kill -0 $pid 2>/dev/null || break; sleep 5; done
    local last n of secs failed
    last=$(grep -E '^\[[0-9]+/[0-9]+\] ' "$clog" | tail -1)
    n=$(echo "$last" | sed -E 's/^\[([0-9]+)\/([0-9]+)\].*/\1/'); of=$(echo "$last" | sed -E 's/^\[([0-9]+)\/([0-9]+)\].*/\2/')
    secs=$(echo "$last" | sed -E 's/.* ([0-9.]+)s$/\1/'); failed=$(grep -c '^FAILED ' "$clog")
    kill -0 $pid 2>/dev/null && ev capture-progress "$label" "\"done\":${n:-0},\"of\":${of:-0},\"lastPromptS\":\"${secs:-?}\",\"failed\":$failed,\"elapsedMin\":$(( ($(date +%s) - t0) / 60 ))"
  done
  wait $pid; local code=$?
  local mins=$(( ($(date +%s) - t0) / 60 ))
  if [ $code -ne 0 ]; then ev capture-failed "$label" "\"exit\":$code,\"minutes\":$mins,\"error\":$(tail -n 3 "$clog" | tr '\n' ' ' | cut -c1-300 | python -c 'import json,sys; print(json.dumps(sys.stdin.read()))')"; fi
  local summary
  summary=$(python - "$out" <<'PY'
import json, sys
try:
    m = json.load(open(sys.argv[1] + "/manifest.json"))
    c = m.get("capture_summary", {})
    print(json.dumps({"prompts": m.get("n_prompts"), "processed": c.get("processed"), "failed": len(c.get("failed", [])), "notRun": c.get("not_run"), "seconds": c.get("seconds"), "stoppedByClock": c.get("stopped_by_stop_at")}))
except Exception as e:
    print(json.dumps({"summaryError": str(e)[:120]}))
PY
)
  ev capture-end "$label" "\"exit\":$code,\"minutes\":$mins,\"summary\":$summary"
  ( cd "$ACT" && tar czf "$label-decision.tgz" --exclude=_partial "$label-decision" "$label-decision.capture.log" "ids/${label}-offers.ids.jsonl" "ids/${label}-offers.ids.jsonl.meta.json" 2>/dev/null; ls -la "$label-decision.tgz" | cut -c1-120 )
  return $code
}

if [ "${CAPTURE_MODELS_NOMAIN:-}" != 1 ]; then
STOP_GPTOSS="${1:?stop time for gpt-oss-20b}"; STOP_NEMOTRON="${2:?stop time for nemotron-3-nano}"; STOP_QWEN="${3:?stop time for qwen3-8-27b}"
ev capture-run-start "all" "\"stopGptOss\":\"$STOP_GPTOSS\",\"stopNemotron\":\"$STOP_NEMOTRON\",\"stopQwen\":\"$STOP_QWEN\""
wait_for_hour_end qwen3-8-27b || true
wait_for_gpu || exit 1

# Qwen's final prompt ids (CPU only, about a minute): its run folder is final now
QRUN=$(ls -d $RES/live-hour/qwen3-8-27b/out/cohort-* | tail -1)
if [ ! -f "$ACT/ids/qwen3-8-27b-offers.ids.jsonl" ]; then
  RENDER_EXTRA="--only-offers" bash /tmp/render-run.sh qwen3-8-27b-offers Qwen/Qwen3.8-27B "$QRUN" 100000 8104 \
    --enable-auto-tool-choice --tool-call-parser qwen3_coder --reasoning-parser qwen3 --max-model-len 65536 --tensor-parallel-size 1 --generation-config vllm > "$ACT/ids/qwen3-8-27b-offers.render.out" 2>&1
  ev capture-ids "qwen3-8-27b" "\"render\":$(tail -n 2 "$ACT/ids/qwen3-8-27b-offers.render.out" | tr '\n' ' ' | cut -c1-400 | python -c 'import json,sys; print(json.dumps(sys.stdin.read()))')"
fi

cap gpt-oss-20b openai/gpt-oss-20b "$RES/live-hour/gpt-oss-20b__hour1-guard-on/out/cohort-20261203T145147Z" "$ACT/ids/gpt-oss-20b-offers.ids.jsonl" "$STOP_GPTOSS" \
    --layers all --kinds resid_post,attn_out,mlp_out,attn_pattern,router --attn-implementation eager --max-tokens 12500
cap nemotron-3-nano nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 "$RES/live-hour/nemotron-3-nano/out/cohort-20261203T155414Z" "$ACT/ids/nemotron-3-nano-offers.ids.jsonl" "$STOP_NEMOTRON" \
    --layers all --kinds resid_post,mixer_out,attn_pattern,router --max-tokens 30000
cap qwen3-8-27b Qwen/Qwen3.8-27B "$QRUN" "$ACT/ids/qwen3-8-27b-offers.ids.jsonl" "$STOP_QWEN" \
    --layers all --kinds resid_post,attn_out,mlp_out,attn_pattern --max-tokens 30000
ev capture-run-end "all" "\"note\":\"all three captures finished or stopped: copy the .tgz files in results/activations back\""
fi
