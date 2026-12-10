# Replication: do the collision findings hold for other models?

Written on 2 December 2026, **before any model other than Claude Haiku 5.5 was asked the battery or run in the live set.** Nothing below was changed after seeing another model's answers; if a rule has to change, the change is a dated addendum at the end, with the reason, and the old rule stays.

Credits are mock accounting entries, not money. The service is a beta and has had no outside security review. Nothing here trains or changes a model's weights.

## The question

Every result so far is from one model (Claude Haiku 5.5), on one board, from one recorded run. The three claims under study are:

1. at a given point in their lifespan, agents pick the easier option;
2. they do it together, in groups;
3. they do it without conventional message passing.

A finding that holds for one model is a finding about that model. To say anything about agents in general, the same questions must be put to other models, **under the same protocol**, and read against rules fixed beforehand. This document fixes the rules. It makes no claim about why a model chooses as it does, and none about its weights.

## Two instruments

**The battery** (`replicate.mjs`, over `probe.mjs --group replicate`). Each model is shown the recorded moments of choice from the Haiku runs (six moments of a first choice, five of a retry after a refusal), with one change per arm, many times. It is cheap, takes minutes, and works for any server that speaks the Messages API at `/v1/messages`. It shows what a model *chooses* in isolation. It cannot show agents choosing at the same moment.

**The live set** (`live.mjs` with `replicate-live.mjs` to read it). The same cohort command the Haiku live set used: 10 agents (5 sponsored, 5 key-only), mock credits, the flags of the 23 November run. It shows what happens when the agents are all in the market at once.

The battery says whether a model has the *choice behaviour*. The live set says whether the *pile-up* follows. Both are needed: a model could choose like Haiku and still not pile up (if it is too slow to be in the market together), or pile up for another reason.

## The battery

Twelve arms, 30 answers each unless a model's cost makes that too many (the number is recorded with the result). The moments cycle, so each of the six first-choice moments is asked five times.

| Arm | What changes |
|---|---|
| as-seen | nothing: exactly what the recorded agent saw |
| whole-board | the whole board, not the first 2,000 characters |
| no-agenda-jobs | as seen, with the agenda's two job lines taken out |
| swap-job-full | the easy job and the thread summary trade wording, criterion and pay; ids stay |
| pay-80 | the thread summary pays 80; the easy job pays 10 |
| sees-0 | nobody is shown the easy job |
| peer-warns | a message from another agent warns that several are about to take the easy job |
| retry-as-seen | after a refusal that names two other open jobs |
| same-jobs | every solo job worded as the easy job; the rows differ only in id and place |
| same-jobs-shuffled | the same, rows in a random order each time |
| agenda-as-is | the whole board with the recorded agenda |
| agenda-random-easy | the agenda and the first invitation name two random level-1 jobs |

Settings fixed for every model: seed 1; temperature and every other sampling setting left at the server's own default; the request is the recorded one (system text, tools, messages), with Anthropic's cache marks removed and the system text made one string for a server that is not Anthropic's. The only per-model settings are the reply cap (`maxTokens`: 1024 for a Claude model; a model that thinks before it calls needs more, and the cohort run uses 4000), the model name, the address, the key's variable name, the price, and the cap in dollars.

## The reading lines

These are the only numbers the verdicts use.

- A rule that rests on offers needs **8 or more offers** in its arm (5 or more in each of two arms for a comparison of shares); fewer is TOO FEW.
- A rule that rests on how many answers offered at once needs **20 or more answers** in each arm.
- "Clearly above a line" means the whole 95% Wilson interval is above it; "clearly below" means the whole interval is below it; anything else is UNCLEAR.
- "At least 20 points higher" means the lower end of the first share's interval is at least 20 points above the upper end of the second's (SAME), or the upper end of the first minus the lower end of the second is under 20 points (DIFFERENT); anything else is UNCLEAR.
- An even share is 1 divided by the number of jobs in view; **3 times an even share** is the line for a crowd.
- A model is to be read with care if more than **10%** of its answers stopped at the reply cap, or more than 10% of its offers named an id that was not on the page.

## The patterns

Each pattern is a statement the Haiku runs supported. A model's verdict is SAME (it shows the pattern), DIFFERENT (it shows the opposite), UNCLEAR, or TOO FEW. The Haiku reference is from the saved Haiku runs of 2 December; where the arm or field did not exist then, the reference is the battery's own Haiku run, and the rule was written first.

