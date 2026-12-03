# The pod kit: running the replication on a rented GPU

Written 2 December 2026 for the owner. It automates the manual steps of [REPLICATION-RUNBOOK.md](../REPLICATION-RUNBOOK.md) section 2: download each open model, start its server, find the tool-call setting that works, run the 360-answer battery, run the live markets, and (when the schedule asks for it) record the model's internal states on the prompts its agents saw, stop, next model. Credits in the study are mock accounting entries, not money. The service is a beta with no outside security review.

## What is UNTESTED (read this first)

**Nothing in this kit has run on a real GPU, a real vLLM, or the real Hugging Face.** Everything was tested on a Windows laptop with stand-ins: a small Node script that behaves like `vllm serve` (answers `/health`, `/v1/models`, `/v1/messages`, and can be told to fail), and stand-ins for `huggingface-cli`, `nvidia-smi` and the live-run script. The tests prove the logic: the commands built, the retry order, resume, the budget guard, the kit contents. They cannot prove that vLLM accepts these flags. The details are in [STATUS.md](STATUS.md).

The first model you run is the real test. **Run `gpt-oss-20b` alone first** (the schedule below), look at its `serve` output and `pod/logs/session-log.jsonl`, then let the rest go.

What each failure message means:

| Message | What it means | What to do |
|---|---|---|
| `FAILED: nvidia-smi is not on this machine` (bootstrap) | The pod has no NVIDIA driver, or is not a GPU pod. | Rent a GPU pod with a CUDA image. |
| `NOT ENOUGH DISK: ... needs about N GB` | The disk is smaller than the download. | Rent more disk (about 500 GB is enough while weights are deleted after each model, which is the default; the largest single model is 129 GB; the first session rents 600 GB), or drop the model. |
| `... is GATED: accept its licence ...` | A model whose page asks for a licence (Llama). | On huggingface.co accept it with your account; on the pod type `huggingface-cli login` yourself; then `--resume`. |
| `candidate 1 of 2 ... verdict: NO TOOL CALL` | The server runs, but this parser name did not turn the model's call into a tool call. | Nothing: it tries the next parser name by itself. |
| `the server does not know the parser name` | This vLLM version has no parser of that name. | Nothing: it tries the next. If every name fails: `vllm serve --help` lists the names this version knows; add one to that model's `parsers` in `serving.json`. |
| `OUT OF MEMORY` ... `Trying the next remedy` | The model, or its cache at this context length, did not fit. | Nothing: it tries a shorter context, then an 8-bit cache, then 8-bit weights. The report must say if the last one was used (a compressed copy of the model). |
| `GAVE UP: OUT OF MEMORY ... after every remedy` | None of the remedies was enough. | Leave this model for a node with more GPUs (`tp` in `serving.json`). |
| `LOAD FAILURE` | The server stopped for a reason that is not memory; the last lines of its log are printed. | Read them. Typical causes: this vLLM is too old for the model (see `vllm.min` in `serving.json`: some need `bootstrap.sh --nightly`), or a missing licence. |
| `the server did not answer within N s` | It never became ready. | Look at `pod/logs/<label>.server.log`. Big models can need `--timeout-s 3000`. |
| `port 30000 already answers ... NOT touching it` | Something this kit did not start is on the port. | Stop it yourself, or give `--port`. The kit never ends a process it did not start. |
| `SKIPPED: planned N min would pass the budget` | The budget guard: the phase would run past the hours you gave, minus 10 minutes. | Nothing is wrong. See "Running low on time" below. |
| `REFUSED: the kit was NOT kept` (make-kit) | A key-like string or a results folder was found in the files to be shipped. | It names the file. Remove the string; the kit is not built until it is gone. |

## The rules

- **No Anthropic key and no DeepSeek key ever goes on a rented machine.** The pod runs open models only; the closed models and DeepSeek's own API are run from your own computer (runbook section 1). The kit never asks for a key, never reads a token, and never writes one in a file or a log.
- You type `huggingface-cli login` yourself, and only for a gated model.
- **Never leave a pod running.** A running pod costs money whether or not anything is happening. When the session ends, copy the results back, then stop and delete the pod in the provider's console.
- Nothing on the pod is opened to the internet: the server listens on the pod's own address (127.0.0.1) only.

## Step by step

**1. On your computer: build the kit** (commit first: the kit is built from the last commit, and it warns if your working folder has changes it does not contain).

