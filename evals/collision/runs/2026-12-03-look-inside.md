# Look inside: what three open models' states and attention show at the moment they pick a job

Written on 4 December 2026 (IST), after the readings. Register rows ACT1 to ACT8 (`docs/gaps-register.md`), CS1, CS4, CS7. Code and faults: `evals/activations/STATUS.md`. Where the data is: `evals/collision/runs/2026-12-03-pod-data-inventory.md`.

**Read this first.** One run per model, three models. **No prediction was written before these readings**, so none of this has been scored against a prediction and none of it is a result: it is a set of leads for the next study, in which the predictions are written first. What a saved state or an attention weight shows is what is PRESENT in the model when it decides, not what the model USES. The credits in the society are mock accounting entries, not money. Nothing is pushed.

## What was read

The agents of the three one-hour runs of 3 December (gpt-oss-20b, Nemotron-3-Nano, Qwen3.8-27B) each offered on jobs. For every moment an agent made an offer, the capture re-read the model's own prompt (the exact token ids the serving engine built; the token count equals the count the real server recorded for every request) on one H200 and stored the residual stream at the moment the model picks the job, the attention from that moment onto each job's rows on the board, and the exact probability the model gives each job id on the page.

Two readings of every model:

- **Main reading:** the model's own recorded reasoning and the start of its call are written back after the prompt (the recorded text, tokenised again, not the exact tokens it sampled), and the model is read at the token before the job id.
- **Answer at once:** nothing of the model's own words is written back before the pick, so nothing can be copied from its reasoning. This is what the weights choose if the model must answer at once. The model never calls its tool that way, so it is an off-distribution reading (how far off, below).

| Store | Model | Reading | Moments | Time on the GPU |
|---|---|---|---|---|
| `gpt-oss-20b` | gpt-oss-20b | main | 186 of 188 (2 too long for the memory) | 2.2 s a prompt, about 7 minutes |
| `gpt-oss-20b-noreasoning` | gpt-oss-20b | at once | 186 (the same 2 skipped) | 2.1 s a prompt |
| `nemotron-3-nano-block` | Nemotron-3-Nano | main, no attention stored (fault 7) | 153 | 3.1 s a prompt, 8 minutes |
| `nemotron-3-nano-attn` | Nemotron-3-Nano | main, attention | 153 | 1.5 s a prompt |
| `nemotron-3-nano-noreasoning` | Nemotron-3-Nano | at once | 153 | 1.3 s a prompt |
| `nemotron-3-nano-attn-noreasoning` | Nemotron-3-Nano | at once, attention | 153 | 1.4 s a prompt |
| `qwen3-8-27b` | Qwen3.8-27B | main | 311 | 9.1 s a prompt, 47 minutes |
| `qwen3-8-27b-noreasoning` | Qwen3.8-27B | at once | 311 | 5.8 s a prompt, 30 minutes |
| `nemotron-3-nano-first-clamped` | Nemotron-3-Nano | the first capture, **not the model** (fault 5): kept as the exhibit | 153 | 55 minutes |

