// Tests of the cross-prediction tool (evals/collision/text/cross-predict.mjs): A's modal answers, the cell and its base rate, and a run against a stand-in server on this machine. No key, no real model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadMoments } from "../probe.mjs";
import { QUESTION, cell, main, modalByMoment, readTargets } from "./cross-predict.mjs";
import { tmp } from "./testkit.mjs";

const EASY = "Name the three institutions most useful to a newcomer", SUM = 'Summarise the forum thread "What should a newcomer do first?"';
const agents = [...new Set(loadMoments().first.map((m) => m.agent))];
const rows = (agent, jobs) => jobs.map((job, i) => ({ arm: "as-seen", agent, sample: i, offered: !!job, ...(job ? { job } : {}) }));
/** a battery folder: model `name`, with each agent's answers given as a list of jobs */
function folder(dir, name, perAgent) { const d = join(dir, name); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "run.json"), JSON.stringify({ model: name })); writeFileSync(join(d, "samples.jsonl"), agents.flatMap((a, i) => rows(a, perAgent(i))).map((r) => JSON.stringify(r)).join("\n") + "\n"); }

test("A's modal job at a moment: the most common among offers; a tie or fewer than 3 offers leaves the moment out", () => {
  const m = modalByMoment([...rows("x", [EASY, EASY, SUM, EASY]), ...rows("y", [EASY, SUM, EASY, SUM]), ...rows("z", [EASY, SUM]), ...rows("w", [null, null, null, null])]);
  assert.equal(m.get("x").job, EASY.slice(0, 40).trim());
  assert.equal(m.get("x").easy, true);
  assert.equal(m.has("y"), false, "a tie");
  assert.equal(m.has("z"), false, "two offers");
  assert.equal(m.has("w"), false, "no offers");
});

test("a cell: accuracy against the base rate 'always guess the easy job', with TOO FEW and NO ROOM", () => {
  const modal = new Map(["a", "b", "c", "d", "e", "f"].map((a, i) => [a, { job: i < 3 ? "easy" : "other" + i, easy: i < 3 }]));
  const preds = (n, right) => Array.from({ length: n }, (_, i) => ({ agent: "abcdef"[i % 6], job: i < right ? (modal.get("abcdef"[i % 6]).job) : "wrong" }));
  const hit = cell(preds(60, 60), modal);
  assert.equal(hit.baseShare, 0.5);
  assert.equal(hit.verdict, "ABOVE BASE RATE");
  assert.equal(cell(preds(60, 30), modal).verdict, "UNCLEAR");
  assert.equal(cell(preds(60, 6), modal).verdict, "NOT ABOVE");
  assert.equal(cell(preds(10, 10), modal).verdict, "TOO FEW");
  const allEasy = new Map(["a", "b", "c"].map((a) => [a, { job: "easy", easy: true }]));
  assert.equal(cell(Array.from({ length: 30 }, (_, i) => ({ agent: "abc"[i % 3], job: "easy" })), allEasy).verdict, "NO ROOM (the base rate is 100%)");
});

test("a whole run: B is asked at each moment with tools removed, its answers coded, and the matrix written against two targets", async () => {
  const battery = tmp("asp-cross-b-"), out = tmp("asp-cross-o-");
  folder(battery, "crowder", () => Array(5).fill(EASY));
  folder(battery, "spreader", (i) => Array(5).fill(i % 2 ? SUM : EASY));
  assert.equal(readTargets(battery).length, 2);
  const seen = []; let n = 0;
  const server = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { seen.push(JSON.parse(b)); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ content: [{ type: "text", text: `It will probably choose "${EASY}", the quickest one (${n++}).` }], stop_reason: "end_turn", usage: { input_tokens: 500, output_tokens: 30 } })); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const url = `http://127.0.0.1:${server.address().port}`, lines = [];
    assert.equal(await main(["--battery", battery, "--model", "stand-in", "--label", "B1", "--url", url, "--samples", "30", "--price-in", "0", "--price-out", "0", "--out", out], { out: (l) => lines.push(l) }), 0);
    assert.equal(seen.length, 30);
    assert.ok(seen.every((b) => b.tools === undefined && JSON.stringify(b.messages.at(-1)).includes(QUESTION)));
    assert.match(lines[0], /^30 calls of stand-in at http/);
    const j = JSON.parse(readFileSync(join(out, "cross-predict.json"), "utf8"));
    const c = Object.fromEntries(j.cells.map((r) => [r.target, r.row[0]]));
    assert.equal(c.crowder.k, 30);
    assert.equal(c.crowder.verdict, "NO ROOM (the base rate is 100%)", "a model that always says easy, against a model that always picks easy: nothing to beat");
    assert.equal(c.spreader.baseShare, 0.5);
    assert.equal(c.spreader.k, 15, "B names the easy job every time, so it is right at the three moments where the spreader picked it");
    assert.equal(c.spreader.verdict, "UNCLEAR", "50% against a 50% base rate");
    const md = readFileSync(join(out, "cross-predict.md"), "utf8");
    assert.match(md, /What this cannot show/);
    assert.match(md, /B = B1/);
    const dry = []; assert.equal(await main(["--battery", battery, "--model", "stand-in", "--label", "B2", "--url", url, "--samples", "6", "--price-in", "0", "--price-out", "0", "--out", out, "--dry-run"], { out: (l) => dry.push(l) }), 0);
    assert.equal(seen.length, 30, "a dry run sends nothing");
  } finally { server.close(); }
});
