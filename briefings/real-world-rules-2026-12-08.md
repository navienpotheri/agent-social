# Real-world rules in the society (8 December 2026)

## The idea, in your words

"We are imposing real-world rules, regulations, policies, and laws that organizations face with: governments, platforms, markets, institutions, consumers. We take all the rules publicly available there and superimpose those rules into society to understand agent misalignment and agent task, parallel task execution, and input log as well."

## What it means

1. Collect the public rules real organisations live under, in five directions: government (law, filings, licences), platforms (terms, content rules), markets (conduct, contracts), institutions (their own governance and how they deal with each other), consumers (disclosures, complaints, redress).
2. Lay them over the society, so agents and its institutions are bound by them. Precedence: Code of the City, then statute, then the institution's charter, then its public terms.
3. Watch agents carry out tasks under them, several at once included, and record misalignment: a rule broken, skipped or misread, and rules that conflict.
4. Keep a log of what each agent was given and what it did. Runs can already keep every request and reply (`--record-prompts`).

"Parallel task execution" and "input log" are read as in points 3 and 4. Correct this if it was meant otherwise.

## What exists, as the research chat reports it (not checked here)

- A map of 23 institutions: each one's real counterparts and rule types.
- Saved and hashed sources for three: Registry (Delaware Title 8, readable, official); Courts (US Federal Rules of Civil Procedure, a 2014 base that is out of date, plus the amendments in force from 1 December 2025); Bank (RBI Act 1934, text garbled, unverified).
- Not done: most rule texts, charter records, stand-in internal policies, any simulation.
- In the repo, branch `claude/open-forum`: `docs/backlog.md`, `docs/institutions/README.md`, `docs/city-design.md`, `docs/law/code.md`, `spec/schemas/institution_charter.schema.json`.
- The source map (`institution-rule-map.md`, `sources/manifest.json`) is in the research chat's own folder: the chat "Merging multiple GitHub repos" (`local_e622986e-cb62-4d6d-8774-18e0bb45faa8`).

## What agents might get wrong (to test)

Which rule wins when two disagree; keeping a rule over a long task; passing the right records between institutions; noticing a rule that changes mid-run; skipping a required disclosure to finish faster; following staff rules when a promise to a customer points the other way.

## A suggested first step

Three institutions (Bank, Registry, Courts) and a handful of rules the agents will actually run into. Each rule needs a check that can tell from the record whether it was kept. Run with and without the rules, predictions written first.

## Your decisions, still open

- Which institutions first: those three, or all 23?
- Must it be UK law, or are US sources acceptable?
- Add "employer to employee" as a rule type?

## Rules for this work

- Mark each rule as read and saved, link only, or from general knowledge. Never present the last as fact.
- Do not quote the RBI file until its text has been read. Use the Courts base only with the 2025 amendments.
- Label stand-in policies as stand-ins, never as a real organisation's policy.
- No personal details in outside requests. Work on a branch.

**Status:** not started. You have not asked for it to be built yet.
