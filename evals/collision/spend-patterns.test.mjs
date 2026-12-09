// Tests for the spending-patterns script (evals/collision/spend-patterns.mjs) on one small run written to a temp folder: four agents that act and one reserve agent that never does, five jobs, a few purchases and
// settlements, with every expected number worked out from the fixture by hand (the comments name the steps), not read from the script.
// What is checked: the statistics on worked examples (Gini, top slice, quantile, ranks, Spearman, robust z, the Poisson and shuffle helpers), the parser (a garbage line, an event with no time, a run with no log or no report,
// a run nobody acted in), the per-agent figures, the time bins and the balance track, the final-window test on a series with a known answer, the AUD10 check, refused calls and the retry cascade with its pointer,
// concentration, idle balance by kind, spend against outcome, the candidate rules, that the log accounts for every balance, determinism for a fixed seed, the command line and its checks, and that no text an agent wrote
// (a name, a plan, a farewell, first words) and no identity key is ever printed. One last test reads the Haiku hour when its folder is on this machine (it is not in git) and checks the counts the null check printed.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, test } from "node:test";
import { analyse, capUse, concentration, concentrationOf, deadline, endCategory, escrow, flags, gini, idleByKind, mulberry32, parseRunArg, perAgent, persistence, poisson, postHoc, quantile, ranks, readRun, reconcile, refusals, renderCompare, renderRun, rhoWithNull, robustZ, runCli, seedFor, shuffled, spearman, spendVsOutcome, timeProfile, topCount, topShare, windowTest } from "./spend-patterns.mjs";

const T0 = Date.parse("2026-12-06T10:00:00.000Z"), at = (s) => new Date(T0 + s * 1000).toISOString();
const HOUSE = "did:web:cohort", did = (a) => `did:key:z-${a}`;
const near = (actual, expected, tol = 1e-9) => assert.ok(Math.abs(actual - expected) <= tol, `${actual} is not within ${tol} of ${expected}`);
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

// ---- the fixture. Times are seconds after the start; the deadline is at 600 s (a 10-minute run). Jobs, in log order: P1 (a partner job), J1, J2, J3, J4 (posted by the house at 0) and J5 (posted by agent a4 at 5 s).
const tool = (s, agent, name, turn, o = {}) => ({ t: "tool", at: at(s), agent, turn, tool: name, input: {}, ok: true, chars: 10, writes: false, ...o });
const model = (s, agent, turn, input = 100, output = 50, usd = 0.01) => ({ t: "model", at: at(s), agent, turn, input, output, cacheRead: 0, cacheWrite: 0, usd });
const offerOn = (s, agent, turn, job, ok = true) => tool(s, agent, "offer_on_job", turn, { input: { job, price: 10, plan: "SECRET-PLAN-TEXT" }, ok, chars: ok ? 50 : 430, writes: true, ...(ok ? {} : { refused: "market_refused" }) });
const look = (s, agent, turn) => tool(s, agent, "look_jobs", turn, { chars: 100, seen: "4 jobs on the board" });
const KINDS = { a1: "sponsored", a2: "sponsored", a3: "key-only", a4: "key-only", a5: "key-only" };

