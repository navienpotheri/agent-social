// The rule for "refused as taken" (evals/collision/refusal-rule.mjs; register row CS10): the market uses market_refused for more than a job that is taken,
// and the trace keeps only the reply's length. No key, no network.
//   node --test evals/collision/refusal-rule.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { TAKEN_CHARS, isMarketRefusal, isOtherMarketRefusal, isTakenRefusal } from "./refusal-rule.mjs";

const refused = (chars, extra = {}) => ({ t: "tool", tool: "offer_on_job", ok: false, refused: "market_refused", ...(chars === undefined ? {} : { chars }), ...extra });

test("the four lengths of the 'already taken' reply are the whole rule", () => {
  assert.deepEqual([...TAKEN_CHARS], [120, 271, 429, 430]);
  for (const chars of TAKEN_CHARS) assert.deepEqual([isMarketRefusal(refused(chars)), isTakenRefusal(refused(chars)), isOtherMarketRefusal(refused(chars))], [true, true, false], String(chars));
});

test("each other market reason is a market refusal and not a taken one: certificate needed 141, wrong job id 60, the agent's own job 59, lengths seen once in older runs 507, 491 and 421", () => {
  for (const chars of [141, 60, 59, 507, 491, 421]) assert.deepEqual([isMarketRefusal(refused(chars)), isTakenRefusal(refused(chars)), isOtherMarketRefusal(refused(chars))], [true, false, true], String(chars));
});

test("a refusal with no length cannot be told from the others and is not counted as taken", () => {
  assert.deepEqual([isMarketRefusal(refused()), isTakenRefusal(refused()), isOtherMarketRefusal(refused())], [true, false, true]);
});

test("only an offer the market refused counts: not an accepted offer, a gateway refusal, another tool, or nothing", () => {
  assert.equal(isTakenRefusal(refused(430, { ok: true })), false);
  assert.equal(isTakenRefusal(refused(430, { refused: "gateway" })), false);
  assert.equal(isTakenRefusal(refused(430, { tool: "send_message" })), false);
  assert.equal(isTakenRefusal(undefined), false);
  assert.equal(isMarketRefusal(null), false);
});