```powershell
node evals/collision/pod/make-kit.mjs
```

It prints the size (about 2 MB) and the `scp` line. It refuses to finish if the archive holds a results folder, `node_modules` or anything that looks like a key; it reads the finished archive back to check.

**2. Rent the pod.** One H200 (141 GB), a CUDA 12 image, Python 3.10 or newer, and **disk**: for the first session the owner chose a **600 GB volume disk plus a 50 to 100 GB container disk** (a 300 GB volume had filled up with the model cache on an earlier try). About 500 GB is enough with the defaults, because each model's downloaded files are deleted after its last phase (the largest single model is 129 GB; `--keep-weights` keeps them, and then the whole example schedule needs about 1.2 TB). For the giant models later: one node of 8 x H200 and about 2.5 TB of disk. Note the user, host and port the provider gives. Prices move weekly; read the page when you rent, and note the price per GPU-hour.

**RunPod specifics** (from RunPod's own documentation, read on 2 December 2026; check the pages again when you rent, the console changes):

- **Key first.** Make a key pair for this (`ssh-keygen -t ed25519 -f ~/.ssh/runpod_ed25519`) and paste the public half (the `.pub` file, one line) at console.runpod.io/user/credentials, under SSH Public Keys, **before** you deploy. The private half never leaves your machine.
- **Money.** Credits are prepaid and non-refundable; deploying needs at least one hour of credit; billing is per second (the account is charged every 5 minutes). **At a zero balance RunPod stops every running pod, and a pod without a network volume is terminated and its data cannot be recovered**, so add enough for the whole schedule up front (hours x price, plus a few dollars). Leave auto-pay off unless you want it.
- **Deploy.** Pods, Deploy, pick the GPU, name the pod, pick the template **Runpod PyTorch** (its SSH daemon is preconfigured), GPU count 1, On-Demand. Set the **volume disk** (it mounts at `/workspace`, survives a stop, is deleted by a terminate; $0.10 per GB a month while running, $0.20 while stopped) to 600 GB and the **container disk** to 50 to 100 GB (the container disk is wiped on a stop; the weights and the results live on the volume). The two disks add about $0.10 an hour: use the **total price per hour** the Deploy page shows (GPU and disks together) as `--price`. `bootstrap.sh` picks the mounted disk with the most free space, which will be `/workspace`. If the console offers a CUDA-version filter, take hosts with the newest CUDA (12.9 or later): a newer driver runs older software and not the other way round.
- **Connect.** On the pod's Connect tab use the line labelled **SSH over exposed TCP**: `ssh root@<ip> -p <port> -i <your private key file>`. Only this one (public IP, "full SSH") allows `scp`; the plain "SSH" line that goes through `ssh.runpod.io` does not.
- **Do not** paste RunPod's "Set up Runpod for me" line into a coding agent: it gives that agent control of the account and its spending. Deploy by hand.
- **End.** Copy the results back first (step 10), then **Terminate** the pod. A stopped pod still bills for its volume.

**3. Copy the kit and log in** (replace the user, host and port; add `-P <port>` to `scp` and `-p <port>` to `ssh` if the port is not 22):

```powershell
scp pod-kit.tar.gz evals/collision/pod/bootstrap.sh <user>@<host>:~/
ssh <user>@<host>
```

**4. On the pod: run inside tmux** so that a dropped connection does not end the session (if `tmux` is missing, `apt-get install -y tmux`, or use `nohup`: see the end).

```bash
tmux new -s pod
bash ~/bootstrap.sh --kit ~/pod-kit.tar.gz
source <DISK>/asp-pod/env.sh   # <DISK> is the folder the script printed after "using" (for example /workspace); it holds paths only
```

Add `--nightly` if the schedule includes a model whose `serving.json` record says `"nightly": true` (Inkling, GLM-4.7-Flash, LFM2.5, Mistral-Medium 3.5, Ergo). It takes several minutes and is safe to run again. It also installs `accelerate`, which only the capture phase needs. At the end it writes `pod/logs/session.json` with the versions (vLLM, torch, transformers, accelerate, CUDA, driver, Node, the kit's git commit).

**5. Only for a gated model**, type this yourself (it prompts for your token; nothing here sees it):

```bash
huggingface-cli login
```

**6. The first test: one small model, a few minutes.**

```bash
cd <DISK>/asp-pod/kit
echo '{"gpus":1,"models":[{"label":"gpt-oss-20b","phases":["download","serve+check","battery"],"samples":3}]}' > first.json
node evals/collision/pod/session.mjs --schedule first.json --hours 1 --price <usd per GPU-hour>
```

If this works, `pod/logs/session-log.jsonl` shows the measured speed and `pod/results/replication/gpt-oss-20b/` holds answers. If it fails, the message above tells you what it means.

**7. The real session.** For a full day copy `evals/collision/pod/schedule.example.json` and edit it (remove a model you do not want; the order is the order it runs in); for the first session on about $35 use `schedule.first-session.json` (next paragraph):

```bash
node evals/collision/pod/session.mjs --schedule evals/collision/pod/schedule.example.json --hours 8 --price <usd per GPU-hour> --fresh
```

**The first session (about $35, one H200).** `schedule.first-session.json` runs five models in the order that gets the most from the money: `gpt-oss-20b` first (the real test of every flag, with the 100-agent runs and the capture phase), then Nemotron, Olmo (with capture), Ministral and Qwen3.8-27B, each with the battery and the three 10-agent runs. It leaves out the second live pass (`live2`), Gemma, `gpt-oss-120b` and the giants: a second session takes those. The planner's numbers (good to a factor of 1.5) say about 4.1 hours for the five; `--hours 4.5` lets the budget guard drop what no longer fits and leaves a few dollars unspent. Work out `--hours` from your balance: the balance divided by the total price per hour, minus about 0.7 hour for the setup and the copy back, and a margin.

```bash
node evals/collision/pod/session.mjs --schedule evals/collision/pod/schedule.first-session.json --hours 4.5 --price <total usd per hour> --fresh
```

For each model, in order: download only what is needed; start `vllm serve` (one server at a time, always port 30000) and find the working tool-call parser; run the battery; run three live markets of 10 agents who arrive together; read them with rule L1 (REPLICATION.md); run two markets of 100 agents (baseline, then `--random-names`) if the model fits them and offered in live1 (section "The 100-agent runs" below); run six more of 10 only if the first three showed the crowd; only if the schedule names `capture` for it, record the model's internal states on the prompts its agents saw (section 'The capture phase' below); stop the server; delete the model's downloaded files (unless `--keep-weights`). A marker is written after each phase.

**Uniform sampling.** Every local server starts with `--generation-config vllm`, so every model runs at vLLM's default sampling and not at its vendor's own temperature (Qwen's 1.0 with top-k 20, Olmo's 0.6, Trinity's 0.15, Liquid's 0.1). That is the pre-registered setting. The vendor settings are a second pass: `node evals/collision/pod/serve.mjs <label> --vendor-sampling`, then run the battery by hand (`replicate.mjs --config pod/logs/models.pod.json --only <label> --out <another folder>`).

**8. Running low on time.** Nothing is started that would pass your hours minus 10 minutes. What was skipped, and what remains, is printed at the end and written to `pod/logs/session-state.json`. To see what fits with the speeds measured so far:

```bash
node evals/collision/pod/replan.mjs --schedule evals/collision/pod/schedule.example.json --write next.json
```

It prints a table and, with `--write`, a schedule of only what fits; run that with `session.mjs --resume`.

**9. Read the result.** On the pod, `pod/results/replication/replication.md` is the battery report (one column per model, as in the runbook); `pod/results/live/<label>/` holds the live runs (`node evals/collision/read-live.mjs --home pod/results/live/<label>/asp-home --last 3`); `pod/logs/` holds the session log (every phase, with times and the measured decode speed), `gpu.csv` (memory and use every 30 s) and one `<label>.flags.json` per model (the flags that worked, for the later steps that load the same weights).

**10. Copy the results back, then delete the pod.**

```powershell
scp -r <user>@<host>:<DISK>/asp-pod/kit/evals/collision/pod/results ./pod-results
scp -r <user>@<host>:<DISK>/asp-pod/kit/evals/collision/pod/logs ./pod-logs
```

Check that the copy is complete, then **stop and delete the pod in the provider's console.** The results are not on your computer until you copy them: a deleted pod takes them with it.

## If the SSH connection drops

The session keeps running in `tmux`. Log in again and `tmux attach -t pod`. If you did not use `tmux`: nothing is lost on the pod either, but the session stopped with your shell unless you started it with `nohup`:

```bash
nohup node evals/collision/pod/session.mjs --schedule <file> --hours 8 --price <usd> --fresh > session.out 2>&1 &
tail -f session.out
```

To continue a session that stopped (a dropped shell, a crash, a pod restart) add `--resume` to the same command, with the hours left (the budget counts from the first start, so give the original `--hours`: the guard measures from the recorded start). Phases that finished are skipped; a half-made live run is redone from the run it stopped in; a half-finished battery is kept under another name and run again. A server that is gone is restarted from the flags found earlier, without searching again.

## The files

| File | What it is |
|---|---|
| `serving.json` | One record per model (31 plus one extra): Hugging Face id, what to download, the `vllm serve` pieces, the ordered parser candidates, the thinking switch, the reply cap, and a `verified` block saying which lines were read on a page and which are guesses. |
| `bootstrap.sh` | Sets up a fresh pod: caches on the big disk, a virtual environment with vLLM, Node 22.18 or newer, the kit, fast downloads. Safe to run again. |
| `make-kit.mjs` | Builds `pod-kit.tar.gz` from tracked files and scans it for results and keys. |
| `serve.mjs` | Starts one model's server (a process it owns), waits, finds the working parser, `stop` ends only that process. |
| `session.mjs` | Runs the whole schedule, with resume, the budget guard, the live100 and capture phases and the deletion of weights (`--keep-weights` keeps them). |
| `replan.mjs` | Re-plans what is left from the measured speeds. |
| `lib.mjs`, `planning.mjs` | Shared parts: the command builder, the failure classifier, the planning arithmetic (calls `../gpu-plan.mjs`). |
| `capture.mjs` | The capture phase's options for each model family, where the recorded prompts are, and the smoke test's number (the phase itself is `runCapture` in `session.mjs`). |
| `schedule.example.json`, `schedule.node.example.json`, `schedule.first-session.json` | An 8-hour order for one H200, one for a node of 8 for the giant models, and the order for the first session on about $35. |
| `STATUS.md`, `ROWS.md` | What only a real GPU can prove, and the rows for the registers. |
| `live100.test.mjs` | The live100 phase and the deletion of weights, against the stand-ins. |
| `*.test.mjs`, `test/` | `node --test evals/collision/pod/*.test.mjs`; the stand-ins. |

## The 100-agent runs (the live100 phase)

After live1, a model gets two markets of 100 agents who arrive together: run 1 is the baseline, run 2 adds `--random-names` (a refused agent is told two jobs drawn at random for it). The flags are those of "The 100-agent ladder" in [../README.md](../README.md) (no `--orientation`, no `--markers`), `--max-agents 100`, `--kinds sponsored:50,key-only:50`, `--total-usd 25`, the local server and the model's reply cap. **"The hub kind" is not defined in anything this lane could read, so I kept the half-and-half kinds of the ladder's line and the model's own `--model`**: if the engine lane's `docs/open-model-hub.md` means something else, change `liveArgs100` in `session.mjs`.

- **When.** A model's live100 runs only if live1 was read (at least 2 runs read, each with at least 3 offers) **and** its `serving.json` record says `fits100` (100 agents at 8,000 tokens fit one H200, from `gpu-plan.mjs --seqs 100 --ctx 8000`). A model marked `"fp8-only"` (llama-3-1-8b, apertus-8b) is skipped unless the schedule says `"allowFp8": true` (top level or in the model's entry): the server is then restarted with 8-bit weights, the runs are marked a compressed copy, and the server is stopped after so later phases restart the full model. A model entry may carry `"agents": 40` (2 to 100) to run fewer agents on a model that does not fit 100. The reason for every model left out is printed and logged.
- **How long.** `--minutes` = clamp(ceil(2 x 8 calls x measured seconds per call / 60 x 1.3), 8, 30), from the speed that model's battery measured (the planner's figure when it did not run). The planner gives about 8 minutes a run for gpt-oss-20b, 12 for Nemotron, 16 for gpt-oss-120b and 19 for Qwen3.8-27B. The budget guard and `replan.mjs` count 2 x (that + 3 minutes of start and wind-down), so a live100 that would pass the budget is skipped and listed.
- **Where.** Its own ASP home, `results/live100/<label>/asp-home` (read with `node evals/collision/read-live.mjs --home pod/results/live100/<label>/asp-home --last 1`), with a marker after each run, so `--resume` between the two makes only the second.
- **Of the owner's eight first models**, gpt-oss-20b, qwen3-8-27b, nemotron-3-nano and gpt-oss-120b fit 100 agents on one card; gemma-4-31b, inkling-2-mini, ministral-3-14b and olmo-3-7b do not (their cache for 100 agents queues or needs 2 cards): they get 10-agent runs only unless you give them an `agents` number.
- **The engine lane is merged (2 December, by the lead).** `--reply-tokens`, `--record-prompts` and `--model-price` came with it; `--max-agents` and `--random-names` were here already (`evals/collision/live.mjs` handles them). The lead checked that the cohort command's free `plan` mode accepts every flag of the live100 command. No real open-model server has been run. Build the kit from the merged commit or a later one.

