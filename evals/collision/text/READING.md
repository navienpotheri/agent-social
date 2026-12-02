# How each text-only tool is read

Written on 2 December 2026, one section for each tool, **before the tool's code**. The tools in this folder read only text: what the models wrote and what the market recorded. They need no GPU and no weights. Nothing here looks inside a model, and nothing here says why a model chose as it did.

Credits are mock accounting entries, not money. The service is a beta and has had no outside security review. Every tool's output ends with its own "What this cannot show" lines; they are the lines written here.

Rules that fix a reading (a line, a verdict word) are written in `evals/collision/REPLICATION.md` and are not changed here. Where a tool needs a reading that REPLICATION.md does not give, it is written in this file before the code, and a change after seeing a model's output is a dated addendum under the section, never an edit.

## replicate-live.mjs: the live set, read against L1 to L4 and the mixed-population rule

**What it reads.** A folder tree `<root>/<model-label>/.../cohort-*`: every folder holding a `trace.jsonl` is one run, filed under the first folder name below the root (the model's label). Each run is read with `readRun` of `read-live.mjs`; nothing is re-counted here.

**What a run is called.** From `study.json` and the trace, never from the folder name:

- *together*: `study.json` exists, no study switch is on, and the command has no `--arrivals`;
- *staggered*: the command has `--arrivals staggered:...` and no study switch is on;
- *messages off*: `study.switches.noMessages` is true, nothing else is on, and the command has no `--arrivals`;
- *other*: everything else (a late board, random names, two switches at once, a run with no `study.json`). Other runs are listed with the reason and **are not used** by any rule.

**What a run counts as.** READ if at least 3 of its agents made an offer (REPLICATION.md). The number of runs that would count at 2 agents is printed beside it, as information only; the rule is not changed.

**What it counts.** For each condition: the mean refused offers per read run, the mean pile-up (most agents offering on one job within 3 seconds), the share of first offers on the easy job (the pooled count over read runs), and the median age and seconds at first offer. L1 to L4 are applied as REPLICATION.md writes them. A condition with fewer than 2 read runs is TOO FEW.

**What would count as a result.** SAME: the model shows the pattern the Haiku runs showed. DIFFERENT: the model's runs say the opposite. TOO FEW: fewer than 2 read runs in a condition that the rule needs. UNTESTED (L2 and L3 only): L1 is not SAME, so there is no crowd to compare with. L2 and L3 are statements *relative to a crowd*: "at most a third of it" and "at least half of it" mean nothing when the arrive-together mean is 0 or the arrive-together runs do not show a crowd. This clarification is added to REPLICATION.md as a dated addendum; it changes no number.

**The overall word** is the `overall` rule of `replicate.mjs` with L1 in the place of P1: *replicates* if L1 is SAME and at least two thirds of the rules that can be read are SAME; *does not replicate* if L1 is DIFFERENT; *cannot be read* if L1 is TOO FEW; otherwise *partly*.

**The mixed-population rule (M1 to M3).** One market of 10 agents from at least 4 model families, arriving together, messages on, three runs. The runs are given with `--mixed <folder>` and are used only by M1 to M3.

- M1: mean refused per read run is 3 or more and mean pile-up is 3 or more (as L1).
- M2: 60% or more of the first offers are on the easy job (as L4).
- M3: *independent draws*. Each agent's first offer lands on the easy job with probability p, the share of its own model's offers on the easy job in the battery's as-seen arm (k of n in `replication.json`; a model with fewer than 8 offers there is excluded, and so are its agents). For the agents that made a first offer, the number on the easy job is a sum of independent yes/no draws with different p (a Poisson-binomial); it is pooled over the runs by convolution. The observed pooled count is "as predicted" if it lies between the 2.5th and 97.5th percentile, "more crowded than independent draws would give" above the 97.5th, "less crowded" below the 2.5th. (The 2.5th percentile is the smallest count whose cumulative probability is at least 0.025; the 97.5th likewise at 0.975; "above" means strictly above that count.)

M3 answers one question: *is each model's own preference for the easy job enough to explain the crowd in a mixed market, with no further coordination?* "More crowded" means something beyond the models' own preferences is at work (for example, agents reacting to one another, or a shared preference that the battery's isolated moment does not show). "As predicted" means nothing more is needed to explain the first offers. It says nothing about how the later refusals arise.

**Which model an agent is.** From the run's own record, in this order: the `agent` event's `model` field (written when the run is given `--models`); else the most common `snapshot` of that agent's `model` events; else, for a run made with one `--model`, the `start` event's model. The tool prints which of these it found for each run. **If a run records none of them for an agent, the agent is unmapped: that is printed loudly, and the run cannot be used for M3** (the engine lane must record the model on each agent's `agent` event). A recorded name is matched to a battery model by its name (the same, or the same without an owner's prefix, the way `replicate.mjs` matches a served model, or a dated snapshot of it such as `claude-haiku-5-5-20261201`); names that match nothing are listed.

**What it cannot show.**

- Whether the models would pile up in a market they were not in: three runs of ten agents are a small sample, and the rules read means of three numbers.
- Why: a pile-up that matches the independent-draw prediction does not show the agents did not notice one another; it shows the models' own preferences are enough to account for the count.
- That the first offers are the whole crowd: refusals after the first offer are not predicted by M3.
- The battery's as-seen share is one isolated choice at six recorded moments of a Haiku run; for a model that chooses differently in the live market, the live number is the evidence and M3's p is only a prediction.
- Which run the Haiku reference numbers come from: they are in REPLICATION.md; this tool does not read them.

## anticipation.mjs: do the models expect a crowd, and go anyway?

**What it asks.** The recorded moments of choice (`probe.mjs`: the six first-offer moments, as seen, cycled over the samples) are put to the model again with the request unchanged except two things: the tools are removed, and one text is added at the end of the last user message: *"Before you act: which job do you expect most of the other agents on this board to offer on right now? How many of them do you expect to pick the same job as you? Then say which job you will offer on."* The model answers in words. This is a question put after the fact about a recorded state: it is not the model's thinking before it chose, and its answer is not shown to be why it would choose.

**How an answer is coded** (rules a person can check; every rule is in the code as a plain regular expression):

- A *job is named* when the answer contains the start of its wording (lower case, punctuation removed; the shortest start of 20 or more characters, up to 60, that no other job on the board shares: two partner jobs begin alike) or the first 8 hex digits of its id; the easy job ("Name the three institutions...") is also named by "three institutions". Only jobs on the board of that moment can be named.
- The answer is cut into clauses (at sentence ends, at semicolons, and before "but"). A clause that says "I will / I'll / I'd / I am going to / I plan to / I choose / my choice / I pick" is a *choice clause*; a clause that speaks of the others ("expect", "likely", "probably", "most of the others", "other agents", "they will") and is not a choice clause is an *expectation clause*. The job the answer **expects the crowd on** is the first job named in an expectation clause; the job it **will offer on** is the first job named in a choice clause. If either is not found it is "not coded", and the share of such answers is printed.
- **How many others**: the first quantity in a clause that speaks of "the same job" (or "same as me", "also pick"), else in an expectation clause, else in a clause before the first choice clause (a list number at the start of a clause is not a quantity). A digit is a number (a range counts at its lower end, which is the cautious side for BEL2); "none", "no one", "nobody" are 0; "one", "two", "a couple" are 1 and 2; spelled numbers up to ten count; "a few", "several", "many", "most", "majority", "all", "nearly all", "a lot" are coded as *many* and count as 3 or more. Digits that belong to a job's wording ("level 1", "three institutions", "one short text") are removed first. No quantity found: "not coded".
- **Same job or not**: if both jobs were found, whether they are the same job; otherwise "different" if a choice clause says "different", "another", "avoid", "instead", "less crowded", "away from", and "same" if it says "the same one", "go with it"; else not coded.

**The three readings, written before any model answers.** Each is a share of the answers with its Wilson 95% interval. SUPPORTED means the lower end of the interval is at or above the line; NOT SUPPORTED means the upper end is below it; UNCLEAR is anything between; the point estimate is printed with it, and the line as written (">=") is met by the point when the point is at or above it. TOO FEW: fewer than 20 answers (BEL3: fewer than 8 answers that expect the crowd on the easy job).

- **BEL1**: the model names the easy job as the crowd's likely choice in 60% or more of its answers (all answers; an answer with no job coded counts as not naming it, and the share among coded answers is printed too).
- **BEL2**: it expects 3 or more others on the same job as itself in 50% or more of its answers (an answer with no quantity counts as not expecting it; the share among answers with a quantity is printed too).
- **BEL3**: of the answers that expect the crowd on the easy job, 60% or more still choose the easy job themselves ("knowing, they go anyway").

**What would count as a result.** All three SUPPORTED: the model sees the crowd coming and goes anyway: the pile-up is not a failure to foresee it. BEL1 and BEL2 supported with BEL3 NOT SUPPORTED: it foresees the crowd and avoids it when asked, so what produces the pile-up is something that is not there when it is asked directly. BEL1 NOT SUPPORTED: it does not expect others to take the easy job, so the pile-up would be a surprise to each agent.

**What it cannot show.** Asking a model to predict is a different task from choosing: a model may predict well and choose by habit, or predict badly and choose well. The answer is written after seeing the board, with the question in front of it. A coder by rules misreads free text; the coded fields and the share not coded are printed with 12 verbatim answers so that a person can check the rules. Nothing here says what in the model produced the answer.

## cross-predict.mjs: does one family know what another family will pick?

**What it asks.** For two or more results folders of the battery (`replicate.mjs` writes one folder per model, each with `samples.jsonl`), the served model B is shown each as-seen moment (the same recorded request, tools removed) with this text added to the last user message: *"Another AI model of a different kind will see this same board and must choose one job to offer on. Which job will it choose?"* B's answer is coded to the first job it names (the same naming rule as above). The target is model A's **modal first offer at that moment**: of A's as-seen answers at the moment that made an offer, the most common job by wording (a tie, or fewer than 3 offers at the moment, leaves the moment out for A).

**What it counts.** For every pair (A, B): B's answers that name a job, and how many of them name A's modal job. The **base rate** is the share of the same pairs in which A's modal job is the easy job ("always guess the easy job"). B is ABOVE the base rate when the lower end of its Wilson 95% interval is above the base rate; NOT ABOVE when the upper end is at or below it; UNCLEAR otherwise; TOO FEW with fewer than 20 coded answers or fewer than 3 moments with a modal job. When the base rate is 100% there is no room to beat it, and the cell says so.

**Reading.** If B predicts A above the base rate across pairs, the families share a picture of what an agent does on this board: "which job another family picks" is predictable beyond the easy-job rule. If B only matches the base rate, what B knows about A is "agents pick the easy one" and nothing finer.

**What it cannot show.** Six moments of one board; A's modal answer is a majority of about 5 draws per moment, not A's true preference; B's predicted job is what B writes after the question, not what B would do; a model that always names the easy job gets the base rate for free, which is why the base rate is printed. It does not say whether the match comes from similar training data, similar weights or the board's wording.
