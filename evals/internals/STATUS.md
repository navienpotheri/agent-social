# Status of the analysis lane (evals/internals)

Updated 2 December 2026. "Done" means built, tested here on CPU, documented. Nothing below was run on a real model, a GPU, or any real model's saved states: this lane never runs a model.

## Done and verified

| What | The command that proves it |
|---|---|
| `store_api.py`: the `ActivationStore` protocol, `MemoryStore`, a plain-folder store (`save_store` / `DirStore`), `open_store` (hands a capture-tool folder to its own reader), Wilson intervals, the study's "20 points higher" comparison, three-in-a-row guard | `python -m pytest evals/internals/test_store_api.py -q` (6 tests) |
| `graph_topology.py`: every number of READING.md B0 for a run folder; exact permutation tests between conditions; tests on synthetic run folders (planted crowd, spread run, message graph, conditions, permutation behaviour) | `python -m pytest evals/internals/test_graph_topology.py -q` (10 tests) |
| `baselines/haiku-live-set.md` (+ `.json` with every run's numbers and edge lists): the 15 labelled Haiku runs read, with 10 more unlabelled runs listed and kept out of comparisons. Cross-checked against the study's own `evals/collision/read-live.mjs` on three runs (offers, refused, pile-up, age at first offer agree); refused per run 8, 2, 9 / 0, 0, 0 / 7, 11, 3 as in REPLICATION.md (the corrected counting rule of 10 December 2026, register row CS10) | `python -m evals.internals.graph_topology --runs <home>\asp-live-keyonly\cohort <home>\.asp\cohort --out evals/internals/baselines/haiku-live-set.md --json evals/internals/baselines/haiku-live-set.json` |
| `probes.py`: probes per layer, folds grouped by moment, between-moment label-shuffle null, "first layer reliably above chance"; a planted direction is found at its layer (or one layer early by chance, which the test allows and says why), noise and shuffled labels are never FOUND, an ungrouped split is shown to leak | `python -m pytest evals/internals/test_probes.py -q` (13 tests, about 80 s) |
| `lens.py`: logit lens with RMS and layer norm, loading the final norm and unembedding from safetensors, planted token found from its layer, noise NOT FOUND | `python -m pytest evals/internals/test_lens.py -q` (7 tests) |
| `similarity.py`: linear CKA (works across widths), centroid distance, cosines, Procrustes (recovers a planted rotation), D1 arms, D2 agents in one market, D3 across models, D4 shared direction; each finds a planted effect and is silent on unrelated clouds | `python -m pytest evals/internals/test_similarity.py -q` (7 tests) |
| `topology.py`: persistent homology (ripser): two planted clusters give 2 significant H0 bars and no loop, a planted circle gives a long H1 bar and one cluster, noise gives neither (3 seeds); monoculture index and arm-shuffle null | `python -m pytest evals/internals/test_topology.py -q` (8 tests) |
| `weights.py`: norms, randomised singular values, stable and effective rank, differences and task vectors between checkpoints, unembedding neighbours in chunks, sharded files (with an index) read one tensor at a time | `python -m pytest evals/internals/test_weights.py -q` (7 tests) |
| `reasons.py`: the rule list of READING.md G, counts with intervals, 20 balanced verbatim examples, "a stated reason is not the cause" in the output | `python -m pytest evals/internals/test_reasons.py -q` (6 tests) |
| `report.py`: runs every adapter its inputs allow, says "not run" otherwise, reports a failing adapter as ERROR | `python -m pytest evals/internals/test_report.py -q` (3 tests, about 55 s) |
| Whole directory green on CPU | `python -m pytest evals/internals -q` (67 passed in 94 s on 2 December 2026) |

## Built but not verified

- **On any real model's states.** Every probe, lens, similarity and topology result is from planted structure or noise made by hand. How the rules behave on real, correlated, heavy-tailed states is not known (gap row ANL1). In particular the probe's "three layers in a row" guard and the topology's Gaussian null were designed on stand-ins.
- **Timing at real size.** Defaults (PCA to 128 and 50 directions, at most 400 states, 100 shuffles, 50 noise clouds a layer) were chosen to keep the cost down; not timed with 80 layers and 4,000-wide states (ANL6).
- **The capture tool's own layout.** `open_store` hands a folder with `manifest.json` to `evals/activations/store.py` on the capture lane's branch. This checkout does not have that file; the dispatch was tested with a stand-in reader only (ANL3). The capture lane's `Store` class has the protocol's methods (read from its source, not run here).
- **Weights on a real checkpoint.** One tensor at a time by construction; not tried on a 50 to 70 GB checkpoint (ANL4).
- **The `--tokenizer` option of the report** (local tokenizer through `transformers`) was not run; the lens normally takes a `chosen_token` label from the store.
- **Reasons on real text.** No saved Haiku probe sample has a `said` field and the Haiku traces carry no model text; the coder was tested on written examples only (ANL5).

## Not built

- Attention-pattern and router adapters (the capture lane saves attention-to-span and expert choices; no adapter here reads them).
- Sparse-autoencoder features and any intervention (the causal lane's work).
- A reader for the capture lane's layout inside this directory (deliberately: the lane's own reader is used).
- Any statement about weights beyond the printed numbers.

## Changes to rules after code existed

Written in READING.md as dated addenda; the old text stays:

1. **Addendum 1** (graph): a run with fewer than 3 offering agents has no first-offer top share. Found when the first baseline gave 1.00 to runs in which one agent alone offered. Moved three G4 rows to TOO FEW; G1 to G3 did not move.
2. **Addendum 2** (probes): the chance level shuffles labels between whole moments, not over single samples, after a made-up signal-free layer passed three times with the first null. The probe adapter had been run only on made-up stores at that point.
