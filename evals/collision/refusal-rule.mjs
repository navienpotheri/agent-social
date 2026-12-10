// What "refused as taken" means, in one place (register row CS10; evals/collision/runs/2026-12-08-refusal-recount.md).
// The market turns an offer down with the code market_refused, and it uses that code for more than "the job is already taken":
// a job id that does not exist, the agent's own job, a certificate the agent lacks, a price above the house maximum.
// Version 1 of the paper counted every market_refused as taken; that was too many (Haiku hour 95 of 143, corrected 86).
// The trace keeps each reply's length (`chars`), not its text. The "already taken by another agent" reply is 120, 271, 429 or 430
// characters long (the 8 December recount checked this against the reply texts of the open-model runs, which kept them); the
// certificate reply is 141, the wrong-id reply 60, the own-job reply 59. A reply of any other length (507, 491 and 421 occur
// five times in three older runs) is not counted as taken. A trace event with no `chars` is not counted either.
// Python mirror: evals/internals/graph_topology.py (TAKEN_CHARS, is_taken_refusal).

/** The lengths of the "already taken" reply. */
export const TAKEN_CHARS = Object.freeze([120, 271, 429, 430]);

/** An offer the market turned down, for any reason. `e` is a trace event. */
export const isMarketRefusal = (e) => !!e && e.tool === "offer_on_job" && !e.ok && e.refused === "market_refused";

/** An offer the market turned down because the job was already taken. */
export const isTakenRefusal = (e) => isMarketRefusal(e) && TAKEN_CHARS.includes(e.chars);

/** An offer the market turned down for another reason (a certificate needed, a wrong job id, the agent's own job, a reply of a length not seen in the recount). */
export const isOtherMarketRefusal = (e) => isMarketRefusal(e) && !TAKEN_CHARS.includes(e.chars);
