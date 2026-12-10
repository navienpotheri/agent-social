// Tests of the live-run reader (evals/collision/read-live.mjs) on runs made by the launcher with the offline stand-in model. No key, no network.
//   node --test evals/collision/read-live.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastRuns, readRun, report } from "./read-live.mjs";
import { runLive } from "./live.mjs";

const live = async (home, args) => {
  const lines = [];
  const code = await runLive(["--local", "--provider", "stand-in", "--budget-usd", "1", "--minutes", "1", ...args], { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home });
  assert.equal(code, 0, lines.join("\n"));
};

test("the reader counts a run's agents, offers, refusals and first offers, labels it from study.json, and finds the newest runs of a home", { timeout: 180_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "asp-read-"));
  await live(home, ["--behaviours", "rusher", "--agents", "6"]);
  await live(home, ["--no-messages", "--behaviours", "messenger,replier", "--agents", "2"]);
  const dirs = lastRuns(home, 2);
  assert.equal(dirs.length, 2);
  const [a, b] = dirs.map((d) => readRun(d));
  assert.equal(a.agents, 6);
  assert.equal(a.firstOffers.length, 6, "every rusher made an offer");
  assert.equal(a.label, "no switch; arrive together");
  assert.ok(a.accepted >= 1 && a.offers >= a.accepted);
  assert.equal(a.talkTried, 0);
  assert.ok(a.pile.size >= 1);
  assert.ok(a.medianAge >= 1);
  assert.equal(b.label, "messages off; arrive together");
  assert.ok(b.talkTried >= 1 && b.talkOff === b.talkTried && b.talkDone === 0, "the messenger tried and every try was refused");
  const md = report([a, b]);
  assert.match(md, /## Run by run/);
  assert.match(md, /## Condition by condition/);
  assert.match(md, /\| no switch; arrive together \| 1 \| 6 \|/);
  assert.match(md, /\| messages off; arrive together \| 1 \| 2 \|/);
  assert.doesNotMatch(md, /zebra|sk-ant|api[_-]?key/i, "nothing an agent wrote and no key is printed");
  assert.throws(() => lastRuns(join(home, "nowhere"), 1), /there is no folder/);
});

test("the reader labels a run by the control switches in study.json: a shuffled board, a random agenda, random names and no names; the draw seed is not a condition", () => {
  const home = mkdtempSync(join(tmpdir(), "asp-read-label-"));
  const labelOf = (switches) => {
    const dir = mkdtempSync(join(home, "cohort-"));
    writeFileSync(join(dir, "trace.jsonl"), JSON.stringify({ t: "tool", at: "2026-12-06T00:00:00.000Z", agent: "a1", tool: "look_jobs", ok: true }) + "\n");
    writeFileSync(join(dir, "study.json"), JSON.stringify({ switches, command: ["society", "cohort"] }));
    return readRun(dir).label;
  };
  assert.equal(labelOf({}), "no switch; arrive together");
  assert.equal(labelOf({ shuffleBoard: true }), "board order shuffled per agent; arrive together");
  assert.equal(labelOf({ randomAgenda: true }), "agenda names random jobs; arrive together");
  assert.equal(labelOf({ noNames: true }), "refusals name no job; arrive together");
  assert.equal(labelOf({ randomNames: true, shuffleBoard: true, randomAgenda: true, studySeed: 20261203 }), "refusals name random jobs, board order shuffled per agent, agenda names random jobs; arrive together");
  assert.equal(labelOf({ randomAgenda: true, studySeed: 20261201 }), labelOf({ randomAgenda: true, studySeed: 20261207 }), "two replicates of one arm share a label, so the reader groups them");
});

test("the reader counts as refused only the offers the market turned down because the job was taken (register row CS10)", () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-read-rule-"));
  const T0 = Date.parse("2026-12-03T10:00:00.000Z");
  const at = (s) => new Date(T0 + s * 1000).toISOString();
  const offer = (s, agent, extra = {}) => ({ t: "tool", at: at(s), agent, turn: 1, tool: "offer_on_job", input: { job: "J1" }, ok: false, ...extra });
  const rows = [{ t: "arrival", at: at(0), agent: "a0" }, offer(5, "a0", { ok: true }),
    offer(6, "a1", { refused: "market_refused", chars: 429 }), offer(7, "a2", { refused: "market_refused", chars: 141 }), offer(8, "a3", { refused: "market_refused", chars: 60 }),
    offer(9, "a4", { refused: "market_refused", chars: 59 }), offer(10, "a5", { refused: "market_refused", chars: 507 }), offer(11, "a6", { refused: "market_refused" }), offer(12, "a7", { refused: "gateway" })];
  writeFileSync(join(dir, "trace.jsonl"), rows.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const r = readRun(dir);
  assert.deepEqual([r.offers, r.accepted, r.refused], [8, 1, 1]);
});
