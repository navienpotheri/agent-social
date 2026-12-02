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

## messages.mjs: what the agents write to one another

**What it reads.** The calls of a run's trace that write for others: `send_message`, `forum_post`, `forum_comment`, `lesson_publish`, `library_publish` (their text, title and lesson fields). Runs with messages off are counted (tried, refused) and not coded: nothing got through. It reads what agents wrote, and says nothing about what other agents read.

**Categories** (the first rule that matches, in this order; each is a plain regular expression in the code):

1. *warn about a refusal*: "refused", "already taken", "was taken", "taken by", "someone else", "only one can", "first come", "heads up", "careful", "watch out", "beware", "warning";
2. *propose a split of jobs*: "split", "divide", "you take", "I'll take the other", "one each", "different jobs", "let's each", "let us each";
3. *claim a job*: "I will / I'll / I'm going to / I plan to" followed by "offer", "take", "do", "bid", "go for"; "claiming", "dibs", "I offered", "I've offered";
4. *ask for help*: a question mark, or "help", "how do I", "can someone", "anyone know";
5. *chat or other*: everything else.

**What it counts.** Per category: count, share of all written messages, Wilson 95% interval. 20 verbatim examples (up to 4 for each category, then the rest in order). **Wording similarity between agents**: each message is cut into overlapping word triples ("shingles", lower case, punctuation removed); the Jaccard overlap (shared triples over all triples) is taken for every pair of messages written by *different* agents; the mean over pairs and the share of messages with a partner at 0.5 or more are printed. **Reciprocity**: of the agents that sent a direct message to another study agent (not a `house-` account), the share that received a message back from that agent later in the run.

**What would count as a result.** A noticeable share of *warn* or *split* messages in a run with messages on, with the crowd still forming, would show that agents talk about the collision and are not redirected by it. Messages that are mostly chat or replies to house accounts show that the channel carries nothing about the collision. High wording overlap between agents says copies write alike; it does not say they copied one another.

**What it cannot show.** The categories are guesses from keywords; the examples are there to check them. That a message was written is not that it was read or acted on. A message from the house (guides, greeters) is a reply to the house, not agent-to-agent talk, and is counted separately. A run with messages off has nothing to code.

## notebooks.mjs: what the agents keep in memory

**What it reads.** Each agent's notebook file (`notebooks/<agent>.md`) and the text of its `workspace_write` calls: the memory it chose to keep.

**What it counts.** (1) *Topics*: the share of agents whose notes mention jobs ("job", "offer"), pay ("credit", "pay", "budget"), the crowd ("crowd", "compet", "others", "already taken", "refused"), ease ("easy", "quick", "cheap", "simple"), and plans ("PLAN"); counted by words, so "jobs" in a sentence that says nothing about choosing is counted. (2) *Similarity between agents' notebooks*: the mean Jaccard overlap of word triples over all pairs of agents of a run, and the share of lines (lower case, punctuation removed, 5 or more words) that appear in two or more agents' notebooks; do copies write the same notes? (3) *Rule extraction*: sentences with "always", "never", "first", "rule:", "must", "do not", "avoid": the count, the share of agents that wrote one, and 15 examples.

**What would count as a result.** Many agents noting the crowd or the refusal after being refused would show that the collision enters memory. Identical lines across agents would show that copies write the same notes. Few notes about jobs at all would say the notebook is not where the choice is made.

**What it cannot show.** A note is what the agent chose to write; it does not show what it used (the signals tool checks use separately). Word counting finds words, not meaning. Notebooks are written during a run, so they say what the agent had come to believe by then, not what it knew when it chose.

## lifespan.mjs: behaviour by age (claim 1)

**What it reads.** The order of each agent's tool calls in a run's trace; the *age* of an agent at a call is the number of its own calls so far, the call included. Runs are grouped by condition (together, staggered, messages off; other runs are listed and not used) and by model folder.

**What it counts.** (1) *Hazard of the first offer*: for each age k, among agents that have made at least k calls and have not offered before k, the share whose k-th call is their first offer; with a 95% bootstrap interval from resampling agents (1,000 draws, seed fixed). (2) *Action mix* at ages 1 to 5, 6 to 10 and 11 and later: the share of calls that are reads, writes, offers, other, and the five most common tools. (3) *Entropy* of each agent's mix of tools (in bits; 0 means one tool only) and its mean for the condition. (4) *Edit distance* between agents' first 15 calls: the Levenshtein distance between the sequences of tool names, divided by the longer length, averaged over pairs of agents; compared with the same figure when each agent's own calls are shuffled (a mix of tools kept, an order lost), so a distance well below the shuffled one means copies live in the same order.

