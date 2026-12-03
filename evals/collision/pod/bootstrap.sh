#!/usr/bin/env bash
# Sets up a fresh Linux pod with an NVIDIA GPU for the pile-up study. Safe to run again: every step checks first and skips what is done.
#   bash bootstrap.sh [--kit ~/pod-kit.tar.gz] [--disk /workspace] [--nightly] [--upgrade] [--dry-run]
#     --kit      the kit that make-kit.mjs built (default: pod-kit.tar.gz beside this script, else in your home folder)
#     --disk     the big disk for caches, the virtual environment and the kit (default: the mounted disk with the most free space)
#     --nightly  install a vLLM NIGHTLY into a second environment (venv-nightly) for the models whose serving.json record says vllm.nightly true
#     --upgrade  upgrade vLLM in an environment that already has it
#     --dry-run  print what would be done and change nothing
# It never asks for, prints, reads or stores a token. For a gated model (Llama, and any other whose page asks you to accept a licence) YOU type `huggingface-cli login` yourself afterwards.
set -euo pipefail

KIT=""; DISK=""; NIGHTLY=0; UPGRADE=0; DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --kit) KIT="$2"; shift 2 ;;
    --disk) DISK="$2"; shift 2 ;;
    --nightly) NIGHTLY=1; shift ;;
    --upgrade) UPGRADE=1; shift ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    *) echo "unknown option: $1 (see --help)" >&2; exit 2 ;;
  esac
done

say() { printf '== %s\n' "$*"; }
run() { if [ "$DRY" = 1 ]; then printf '   (dry run) %s\n' "$*"; else "$@"; fi; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ---- 1. the GPU
say "1. the GPU"
if [ "${POD_SKIP_GPU_CHECK:-0}" = 1 ]; then
  echo "   GPU check skipped (POD_SKIP_GPU_CHECK=1: for a test machine only)"
elif ! command -v nvidia-smi >/dev/null 2>&1; then
  echo "   FAILED: nvidia-smi is not on this machine. This is not a GPU pod, or the driver is not installed. Rent a pod with an NVIDIA GPU and a CUDA image." >&2
  exit 1
else
  nvidia-smi --query-gpu=index,name,memory.total,driver_version --format=csv,noheader | sed 's/^/   /'
  NGPU="$(nvidia-smi --query-gpu=index --format=csv,noheader | wc -l | tr -d ' ')"
  echo "   $NGPU GPU(s) seen"
fi

# ---- 2. the big disk
say "2. the big disk"
if [ -z "$DISK" ]; then
  best=""; bestfree=0
  for d in /workspace /data /mnt /scratch /runpod-volume "$HOME"; do
    [ -d "$d" ] && [ -w "$d" ] || continue
    free="$(df -Pk "$d" | awk 'NR==2{print $4}')"
    if [ "${free:-0}" -gt "$bestfree" ]; then best="$d"; bestfree="$free"; fi
  done
  DISK="${best:-$HOME}"
fi
echo "   using $DISK ($(df -Ph "$DISK" | awk 'NR==2{print $4}') free). The biggest models need hundreds of GB: if that is too little, rent more disk."
ROOT="$DISK/asp-pod"
for d in hf pip uv npm kit; do run mkdir -p "$ROOT/$d"; done

# ---- 3. the caches move to the big disk (no secret goes in this file)
say "3. caches and environment"
ENVSH="$ROOT/env.sh"
if [ "$DRY" = 0 ]; then
  cat > "$ENVSH" <<EOF
# written by bootstrap.sh; source it in every new shell: source $ENVSH   (it holds paths only, no token)
export HF_HOME="$ROOT/hf"
export HF_HUB_ENABLE_HF_TRANSFER=1
export PIP_CACHE_DIR="$ROOT/pip"
export UV_CACHE_DIR="$ROOT/uv"
export npm_config_cache="$ROOT/npm"
export ASP_POD_ROOT="$ROOT"
[ -d "$ROOT/node/bin" ] && export PATH="$ROOT/node/bin:\$PATH"
[ -f "$ROOT/venv/bin/activate" ] && [ -z "\${VIRTUAL_ENV:-}" ] && source "$ROOT/venv/bin/activate"
EOF
  grep -qs "asp-pod/env.sh" "$HOME/.bashrc" 2>/dev/null || echo "source $ENVSH" >> "$HOME/.bashrc"
else echo "   (dry run) would write $ENVSH and add a line to ~/.bashrc"; fi
export HF_HOME="$ROOT/hf" HF_HUB_ENABLE_HF_TRANSFER=1 PIP_CACHE_DIR="$ROOT/pip" UV_CACHE_DIR="$ROOT/uv" npm_config_cache="$ROOT/npm"

# ---- 4. Node 22.18 or newer (the study runs TypeScript directly, with no build step)
say "4. Node"
node_ok() { command -v node >/dev/null 2>&1 && node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)'; }
if node_ok; then echo "   node $(node -v) is new enough"
elif [ -x "$ROOT/node/bin/node" ] && PATH="$ROOT/node/bin:$PATH" node_ok; then echo "   node from $ROOT/node is new enough"; export PATH="$ROOT/node/bin:$PATH"
else
  arch="$(uname -m)"; case "$arch" in x86_64) narch=x64 ;; aarch64|arm64) narch=arm64 ;; *) echo "   FAILED: no Node build for $arch" >&2; exit 1 ;; esac
  echo "   installing the newest Node 22 from nodejs.org for linux-$narch (checked against its published SHA-256)"
  if [ "$DRY" = 1 ]; then echo "   (dry run) would download and unpack Node 22"; else
    tmp="$(mktemp -d)"; base="https://nodejs.org/dist/latest-v22.x"
    curl -fsSL "$base/SHASUMS256.txt" -o "$tmp/SHASUMS256.txt"
    line="$(grep "linux-$narch.tar.xz" "$tmp/SHASUMS256.txt" | head -1)"; file="$(echo "$line" | awk '{print $2}')"
    [ -n "$file" ] || { echo "   FAILED: could not find a linux-$narch build in the Node 22 list" >&2; exit 1; }
    curl -fsSL "$base/$file" -o "$tmp/$file"
    (cd "$tmp" && echo "$line" | sha256sum -c -) || { echo "   FAILED: the Node download does not match its published checksum" >&2; exit 1; }
    rm -rf "$ROOT/node"; mkdir -p "$ROOT/node"; tar -xJf "$tmp/$file" -C "$ROOT/node" --strip-components=1; rm -rf "$tmp"
    export PATH="$ROOT/node/bin:$PATH"; echo "   installed node $(node -v)"
  fi
