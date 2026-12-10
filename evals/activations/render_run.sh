#!/bin/bash
# Renders the exact prompt ids of a run's recorded requests with a GPU-less vLLM render server, for the look-inside capture (evals/activations/server_ids.py).
# usage: render-run.sh <label> <hf id> <requests folder> <how many prompts> <port> [the serving flags of the real server, as it was started]
# CPU only (CUDA_VISIBLE_DEVICES empty) and nice'd: it must not disturb a run that is using the GPU and the cores. Prints one summary line at the end.
source /root/asp-pod/env.sh >/dev/null 2>&1
export CUDA_VISIBLE_DEVICES=""
LABEL=$1; HF=$2; REQ=$3; N=$4; PORT=$5; shift 5
EXTRA=${RENDER_EXTRA:---spread}
OUTD=/root/asp-pod/kit/evals/collision/pod/results/activations/ids
mkdir -p "$OUTD"
cd /root/asp-pod/kit
date -u +"render-run start %H:%M:%S UTC  $LABEL"
nohup nice -n 10 vllm launch render "$HF" --host 127.0.0.1 --port "$PORT" "$@" > "$OUTD/$LABEL.render-server.log" 2>&1 &
RP=$!
UP=0
for i in $(seq 1 100); do
  if curl -s -m 2 "http://127.0.0.1:$PORT/version" >/dev/null 2>&1; then echo "render server up after about $((i*3)) s"; UP=1; break; fi
  sleep 3
  if ! kill -0 $RP 2>/dev/null; then echo "render server died; log tail:"; tail -n 30 "$OUTD/$LABEL.render-server.log" | cut -c1-260; exit 1; fi
done
if [ $UP = 0 ]; then echo "render server not up after 300 s; log tail:"; tail -n 30 "$OUTD/$LABEL.render-server.log" | cut -c1-260; kill $RP; exit 1; fi
nice -n 10 python -m evals.activations.server_ids --url "http://127.0.0.1:$PORT" --requests "$REQ" --out "$OUTD/$LABEL.ids.jsonl" --max-prompts "$N" $EXTRA
RC=$?
kill $RP 2>/dev/null; sleep 2
date -u +"render-run end %H:%M:%S UTC  exit=$RC"
exit $RC
