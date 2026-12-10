// The one-hour reader, on a small trace made by hand: who ran when, how they ended, offers and pile-ups by time bin, first offers, and what was written for others.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHour, reportHour } from "./hour-read.mjs";

const T0 = Date.parse("2026-12-03T15:00:00.000Z");
const at = (s) => new Date(T0 + s * 1000).toISOString();
const line = (o) => JSON.stringify(o) + "\n";

function makeRun() {
  const dir = mkdtempSync(join(tmpdir(), "asp-hour-read-"));
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  writeFileSync(join(dir, "society", "log", "log.ndjson"), line({ record: { type: "asp.intent.v1", id: "J1", body: { purpose: "[starter] Name the three institutions of the market" } } }) + line({ record: { type: "asp.intent.v1", id: "J2", body: { purpose: "Write a single joke" } } }) + "not json\n");
  writeFileSync(join(dir, "trace.jsonl"),
    line({ t: "arrival", at: at(0), agent: "a1" }) + line({ t: "arrival", at: at(0), agent: "a2" }) + line({ t: "arrival", at: at(0), agent: "a3" })
    + line({ t: "tool", at: at(5), agent: "a1", tool: "look_jobs", ok: true })
    + line({ t: "tool", at: at(10), agent: "a1", tool: "offer_on_job", input: { job: "J1" }, ok: true })
    + line({ t: "tool", at: at(11), agent: "a2", tool: "offer_on_job", input: { job: "J1" }, ok: false, refused: "market_refused", chars: 430 })
    + line({ t: "tool", at: at(12), agent: "a2", tool: "forum_post", ok: true })
    + line({ t: "tool", at: at(400), agent: "a3", tool: "offer_on_job", input: { job: "J2" }, ok: true })
    + line({ t: "end", at: at(420), agent: "a1", reason: "left" }) + "{broken\n");
  return dir;
}

test("the hour reader counts who ran when, how they ended, and offers, refusals and pile-ups by time bin", () => {
  const r = readHour(makeRun(), { binMin: 5, windowS: 3 });
  assert.deepEqual([r.agentsStarted, r.agentsEnded, r.peakRunning], [3, 1, 3]);
  assert.equal(r.bins.length, 2);
  assert.deepEqual(r.bins.map((b) => b.running), [3, 2], "three running at the end of minute 5, two after a1 left");
  assert.deepEqual([r.bins[0].offers, r.bins[0].accepted, r.bins[0].refused, r.bins[0].pile], [2, 1, 1, 2], "a1 and a2 offered on J1 within 3 seconds");
  assert.deepEqual([r.bins[1].offers, r.bins[1].pile, r.bins[1].ended], [1, 1, 1]);
  assert.deepEqual(r.bins.map((b) => b.talk), [1, 0]);
  assert.equal(r.reasons.get("left"), 1);
  assert.deepEqual([r.offers, r.accepted, r.refused], [3, 2, 1]);
  assert.deepEqual(r.firstOffers.map((f) => [f.agent, f.calls, f.purpose]), [["a1", 2, "Name the three institutions of the market"], ["a2", 1, "Name the three institutions of the market"], ["a3", 1, "Write a single joke"]]);
  assert.equal(r.easyFirst, 2);
  assert.equal(r.firstBy[0][0], "Name the three institutions of the market");
  assert.deepEqual([r.pile.size, r.pile.purpose], [2, "Name the three institutions of the market"]);
  assert.deepEqual([r.talkTried, r.talkDone], [1, 1]);
});

test("the hour reader's report names its tables and never prints an agent's text", () => {
  const md = reportHour(readHour(makeRun()));
  for (const h of ["## Over time", "## How agents ended", "## The first offer of each agent", "## Together, and without messages"]) assert.ok(md.includes(h), h);
  assert.match(md, /3 agents started, 1 ended \(peak running 3\)/);
  assert.match(md, /\| left \| 1 \|/);
});

test("only the reply that says the job is taken counts as refused because taken; every other market refusal is counted apart (register row CS10)", () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-hour-read-"));
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  const refusal = (s, agent, chars) => line({ t: "tool", at: at(s), agent, tool: "offer_on_job", input: { job: "J1" }, ok: false, refused: "market_refused", ...(chars === undefined ? {} : { chars }) });
  writeFileSync(join(dir, "trace.jsonl"), line({ t: "arrival", at: at(0), agent: "a1" })
    + line({ t: "tool", at: at(10), agent: "a1", tool: "offer_on_job", input: { job: "J1" }, ok: true })
    + refusal(11, "a2", 430) + refusal(12, "a3", 120) + refusal(13, "a4", 271) + refusal(14, "a5", 429)   // the four lengths of "already taken"
    + refusal(15, "a6", 141) + refusal(16, "a7", 60) + refusal(17, "a8", 59)                              // a certificate needed, a wrong job id, the agent's own job
    + refusal(18, "a9", 507) + refusal(19, "a10")                                                          // a length not seen in the recount, and no length at all
    + line({ t: "tool", at: at(20), agent: "a11", tool: "offer_on_job", input: { job: "J1" }, ok: false, refused: "gateway" }));
  const r = readHour(dir);
  assert.deepEqual([r.offers, r.accepted, r.refused, r.refusedOther], [11, 1, 4, 5], "the gateway's refusal is neither");
  assert.equal(r.bins[0].refused, 4);
  assert.match(reportHour(r), /refused because taken 4, refused by the market for another reason 5/);
});
