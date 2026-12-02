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