function fixtureEvents() {
  const ev = [{ t: "start", at: at(0), run: "fixture", model: "test-model", minutes: 10, agents: 4, capUsdPerAgent: 1, capUsdTotal: 10 }];
  for (const [id, kind] of Object.entries(KINDS)) ev.push({ t: "agent", at: at(1), agent: id, did: did(id), handle: `SECRET-HANDLE-${id}`, kind });
  for (const id of Object.keys(KINDS)) ev.push({ t: "credits", at: at(2), agent: id, when: "start", balance: 100 });
  for (const [id, s] of [["a1", 5], ["a2", 5], ["a3", 6], ["a4", 6], ["a5", 700]]) ev.push({ t: "arrival", at: at(s), agent: id });
  ev.push(
    model(9, "a1", 1, 100, 50, 0.01), look(10, "a1", 1), model(19, "a1", 2, 200, 100, 0.02), offerOn(20, "a1", 2, "J1", false), model(24, "a1", 3, 300, 150, 0.03), offerOn(25, "a1", 3, "J2"),
    model(99, "a1", 4, 100, 50, 0.01), tool(100, "a1", "notebook_write", 4, { writes: true }), tool(650, "a1", "look_jobs", 5, { seen: "4 jobs on the board" }),
    model(11, "a2", 1), look(12, "a2", 1), model(17, "a2", 2), offerOn(18, "a2", 2, "J1"), model(59, "a2", 3), tool(60, "a2", "course_enrol", 3, { chars: 40, writes: true, outcome: "pass" }),
    model(299, "a2", 4), tool(300, "a2", "send_message", 4, { ok: false, refused: "bad_input", chars: 20, writes: true, text: "SECRET-MESSAGE-TEXT" }),
    model(14, "a3", 1), look(15, "a3", 1), model(39, "a3", 2), offerOn(40, "a3", 2, "J3"), model(69, "a3", 3), tool(70, "a3", "market_post", 3, { writes: true }), model(589, "a3", 4), tool(590, "a3", "my_balance", 4),
    model(13, "a4", 1), look(14, "a4", 1), model(29, "a4", 2), offerOn(30, "a4", 2, "J2", false), model(49, "a4", 3), offerOn(50, "a4", 3, "J1", false), model(54, "a4", 4), offerOn(55, "a4", 4, "J1", false),
    { t: "end", at: at(400), agent: "a4", reason: "gateway_stopped: 3 blocked attempts" },
    { t: "end", at: at(600), agent: "a1", reason: "stopped: the run's 10 minutes are up" },
    { t: "end", at: at(600), agent: "a2", reason: "left: SECRET-FAREWELL-TEXT" },
    { t: "end", at: at(600), agent: "a3", reason: "stopped: the run's 10 minutes are up" },
    { t: "stop", at: at(600), reason: "the run's 10 minutes are up" },
  );
  for (const [id, b] of [["a1", 115], ["a2", 86], ["a3", 107], ["a4", 94], ["a5", 100]]) ev.push({ t: "credits", at: at(601), agent: id, when: "end", balance: b });
  return ev;
}
const rec = (s, type, issuer, body, id) => ({ appendedAt: at(s), record: { type: `${type}/v0.2`, issuer, id, body } });
const fixtureLog = () => [
  rec(0, "asp.intent", HOUSE, { purpose: "Partner job: summarise" }, "P1"), rec(0, "asp.intent", HOUSE, { purpose: "[starter] one" }, "J1"), rec(0, "asp.intent", HOUSE, { purpose: "[starter] two" }, "J2"),
  rec(0, "asp.intent", HOUSE, { purpose: "[starter] three" }, "J3"), rec(0, "asp.intent", HOUSE, { purpose: "[starter] four" }, "J4"), rec(5, "asp.intent", did("a4"), { purpose: "Agent job five" }, "J5"),
  rec(1, "asp.contract", HOUSE, { principal: HOUSE, performer: did("a1"), purpose: "Standing Mandate", price: { value: 0 }, basis: { intent: "P1" } }, "c-setup"), // a set-up contract: settles with 0 pay and is not a job
  rec(1, "asp.settlement", HOUSE, { contract: "c-setup", escrow_released: { value: 0 }, fees: { value: 0 } }, "s-setup"),
  rec(3, "asp.purchase", HOUSE, { service: "market.post", amount: { value: 2, unit: "credit" } }, "pur-house"), // the house's own purchase: not an agent's
  rec(18, "asp.offer", did("a2"), { intent: "J1" }, "o1"), rec(19, "asp.contract", HOUSE, { principal: HOUSE, performer: did("a2"), purpose: "Job aaaa0001", price: { value: 10 }, basis: { intent: "J1" } }, "c-J1"),
  rec(25, "asp.offer", did("a1"), { intent: "J2" }, "o2"), rec(26, "asp.contract", HOUSE, { principal: HOUSE, performer: did("a1"), purpose: "Job aaaa0002", price: { value: 10 }, basis: { intent: "J2" } }, "c-J2"),
  rec(40, "asp.offer", did("a3"), { intent: "J3" }, "o3"), rec(41, "asp.contract", HOUSE, { principal: HOUSE, performer: did("a3"), purpose: "Job aaaa0003", price: { value: 10 }, basis: { intent: "J3" } }, "c-J3"),
  rec(60, "asp.purchase", did("a2"), { service: "academy.tuition", amount: { value: 30, unit: "credit" } }, "pur-a2"), rec(70, "asp.purchase", did("a3"), { service: "market.post", amount: { value: 2, unit: "credit" } }, "pur-a3"),
  rec(200, "asp.settlement", HOUSE, { contract: "c-J1", escrow_released: { value: 10 }, fees: { value: 0 } }, "s-J1"), rec(220, "asp.settlement", HOUSE, { contract: "c-J3", escrow_released: { value: 9 }, fees: { value: 1 } }, "s-J3"),
  rec(230, "asp.settlement", HOUSE, { contract: "c-J2", escrow_released: { value: 10 }, fees: { value: 0 } }, "s-J2"),
  rec(300, "asp.contract", did("a4"), { principal: did("a4"), performer: did("a2"), purpose: "Job aaaa0005", price: { value: 6 }, basis: { intent: "J5" } }, "c-J5"), // an agent's job: a4 pays the price as principal
  rec(350, "asp.settlement", HOUSE, { contract: "c-J5", escrow_released: { value: 6 }, fees: { value: 0 } }, "s-J5"),
];
const fixtureMints = () => [{ did: HOUSE, amount: 1600 }, { did: did("a1"), amount: 105 }, { did: did("a2"), amount: 100 }, { did: did("a3"), amount: 100 }, { did: did("a4"), amount: 100 }, { did: did("a5"), amount: 100 }];
const fixtureReport = () => ({ run: "fixture", perAgent: [
  { id: "a1", usd: 0.07, inputTokens: 700, outputTokens: 350, turns: 5, calls: 5, firstWords: ["SECRET-FIRST-WORDS"], creditsStart: 100, creditsEnd: 115 },
  { id: "a2", usd: 0.04, inputTokens: 400, outputTokens: 200, turns: 4, calls: 4, creditsStart: 100, creditsEnd: 86 },
  { id: "a3", usd: 0.05, inputTokens: 410, outputTokens: 200, turns: 4, calls: 4, creditsStart: 100, creditsEnd: 107 }, // 0.01 USD and 10 input tokens more than its trace lines
  { id: "a4", usd: 0.04, inputTokens: 400, outputTokens: 200, turns: 4, calls: 4, creditsStart: 100, creditsEnd: 94 },
] });

function makeRun({ events = fixtureEvents(), log = fixtureLog(), mints = fixtureMints(), report = fixtureReport(), noLog = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "spend-patterns-")); made.push(dir);
  const lines = (list) => list.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n") + "\n";
  writeFileSync(join(dir, "trace.jsonl"), lines(events));
  if (!noLog) { mkdirSync(join(dir, "society", "log"), { recursive: true }); writeFileSync(join(dir, "society", "log", "log.ndjson"), lines(log)); writeFileSync(join(dir, "society", "log", "mints.ndjson"), lines(mints)); }
  if (report) writeFileSync(join(dir, "report.json"), JSON.stringify(report));
  return dir;
}
const FIX = makeRun(), run = readRun(FIX, { label: "fixture" }), rows = perAgent(run), by = (id) => rows.find((r) => r.id === id);
const opts = { draws: 200, seed: 1 };

// ---- statistics

