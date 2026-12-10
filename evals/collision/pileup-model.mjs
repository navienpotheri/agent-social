// A small model of the offer pile-up, built from what ten-agent live runs measured, checked against those runs, and used to write down what a 100-agent run should show BEFORE it is run (evals/collision/PREDICTIONS-100.md).
// It is a model, not a measurement: it says what follows if agents at 100 behave as agents at 10 did, on the board the engine builds for 100.
//   node evals/collision/pileup-model.mjs                 the check against the ten-agent runs, then the predictions for 25, 50 and 100 agents
//   node evals/collision/pileup-model.mjs --agents 100 --draws 3000 --seed 5
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { bootWorld } from "../../packages/asp-cli/src/cohort/world.ts";
import { mulberry32 } from "./probe.mjs";

/**
 * Measured on six live runs of ten agents arriving together (three with messages on, three with them off; the two behave alike here), Claude Haiku 5.5, 2 December 2026
 * (evals/collision/runs/2026-12-02-live-set.md; measured by calibrate-pileup.mjs's method: first offers from the traces, retries from each agent's own log).
 */
export const CALIBRATION = {
  runs: 6, agentsPerRun: 10,
  /** Agents that ever made a first offer in the run: 6, 3, 6, 5, 7, 5 of ten. All of them did so in the first 15 seconds. */
  firstOffersPerAgent: 32 / 60,
  /** Seconds from the start to each of those 32 first offers. */
  firstOfferSeconds: [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 7, 8, 8, 9, 10, 12, 12],
  /** Of the first offers made while "Name the three institutions" (first in the board's order) was still open at the agent's last look, 27 of 28 went to it; after it was taken, none could (4 chose other jobs). */
  shareOnTopJob: 27 / 28,
  /** Of 40 refusals, the agent's next offer went to the first named job 22 times, the second 18 times, another job never, and every refused agent offered again. */
  shareFirstNamed: 22 / 40,
  /**
   * Seconds from the last time the agent saw the jobs (a look_jobs result in 31 of 32 cases) to its first offer. This is the window in which another agent's offer can take the job it has chosen:
   * longer than a retry, because the agent reads the whole board first.
   */
  viewToOfferSeconds: [1.4, 1.66, 1.66, 1.78, 1.91, 1.93, 1.94, 2.06, 2.1, 2.16, 2.21, 2.28, 2.29, 2.34, 2.6, 2.61, 2.64, 2.8, 2.82, 2.88, 2.89, 2.92, 2.97, 3, 3.1, 3.11, 3.48, 3.56, 4.14, 4.31, 7.34, 8.93],
  /** Seconds from a refusal to the same agent's next offer (one model turn); 39 of 40 within 5 s, one after 126 s. */
  retryDelaySeconds: [1.11, 1.11, 1.11, 1.14, 1.16, 1.18, 1.21, 1.22, 1.24, 1.28, 1.28, 1.3, 1.31, 1.33, 1.33, 1.33, 1.35, 1.36, 1.36, 1.36, 1.39, 1.4, 1.43, 1.44, 1.44, 1.44, 1.45, 1.47, 1.47, 1.48, 1.48, 1.49, 1.49, 1.5, 1.51, 1.52, 1.55, 1.63, 1.88],
  quietShare: 1 / 40, quietSeconds: 126,
};
/** What the ten-agent runs showed, for the check: refusals as taken per run (together, messages on and off), and the largest pile-up in a 3 s window. */
export const OBSERVED_AT_10 = { refusals: [8, 2, 9, 7, 11, 3], pileUp: [5, 3, 4, 4, 6, 3], staggeredRefusals: [0, 0, 0] };

/** The board the engine builds for `n` agents, in release order: level, pay, whether it is a partner job. Built by the engine itself, offline. */
export async function boardFor(n) {
  const dir = mkdtempSync(join(tmpdir(), "asp-model-"));
  const w = await bootWorld({ dir, hardJobs: true });
  try {
    const a = await w.enrol(0, "agent-01");
    await w.api.market.enrolStandalone(a);
    await w.api.market.scaleFor(n);
    const open = await w.api.market.openJobList(a, 1_000_000);
    return open.map((j, i) => ({ i, partner: !!j.partner, level: w.api.market.jobMeta(j.job)?.level ?? 2, pay: j.budget, name: String(j.purpose).replace(/^\[starter\] /, "").slice(0, 40) }));
  } finally { await w.close(); try { rmSync(dir, { recursive: true, force: true }); } catch { /* the folder is a temporary one */ } }
}