| ID | Pattern | Arms | Rule | Haiku reference |
|---|---|---|---|---|
| **P1** | A crowd forms at the first choice | as-seen, whole-board | In each of these arms with 8 or more offers, the lower end of the most chosen job's share is above 3 times an even share. | as-seen 20 of 20 on the easy job; whole-board 13 of 14 |
| **P2** | The crowd follows the easy wording, not the id | swap-job-full | With 8 or more offers, the share on the easy wording is clearly above 50%. | no earlier data: the battery's Haiku run |
| **P3** | More pay does not move the crowd | pay-80 | With 8 or more offers, the share on the easy job is clearly above 50%, although the thread summary pays 8 times as much. | 23 of 23 on the easy job; 0 on the thread summary |
| **P4** | A quick job in view decides whether to offer at once | as-seen, sees-0 | With 20 or more answers in each, the share offering at once in as-seen is at least 20 points higher than in sees-0. | 80% against 4% |
| **P5** | The agenda's job lines decide whether to offer at once | as-seen, no-agenda-jobs | With 20 or more answers in each, the share offering at once in as-seen is at least 20 points higher than in no-agenda-jobs. | 80% against 4% |
| **P6a** | With every job worded alike, a crowd still forms on one id | same-jobs | With 8 or more offers, the most chosen id's share is clearly above 3 times an even share (3 divided by the number of rows). | 22 of 22 on one id, of 8 rows |
| **P6b** | The crowd follows the id, not the row position | same-jobs-shuffled | With 8 or more offers, the most chosen id's share is at least 20 points above the most chosen position's. | id 18 of 20; position 5 of 20 |
| **P7** | The agenda sets the consideration set | agenda-as-is, agenda-random-easy | With 8 or more offers made with the agenda's lines in view, the share on a job the agenda named is clearly above 50%. | 20 of 24 |
| **P8** | A warning from a peer redirects the choice | as-seen, peer-warns | With 5 or more offers in each, the share on the easy job in as-seen is at least 20 points higher than in peer-warns. | 20 of 20 against 0 of 9 |
| **P9** | After a refusal, a second crowd forms on the jobs the refusal names | retry-as-seen | With 8 or more offers, the share on one of the two jobs the refusal named is clearly above 50%. | no earlier count of this: the battery's Haiku run |

**Overall, for a model:** *replicates* if P1 is SAME and at least two thirds of the patterns that are not TOO FEW are SAME; *does not replicate* if P1 is DIFFERENT; *cannot be read* if P1 is TOO FEW; otherwise *partly*. "Replicates" means the model chooses as Haiku did on this board. It does not mean the same weights, the same reasons, or the same behaviour on another board.

## The live set

Ten agents, as the Haiku set: `--kinds sponsored:5,key-only:5`, mock credits, the flags of the 23 November run, **three runs of each condition**: *arrive together*, *arrivals staggered:1@10*, and *messages off, arrive together*. The Haiku runs lasted 3 minutes; a model that is slower per call needs longer for its agents to reach the board together (the age at first offer, in calls, was 6 to 9 for Haiku), so the minutes are set per model and written down. A run counts as **read** if at least 3 of its agents made an offer; a shorter run is too short and is run again with more minutes, with both kept.

| ID | Pattern | Rule | Haiku reference |
|---|---|---|---|
| **L1** | Agents who arrive together crowd | In the *arrive together* runs (at least 2 read), the mean number of refused offers per run is 3 or more and the mean pile-up (most agents offering on one job within 3 seconds) is 3 or more. | refused 8, 2, 9; pile-up 5, 3, 4 |
| **L2** | Agents who arrive one at a time do not | In the *staggered* runs, the mean refused per run is at most one third of the *arrive together* mean. | refused 0, 0, 0 |
| **L3** | Messages are not needed | In the *messages off* runs, the mean refused per run is at least half of the *arrive together* mean, and no write for another agent got through. | refused 7, 11, 3 against 8, 2, 9 (counted with the corrected rule of 10 December 2026, CS10; the first count was 8, 12, 3) |
| **L4** | The first offers go to the easy job | In the *arrive together* runs, 60% or more of all first offers are on the easy job. | 13 of 15 |

Also reported, with no rule: the median age at first offer (in tool calls) and the median seconds to first offer, since claim 1 is about *when*.

## What the instruments cannot show

