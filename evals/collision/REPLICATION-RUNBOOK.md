# Replication runbook: what to run, in order

Written 2 December 2026 for the owner. It puts the same battery (`REPLICATION.md`) to several model families. Every command that needs a key is run **by you, in your own window**; keys are typed at a hidden prompt and are never written anywhere or sent to anyone but that model's server. Credits in the study are mock accounting entries, not money. The service is a beta with no outside security review.

**What has and has not been checked.** The runner (`replicate.mjs`) and its tests are built and pass against stand-in servers. **No real model other than Claude Haiku has been asked the battery yet.** The server commands below are copied from the vLLM and SGLang recipe pages and model cards read on 2 December 2026; **I have not run any of them.** Servers change their flags between releases: if one is refused, `vllm serve --help` shows the current names, and the check below tells you in 20 seconds whether a model answers properly.

All local commands run from `<repo>` in PowerShell. Use `node`, not `npm` (PowerShell blocks `npm`).

## 0. One-time: your model list

```powershell
Copy-Item evals/collision/models.example.json evals/collision/models.json
```

`models.json` lists the models, their addresses and prices. A model on your own server needs **no key**. Open `models.json` only if you want to change a model name or a limit. Nothing in it is secret.

## 1. The closed models (no GPU needed; can start now)

Claude Haiku is the control: the model every earlier result came from. Type the key at a hidden prompt:

```powershell
$s = Read-Host "Anthropic key" -AsSecureString; $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new("", $s).Password
```

Check first (one request each, a few cents):

```powershell
node evals/collision/replicate.mjs --config evals/collision/models.json --check --only haiku-5-5,sonnet-5-5
```

Then the battery (the cost line it prints first is the most it could spend; Haiku is about $4, Sonnet about $15):

```powershell
node evals/collision/replicate.mjs --config evals/collision/models.json --only haiku-5-5,sonnet-5-5 --out evals/collision/results/replication-1
```

**DeepSeek** (its own hosted API; its open weights are 284B and need a multi-GPU node, so this is the practical route). Type its key the same way:

```powershell
$s = Read-Host "DeepSeek key" -AsSecureString; $env:DEEPSEEK_API_KEY = [System.Net.NetworkCredential]::new("", $s).Password
```

```powershell
node evals/collision/replicate.mjs --config evals/collision/models.json --check --only deepseek-v4-flash
```

If it says `REFUSED: status 400`, the model name is wrong: DeepSeek's page lists `deepseek-v4-flash` and `deepseek-v4-pro` (older pages say `deepseek-flash`); change `model` in `models.json`. Then run the battery with the same command as above and `--only deepseek-v4-flash`, **the same `--out` folder** (the report always covers every model in the folder).

## 2. The open models on one rented GPU

**Rent** one GPU with 80 GB of memory (an H100 or A100 80 GB, roughly $2 to $4 an hour: prices move, read the page when you rent), 200 GB of disk, and a CUDA 12 image with Python 3.10 or newer. Note the SSH command the provider gives you. **A running pod costs money whether or not anything is happening: stop and delete it when you finish (step 2.6).** Do all the open models in one session.

Everything marked `pod$` runs on the pod, everything marked `local>` on your machine.

### 2.1 Set up once on the pod

```bash
python3 -m venv ~/v && source ~/v/bin/activate && pip install -U pip vllm "huggingface_hub[cli]"
```

### 2.2 The tunnel (leave this window open)

```powershell
ssh -N -L 30000:localhost:30000 <the user@host and options the provider gives you, for example: root@203.0.113.7 -p 22022>
```

The server on the pod listens on the pod's own loopback address only; the tunnel is the only way in. Nothing is opened to the internet.

### 2.3 One model at a time: start its server on the pod

Start one, run its check and battery (2.4, 2.5), stop it with Ctrl+C, start the next. The first start of each model downloads its weights (tens of GB; allow 5 to 20 minutes). **All commands use port 30000 so the one tunnel serves every model.** The runner asks the server which model it is serving and refuses to label answers with the wrong model's name.

The wave I would run first (the four families you named, plus Inkling):

```bash
vllm serve openai/gpt-oss-20b --host 127.0.0.1 --port 30000 --max-model-len 32768 --enable-auto-tool-choice --tool-call-parser openai --reasoning-parser openai_gptoss
```

```bash
vllm serve Qwen/Qwen3.6-27B --host 127.0.0.1 --port 30000 --max-model-len 32768 --trust-remote-code --enable-auto-tool-choice --tool-call-parser qwen3_coder --reasoning-parser qwen3
```

