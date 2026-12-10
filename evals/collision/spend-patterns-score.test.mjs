// Tests for the scoring of the spending-patterns odds (evals/collision/spend-patterns-score.mjs): that the odds in the code are the odds frozen in Part 1 of the note, the Brier arithmetic, the void rules, a few statements
// flipped by editing a copy of the numbers, and the scoring of the committed numbers (runs/2026-12-06-spending-patterns.json), pinned statement by statement so that a change to the script cannot move a published score unseen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { STATEMENTS, brier, calibration, render, runCli, score } from "./spend-patterns-score.mjs";

const DOC = fileURLToPath(new URL("./runs/2026-12-06-spending-patterns.json", import.meta.url)), NOTE = fileURLToPath(new URL("./runs/2026-12-06-spending-patterns.md", import.meta.url));
const doc = () => JSON.parse(readFileSync(DOC, "utf8"));
const value = (results, id) => results.find((r) => r.id === id).value;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test("the odds in the code are the odds frozen in Part 1 of the note, statement by statement", () => {
  const frozen = new Map();
  for (const line of readFileSync(NOTE, "utf8").split("\n")) { const m = /^\| (SP\d+) \| .* \| (\d+)% \|$/.exec(line); if (m) frozen.set(m[1], Number(m[2]) / 100); }
  assert.equal(frozen.size, 26); assert.deepEqual(STATEMENTS.map((s) => s.id), Array.from({ length: 26 }, (_, i) => `SP${i + 1}`));
  for (const s of STATEMENTS) near(s.odds, frozen.get(s.id), 1e-12);
});

test("brier: the mean squared gap between the odds and the outcome, void statements left out, null when nothing counts", () => {
  near(brier([{ odds: 0.7, value: true }, { odds: 0.7, value: false }]), (0.09 + 0.49) / 2);
  near(brier([{ odds: 0.5, value: true }, { odds: 0.5, value: false }, { odds: 0.9, value: null }]), 0.25); // a coin flip scores 0.25 whichever way it falls; the void one is not counted
  assert.equal(brier([{ odds: 0.9, value: null }]), null); assert.equal(brier([]), null);
  near(brier([{ odds: 1, value: true }]), 0); near(brier([{ odds: 1, value: false }]), 1);
  const bands = calibration([{ odds: 0.55, value: true }, { odds: 0.55, value: false }, { odds: 0.65, value: true }, { odds: 0.95, value: true }, { odds: 0.7, value: null }]);
  assert.deepEqual(bands.map((b) => [b.band, b.statements, b.true]), [["50 to 59%", 2, 1], ["60 to 69%", 1, 1], ["80 to 100%", 1, 1]]);
});

test("statements flip when the numbers they read are changed, and go void when the run or the condition is missing", () => {
  const base = score(doc());
  const flip = (edit) => { const d = doc(); edit(d, d.runs.find((r) => r.label === "haiku"), d.runs.filter((r) => r.label !== "haiku")); return score(d); };
  assert.equal(value(base, "SP10"), true); assert.equal(value(flip((d, h) => { h.deadline.calls.rank = 0.9; }), "SP10"), false); // a final window at the 90th percentile of matched windows is in the top 10%
  assert.equal(value(flip((d, h) => { h.deadline.calls.rank = null; }), "SP10"), true); // no matched windows: the run cannot show a rush
  assert.equal(value(base, "SP12"), true); assert.equal(value(flip((d, h) => { h.deadline.aud10.usdGapAgents = 2; }), "SP12"), false);
  assert.equal(value(base, "SP13"), false); assert.equal(value(flip((d, h, open) => { open[2].deadline.aud10.usdGapAgents = 1; }), "SP13"), true);
  assert.equal(value(base, "SP22"), true); assert.equal(value(flip((d, h, open) => { open[0].kindsIdle.startBalancesEqualAcrossKinds = false; }), "SP22"), false);
  assert.equal(value(base, "SP1"), false); assert.equal(value(flip((d, h, open) => { for (const r of [h, ...open]) r.kindsIdle.idle = 70; }), "SP1"), true);
  assert.equal(value(base, "SP15"), false); assert.equal(value(flip((d, h, open) => { for (const r of open) r.refusals.offers.n = 10; }), "SP15"), null); // no run with 30 offers: void, not false
  assert.equal(value(flip((d, h, open) => { for (const r of open) r.refusals.offers.pointerShare = 0.9; }), "SP17"), true); // qwen, gpt-oss and nemotron all have 15 or more retries
  assert.equal(value(base, "SP19"), true); assert.equal(value(flip((d, h) => { h.concentration.calls.topDecileShare = 0.2; }), "SP19"), false); // only gpt-oss is above 20.0%
  const lost = score({ runs: doc().runs.filter((r) => r.label !== "haiku") }); assert.ok(lost.every((r) => r.value === null && r.evidence.startsWith("void")));
});

