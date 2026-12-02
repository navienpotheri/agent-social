# evals/internals: reading what a model holds inside, and what its agents did

These are the analysis tools for the pile-up ("collision") study. They **never run a model**. They read (a) the states a capture tool saved from a model at the moment it decided, (b) run logs of live agents, (c) weight files, and (d) the words a model wrote before a call. Credits are mock accounting entries, not money; the service is a beta with no outside security review.

**The limit, in every output.** Probes, the logit lens, similarity and topology show what is *present* in a model's saved state, not what the model *uses*. Only an intervention (another lane) can speak of cause. Nothing here says why a model chooses as it does, or anything about its weights beyond the number it prints. A stated reason (reason coder) is not the cause.

Every verdict follows a rule written down in [READING.md](READING.md) *before* the code that applies it. Verdict words as in `evals/collision/REPLICATION.md`: SAME, DIFFERENT, UNCLEAR, TOO FEW; for "is there a trace of X" the words FOUND and NOT FOUND.

## What is here

| File | What it does | Needs |
|---|---|---|
| `store_api.py` | The one way every adapter reads saved states (`ActivationStore`, protocol asp-activations/0), `MemoryStore` for tests, a plain folder format, Wilson intervals | nothing |
| `graph_topology.py` | The interaction graph of a live run: concentration of offers (top share, Gini, HHI), pile-up timing, message graph, refusal chains, hubs, age at first offer; permutation tests between conditions | run folders only |
| `probes.py` | Straight-line probes per layer, cross-validation grouped by moment, permutation chance level; "first layer reliably above chance" | saved states |
| `lens.py` | Logit lens: apply the final norm and the output table to stored states; rank of the chosen token per layer | saved states + final norm and unembedding |
| `similarity.py` | CKA, cosine and centroid distance between arms, moments, agents, models; Procrustes; shared-direction test | saved states (two stores for cross-model) |
| `topology.py` | Persistent homology per layer (clusters, loops), monoculture index, matched-noise and arm-shuffle nulls | saved states |
| `weights.py` | Norms, singular values, effective rank, differences between checkpoints, unembedding neighbours, one tensor at a time | safetensors files |
| `reasons.py` | Rule-based coder over the words a model wrote before its call | probe `samples.jsonl` |
| `report.py` | Runs every adapter the inputs allow and writes the verdict table | any of the above |
| `baselines/haiku-live-set.md` | The Haiku live-set baseline every open-model run is compared with | (made from the 15 labelled Haiku runs) |

## Using it

```powershell
python -m pytest evals/internals -q
```

```powershell
python -m evals.internals.graph_topology --runs C:\path\to\cohort-folders --out baseline.md
```

After the capture tool has saved states for a model on a GPU machine (the analysis itself runs on CPU):

```powershell
python -m evals.internals.report --store <saved-states-folder> --runs <live-run-folders> --samples <probe-run-folder> --out report.md
```

Add `--other-store` (a second model's states over the same prompt ids) for the across-model tests, `--lens-weights <checkpoint> --tokenizer <local tokenizer folder>` for the lens, `--weights <checkpoint>` for the weights numbers. `--quick` uses fewer shuffles and is a smoke check, not a result.

`open_store` reads the capture tool's own layout (a folder with `manifest.json`, through `evals/activations/store.py` on the capture lane's branch) and this lane's plain layout (`model.json`).

Optional packages: none beyond what is installed (numpy, scipy, scikit-learn, torch, safetensors, ripser, networkx, joblib). The tokenizer option needs `transformers` and a tokenizer folder already on disk (no download is made).

## Status

See [STATUS.md](STATUS.md): what was run and verified, what was built but not verified, what is not built.
