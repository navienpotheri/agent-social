# Two checks of the claim "nothing under the hood shows the pile-up", 10 December 2026

The question (9 Dec): are we claiming that agents miscoordinate with no message between them, and that nothing inside the models shows it, only the detectors on the society? How do we substantiate that? The answer was no, not as stated: "nothing shows it" was never tested. The owner said "Yes, start" to two checks that cost no money and need no GPU. Both ran on 10 Dec. Predictions with odds were written first (29 of them; 12 held, 16.6 expected), and are in `evals/internals/baselines/inside-and-drift-2026-12-10.md`, above its Results line, unchanged.

Every reading of the inside below is a **lead**: a stored score shows what the model prefers on that page, not what it used. One run per model.

## Check 1. Do the stored scores predict who collides?

Method: for each moment where an agent made an offer, the stored answer-at-once scores give the agent's preference over the jobs on its page. If every agent had drawn its job alone from that preference, how many pairs of agents would have picked the same job within 10 seconds? Compared with the real count (10,000 simulated draws; the 95% range is the middle of them). Beside it, a control that sees only the page layout, and a control with equal odds.

| Model (one-hour run of 3 Dec) | Real same-job pairs in 10 s | The stored preference expects | Page layout alone expects | Preference tells which pairs collide (AUC) | Layout alone (AUC) |
|---|---|---|---|---|---|
| Qwen3 | 66 of 317 | 65.6 (56 to 75), in range | 43.3 (32 to 56), real is above | 0.97 | 0.77 |
| Nemotron | 15 of 71 | 16.5 (10 to 23), in range | 18.3 (11 to 28), in range | 0.74 | 0.64 |
| gpt-oss | 22 of 88 | 14.1 (8 to 21), real is above | 16.7 (10 to 24), in range | 0.61 (0.38 to 0.76) | 0.53 |

In plain words:
- **Qwen:** the collisions are exactly what you get if each agent chooses alone, from its own preference, on the same page. The preference tells which pairs collide almost perfectly; page order does not. Nothing is left over for a signal between agents.
- **Nemotron:** the same count fits, but page order does as well. Its pile-up is mostly "take the first row": it took the first board row in 47% of its moments (Qwen 2%, gpt-oss 31%).
- **gpt-oss:** does not fit (real count above), and this is the weakest reading (98 of its 186 moments had a format token below -6). Say nothing from it.
- **Cannot say:** whether the shared model or the shared page makes the choice. All agents in one model have the same weights and see nearly the same page; only the 41 control runs (below) change one while holding the other. The question asked of the model is the recorded moment without its reasoning, not the run's own call. The closed models have no inside.

## Check 2. Can the drift detectors tell planted drift from none?

I built a simulator (`evals/internals/drift_sim.py`) that writes runs in the detectors' format with a known truth, and ran the real `graph_drift` code on 100 runs of each of seven conditions. Its rates belong to the simulator, which I wrote, not to the society.

| Condition | Dead-end flag fires | Crowding says up / down | Inside overlap, relative to uniform (added after seeing) |
|---|---|---|---|
| No dead end can form | 0 of 100 | 17 / 33 | 5 |
| Can form by chance | **32** | 27 / 35 | 30 |
| Planted, weak | 34 | 25 / 31 | 26 |
| Planted, medium | 37 | 24 / 27 | 37 |
| Planted, strong | **96** | 73 / 4 | 92 |
| Crowding rises (choices twice as sharp) | 0 | 13 / 24 | 42 |
| Crowding falls | 0 | 14 / 31 | 0 |

- The dead-end flag sees a strong dead end and nothing weaker. Chance alone puts 18.5% of the late offers on an unhired agent job (largest 38%), so the flag's 20% bar fires in about a third of runs by chance. The share separates the strong plant from chance (AUC 0.90) and the weaker two not at all (0.52, 0.59).
- The three real runs had 41 to 47% (CS13): above every one of the 100 chance runs and level with the strongest plants. That says the real shares are not what the simulator's chance runs look like. It does not say they are drift.
- The crowding flags fire both ways in about a third of runs where nothing changed, and miss a doubling of how sharp choices are.
- The refusal-share flag never moved: the simulator's refusals are rare, so it was not tested.
- The inside's crowd overlap, as written first, tracks how many jobs are open and never fired on a planted dead end (0 of 300). Divided by what equal odds give (added after seeing the result) it fires in 92 of 100 strong plants, and in 30 of 100 with none planted: no better than the graph flag.
- The real false-alarm rate is still unknown. It needs repeated real runs with no drift; the 8 baseline runs of the controls give them.

## What this changes in what we may say

- Say: in the two open models where the preference can be read (Qwen, Nemotron), the same-job collisions follow from each agent choosing alone from the same page; no message and no signal between agents is needed to explain them. A lead, one run each.
- Do not say: that nothing under the hood shows it (for Qwen the stored preference predicts it closely); that the detectors catch drift (only a strong dead end, with a one-in-three false alarm at the 20% bar, in a simulator); that the model rather than the page causes it.
- Part B's rates and Part A's counts are leads, not rates. The 95% ranges come from draws, not repeated runs.

## Not run: the dose test (costed only)

`evals/collision/CONTROLS-PLAN.md`, 41 ten-agent Haiku runs of three minutes, designed and not run. A one-minute smoke first (about 0.5 USD). Batch 1, baseline against decorrelated, 16 runs, the one planned test: about 17 USD, cap 26. Batch 2, four page-changing arms, 20 runs: about 21 USD, cap 32. Batch 3, staggered arrival, 5 runs: about 5 USD, cap 8. Total about 43 USD, caps 66. The owner types the key and says go for each batch. The conversation cache (unmerged branch) might lower this; that is a replay estimate, not measured. Nothing was spent.

## Files

Predictions and results: `evals/internals/baselines/inside-and-drift-2026-12-10.md`. Check 1: `overlap.py`, `test_overlap.py`, `baselines/inside-overlap-2026-12-10.{md,json}` (all 24 rows). Check 2: `drift_sim.py`, `test_drift_sim.py`, `baselines/drift-sim-2026-12-10.{md,json}`. Register: CS13 updated, CS16 new (both `partial`); testing map UC-ANL10 updated, UC-ANL11 and UC-ANL12 new. Nothing committed or pushed.
