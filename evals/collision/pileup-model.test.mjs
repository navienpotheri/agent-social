// Tests of the pile-up model (evals/collision/pileup-model.mjs): it reproduces the ten-agent runs it was built from, the staggered result, and the two facts the predictions rest on. Offline; a few seconds.
//   node --test evals/collision/pileup-model.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { OBSERVED_AT_10, atMeasured, boardFor, simulate, summary, withUncertainty, CALIBRATION } from "./pileup-model.mjs";
import { mulberry32 } from "./probe.mjs";

const boards = {};
const board = async (n) => (boards[n] ??= await boardFor(n));

test("the board the engine builds: 19 jobs for ten agents, 52 for a hundred (44 solo), and the first jobs are the same", async () => {
  const b10 = await board(10), b100 = await board(100);
  assert.equal(b10.length, 19); assert.equal(b100.length, 52);
  assert.equal(b100.filter((j) => !j.partner).length, 44);
  assert.deepEqual(b100.slice(0, 19).map((j) => j.name), b10.map((j) => j.name));
  assert.equal(b10[1].level, 1); assert.match(b10[1].name, /Name the three institutions/);
});

test("at ten agents arriving together the model gives pile-ups and refusals of the size the six live runs showed, and none when they arrive ten seconds apart", async () => {
  const b = await board(10), runs = atMeasured({ board: b, agents: 10, arm: "baseline", runs: 1500, seed: 1 }), st = atMeasured({ board: b, agents: 10, arm: "baseline", runs: 1500, seed: 1, stagger: 10 });
  const ref = summary(runs.map((r) => r.refusals)), pile = summary(runs.map((r) => r.pileUp));
  // every observed pile-up is inside the model's 5th to 95th percentile, and so is every observed refusal count but the largest (12, at the 95th)
  for (const p of OBSERVED_AT_10.pileUp) assert.ok(p >= pile.p05 && p <= pile.p95, `pile-up ${p} in ${pile.p05} to ${pile.p95}`);
  for (const r of OBSERVED_AT_10.refusals.filter((x) => x < 12)) assert.ok(r >= ref.p05 && r <= ref.p95, `refusals ${r} in ${ref.p05} to ${ref.p95}`);
  // and it runs low, which the predictions say: its mean is below the observed mean
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(mean(runs.map((r) => r.refusals)) < mean(OBSERVED_AT_10.refusals), "the model's mean refusals are below the observed mean");
  assert.ok(mean(runs.map((r) => r.refusals)) > 0.5 * mean(OBSERVED_AT_10.refusals), "but not by more than half");
  assert.ok(mean(st.map((r) => r.refusals)) < 0.3, "staggered arrivals leave almost no refusals");
});

test("at a hundred agents the baseline's refusals grow faster than the agents and random names removes most of them without touching the first-choice pile-up", async () => {
  const out = {};
  for (const n of [10, 25, 50, 100]) { const b = await board(n); for (const arm of ["baseline", "random-names"]) out[`${arm}${n}`] = withUncertainty({ board: b, agents: n, arm, runs: 600, seed: 9 }); }
  const per = (k, n) => summary(out[k].map((r) => r.refusals)).median / n;
  assert.ok(per("baseline100", 100) > 2.5 * per("baseline25", 25) && per("baseline100", 100) > 5 * per("baseline10", 10), "per agent refusals grow with the number of agents");
  const base = summary(out.baseline100.map((r) => r.refusals)).median, rnd = summary(out["random-names100"].map((r) => r.refusals)).median;
  assert.ok(rnd < 0.3 * base, `random names ${rnd} against baseline ${base}`);
  const pb = summary(out.baseline100.map((r) => r.pileUp)).median, pr = summary(out["random-names100"].map((r) => r.pileUp)).median;
  assert.ok(Math.abs(pb - pr) <= 0.3 * pb, `the biggest pile-up is the same in both arms (${pb}, ${pr})`);
  // the board is the limit: no more agents hold a job than there are solo jobs
  for (const r of [...out.baseline100, ...out["random-names100"]]) assert.ok(r.holding <= 44);
  assert.ok(summary(out.baseline100.map((r) => r.holding)).median >= 38, "nearly all the solo jobs are taken");
});

test("the model is repeatable from a seed and its inputs are the measured ones", async () => {
  const b = await board(25), a = simulate({ board: b, agents: 25, rng: mulberry32(4) }), c = simulate({ board: b, agents: 25, rng: mulberry32(4) });
  assert.deepEqual(a, c);
  assert.equal(CALIBRATION.firstOfferSeconds.length, 32); assert.equal(CALIBRATION.viewToOfferSeconds.length, 32); assert.equal(CALIBRATION.retryDelaySeconds.length, 39);
  assert.ok(Math.abs(CALIBRATION.shareFirstNamed - 0.55) < 1e-9 && Math.abs(CALIBRATION.firstOffersPerAgent - 32 / 60) < 1e-9);
});