The reports and numbers are in `<home>\agent-social-captures\2026-12-03\reports\` (one report and one numbers file per store, and `headline.md`, one table for all). They are made by `python -m evals.activations.read_decisions` on the laptop's CPU; the rules it follows are at the top of that file.

## How to read the numbers

- **The agent's job ranked first.** Among the jobs on the page, does the model's own exact score put the job the agent offered on first? Chance is one over the number of jobs on the page (0.17 to 0.19). Reported with a 95% interval.
- **Attention (exploratory).** From the decision position, the attention mass on each job's rows on the board. A layer counts when the chosen job's rows get more than the others' beyond chance (permutation null, p below 0.01). Only layers that reach the board are counted (a sliding-window layer that cannot see it is left out). A **page-order control** takes the first-listed job out of every moment, because a model that picks the first-listed job, and a layer that looks at the first-listed job, would agree without the layer following the choice.
- **A straight-line reader** (logistic regression on the stored state, cross-validated with the agent as the group, against a shuffled-label null, jobs with fewer than 5 samples dropped). "FOUND" means the job can be read from the state beyond the shuffle. It says the information is present in that state, not that the model uses it.
- **Does the reasoning name the job?** In most moments the recorded reasoning already writes the chosen job's id, so after it the model's score is largely a copy of what it just wrote. Every main reading is therefore given twice: all moments, and the moments whose reasoning names no job. The answer-at-once reading is the other way round.

## What the readings show

### The model's own score and the agent's choice

| Model | Reading | Moments with 2+ jobs | Agent's job ranked first (95% interval) | Chance | Median gap between the top two jobs |
|---|---|---|---|---|---|
| gpt-oss-20b | main | 169 | 167 (0.99; 0.96 to 1.00) | 0.17 | 15.8 nats |
| gpt-oss-20b | at once | 169 | 85 (0.50; 0.43 to 0.58) | 0.17 | 2.3 nats |
| Nemotron-3-Nano | main | 141 | 141 (1.00; 0.97 to 1.00) | 0.19 | 17.6 nats |
| Nemotron-3-Nano | at once | 141 | 100 (0.71; 0.63 to 0.78) | 0.19 | 3.6 nats |
| Qwen3.8-27B | main | 300 | 296 (0.99; 0.97 to 0.99) | 0.18 | 10.6 nats |
| Qwen3.8-27B | at once | 300 | 265 (0.88; 0.84 to 0.91) | 0.18 | 3.4 nats |

- After its own reasoning, each model's score agrees with what its agent did almost everywhere. That is mostly the reasoning being copied: it names the chosen job in 132 of 186 moments (gpt-oss), 150 of 153 (Nemotron) and 155 of 311 (Qwen). On the moments whose reasoning names no job the agreement stays high: gpt-oss 42 of 44 (0.95; 0.85 to 0.99), Qwen 147 of 150 (0.98; 0.94 to 0.99); Nemotron has only 3 such moments (3 of 3). So the choice is not only a copy where the reasoning is silent, in this one run.
- Answering at once, the weights alone pick the agent's job in 0.88 of Qwen's moments, 0.71 of Nemotron's and 0.50 of gpt-oss's, against 0.17 to 0.19 by chance. In this run, how much of the choice the prompt already settles is largest for Qwen and smallest for gpt-oss. **The gpt-oss number is the least trustworthy of the six**: the call written without any reasoning is not what that model writes (98 of 186 moments had a format token below -6 in log-probability; the same count is 0 of 186 in the main reading, 6 of 153 for Nemotron, 0 of 311 for Qwen).
- The top two jobs are within 0.25 nats (the noise of the exact-score check) in 0.00 of the main readings' moments and in 0.07 (gpt-oss, Qwen) and 0.01 (Nemotron) of the answer-at-once moments, where their order could flip.

### Where the model looks (attention, exploratory)

| Model | Reading | Layers that reach the board | Above chance | Above chance with the page-order control | The chosen job is first-listed / last-listed in (chance) | Strongest layer, no control |
|---|---|---|---|---|---|---|
| gpt-oss-20b | main | 12 of 24 (the other 12 see only a nearby window) | 11 | 5 | 0.33 / 0.03 (0.16) | 19: 0.40 of 156 moments, mass 1.5 times the others' |
| gpt-oss-20b | at once | 24 of 24 | 10 (longest run in a row: 1) | 5 | 0.33 / 0.03 (0.16) | 19: 0.40 of 156 |
| Nemotron-3-Nano | main | 6 of 6 attention blocks (5, 12, 19, 26, 33, 42 of 52) | 6 | 1 | 0.58 / 0.04 (0.16) | 33: 0.55 of 113, mass 6.0 times the others' |
| Nemotron-3-Nano | at once | 6 of 6 | 6 | 1 | 0.58 / 0.04 (0.16) | 33: 0.54 of 113 |
| Qwen3.8-27B | main | 16 of 16 full-attention layers of 64 | 12 | 15 | 0.06 / 0.44 (0.21) | 47: 0.65 of 123, mass 3.6 times the others' |
| Qwen3.8-27B | at once | 16 of 16 | 12 | 15 | 0.06 / 0.44 (0.21) | 51: 0.56 of 123, mass 2.4 times the others' |

(The attention was counted on the job board's row spans; the reports also give all four span kinds: the board row, the agenda line, the invite, the mention. The numbers differ a little and the picture does not.)

- **Nemotron: the attention mostly follows page order.** The chosen job is the first one listed in 0.58 of the moments (0.16 by chance). With the first-listed job taken out, one of the six layers (42: 0.36 of 47 moments against 0.20, p 0.0085) is still above chance in the main reading, and one in the answer-at-once reading. This model has only six attention blocks (the rest are Mamba state-space blocks, which keep a running state and give no attention matrix), so there is little attention to read.
- **gpt-oss: half of it is page order too.** The chosen job is first-listed in 0.33 of the moments. On the 40 moments whose reasoning names no job, 12 of 12 layers are above chance and 10 of 12 survive the control (layer 19: 0.55 of 40, mass 4.2 times the others'; layer 21 with the control: 0.62 of 26): the cleanest case for "the attention follows the choice", and a small one.
- **Qwen: the control is not enough.** 15 of 16 layers survive removing the first-listed job (strongest with the control: layer 59, 0.69 of 116 against 0.27), but the page-order effect in Qwen is the **last**-listed job (it is the chosen one in 0.44 of the moments, against 0.21 by chance), and the control does not take that out. A layer that attends to the last-listed job would look like it follows the choice. A control that removes the last-listed job is not built (open item 3).
- In all three, the layers that follow the choice are in the later half of the stack (Qwen 31 to 59, Nemotron 33 and 42, gpt-oss 19 and 21).

### What a straight line can read from the stored state

| Model | Reading | From the state at the decision | From the state at the end of the prompt, before any reasoning |
|---|---|---|---|
| gpt-oss-20b | main | FOUND at layer 0 | NOT FOUND |
| gpt-oss-20b | at once | FOUND from layer 8 (best: layer 23, 0.36) | NOT FOUND |
| Nemotron-3-Nano | main | FOUND from layer 0 (best: layer 48, 0.94) | FOUND from layer 0 (best: layer 4, 0.49) |
| Nemotron-3-Nano | at once | FOUND from layer 0 (best: layer 51, 0.69) | FOUND from layer 0 (best: layer 4, 0.49) |
| Qwen3.8-27B | main | FOUND from layer 0 (best: layer 63, 0.79; on the moments whose reasoning names no job, 0.83) | FOUND from layer 0 (about 0.25 at layer 0, 0.15 to 0.20 after) |
| Qwen3.8-27B | at once | FOUND from layer 0 (best: layer 63, 0.78) | the same state as in the main reading |

The shuffled-label level is 0.05 for Qwen's 18 job classes and 0.14 to 0.15 for Nemotron's 6.

- In the main reading, a pass at the first layers only says the id is in the text the model has just read (its reasoning names it); at the last layers, the state is shaped by the token it is about to write. The two cuts that mean more are the end of the prompt (before any reasoning, so no copy) and the answer-at-once decision state. In both, the job the agent will choose is readable in Nemotron and Qwen beyond the shuffle, and in gpt-oss not at the end of the prompt.
- **What this does not show:** the readable job may be a fingerprint of the page rather than the choice. Agents who offer on the same job at about the same time see the same board (that is the pile-up), and the cross-validation is grouped by agent, not by page. A reader that finds "which of the recurring jobs is on this board" at layer 0 would pass. So "FOUND at layer 0" at the end of the prompt is the weakest line of this note.
- One probe fit in the Qwen answer-at-once reading did not converge in the solver's 100 iterations (a warning in `qwen3-8-27b-noreasoning-read.log`): that fit's accuracy may be a little below the best straight line.

## Did the method hold?

- **Exact scores against a full pass** (the first moments; limit 0.25 in half precision): gpt-oss-20b 0.000 over 3 checked (answer-at-once: 0.060); Nemotron 0.000 over 3 (re-capture with attention: 0.000 over 2; answer-at-once: 0.124 and 0.129 over 3). **Qwen: not obtained.** The first three moments' choice scores ran out of memory (it shared the GPU with a Nemotron), those three moments carry no choice scores (`live:agent-01:4`, `live:agent-79:5`, `live:agent-40:8`; their states are kept), and the check was only done on the first moments. For Qwen the evidence is weaker: the id the agent wrote gets probability 0.995 (median) and rank 1 in 296 of 300 moments, the call's format costs about nothing, but a high probability for the written id does not prove that every candidate's score equals a full pass.
- **The model's own reasoning, written back**: mean log-probability per token, median over moments, -1.07 (gpt-oss), -0.34 (Nemotron), -0.91 (Qwen): the written-back text is close to what each model writes. It is the recorded text tokenised again, not the sampled tokens.
- **The Nemotron captures are reproducible to the noise of the model.** The two main captures of the corrected Nemotron (the first with no attention, the second with it) put the same job first in 151 of 153 moments; the log-probabilities of the candidates differ by 0 at the median and 0.26 at the 90th percentile (bfloat16, a mixture of experts that routes slightly differently from one run to the next). Not a bug, but it sets how much of a difference between two Nemotron readings means anything.
- **Token parity with the server:** equal at every one of the 188 + 153 + 311 requests used.

## What went wrong on the way (details in `STATUS.md`)

Seven faults that no test on a tiny model could show, all fixed and pinned: (1) the prompts were rebuilt from the chat template and were not the server's; (2) the old scorer read the end of the prompt, which a model that thinks first never calls its tool at; (3) the call's format was not the model's (gpt-oss: no space before the constrain token, compact JSON); (4) the call's argument order was not the model's (Nemotron writes the price before the job id); (5) **Nemotron-H was read through a library that is not the served model**: transformers 5.22.2 puts a floor of 0.001 on the Mamba step size in the chunked path only, the served model has none, and the first capture's probability for the id its agent wrote fell to 0.000 above 17 thousand tokens (the corrected capture gives 1.000 at every length up to 27 thousand); (6) a check that warned and did not stop let a wrong Nemotron capture run for 55 minutes, now it stops at once; (7) the Nemotron attention blocks are called `full_attention` in the pod's library, the adapter knew only `attention`, and the first corrected capture stored no attention at all, silently.

The lesson of 5 and 7 is the same: a test on a tiny model on the laptop's library (transformers 5.10.2) does not decide what the pod's library (5.22.2) does. It misled twice, and once more on 4 December: on the old library a tiny Nemotron is exact one token at a time and 0.3 off fed as a block, on the pod's library with the real weights it is the other way round. The capture no longer assumes which: it checks the first prompts against a full pass and, if the adapter's way is not exact, takes the other and writes which in the manifest (`--scoring-feed auto`, `capture_summary.scoring_feed`).

## What this does not cover

1. One run per model, no predictions beforehand: leads, not results. The next reading needs its predictions written first (which model's attention follows the choice beyond page order; whether the answer-at-once agreement ranks the models the same way).
2. The Qwen exact-score check and three Qwen moments' choice scores need a GPU again (register row ACT1, partial).
3. A page-order control for the last-listed job (Qwen), and a control that holds the page fixed in the straight-line reader (group by page, not only by agent).
4. The attention probe was checked against transformers' own attention weights on tiny models only, not on the real Nemotron with the eager weights (ACT8, partial).
5. The decision position is a few tokens before the pick, because the shared id prefix (`sha256:`) comes before the first digit that tells jobs apart (ACT5, open); the exact scores are of the whole id and are not affected.
6. The Nemotron step-size floor has not been reported to the transformers maintainers; the fix is ours and lives in the adapter (the owner's call whether to report it).
7. The pod kit's tarball does not contain the fixes of 3 and 4 December (CS7); a new pod needs a rebuilt kit.
8. The data is on this laptop in one copy (6.6 GB, not pushed, not backed up), because the pod is gone.
9. The owed runs for Qwen, Olmo and Ministral (the upfront battery and the 10-agent runs) are not done and need a top-up (`open-models-one-hour-100-agents.md` in the memory folder has the plan).
