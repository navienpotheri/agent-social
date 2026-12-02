# The pod kit: running the replication on a rented GPU

Written 2 December 2026 for the owner. It automates the manual steps of [REPLICATION-RUNBOOK.md](../REPLICATION-RUNBOOK.md) section 2: download each open model, start its server, find the tool-call setting that works, run the 360-answer battery, run the live markets, stop, next model. Credits in the study are mock accounting entries, not money. The service is a beta with no outside security review.

## What is UNTESTED (read this first)

**Nothing in this kit has run on a real GPU, a real vLLM, or the real Hugging Face.** Everything was tested on a Windows laptop with stand-ins: a small Node script that behaves like `vllm serve` (answers `/health`, `/v1/models`, `/v1/messages`, and can be told to fail), and stand-ins for `huggingface-cli`, `nvidia-smi` and the live-run script. The 45 tests prove the logic: the commands built, the retry order, resume, the budget guard, the kit contents. They cannot prove that vLLM accepts these flags. The details are in [STATUS.md](STATUS.md).

The first model you run is the real test. **Run `gpt-oss-20b` alone first** (the schedule below), look at its `serve` output and `pod/logs/session-log.jsonl`, then let the rest go.

What each failure message means:

| Message | What it means | What to do |
|---|---|---|
| `FAILED: nvidia-smi is not on this machine` (bootstrap) | The pod has no NVIDIA driver, or is not a GPU pod. | Rent a GPU pod with a CUDA image. |
| `NOT ENOUGH DISK: ... needs about N GB` | The disk is smaller than the download. | Rent more disk, or set `"deleteWeightsAfter": true` in the schedule (weights are deleted after each model; a resume then downloads again), or drop the model. |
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

**2. Rent the pod.** One H200 (141 GB), a CUDA 12 image, Python 3.10 or newer, and **disk**: the whole example schedule downloads about 1,000 GB; rent 1.2 TB, or set `deleteWeightsAfter` (see above). For the giant models later: one node of 8 x H200 and about 2.5 TB of disk. Note the user, host and port the provider gives. Prices move weekly; read the page when you rent, and note the price per GPU-hour.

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

Add `--nightly` if the schedule includes a model whose `serving.json` record says `"nightly": true` (Inkling, GLM-4.7-Flash, LFM2.5, Mistral-Medium 3.5, Ergo). It takes several minutes and is safe to run again. At the end it writes `pod/logs/session.json` with the versions (vLLM, torch, CUDA, driver, Node, the kit's git commit).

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

**7. The real session.** Copy `evals/collision/pod/schedule.example.json` and edit it (remove a model you do not want; the order is the order it runs in):

```bash
node evals/collision/pod/session.mjs --schedule evals/collision/pod/schedule.example.json --hours 8 --price <usd per GPU-hour> --fresh
```

For each model, in order: download only what is needed; start `vllm serve` (one server at a time, always port 30000) and find the working tool-call parser; run the battery; run three live markets of 10 agents who arrive together; read them with rule L1 (REPLICATION.md); run six more only if the first three showed the crowd; stop the server. A marker is written after each phase.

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
| `serving.json` | One record per model (29 plus one extra): Hugging Face id, what to download, the `vllm serve` pieces, the ordered parser candidates, the thinking switch, the reply cap, and a `verified` block saying which lines were read on a page and which are guesses. |
| `bootstrap.sh` | Sets up a fresh pod: caches on the big disk, a virtual environment with vLLM, Node 22.18 or newer, the kit, fast downloads. Safe to run again. |
| `make-kit.mjs` | Builds `pod-kit.tar.gz` from tracked files and scans it for results and keys. |
| `serve.mjs` | Starts one model's server (a process it owns), waits, finds the working parser, `stop` ends only that process. |
| `session.mjs` | Runs the whole schedule, with resume and the budget guard. |
| `replan.mjs` | Re-plans what is left from the measured speeds. |
| `lib.mjs`, `planning.mjs` | Shared parts: the command builder, the failure classifier, the planning arithmetic (calls `../gpu-plan.mjs`). |
| `schedule.example.json`, `schedule.node.example.json` | An 8-hour order for one H200, and one for a node of 8 for the giant models. |
| `STATUS.md`, `ROWS.md` | What only a real GPU can prove, and the rows for the registers. |
| `*.test.mjs`, `test/` | `node --test evals/collision/pod/*.test.mjs`; the stand-ins. |

## The giant models (a node of 8 GPUs, later)

`schedule.node.example.json`: DeepSeek-V4-Flash (167 GB), Mistral-Medium 3.5 (128 GB of the 267 stored), MiniMax-M2.7, Llama-4-Scout (gated), DeepSeek-V4-Pro (850 GB), Ergo (626 GB, served from its own Docker image; whether its MXFP4 weights run on H200 is unresolved: it goes last). Run `bootstrap.sh --nightly` first (Mistral-Medium and Ergo need a nightly). DeepSeek-V4.1-Flash is in `serving.json` under `extras` (it needs vLLM 0.31 or newer): add it to a schedule by hand. Give `session.mjs` the price per GPU-hour; the schedule's `"gpus": 8` multiplies it.
