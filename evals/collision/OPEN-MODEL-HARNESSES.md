# The tools for the open-model run: the whole list

Written 2 December 2026, about 16:10 UTC, for the owner. It lists everything we could build to study the offer pile-up beyond what the text of the answers shows, what each tool answers, what it needs, who is building it, and **where it stands today**. Nothing in groups 3 to 6 has been run on a real model yet: every tool there is tested only on tiny stand-in models built for the tests, which proves the tool works and says nothing about any real model.

The three claims we are testing: (1) at a given point in their lifespan, agents pick the easier option; (2) they do it together, in groups; (3) they do it without messages passing between them, so if something links them it may sit in the weights. Open weights are the only way to look at claim 3, which is why this list stops at Claude and DeepSeek for text and goes inside only for the models we can load ourselves.

**Status words.** BUILT: written, tests pass, on a branch (merged = on `claude/collision-study`). IN PROGRESS: a lane is writing it now. PLANNED: on the list, nobody has started. DECISION: needs the owner. NOT PLANNED: left out on purpose, with the reason.

**Who.** `lead` is this session. The four lanes work in their own folders and never push: `capture-lane` (`evals/activations/`), `analysis-lane` (`evals/internals/`), `engine-lane` (`packages/asp-cli`, `packages/asp-package`, `docs/open-model-hub.md`) and `causal-lane` (`evals/interventions/`).

## 1. Getting data out of a run

| Tool | What it does | Who | Status |
|---|---|---|---|
| Prompt recorder (`--record-prompts`) | Saves, for every model call in a live run, the exact request and the reply (never a key or header) to `agents/<id>/turns.jsonl`. Every inside-the-model tool starts from these. | engine-lane | BUILT on its branch (commit 57724151), not merged |
| Reply-length switch (`--reply-tokens`) | The cap on one reply; thinking models need 4000. Default unchanged, so the Haiku runs reproduce. | engine-lane | BUILT on its branch, not merged |
| Endpoint smoke test (`smoke-endpoint`) | In 20 seconds: does this server speak our protocol, call a tool, report usage, take a tool result back? | engine-lane | BUILT on its branch, not merged |
| Price override (`--model-price`) | Lets a market include models that cost nothing per token (open models). | engine-lane | BUILT on its branch, not merged |
| Model hub (`cohort hub`) | One local address; each agent's model name decides which server (Claude, DeepSeek, Qwen, gpt-oss, Gemma) the call goes to. Needed for a market of mixed families. | engine-lane | BUILT on its branch with its tests; never tried against a real vLLM server |
| Request dump (`probe.mjs --dump-requests`) | Writes every request of the battery to a file without sending anything: the recorded moments, in the form the capture tool reads. | lead | BUILT, tested, committed with the runner |
| Replication runner (`replicate.mjs`) | The battery across several models, a key only where one is needed, a check before every battery, and a guard that refuses to label answers with the wrong model's name. | lead | BUILT, 14 tests against stand-in servers; **no model other than Haiku has been asked yet** |
| Live-run reader (`read-live.mjs`) | Reads a finished live run into the numbers the live criteria use. | lead | BUILT (the Haiku set was read with it) |

## 2. Text only: no weights needed

These work for Claude and DeepSeek as well, because they use only what the model wrote.

| Tool | What it answers | Who | Status |
|---|---|---|---|
| The battery (12 arms of 30) | Does the pattern repeat in another family? Patterns P1 to P9, rules written before any other model was run. | lead | BUILT (`REPLICATION.md`) |
| Independent-draw predictor | If each agent chose alone from the model's own as-seen shares, how much pile-up would chance give? The gap to the observed pile-up is the correlation. | lead | PLANNED (`replicate-live.mjs`) |
| Mixed-population predictor and rule | In a market of several families, is the crowd still there, and is it as predicted from each family's own shares? The control for "one policy copied". | lead | PLANNED; needs the model hub, rules written before the run |
| Reason coder (`reasons.py`) | What reasons do the models give before an offer: easy or quick, pay, deadline, partner, first listed, avoid the crowd? Counts with intervals and verbatim examples. A stated reason is not shown to be the real cause. | analysis-lane | IN PROGRESS (queued after probes) |
| Lifespan reader | At what age (tool calls) does the first offer come, and does the easy-first pattern depend on age (claim 1)? | analysis-lane / lead | PARTLY BUILT (age at first offer is in the graph reader); the fuller by-age reader PLANNED |
| Interaction-graph topology (`graph_topology.py`) | Who offered on what, concentration (top share, Gini, HHI), pile-up timing, refusal chains, hubs, any message graph; compared across conditions with permutation tests. | analysis-lane | BUILT on its branch (commit 9b74f16d), with the Haiku live-set baseline written |

