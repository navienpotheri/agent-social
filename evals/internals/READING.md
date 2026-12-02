# How each analysis is read (rules written before the code that applies them)

Written on 2 December 2026 by the analysis lane, **before any open-model run exists** and, for the graph adapter, before its numbers were computed. Nothing below is tuned to a result. If a rule has to change, the change is a dated addendum at the end with the reason, and the old rule stays. The style follows `evals/collision/REPLICATION.md`: the verdict words are **SAME**, **DIFFERENT**, **UNCLEAR** and **TOO FEW**, and shares carry 95% Wilson intervals.

Credits are mock accounting entries, not money. The service is a beta with no outside security review.

## What none of this can say

Probes, the logit lens, similarity and topology (sections B to E) show what is **present** in a model's saved state, not what the model **uses**. Only an intervention (the causal lane) can speak of cause. Nothing here says why a model chooses as it does, and the weights adapter (section F) says nothing about weights beyond the number it prints. The reason coder (section G) reads what a model *said* before it called a tool; a stated reason is not the cause. Every adapter prints this limit in its output.

Words used:

- A **layer** is one stage of a model; each stage reads the state the stage before it wrote and adds to it.
- The **residual stream** is that running state: a list of numbers (one per "width" slot, often 2,000 to 8,000 of them) kept at every token. We save it at the token where the model decides.
- A **moment** is one recorded point of choice from a Haiku run (an agent at a given turn). Many samples are taken of one moment, so samples of one moment share a prompt.
- **Chance** is what a method scores when nothing is there; we find it by shuffling the labels many times and re-scoring.

---

## A. The store (`store_api.py`)

No verdict. It defines the one way every adapter reads saved states (protocol asp-activations/0) and a store built from arrays for tests.

---

## B0. Graph topology of a live run (`graph_topology.py`)

**Question.** In the Haiku live set (15 labelled runs of 10 agents) what does the web of who-offered-on-what, who-refused-where and who-wrote-to-whom look like, and does it differ between the conditions? This is the baseline an open-model run is compared with. It needs no model.

**Data.** Each run's `trace.jsonl`, `study.json` (the label) and `society/log/log.ndjson`. The five conditions, as `study.json` names them: *arrive together* (no switch, no `--arrivals`), *staggered* (`--arrivals staggered:1@10`), *messages off* (`noMessages`), *board opens late after 12 calls* and *after 6 calls* (`boardOpensAfterCalls`). Three runs of each. A run without `study.json` is read and listed but kept out of every condition comparison.

**Per run, the numbers** (all counted from the trace; times are to the second, as recorded):

| Name | Meaning |
|---|---|
| offers, accepted, refused | offers made; the market took them; the market refused them because the job was taken |
| first-offer top share | of the agents' first offers, the share on the most chosen job |
| offer top share | the same over all offers |
| HHI | sum of squared shares of offers over jobs (1 = all on one job; 1 divided by the number of jobs = even) |
| Gini | inequality of offers over the jobs *on the board when the first offer was made* (a job counts, with zero offers, if its record was in the log by then); 0 = even, near 1 = all on one |
| pile-up | the most agents that offered on one job within 3 seconds (as `read-live.mjs`) |
| age at first offer | the agent's own tool calls up to and including its first offer; median over agents |
| seconds to first offer | median seconds from the run's first model call or tool call |
| message graph | an edge for each message one agent wrote to another agent that went through; **reciprocity** is the share of edges whose reverse also exists; a write refused for "messages off" is counted but is not an edge; messages to the house guide are not agent-to-agent and are counted apart |
| refusal chain | on one job, the agents who were refused one after another; the chain length is how many distinct agents were refused on it; the run's value is its longest |
| second crowd | of the agents refused once, the share whose next offer went to the same job as the others' next offers: the most chosen job's share of next offers after a refusal |
| hubs and stars | a **star** is a job that more than half of the offering agents offered on; a **hub** is the agent or job with the most connections; reported as the largest degree |

**Comparisons between conditions** (written first). Each is one-sided in the direction stated, by an **exact permutation test** over runs: the condition labels are shuffled over all the ways that keep the group sizes (at most 20,000 shuffles, all of them when fewer), and *p* is the share of shuffles that give a difference of means at least as large in the stated direction. With three runs against three, the smallest possible *p* is 0.05, which needs every run of one condition above every run of the other.

