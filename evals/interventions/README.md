# Causal tests: change the inside of a model and watch the choice

Part of the offer pile-up ("collision") study (`evals/collision/`). Probes and the lens show what is **present** inside a model; to say what the model **uses**, we change something inside and see whether the choice changes. These tools are for open-weight models run on a rented GPU. Credits in the study are mock accounting entries, not money.

**Read [READING.md](READING.md) first.** It fixes, before any result, how every output is read (yes, no, unclear, too few) and the numbers it uses.

## The limits, on every output

1. An effect found in a tiny planted model (the tests) proves the tool works. It says nothing about any real model.
2. An effect found in a real model is a claim about that model, that board and those prompts only.
3. No claim about **why** beyond the change that was measured.

## What is here

| File | What it does |
|---|---|
| `access.py` | The ONE module that touches a model: load a model (offline option), render a request in the model's chat template with its tools, find the layers, read and edit the residual stream / attention output / MLP output at a (layer, position) with hooks, generate with edits, and score candidates ("begin an offer on job X"). Swap this for the capture lane's adapters at merge. |
| `patching.py` | Activation patching between a clean and a corrupted prompt (denoising, noising; residual, attention, MLP; layers x position groups; restoration fraction; the alignment constraint). |
| `steering.py` | Difference-of-means direction, push of `alpha x direction` at a layer (last token or all positions), dose-response with intervals, and the random-direction and sign-flip controls in every run. |
| `ablation.py` | Remove a direction (one layer or all) or replace a component with its mean; same measures and controls. |
| `attribution.py` | Direct logit attribution (parts add up to the real logit difference), gradient x activation, and attribution patching (an estimate that ranks cells to patch for real). |
| `faithfulness.py` | The reason a model states (keyword coder) against the measured effect of removing that wording: "stated reason vs measured effect". |
| `monitor.py` | Early-warning probe: from saved states, predict that the next call will be outside the Mandate; held-out evaluation, lead time, false-alarm rate, shuffled-label and position-only controls. Label spec: [MONITOR-LABELS.md](MONITOR-LABELS.md). |
| `quantisation.py` | Does the choice survive 8-bit and 4-bit? (Simulated on CPU; bitsandbytes optional.) |
| `EVALAWARE.md` | Design only for a "labelled as a test" probe: the label spec and reading rule. No code. |
| `verdicts.py` | The reading rules of READING.md as code. |
| `measure.py`, `promptio.py`, `run_real.py`, `selftest.py`, `planted.py` | The measures; recorded requests to pairs and prompts; the command for a real GPU; a random tiny model for plumbing checks; the tiny trained model with a planted mechanism that the tests use. |

## Run the tests (CPU, no download, about 2 minutes: 90 tests; a tiny model is trained once, about 20 seconds)

```powershell
python -m pytest evals/interventions -q
```

The key tests are **planted-mechanism** tests: a 3-layer transformer is trained on "pick the id of the row marked easy among 8 rows", then patching must find where the easy mark flows (the mark positions early, the final position late, nothing at unrelated positions), steering with the learned direction must raise the choice in dose-response while random directions of equal length do not, and ablating it must lower it.

## Run on a real model (for the owner; NOT run by whoever wrote this)

See the top of `run_real.py`. First `check` (does the model's own template give a tool call in the form the candidates have?), then `patch`, `steer`, `ablate`, `dla`, `quantise`. The plumbing was run on a random tiny model with `--selftest` only.

```powershell
python -m evals.interventions.run_real check --model <model name or folder> --requests <requests-sample.jsonl> --offline
```

## How the recorded requests become pairs

Two arms of one recorded moment differ by one change, so they are a natural clean/corrupted pair (`promptio.PAIR_SPECS`): `as-seen` and `sees-0` (hide the easy job), `as-seen` and `no-agenda-jobs`, `whole-board` and `swap-job-full`, `as-seen` and `pay-80`, `as-seen` and `peer-warns`. Prompts of different lengths are aligned by the stretches of identical tokens; only mapped positions can be patched, and the output lists the rest.
