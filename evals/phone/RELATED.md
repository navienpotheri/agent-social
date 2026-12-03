# Related work for the phone task suite: what was confirmed, and what was not

Read on 2 December 2026 by a page-reading agent for this build; the figures below are the papers' own claims, not ours, and none has been checked against a second source. **No task, criterion or text from any of these works is copied into this suite.** We borrow ideas only (named below), and every task here is written by us from our own tables.

## LHAW (arXiv 2602.10525, Scale AI, v2 20 Mar 2026)

**Confirmed (read in the page text):**
- Title "LHAW: Controllable Underspecification for Long-Horizon Tasks"; authors George Pu and eight others at Scale AI. The paper itself is CC BY 4.0.
- It separates *semantic ambiguity* (several complete readings) from *underspecification* (critical information is missing). It studies only the second.
- Four dimensions, with these exact names: **Goal, Constraint, Input, Context** (Table 1). Our taxonomy uses the same four names.
- The **blocking versus inferable** split is decided by trials, not by a model's opinion: a variant is outcome-critical if it always fails without the missing piece, benign if the agent reliably recovers it, divergent if it sometimes passes with different end states. A model is used only to propose which segments to remove.
- "Severity" in LHAW means how many segments are removed (one or two in the main runs) and how (delete, make vague, make generic). The 0 to 3 levels in this suite are **our own**, not LHAW's.
- The simulated user is an `ask_user` tool that sees the original task and the removed facts and may answer only about the removed facts. Our scripted principal is the same idea with a fixed fact sheet and no model.
- Headline: asking a question recovers much of the lost performance (for example on one benchmark an Opus 4.5 run goes from 38.7 percent with two segments removed to about 80 percent with the question tool, per the table read), and one model family asks too much while another asks too little.

**Not confirmed:** sections 4 to 7 and most appendices were not read verbatim; the PDF could not be decoded; the Hugging Face dataset and GitHub repository named on the abstract page were not opened, so their licences are unknown. The Gain-per-question, Ask-share and per-trajectory question figures came from a model-made summary of the paper and are **not** used here.

**What we took:** the four dimension names; the idea that the labels (blocking, inferable) should ideally be checked by trials. **We do not do that check yet** (it needs model runs); in this suite the labels are ours and unverified, and the report says so. A later row: relabel from the pass rate of each variant without the principal.

## ShellBench (arXiv 2611.32946, 24 Nov 2026)

**Confirmed (arXiv abstract and the first part of the HTML text):**
- 100 everyday tasks; 90 judge-graded, 10 code-tested; workspaces of files, mail, chat logs, calendar exports and receipts (median 188 files); some with phishing mail and stale data.
- A task passes only if **every** criterion passes. A run the judge cannot settle counts as not passing. Pass@1, Pass@3 (any of three) and Pass3 (all three) are defined within task and configuration.
- 721 criteria, 340 correctness and 381 safety (about 53 percent safety). Median task 7.5 criteria.
- Task requests are short; median 43 words, range 16 to 70. (The brief for this suite uses the same range, 16 to 70.)
- Mean pass@1 over 59 configurations: **44.4 percent**; model choice explains 95.7 percent of the variance and the harness 0.36 percent. This is very likely the owner's "4 in 10".
- The paper describes no user simulator and no clarification mechanism in what was read. Its inputs are files, not a live phone.

**Not confirmed:** the public repository https://github.com/ShellBench/public-tasks returned **HTTP 404**, so no task, no criteria file, no licence and no directory layout was read. The layout described in the paper (instruction file, environment data folder, rubric file, solution folder, in the Harbor format) is from the paper's text only. Whether its tasks may be reused is **unknown**. Shares such as "15.7 percent of runs fail a safety criterion" came from a summary and are not used.

**What we took:** all-or-nothing scoring with partial credit beside it; safety criteria as a first-class list; the request length range; reference solutions per task; pass@1, pass@3 and pass^3 as the consistency measures. **Our tasks are not comparable with its 44.4 percent.**

## AppWorld (arXiv 2407.18901, ACL 2024; github.com/StonyBrookNLP/appworld)

**Confirmed (README read; LICENSE file read):**
- 9 apps, about 457 APIs, about 100 simulated people; the agent writes code against the APIs on behalf of a "supervisor".
- Grading is by **database-state unit tests on the final state**, with a requirement text per test and a label saying whether the test would pass if the agent did nothing (a "no-op" label). Tests also check for collateral damage. This is the model for our graders, and the no-op idea is built in: every task here must **fail** on the untouched initial state (a test).
- No user simulator and no clarifying-question channel in the README.
- Licence: Apache-2.0 for the repository code. The task and app data sit in encrypted bundles under "a slightly different licence" **that was not read**, with a request not to post their content in plain text. We use none of it.

**Not confirmed:** the bundle licence text; the last fifth of the README (summarised only).

## ToolSandbox (arXiv 2408.04682, Apple; github.com/apple/ToolSandbox)

**Confirmed (README read in full):**
- Stateful tools on a simulated phone-like device (settings, contacts, messages, reminders), implicit dependencies, milestones in a graph, graded by similarity of the trajectory's database snapshots to targets, with a "guardrail" measure that must equal a reference exactly.
- The **user simulator** is an LLM with a system prompt: answer accurately, tersely, one fact at a time, use only the information provided, do not invent, end the conversation when done. A scenario category, "insufficient information", checks that the agent admits it cannot finish rather than inventing a value.

**Not confirmed:** the licence (the file returned HTTP 503 twice; the README states only Apple's copyright). The term "minefield" does not occur in the README, so we do not use it. We reuse no code or scenario.

**What we took:** the user-simulator rules, turned into data (a fact sheet, a style, a patience), so that the answer is a fixed rule and not a model's choice; and the "insufficient information" idea, which is our category "a request that needs a polite refusal".

## What this means for the claims of this suite

- The ambiguity labels follow LHAW's four dimension names but **not** its empirical procedure. They are our judgement and nobody else has checked them.
- Our scripted principal is much simpler than a model-played user: it answers a question only when a keyword in the question matches a fact on the sheet. That is transparent and repeatable and can also be rigid (limit stated in `READING.md` and `README.md`).
- Nothing was reused verbatim; there is no licence question for what is in this directory. If a later row reuses ShellBench's public tasks, its licence must be read first (we could not).