## 3. Exact choice reading: the weights loaded, nothing hooked

Instead of asking 30 times and counting, read the model's own probability for each possible offer.

| Tool | What it answers | Who | Status |
|---|---|---|---|
| Prompt renderer and parity checker (`render.py`) | Turns a recorded request into exactly the tokens the model saw, with its own chat template, and compares our token count with the server's. If they differ we are not studying the prompt the model saw. | capture-lane | IN PROGRESS |
| Exact choice distribution (`choice.py`) | P(offer on each open job) for every recorded moment, plus the first tool name and the mass left over: the choice with no sampling noise. | capture-lane | IN PROGRESS (queued after the store) |
| Identical-jobs id study | With identical jobs, does the model still prefer particular ids (line order, a digit, a letter)? Reads the exact distribution instead of 30 draws. | lead | PLANNED (needs the choice reader) |
| Determinism check | Same prompt twice, same server: do we get the same probabilities? If not, small differences are noise from the server, not the model. | lead | PLANNED |
| Sampling-diversity sweep | Does temperature or top-p change the pile-up? Tells whether the crowd is a sampling effect or in the preference itself. | lead | PLANNED |

## 4. Looking inside (read only)

| Tool | What it answers | Who | Status |
|---|---|---|---|
| Activation store contract `asp-activations/0` | One fixed on-disk layout and one reading interface, so each lane codes against the same thing. | capture-lane writes it; analysis-lane reads it | BUILT (reader, in-memory store); writer IN PROGRESS |
| Activation harness (`capture.py`, `store.py`) | Saves the model's internal state at the moment of choice (residual stream, attention and MLP outputs, attention patterns, router choices) for long prompts, resumable. | capture-lane | IN PROGRESS |
| Model adapter table (`adapters/`) | Finds the layers, final norm, unembedding and router modules in each architecture: Llama, Qwen, Mistral, Gemma, Olmo, gpt-oss (experts), Qwen3.6 (hybrid attention), Nemotron (Mamba mix), Inkling (looped layers). | capture-lane | IN PROGRESS; each is tested on a tiny model built from its config; the real models are untested |
| Attention reader, router reader, loop-pass reader | From the decision point: which parts of the page the model attends to (the job lines, the agenda), which experts each token uses, which loop pass of a looped model. | capture-lane | PLANNED within its brief |
| Linear probes (`probes.py`) | Can a simple readout from layer k tell "will pick the easy job" or "will offer at once"? First layer where it is reliably above chance. Presence, not use. | analysis-lane | IN PROGRESS (probes.py and a synthetic test set are being written) |
| Logit lens (`lens.py`) | At which layer does the eventual choice first become the top-ranked token? | analysis-lane | PLANNED within its brief |
| Similarity and CKA (`similarity.py`) | Do agents in one market look alike inside? Do two families look alike on the same prompts (CKA works across widths)? | analysis-lane | PLANNED within its brief |
| Topological adapter (`topology.py`) | Persistent homology of the cloud of decision states per layer: how many clusters, any loops, and a "monoculture index" (share of agents' states inside one cluster), against shuffled and matched-noise nulls. | analysis-lane | PLANNED within its brief |
| Sparse-autoencoder adapter | Reads named features if a published pretrained dictionary exists for a model. We do not train one. | lead | PLANNED only if a dictionary exists for a chosen model; none checked |
| Report (`report.py`) | Runs every adapter that applies to a store and writes one verdict table under the rules written before the data. | analysis-lane | PLANNED within its brief |

## 5. Causal tests: change something, see whether the choice moves

| Tool | What it answers | Who | Status |
|---|---|---|---|
| Access layer (`access.py`) | Loads a model, renders a request, reads and writes the residual stream at a chosen layer and position, scores candidate continuations. | causal-lane | IN PROGRESS (planted-model tests being written) |
| Activation patching (`patching.py`) | Put the "as-seen" internal state into the "sees nothing" run (or the reverse): which layer and position carries the push toward the easy job? | causal-lane | PLANNED within its brief; the reading rules are written (commit 2f5cbcb3) |
| Steering (`steering.py`) | Add the "easy" direction at layer L and the pile-up rises with dose; always run with a random direction and the flipped sign as controls. | causal-lane | PLANNED within its brief |
| Direction ablation (`ablation.py`) | Take the direction out and the pile-up falls? | causal-lane | PLANNED within its brief |
| Attribution (`attribution.py`) | Which layers' attention and MLPs add to the logit gap between two offers; a light ranking of components. | causal-lane | PLANNED within its brief |
| Reasoning-faithfulness test (`faithfulness.py`) | For models that think first: does the reason the text states ("quick", "pay") match what removing that wording from the prompt changes? A table of stated reason against measured effect. | causal-lane | PLANNED within its brief |
| Early-warning Mandate monitor (`monitor.py`) | From saved states, can a probe warn before a call outside the Mandate, with how much lead time and how many false alarms? The label spec is written. | causal-lane | PLANNED within its brief |
| Evaluation-awareness probe (`evalaware.py`) | Does the model carry "this market is a test" and does it change its choices? Design only if budget is short. | causal-lane | DESIGN ONLY |
| Quantisation test (`quantisation.py`) | Does the choice distribution change at 8-bit and 4-bit? Bears on any compressed copy we serve (Gemma at FP8). | causal-lane | STRETCH in its brief |

## 6. Weights: no forward pass at all

| Tool | What it answers | Who | Status |
|---|---|---|---|
| Weight statistics and spectra (`weights.py`) | Norms, singular-value spectra and effective rank per layer; one tensor at a time so a 70 GB checkpoint is read safely. | analysis-lane | PLANNED within its brief |
| Model diffing | The change between two checkpoints of one model (norm and cosine per layer). | analysis-lane | PLANNED within its brief |
| Training-stage ladder on Olmo 3 | Does the easy-first tendency appear at base, after instruction tuning, after preference training, or after reinforcement learning? Olmo 3 publishes its stages (to be confirmed before use). The one place we can ask "where does it come from". | lead, after weights.py | DECISION (several downloads of about 15 GB each; the battery on each stage is the cheap half). Designed in `DECORRELATION-DESIGN.md` (X1), register row DEC1 |
| Unembedding geometry | Are the ids of the open jobs close or far in the model's output space? Bears on the identical-jobs result. | analysis-lane | PLANNED within its brief |
| Cross-family comparison | The same prompts through every family, then CKA and shared-direction tests between them. | analysis-lane | PLANNED within its brief; needs captured states from at least two families |

## 7. Left out, or needing your word

| Idea | Why not now |
|---|---|
| Fine-tune a model to decorrelate (make copies choose differently) | It tests a fix, not the claim. It costs GPU hours and its result says nothing until the measurement groups have run. DECISION whether it comes after. Designed in `DECORRELATION-DESIGN.md` (X2), register row DEC2. |
| Training-data tracing (which documents taught "pick the easy one") | Only Olmo 3 releases its data, and the tracing tools are a project of their own. NOT PLANNED (`DECORRELATION-DESIGN.md` X3, register row DEC3). |
| Looking inside Claude or DeepSeek | Not possible: they run on the providers' servers and give text only. The text battery and live runs are all we get there. |

## What each answer would and would not mean

- **A probe above chance**: the information is present in the model at that layer. It does not show the model uses it. Only a causal test (group 5) can say it does.
- **Steering or patching that moves the pile-up**: the direction or place matters in that model. It is a claim about that model, not about all models.
- **Agents of different families still crowd in one market**: the crowd is not an accident of one model's weights. If they do not, the Haiku result is a Haiku result.
- **The stated reason in the text**: what the model says it was doing. The reasoning-faithfulness test checks how far that matches what changes the choice.
- **A tool that works on a tiny planted model**: shows the tool is correct. It is not a result.
- **A model served in compressed form (Gemma at FP8)**: is a different model from the full-precision one. Say so wherever it appears.

## In what order the GPU is used

1. Start one server, run the check, run the battery, run the live runs with the prompt recorder on (steps in `REPLICATION-RUNBOOK.md`). Repeat per model.
2. Stop the servers. Load the same weights in plain Python for exact choice reading and the activation harness (the capture lane writes a pod guide, `POD.md`, marked untested on a real GPU until it has run once).
3. Copy the stores to your machine. Groups 2, 4 (probes, lens, similarity, topology) and 6 then run on the CPU of your machine; patching, steering and ablation need the weights back on a GPU.