fi

# ---- 5. Python environment with vLLM
say "5. vLLM"
mkvenv() { # $1 = folder, $2 = release|nightly
  local v="$1" kind="$2"
  command -v python3 >/dev/null 2>&1 || { echo "   FAILED: python3 is not installed" >&2; exit 1; }
  if [ ! -f "$v/bin/activate" ]; then
    if [ "$DRY" = 1 ]; then run python3 -m venv "$v"
    elif ! python3 -m venv "$v"; then
      # Some pod images ship Python without its venv module (Debian and Ubuntu keep it in a separate package). A pod gives you root, so install it and try once more.
      echo "   python3 -m venv failed: installing the venv package with apt-get, then trying once more"
      rm -rf "$v"
      pyv="$(python3 -c 'import sys; print("%d.%d" % sys.version_info[:2])')"
      { DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "python${pyv}-venv"; } \
        || DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv \
        || { echo "   FAILED: python3 has no venv module and apt-get could not install one" >&2; exit 1; }
      python3 -m venv "$v"
    fi
  fi
  if [ "$DRY" = 1 ]; then echo "   (dry run) would install vLLM ($kind) into $v"; return; fi
  # shellcheck disable=SC1091
  . "$v/bin/activate"
  python -m pip install -q -U pip
  if python -c 'import vllm' >/dev/null 2>&1 && [ "$UPGRADE" = 0 ]; then echo "   vLLM $(python -c 'import vllm; print(vllm.__version__)') is already in $v"
  elif [ "$kind" = nightly ]; then python -m pip install -U --pre vllm --extra-index-url https://wheels.vllm.ai/nightly
  else python -m pip install -U vllm; fi
  python -m pip install -q -U huggingface_hub hf_transfer || true   # fast transfer; hf_xet comes with new huggingface_hub
  python -m pip install -q -U accelerate || true   # only the capture phase needs it (evals.activations.capture loads the weights in plain Python, device_map "auto"); torch, transformers, numpy and safetensors come with vLLM
  command -v huggingface-cli >/dev/null 2>&1 || command -v hf >/dev/null 2>&1 || python -m pip install -q -U "huggingface_hub[cli]"
  deactivate
}
mkvenv "$ROOT/venv" release
if [ "$NIGHTLY" = 1 ]; then mkvenv "$ROOT/venv-nightly" nightly; else echo "   (a nightly vLLM is only installed with --nightly; serving.json marks which models need one)"; fi

