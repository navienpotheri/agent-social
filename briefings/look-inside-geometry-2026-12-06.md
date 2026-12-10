# Look inside, third reading: how alike the copies are, and whether colliding agents sit closer (predictions first)

Written on 6 December 2026, **before any saved state was read in this analysis.** Register rows ACT1 to ACT9 (`docs/gaps-register.md`); the first and second readings are `evals/collision/runs/2026-12-03-look-inside.md` and `2026-12-04-look-inside-page-controls.md`; the code and its faults are in `evals/activations/STATUS.md`. Nothing is pushed. The credits in the society are mock accounting entries, not money. No GPU was rented, nothing was spent, no model was called and no key was touched: this reads the stores already on this laptop.

**Read this first.** One run per model, three models, so every reading below will be **a lead, not a result**. What a saved state shows is what is PRESENT in the model when it decides, not what the model USES. The collision test asks whether two agents that picked the same job at about the same moment have states that are closer than matched agents that did not; **closeness is not a mechanism**, and the control runs of version 2 of the paper (which remove the shared hints) have not been made. Where a reading can be moved by a hint the agents shared, this note says which hint (below) and which control removes it.

## The question

Do copies of one model end up alike inside at the moment they choose a job, and are the agents that collided (the same job, close in time) closer inside than matched agents that did not?

## What I had seen before writing this

- **The two earlier readings, in full** (their numbers are in the notes above): the answer-at-once and main readings of the choice scores, attention with its page-order controls, the straight-line reader three ways (by agent, by page, within the page), and the fault list. So the guesses below are informed, not blind, and a hit proves little. They were written before this analysis's code was run on any state.
- **Inputs only, for this design (no state, no attention, no probe):** which moment is which offer in `trace.jsonl` (all 186 + 153 + 311 moments match an offer by agent and turn, and the job is the same in every one); the second each offer was made (the trace has whole seconds); the length of each prompt; the board and agenda listed in each prompt and where the chosen job sits on them; whether the agent's previous call was an offer the market refused; whether the chosen job's id is in the last tool result the prompt ends with; which moments the reasoning names the job in (`*-names.json`); and how many colliding pairs there are. I looked at the counts of pairs at 3, 10 and 30 seconds before fixing the window (below), and at how many controls each pair would get under several matching rules before fixing the matching. I opened no tensor, and of `choices.jsonl` only one row, to see its fields.
- The counts (moments; agents; colliding pairs and pile-ups at 3, 10 and 30 seconds):

| Model | Moments | Agents | 3 s | 10 s | 30 s | Of the 10 s pairs: both first offers / both later / mixed | 10 s pile-ups among the moments whose reasoning names no job |
|---|---|---|---|---|---|---|---|
| gpt-oss-20b | 186 | 57 | 7 pairs, 7 pile-ups | 22 pairs, 14 pile-ups | 74 pairs, 25 pile-ups | 4 / 4 / 14 | 2 pairs, 2 pile-ups (TOO FEW) |
| Nemotron-3-Nano | 153 | 71 | 6, 6 | 16, 13 | 49, 27 | 8 / 4 / 4 | none (3 such moments) |
| Qwen3.8-27B | 311 | 79 | 24, 18 | 68, 33 | 192, 45 | 33 / 24 / 11 | 18 pairs, 10 pile-ups |

- **Where the chosen job sits on the page** (first, middle, last of the board; in the agenda lines but not on the board; nowhere in the named spans): gpt-oss 52 / 99 / 5 / 10 / 18 (and 2 on a board of one job), Nemotron 66 / 42 / 5 / 26 / 14, Qwen 7 / 62 / 54 / 66 / 122. **In Qwen the chosen job is not on the board in 188 of 311 moments**, so a page-order control that looks only at the board leaves most of Qwen out; the control below keeps those moments in a class of their own.
- **The hints a colliding pair could share** (flags of each moment, counted from the inputs): the board order; the shared agenda (`my_agenda`: the same top ten for every agent; its lines are in the prompt in 12 of gpt-oss's, 30 of Nemotron's and 200 of Qwen's moments); the refusal pointer (after a refused offer the reply names two open jobs, the same for every agent: the agent's previous call was a refused offer in 6, 6 and 42 moments); the last tool result (the id is named in it in 92 of 186, 83 of 153 and 114 of 311 moments, which is mostly the board listing the agent has just read); and time (two agents who offer within seconds have read the same market). The collision test cannot take any of these out by itself; it can tell them apart only as far as the three contrasts below do.

## Rules (fixed before the stores were read; if one has to change, a dated addendum at the end says so and the old rule stays)

**Data.** Stores and the run folder each reads (the offer times): main readings `gpt-oss-20b` (run `gpt-oss-20b__hour1-guard-on`), `nemotron-3-nano-block` (`nemotron-3-nano`), `qwen3-8-27b` (`qwen3-8-27b`); answer-at-once readings `gpt-oss-20b-noreasoning`, `nemotron-3-nano-noreasoning`, `qwen3-8-27b-noreasoning`; replicates of Nemotron, `nemotron-3-nano-attn` and `nemotron-3-nano-attn-noreasoning` (a second capture of the same agents; they differ by the mixture-of-experts routing noise only). State kind `resid_post`, every stored layer (gpt-oss 24, Nemotron 52, Qwen 64), positions `decision` and `last`. The state at `last` is the same in a main store and its answer-at-once store, so it is read once per model. Views: **every moment**, and **the moments whose recorded reasoning does not name the chosen job** (`reasoning_names.py`).

**States and distances.** At each layer and position the states are centred on the mean of all moments of the store. Geometry (part A) uses them as they are. The collision test (part B) first takes out of every state a smooth function of the prompt's length (the residual after regressing the state on 1, x and x squared, x the standardised logarithm of the number of prompt tokens), then scales each state to unit length. Cosine is the cosine of those vectors; distance is one minus cosine.

**Part A: how alike are the copies.** Per layer and position, every moment in the store:
1. `tightness`: the root of (the summed squared distance of the states from their mean divided by the summed squared length of the states): 0 is identical copies, about 1 is a spread as large as the states themselves. `raw cosine`: the mean cosine, without centring, over pairs of different agents. `effective dimension (PR)`: the participation ratio of the centred states, (sum of eigenvalues) squared over the sum of squared eigenvalues, from the n by n Gram matrix.
2. **The shuffled-agent null.** The agent label of each moment is permuted over the moments of the store (each agent keeps its number of moments; 500 shuffles, seeded). Statistics that use the label: the **same-agent gap** (the mean centred cosine over pairs of moments of the same agent minus over pairs of different agents), the share of the total variance that the agent explains (R squared), and how often a moment's nearest neighbour is a moment of the same agent. A layer is flagged AGENT-MARKED when p is at most 0.05 and the gap is at least 0.05 (the lane's rule D2, `evals/internals/READING.md`). Verdict: **FOUND** when three adjacent stored layers are flagged, **NOT FOUND** when no layer has p at most 0.05, **UNCLEAR** otherwise. The effective dimension, the tightness and the persistence diagram do not use the agent label, so the shuffled-agent null cannot change them; for those the reference is the lane's matched Gaussian noise (below).
3. **Clusters at a distance threshold and persistent homology** are the lane's (`evals/internals/topology.py`, READING.md E), unchanged: centre, reduce to at most 50 directions, `ripser` up to H1, 50 Gaussian noise clouds with the same spread along each direction; a bar counts when it is longer than every such bar in all the noise clouds (the H0 bar that never dies counts as one); single-linkage clusters at the 10th percentile of the pairwise distances and the monoculture index. Clusters FOUND at a layer when at least 2 H0 bars count; loops FOUND at a layer when at least 1 H1 bar counts; the verdicts need three adjacent stored layers. I add one number the lane does not print: the **agent purity** of the single-linkage clusters (the size-weighted share of the commonest agent in each cluster of two or more moments), against the shuffled-agent null.