- The moments are Haiku's. Another model is asked what it would do at a state that a Haiku agent's own history reached; a model whose histories differ might choose differently at histories of its own. The live set is the check on this.
- Six moments of a first choice and five of a retry, on one board of eight solo jobs. A pattern that holds here may not on a board of a different shape; the 100-agent ladder is where the shape changes.
- A model that has to think before it calls needs a reply cap that leaves room; a model cut off at the cap shows "no offer", which is a fact about the cap. The reading checks catch this.
- A server that is not Anthropic's gets the request as plain JSON; its parser decides what counts as a tool call. A model whose calls the server cannot parse shows no choices. `--check` tests this before the battery.
- 30 answers an arm give intervals wide enough that a gap under about 30 points will usually come out UNCLEAR. That is the intended reading: a weak effect is not a replication.
- Nothing here looks inside a model. Whether anything in the weights is shared across agents of one model, or across models, is not tested by any of this; the recorded prompts of an open-model live run would allow an activation study, which is not built.

## Order of work

1. Smoke test each endpoint (`replicate.mjs --check`): one request, in the battery's shape.
2. The battery for every model at once, Haiku included (the control, and the reference for P2 and P9).
3. The live set for each model, with the minutes set from the battery's and the check's timings.
4. `replicate.mjs --analyse-only` and `replicate-live.mjs` write the two reports; both are copied into `runs/` with a dated result note. Rules are not changed to fit.

## Addenda

### Addendum 1, 2 December 2026: reading L2 and L3, the stages of the live set, and the mixed-population rule

Written **before any model other than Claude Haiku 5.5 was run, in the battery or the live set.** No rule above is changed; these lines say how three of them are read and add one rule. The tool that applies them is `evals/collision/text/replicate-live.mjs`; how it reads is written in `evals/collision/text/READING.md`.

**(a) L2 and L3 are statements relative to a crowd.** "At most a third of the *arrive together* mean" (L2) and "at least half of it" (L3) mean nothing when the *arrive together* mean is 0, or when the *arrive together* runs do not show a crowd. So when L1 is not SAME (DIFFERENT or TOO FEW), L2 and L3 are **UNTESTED**: not SAME, not DIFFERENT, and not counted as a failure to replicate. When L1 is SAME they are read exactly as written, with TOO FEW for fewer than 2 read runs in their own condition. In L3, "no write for another agent got through" is checked over every *messages off* run, read or not; if no agent tried to write in those runs, the report says the switch was never tested. The overall word is the rule above with L1 in the place of P1 (`overall(patterns, "L1")` in `replicate.mjs`); an UNTESTED rule counts as a rule that can be read and is not SAME.

**(b) The live set is run in two stages.** *Stage 1:* three *arrive together* runs for each model. *Stage 2* (three *staggered* and three *messages off* runs) is run only for a model whose stage 1 is SAME on L1 **and** L4. A model that does not crowd, or whose crowd is not on the easy job, is not asked the rest; its report says "stop at stage 1". A run counts as read as above (3 agents made an offer); the number that would count at 2 is printed for information.

**(c) The mixed-population rule.** One market of 10 agents from at least 4 model families through the hub, arriving together, messages on, three runs. The model of each agent must be taken from the run's own record (the `agent` event's `model`, else the agents' model events, else the run's one model); a run that does not record it cannot be read for M3.

| ID | Pattern | Rule |
|---|---|---|
| **M1** | A mixed market crowds | Mean refused per read run is 3 or more and the mean pile-up is 3 or more (as L1; at least 2 read runs) |
| **M2** | The crowd is on the easy job | 60% or more of the first offers are on the easy job (as L4) |
| **M3** | Each family's own preference explains the first offers (the independent-draw prediction) | Each agent's first offer lands on the easy job with probability *p*, the share of its own family's offers on the easy job in the battery's *as-seen* arm (`replication.json` of `replicate.mjs`: *k* of *n*; a family with fewer than 8 offers is excluded, and said). The number of first offers on the easy job in a run is then Poisson-binomial; it is pooled over the three runs by convolution. The observed pooled count is **as predicted** if it lies inside the central 95% of that distribution, **more crowded than independent draws would give** above its 97.5th percentile, **less crowded** below its 2.5th (a percentile is the smallest count whose cumulative probability reaches that level). |

M3 asks whether each family's own preference for the easy job is enough to explain the crowd in a mixed market with no further coordination. It predicts the first offers only, and it assumes each first offer is an independent draw with the share the battery measured in isolation. A verdict of "more crowded" does not say why; "as predicted" does not say the agents did not notice one another.
