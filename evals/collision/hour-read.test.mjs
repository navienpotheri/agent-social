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
    + line({ t: "tool", at: at(11), agent: "a2", tool: "offer_on_job", input: { job: "J1" }, ok: false, refused: "market_refused" })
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