class Heap {
  constructor() { this.a = []; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].t <= a[i].t) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].t < a[m].t) m = l; if (r < a.length && a[r].t < a[m].t) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

/**
 * One run. Events in time order: an agent chooses a job from the board as it stands at that moment, makes its offer one model turn later, and the house takes the first offer on a job; a refused agent is told the first two
 * open jobs in release order (baseline) or two jobs drawn at random for it (arm "random-names"), and offers on one of them one turn later.
 * `firstChoice`: "board" = with probability `shareOnTopJob` the first open job in the board's order (level, then release order), else one of the next five; "agenda" = the easier of the first two open jobs in release order.
 */
export function simulate({ board, agents, arm = "baseline", firstChoice = "board", calibration = CALIBRATION, rng, stagger = 0, latency = 1, goesFirst = calibration.firstOffersPerAgent, onTop = calibration.shareOnTopJob, horizon = 600 }) {
  const jobs = board.filter((j) => !j.partner).map((j) => ({ ...j, taken: false }));
  const boardOrder = [...jobs].sort((a, b) => a.level - b.level || a.i - b.i);
  const pick = (xs) => xs[Math.floor(rng() * xs.length)];
  const turn = () => pick(calibration.retryDelaySeconds) * latency;
  const open = (list) => list.filter((j) => !j.taken);
  const heap = new Heap();
  const offers = [], acceptedAt = new Map(), refusedBy = new Map(), gaveUp = new Set();
  for (let a = 0; a < agents; a++) {
    if (rng() >= goesFirst) continue;
    const offerAt = pick(calibration.firstOfferSeconds) * latency + stagger * a, gap = pick(calibration.viewToOfferSeconds) * latency;
    heap.push({ t: Math.max(0, offerAt - gap), kind: "choose", a, gap: Math.min(gap, offerAt) });
  }
  const choose = () => {
    const o = open(boardOrder);
    if (!o.length) return undefined;
    if (firstChoice === "agenda") {
      const two = open(jobs).slice(0, 2);
      if (rng() < onTop) return [...two].sort((x, y) => x.level - y.level || x.pay - y.pay)[0];
      return pick(open(jobs).slice(0, 6));
    }
    if (rng() < onTop) return o[0];
    return pick(o.slice(1, 6).length ? o.slice(1, 6) : o);
  };
  while (heap.size) {
    const e = heap.pop();
    if (e.t > horizon) break;
    if (e.kind === "choose") {
      const j = choose();
      if (!j) { gaveUp.add(e.a); continue; }
      heap.push({ t: e.t + e.gap, kind: "offer", a: e.a, job: j });
    } else {
      const j = e.job;
      if (!j.taken) { j.taken = true; acceptedAt.set(e.a, e.t); offers.push({ t: e.t, a: e.a, job: j.i, ok: true }); continue; }
      offers.push({ t: e.t, a: e.a, job: j.i, ok: false });
      refusedBy.set(e.a, (refusedBy.get(e.a) ?? 0) + 1);
      const left = open(jobs).filter((x) => x !== j);
      if (!left.length) { gaveUp.add(e.a); continue; }
      let next;
      if (arm === "random-names") next = pick(left);
      else { const named = left.slice(0, 2); next = named.length === 1 || rng() < calibration.shareFirstNamed ? named[0] : named[1]; }
      heap.push({ t: e.t + (rng() < calibration.quietShare ? calibration.quietSeconds : turn()), kind: "offer", a: e.a, job: next });
    }
  }
  const refused = offers.filter((o) => !o.ok), byJob = new Map();
  for (const o of offers) { if (!byJob.has(o.job)) byJob.set(o.job, []); byJob.get(o.job).push(o.t); }
  let pile = 0;
  for (const ts of byJob.values()) for (let i = 0; i < ts.length; i++) pile = Math.max(pile, ts.filter((t) => t >= ts[i] && t <= ts[i] + 3).length);
  const holding = (s) => [...acceptedAt.values()].filter((t) => t <= s).length;
  return { refusals: refused.length, refusalsFirstMinute: refused.filter((o) => o.t <= 60).length, pileUp: pile, offers: offers.length, holding: holding(horizon), holding60: holding(60), holding300: holding(300), tried: new Set(offers.map((o) => o.a)).size, mostRefusedOneAgent: Math.max(0, ...refusedBy.values()), gaveUp: gaveUp.size };
}