test("the committed numbers score as the note reads them: 18 true, 8 false, Brier 0.1977", () => {
  const results = score(doc()), tally = Object.fromEntries(results.map((r) => [r.id, r.value]));
  assert.deepEqual(tally, { SP1: false, SP2: true, SP3: true, SP4: true, SP5: false, SP6: true, SP7: true, SP8: true, SP9: false, SP10: true, SP11: true, SP12: true, SP13: false, SP14: true, SP15: false, SP16: true, SP17: false, SP18: false, SP19: true, SP20: true, SP21: true, SP22: true, SP23: true, SP24: true, SP25: false, SP26: true });
  near(brier(results), 5.14 / 26, 1e-9); // the sum of (odds - outcome)^2 over the 26 statements, worked by hand from the table in the note
  assert.deepEqual(calibration(results).map((b) => [b.band, b.statements, b.true]), [["50 to 59%", 8, 3], ["60 to 69%", 8, 8], ["70 to 79%", 7, 4], ["80 to 100%", 3, 3]]);
  assert.ok(results.every((r) => typeof r.evidence === "string" && r.evidence.length > 0));
});

test("scored with the corrected counting rule (10 December 2026, register row CS10): only SP16 flips, 17 true, 9 false, Brier 0.2131", () => {
  const corrected = JSON.parse(readFileSync(fileURLToPath(new URL("./runs/2026-12-10-spending-patterns-corrected.json", import.meta.url)), "utf8"));
  const before = Object.fromEntries(score(doc()).map((r) => [r.id, r.value])), results = score(corrected), after = Object.fromEntries(results.map((r) => [r.id, r.value]));
  assert.deepEqual(Object.keys(after).filter((id) => after[id] !== before[id]), ["SP16"]); // the rule changes three statements' figures, and only the one that names the old figures changes its outcome
  assert.equal(before.SP16, true); assert.equal(after.SP16, false); assert.equal(after.SP15, false); assert.equal(after.SP17, false);
  assert.match(results.find((r) => r.id === "SP16").evidence, /79 \/ 38 \/ 67/); assert.match(results.find((r) => r.id === "SP15").evidence, /gpt-oss 1% of 186.*qwen 45% of 341/); assert.match(results.find((r) => r.id === "SP17").evidence, /qwen 68% of 134/);
  near(brier(results), 5.54 / 26, 1e-9); // 5.14 plus (0.7 squared minus 0.3 squared) for SP16
  assert.deepEqual(calibration(results).map((b) => [b.band, b.statements, b.true]), [["50 to 59%", 8, 3], ["60 to 69%", 8, 8], ["70 to 79%", 7, 3], ["80 to 100%", 3, 3]]);
});

test("the table and the command line", () => {
  const text = render(score(doc())); assert.ok(text.includes("| SP1 |") && text.includes("Brier score 0.1977") && text.includes("| Odds given |"));
  const out = []; const stdout = (s) => out.push(s);
  assert.equal(runCli([], { stdout }), 2); assert.ok(out.join("").startsWith("usage:")); out.length = 0;
  assert.equal(runCli([DOC, "--json"], { stdout }), 0); const parsed = JSON.parse(out.join("")); assert.equal(parsed.results.length, 26); near(parsed.brier, 5.14 / 26, 1e-9);
});