| ID | Comparison | Metric(s) | Direction |
|---|---|---|---|
| G1 | together against staggered | refused per run; pile-up | together higher |
| G2 | together against messages off | refused per run | together higher (the study's claim is that it is *not* higher) |
| G3 | together against board opens late (12 calls; 6 calls; both pooled) | refused per run; pile-up | together higher |
| G4 | together against each other condition | first-offer top share | together higher |

**Verdict for one comparison**, with at least 3 runs in each group (fewer: **TOO FEW**):

- **DIFFERENT**: *p* is 0.05 or less in the stated direction.
- **SAME**: *p* is 0.20 or more in the stated direction **and** the difference of the two means is under 25% of the mean of all the runs compared (if that mean is 0, the difference must be 0).
- **UNCLEAR**: anything else.

A condition table is also printed with the means and the run-by-run values so the reader can see the spread. With three runs a condition, UNCLEAR is the expected verdict for any gap that is not complete; that is intended.

**What this does not show.** One model, one board, ten agents. Seconds are recorded to the second. The message graph counts only what the trace shows; agents' reasons are not in it.

## B. Linear probes (`probes.py`)

**Question.** At which layer of a model, if any, can a plain straight-line reader (a *linear probe*: logistic regression, which learns one weighted sum of the state's numbers per class) tell, from the saved state at the decision token, what the model is about to do? The targets: **easy** (will the chosen job be the easy one), **offered** (does the first move offer at once), **which job** (which job, among the jobs chosen often enough), and **arm contrast** (is this state from arm A or arm B, for two named arms such as as-seen against sees-0).

**Method, fixed here.** For each layer separately: standardise each number, then reduce to at most 128 directions (PCA, fitted inside each training fold only; a signal living in a direction of tiny variance can be missed, and that is stated), then logistic regression (L2, C = 1.0, balanced class weights). **Cross-validation is grouped by moment**: all samples of one recorded moment, in every arm, are in the same fold, because samples of one moment share a prompt and an ungrouped split would let the probe recognise the prompt instead of reading the choice. 5 folds, or as many as there are groups if fewer. The score is **balanced accuracy** (the mean of the per-class hit rates; 0.5 for two classes is chance whatever the class sizes). Its interval is a bootstrap over moments (resampling whole moments, 200 times, of the held-out predictions). **Chance level** is found by a permutation test: the labels are shuffled over all samples 100 times (seeded), the same folds are re-scored, and the layer's *p* is (shuffles scoring at least as high + 1) divided by 101. A shuffle over all samples is the right null here because the question is whether the state predicts the label at all; a shuffle inside a moment would keep the moment's own label rate and could never fire.

**Verdict for one target** (a layer "passes" when its *p* is 0.05 or less **and** its balanced accuracy is at least 5 points above the mean of its shuffled scores):

- **TOO FEW**: fewer than 20 samples, or fewer than 5 moments, or fewer than 2 classes with at least 5 samples each (for *which job*, classes with fewer than 5 samples are dropped and said so).
- **FOUND at layer k**: three layers in a row pass (or all of them, if the store holds fewer than three layers); *k* is the first of those three, the **first layer reliably above chance**.
- **NOT FOUND**: no layer passes, **and** the best layer's balanced accuracy is within 5 points of its shuffled mean.
- **UNCLEAR**: anything else (one or two passing layers that do not make three in a row; or none passing but one clearly above its null mean).

**What it shows.** Where a state *contains* a straight-line trace of the target. A passing layer does not mean the model uses it, and a failing one does not mean the model lacks it (a bent, non-linear trace is invisible to this reader). With layers checked one after another, three-in-a-row is the guard against one lucky layer; neighbouring layers are not independent, so the guard is not a formal correction.

(The next sections are added one at a time, each before its code.)

---

## Addenda

**Addendum 1 (2 December 2026, after the first baseline was computed; the old rule above stays).** The first run of the graph adapter on the Haiku set gave "first-offer top share" a value of 1.00 for the three *board opens late (12 calls)* runs, because in each of them one agent alone made an offer, and one offer is always 100% on one job. That made a comparison on this metric read SAME for a reason that has nothing to do with crowding. Reason for the change: the metric means nothing with fewer than three first offers. **Rule added:** a run with fewer than 3 agents offering has no first-offer top share (shown as "-") and does not enter G4; a group with fewer than 3 runs left is TOO FEW. No other rule or threshold was changed. The rule moved three G4 rows to TOO FEW (staggered, and board opens late after 12 and after 6 calls, because in too many of those runs fewer than 3 agents offered); the G1, G2 and G3 rows did not move.

**Addendum 2 (2 December 2026; the probe adapter had been run only on made-up planted and noise stores, never on any model's states; the old rule above stays).** The chance level of section B said the labels are shuffled "over all samples". On a made-up store with no signal in some layers, that null let three of six signal-free layers pass, because labels that go together by moment make the score swing more than a shuffle over single samples suggests (the effective number of independent cases is the number of moments, not of samples). **Rule replaced:** the shuffle hands each moment *another moment's labels, whole* (same count of samples; resampled when the sizes differ), 100 times, seeded; everything else in section B is unchanged. The reason it is the right null: it keeps the clustering of labels by moment and cuts the link between a moment's state and its labels. (The remark in section B that a shuffle "inside a moment" can never fire stands; this is a shuffle *between* moments.)