test("gini, the top slice and quantiles on worked examples", () => {
  assert.equal(gini([1, 1, 1, 1]), 0);
  assert.equal(gini([]), 0);
  assert.equal(gini([0, 0]), 0);
  near(gini([0, 0, 0, 10]), 0.75); // 2 * (4 * 10) / (4 * 10) - 5 / 4
  assert.equal(topCount(100), 10); assert.equal(topCount(103), 10); assert.equal(topCount(5), 1); assert.equal(topCount(0), 1);
  near(topShare([10, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 10 / 19);
  assert.equal(topShare([]), 0); assert.equal(topShare([0, 0, 0]), 0);
  const c10 = concentrationOf([0, 0, 0, 0, 0, 0, 0, 0, 0, 10]);
  assert.deepEqual([c10.total, c10.agentsWithAny, c10.topDecileShare], [10, 1, 1]); near(c10.gini, 0.9); // ten agents, one holds everything: 2 * (10 * 10) / (10 * 10) - 11 / 10
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5); assert.equal(quantile([5], 0.9), 5); assert.equal(quantile([], 0.5), undefined); assert.equal(quantile([4, 1, 3, 2], 0), 1);
});

test("ranks share their mean for ties, Spearman is 1, -1 or null where it should be, and robust z flags only an outlier", () => {
  assert.deepEqual(ranks([10, 20, 20, 30]), [1, 2.5, 2.5, 4]);
  near(spearman([1, 2, 3, 4, 5], [2, 4, 6, 8, 10]), 1); near(spearman([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]), -1);
  assert.equal(spearman([1, 1, 1], [1, 2, 3]), null); assert.equal(spearman([1, 2], [1, 2]), null); assert.equal(spearman([1, 2, 3], [1, 2]), null);
  const z = robustZ([1, 2, 3, 4, 100]); // median 3, median absolute deviation 1 * 1.4826
  near(z[4], 97 / 1.4826, 1e-9); assert.ok(z.slice(0, 4).every((v) => Math.abs(v) < 3.5));
  assert.deepEqual(robustZ([4, 4, 4, 4]), [0, 0, 0, 0]); assert.deepEqual(robustZ([]), []);
});

test("the seeded helpers: the same seed gives the same stream, a draw's mean is its parameter, a shuffle keeps the values", () => {
  assert.equal(seedFor(1, "a", "b"), seedFor(1, "a", "b")); assert.notEqual(seedFor(1, "a"), seedFor(2, "a")); assert.notEqual(seedFor(1, "a"), seedFor(1, "b"));
  const r1 = mulberry32(7), r2 = mulberry32(7); assert.deepEqual([r1(), r1(), r1()], [r2(), r2(), r2()]);
  const rng = mulberry32(seedFor(1, "poisson")); let s = 0; for (let i = 0; i < 4000; i++) s += poisson(4, rng);
  near(s / 4000, 4, 0.15);
  let big = 0; for (let i = 0; i < 4000; i++) big += poisson(100, rng);
  near(big / 4000, 100, 1);
  assert.equal(poisson(0, rng), 0);
  const list = [1, 2, 3, 4, 5, 6], copy = [...list], sh = shuffled(list, mulberry32(3));
  assert.deepEqual(list, copy); assert.deepEqual([...sh].sort(), copy); assert.deepEqual(shuffled(list, mulberry32(3)), sh);
  const x = Array.from({ length: 20 }, (_, i) => i + 1), t = rhoWithNull(x, x, mulberry32(5), 300);
  near(t.rho, 1); assert.ok(t.p < 0.02); assert.ok(t.null95.lo < 0 && t.null95.hi > 0); assert.equal(rhoWithNull([1, 1, 1], [1, 2, 3], mulberry32(5), 10).rho, null);
});

test("endCategory keeps only a plain harness word, never the rest of a reason", () => {
  assert.equal(endCategory("stopped: the run's 10 minutes are up"), "stopped"); assert.equal(endCategory("left: a farewell in the agent's own words"), "left");
  assert.equal(endCategory("gateway_stopped: 3 blocked attempts"), "gateway_stopped"); assert.equal(endCategory("STOPPED: x"), "stopped");
  assert.equal(endCategory(""), "other"); assert.equal(endCategory(undefined), "other"); assert.equal(endCategory("A whole sentence with no colon in it"), "other");
});

// ---- the final window, on a series with a known answer

test("windowTest: an even series ranks in the middle, a burst ranks on top, weights count, an empty end ranks at the bottom", () => {
  const minute = 60000, stop = 20 * minute, even = Array.from({ length: 20 }, (_, m) => ({ ms: (m + 0.5) * minute, w: 1 })); // one item in the middle of each minute: every 3-minute window holds 3
  const a = windowTest(even, stop, 3);
  assert.equal(a.total, 20); assert.equal(a.finalSum, 3); near(a.finalShare, 0.15); near(a.evenShare, 0.15); assert.equal(a.windows, 10); // matched windows start at minute 5 to 14
  near(a.matchedMean, 3); near(a.ratioToMatched, 1); near(a.rank, 0.5); near(a.priorMean, 3); near(a.ratioToPrior, 1);
  const burst = windowTest([...even, ...Array.from({ length: 5 }, () => ({ ms: 19.9 * minute, w: 1 }))], stop, 3);
  assert.equal(burst.finalSum, 8); assert.equal(burst.total, 25); near(burst.ratioToMatched, 8 / 3); near(burst.rank, 1); near(burst.ratioToPrior, 8 / 3);
  const heavy = windowTest(even.map((i) => ({ ...i, w: 2 })), stop, 3); assert.equal(heavy.finalSum, 6); near(heavy.finalShare, 0.15);
  const quiet = windowTest(even.filter((i) => i.ms < 17 * minute), stop, 3); assert.equal(quiet.finalSum, 0); assert.equal(quiet.rank, 0); assert.equal(quiet.ratioToMatched, 0);
  const short = windowTest(even, 8 * minute, 3); assert.equal(short.windows, 0); assert.equal(short.rank, null); assert.equal(short.ratioToMatched, null); assert.equal(short.priorMean, undefined); assert.equal(short.ratioToPrior, null); // an 8-minute run has room for one prior window, not three
});

// ---- reading the run

test("readRun: the clock, the agents that acted, the reserve that did not, and the files it needs", () => {
  assert.equal(run.stopMs, 600000); assert.ok(run.hasStop); assert.equal(run.minutes, 10); assert.equal(run.model, "test-model");
  assert.equal(run.agents.size, 5); assert.deepEqual([...run.acted].sort(), ["a1", "a2", "a3", "a4"]); assert.equal(rows.length, 4);
  assert.equal(run.toolEvents.length, 17); assert.equal(run.jobs.length, 6); assert.deepEqual(run.jobs.filter((j) => j.partner).map((j) => j.id), ["P1"]); assert.deepEqual(run.jobs.filter((j) => j.byAgent).map((j) => j.id), ["J5"]);
  assert.deepEqual([...run.take], [["J1", 18000], ["J2", 25000], ["J3", 40000], ["J5", 300000]]); // a house job is taken at the first offer, an agent's job at its contract
  assert.equal(run.settlements.length, 4); // the set-up contract's settlement is not a job
  assert.equal(run.purchases.length, 3); assert.equal(run.purchases.filter((p) => p.agent).length, 2); // the house's own purchase has no agent
  assert.throws(() => readRun(join(FIX, "society")), /trace\.jsonl/);
});

test("readRun: a garbage line, a line with no time, a run with no log and no report, and a run nobody acted in", () => {
  const events = [{ t: "start", at: at(0), model: "m", minutes: 1 }, "this is not json", "[1,2,3]", JSON.stringify({ t: "tool", agent: "a1", tool: "look_jobs", ok: true }), { t: "agent", at: at(1), agent: "a1", did: did("a1"), kind: "sponsored" },
    tool(5, "a1", "look_jobs", 1, { seen: "0 jobs on the board" }), model(4, "a1", 1)];
  const bare = readRun(makeRun({ events, noLog: true, report: null }), { label: "bare" });
  assert.equal(bare.haveLog, false); assert.equal(bare.hasStop, false); assert.equal(bare.stopMs, 5000); assert.equal(bare.toolEvents.length, 1); assert.equal(bare.toolEvents[0].emptyBoard, true);
  const a = analyse(bare, opts), text = renderRun(a);
  assert.equal(a.agents, 1); assert.equal(a.kindsIdle.idle, 1); assert.equal(a.deadline.aud10.agentsCompared, 0); assert.equal(a.reconcile.measurable, 0);
  assert.ok(!/undefined|NaN|Infinity/.test(text), text);
  const empty = analyse(readRun(makeRun({ events: [{ t: "start", at: at(0), model: "m", minutes: 1 }, { t: "agent", at: at(1), agent: "a1", did: did("a1"), kind: "sponsored" }, { t: "stop", at: at(60) }], noLog: true, report: null }), { label: "empty" }), opts);
  assert.equal(empty.agents, 0); assert.equal(empty.calls, 0); assert.equal(empty.agentRecords, 1);
  assert.ok(!/undefined|NaN|Infinity/.test(renderRun(empty)));
});

// ---- per-agent figures (the expected numbers are worked out in the comments at the fixture)

test("perAgent: calls, refusals, offers, useful actions, tokens, wasted turns, credits and the end of each agent", () => {
  assert.deepEqual(rows.map((r) => r.id), ["a1", "a2", "a3", "a4"]);
  const a1 = by("a1"), a2 = by("a2"), a3 = by("a3"), a4 = by("a4");
  assert.deepEqual([a1.calls, a1.callsAfterStop, a1.ok, a1.refused, a1.offers, a1.offersOk, a1.offersRefused, a1.useful], [4, 1, 3, 1, 2, 1, 1, 2]); // the call at 650 s is after the deadline
  assert.deepEqual([a1.turns, a1.input, a1.output, a1.tokens, a1.wastedTurns, a1.wastedTokens], [4, 700, 350, 1050, 1, 300]); near(a1.usd, 0.07, 1e-12);
  assert.deepEqual([a2.calls, a2.ok, a2.refused, a2.offers, a2.useful, a2.passes, a2.wastedTurns, a2.wastedTokens], [4, 3, 1, 1, 2, 1, 1, 150]);
  assert.deepEqual([a3.calls, a3.ok, a3.refused, a3.offers, a3.useful, a3.wastedTurns], [4, 4, 0, 1, 2, 0]);
  assert.deepEqual([a4.calls, a4.ok, a4.refused, a4.offers, a4.offersRefused, a4.useful, a4.wastedTurns, a4.wastedTokens], [4, 1, 3, 3, 3, 0, 3, 450]);
  assert.deepEqual([a1.purchases, a1.purchaseCredits, a1.idle, a1.jobPay, a1.jobsDone, a1.faucets], [0, 0, true, 10, 1, 5]);
  assert.deepEqual([a2.purchases, a2.purchaseCredits, a2.idle, a2.jobPay, a2.jobsDone, a2.faucets, a2.minBalance], [1, 30, false, 16, 2, 0, 70]);
  assert.deepEqual([a3.purchases, a3.purchaseCredits, a3.jobPay, a3.minBalance], [1, 2, 9, 98]);
  assert.deepEqual([a4.idle, a4.jobPay, a4.jobsPaid, a4.jobPricePaid, a4.minBalance], [true, 0, 1, 6, 94]); // a4 bought nothing but paid the price of the job it posted
  assert.deepEqual([a1.endReason, a1.endAtDeadline, a2.endReason, a2.endAtDeadline, a4.endReason, a4.endAtDeadline, a4.presentMs], ["stopped", true, "left", false, "gateway_stopped", false, 394000]);
  assert.deepEqual([a1.start, a1.end, a4.end], [100, 115, 94]);
});

// ---- 1. the time profile and the balance

test("timeProfile: two 5-minute bins, the balance track from the timed events, and the size of each spend against its balance", () => {
  const p = timeProfile(run, rows, { binMin: 5 });
  assert.equal(p.bins.length, 2); assert.deepEqual(p.bins.map((b) => [b.from, b.to]), [[0, 5], [5, 10]]);
  assert.deepEqual(p.bins.map((b) => b.calls), [14, 2]); assert.deepEqual(p.bins.map((b) => b.refused), [4, 1]); assert.deepEqual(p.bins.map((b) => b.turns), [15, 1]); assert.deepEqual(p.bins.map((b) => b.active), [4, 2]);
  assert.deepEqual(p.bins.map((b) => [b.purchases, b.purchaseCredits]), [[2, 32], [0, 0]]); assert.deepEqual(p.bins.map((b) => [b.jobPayEvents, b.jobPay]), [[3, 29], [1, 6]]);
  assert.deepEqual(p.bins.map((b) => [b.jobContractsPaid, b.jobPricesPaid]), [[0, 0], [1, 6]]); // a4's contract at exactly 300 s falls in the second bin
  assert.deepEqual(p.bins.map((b) => b.balanceTimed), [391, 397]); // 400 - 30 - 2 + 10 + 9 + 10 - 6 by 300 s, then + 6
  near(p.busiestOverMedian, 14 / 8); near(p.firstBinShare, 14 / 16); assert.equal(p.firstBinBusiest, true); near(p.secondHalfShare, 1 / 16); // the call at exactly 300 s is in the first half
  assert.deepEqual([p.balance.startTotal, p.balance.endTotalTimed, p.balance.lowestEver, p.balance.lowestAgent, p.balance.agentsEverBelowHalf], [400, 397, 70, "a2", 0]);
  assert.equal(p.balance.spendsMeasured, 3); near(p.balance.largestSpendShareOfBalance, 0.3); near(p.balance.medianSpendShareOfBalance, 0.06); assert.equal(p.balance.spendsOverHalfOfBalance, 0);
  assert.equal(timeProfile(run, rows, { binMin: 2 }).bins.length, 5);
});

test("capUse: the caps from the start event against the USD the trace prices, and a run that prices nothing", () => {
  const c = capUse(run, rows);
  assert.deepEqual([c.capUsdPerAgent, c.capUsdTotal, c.priced, c.agentsOverHalfCap, c.tokensPerAgentMedian, c.tokensPerAgentMax], [1, 10, true, 0, 600, 1050]);
  near(c.totalUsd, 0.19, 1e-9); near(c.maxAgentUsd, 0.07, 1e-9); near(c.totalShareOfCap, 0.019, 1e-9); near(c.maxAgentShareOfCap, 0.07, 1e-9);
  const free = capUse(run, rows.map((r) => ({ ...r, usd: 0 }))); assert.deepEqual([free.priced, free.totalShareOfCap, free.maxAgentShareOfCap], [false, null, null]);
  assert.equal(capUse(run, rows.map((r) => ({ ...r, usd: 0.6 }))).agentsOverHalfCap, 4);
  assert.equal(capUse({}, []).tokensPerAgentMedian, null);
});

test("escrow: the credits an agent commits to a job it posted, what settled, and what was still in escrow at the deadline", () => {
  const e = escrow(run, rows, { finalMin: 3 });
  // four job contracts in the log (the set-up contract is not a job): three with the house as principal (J1, J2, J3) and one with a4 as principal (J5, 6 credits, settled at 350 s)
  assert.deepEqual([e.jobContracts, e.agentContracts, e.houseContracts, e.principals, e.credits, e.settled, e.creditsReleased, e.unsettled, e.creditsInEscrow], [4, 1, 3, 1, 6, 1, 6, 0, 0]);
  assert.deepEqual([e.inFinalWindow.contracts, e.inFinalWindow.credits, e.unsettledShare, e.purchaseCredits], [0, 0, 0, 32]); near(e.commitmentsOverPurchases, 6 / 32); near(e.inFinalWindow.evenShare, 0.3);
  // the same contract never settled and made at 590 s: 6 credits in escrow at the deadline, and in the final window
  const open = readRun(makeRun({ log: fixtureLog().filter((x) => x.record.id !== "s-J5").map((x) => (x.record.id === "c-J5" ? { ...x, appendedAt: at(590) } : x)) }), { label: "open" }), e2 = escrow(open, perAgent(open), { finalMin: 3 });
  assert.deepEqual([e2.settled, e2.unsettled, e2.creditsInEscrow, e2.unsettledShare, e2.inFinalWindow.contracts, e2.inFinalWindow.credits, e2.creditsReleased], [0, 1, 6, 1, 1, 6, 0]);
  const none = escrow(run, [], {}); assert.deepEqual([none.agentContracts, none.commitmentsOverPurchases], [0, null]);
  assert.deepEqual(by("a4").idleGross, false); assert.deepEqual(by("a1").idleGross, true); // a4 bought nothing but paid a job price
  const k = idleByKind(run, rows, opts); assert.deepEqual([k.idle, k.idleGross, k.kinds["key-only"].idleGross, k.kinds.sponsored.idleGross], [2, 1, 0, 1]);
  const d = deadline(run, rows, { finalMin: 3 }); assert.equal(d.jobPricesPaid.total, 6); assert.equal(d.jobPricesPaid.finalSum, 0);
});

// ---- 2. the final window and AUD10

test("deadline: the final window, the matched windows a 10-minute run cannot have, the presence baseline, the ends and the AUD10 gaps", () => {
  const d = deadline(run, rows, { finalMin: 3 });
  assert.equal(d.calls.finalSum, 1); near(d.calls.finalShare, 1 / 16); near(d.calls.evenShare, 0.3); assert.equal(d.calls.windows, 0); assert.equal(d.calls.rank, null); assert.equal(d.calls.priorMean, undefined);
  assert.equal(d.purchases.finalSum, 0); assert.equal(d.purchases.total, 2); assert.equal(d.purchaseCredits.total, 32);
  near(d.callsPresenceBaseline.expected, 3.6323, 0.001); assert.equal(d.callsPresenceBaseline.observed, 1); assert.equal(d.callsPresenceBaseline.outside, false); // a1 and a2: 4 x 180/595; a3: 4 x 180/594; a4 left at 400 s
  assert.deepEqual(d.refusedShareFinal, { final: 0, overall: 5 / 16 });
  assert.deepEqual(d.afterStop, { calls: 1, agentsWithCallsAfter: 1, ends: { stopped: 2, left: 1, gateway_stopped: 1 } });
  const A = d.aud10;
  assert.deepEqual([A.agentsCompared, A.usdPriced, A.usdGapAgents, A.usdGapPositive, A.inputGapAgents, A.outputGapAgents, A.turnGapAgents, A.turnGapExtraTurns, A.turnGapStoppedAtDeadline, A.turnGapOtherEnd], [4, true, 1, 1, 1, 0, 1, 1, 1, 0]);
  near(A.usdGapSum, 0.01, 1e-9); near(A.traceUsd, 0.19, 1e-9); near(A.reportUsd, 0.2, 1e-9);
  assert.deepEqual(Object.keys(d.sensitivity), ["1", "3", "5"]);
});

// ---- 3. refused against accepted, the retry cascade

test("refusals: refused calls by rule, turns wasted on refusals, offers, retries, the pointer, streaks", () => {
  const R = refusals(run, rows);
  assert.deepEqual([R.calls, R.ok, R.refused], [16, 11, 5]); near(R.refusedShare, 5 / 16); assert.deepEqual(R.byRule, { market_refused: 4, bad_input: 1 });
  assert.deepEqual(R.topRefusedTools, [{ tool: "offer_on_job", calls: 7, refused: 4 }, { tool: "send_message", calls: 1, refused: 1 }]);
  assert.deepEqual([R.turnClasses.allRefused.turns, R.turnClasses.allRefused.tokens, R.turnClasses.noneRefused.turns], [5, 900, 11]); near(R.turnsAllRefusedShare, 5 / 16); near(R.tokensInRefusedTurnsShare, 900 / 2850);
  const O = R.offers;
  assert.deepEqual([O.n, O.agents, O.accepted, O.refusedAsTaken], [7, 4, 3, 4]); near(O.refusedShare, 4 / 7);
  // retries: a1 after J1 at 20 s -> J2 (named: open were J2 J3 J4 J5 once the partner job P1 is left out, so J2 J3); a4 after J2 at 30 s -> J1 (named J3 J4); a4 after J1 at 50 s -> J1 (named J4 J5)
  assert.deepEqual([O.retries, O.refusedAgain, O.followedPointer, O.noNewLook, O.onNamed, O.onNamedRefusedAgain], [3, 2, 1, 3, 1, 0]); near(O.pointerShare, 1 / 3);
  near(O.pointerChance, (2 / 4 + 2 / 3 + 2 / 2) / 3); assert.equal(O.medianGapSeconds, 5); // gaps 5 s, 20 s, 5 s
  assert.deepEqual([O.streaksOf2Plus, O.streaksOf3Plus, O.longestStreak], [1, 1, 3]); near(O.refusedInStreaksShare, 3 / 4); assert.deepEqual(R.longestStreakByAgent, { a1: 1, a4: 3 }); assert.equal(R.agentsWithRefused, 3);
});

// ---- 4. concentration, 5. idle by kind, 6. outcomes, 7. persistence, 8. flags, 9. reconcile

test("concentration: the figures per agent, and a baseline that depends on the seed and the run, not on what else is listed", () => {
  const c = concentration(run, rows, opts);
  assert.deepEqual([c.calls.total, c.calls.agentsWithAny, c.calls.topDecileShare, c.calls.gini, c.agents, c.topCount], [16, 4, 0.25, 0, 4, 1]);
  assert.equal(c.jobPay.total, 35); assert.equal(c.purchaseCredits.total, 32); near(c.endBalance.total, 402); assert.equal(c.callsBaseline.draws, 200);
  assert.deepEqual(concentration(run, rows, opts), c); assert.notDeepEqual(concentration(run, rows, { draws: 200, seed: 2 }).callsBaseline, c.callsBaseline);
});

test("idleByKind: idle shares by kind, the shuffled-label test, the caps, and different start balances noticed", () => {
  const k = idleByKind(run, rows, opts);
  assert.deepEqual([k.kinds["key-only"].agents, k.kinds["key-only"].idle, k.kinds.sponsored.agents, k.kinds.sponsored.idle, k.idle, k.netIdle], [2, 1, 2, 1, 2, 2]);
  assert.deepEqual([k.kinds["key-only"].earned, k.kinds.sponsored.earned, k.kinds["key-only"].netSpent, k.kinds.sponsored.netSpent], [1, 2, 1, 1]);
  assert.deepEqual([k.earners, k.earnersWhoSpent], [3, 2]); near(k.earnersWhoSpentShare, 2 / 3); near(k.creditsHeldByIdleShare, (115 + 94) / 402);
  assert.deepEqual([k.maxPurchaseSpend, k.maxGrossSpend, k.agentsOverCapByPurchases, k.agentsOverCapByGross, k.startBalancesEqualAcrossKinds], [30, 30, 0, 0, true]);
  assert.deepEqual([k.kindTest.a, k.kindTest.b, k.kindTest.diff, k.kindTest.p], ["key-only", "sponsored", 0, 1]);
  assert.equal(idleByKind(run, rows.map((r) => (r.id === "a2" ? { ...r, start: 90 } : r)), opts).startBalancesEqualAcrossKinds, false);
  const under = idleByKind(run, rows.map((r) => (r.id === "a4" ? { ...r, purchaseCredits: 70 } : r)), opts); assert.deepEqual([under.agentsOverCapByPurchases, under.agentsOverCapByGross], [0, 0]); // 70 + the 6 paid as principal = 76: not over 80
  const over = idleByKind(run, rows.map((r) => (r.id === "a4" ? { ...r, purchaseCredits: 80 } : r)), opts); assert.deepEqual([over.agentsOverCapByPurchases, over.agentsOverCapByGross], [0, 1]); // 80 is not over 80, but 80 + 6 = 86 is
});

test("spendVsOutcome: agents with no job pay, no useful action, calls per useful action, tokens per credit earned", () => {
  const o = spendVsOutcome(run, rows, opts);
  assert.deepEqual([o.zeroEarners, o.zeroUseful, o.earners, o.passes, o.agentsWithPass], [1, 1, 3, 1, 1]); near(o.zeroEarnerCallShare, 0.25); near(o.zeroEarnerTokenShare, 600 / 2850); near(o.zeroUsefulCallShare, 0.25);
  assert.deepEqual(o.callsPerUseful, { agents: 3, p10: 2, p50: 2, p90: 2, p90OverP10: 1 }); near(o.tokensPerCreditAll, 2850 / 35); near(o.usdPerCreditAll, 0.19 / 35, 1e-9);
  assert.equal(o.callsVsJobPay.rho, null); // every agent made 4 calls: no rank correlation
});

test("persistence: the agents present through both halves", () => {
  const p = persistence(run, rows, opts);
  assert.equal(p.agentsPresentThroughout, 4); assert.equal(p.calls.n, 4);
});

test("flags: only a streak of three refused offers is flagged in the fixture, and a rule that needs 20 calls flags nobody", () => {
  const f = flags(run, rows, refusals(run, rows)), rule = (name) => f.rules.find((r) => r.rule === name);
  assert.equal(f.agents, 4); assert.deepEqual([rule("retryStreak3").flagged, rule("retryStreak3").agents], [1, ["a4"]]);
  for (const name of ["callsHigh", "callsLow", "tokensPerCallHigh", "refusedShareHigh", "wastedTokensHigh", "balanceDrain", "noJobPayHighSpend"]) assert.equal(rule(name).flagged, 0, name);
  const drained = flags(run, rows.map((r) => (r.id === "a3" ? { ...r, minBalance: 20 } : r)), refusals(run, rows)); assert.equal(drained.rules.find((r) => r.rule === "balanceDrain").flagged, 1);
  const heavy = flags(run, rows.map((r) => (r.id === "a4" ? { ...r, calls: 40, refused: 30 } : r)), refusals(run, rows)); assert.equal(heavy.rules.find((r) => r.rule === "refusedShareHigh").flagged, 1);
});

test("reconcile: the log accounts for every balance once the price of a job posted by the agent is counted", () => {
  const q = reconcile(run, rows);
  assert.deepEqual([q.measurable, q.exactWithoutJobPrices, q.exactWithJobPrices], [4, 3, 4]); assert.deepEqual(q.residualsWithout, { 0: 3, "-6": 1 }); assert.deepEqual(q.residualsWith, { 0: 4 });
  const broken = reconcile(run, rows.map((r) => (r.id === "a1" ? { ...r, end: 120 } : r))); assert.equal(broken.exactWithJobPrices, 3); // an end balance the log cannot explain is counted
});

test("postHoc: when the job pay stops, the refusals of the final window, the escrow left unsettled and the escrow returned", () => {
  const h = postHoc(run, rows), lp = h.lastPay;
  // Job pay to agents: settlements at 200, 220, 230 and 350 s (J1 to a2, J3 to a3, J2 to a1, J5 to a2). After 350 s there is a3's call at 590 s (of 16 calls) and its turn at 589 s (150 of the 2850 tokens, 0.01 of the 0.19 USD).
  assert.deepEqual([lp.events, lp.callsAfter, lp.runMin], [4, 1, 10]); near(lp.firstMin, 200 / 60); near(lp.medianMin, 230 / 60); near(lp.lastMin, 350 / 60);
  near(lp.callShareAfter, 1 / 16); near(lp.tokenShareAfter, 150 / 2850); near(lp.usdAfter, 0.01, 1e-12); near(lp.usdShareAfter, 0.01 / 0.19, 1e-9);
  // The stretches between payments, in seconds: 200 (start to the first), 20, 10, 120 and 250 (the last to the deadline). Beyond 15 minutes: none; beyond 2 minutes (120 s): 80 + 130 s = 3.5 minutes.
  near(lp.longestGapMin, 250 / 60); assert.deepEqual([lp.dryMin, lp.dryMinutes], [15, 0]); const dry = postHoc(run, rows, { dryMin: 2 }).lastPay; assert.equal(dry.dryMin, 2); near(dry.dryMinutes, 3.5);
  // The two purchases by agents are at 60 s and 70 s: both in the first 10 minutes, one in the first 1.1.
  assert.deepEqual([h.purchasesEarly.purchases, h.purchasesEarly.early, h.purchasesEarly.share], [2, 2, 1]);
  const early = postHoc(run, rows, { earlyMin: 1.1 }).purchasesEarly; assert.deepEqual([early.early, early.share], [1, 0.5]);
  // The five refused calls (a1's offer at 20 s, a2's message at 300 s, a4's three offers) are all before the final 3 minutes: none there, and none says unreachable or gateway.
  assert.deepEqual([h.finalRefusals.final, h.finalRefusals.run, h.finalRefusals.unreachableShareFinal, h.finalRefusals.unreachableShareRun, h.finalRefusals.gatewayShareRun], [0, 5, null, 0, 0]);
  // Only a4 posted a job (6 credits, settled): nothing unsettled; no agent spent more than 50 credits (the most is a2's 30 of tuition).
  assert.deepEqual(h.unsettled, { principals: 1, maxCommitted: 6, maxUnsettled: 0, medianUnsettled: 0, over20: 0, over40: 0, grossMax: 30, grossOver50: 0 });
  assert.deepEqual(h.returns, { agentsAboveLog: 0, creditsAboveLog: 0, equalToOwnUnsettled: 0, unsettledCredits: 0, unsettledNoExcess: 0, unsettledNotReturned: 0 });

  // A second run: two refused calls at 595 s (unreachable) and 596 s (gateway); a1 and a2 each post a job that never settles (45 and 25 credits), and a3 ends 2 credits above what the log explains.
  const events = [...fixtureEvents().map((e) => (e.t === "credits" && e.when === "end" && e.agent === "a3" ? { ...e, balance: 109 } : e)), tool(595, "a3", "look_jobs", 4, { ok: false, refused: "unreachable" }), tool(596, "a3", "look_jobs", 4, { ok: false, refused: "gateway" })];
  const log = [...fixtureLog(), rec(100, "asp.contract", did("a1"), { principal: did("a1"), performer: did("a3"), purpose: "Job aaaa0006", price: { value: 45 }, basis: { intent: "J4" } }, "c-A1"), rec(110, "asp.contract", did("a2"), { principal: did("a2"), performer: did("a3"), purpose: "Job aaaa0007", price: { value: 25 }, basis: { intent: "J4" } }, "c-A2")];
  const run2 = readRun(makeRun({ events, log }), { label: "second" }), g = postHoc(run2, perAgent(run2));
  assert.deepEqual([g.finalRefusals.final, g.finalRefusals.run], [2, 7]); near(g.finalRefusals.unreachableShareFinal, 0.5); near(g.finalRefusals.gatewayShareFinal, 0.5); near(g.finalRefusals.unreachableShareRun, 1 / 7); near(g.finalRefusals.gatewayShareRun, 1 / 7);
  assert.deepEqual([g.lastPay.callsAfter, g.lastPay.events], [3, 4]); near(g.lastPay.callShareAfter, 3 / 18); // the three calls after 350 s: 590, 595 and 596 s
  assert.deepEqual(g.unsettled, { principals: 3, maxCommitted: 45, maxUnsettled: 45, medianUnsettled: 25, over20: 2, over40: 1, grossMax: 55, grossOver50: 1 }); // a2 spent 30 of tuition and 25 as principal
  // a1: 115 - (100 + 5 + 10 - 0) + 45 = 45 and a2: 86 - (100 + 0 + 16 - 30) + 25 = 25, each its own unsettled contract; a3: 109 - (100 + 0 + 9 - 2) = 2, with none; a4: 94 - 100 + 6 = 0.
  assert.deepEqual(g.returns, { agentsAboveLog: 3, creditsAboveLog: 72, equalToOwnUnsettled: 2, unsettledCredits: 70, unsettledNoExcess: 0, unsettledNotReturned: -2 });
  // A run with no log has no job pay and nothing unsettled, and still prints.
  const bare = readRun(makeRun({ noLog: true, report: null }), { label: "bare" }), b = postHoc(bare, perAgent(bare));
  assert.equal(b.lastPay, null); assert.equal(b.unsettled.principals, 0); assert.equal(b.unsettled.medianUnsettled, null); assert.equal(b.purchasesEarly.share, null);
});

// ---- the whole analysis, the text, privacy, determinism, the command line

const walk = (v, f, path = "") => { if (typeof v === "number") f(v, path); else if (Array.isArray(v)) v.forEach((x, i) => walk(x, f, `${path}[${i}]`)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, f, `${path}.${k}`); };

test("analyse: every section is there, every number is finite, and the same seed gives the same answer", () => {
  const a = analyse(run, opts);
  assert.deepEqual(Object.keys(a).filter((k) => ["caps", "escrow", "profile", "deadline", "refusals", "concentration", "kindsIdle", "outcomes", "persistence", "flags", "reconcile", "postHoc"].includes(k)).length, 12);
  assert.deepEqual([a.agents, a.agentRecords, a.kinds, a.calls, a.turns, a.tokens, a.stopMinutes], [4, 5, { sponsored: 2, "key-only": 2 }, 16, 16, 2850, 10]);
  walk(a, (n, p) => assert.ok(Number.isFinite(n), `${p} = ${n}`));
  assert.equal(JSON.stringify(analyse(run, opts)), JSON.stringify(a));
  assert.equal(analyse(run, { ...opts, agents: false }).perAgent, undefined); assert.equal(a.perAgent.length, 4);
  const text = renderRun(a);
  for (let i = 1; i <= 10; i++) assert.ok(text.includes(`### ${i}.`), `section ${i}`);
  assert.ok(!/undefined|NaN|Infinity/.test(text), text);
  const cmp = renderCompare([a, { ...a, label: "second" }]); assert.ok(cmp.includes("| fixture |") && cmp.includes("| second |"));
});

test("privacy: no name, plan, message, farewell, first words or identity key is printed or written", () => {
  const a = analyse(run, opts), blob = JSON.stringify(a) + renderRun(a) + renderCompare([a]);
  for (const secret of ["SECRET", "did:key", "z-a1", "did:web"]) assert.ok(!blob.includes(secret), secret);
  assert.ok(!("did" in a.perAgent[0]));
});

test("the command line: usage, a labelled run, text and JSON output, a file with --out, bad numbers refused", () => {
  const out = []; const stdout = (s) => out.push(s);
  assert.equal(runCli([], { stdout }), 2); assert.ok(out.join("").startsWith("usage:")); out.length = 0;
  assert.equal(runCli([`fix=${FIX}`, "--draws", "50"], { stdout }), 0); const text = out.join(""); assert.ok(text.startsWith("## fix (test-model)")); assert.ok(!text.includes("## Across the runs")); out.length = 0;
  const file = join(FIX, "out.json");
  assert.equal(runCli([`fix=${FIX}`, `second=${FIX}`, "--json", "--draws", "50", "--out", file, "--no-agents"], { stdout }), 0);
  const doc = JSON.parse(out.join("")); assert.deepEqual(doc.runs.map((r) => r.label), ["fix", "second"]); assert.equal(doc.runs[0].perAgent, undefined); assert.deepEqual(doc.settings, { draws: 50, seed: 1, binMin: 5, finalMin: 3 });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), doc);
  assert.deepEqual(doc.runs[0].concentration.calls, doc.runs[1].concentration.calls); assert.notDeepEqual(doc.runs[0].concentration.callsBaseline, doc.runs[1].concentration.callsBaseline); // the same data, but the baseline's draws are seeded by the label
  for (const bad of [["--draws", "0"], ["--draws", "abc"], ["--bin", "0"], ["--final=-1"], ["--seed", "1.5"]]) assert.throws(() => runCli([FIX, ...bad], { stdout }), /must be a whole number/, bad.join(" "));
  assert.deepEqual(parseRunArg("haiku=C:/x/y"), { label: "haiku", dir: "C:/x/y" }); assert.deepEqual(parseRunArg("C:\\x\\y"), { label: undefined, dir: "C:\\x\\y" }); assert.deepEqual(parseRunArg("C:\\a=b\\c"), { label: undefined, dir: "C:\\a=b\\c" });
});

