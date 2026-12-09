import test from "node:test";
import assert from "node:assert/strict";
import { cutWindow, lineOf } from "./window-cut.mjs";

const T0 = Date.parse("2026-12-03T10:00:00.000Z");
const at = (s) => new Date(T0 + s * 1000).toISOString();
const head = { t: "run", at: at(0) };
const offer = (agent, job, s, extra = {}) => ({ t: "tool", at: at(s), agent, tool: "offer_on_job", input: { job }, ok: true, ...extra });

test("offers are counted from the run's start line and cut at the window", () => {
  const rows = [head, offer("a1", "J1", 10), offer("a2", "J2", 20), offer("a3", "J3", 1799), offer("a4", "J4", 1801)];
  const c = cutWindow(rows, { minutes: 30 });
  assert.equal(c.offers, 3);
  assert.equal(c.agentsOffered, 3);
  assert.deepEqual(c.firstOfferS, { q25: 20, median: 20, q75: 1799 });
});

test("calls without a job, calls of other tools and rows that are not tool calls are not offers", () => {
  const rows = [head, { t: "tool", at: at(5), agent: "a1", tool: "offer_on_job", input: {}, ok: false, refused: "bad_input" }, { t: "tool", at: at(6), agent: "a1", tool: "rest", input: {}, ok: true }, { t: "model", at: at(7), agent: "a1" }, offer("a1", "J1", 8)];
  const c = cutWindow(rows);
  assert.equal(c.offers, 1);
  assert.equal(c.agentsOffered, 1);
});

test("refused as taken needs the market_refused reason; other refusals are not counted as taken", () => {
  const refused = (agent, s, chars) => offer(agent, "J1", s, { ok: false, refused: "market_refused", ...(chars === undefined ? {} : { chars }) });
  const rows = [head, offer("a1", "J1", 10), refused("a2", 20, 430), offer("a3", "J2", 30, { ok: false, refused: "gateway" }),
    refused("a4", 40, 141), refused("a5", 41, 60), refused("a6", 42, 59), refused("a7", 43, 507), refused("a8", 44)];   // a certificate, a wrong job id, the agent's own job, an unseen length, no length (register row CS10)
  const c = cutWindow(rows);
  assert.equal(c.offers, 8);
  assert.equal(c.accepted, 1);
  assert.equal(c.taken, 1, "only the reply of the length of \"already taken\" counts");
  assert.ok(Math.abs(c.takenShare - 1 / 8) < 1e-9);
});

test("a pile-up is different agents on one job within the window; the same agent twice, or a gap longer than the window, is not one", () => {
  const same = cutWindow([head, offer("a1", "J1", 10), offer("a1", "J1", 11)]);
  assert.equal(same.biggest.size, 1);
  const gap = cutWindow([head, offer("a1", "J1", 10), offer("a2", "J1", 14)]);
  assert.equal(gap.biggest.size, 1);
  const pair = cutWindow([head, offer("a1", "J1", 10), offer("a2", "J1", 12.5)]);
  assert.equal(pair.biggest.size, 2);
  const three = cutWindow([head, offer("a1", "J1", 10), offer("a2", "J1", 11), offer("a3", "J1", 12.9), offer("a4", "J2", 11)]);
  assert.equal(three.biggest.size, 3);
  assert.deepEqual(three.jobsWithPileUp, { "2+": 1, "3+": 1, "5+": 0 });
});

test("the window can be widened and the line says what it counted", () => {
  const rows = [head, offer("a1", "J1", 10), offer("a2", "J1", 14)];
  assert.equal(cutWindow(rows, { windowS: 5 }).biggest.size, 2);
  assert.match(lineOf("x", cutWindow(rows)), /^x: first 30 min: 2 offers, 2 accepted, 0 refused as taken \(0%\); 2 agents offered/);
});

test("a trace with no start time says so instead of guessing", () => {
  assert.equal(cutWindow([{ t: "tool" }]).error, "no row with a time");
});
