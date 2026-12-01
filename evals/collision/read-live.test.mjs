// Tests of the live-run reader (evals/collision/read-live.mjs) on runs made by the launcher with the offline stand-in model. No key, no network.
//   node --test evals/collision/read-live.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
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
