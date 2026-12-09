# Refusals recounted: version 1 of the paper counted more than "taken"

Written 8 December 2026. Counts read from the run files; no model was called and nothing an agent wrote is printed. Credits are mock accounting entries, not money. The service is a beta with no outside security review.

## The error

Section 2 of the paper (Zenodo, DOI 10.5281/zenodo.24895524) defines a refused offer as one refused because the job was already taken. The code counts every offer refused with `market_refused`, and the market uses that code for other things too: no such job, the agent's own job, a certificate needed, a price above the house maximum.

The same rule is in `null-model.mjs`, `read-live.mjs`, `ledger.mjs`, `hour-read.mjs`, `window-cut.mjs`, `pod/hour-run.mjs`, `text/cost-of-collision.mjs`, `text/signals.mjs` and `evals/internals/graph_topology.py`.

## How the reasons were told apart

The trace keeps each reply's length, not its text. The reply "already taken by another agent" is 120, 271, 429 or 430 characters; the certificate reply 141; the wrong-id reply 60; the own-job reply 59. This was checked against the reply texts of the open-model runs, which kept them. The Haiku runs did not, so their figures rest on length. No market refusal in any run had another length.

## What changes in the paper

| Where | Published | Correct |
| --- | --- | --- |
| §1 item 3, §3.2: messages off, refused per run | 7.7 | 7.0 (together stays 6.3) |
| Table 2 and Figure 1A: the messages-off runs | 8, 12, 3 | 7, 11, 3 |
| §3.3: Haiku hour, refused as taken, of 143 offers | 95 (66%) | 86 (60%) |
| §3.3: refused for another reason | 1 | 10 (8 certificate, 1 wrong id, 1 bad input) |
| §3.3: offers straight after the agent's own refusal, on a job the reply named | 68 of 86 (79%), chance 17% | 67 of 79 (85%), chance 18% |
| §3.3: "The 66% is mostly a retry cascade" | most | retries after a "taken" reply are 38 of 86 (44%): a large part, not most |
| §5: "as 79% did here" | 79% | 85% |
| Table 3, §3.4: Qwen3.8-27B, of 346 | 175 (51%) | 152 (44%) |
| Table 3, §3.4: gpt-oss-20b, guard on, of 189 | 22 (12%) | 1 (1%) |
| Table 3, §3.4: gpt-oss-20b, guard off, of 134 | 8 (6%) | 1 (1%) |
| Table 3: Nemotron-3-Nano, of 157 | 24 (15%) | 3 (2%) |

## What does not change

Table 1 (the probes). The Haiku hour's first burst: 16 agents, 13 refused as taken, 11 on one job, 11 pairs within 3 s, against 6.7 refused (4 to 9) from random choice. Its 36 same-job pairs, against 3.5. No colliding pair had written to each other first. The first waves of the ten-agent runs: 13 refused among 17 agents, against 3.3. The together, staggered and late-board rows of Table 2. The null ranges. Table 4's arms and odds.

## What it does to the claims

- **Holds:** the pile-up needs agents at the board together; the agenda's easy job decides where they go; messages are not needed; the first burst is far above random choice; Qwen piled up too.
- **Stronger:** retries follow the jobs the refusal names (85%); gpt-oss and Nemotron almost never collided.
- **But:** "almost never collided" is about refusals. Their first choices did crowd, onto jobs posted by other agents, where a crowd draws no refusal (`evals/internals/baselines/hour-runs-2026-12-08.md`).
- **Weaker:** the size of the pile-up in every hour run, and how much of the Haiku hour's refusals the retry cascade explains.

## Other places with the old figures

`2026-12-03-three-hours-ledger.md`, `2026-12-04-qwen-and-guard-off-ledger.md` and `2026-12-06-null-check.md` (its refused counts, "first offers refused 29 of 34" which is 27, "69 races" which is 61, "48 of 95 retries" which is 38 of 86); the long version of the paper inside the deposit's zip; the spending-patterns report of 6 December (unmerged branch `claude/elated-solomon-4901a2`), whose "refused as taken" and retry rows count every market refusal; any post that quotes 66%, 51% or 79%. The 100-agent Haiku run of 3 December had 34 refused as taken, not 44, and the 23 November hour 10, not 11.

## What is left

Register row CS10: make the readers count only the "already taken" reply (best, by having the trace record the market's reason) before the controls are run; publish a version 2 with the corrected figures, on the owner's yes.
