#!/usr/bin/env bash
# UNTESTED on a real GPU. Wraps POD.md steps 3 to 5 for one model. No key or token is read or written here.
# Usage: bash evals/activations/pod_run.sh <hf id or folder> <requests.jsonl|run folder> <family> [extra capture options...]
#   family: decoder | qwen-hybrid | gpt-oss | nemotron | inkling
set -euo pipefail
MODEL="$1"; REQ="$2"; FAMILY="$3"; shift 3
NAME="$(basename "$MODEL")"
OUT="stores/${NAME}"
case "$FAMILY" in
  decoder)     OPTS="--layers every:4 --kinds resid_post,attn_out,mlp_out,attn_pattern" ;;
  qwen-hybrid) OPTS="--layers every:4 --kinds resid_post,attn_out,mlp_out,attn_pattern,router" ;;
  gpt-oss)     OPTS="--layers every:2 --kinds resid_post,attn_out,mlp_out,attn_pattern,router --attn-implementation eager --max-tokens 8000" ;;
  nemotron)    OPTS="--layers every:4 --kinds resid_post,mixer_out,attn_pattern,router" ;;
  inkling)     OPTS="--layers every:4 --kinds resid_post,router --trust-remote-code" ;;
  *) echo "unknown family $FAMILY"; exit 2 ;;
esac
EXTRA=""; [ "$FAMILY" = "inkling" ] && EXTRA="--trust-remote-code"
python -m evals.activations.capture --model "$MODEL" --dump-modules --out "stores/${NAME}-modules.txt" $EXTRA
python -m evals.activations.capture --model "$MODEL" --requests "$REQ" --dry-run $OPTS "$@" | tail -n 25
echo "--- smoke test (3 prompts) ---"
python -m evals.activations.capture --model "$MODEL" --requests "$REQ" --out "stores/${NAME}-smoke" --max-prompts 3 --layers every:8 --kinds resid_post --choices on --verify-choices 3 $EXTRA "$@"
echo "Look at stores/${NAME}-smoke/choices.jsonl (verify_max_abs_logprob_diff, probabilities) before going on. Press Enter to run the full capture, Ctrl-C to stop."
read -r _
python -m evals.activations.capture --model "$MODEL" --requests "$REQ" --out "$OUT" --positions last,decision --dtype float16 --choices auto --resume $OPTS "$@"
echo "done: $OUT. Copy back with: tar czf ${NAME}.tgz $OUT --exclude=_partial"