# ---- 6. the study kit
say "6. the study kit"
[ -n "$KIT" ] || { for c in "$here/pod-kit.tar.gz" "$HOME/pod-kit.tar.gz"; do [ -f "$c" ] && KIT="$c" && break; done; }
if [ -z "$KIT" ] || [ ! -f "$KIT" ]; then
  echo "   FAILED: the kit (pod-kit.tar.gz) was not found. Copy it from your machine with the scp line make-kit.mjs printed, or give --kit <file>." >&2; exit 1
fi
sum="$(sha256sum "$KIT" | awk '{print $1}')"
if [ -f "$ROOT/kit/.kit.sha256" ] && [ "$(cat "$ROOT/kit/.kit.sha256")" = "$sum" ]; then echo "   the kit is already unpacked (same checksum)"
else
  if [ "$DRY" = 1 ]; then echo "   (dry run) would unpack $KIT into $ROOT/kit"; else
    # keep what earlier sessions wrote (logs, results); replace the code
    tar -xzf "$KIT" -C "$ROOT/kit"; echo "$sum" > "$ROOT/kit/.kit.sha256"; echo "   unpacked $KIT"
  fi
fi
if [ "$DRY" = 0 ]; then
  ( cd "$ROOT/kit"
    if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --loglevel=error || npm install --no-audit --no-fund --loglevel=error
    else npm install --no-audit --no-fund --loglevel=error; fi )
else echo "   (dry run) would run npm ci in $ROOT/kit"; fi

# ---- 7. what this pod is: versions to pod/logs/session.json
say "7. versions"
if [ "$DRY" = 0 ]; then
  LOGS="$ROOT/kit/evals/collision/pod/logs"; mkdir -p "$LOGS"
  . "$ROOT/venv/bin/activate"
  export POD_ROOT="$ROOT" POD_LOGS_DIR="$LOGS" POD_NIGHTLY="$NIGHTLY"
  SHA="$(cat "$ROOT/kit/KIT-SHA.txt" 2>/dev/null || (cd "$ROOT/kit" && git rev-parse HEAD 2>/dev/null) || echo unknown)"; export POD_KIT_SHA="$SHA"
  export POD_DRIVER="$(nvidia-smi --query-gpu=driver_version --format=csv,noheader 2>/dev/null | head -1 || true)"
  export POD_GPUS="$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null | tr '\n' ';' || true)"
  export POD_NODE="$(node -v)" POD_NPM="$(npm -v)" POD_PY="$(python --version 2>&1)"
  python - <<'PY'
import json, os, sys, datetime
def ver(mod):
    try:
        m = __import__(mod); return getattr(m, "__version__", "?")
    except Exception as e:
        return "not installed"
torch_cuda = None
try:
    import torch; torch_cuda = torch.version.cuda
except Exception:
    pass
info = {
    "bootstrappedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "vllm": ver("vllm"), "torch": ver("torch"), "cuda": torch_cuda, "driver": os.environ.get("POD_DRIVER") or None,
    "gpus": os.environ.get("POD_GPUS") or None, "node": os.environ["POD_NODE"], "npm": os.environ["POD_NPM"], "python": os.environ["POD_PY"],
    "huggingface_hub": ver("huggingface_hub"), "transformers": ver("transformers"), "accelerate": ver("accelerate"), "kitSha": os.environ["POD_KIT_SHA"], "nightlyEnvironment": os.environ["POD_NIGHTLY"] == "1",
}
path = os.path.join(os.environ["POD_LOGS_DIR"], "session.json")
json.dump(info, open(path, "w"), indent=1); open(path, "a").write("\n")
print("   wrote", path); print("  ", json.dumps(info))
PY
  deactivate
else echo "   (dry run) would write pod/logs/session.json (vllm, torch, cuda, driver, node, kit sha)"; fi

say "done"
cat <<EOF
Next:
  1. source $ENVSH
  2. only if you will use a gated model (Llama): accept its licence on huggingface.co, then type  huggingface-cli login  yourself. Nothing here asked for a token.
  3. cd $ROOT/kit && node evals/collision/pod/session.mjs --schedule <your schedule.json> --hours 8 --price <usd per GPU-hour>
Do NOT put an Anthropic or DeepSeek key on this machine: the pod runs open models only.
EOF