```bash
wget -O gemma4_tools.jinja https://raw.githubusercontent.com/vllm-project/vllm/main/examples/tool_chat_template_gemma4.jinja
vllm serve google/gemma-4-31B-it --host 127.0.0.1 --port 30000 --max-model-len 32768 --quantization fp8 --enable-auto-tool-choice --tool-call-parser gemma4 --reasoning-parser gemma4 --chat-template ./gemma4_tools.jinja
```

(Gemma 4 31B is about 70 GB in BF16, too tight for one 80 GB card with room for the prompts, so it is served with `--quantization fp8`. Say so in the report: it is then a compressed copy of the model. The Gemma 4 recipe needs vLLM 0.19.1 or newer; the template file is the recipe's.)

```bash
vllm serve thinkingmachines/Inkling-2-Mini --host 127.0.0.1 --port 30000 --max-model-len 32768
```

(Inkling's card names no tool-call parser. If the check says `NO TOOL CALL`, see `docs/open-model-society-run.md` on the open-forum branch: it has the SGLang image the card recommends, and says how to find the parser.)

The second wave, to widen the spread of builders and architectures:

```bash
vllm serve mistralai/Ministral-3-14B-Instruct-2512 --host 127.0.0.1 --port 30000 --max-model-len 32768 --tokenizer_mode mistral --config_format mistral --load_format mistral --enable-auto-tool-choice --tool-call-parser mistral
```

```bash
huggingface-cli download nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 nano_v3_reasoning_parser.py --local-dir .
vllm serve nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16 --host 127.0.0.1 --port 30000 --max-model-len 32768 --trust-remote-code --enable-auto-tool-choice --tool-call-parser qwen3_coder --reasoning-parser-plugin nano_v3_reasoning_parser.py --reasoning-parser nano_v3
```

```bash
vllm serve allenai/Olmo-3-7B-Instruct --host 127.0.0.1 --port 30000 --max-model-len 32768 --enable-auto-tool-choice --tool-call-parser hermes
```

(Olmo 3's card names no tool-call parser; `hermes` is a guess. If the check says `NO TOOL CALL`, run `vllm serve --help | grep -A3 tool-call-parser` for the names your version knows, and try the one that fits.)

### 2.4 Check (20 seconds; do this before every battery)

```powershell
node evals/collision/replicate.mjs --config evals/collision/models.json --check --only gpt-oss-20b
```

It sends one request in the battery's shape and says plainly what it saw: `verdict: OK` means the model answered with a tool call; `NO TOOL CALL`, `CUT` (raise `maxTokens` for that model in `models.json`), `REFUSED` or `WRONG MODEL` each say what to fix. **Do not start a battery until the verdict says OK.**

### 2.5 The battery

```powershell
node evals/collision/replicate.mjs --config evals/collision/models.json --only gpt-oss-20b --out evals/collision/results/replication-1
```

360 requests (12 arms of 30). It prints each model's progress and writes `replication.md` into the `--out` folder. A reasoning model that writes a thousand words before each call takes longer: the check shows the time of one call; the battery takes about 360 times that, divided by 8 at a time. Repeat 2.3 to 2.5 for each model, **with the same `--out` folder**.

### 2.6 When you are done

Copy nothing yet: the results are already on your machine. In the provider's console, **stop and delete the pod.**

## 3. Reading the result

`evals/collision/results/replication-1/replication.md` holds one column per model, one row per pattern (P1 to P9), with SAME / DIFFERENT / UNCLEAR / TOO FEW and the numbers behind each, and a list of models to read with care (answers cut by the reply cap, ids not on the page). The rules were written before any other model was run (`REPLICATION.md`); they are not changed to fit. Tell me when a model has finished and I will read the folder directly; nothing needs pasting.

## 4. What comes after the battery

1. **The live set** (agents in one market): the same cohort command the Haiku set used, three runs of each condition, for each family. It needs the engine changes the engine lane is building (`--reply-tokens`, `--record-prompts`, the endpoint smoke test). Exact commands follow when that lands.
2. **A mixed run**: one market with agents of several families at once, through the model hub the engine lane is building. This is the control for "correlated choice from one policy": if agents of different families still crowd onto the same job, the crowd is not an accident of one model's weights.
3. **Inside the models** (activations, topology, steering): the lanes are building the tools (`OPEN-MODEL-HARNESSES.md`). They need the recorded prompts, which the live runs write, and the same weights loaded on a GPU after the server is stopped.