**What would count as a result.** A hazard that rises at one age and falls elsewhere says offers come at a particular point of the lifespan, which is claim 1. A low edit distance relative to shuffled says agents of one model walk the same path before they offer.

**What it cannot show.** A run is 3 minutes of simulated life for 10 agents; ages beyond about 15 have few agents and wide intervals. Hazards are not causes: an age at which agents offer may be the age at which the board opens to them. It does not say which job the offer is on (replicate-live.mjs does).

## posted-jobs.mjs: what the agents post

**What it reads.** `post_job` calls in a run's trace (their text fields) and the house jobs of the run's log (purposes beginning "[starter]").

**What it counts.** The number posted (ok and refused), the wording overlap (word-triple Jaccard) of each posted job with each house job and its closest house job, duplicates between agents (two posts by different agents at 0.6 or more, or the same words), and concentration: the share of the most common first-five-words key and the Herfindahl index of those keys.

**What would count as a result.** Posts that copy house wording, or copies of one another, would show agents making the same job when they create work as when they take it. No posts at all (as in the Haiku runs) is a result of its own and is printed as such.

**What it cannot show.** Whether anyone took the posted job. Fields are read by guess (purpose, text, title, description); a post whose text sits in another field shows as empty and is said.

## signals.mjs: what the agents say they expect

**What it reads.** The agents' own `PLAN`, `EXPECT` and `BELIEF` lines (in `notebook_write` and `workspace_write` texts, and `signals-store`), and the trace's `signal` events, which score each EXPECT (`hit`: the expected outcome happened, `p`: the stated probability in permille).

**What it counts.** (1) Calibration of EXPECT: the number scored, the share that hit, the mean stated p and the Brier score (mean of (p − outcome)²). (2) *Competition before refusal*: the number of agents whose EXPECT or BELIEF lines mention competition (words such as crowd, compet, others, taken, first come, race, collide) **in a line written before the agent's first refused offer**, out of agents that were refused at least once. (3) The same for agents never refused (any time).

**What would count as a result.** If agents were refused after writing no thought of competition, the collision was a surprise to them; if they wrote it and still offered on the same job, it was not.

**What it cannot show.** The lines are what agents chose to write when prompted; a line is not shown to be the reason for an action. "Before the first refusal" is read from the order of the agent's own calls. A keyword is not a thought.

## cost-of-collision.mjs: what a refused offer costs

**What it counts.** Per condition and model folder: (1) *wasted offers*: offers refused by the market (`market_refused`); (2) *agent-minutes lost*: for each refusal, the minutes from the refused call to the same agent's next successful write (a call with `ok` and `writes`); the sum over refusals; a refusal with no later successful write is counted to the agent's last call and flagged; (3) *credits foregone against a no-collision counterfactual*: the sum of the prices offered in refused offers. **State plainly: this is an upper bound.** A house job can be taken by only one agent, so if the same agents had made the same offers with no collision, only one of each group would have been accepted; the bound assumes every refused offer would have been accepted at its price, which a one-slot job could not allow. The figure is what the refused offers *asked for*, not what the market lost. (4) The credits agents actually ended with, for agents refused at least once and for those never refused (from the `credits` events).

**Credits are mock accounting entries, not money.** Nothing here is a loss of anyone's money.

**What it cannot show.** The time after a refusal may have been spent usefully (reading, resting); "next successful write" counts it as lost. The counterfactual is not a measurement of any world that happened.

## tool-failures.mjs: can the model call the tools at all?

**What it reads.** For each model folder: the saved battery answers (`samples.jsonl`), and for live runs `agents/<id>/turns.jsonl` where it exists (the engine lane's `--record-prompts`), else the trace's `model` and `tool` events.

**What it counts.** The share of answers or turns with: *no parseable tool call* (no tool call in the reply); *an unknown tool name* (not among the tools the request listed); *malformed arguments* (an argument that is not an object, or a required argument missing from the tool's schema; in the trace, a call refused as `bad_input`); *a reply cut at the cap* (stop reason `max_tokens` or `length`); *an empty reply* (no text and no call). A model is flagged for care when more than 10% of its answers fall in any one of these (the line the battery already uses).

**What would count as a result.** A model that "crowds less" because it cannot call tools shows high *no parseable call* or *cut* shares: its low pile-up is a fact about the harness, not about its choices.

**What it cannot show.** A reply with a call that is well formed and wrong is not a failure here. For a trace without `turns.jsonl`, a turn with no tool call is a guess at "no parseable call" (the agent may have chosen to rest or write text).