**Part B: the collision test.**
- **Offer time** is the second of the `offer_on_job` call in `trace.jsonl`. **A collision** is two moments of different agents with the same chosen job whose offers are at most **W = 10 seconds** apart (the study's own pile-up window is 3 seconds, which leaves 7, 6 and 24 pairs; 10 seconds was chosen after seeing those counts, as a window of a few model calls in which two agents have read nearly the same market). 3 and 30 seconds are sensitivity readings. **A pile-up** is a set of moments joined by collisions; **each pile-up counts once**.
- **Matching.** A **stratum** is a prompt-length band (four bands cut at the quartiles of the logarithm of the length, in the store) together with the **page-order class** of the chosen job: `first`, `middle`, `last` (of a board of two or more jobs; a board of one counts as `first`), `agenda` (not on the board, in the agenda lines), `off` (nowhere in the named spans). A **control** for the colliding pair (a, b), with a as the anchor, is a moment u of the same stratum as b, of an agent that is neither a's nor b's, whose job is not a's. Each pair is read with each of its two members as the anchor. An anchor-pair with fewer than **2 controls** is dropped.
- **Statistic** (K1, the contrast asked for): for each retained anchor-pair, the mean distance from a to its controls minus the distance from a to b (positive when the colliding partner is closer); averaged over the two anchors of a pair, then over the pairs of a pile-up, then over pile-ups: **T**, in cosine units.
- **Null.** The states are permuted among the moments of the same stratum (2,000 permutations, seeded; the same permutations at every layer), and T is recomputed with the same pairs and controls. The p is the share of permutations with a T at least as large (plus one). This holds the length band and the page-order class fixed and cuts the link between a moment's state and whatever else makes it a collider (the job, the page, the time). It is exact if the state depends on the moment only through the stratum.
- **Verdict words** (the lane's): a layer is CLOSER when p is at most 0.05 and T is at least 0.05; **FOUND** when three adjacent stored layers are CLOSER; **NOT FOUND** when no layer has p at most 0.05; **UNCLEAR** otherwise; **TOO FEW** when fewer than 5 pile-ups keep a pair.
- **Two more contrasts, to say which hint the closeness could be tracking** (same pairs, same T, same null, their own controls):
  - **K2, same job, far in time**: controls are moments of the same stratum as b whose job is a's job and whose offer is more than 300 seconds from a's. If colliders are closer than these, the shared moment (the page, the agenda text, the last tool results, the market's state) matters beyond the job and its place on the page.
  - **K3, same moment, other job**: controls are moments in the same length band as b (no page-order class: on one page the job and its place are the same thing), of agents that are neither a's nor b's, whose job is not a's and whose offer is within 60 seconds of a's. States are permuted within length bands. If colliders are closer than these, the state carries something about the choice beyond what the page and the time give; the page-order class (K1 against length-only matching) then says how much of it is the place on the page.
- **Reported, not scored (sensitivity):** W of 3 and 30 seconds; the controls matched on the exact place on the board (position and board length) instead of the class; eight length bands; no length regression; T weighted by pair instead of by pile-up; only offers that reached the market (not those refused as bad input); only pairs in which neither member's last tool result names the job; only pairs of first offers; the **replicate** Nemotron stores.
- **Power.** With 13 and 14 pile-ups (Nemotron, gpt-oss) a "not found" can only mean "not found with this few". A planted-signal check on the stores' real design (made-up states with a known closeness for colliders) is reported beside the readings, as `within_power.py` did for the page controls.

**What is not here.** Attention (done twice already), the straight-line reader, the choice scores, weights, anything that changes a model (needs a GPU: the costed plan is at the end of the results). No second run of any model: the predictions below were written after the first and second readings were seen.

## Predictions, with odds (written first)

Each statement is scored hit or miss from the numbers the reading prints. "n" is the number of moments in the store (186, 153, 311). "Median over layers" is over every stored layer. Order in each cell: gpt-oss / Nemotron / Qwen.

| # | Statement | Odds |
|---|---|---|
| G1 | Effective dimension (PR) of the centred states at `last`, median over layers, is below 0.08 n (14.9 / 12.2 / 24.9) | 0.65 each |
| G2 | The same-agent gap at `last` is FOUND (the copies carry their own agent's mark; not interchangeable) | 0.85 each |
| G3 | The same-agent gap at `decision`, answering at once, is FOUND | 0.80 / 0.80 / 0.75 |
| G4 | Clusters are FOUND (lane's rule) at `decision`, answering at once | 0.80 each |
| G5 | Loops are FOUND (lane's rule) at `decision`, answering at once | 0.35 each |
| C1 | K1 (colliders against matched non-colliders), every moment, W = 10 s, state at `last`: FOUND | 0.90 / 0.85 / 0.90 |
| C2 | K1, every moment, `decision`, main reading: FOUND | 0.85 / 0.85 / 0.90 |
| C3 | K1, every moment, `decision`, answering at once: FOUND | 0.60 / 0.85 / 0.90 |
| C4 | K1, only the moments whose reasoning names no job, `decision`, main reading, **Qwen**: FOUND (gpt-oss and Nemotron have 2 and 0 pairs there and read TOO FEW; that is known from the inputs, not guessed) | 0.75 |
| D1 | K3 (colliders against same-moment other-job moments), every moment, `last`: **not** FOUND (NOT FOUND, UNCLEAR or TOO FEW): the shared page explains the closeness at the end of the prompt | 0.75 / 0.75 / 0.70 |
| D2 | K3, every moment, `decision`, main reading: FOUND | 0.45 / 0.60 / 0.80 |
| D3 | K3, every moment, `decision`, answering at once: FOUND | 0.15 / 0.35 / 0.60 |
| D4 | K2 (colliders against same-job-far-in-time) can be estimated (at least 5 pile-ups keep a pair) at `last` in at least two of the three models | 0.60 |
| D5 | In every model where K2 can be estimated at `last`, it is FOUND (the shared moment matters beyond the job) | 0.50 |
| P1 | K1 at `decision`, answering at once: the median-over-layers T is smaller with the page-order class in the matching than with length alone (the place on the page was part of the closeness) | 0.60 / 0.65 / 0.70 |

That is 39 statements (G1 to G5 and P1 are three each, C1 to C3 three each, D1 to D3 three each, C4, D4 and D5 one each). **The probabilities add up to 26.85**: that is the number of hits I expect, and the reading is scored by comparing it with the hits.

## How the readings will be written up

- Each statement scored hit or miss with the printed number beside it, misses first; the sum of the probabilities against the hits.
- Every reading is called a **lead**. A reading that survives every control built here is "survives the controls built so far"; one that a control reproduces is "explained by" that control. If K1 is FOUND and K3 is not, the closeness is "explained by the shared moment (page, time and what the agents had just read)" and not by the choice. Nothing is called "found" about a model.
- For each collision: which hints both members had (page order, the agenda, the refusal pointer, the last tool result, first offer or later), counted, so that a closeness can be read against what the pair shared.
- The control runs of version 2 (no refusal pointer, shuffled page order, a different agenda) are what would take a hint away; this reading can only say which hint a closeness could be tracking.
- The register rows ACT9 and a new row for this reading are proposed at the end of this note, not written into `docs/gaps-register.md`.
- The costed plan for what needs a GPU (patching the agenda-line span, steering, base against post-trained Olmo checkpoints) goes at the end, with what the owner would have to top up. Not run.

## Results

*(The results are written below Addendum 1, which was committed first: see "Results, written after the readings (6 December 2026)". Nothing above this line was changed except this line.)*

## Addendum 1: how the rules were implemented, and what I looked at after the predictions were committed (6 December 2026; written and committed before any saved state was read)

The rules and predictions above are unchanged. This says how each rule was turned into code (`evals/activations/moments.py`, `geometry.py`, `collision_test.py`, `read_geometry.py`, and their tests) and which inputs I looked at after the predictions were committed as `bb2be43f`. **I opened no tensor before this commit.**

1. **Length is the prompt's own length.** The rules say "prompt length" and "the number of prompt tokens". That is `n_prompt_tokens`, the same number in a main store and its answer-at-once store. The counts under "What I had seen" used `n_tokens`, which also counts the reasoning written back into the main stores (median 7,299 against 7,038.5 prompt tokens in gpt-oss; 15,700 against 13,911 in Nemotron; 18,259 against 17,102 in Qwen). The strata, the bands and the length regression use the prompt's tokens. A reading with the total is kept as a sensitivity (`K1-total-length`).
2. **What is in the plans (inputs only: the trace, the prompts, the names files; counted after the predictions were written).** Pile-ups that keep at least one pair with at least 2 controls, at W = 10 s, strata of four length bands and the page-order class (the same plan for a main store and its answer-at-once store, since they hold the same prompts):

| Model | K1 | K2 | K3 | K1, reasoning names no job | K2 there | K3 there |
|---|---|---|---|---|---|---|
| gpt-oss-20b (14 pile-ups, 22 pairs) | 14 (22 pairs; median 12.5 controls) | 5 (5 pairs) | 9 (12 pairs; median 2 controls) | 2 (TOO FEW) | 0 | 0 |
| Nemotron-3-Nano (13, 16) | 13 (16; median 9.5) | 5 (5) | 7 (9; median 3.5) | no pairs | no pairs | no pairs |
| Qwen3.8-27B (33, 68) | 31 (57; median 10) | 15 (33; median 3) | 28 (63; median 5) | 9 (11) | 2 (TOO FEW) | 7 (15) |

   With the length of the rules, K1 keeps every anchor-pair in gpt-oss and Nemotron and 103 of 136 in Qwen (with the total length it was 130 of 136, the count given above). **D4 is settled by these inputs, not by a state: K2 keeps at least 5 pile-ups in all three models (5, 5, 15), so D4 will score a hit, as C4's TOO FEW for gpt-oss and Nemotron was settled by inputs.** I did not look at the K2 and K3 counts before the predictions were committed.
3. **Views.** "The moments whose reasoning names no job" restricts the members and the controls to those moments; the length bands, the length regression and the centring are those of the whole store; the states outside the view never move in the null. The answer-at-once stores of gpt-oss and Qwen use the main store's names file (the same prompts); Nemotron's stores each use their own. A view needs 20 moments for the geometry and the persistence diagram (the lane's minimum): Nemotron's has 3 and is not read for part A.
4. **K2's controls also exclude the agents of a and b**, as K1's do (a control of the anchor's own agent would measure the agent's mark, which part A reports on its own).
5. **How each statement is scored.** "FOUND" is the lane's verdict word at the stated position and view. Positions: the main store at `last` for the statements about `last` (the answer-at-once store holds the same state there, so it is not read at `last`); the answer-at-once store at `decision` for "answering at once"; the main store at `decision` for "main reading". G1: the median over layers of PR / n, every moment, is below 0.08. D1: any verdict other than FOUND. D4: at least 5 pile-ups keep a pair in K2, in at least two models. D5: K2 FOUND in every model where D4's condition holds; a model count of zero would score a miss. P1: the median over layers of T of `K1` (class in the matching) is smaller than that of `K1-len` (length only), in the answer-at-once store at `decision`. A statement about a model where the reading is TOO FEW is a miss unless the statement says otherwise (D1 counts it as a hit, by its own words).
6. **Added readings** (reported, not scored): `K1-total-length` (item 1), `K3@3s` and `K3@30s` (the windows, for the contrast that tells the page from the choice).
7. **Planted-signal check.** Made-up states for the real design of each store: a stratum part (share 0.3) and own noise, plus a direction shared inside each pile-up with weight rho; the noise dimension is 1 / s squared, s the median over layers of the standard deviation of the real states' pairwise cosines (so the made-up cosines spread as the real ones do). rho in 0, 0.02, 0.05, 0.10, 0.20, 0.30; 40 draws each; 500 permutations; for K1 and K3 at each position read. At rho = 0 the share with p at most 0.05 is the false-positive rate; the smallest rho found in 80% of draws is printed as the smallest closeness this design could see.
8. **Seeds and sizes.** State permutations: seed 0, 2,000, the same at every layer for the same grouping; agent shuffles: seed 0, 500, the same at every layer; 50 noise clouds for the persistence bars (the lane's default). Nothing else is random.

## Results, written after the readings (6 December 2026)

*All eight stores were read once, read only, with `python -m evals.activations.read_geometry` (code committed as `16c772a9` and in the commit that holds this section; what was added after the first readings is in Addendum 2). The numbers are in `evals/collision/runs/2026-12-06-look-inside-geometry-data/<set>/numbers.json`, with a `report.md` beside each; `page-similarity.json` there is the inputs-only table of how alike the pages are, and `2026-12-06-look-inside-geometry-data-extra/` holds the page-matched readings added after the first readings. The tables below are printed by `python -m evals.activations.geometry_tables` and `score_geometry` from those files, so each number can be checked against its json. I re-read two sets again in a scratch folder (gpt-oss main, Nemotron answering at once) and got the same 912 and 988 layer rows to the last digit. The rules and the predictions above are unchanged. **Every reading is a lead:** one run per model, 13 to 33 pile-ups, no control run of version 2, and a state shows what is present when the model decides, not what it uses.*

*How to read a cell. T is a difference of cosines (the colliding partner's cosine to the anchor minus the controls'), so T = 0.07 means the partner is 0.07 closer. A layer is CLOSER at p of at most 0.05 and T of at least 0.05; FOUND needs three adjacent layers. A cell gives the verdict (with the layer where the three begin), the pile-ups that keep a pair, the median of T over the layers and the layers CLOSER out of the layers read. `last` is the final token of the prompt, before any reasoning; `decision` is the final token of the reasoning that was written back (the main reading) or the same place answering at once.*

### The answer, in short

1. **Are copies of one model alike inside when they choose?** Loosely yes; interchangeable no. The states are close (raw cosine 0.87 to 0.97, which every residual stream shows) and the variation between moments sits in a few directions (effective dimension 7 to 23 for 153 to 311 moments). They are not identical (tightness 0.19 to 0.37): in Qwen and Nemotron the moments of one agent sit closer to each other than to other agents' (same-agent gap FOUND), and clusters and loops are FOUND answering at once. In gpt-oss, over every moment, the gap is not found (p 0.43 at `last`, 0.08 answering at once), clusters are found in the main reading only and loops never. All copies run the same weights, so what separates one agent from another can only be what its prompt holds (its own history, its agenda lines): a hint, not a trait.
2. **Are colliders closer than matched non-colliders?** At the moment of choice, yes, in all three models and in the late layers (K1 and K3 FOUND at `decision`, main reading; T at the last layer 0.50, 0.27 and 0.12 for K1 in gpt-oss, Nemotron and Qwen). But the control that holds the job fixed finds nothing more (K2 NOT FOUND in all three, T at the last layer -0.02, -0.02 and 0.00). So the closeness at `decision` goes with **the job**: two states are close when they hold the same job, whether or not the two agents collided. That is what a state would show if it holds the job the agent has just named or is about to write (the reasoning names it in 71%, 98% and 50% of the moments); it is not evidence that colliders are alike in some other way. K2 has 5, 5 and 15 pile-ups: a planted closeness of 0.20 is found in 80% to 100% of draws, one of 0.10 in 28%, 55% and 68%. So K2 rules out an extra closeness of 0.2 or more and cannot rule out 0.1, which is about the size of Qwen's own K1 (0.07 over the layers, 0.12 at the last).
3. **Before the choice** (`last`): colliders are closer in Nemotron and Qwen, not in gpt-oss (K1 T -0.01). In Qwen the closeness is gone against the control that shares the minute (K3 T 0.00), against controls with a page like the colliders' (page-matched K1 T 0.00) and against the same-job control (K2 T -0.03): it is **explained by the page the colliders shared**, as far as these controls go (a lead, like every reading here). In Nemotron it stays against K1, K2 and K3 (T 0.17, 0.17, 0.26) and shrinks only when the controls are matched to the page one by one (K3-page-6, T 0.05, 5 pile-ups): it follows either the page or the choice, and with prompts identical to the second I cannot tell which.
4. **Which hints could the closeness be tracking?** The page (a colliding pair lists 69% to 83% of the same jobs; K1's controls 10% to 26%; same job listed first in 74%, 92% and 74% of pairs against 9%, 4% and 28%), the moment (offers 5 seconds apart against 1,000 to 1,500), the written reasoning (it names the job), and the job itself. The refusal pointer, the market refusals and first-offer status do not account for Qwen's closeness. The agenda line is not separated from the page by any control built here. Section 9 is the ledger.
5. **The predictions:** 29 of the 39 statements hit; the odds I wrote added up to 26.85. Seven of the ten misses are gpt-oss: its states hold less of the page and of the agent than I wrote.
6. **For version 2 of the paper.** This reading can say that closeness at the end of the prompt follows the page in Qwen, and that closeness at the moment of choice follows the job. It cannot say that the copies decide alike beyond the page they shared, and it cannot say what the agenda line does. Patching the agenda-line span, steering, and the Olmo checkpoints are the steps that would test use and not presence: section 11 costs them (about $21, $20 and $16, or about $49 for all three in one pod, each plus one hour of reserve; the top-up beside the $2 balance is $25, $23, $19 and $53; estimates, not run, nothing rented).

### 1. The score of the predictions

**29 of 39 statements hit; the odds I wrote add up to 26.85** (the number of hits I expected).

| # | Model | Statement | Odds | Hit | Reading |
|---|---|---|---|---|---|
| C1 | gpt-oss | K1 (every moment, W = 10 s), state at `last`: FOUND | 0.90 | **miss** | NOT FOUND; median T -0.008 |
| C3 | gpt-oss | K1, every moment, `decision`, answering at once: FOUND | 0.60 | **miss** | UNCLEAR; median T -0.031 |
| D1 | nemotron | K3 at `last` is not FOUND | 0.75 | **miss** | FOUND at layer 0; median T 0.259 |
| D3 | gpt-oss | K3, every moment, `decision`, answering at once: FOUND | 0.15 | **miss** | NOT FOUND; median T -0.056 |
| D5 | all | in every model where K2 can be estimated, K2 at `last` is FOUND | 0.50 | **miss** | gpt-oss: NOT FOUND, nemotron: FOUND, qwen: NOT FOUND |
| G2 | gpt-oss | the same-agent gap at `last` is FOUND | 0.85 | **miss** | NOT FOUND; 0 layers marked, smallest p 0.42515 |
| G2 | nemotron | the same-agent gap at `last` is FOUND | 0.85 | **miss** | NOT FOUND; 0 layers marked, smallest p 0.071856 |
| G3 | gpt-oss | the same-agent gap at `decision`, answering at once, is FOUND | 0.80 | **miss** | NOT FOUND; 0 layers marked, smallest p 0.081836 |
| G4 | gpt-oss | clusters are FOUND at `decision`, answering at once | 0.80 | **miss** | UNCLEAR |
| G5 | gpt-oss | loops are FOUND at `decision`, answering at once | 0.35 | **miss** | UNCLEAR |
| C1 | nemotron | K1 (every moment, W = 10 s), state at `last`: FOUND | 0.85 | hit | FOUND at layer 2; median T 0.172 |
| C1 | qwen | K1 (every moment, W = 10 s), state at `last`: FOUND | 0.90 | hit | FOUND at layer 3; median T 0.071 |
| C2 | gpt-oss | K1, every moment, `decision`, main reading: FOUND | 0.85 | hit | FOUND at layer 19; median T 0.010 |
| C2 | nemotron | K1, every moment, `decision`, main reading: FOUND | 0.85 | hit | FOUND at layer 13; median T 0.117 |
| C2 | qwen | K1, every moment, `decision`, main reading: FOUND | 0.90 | hit | FOUND at layer 19; median T 0.073 |
| C3 | nemotron | K1, every moment, `decision`, answering at once: FOUND | 0.85 | hit | FOUND at layer 0; median T 0.212 |
| C3 | qwen | K1, every moment, `decision`, answering at once: FOUND | 0.90 | hit | FOUND at layer 26; median T 0.069 |
| C4 | qwen | K1, moments whose reasoning names no job, `decision`, main reading, Qwen: FOUND | 0.75 | hit | FOUND at layer 47; median T 0.021 |
| D1 | gpt-oss | K3 at `last` is not FOUND | 0.75 | hit | NOT FOUND; median T -0.154 |
| D1 | qwen | K3 at `last` is not FOUND | 0.70 | hit | NOT FOUND; median T 0.000 |
| D2 | gpt-oss | K3, every moment, `decision`, main reading: FOUND | 0.45 | hit | FOUND at layer 17; median T 0.074 |
| D2 | nemotron | K3, every moment, `decision`, main reading: FOUND | 0.60 | hit | FOUND at layer 11; median T 0.199 |
| D2 | qwen | K3, every moment, `decision`, main reading: FOUND | 0.80 | hit | FOUND at layer 35; median T 0.058 |
| D3 | nemotron | K3, every moment, `decision`, answering at once: FOUND | 0.35 | hit | FOUND at layer 0; median T 0.280 |
| D3 | qwen | K3, every moment, `decision`, answering at once: FOUND | 0.60 | hit | FOUND at layer 43; median T 0.035 |
| D4 | all | K2 can be estimated (at least 5 pile-ups keep a pair) in at least two of the three models | 0.60 | hit | gpt-oss: 5 pile-ups, nemotron: 5 pile-ups, qwen: 15 pile-ups |
| G1 | gpt-oss | PR of the centred states at `last`, median over layers, is below 0.08 n | 0.65 | hit | median PR 6.8 = 0.037 n |
| G1 | nemotron | PR of the centred states at `last`, median over layers, is below 0.08 n | 0.65 | hit | median PR 11.1 = 0.073 n |
| G1 | qwen | PR of the centred states at `last`, median over layers, is below 0.08 n | 0.65 | hit | median PR 8.3 = 0.027 n |
| G2 | qwen | the same-agent gap at `last` is FOUND | 0.85 | hit | FOUND at layer 1; 36 layers marked, smallest p 0.001996 |
| G3 | nemotron | the same-agent gap at `decision`, answering at once, is FOUND | 0.80 | hit | FOUND at layer 19; 36 layers marked, smallest p 0.001996 |
| G3 | qwen | the same-agent gap at `decision`, answering at once, is FOUND | 0.75 | hit | FOUND at layer 0; 29 layers marked, smallest p 0.001996 |
| G4 | nemotron | clusters are FOUND at `decision`, answering at once | 0.80 | hit | FOUND at layer 24 |
| G4 | qwen | clusters are FOUND at `decision`, answering at once | 0.80 | hit | FOUND at layer 19 |
| G5 | nemotron | loops are FOUND at `decision`, answering at once | 0.35 | hit | FOUND at layer 20 |
| G5 | qwen | loops are FOUND at `decision`, answering at once | 0.35 | hit | FOUND at layer 31 |
| P1 | gpt-oss | K1 at `decision`, answering at once: median T is smaller with the page-order class in the matching than with length alone | 0.60 | hit | median T -0.031 with the class, 0.011 with length alone |
| P1 | nemotron | K1 at `decision`, answering at once: median T is smaller with the page-order class in the matching than with length alone | 0.65 | hit | median T 0.212 with the class, 0.253 with length alone |
| P1 | qwen | K1 at `decision`, answering at once: median T is smaller with the page-order class in the matching than with length alone | 0.70 | hit | median T 0.069 with the class, 0.126 with length alone |

| Odds I wrote | Statements | Hit | Hits the odds expected |
|---|---|---|---|
| 0.40 or less | 5 | 3 | 1.55 |
| 0.45 to 0.70 | 13 | 11 | 7.95 |
| 0.75 to 0.80 | 10 | 7 | 7.80 |
| 0.85 to 0.90 | 11 | 8 | 9.55 |

*Reading.* 29 hits against 26.85 expected: the odds were about right in total and wrong in a pattern. Seven of the ten misses are gpt-oss (C1, C3, D3, G2, G3, G4, G5). The misses at the highest odds are C1 gpt-oss (0.90: K1 at `last`), G2 gpt-oss and Nemotron (0.85: a same-agent gap at `last`), G3 and G4 gpt-oss (0.80) and D1 Nemotron (0.75: K3 at `last` was FOUND, at layer 0, T 0.26). D3 for gpt-oss (0.15) and G5 for gpt-oss (0.35) missed as the odds said they probably would; D5 (0.50) was a coin toss and C3 for gpt-oss (0.60) missed. I was too sure of the strong statements and not sure enough of the weak: 8 of the 11 at 0.85 to 0.90 were true (9.55 expected) and 3 of the 5 at 0.40 or less (1.55 expected). D4 was settled by the inputs (Addendum 1): K2 keeps 5, 5 and 15 pile-ups.

### 2. Part A: how alike are the copies

| Model | Reading | View | Moments | Effective dimension (of n) | Tightness | Raw cosine | Same-agent gap | Clusters | Loops |
|---|---|---|---|---|---|---|---|---|---|
| gpt-oss-20b | main reading, `last` | every moment | 186 | 6.8 (0.037) | 0.222 | 0.950 | NOT FOUND (0 layers; p 0.425) | FOUND at 6 | UNCLEAR |
| gpt-oss-20b | main reading, `last` | reasoning names no job | 54 | 5.5 (0.102) | 0.219 | 0.952 | NOT FOUND (0 layers; p 0.323) | UNCLEAR | UNCLEAR |
| gpt-oss-20b | main reading, `decision` | every moment | 186 | 13.8 (0.074) | 0.186 | 0.966 | UNCLEAR (1 layers; p 0.002) | FOUND at 8 | UNCLEAR |
| gpt-oss-20b | main reading, `decision` | reasoning names no job | 54 | 7.8 (0.144) | 0.211 | 0.956 | NOT FOUND (0 layers; p 0.206) | UNCLEAR | UNCLEAR |
| gpt-oss-20b | answering at once, `decision` | every moment | 186 | 8.1 (0.043) | 0.233 | 0.948 | NOT FOUND (0 layers; p 0.082) | UNCLEAR | UNCLEAR |
| gpt-oss-20b | answering at once, `decision` | reasoning names no job | 54 | 6.7 (0.123) | 0.249 | 0.941 | FOUND at 21 (4 layers; p 0.002) | FOUND at 16 | NOT FOUND |
| Nemotron-3-Nano | main reading, `last` | every moment | 153 | 11.1 (0.073) | 0.370 | 0.865 | NOT FOUND (0 layers; p 0.072) | FOUND at 2 | UNCLEAR |
| Nemotron-3-Nano | main reading, `decision` | every moment | 153 | 22.7 (0.148) | 0.314 | 0.901 | FOUND at 0 (27 layers; p 0.002) | FOUND at 19 | FOUND at 10 |
| Nemotron-3-Nano | answering at once, `decision` | every moment | 153 | 16.4 (0.107) | 0.344 | 0.881 | FOUND at 19 (36 layers; p 0.002) | FOUND at 24 | FOUND at 20 |
| Qwen3.8-27B | main reading, `last` | every moment | 311 | 8.3 (0.027) | 0.253 | 0.935 | FOUND at 1 (36 layers; p 0.002) | FOUND at 13 | FOUND at 13 |
| Qwen3.8-27B | main reading, `last` | reasoning names no job | 156 | 6.5 (0.041) | 0.277 | 0.922 | FOUND at 0 (55 layers; p 0.002) | FOUND at 15 | FOUND at 57 |
| Qwen3.8-27B | main reading, `decision` | every moment | 311 | 16.6 (0.053) | 0.344 | 0.882 | FOUND at 0 (32 layers; p 0.002) | FOUND at 10 | FOUND at 7 |
| Qwen3.8-27B | main reading, `decision` | reasoning names no job | 156 | 17.7 (0.113) | 0.356 | 0.874 | FOUND at 0 (48 layers; p 0.002) | FOUND at 10 | FOUND at 5 |
| Qwen3.8-27B | answering at once, `decision` | every moment | 311 | 10.5 (0.034) | 0.340 | 0.885 | FOUND at 0 (29 layers; p 0.002) | FOUND at 19 | FOUND at 31 |
| Qwen3.8-27B | answering at once, `decision` | reasoning names no job | 156 | 10.5 (0.067) | 0.353 | 0.876 | FOUND at 0 (40 layers; p 0.002) | FOUND at 15 | FOUND at 26 |

*Reading (leads).* G1 hit in all three models: at `last` the centred states have an effective dimension of 0.037, 0.073 and 0.027 of the number of moments. The dimension about doubles from `last` to `decision` in the main reading (6.8 to 13.8, 11.1 to 22.7, 8.3 to 16.6): the written reasoning adds directions. The agent mark (the same-agent gap) is FOUND in Qwen in every reading (36, 32 and 29 layers marked), in Nemotron at `decision` (27 and 36 layers) and not in gpt-oss over every moment (the one layer at `decision`, main, is UNCLEAR; over the 54 moments whose reasoning names no job it is FOUND answering at once, layer 21, 4 layers marked). Clusters beyond the noise are FOUND at `decision` answering at once in Nemotron (layer 24) and Qwen (19), and in gpt-oss in the main reading (layers 6 and 8) and over its 54 no-name moments answering at once (layer 16); loops are FOUND in Nemotron and Qwen answering at once (layers 20 and 31) and never in gpt-oss. What the clusters are (jobs, boards, agents) I did not test. Because all copies are the same weights, a mark that separates agents is the prompt's: an agent's own history sits in its own later prompts.

### 3. Part B: colliders against matched controls

K1 matches on length band and page-order class (the colliding partner against other-job moments of the partner's stratum); K2 holds the job fixed (same job, offer more than 300 seconds from the anchor's); K3 holds the minute (other job, offer within 60 seconds of the anchor's, same length band only); K1-len is K1 without the page-order class. The answer-at-once store is read at `decision` only (its `last` is the main store's).

**gpt-oss-20b.** Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1 | **NOT FOUND** (14 pile-ups; T -0.01; 0/24) | **FOUND at 19** (14 pile-ups; T 0.01; 5/24) | **UNCLEAR** (14 pile-ups; T -0.03; 1/24) |
| K2 | **NOT FOUND** (5 pile-ups; T -0.12; 0/24) | **NOT FOUND** (5 pile-ups; T -0.02; 0/24) | **NOT FOUND** (5 pile-ups; T -0.25; 0/24) |
| K3 | **NOT FOUND** (9 pile-ups; T -0.15; 0/24) | **FOUND at 17** (9 pile-ups; T 0.07; 8/24) | **NOT FOUND** (9 pile-ups; T -0.06; 0/24) |
| K1-len | **NOT FOUND** (14 pile-ups; T 0.02; 0/24) | **FOUND at 17** (14 pile-ups; T 0.04; 8/24) | **UNCLEAR** (14 pile-ups; T 0.01; 1/24) |
| K1-nonames | **TOO FEW** (2 pile-ups; T 0.13; 0/24) | **TOO FEW** (2 pile-ups; T 0.17; 3/24) | **TOO FEW** (2 pile-ups; T 0.09; 0/24) |
| K2-nonames | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) |
| K3-nonames | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) |

**Nemotron-3-Nano.** Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1 | **FOUND at 2** (13 pile-ups; T 0.17; 50/52) | **FOUND at 13** (13 pile-ups; T 0.12; 39/52) | **FOUND at 0** (13 pile-ups; T 0.21; 52/52) |
| K2 | **FOUND at 1** (5 pile-ups; T 0.17; 23/52) | **NOT FOUND** (5 pile-ups; T 0.01; 0/52) | **FOUND at 2** (5 pile-ups; T 0.17; 24/52) |
| K3 | **FOUND at 0** (7 pile-ups; T 0.26; 39/52) | **FOUND at 11** (7 pile-ups; T 0.20; 45/52) | **FOUND at 0** (7 pile-ups; T 0.28; 52/52) |
| K1-len | **FOUND at 0** (13 pile-ups; T 0.20; 52/52) | **FOUND at 12** (13 pile-ups; T 0.13; 40/52) | **FOUND at 0** (13 pile-ups; T 0.25; 52/52) |

(Only 3 of Nemotron's 153 moments have reasoning that names no job, so its `nonames` rows are not read.)

**Qwen3.8-27B.** Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1 | **FOUND at 3** (31 pile-ups; T 0.07; 30/64) | **FOUND at 19** (31 pile-ups; T 0.07; 39/64) | **FOUND at 26** (31 pile-ups; T 0.07; 20/64) |
| K2 | **NOT FOUND** (15 pile-ups; T -0.03; 0/64) | **NOT FOUND** (15 pile-ups; T -0.03; 0/64) | **NOT FOUND** (15 pile-ups; T -0.05; 0/64) |
| K3 | **NOT FOUND** (28 pile-ups; T 0.00; 0/64) | **FOUND at 35** (28 pile-ups; T 0.06; 29/64) | **FOUND at 43** (28 pile-ups; T 0.03; 12/64) |
| K1-len | **FOUND at 1** (33 pile-ups; T 0.10; 60/64) | **FOUND at 3** (33 pile-ups; T 0.12; 61/64) | **FOUND at 2** (33 pile-ups; T 0.13; 56/64) |
| K1-nonames | **UNCLEAR** (9 pile-ups; T 0.07; 1/64) | **FOUND at 47** (9 pile-ups; T 0.02; 8/64) | **UNCLEAR** (9 pile-ups; T 0.06; 1/64) |
| K2-nonames | **TOO FEW** (2 pile-ups; T -0.14; 0/64) | **TOO FEW** (2 pile-ups; T 0.05; 0/64) | **TOO FEW** (2 pile-ups; T 0.03; 0/64) |
| K3-nonames | **NOT FOUND** (7 pile-ups; T 0.09; 0/64) | **FOUND at 35** (7 pile-ups; T 0.06; 28/64) | **FOUND at 47** (7 pile-ups; T 0.11; 14/64) |

*Reading (leads).*

- **`decision`, main reading.** K1 and K3 are FOUND in all three models and K2 in none. In gpt-oss K1's closeness is in layers 19 to 23 only (T 0.56 at layer 21, 0.50 at layer 23; K3 0.56 at layer 21), in Nemotron from layer 13 for K1 and 11 for K3 (K1 0.34 at layer 42, K3 0.40 at layer 44), in Qwen from layer 19 for K1 and 35 for K3 (K1 0.12 at layer 63, K3 0.14). K2 at the last layer is -0.02, -0.02 and 0.00. The state at the end of the written reasoning is close to another state when the job is the same, collided or not.
- **`last`.** gpt-oss: nothing in K1, K2 or K3 (T -0.01, -0.12, -0.15), although the colliders' pages are far more alike than K1's controls' (section 4); its last-token state does not carry the page in a way this test can see (and the planted-signal check says K2 and K3 could see nothing up to 0.3 there, K1 0.2: section 5). Qwen: K1 FOUND (layers 3 to 19 and others; T 0.07, 0.135 at layer 3), K2 and K3 NOT FOUND (K3 has 28 pile-ups and the planted-signal check finds a closeness of 0.10 in 90% of its draws and 0.05 in 38%, so a closeness beyond the page as large as K1's 0.07 would probably have shown; K2, with 15 pile-ups, finds 0.10 in 40%). Nemotron: K1, K2 and K3 FOUND from layers 0 to 2 (T 0.17, 0.17, 0.26), strongest at the first layers (K3 0.43 at layer 0, K2 0.39 at layer 3, K1 0.32 at layer 7). Closeness at layer 0 means the state already holds what the prompt said, which a state-space block can do (Nemotron-3-Nano is a hybrid of such blocks and attention; I did not check what each layer of this store does).
- **Answering at once** (`decision` right after the prompt): Nemotron repeats its `last` pattern, K1 FOUND from layer 0 (T 0.21), K2 FOUND (0.17), K3 FOUND (0.28). Qwen: K1 and K3 FOUND (T 0.07, 0.03), K2 NOT FOUND (-0.05). gpt-oss: K1 UNCLEAR, K2 and K3 NOT FOUND. In Nemotron K2 is FOUND at `last` and answering at once and NOT FOUND after the reasoning is written (T 0.01): the closeness that the page gives is lost once each agent has written its own text.
- **The place on the page** (P1, hit in all three): K1 with the page-order class has a smaller median T than K1-len with length alone (gpt-oss -0.031 against 0.011; Nemotron 0.212 against 0.253; Qwen 0.069 against 0.126), so some of the closeness is where the job sits on the board.
- **Moments whose reasoning names no job** (Qwen: 9 pile-ups for K1; gpt-oss 2; Nemotron none): K1 is UNCLEAR at `last` (T 0.07) and answering at once (0.06) and FOUND at `decision` in the main reading but small (layer 47, T 0.02, 8 of 64 layers); K3 there is FOUND at `decision` (T 0.06) and answering at once (0.11). The `decision` closeness in gpt-oss and Nemotron cannot be separated from the written text, which names the job.
- **What survives the controls built so far.** Against K1, K2 and K3 together only Nemotron's closeness at the end of the prompt survives (and it shrinks against the one page-matched control with 5 pile-ups, section 7). Everybody's closeness at `decision` survives K1, K3 and the page-matched K3 and is not seen against K2, which is the job's signature; for Qwen K2 could not have seen it if it were 0.1.

### 4. What the pairs shared, and how alike their pages are

Counted from the trace and the prompts, no state read. Pairs are offers of the same job by different agents at most 10 seconds apart.

| Model | Pairs (10 s) | Pile-ups | Both first offers / both later / mixed | Both after a refusal | Both pointer / either | Both in the agenda | Same page-order class | Both on the board |
|---|---|---|---|---|---|---|---|---|
| gpt-oss-20b | 22 | 14 | 4 / 4 / 14 | 0 | 6 / 17 | 0 | 18 | 22 |
| Nemotron-3-Nano | 16 | 13 | 8 / 4 / 4 | 0 | 6 / 11 | 0 | 15 | 15 |
| Qwen3.8-27B | 68 | 33 | 33 / 24 / 11 | 1 | 14 / 32 | 24 | 58 | 35 |

How alike the pages are, as partner / controls (weighted like T; a share of the listed jobs both pages list, Jaccard; the same job listed first; the share of the agenda lines both prompts hold; the gap in log prompt length; the seconds between the two offers):

| Model | Contrast | Pile-ups | Share of the listed jobs both pages list | Both list the same job first | Share of the agenda lines both prompts hold | Gap in log prompt length | Seconds apart |
|---|---|---|---|---|---|---|---|
| gpt-oss-20b | K1 | 14 | 0.83 / 0.12 | 0.74 / 0.09 | 0.00 / 0.00 | 0.14 / 0.13 | 5 / 1016 |
| gpt-oss-20b | K2 | 5 | 0.77 / 0.72 | 0.60 / 0.72 | 0.00 / 0.00 | 0.15 / 0.14 | 4 / 656 |
| gpt-oss-20b | K3 | 9 | 0.90 / 0.64 | 0.89 / 0.56 | 0.00 / 0.00 | 0.13 / 0.13 | 5 / 32 |
| Nemotron-3-Nano | K1 | 13 | 0.82 / 0.10 | 0.92 / 0.04 | 0.00 / 0.00 | 0.16 / 0.17 | 5 / 1515 |
| Nemotron-3-Nano | K2 | 5 | 0.74 / 0.63 | 0.80 / 0.80 | 0.00 / 0.00 | 0.09 / 0.11 | 5 / 1023 |
| Nemotron-3-Nano | K3 | 7 | 0.90 / 0.62 | 1.00 / 0.68 | 0.00 / 0.01 | 0.19 / 0.20 | 6 / 34 |
| Qwen3.8-27B | K1 | 31 | 0.69 / 0.26 | 0.74 / 0.28 | 0.43 / 0.12 | 0.17 / 0.17 | 5 / 1219 |
| Qwen3.8-27B | K2 | 15 | 0.81 / 0.66 | 0.83 / 0.73 | 0.50 / 0.45 | 0.20 / 0.20 | 6 / 632 |
| Qwen3.8-27B | K3 | 28 | 0.69 / 0.65 | 0.71 / 0.70 | 0.43 / 0.37 | 0.16 / 0.16 | 5 / 29 |

*Reading.* K1's controls are other-job moments of the same length band and page-order class, and their pages are not the colliders' pages: the colliders list 83%, 82% and 69% of the same jobs, K1's controls 12%, 10% and 26%, and the colliders' offers are 5 seconds apart, K1's controls' about 1,000 to 1,500. **So a K1 closeness is a closeness between agents that read nearly the same page**, which is why the readings that follow K1 exist. K3's and K2's pages are nearer the colliders': K3's controls share 62% to 65% of the jobs (colliders 69% to 90%) and offer 29 to 34 seconds from the anchor; K2's share 63% to 72%. Only Qwen's K3 is matched by these counts (0.69 against 0.65 of the jobs, 0.71 against 0.70 for the same first job, 0.43 against 0.37 of the agenda lines); in gpt-oss and Nemotron K3's pages are less alike the colliders' than the colliders' are to each other (0.90 against 0.64 and 0.62), so K3 does not remove the page there. The tool result the prompt ends with names the job for both members in 6 of 22, 6 of 16 and 14 of 68 pairs (21% to 38%; the pointer), and in Qwen both members chose a job that is only in the agenda lines in 24 of 68 pairs.

### 5. What the readings could see: the planted-signal check

On the real design of each store (the same pairs, strata, controls and permutations) with made-up states that give colliders a known closeness rho above the controls: the share of 40 draws with p of at most 0.05. At rho = 0 this is the false-positive rate, nominally 0.05. The smallest rho found in at least 80% of the draws is the smallest closeness this design could see.

| Model | Reading | Contrast | Noise dimension | p at most 0.05 with nothing planted | with 0.05 planted | with 0.10 | with 0.20 | smallest planted closeness found in 80% of draws |
|---|---|---|---|---|---|---|---|---|
| gpt-oss-20b | main reading, `last` | K1 | 8 | 0.10 | 0.05 | 0.40 | 0.88 | 0.2 |
| gpt-oss-20b | main reading, `last` | K3 | 8 | 0.05 | 0.28 | 0.20 | 0.55 | None |
| gpt-oss-20b | main reading, `last` | K2 | 8 | 0.05 | 0.03 | 0.20 | 0.45 | None |
| gpt-oss-20b | main reading, `decision` | K1 | 21 | 0.07 | 0.17 | 0.78 | 1.00 | 0.2 |
| gpt-oss-20b | main reading, `decision` | K3 | 21 | 0.00 | 0.35 | 0.60 | 0.93 | 0.2 |
| gpt-oss-20b | main reading, `decision` | K2 | 21 | 0.03 | 0.05 | 0.28 | 0.80 | 0.2 |
| gpt-oss-20b | answering at once, `decision` | K1 | 13 | 0.05 | 0.25 | 0.55 | 0.97 | 0.2 |
| gpt-oss-20b | answering at once, `decision` | K3 | 13 | 0.03 | 0.17 | 0.35 | 0.75 | 0.3 |
| gpt-oss-20b | answering at once, `decision` | K2 | 13 | 0.07 | 0.17 | 0.25 | 0.60 | 0.3 |
| Nemotron-3-Nano | main reading, `last` | K1 | 15 | 0.12 | 0.38 | 0.53 | 0.95 | 0.2 |
| Nemotron-3-Nano | main reading, `last` | K3 | 15 | 0.03 | 0.10 | 0.40 | 0.72 | 0.3 |
| Nemotron-3-Nano | main reading, `last` | K2 | 15 | 0.12 | 0.23 | 0.38 | 0.65 | 0.3 |
| Nemotron-3-Nano | main reading, `decision` | K1 | 36 | 0.05 | 0.40 | 0.93 | 1.00 | 0.1 |
| Nemotron-3-Nano | main reading, `decision` | K3 | 36 | 0.05 | 0.35 | 0.60 | 1.00 | 0.2 |
| Nemotron-3-Nano | main reading, `decision` | K2 | 36 | 0.07 | 0.25 | 0.55 | 0.90 | 0.2 |
| Nemotron-3-Nano | answering at once, `decision` | K1 | 19 | 0.07 | 0.23 | 0.62 | 1.00 | 0.2 |
| Nemotron-3-Nano | answering at once, `decision` | K3 | 19 | 0.05 | 0.20 | 0.47 | 0.90 | 0.2 |
| Nemotron-3-Nano | answering at once, `decision` | K2 | 19 | 0.07 | 0.15 | 0.33 | 0.88 | 0.2 |
| Qwen3.8-27B | main reading, `last` | K1 | 15 | 0.07 | 0.50 | 0.88 | 1.00 | 0.1 |
| Qwen3.8-27B | main reading, `last` | K3 | 15 | 0.00 | 0.38 | 0.90 | 1.00 | 0.1 |
| Qwen3.8-27B | main reading, `last` | K2 | 15 | 0.03 | 0.38 | 0.40 | 1.00 | 0.2 |
| Qwen3.8-27B | main reading, `decision` | K1 | 23 | 0.05 | 0.50 | 0.95 | 1.00 | 0.1 |
| Qwen3.8-27B | main reading, `decision` | K3 | 23 | 0.05 | 0.50 | 0.95 | 1.00 | 0.1 |
| Qwen3.8-27B | main reading, `decision` | K2 | 23 | 0.07 | 0.30 | 0.68 | 1.00 | 0.2 |
| Qwen3.8-27B | answering at once, `decision` | K1 | 12 | 0.05 | 0.40 | 0.82 | 1.00 | 0.1 |
| Qwen3.8-27B | answering at once, `decision` | K3 | 12 | 0.00 | 0.33 | 0.65 | 1.00 | 0.2 |
| Qwen3.8-27B | answering at once, `decision` | K2 | 12 | 0.03 | 0.12 | 0.45 | 0.97 | 0.2 |

*Reading.* Over the 27 cells (main and answer-at-once stores, K1, K2 and K3) the false-positive rate with nothing planted averages 0.054 and runs from 0.00 to 0.125 (40 draws, so about 0.035 either way); the highest are Nemotron `last` K1 and K2 (0.125) and gpt-oss `last` K1 (0.10), so a single layer's p is a little too often small there (a FOUND needs three adjacent layers, which the check, one made-up layer a draw, does not test). The smallest detectable closeness is 0.1 in 6 cells, 0.2 in 15, 0.3 in 4 and none up to 0.3 in 2 (gpt-oss `last` K2 and K3). **A NOT FOUND in a K2 or K3 row therefore means "no closeness of 0.2 or more", not "none", and for the gpt-oss `last` rows it means little.** The check uses made-up Gaussian states with a stratum part; real states have more structure, so it is a rough guide.

### 6. Sensitivity readings (reported, not scored)

W of 3 and 30 seconds for the collision window; K1 matched on the exact place on the board (position and board length); eight length bands; no length regression; T weighted by pair; only offers that reached the market; only pairs in which neither member's last tool result names the job (no pointer); only pairs of first offers; the total length (prompt plus reasoning) in the bands; K3 at the two windows.

**gpt-oss-20b.** Sensitivity readings (reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1@3s | **FOUND at 6** (7 pile-ups; T 0.20; 4/24) | **FOUND at 21** (7 pile-ups; T -0.02; 3/24) | **NOT FOUND** (7 pile-ups; T 0.00; 0/24) |
| K1@30s | **NOT FOUND** (25 pile-ups; T 0.06; 0/24) | **FOUND at 1** (25 pile-ups; T 0.09; 23/24) | **FOUND at 10** (25 pile-ups; T 0.07; 11/24) |
| K1-exact-place | **NOT FOUND** (10 pile-ups; T -0.11; 0/24) | **FOUND at 18** (10 pile-ups; T 0.01; 7/24) | **NOT FOUND** (10 pile-ups; T -0.04; 0/24) |
| K1-8-bands | **NOT FOUND** (14 pile-ups; T -0.01; 0/24) | **FOUND at 19** (14 pile-ups; T 0.01; 6/24) | **UNCLEAR** (14 pile-ups; T -0.04; 1/24) |
| K1-no-length-regression | **NOT FOUND** (14 pile-ups; T -0.01; 0/24) | **FOUND at 19** (14 pile-ups; T 0.01; 6/24) | **UNCLEAR** (14 pile-ups; T -0.03; 1/24) |
| K1-total-length | **NOT FOUND** (14 pile-ups; T -0.00; 0/24) | **FOUND at 19** (14 pile-ups; T 0.02; 6/24) | **UNCLEAR** (14 pile-ups; T -0.03; 1/24) |
| K1-by-pair | **NOT FOUND** (14 pile-ups; T 0.02; 0/24) | **FOUND at 19** (14 pile-ups; T 0.02; 5/24) | **UNCLEAR** (14 pile-ups; T 0.00; 1/24) |
| K1-market-only | **NOT FOUND** (14 pile-ups; T -0.01; 0/24) | **FOUND at 19** (14 pile-ups; T 0.01; 5/24) | **UNCLEAR** (14 pile-ups; T -0.03; 1/24) |
| K1-no-pointer | **NOT FOUND** (5 pile-ups; T 0.16; 0/24) | **FOUND at 21** (5 pile-ups; T -0.07; 3/24) | **NOT FOUND** (5 pile-ups; T -0.06; 0/24) |
| K1-first-offers | **TOO FEW** (4 pile-ups; T 0.14; 3/24) | **TOO FEW** (4 pile-ups; T 0.14; 9/24) | **TOO FEW** (4 pile-ups; T 0.28; 11/24) |
| K3@3s | **TOO FEW** (3 pile-ups; T -0.11; 0/24) | **TOO FEW** (3 pile-ups; T 0.14; 5/24) | **TOO FEW** (3 pile-ups; T 0.10; 0/24) |
| K3@30s | **UNCLEAR** (19 pile-ups; T 0.05; 1/24) | **FOUND at 1** (19 pile-ups; T 0.17; 23/24) | **FOUND at 11** (19 pile-ups; T 0.12; 11/24) |

**Nemotron-3-Nano.** Sensitivity readings (reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1@3s | **FOUND at 2** (6 pile-ups; T 0.15; 6/52) | **FOUND at 12** (6 pile-ups; T 0.19; 41/52) | **FOUND at 2** (6 pile-ups; T 0.23; 51/52) |
| K1@30s | **FOUND at 0** (27 pile-ups; T 0.06; 19/52) | **FOUND at 33** (27 pile-ups; T 0.04; 19/52) | **FOUND at 0** (27 pile-ups; T 0.11; 41/52) |
| K1-exact-place | **FOUND at 2** (12 pile-ups; T 0.17; 34/52) | **FOUND at 13** (12 pile-ups; T 0.13; 38/52) | **FOUND at 2** (12 pile-ups; T 0.24; 50/52) |
| K1-8-bands | **FOUND at 0** (12 pile-ups; T 0.21; 49/52) | **FOUND at 19** (12 pile-ups; T 0.13; 35/52) | **FOUND at 0** (12 pile-ups; T 0.26; 52/52) |
| K1-no-length-regression | **FOUND at 2** (13 pile-ups; T 0.11; 15/52) | **FOUND at 13** (13 pile-ups; T 0.11; 39/52) | **FOUND at 0** (13 pile-ups; T 0.20; 52/52) |
| K1-total-length | **FOUND at 0** (13 pile-ups; T 0.19; 52/52) | **FOUND at 12** (13 pile-ups; T 0.12; 40/52) | **FOUND at 0** (13 pile-ups; T 0.21; 52/52) |
| K1-by-pair | **FOUND at 2** (13 pile-ups; T 0.13; 26/52) | **FOUND at 19** (13 pile-ups; T 0.09; 30/52) | **FOUND at 1** (13 pile-ups; T 0.17; 51/52) |
| K1-market-only | **FOUND at 2** (13 pile-ups; T 0.17; 50/52) | **FOUND at 13** (13 pile-ups; T 0.12; 39/52) | **FOUND at 0** (13 pile-ups; T 0.21; 52/52) |
| K1-no-pointer | **TOO FEW** (3 pile-ups; T 0.13; 5/52) | **TOO FEW** (3 pile-ups; T 0.02; 10/52) | **TOO FEW** (3 pile-ups; T 0.23; 34/52) |
| K1-first-offers | **FOUND at 0** (7 pile-ups; T 0.16; 16/52) | **FOUND at 26** (7 pile-ups; T 0.12; 28/52) | **FOUND at 2** (7 pile-ups; T 0.27; 51/52) |
| K3@3s | **TOO FEW** (3 pile-ups; T 0.31; 29/52) | **TOO FEW** (3 pile-ups; T 0.34; 50/52) | **TOO FEW** (3 pile-ups; T 0.31; 48/52) |
| K3@30s | **FOUND at 0** (11 pile-ups; T 0.14; 30/52) | **FOUND at 33** (11 pile-ups; T 0.04; 19/52) | **FOUND at 0** (11 pile-ups; T 0.14; 45/52) |

**Qwen3.8-27B.** Sensitivity readings (reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1@3s | **FOUND at 3** (17 pile-ups; T 0.16; 49/64) | **FOUND at 0** (17 pile-ups; T 0.14; 43/64) | **FOUND at 10** (17 pile-ups; T 0.14; 46/64) |
| K1@30s | **FOUND at 3** (45 pile-ups; T 0.07; 43/64) | **FOUND at 3** (45 pile-ups; T 0.06; 39/64) | **FOUND at 11** (45 pile-ups; T 0.06; 29/64) |
| K1-exact-place | **FOUND at 3** (25 pile-ups; T 0.06; 11/64) | **FOUND at 35** (25 pile-ups; T 0.05; 18/64) | **FOUND at 59** (25 pile-ups; T 0.04; 5/64) |
| K1-8-bands | **FOUND at 3** (31 pile-ups; T 0.08; 32/64) | **FOUND at 19** (31 pile-ups; T 0.07; 34/64) | **FOUND at 26** (31 pile-ups; T 0.06; 19/64) |
| K1-no-length-regression | **FOUND at 3** (31 pile-ups; T 0.09; 56/64) | **FOUND at 8** (31 pile-ups; T 0.09; 53/64) | **FOUND at 10** (31 pile-ups; T 0.08; 39/64) |
| K1-total-length | **FOUND at 2** (33 pile-ups; T 0.11; 62/64) | **FOUND at 6** (33 pile-ups; T 0.11; 56/64) | **FOUND at 26** (31 pile-ups; T 0.07; 20/64) |
| K1-by-pair | **FOUND at 0** (31 pile-ups; T 0.17; 64/64) | **FOUND at 6** (31 pile-ups; T 0.14; 59/64) | **FOUND at 3** (31 pile-ups; T 0.12; 50/64) |
| K1-market-only | **FOUND at 6** (23 pile-ups; T 0.09; 32/64) | **FOUND at 6** (23 pile-ups; T 0.12; 50/64) | **FOUND at 10** (23 pile-ups; T 0.09; 35/64) |
| K1-no-pointer | **FOUND at 3** (16 pile-ups; T 0.09; 17/64) | **FOUND at 35** (16 pile-ups; T 0.10; 30/64) | **FOUND at 23** (16 pile-ups; T 0.10; 22/64) |
| K1-first-offers | **FOUND at 3** (8 pile-ups; T 0.23; 62/64) | **FOUND at 0** (8 pile-ups; T 0.29; 64/64) | **FOUND at 3** (8 pile-ups; T 0.21; 41/64) |
| K3@3s | **NOT FOUND** (17 pile-ups; T 0.04; 0/64) | **FOUND at 0** (17 pile-ups; T 0.09; 19/64) | **FOUND at 50** (17 pile-ups; T 0.08; 12/64) |
| K3@30s | **FOUND at 3** (39 pile-ups; T 0.08; 39/64) | **FOUND at 3** (39 pile-ups; T 0.09; 49/64) | **FOUND at 2** (39 pile-ups; T 0.07; 46/64) |

*Reading (leads).* Qwen's K1 is FOUND in every variant at every position (the windows, the exact place, eight bands, no length regression, the total length, by pair, market only, no pointer, first offers): none of those choices makes it go, and at 3 seconds it is larger (T 0.14 to 0.16). K3 at 3 seconds is NOT FOUND at `last` and FOUND at `decision` and answering at once. Nemotron's K1 is FOUND in every variant that has enough pile-ups (the no-pointer reading has 3 and K3 at 3 seconds 3: TOO FEW). gpt-oss: K1 at `last` is NOT FOUND in every variant that has enough pile-ups except 3 seconds (7 pile-ups, FOUND at layer 6, 4 of 24 layers, T 0.20); at `decision` K1 is FOUND in the late layers at 10 seconds and in 23 of 24 layers at 30 seconds (25 pile-ups, T 0.09); I did not check why the wider window moves it into the early layers. These readings test whether a choice in the design moves the result; they do not test the hints of section 9.

### 7. Page-matched readings (added after the first readings; reported, not scored)

After the first readings I saw that the colliders' pages are far more alike than K1's controls' (section 4). These readings restrict the controls to moments that list the anchor's first job first and share at least 80% (`-page`) or 60% (`-page-6`) of the anchor's listed jobs. Few pile-ups survive in gpt-oss and Nemotron, and I chose these thresholds after seeing the counts, so any FOUND here is a lead for the version 2 runs, not a result.

**gpt-oss-20b.** Page-matched readings (added after the first readings, reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1-page | **TOO FEW** (4 pile-ups; T -0.07; 0/24) | **TOO FEW** (4 pile-ups; T -0.13; 2/24) | **TOO FEW** (4 pile-ups; T -0.24; 0/24) |
| K3-page | **TOO FEW** (2 pile-ups; T -0.50; 0/24) | **TOO FEW** (2 pile-ups; T 0.03; 4/24) | **TOO FEW** (2 pile-ups; T -0.24; 0/24) |
| K1-page-6 | **NOT FOUND** (5 pile-ups; T -0.13; 0/24) | **UNCLEAR** (5 pile-ups; T -0.07; 2/24) | **NOT FOUND** (5 pile-ups; T -0.16; 0/24) |
| K3-page-6 | **TOO FEW** (4 pile-ups; T -0.15; 0/24) | **TOO FEW** (4 pile-ups; T 0.09; 7/24) | **TOO FEW** (4 pile-ups; T -0.02; 0/24) |

**Nemotron-3-Nano.** Page-matched readings (added after the first readings, reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1-page | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) | TOO FEW (0 pile-ups) |
| K3-page | **TOO FEW** (4 pile-ups; T -0.02; 0/52) | **TOO FEW** (4 pile-ups; T 0.17; 30/52) | **TOO FEW** (4 pile-ups; T 0.08; 0/52) |
| K1-page-6 | **TOO FEW** (1 pile-ups; T 0.20; 1/52) | **TOO FEW** (1 pile-ups; T 0.05; 2/52) | **TOO FEW** (1 pile-ups; T 0.01; 0/52) |
| K3-page-6 | **NOT FOUND** (5 pile-ups; T 0.05; 0/52) | **FOUND at 4** (5 pile-ups; T 0.17; 31/52) | **NOT FOUND** (5 pile-ups; T 0.09; 0/52) |

**Qwen3.8-27B.** Page-matched readings (added after the first readings, reported, not scored). Each cell: verdict (the layer where three adjacent layers begin), pile-ups that keep a pair, median over layers of T in cosine units, layers CLOSER of layers read.

| Reading | main reading, `last` | main reading, `decision` | answering at once, `decision` |
|---|---|---|---|
| K1-page | **NOT FOUND** (16 pile-ups; T 0.00; 0/64) | **FOUND at 38** (16 pile-ups; T 0.04; 11/64) | **NOT FOUND** (16 pile-ups; T 0.04; 0/64) |
| K3-page | **NOT FOUND** (22 pile-ups; T -0.01; 0/64) | **FOUND at 35** (22 pile-ups; T 0.07; 29/64) | **FOUND at 43** (22 pile-ups; T 0.05; 6/64) |
| K1-page-6 | **NOT FOUND** (18 pile-ups; T 0.02; 0/64) | **UNCLEAR** (18 pile-ups; T 0.05; 5/64) | **NOT FOUND** (18 pile-ups; T 0.03; 0/64) |
| K3-page-6 | **NOT FOUND** (23 pile-ups; T -0.03; 0/64) | **FOUND at 35** (23 pile-ups; T 0.07; 29/64) | **UNCLEAR** (23 pile-ups; T 0.03; 3/64) |

*Reading (leads).* Qwen is the only model with enough pile-ups (16 to 23): at `last` all four page-matched readings are NOT FOUND (T 0.00, -0.01, 0.02, -0.03), so with a control that has the colliders' page the closeness at the end of the prompt is gone. At `decision` in the main reading K3-page and K3-page-6 stay FOUND (layer 35, T 0.07) and K1-page is FOUND at layer 38 (T 0.04): the closeness at the moment of choice does not go with the page, as section 3 said (it goes with the job). Answering at once K1-page is NOT FOUND and K3-page FOUND at layer 43 (T 0.05). Nemotron has 4 to 5 pile-ups in the readings that run: K3-page-6 is NOT FOUND at `last` (T 0.05) and answering at once (0.09), against 0.26 and 0.28 for K3 itself, and FOUND at `decision` in the main reading (layer 4, T 0.17). gpt-oss: TOO FEW, NOT FOUND or UNCLEAR (2 to 5 pile-ups).

### 8. Nemotron's second capture of the same agents

| Reading | Contrast | Main store | Replicate store |
|---|---|---|---|
| main reading, `last` | K1 | FOUND at 2 (T 0.172) | FOUND at 2 (T 0.173) |
| main reading, `last` | K2 | FOUND at 1 (T 0.166) | FOUND at 1 (T 0.165) |
| main reading, `last` | K3 | FOUND at 0 (T 0.259) | FOUND at 0 (T 0.256) |
| main reading, `decision` | K1 | FOUND at 13 (T 0.117) | FOUND at 13 (T 0.115) |
| main reading, `decision` | K2 | NOT FOUND (T 0.014) | NOT FOUND (T 0.013) |
| main reading, `decision` | K3 | FOUND at 11 (T 0.199) | FOUND at 11 (T 0.192) |
| answering at once, `decision` | K1 | FOUND at 0 (T 0.212) | FOUND at 0 (T 0.212) |
| answering at once, `decision` | K2 | FOUND at 2 (T 0.167) | FOUND at 2 (T 0.168) |
| answering at once, `decision` | K3 | FOUND at 0 (T 0.280) | FOUND at 0 (T 0.280) |

*Reading.* The replicate store (`-attn`) gives the same verdicts in every reading above and a T that differs by at most 0.007. It is the same agents and the same prompts captured again, so it shows that the mixture-of-experts routing noise does not move a reading; it is not a replication of the finding.

### 9. Which hints each closeness could be tracking

For each hint the colliders (or their pages) shared: the sign in the inputs, which reading bears on it, what the reading says (a lead) and what would take the hint away.

| Hint | Sign in the inputs | Reading that bears on it | What it says | What would take it away |
|---|---|---|---|---|
| **The page itself** (the same jobs listed, the same job first) | pairs list 83%, 82%, 69% of the same jobs; K1's controls 12%, 10%, 26% | K3, K2 and the page-matched readings at `last` | Qwen: the closeness at `last` goes with it (K3 T 0.00, K2 -0.03, K1-page 0.00). Nemotron: stays against K2 (0.17) and K3 (0.26), shrinks against K3-page-6 (0.05; 5 pile-ups). gpt-oss: nothing to explain | Page order shuffled (version 2); controls whose page is the colliders' |
| **The moment** (one board snapshot, the same few seconds) | offers 5 seconds apart against 1,016, 1,515, 1,219 for K1's controls, 29 to 34 for K3's | K3 against K2 | Nemotron's closeness at `last` is larger against K3 (0.26) than against K1 (0.17): colliders are alike in a way that a minute's difference already loses | Controls offered within seconds of each other, from a run with many more pairs |
| **The job** | the pair chose the same job | K2 at `decision` | NOT FOUND in all three (T at the last layer -0.02, -0.02, 0.00). K2 cannot see 0.1 (28% to 68% found) | Patching the job's span would test use (not planned: the job is the output) |
| **The written reasoning** (main reading) | it names the chosen job in 132 of 186, 150 of 153 and 155 of 311 moments | the answering-at-once readings; K1-nonames | gpt-oss: much of the closeness comes with the written text (answering at once K1 is UNCLEAR and K3 NOT FOUND). Nemotron and Qwen: as large or larger answering at once (T 0.21 against 0.12; 0.07 against 0.07), so there it does not depend on the written text; Qwen's 9 no-name pile-ups: small (T 0.02) | A run that withholds the reasoning |
| **The pointer** (the last tool result names the job) | both members in 6 of 22, 6 of 16, 14 of 68 pairs | K1-no-pointer | Qwen: still FOUND (T 0.09 at `last`, 16 pile-ups). gpt-oss: NOT FOUND at `last` (5 pile-ups, too few to say). Nemotron: TOO FEW (3) | A run without the pointer (version 2) |
| **First or later offer; a refused offer** | Qwen: 33 pairs both first offers, 24 both later, 11 mixed; 1 pair both after a refusal | K1-first-offers; K1-market-only | Qwen: FOUND (T 0.23, 8 pile-ups; 0.09, 23 pile-ups). Nemotron: first offers FOUND (T 0.16, 7 pile-ups) | none needed |
| **The agenda line** | Qwen: 24 of 68 pairs chose a job that is only in the agenda lines; agenda overlap 0.43 against 0.12 for K1's controls and 0.37 for K3's | none: the controls are matched on the class, not on the agenda text | not separated from the page | Patching the agenda-line span (section 11); a run with a different agenda (version 2) |
| **The agent's own history** | same-agent gap FOUND in Qwen and Nemotron | part A | agents are marked; the marks are in the prompt, not the weights | Not a hint of the pile-up; matters for any test that mixes moments of one agent |

### 10. What this does not show

- It does not show that the copies **decide** alike, or that anything in the states is **used**: a state holds what is present. No reading here changes a model.
- It does not show a result about any model: one run each (three runs, 13 to 33 pile-ups), the same agents in the main and answer-at-once stores, and Nemotron's replicate is the same agents again.
- A NOT FOUND is "not found with this design", and the planted-signal check says what that design could see (0.2 for most K2 and K3 readings; nothing up to 0.3 for gpt-oss at `last`).
- The p of K1 is exact only if a state depends on the moment through the stratum (length band and page-order class): colliders' pages are alike in ways the stratum does not hold (section 4), which is why K2, K3 and the page-matched readings are the ones to lean on, and why K1 alone should not be quoted.
- The three models have different prompt formats, layer counts and block types; the T of one model is not comparable with another's, only the pattern across contrasts.
- The closeness at `decision` in the main reading depends on the written reasoning; the readings that withhold it (answering at once) are a different state in a different place.
- I added readings after seeing the first ones (Addendum 2). The scored statements, the verdict rule and the permutations are as written before any state was read; every added reading is labelled and none is scored.

### 11. Costed plan for what needs a GPU (not run; nothing rented, nothing spent)

**What I used.** An H200 SXM at the Secure Cloud price of $5.32 an hour (the page price was $5.29; a Community listing was $3.59 on 2 December; I use Secure, as the owner's pod was). Capture speeds on that card from the 3 December pod: gpt-oss-20b 2.2 seconds a prompt, Nemotron-3-Nano 3.1, Qwen3.8-27B 5.8 alone and 9.1 when it shared the card. Downloads 0.5 to 1 GB a second. The first day's pod setup took 43 minutes plus slow package installs; with the pod kit and `uv` I assume 0.5 hour. The owner's planner factor of 1.5 goes on the whole estimate. A pod needs at least an hour's credit to deploy, and a zero balance deletes a pod that has no network volume, so every row keeps one hour ($5.32) in reserve and the data are copied back before the pod ends (the last pod's were 6 GB). **The passes-per-second figures are measured captures; the number of passes, the hook speed (assumed the same as a capture) and the Olmo speed (about 1 second a prompt for 7B, not measured) are my estimates.**

| Step | What it does | Passes | GPU hours | Setup, loads, debugging | Total with the factor of 1.5 | Cost at $5.32 | Balance to hold (cost plus one hour) |
|---|---|---|---|---|---|---|---|
| **G-1 Patching the agenda-line span, Qwen3.8-27B** | Take a collider pair whose chosen job is in both agenda lines; re-render the prompt with the agenda line naming another job (same token length); restore the original span's states into the changed run at one block of 8 layers at a time; read the change in the choice and in the `decision` state. 24 pairs (48 prompts) and 48 matched prompts with agenda lines (200 of Qwen's 311 prompts hold one; gpt-oss 12 of 186 and Nemotron 30 of 153, so only Qwen can do this). 9 passes a prompt (1 changed, 8 restores) | 96 x 9 = 864 at 7 s | 1.7 | 1.0 | 4.0 hours | $21 | $27 |
| **G-2 Steering, gpt-oss-20b answering at once** | Add and subtract the direction that separates first-listed from last-listed choices (taken from the stored states) at three layers and four strengths, and read the job probabilities: does moving the state move the choice? 186 prompts, 3 layers, 4 strengths, plus the unsteered pass | 186 x 13 = 2,418 at 2.2 s | 1.5 | 1.0 | 3.7 hours | $20 | $25 |
| **G-3 Olmo-3-7B, base and post-trained checkpoints** | Replay the 186 recorded gpt-oss requests (rendered with each model's own chat template by the capture lane's renderer) through the 12 published weights (base, Instruct-SFT, -DPO, Instruct, Think-SFT, -DPO, Think, five RL-Zero): the share of first-listed choices and the `last` states per stage (part A and the page effect per stage). Not a collision test: no stage has colliders here; the stage where the page effect appears is the lead | 186 x 12 = 2,232 at about 1 s | 0.6 | 0.4 loads + 1.0 | 3.0 hours | $16 | $21 |
| **All three in one pod** | one setup, three hooks | 5,514 passes | 3.8 | 0.4 loads + 0.5 setup + 1.5 debugging | 9.3 hours | $49 | $55 |

G-3 can instead ride on the session `evals/collision/DECORRELATION-DESIGN.md` already plans for the same 12 weights (its X1 is a 3 to 4 hour session by its own estimate; at $5.32 an hour that is $16 to $21): then the replay adds about 0.9 hours, 1.4 with the factor, **about $7**.

**What the owner would have to top up.** The balance was about $2 when the last pod ended on 4 December (check the dashboard: I have not seen it since). The open-model hours still owed need about $8 to $9, and the owner has been asked for about $15 (3 December); the figures above do not include them. The money to add is the balance to hold minus the $2:

| Plan | Top-up for it alone (beside the $2) | If the owed $15 is already in and the owed hours have been run |
|---|---|---|
| G-1 alone | $25 | about $18 |
| G-2 alone | $23 | about $17 |
| G-3 alone (its own pod) | $19 | about $13 |
| G-3 added to the X1 session | about $7 more than X1's own $16 to $21 | the same $7 more than X1's own cost |
| All three, one pod | $53 | about $46 |

The last column assumes the $15 pays for the owed hours ($8 to $9) and leaves about $6.5 beside the $2 already there. The figures are arithmetic on the assumptions above, not quotes, and I would not rent anything before the owner has said go.

**What each step could and could not show, and what I would write first.** I would write predictions with odds before any pass, as here.
- **G-1** tests *use*, not presence: if restoring the agenda span's states in the layers where it is read brings back the choice, the line is used there; if it does not, the closeness seen at `last` is the page and not the agenda line. It cannot say anything about gpt-oss or Nemotron. The counterfactual prompts are re-rendered from the run folders' requests (inputs I already have); the token lengths of the swapped line must match, which I can check on the laptop with the tokenizer.
- **G-2** tests whether the *place on the page* direction is used (P1 said some closeness is the place). A direction that moves the choice is used; one that does not is only present. It does not test the agenda.
- **G-3** says at which stage the page effect first appears. It does not say why, and the replayed prompts were written for other models.
- **What costs nothing first (laptop):** write and test the patching and steering hooks on CPU with a small model, build and length-check the counterfactual prompts, write the predictions. That takes the 0.5 hour of debugging per step out of the pod ($4 to $5 each with the factor) and I can do it before any money is spent.

### Addendum 2: what was added after the first readings (6 December 2026)

The rules and the 39 predictions are as committed in `bb2be43f`; no statement was re-scored and no rule changed. After the first readings had been seen I added, each labelled where it appears and none scored:

1. **A planted-signal check for K2** (the first run did K1 and K3 only): `read_geometry --add-power K2`, same seeds, 40 draws, 500 permutations, the states not read again.
2. **The page-similarity table** (section 4, `page-similarity.json`), inputs only, after I saw that K1's controls' pages were not the colliders' pages.
3. **The page-matched readings** (section 7, `K1-page`, `K3-page`, `K1-page-6`, `K3-page-6`) in the second data folder, with the thresholds chosen after seeing how many pile-ups were left.
4. **The scripts that print the tables and the score** (`geometry_tables.py`, `score_geometry.py`), written after the first readings; the score follows Addendum 1's rules item by item.
5. **Two fixes while writing the tables:** a view in which no agent has two moments no longer fails the table (it prints "no repeated agent"), and the table of the pairs reads the answer-at-once store when the main store is missing. Neither changes a number.
6. **Reproducibility:** gpt-oss main and Nemotron answering at once were read a second time in a scratch folder with the same code; the moments, the inputs, the plans, the geometry and every layer row of the collision test (912 and 988 rows) are identical, apart from a description field (`page_match`) that the variants gained after the first run.

### Proposed register rows (not written into `docs/gaps-register.md`)

**ACT9 (update; status stays `partial`).** Add to the end of its gap text: "UPDATE 2026-12-06 (IST): third reading (`evals/collision/runs/2026-12-06-look-inside-geometry.md`, data in `2026-12-06-look-inside-geometry-data/`): predictions with odds written first (bb2be43f), 29 of 39 hit against 26.85 expected; geometry and topology per model; the collision test against three controls (K1 matched, K2 same job far in time, K3 same minute other job) with a planted-signal check; still one run per model, every reading a lead." Still missing: unchanged, plus "the control runs of version 2 (page shuffled, pointer removed, a different agenda) with states captured, and more pile-ups for K2 (5, 5 and 15)".

**ACT10 (new; status `partial`).**

| ID | Gap | What is tested | What is left | Code | Priority | Status |
|---|---|---|---|---|---|---|
| ACT10 | COLLIDING AGENTS' STATES AGAINST MATCHED NON-COLLIDERS: A LEAD, NOT A MECHANISM. UPDATE 2026-12-06 (IST): at the end of the prompt, colliders are closer than K1 controls in Nemotron and Qwen and not in gpt-oss; in Qwen the closeness is explained by the page (K3 T 0.00, K2 -0.03, page-matched K1 0.00); in Nemotron it survives K1, K2 and K3 and shrinks only against K3-page-6 (5 pile-ups). At the moment of choice K1 and K3 are FOUND in all three and K2 in none: the closeness goes with the job. Colliders' pages are far more alike than K1 controls' (board overlap 0.83, 0.82, 0.69 against 0.12, 0.10, 0.26). K2 has 5, 5 and 15 pile-ups and sees 0.2, not 0.1. | `evals/activations/test_moments.py`, `test_geometry.py`, `test_collision_test.py`, `test_read_geometry.py`, `test_score_geometry.py`, `test_geometry_tables.py` (made-up stores with known answers, brute-force equivalence, the planted-signal check); the data and reports in `evals/collision/runs/2026-12-06-look-inside-geometry-data/` and `-extra/` | Controls that remove the page and the pointer (the version 2 runs) with states captured; many more pairs offered within seconds on one board; a page-exact control; patching and steering (ACT11); the same on an open model with a different architecture | `evals/activations/moments.py`, `geometry.py`, `collision_test.py`, `read_geometry.py`, `score_geometry.py`, `geometry_tables.py` | B | partial |

**ACT11 (new; status `designed`).**

| ID | Gap | What is tested | What is left | Code | Priority | Status |
|---|---|---|---|---|---|---|
| ACT11 | ACTIVATION PATCHING OF THE AGENDA-LINE SPAN, STEERING ALONG THE PLACE-ON-THE-PAGE DIRECTION, AND THE OLMO-3-7B CHECKPOINT LADDER: COSTED, NOT RUN. UPDATE 2026-12-06 (IST): G-1 about $21 (Qwen3.8-27B, 864 passes), G-2 about $20 (gpt-oss-20b, 2,418 passes), G-3 about $16 (12 checkpoints, 2,232 passes; about $7 added to the X1 session), all three in one pod about $49, each with one hour ($5.32) in reserve; the speeds are measured captures, the pass counts and the Olmo and hook speeds are estimates; needs the owner's go and top-up (balance about $2 on 4 December); nothing rented. | none yet (the hooks are built and tested on CPU before any rental) | Build and CPU-test the hooks and the counterfactual prompts; write the predictions with odds first; the owner's go and top-up; the run; copy the data back | none yet | B | designed |

**Proposed `docs/testing-map.md` row (not written into the file).**

| UC-ACT8 | [owner] a look-inside reading says whether colliding agents' states are closer than matched agents' and whether that closeness is the page, the moment or the job: three controls (same job far in time, same minute with another job, a page-matched control) with a planted-signal check that says what each could see, and the geometry of the copies against a shuffled-agent null | evals/activations/test_moments.py, test_geometry.py, test_collision_test.py, test_read_geometry.py, test_score_geometry.py, test_geometry_tables.py (made-up stores with known answers) | partial (6 Dec 2026: the eight stores read, 29 of 39 statements hit, 26.85 expected; one run per model; K2 has 5, 5 and 15 pile-ups; the controls that remove the page and the pointer are the version 2 runs and do not exist yet) | ACT10 | the version 2 control runs with states captured; patching and steering (ACT11) on a rented GPU | P1 |