## The capture phase (the model's internals, from what its agents did)

**UNTESTED on a real GPU.** The tool behind it (`evals/activations/capture.py`; its guide is `evals/activations/POD.md`) has only run on tiny random models on a CPU, and this phase has only run against stand-ins.

- **What it is for.** The live runs record the prompts the agents really saw (`--record-prompts`: `agents/<id>/turns.jsonl` in a cohort run). After a model's live phases the capture phase stops the server (the server and this tool both want the GPU's memory), loads the same weights in plain Python, replays those prompts and saves, for each decision, the model's internal state by layer and the exact probability it gave each possible choice. That is what lets the analysis at home ask where in the model the choice is made, from what the agents did and not from a made-up board.
- **When.** Only when a model's `phases` in the schedule list `capture`: it is not in the default list, because it costs GPU time and has never run. It needs `live1` (which records the prompts), runs after the live phases and before `stop`. `"capturePrompts": 150` in the model's entry (3 to 5000; the default is 150) sets how many prompts are replayed.
- **How.** A smoke test first: 3 prompts, every 8th layer, one kind of state, and the exact-choice check against the model's own forward pass (a difference above 0.25 prints a WARNING and is kept in the log). Then the full capture with the options of the model's family (`capture.mjs`, from section 5 of `evals/activations/POD.md`): gpt-oss with eager attention and router records, Nemotron with its mixer outputs, a plain decoder with attention patterns, Inkling with its remote code. It can be restarted: `--resume` is always on.
- **Where.** `results/activations/<label>/` (the store: `manifest.json`, the vectors, `choices.jsonl`) and `results/activations/<label>.capture.log`. It is under `results/`, so the copy back in step 10 brings it home; read it there with `python -m evals.internals.report`.
- **How long and how big.** A guess of 10 minutes plus the weights' size over 8 GB a minute (12 minutes for gpt-oss-20b, 17 for a 27B model); the first real capture replaces the guess. 150 prompts is a few hundred MB at most.
- **If it fails.** The phase is marked failed with the last lines of the log, the model's weights are kept (a second try does not download again) and the session goes on with the next model. Read `<label>.capture.log`; section 7 of `POD.md` lists what to send back. The tool's own unit tests are in the kit: `pip install pytest && python -m pytest evals/activations -q -x` tells "this transformers version" from "this model".
- **After the session.** A capture skipped for time can be run later with `--resume` and the same schedule: a model with a phase still to do keeps its weights.