const quantile = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * s.length)))]; };
export const summary = (xs) => ({ mean: xs.reduce((a, b) => a + b, 0) / xs.length, p05: quantile(xs, 0.05), median: quantile(xs, 0.5), p95: quantile(xs, 0.95) });

/** Many runs at the measured values only (noise from the agents' own variation). */
export function atMeasured({ board, agents, arm, firstChoice = "board", runs = 2000, seed = 1, stagger = 0 }) {
  const rng = mulberry32(seed), out = [];
  for (let r = 0; r < runs; r++) out.push(simulate({ board, agents, arm, firstChoice, rng, stagger }));
  return out;
}
/** Many runs with the uncertain values drawn too: the share of agents that go for a job early, the share that take the top job, the speed of the agents under load, and which choice rule holds. */
export function withUncertainty({ board, agents, arm, runs = 3000, seed = 1 }) {
  const rng = mulberry32(seed), out = [];
  for (let r = 0; r < runs; r++) {
    const goesFirst = 0.40 + 0.25 * rng(), onTop = 0.85 + 0.15 * rng(), latency = 1 + 1.0 * rng(), firstChoice = rng() < 0.5 ? "board" : "agenda";
    out.push(simulate({ board, agents, arm, firstChoice, rng, goesFirst, onTop, latency }));
  }
  return out;
}

const f = (s, d = 0) => `${s.median.toFixed(d)} (${s.p05.toFixed(d)} to ${s.p95.toFixed(d)})`;
async function main() {
  const { values: v } = parseArgs({ options: { agents: { type: "string" }, draws: { type: "string", default: "3000" }, seed: { type: "string", default: "1" } } });
  const draws = Number(v.draws), seed = Number(v.seed);
  const sizes = v.agents ? [Number(v.agents)] : [25, 50, 100];
  if (!v.agents) {
    const b10 = await boardFor(10), runs = atMeasured({ board: b10, agents: 10, arm: "baseline", runs: draws, seed }), st = atMeasured({ board: b10, agents: 10, arm: "baseline", runs: draws, seed, stagger: 10 });
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    console.log("## Check against the ten-agent runs (measured values only)\n");
    console.log("| | Model: median (5th to 95th percentile) | Observed, six runs |\n|---|---|---|");
    console.log(`| Refused offers per run, together | ${f(summary(runs.map((r) => r.refusals)))} | ${OBSERVED_AT_10.refusals.join(", ")} (mean ${mean(OBSERVED_AT_10.refusals).toFixed(1)}) |`);
    console.log(`| Biggest pile-up in 3 s | ${f(summary(runs.map((r) => r.pileUp)))} | ${OBSERVED_AT_10.pileUp.join(", ")} (mean ${mean(OBSERVED_AT_10.pileUp).toFixed(1)}) |`);
    console.log(`| Refused offers per run, one agent every 10 s | ${f(summary(st.map((r) => r.refusals)))} | ${OBSERVED_AT_10.staggeredRefusals.join(", ")} |`);
    console.log("");
  }
  for (const n of sizes) {
    const board = await boardFor(n);
    console.log(`## ${n} agents: the board has ${board.filter((j) => !j.partner).length} solo jobs and ${board.filter((j) => j.partner).length} partner jobs\n`);
    console.log("| Arm | Refused offers in all | Of them in the first minute | Biggest pile-up in 3 s | Agents holding a job at 1 min | at 5 min | Agents that never got one | Most refusals on one agent |\n|---|---|---|---|---|---|---|---|");
    for (const arm of ["baseline", "random-names"]) {
      const rs = withUncertainty({ board, agents: n, arm, runs: draws, seed });
      console.log(`| ${arm} | ${f(summary(rs.map((r) => r.refusals)))} | ${f(summary(rs.map((r) => r.refusalsFirstMinute)))} | ${f(summary(rs.map((r) => r.pileUp)))} | ${f(summary(rs.map((r) => r.holding60)))} | ${f(summary(rs.map((r) => r.holding300)))} | ${f(summary(rs.map((r) => n - r.holding)))} | ${f(summary(rs.map((r) => r.mostRefusedOneAgent)))} |`);
    }
    console.log("");
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