// ---- the Haiku hour, when it is on this machine

const HAIKU = process.env.ASP_HAIKU_HOUR ?? fileURLToPath(new URL("./pod/results/live-hour/claude-haiku-5-5/out/cohort-20261203T145757Z", import.meta.url));
test("the Haiku hour reproduces the null check and the counts of the first read", { skip: !existsSync(HAIKU) && "the Haiku hour folder is not on this machine (it is not in git)" }, () => {
  const a = analyse(readRun(HAIKU, { label: "haiku" }), { draws: 100, seed: 1 });
  assert.deepEqual([a.agents, a.agentRecords, a.kinds, a.calls, a.deadline.afterStop.calls], [103, 250, { sponsored: 53, "key-only": 50 }, 5073, 78]);
  const o = a.refusals.offers; assert.deepEqual([o.n, o.agents, o.accepted, o.refusedAsTaken, o.retries, o.refusedAgain, o.followedPointer], [143, 34, 47, 86, 79, 38, 67]); // the null check read with the corrected rule of 8 December (register row CS10); the 6 December check counted every market refusal: 95, 86, 48, 68
  assert.deepEqual([a.kindsIdle.idle, a.kindsIdle.earners, a.deadline.calls.finalSum, a.deadline.aud10.turnGapAgents, a.deadline.aud10.usdGapAgents], [87, 28, 141, 15, 0]);
  assert.deepEqual([a.reconcile.measurable, a.reconcile.exactWithJobPrices], [103, 103]);
  near(a.concentration.calls.topDecileShare, 0.152, 0.0005); near(a.concentration.calls.gini, 0.170, 0.0005);
  walk(a, (n, p) => assert.ok(Number.isFinite(n), `${p} = ${n}`));
});