## Weights are deleted after each model

After a model's last phase (stop included) its Hugging Face cache folder (`models--<owner>--<name>`) is deleted, so a 500 GB disk is enough (the first session rents 600 GB). A model's capture phase runs before its stop phase, so the weights are still there for it. It is **not** deleted when that model failed, when one of its phases is still to do (skipped for time: a resume would download it again), or when its schedule has no `stop` phase. `--keep-weights` on `session.mjs`, or `"keepWeights": true` in the schedule, keeps everything. A resume of a model whose weights were deleted downloads them again.

## The giant models (a node of 8 GPUs, later)

`schedule.node.example.json`: DeepSeek-V4-Flash (167 GB), Mistral-Medium 3.5 (128 GB of the 267 stored), MiniMax-M2.7, Llama-4-Scout (gated), DeepSeek-V4-Pro (850 GB), Ergo (626 GB, served from its own Docker image; whether its MXFP4 weights run on H200 is unresolved: it goes last). Run `bootstrap.sh --nightly` first (Mistral-Medium and Ergo need a nightly). DeepSeek-V4.1-Flash is in `serving.json` under `extras` (it needs vLLM 0.31 or newer): add it to a schedule by hand. Give `session.mjs` the price per GPU-hour; the schedule's `"gpus": 8` multiplies it.
