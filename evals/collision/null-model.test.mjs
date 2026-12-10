// Tests for the null model (evals/collision/null-model.mjs) on small runs written to a temp folder: a handful of agents and jobs, with every expected number worked out from the fixture, not read from the reader.
// What is checked: the parser (a malformed line, an event with no time, a look that failed or showed nothing), the take times, the stale-or-race classes, the pointer test, the pile-up pairs and their mix, the first-wave selection,
// the replayed background, a one-job board (every first offer after the first is refused in every draw), a very wide board (the null refuses almost nothing), determinism for a fixed seed, the "not applicable" branch, the conditions,
// the sums by condition, and that no text an agent wrote is printed. One last test reads the Haiku hour when its folder is on this machine (it is not in git) and checks the counts the first prototype printed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { analyse, byCondition, conditionOf, decompose, firstWave, openAt, pairNull, pilePairs, pointerTest, readRun, renderRun, runCli, seedFor, shownAt, staleOrRace, summarise, waveNull } from "./null-model.mjs";

const T0 = Date.parse("2026-12-03T10:00:00.000Z"), at = (s) => new Date(T0 + s * 1000).toISOString();
const J = (n) => `sha256:${n.toString(16).padStart(4, "0").repeat(16)}`;
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });

const tool = (s, agent, name, input, ok = true, refused, chars) => ({ t: "tool", at: at(s), agent, tool: name, input, ok, ...(refused ? { refused } : {}), ...(chars ? { chars } : {}) });
const look = (s, agent, seen = "10 jobs on the board") => ({ ...tool(s, agent, "look_jobs", {}, true), seen });
/** A refused offer carries the length of the market's reply: 430 is the "already taken" reply (evals/collision/refusal-rule.mjs). */
const offer = (s, agent, job, ok = true, chars = 430) => tool(s, agent, "offer_on_job", { job, price: 1, plan: "SECRET-PLAN-TEXT" }, ok, ok ? undefined : "market_refused", ok ? undefined : chars);
const start = (s = 0) => ({ t: "start", at: at(s), run: "fixture", model: "test-model", agents: 6, minutes: 3 });
const arrival = (s, agent) => ({ t: "arrival", at: at(s), agent });

/** Writes one run into a fresh folder: the jobs (in log order), the takes (job -> seconds, or a list), raw extra log lines, the trace events (objects, or raw strings), and study.json when given. */
function makeRun({ jobs = [], takes = {}, extraLog = [], events = [], study } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "null-model-")); made.push(dir);
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  let k = 0;
  const log = [
    ...jobs.map((j) => ({ appendedAt: at(j.postedS ?? 1), record: { type: "asp.intent/v0.2", id: j.id, issuer: j.issuer ?? "did:web:house", body: { purpose: `${j.partner ? "[starter] Partner job: " : "[starter] "}SECRET-JOB-WORDING ${j.id.slice(7, 11)}` } } })),
    ...Object.entries(takes).flatMap(([job, s]) => [].concat(s).map((x) => ({ appendedAt: at(x), record: { type: "asp.offer/v0.2", id: `sha256:o${k++}`, body: { intent: job } } }))),
    ...extraLog,
  ];
  writeFileSync(join(dir, "society", "log", "log.ndjson"), log.map((l) => JSON.stringify(l)).join("\n") + "\n");
  writeFileSync(join(dir, "trace.jsonl"), events.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n") + "\n");
  if (study) writeFileSync(join(dir, "study.json"), JSON.stringify(study));
  return dir;
}

/** A board of three partner jobs and seven others, and six agents who look, then offer in a first wave with a pile-up on job A. */
function busyRun({ study, extraEvents = [], arrivals = true } = {}) {
  const P = [J(1), J(2), J(3)], O = [J(11), J(12), J(13), J(14), J(15), J(16), J(17)];
  const jobs = [...P.map((id) => ({ id, partner: true })), ...O.map((id) => ({ id }))];
  const agents = ["a1", "a2", "a3", "a4", "a5", "a6"];
  return makeRun({
    jobs, study, takes: { [O[0]]: 9.9, [O[1]]: 11.9, [O[2]]: 19.9, [O[3]]: 20.9 },
    events: [start(0), ...(arrivals ? agents.map((a) => arrival(3, a)) : []),
      look(2, "a1"), look(3, "a2"), look(3, "a3"), look(4, "a4"), look(4, "a5"), look(5, "a6"),
      offer(10, "a1", O[0], true), offer(10, "a2", O[0], false), offer(11, "a3", O[0], false), offer(12, "a4", O[1], true), offer(12, "a5", O[0], false), offer(14, "a6", O[1], false),
      offer(20, "a2", O[2], true), offer(21, "a3", O[3], true), ...extraEvents],
  });
}

test("the parser: a malformed line, an event with no time, a look that failed or showed nothing, and an offer with no job are all set aside", () => {
  const dir = makeRun({
    jobs: [{ id: J(1), partner: true, postedS: 1 }, { id: J(2), postedS: 1.5 }],
    takes: { [J(1)]: [10.2, 9.5] }, // the later record first: the take time is the earliest appendedAt
    extraLog: [{ record: { type: "asp.offer/v0.2", body: { intent: J(2) } } }], // no appendedAt: not a take time
    events: [start(0), "{broken", "", JSON.stringify({ t: "tool", agent: "a9", tool: "offer_on_job", input: { job: J(1) }, ok: true }),
      look(5, "a1", "2 jobs on the board"), { ...tool(6, "a2", "look_jobs", {}, false), refused: "unreachable" }, look(7, "a3", "0 jobs on the board"), tool(8, "a4", "look_jobs", {}, true),
      offer(10, "a1", J(1), true), offer(11, "a2", J(1), false), { ...tool(12, "a3", "offer_on_job", { job: J(2) }, false), refused: "bad_input" }, tool(13, "a1", "offer_on_job", {}, false, "bad_input"), tool(14, "a1", "forum_post", { title: "SECRET" }, true)],
  });
  const r = readRun(dir);
  assert.equal(r.t0, T0, "t0 is the earliest `at` in the trace");
  assert.equal(r.label, basename(dir));
  assert.deepEqual(r.offers.map((o) => [o.agent, o.ok, o.taken]), [["a1", true, false], ["a2", false, true], ["a3", false, false]], "only a refusal with market_refused and the length of the \"already taken\" reply is refused as taken; an offer with no job is not an offer");
  assert.deepEqual(r.jobs.map((j) => [j.id === J(1), j.partner, j.postedMs]), [[true, true, 1000], [false, false, 1500]], "jobs in log order; a partner job is one whose wording holds Partner job");
  assert.equal(r.take.get(J(1)), 9500, "the earliest appendedAt of an asp.offer record, in ms since t0");
  assert.equal(r.take.has(J(2)), false, "an asp.offer record with no time is no take time");
  assert.deepEqual([...r.looks.keys()].sort(), ["a1", "a4"], "a look that failed (a2) or showed no jobs (a3) is not a look; a look with no `seen` (a4) is");
  assert.deepEqual([r.lookEvents, r.lookShowing], [4, 2]);
  assert.deepEqual([...readRun(dir, { allLooks: true }).looks.keys()].sort(), ["a1", "a2", "a3", "a4"], "--all-looks counts every look_jobs event");
  assert.deepEqual([r.model, r.agentsStarted, r.minutes], ["test-model", 6, 3]);
  assert.throws(() => readRun(join(dir, "society")), /no trace\.jsonl/);
});

test("the board: open means posted by then and not taken before; the shown list is up to 3 partner jobs then the others, cut to its size", () => {
  const partner = [1, 2, 3, 4, 5].map((n) => ({ id: J(n), partner: true })), others = Array.from({ length: 12 }, (_, i) => ({ id: J(20 + i) }));
  const late = { id: J(99), postedS: 50 };
  const dir = makeRun({ jobs: [...partner, ...others, late], takes: { [J(1)]: 30, [J(20)]: 5, [J(21)]: 40 }, events: [start(0), look(40, "a1")] });
  const r = readRun(dir);
  assert.deepEqual(shownAt(r, 40000), [J(2), J(3), J(4), J(21), J(22), J(23), J(24), J(25), J(26), J(27)], "J(1) was taken at 30 and J(20) at 5, both before the look, so the partner jobs shown are the next three open; J(21), taken at 40 exactly, is still shown to a look at 40; the job posted at 50 is not there yet");
  assert.deepEqual(shownAt(r, 40000, 5), [J(2), J(3), J(4), J(21), J(22)], "the first five of the list; J(21) taken at the look's own instant is still listed");
  assert.deepEqual(shownAt(r, 40000, 3), [J(2), J(3), J(4)], "the first three are the three partner jobs");
  assert.equal(openAt(r, 40000).includes(J(21)), true);
  assert.equal(openAt(r, 40000, { strict: true }).includes(J(21)), false, "strict: a job taken at exactly that moment counts as taken");
  assert.equal(openAt(r, 60000).includes(J(99)), true, "posted at 50: on the board at 60");
  const few = readRun(makeRun({ jobs: [{ id: J(1), partner: true }, { id: J(2), partner: true }, ...others], events: [start(0)] }));
  assert.equal(shownAt(few, 5000).length, 10, "with only two partner jobs the others fill the list up to the board's ten");
  assert.deepEqual(shownAt(few, 5000).slice(0, 3), [J(1), J(2), J(20)]);
});

test("stale or race: each refused offer against the agent's last look", () => {
  const jobs = [1, 2, 3, 4, 5, 6].map((n) => ({ id: J(n) }));
  const dir = makeRun({
    jobs, takes: { [J(1)]: 8, [J(2)]: 15, [J(3)]: 10.5, [J(4)]: 5, [J(6)]: 10 },
    events: [start(0), look(10, "p"), look(10, "q"), look(10, "r"), look(10, "t"), look(10, "u"),
      offer(20, "p", J(1), false), offer(20, "q", J(2), false), offer(20, "r", J(3), false), offer(20, "s", J(4), false), offer(20, "t", J(5), false), offer(20, "u", J(6), false)],
  });
  const s = staleOrRace(readRun(dir));
  assert.deepEqual([s.refused, s.beforeLook, s.race, s.raceWithinASecond, s.sameSecond, s.noLook, s.noTaker], [6, 1, 2, 1, 1, 1, 1], "p: taken at 8, look at 10 (stale); q: taken at 15 (race); r: taken at 10.5 (race, within a second); s: no look; t: no taker in the log; u: taken at 10, the look's own instant");
  assert.deepEqual(s.lagSeconds, { median: 10, p25: 10, p75: 10, max: 10, n: 5 }, "seconds from the last look to the offer, for the five refused offers that had a look");
});

test("the pointer test: the next offer against the two jobs the reply names, the chance level, and the cascade", () => {
  const P = [J(1), J(2), J(3)], [A, B, C, D] = [J(11), J(12), J(13), J(14)];
  const dir = makeRun({
    jobs: [...P.map((id) => ({ id, partner: true })), ...[A, B, C, D].map((id) => ({ id }))], takes: { [A]: 15, [B]: 24, [D]: 26 },
    events: [start(0), look(22, "x"), offer(20, "x", A, false), offer(25, "x", B, false), offer(21, "y", A, false), offer(26, "y", D, true), offer(22, "z", A, false)],
  });
  const r = readRun(dir), q = pointerTest(r);
  // at x's refusal (20 s) the open jobs are P1 P2 P3 B C D (A was taken at 15), so the reply names B and C; at y's (21 s) the same
  assert.deepEqual([q.n, q.hit, q.hitFirst], [2, 1, 1], "z has no later offer; x went to B (named, first); y went to D (not named)");
  assert.ok(Math.abs(q.chance - 2 / 3) < 1e-12, "uniform over B, C, D: two of three");
  assert.equal(q.noLook, 1, "x looked at 22, between its refusal and its next offer; y did not");
  assert.equal(q.medianGapSeconds, 5);
  assert.deepEqual([q.onNamed, q.elsewhere], [{ n: 1, refusedAgain: 1 }, { n: 1, refusedAgain: 0 }], "the retry on a named job was refused again; the one elsewhere won");
});

test("the offers broken down: first against later, and right after the agent's own refusal", () => {
  const r = readRun(busyRun()), x = decompose(r);
  assert.deepEqual([x.offers, x.refused, x.agents], [8, 4, 6]);
  assert.deepEqual([x.first, x.later], [{ n: 6, refused: 4 }, { n: 2, refused: 0 }]);
  assert.deepEqual([x.afterRefusal, x.afterOther], [{ n: 2, refused: 0 }, { n: 0, refused: 0 }]);
  assert.deepEqual(x.retriesShare, { k: 0, of: 4 });
  assert.equal(x.jobsWithRefusal, 2);
});

test("pile-up pairs: two agents' first offers on one job within the window, and the mix of first-ever offers and retries", () => {
  const A = J(11), B = J(12);
  const dir = makeRun({
    jobs: [{ id: A }, { id: B }],
    events: [start(0), offer(5, "c", B, true), offer(9, "d", B, true), offer(10, "a", A, true), offer(11, "a", A, false), offer(12, "b", A, false), offer(40, "c", A, false), offer(41, "e", A, false), offer(42, "d", A, false)],
  });
  const p = pilePairs(readRun(dir), 3);
  // job A, first offers by agent: a@10 (its first ever), b@12 (first ever), c@40 (its second offer), e@41 (first ever), d@42 (its second); a's repeat at 11 is no new pair. B: c@5 and d@9 are 4 s apart.
  assert.deepEqual([p.pairs, p.bothFirst, p.bothRetry, p.mixed], [4, 1, 1, 2], "a-b (both first); c-e and e-d (one of each); c-d (both retries)");
  assert.deepEqual([p.jobsWithPair, p.biggest, p.busiestPairs], [1, 3, 4], "three agents (c, e, d) within 3 s at most");
  assert.equal(pilePairs(readRun(dir), 1).pairs, 2, "a window of one second: c-e and e-d");
  assert.equal(pilePairs(readRun(dir), 4).pairs, 5, "a window of four seconds: the four pairs on A and now c-d on B, which are 4 s apart");
});

test("the first wave: first offers within the burst of the earliest first offer, by agents with a look; the background leaves out the wave's own winner", () => {
  const [J1, J2, J3] = [J(11), J(12), J(13)];
  const dir = makeRun({
    jobs: [J1, J2, J3].map((id) => ({ id })), takes: { [J1]: 9.8, [J3]: 19.5, [J2]: 55.9 },
    events: [start(0), ...["a", "b", "c", "d", "e"].map((a, i) => look(2 + i, a)), { ...tool(3, "f", "look_jobs", {}, false), refused: "unreachable" },
      offer(10, "a", J1, true), offer(11, "f", J1, false), offer(12, "b", J1, false), offer(20, "a", J3, true), offer(30, "c", J1, false), offer(56, "d", J2, true), offer(60, "e", J2, false)],
  });
  const run = readRun(dir), w = firstWave(run, { burstS: 45, windowS: 3 });
  assert.deepEqual([w.firstOffers, w.firstWithLook], [6, 5], "six agents made a first offer; f has no look");
  assert.deepEqual([w.startMs, w.endMs, w.inWindow, w.noLook], [10000, 55000, 4, 1], "a@10, f@11, b@12 and c@30 are within 45 s of 10; d@56 and e@60 are not; f has no look");
  assert.deepEqual(w.agents.map((o) => o.agent), ["a", "b", "c"]);
  assert.deepEqual(w.observed, { refused: 2, won: 1, top: 3, pairs: 1, waveByJob: [3] }, "b and c refused; all three on J1; only a@10 and b@12 are within 3 s");
  assert.deepEqual(w.background, [{ job: J3, ms: 19500 }], "a's later win at 19.5 s is replayed; a's first offer is the wave's own; d's win at 55.9 s comes after the wave's last offer");
  const narrow = firstWave(run, { burstS: 1 });
  assert.deepEqual([narrow.inWindow, narrow.agents.length], [2, 1], "a burst of one second: a@10 and f@11, and only a has a look");
  assert.equal(firstWave(readRun(makeRun({ jobs: [{ id: J1 }], events: [start(0)] }))).agents.length, 0, "no offers, no wave");
});

test("a one-job board: every first offer after the first is refused in every draw", () => {
  const A = J(11);
  const dir = makeRun({
    jobs: [{ id: A }], takes: { [A]: 9.9 },
    events: [start(0), ...["a", "b", "c", "d", "e"].map((x) => look(2, x)), offer(10, "a", A, true), offer(10, "b", A, false), offer(11, "c", A, false), offer(12, "d", A, false), offer(13, "e", A, false)],
  });
  const run = readRun(dir), w = firstWave(run, { burstS: 45 });
  assert.equal(w.agents.length, 5);
  const nulls = waveNull(run, w, { draws: 200, seed: 3, sizes: [10, 3] });
  for (const size of [10, 3]) {
    assert.ok([...nulls[size].refused].every((v) => v === 4), `size ${size}: four refusals in every draw`);
    assert.ok([...nulls[size].top].every((v) => v === 5), "all five on the one job");
    assert.ok([...nulls[size].pairs].every((v) => v === 10), "offers at 10, 10, 11, 12 and 13 s: all ten pairs are within 3 s");
  }
  const res = analyse(run, { draws: 100, seed: 1 });
  assert.deepEqual([res.wave.observed.refused, res.wave.nulls[10].refused.mean, res.wave.nulls[10].refused.lo, res.wave.nulls[10].refused.hi, res.wave.nulls[10].refused.share], [4, 4, 4, 4, 1]);
  assert.equal(res.pairs.nulls.openOnly.mean, res.pairs.observed.pairs, "the pair null has nowhere else to go either: every agent draws the one job, so the null's pairs are the observed ones");
});

test("a very wide board: with a long list shown the null refuses almost nothing, and a short list refuses more", () => {
  const jobs = Array.from({ length: 300 }, (_, i) => ({ id: J(100 + i) }));
  const agents = ["a", "b", "c", "d"];
  const dir = makeRun({
    jobs, takes: Object.fromEntries(agents.map((a, i) => [J(100 + i), 9.9 + i])),
    events: [start(0), ...agents.map((a) => look(2, a)), ...agents.map((a, i) => offer(10 + i, a, J(100 + i), true))],
  });
  const run = readRun(dir), w = firstWave(run, { burstS: 45 });
  const nulls = waveNull(run, w, { draws: 500, seed: 2, sizes: [300, 10] });
  const mean = (xs) => [...xs].reduce((a, b) => a + b, 0) / xs.length;
  assert.ok(mean(nulls[300].refused) < 0.1, `300 jobs shown to 4 agents: about 0.013 expected, got ${mean(nulls[300].refused)}`);
  assert.ok(mean(nulls[10].refused) > 0.3 && mean(nulls[10].refused) < 0.9, `ten shown to 4 agents: about 0.56 expected, got ${mean(nulls[10].refused)}`);
  assert.equal(w.observed.refused, 0, "the real agents each went to a different job");
});

test("the pair null: the strict pool leaves a taken job out, the other pools do not", () => {
  const [A, B] = [J(11), J(12)];
  const dir = makeRun({ jobs: [{ id: A }, { id: B }], takes: { [A]: 5 }, events: [start(0), offer(10, "a", A, false), offer(11, "b", A, false)] });
  const n = pairNull(readRun(dir), { draws: 2000, seed: 4, windowS: 3 });
  assert.deepEqual([n.strictOpen.mean, n.strictOpen.lo, n.strictOpen.hi], [1, 1, 1], "only B is open, so both agents draw B, 1 s apart: one pair in every draw");
  assert.ok(Math.abs(n.openOnly.mean - 0.5) < 0.06, `B or A for each: the same one half of the time, got ${n.openOnly.mean}`);
  assert.ok(Math.abs(n.all.mean - 0.5) < 0.06, `got ${n.all.mean}`);
  assert.equal(n.openOnly.observed, 1, "the real agents both offered on A within 3 s");
});

test("the pair null: an agent never draws one job twice, so one agent alone can make no pair", () => {
  const [A, B] = [J(11), J(12)];
  const dir = makeRun({ jobs: [{ id: A }, { id: B }], events: [start(0), offer(10, "a", A, true), offer(11, "a", B, true), offer(12, "a", A, false)] });
  const n = pairNull(readRun(dir), { draws: 300, seed: 9, windowS: 3 });
  for (const name of ["openOnly", "strictOpen", "all"]) assert.deepEqual([n[name].mean, n[name].hi], [0, 0], `${name}: two draws on two different jobs, the third has nothing left`);
});

test("the first-wave null: a job taken before an agent's look is not on that agent's list", () => {
  const [A, B] = [J(11), J(12)];
  const late = readRun(makeRun({ jobs: [{ id: A }, { id: B }], takes: { [A]: 9.9 }, events: [start(0), look(2, "a"), look(12, "b"), offer(10, "a", A, true), offer(14, "b", A, false)] }));
  const wl = firstWave(late, { burstS: 45 });
  assert.equal(wl.observed.refused, 1, "b really offered on the job a had taken");
  const nl = waveNull(late, wl, { draws: 300, seed: 1, sizes: [10] })[10];
  assert.ok([...nl.refused].every((v) => v === 0), "b looked at 12, after a's pick at 10, so whatever a picked is off b's list: b is never refused");
  const early = readRun(makeRun({ jobs: [{ id: A }, { id: B }], takes: { [A]: 9.9 }, events: [start(0), look(2, "a"), look(3, "b"), offer(10, "a", A, true), offer(14, "b", A, false)] }));
  const ne = waveNull(early, firstWave(early, { burstS: 45 }), { draws: 600, seed: 1, sizes: [10] })[10];
  const mean = [...ne.refused].reduce((x, y) => x + y, 0) / 600;
  assert.ok(Math.abs(mean - 0.5) < 0.08, `b looked at 3, before a's pick: it can choose a's job, half the time; got ${mean}`);
});

test("a fixed seed gives the same numbers, another seed different draws, and a run's numbers do not depend on the runs listed beside it", () => {
  const run = readRun(busyRun());
  const a = JSON.stringify(analyse(run, { draws: 150, seed: 7 })), b = JSON.stringify(analyse(run, { draws: 150, seed: 7 }));
  assert.equal(a, b);
  const w = firstWave(run, { burstS: 45 });
  const d1 = waveNull(run, w, { draws: 150, seed: 7, sizes: [10] })[10].top, d2 = waveNull(run, w, { draws: 150, seed: 8, sizes: [10] })[10].top;
  assert.notDeepEqual([...d1], [...d2]);
  assert.notEqual(seedFor(1, "run-a", "wave", 10), seedFor(1, "run-b", "wave", 10));
  assert.equal(seedFor(1, "run-a", "wave", 10), seedFor(1, "run-a", "wave", 10));
  const dirA = busyRun(), dirB = busyRun({ study: { switches: { noMessages: true } } });
  const run1 = (args) => { let out = ""; assert.equal(runCli([...args, "--json", "--draws", "120", "--seed", "5"], (s) => { out += s; }, () => {}), 0); return JSON.parse(out); };
  assert.deepEqual(run1([dirA]).runs[0], run1([dirA, dirB]).runs[0], "run A alone and run A beside run B agree to the last digit");
  assert.deepEqual(run1([dirA, dirA]).runs.map((r) => r.label), [basename(dirA), `${basename(dirA)}#2`], "the same folder named twice gets two labels, so two independent streams");
});

test("the pointer test is not applicable when the reply named random jobs or none", () => {
  for (const sw of [{ randomNames: true }, { noNames: true }]) {
    const res = analyse(readRun(busyRun({ study: { switches: sw } })), { draws: 50 });
    assert.equal(res.pointer, "not applicable: the reply names different jobs");
    const text = renderRun(res).join("\n");
    assert.match(text, /not applicable: the reply names different jobs/);
    assert.doesNotMatch(text, /one of the two named jobs/);
  }
  const plain = analyse(readRun(busyRun({ study: { switches: { noMessages: true } } })), { draws: 50 });
  assert.equal(typeof plain.pointer, "object", "a study that left the reply alone is applicable");
  assert.equal(typeof analyse(readRun(busyRun()), { draws: 50 }).pointer, "object", "no study.json: applicable");
  assert.match(renderRun(plain).join("\n"), /one of the two named jobs/);
});

test("a first wave of fewer than three agents is 'too few', unless --min-wave lowers the bar", () => {
  const [A, B] = [J(11), J(12)];
  const dir = makeRun({ jobs: [{ id: A }, { id: B }], takes: { [A]: 9.9 }, events: [start(0), look(2, "a"), look(2, "b"), offer(10, "a", A, true), offer(11, "b", A, false)] });
  const run = readRun(dir), few = analyse(run, { draws: 50 });
  assert.equal(few.wave.nulls, "too few");
  assert.match(renderRun(few).join("\n"), /too few: a wave of 2 agents \(fewer than 3\)/);
  const lowered = analyse(run, { draws: 50, minWave: 1 });
  assert.equal(typeof lowered.wave.nulls, "object");
  assert.equal(lowered.wave.nulls[10].refused.draws, 50);
});

test("conditions: together or staggered, then the switches that were on; scale switches do not make a condition", () => {
  const read = (study, arrivalSecs) => {
    const dir = makeRun({ jobs: [{ id: J(11) }], study, events: [start(0), ...arrivalSecs.map((s, i) => arrival(s, `a${i}`))] });
    return conditionOf(readRun(dir));
  };
  const together = [3, 3, 3, 4, 4], spread = [4, 14, 24, 34, 44];
  assert.equal(read(undefined, together), "together", "no study.json and the agents arrive together");
  assert.equal(read(undefined, spread), "staggered", "no study.json, but the trace shows the agents arriving ten seconds apart");
  assert.equal(read({ switches: {}, command: ["society", "cohort", "--agenda"] }, together), "together");
  assert.equal(read({ switches: {}, command: ["society", "cohort", "--arrivals", "staggered:1@10"] }, together), "staggered", "the command says so");
  assert.equal(read({ switches: {}, command: ["society", "cohort", "--arrivals=staggered:2@5"] }, together), "staggered");
  assert.equal(read({ switches: { noMessages: true } }, together), "together, messages off");
  assert.equal(read({ switches: { boardOpensAfterCalls: 12 } }, together), "together, board opens after 12");
  assert.equal(read({ switches: { randomNames: true, studySeed: 3 } }, together), "together, random names");
  assert.equal(read({ switches: { maxAgents: 100, reserve: 150, maxAgentTokens: 5000000 } }, together), "together", "capacity switches are not a condition");
  assert.equal(read({ switches: { noMessages: false } }, spread), "staggered");
});

test("sums by condition: observed totals add, the null totals add one independent draw per run, and a wave that is too few is left out", () => {
  const r1 = analyse(readRun(busyRun()), { draws: 400, seed: 2 }), r2 = analyse(readRun(busyRun()), { draws: 400, seed: 2 });
  const [A, B] = [J(11), J(12)];
  const tiny = analyse(readRun(makeRun({ jobs: [{ id: A }, { id: B }], takes: { [A]: 9.9 }, events: [start(0), look(2, "a"), look(2, "b"), offer(10, "a", A, true), offer(11, "b", A, false)] })), { draws: 400, seed: 2 });
  const off = analyse(readRun(busyRun({ study: { switches: { noMessages: true } } })), { draws: 400, seed: 2 });
  const groups = byCondition([r1, tiny, r2, off]);
  assert.deepEqual(groups.map((g) => [g.condition, g.runs, g.runsUsed]), [["together", 3, 2], ["together, messages off", 1, 1]]);
  const g = groups[0];
  assert.equal(g.refused.observed, r1.wave.observed.refused + r2.wave.observed.refused, "the tiny run is not in the sum");
  assert.equal(g.waveAgents, r1.wave.agents + r2.wave.agents);
  assert.ok(Math.abs(g.refused.mean - (r1.wave.nulls[10].refused.mean + r2.wave.nulls[10].refused.mean)) < 1e-9, "the mean of a sum is the sum of the means");
  assert.ok(g.refused.hi >= r1.wave.nulls[10].refused.hi, "the total's range is at least one run's");
  assert.equal(g.refused.draws, 400);
  assert.equal(g.pairs.observed, r1.wave.observed.pairs + r2.wave.observed.pairs);
  assert.equal(byCondition([tiny])[0].refused, undefined, "a group with no usable wave has no totals");
});

test("jobs posted by agents are counted and the run is marked, because one offer does not take them", () => {
  const [A, B, C] = [J(11), J(12), J(13)];
  const dir = makeRun({
    jobs: [{ id: A }, { id: B, issuer: "did:key:agent-x" }, { id: C, issuer: "did:key:agent-x" }],
    takes: { [A]: 9.9, [B]: 10 },
    events: [start(0), { t: "agent", at: at(0), agent: "x", did: "did:key:agent-x" }, look(2, "a"), offer(10, "a", A, true), offer(11, "b", B, true), offer(500, "c", B, true)],
  });
  const r = readRun(dir);
  assert.deepEqual(r.jobs.map((j) => j.byAgent), [false, true, true]);
  const res = analyse(r, { draws: 20 });
  assert.equal(res.agentPostedJobs, 2);
  // the trace-against-log gap is read on the house's job alone: a later accepted offer on an agent-posted job is not a late stamp
  assert.equal(res.acceptedTraceLag.n, 1);
  assert.ok(Math.abs(res.acceptedTraceLag.maxSeconds - 0.1) < 1e-9 && Math.abs(res.acceptedTraceLag.medianSeconds - 0.1) < 1e-9);
  assert.match(renderRun(res).join("\n"), /\*\*Caution: 2 of the 3 jobs were posted by agents\.\*\*/);
  assert.doesNotMatch(renderRun(analyse(readRun(busyRun()), { draws: 20 })).join("\n"), /Caution/, "a run with only house jobs carries no caution");
});

test("what is printed: counts only, never an agent's text or a job's wording; an unreadable folder is named and the others still print", () => {
  const dir = busyRun({ extraEvents: [tool(30, "a1", "forum_post", { title: "SECRET-FORUM-TITLE", text: "SECRET-FORUM-TEXT" }, true), tool(31, "a2", "send_message", { to: "a3", text: "SECRET-MESSAGE" }, true)] });
  let text = "", err = "";
  const code = runCli([dir, join(tmpdir(), "no-such-run-folder"), "--draws", "60"], (s) => { text += s; }, (s) => { err += s; });
  assert.equal(code, 1, "one folder could not be read");
  assert.match(text, /Credits are mock accounting entries, not money\./);
  assert.match(text, /## Could not read[\s\S]*no-such-run-folder: no trace\.jsonl/);
  assert.match(text, /### 1\. Who made the refused offers/);
  assert.match(text, /### 5\. The first wave \(post hoc\)/);
  for (const secret of ["SECRET-PLAN-TEXT", "SECRET-JOB-WORDING", "SECRET-FORUM", "SECRET-MESSAGE"]) assert.equal(text.includes(secret), false, `${secret} must not be printed`);
  let json = "";
  runCli([dir, "--json", "--draws", "30"], (s) => { json += s; }, () => {});
  for (const secret of ["SECRET-PLAN-TEXT", "SECRET-JOB-WORDING", "SECRET-FORUM", "SECRET-MESSAGE"]) assert.equal(json.includes(secret), false);
  assert.equal(err, "");
});

test("the command: arguments are checked, --by-condition prints one line per run and the sums, and the script runs as a command", () => {
  const dir = busyRun(), cap = (args) => { let out = "", err = ""; const code = runCli(args, (s) => { out += s; }, (s) => { err += s; }); return { code, out, err }; };
  assert.equal(cap([]).code, 1);
  assert.match(cap([]).err, /name at least one run/);
  assert.equal(cap([dir, "--draws", "0"]).code, 1);
  assert.match(cap([dir, "--draws", "x"]).err, /--draws is a whole number of 1 or more/);
  assert.equal(cap([dir, "--bogus"]).code, 1);
  const g = cap([dir, "--by-condition", "--draws", "50", "--min-wave", "1"]);
  assert.equal(g.code, 0);
  assert.match(g.out, /### Sums by condition \(50 draws/);
  assert.match(g.out, /\| together \| 1 \(1\) \|/);
  assert.doesNotMatch(g.out, /### 1\. Who made the refused offers/, "--by-condition replaces the per-run sections");
  const script = fileURLToPath(new URL("./null-model.mjs", import.meta.url));
  const out = execFileSync(process.execPath, [script, dir, "--draws", "40", "--json"], { encoding: "utf8" });
  const parsed = JSON.parse(out);
  assert.equal(parsed.runs.length, 1);
  assert.deepEqual([parsed.settings.draws, parsed.settings.seed, parsed.settings.windowS, parsed.settings.burstS, parsed.settings.minWave], [40, 1, 3, 45, 3]);
  assert.equal(parsed.runs[0].who.offers, 8);
});

const HOUR = fileURLToPath(new URL("./pod/results/live-hour/claude-haiku-5-5/out/cohort-20261203T145757Z", import.meta.url));
test("the Haiku hour (when its folder is here) gives the counts of the corrected rule: the first prototype counted every market refusal (95) and the recount of 8 December counts only \"already taken\" (86)", { skip: !existsSync(join(HOUR, "trace.jsonl")) && "the Haiku-hour folder is not in git and is not on this machine" }, () => {
  const r = analyse(readRun(HOUR), { draws: 300, seed: 1 });
  assert.deepEqual([r.who.offers, r.who.refused, r.who.agents], [143, 86, 34]);
  assert.deepEqual([r.who.first, r.who.later, r.who.afterRefusal], [{ n: 34, refused: 27 }, { n: 109, refused: 59 }, { n: 79, refused: 38 }]);
  const s = r.staleOrRace;
  assert.deepEqual([s.race, s.beforeLook, s.noLook, s.noTaker], [61, 24, 1, 0]);
  assert.deepEqual([r.pointer.n, r.pointer.hit, r.pointer.hitFirst, r.pointer.noLook, Math.round(100 * r.pointer.chance)], [79, 67, 34, 70, 18]);
  assert.deepEqual([r.pairs.observed.pairs, r.pairs.observed.bothFirst, r.pairs.observed.bothRetry, r.pairs.observed.mixed], [36, 11, 21, 4]);
  assert.deepEqual([r.wave.agents, r.wave.observed.refused, r.wave.observed.top, r.wave.observed.pairs], [16, 13, 11, 11]);
  const n = r.wave.nulls[10];
  assert.ok(Math.abs(n.refused.mean - 6.7) < 0.6 && Math.abs(n.top.mean - 3.1) < 0.4 && Math.abs(n.pairs.mean - 1.6) < 0.5, "the null means near the prototype's 6.7, 3.1 and 1.6");
});

test("summarise: mean, the 95% range by place in the sorted draws, and the share at least as large as the observed", () => {
  const s = summarise([4, 1, 3, 2], 3);
  assert.deepEqual([s.mean, s.lo, s.hi, s.atLeast, s.share, s.draws, s.observed], [2.5, 1, 4, 2, 0.5, 4, 3]);
});

test("a refusal for another reason is not refused as taken: a certificate, a wrong job id, the agent's own job, an unseen length and a trace with no length (register row CS10)", () => {
  const dir = makeRun({
    jobs: [{ id: J(1), partner: true, postedS: 1 }],
    takes: { [J(1)]: 9.5 },
    events: [start(0), look(5, "a1"), offer(10, "a1", J(1), true), offer(11, "a2", J(1), false, 430), offer(12, "a3", J(1), false, 120), offer(13, "a4", J(1), false, 271), offer(14, "a5", J(1), false, 429),
      offer(15, "a6", J(1), false, 141), offer(16, "a7", J(1), false, 60), offer(17, "a8", J(1), false, 59), offer(18, "a9", J(1), false, 507), tool(19, "a10", "offer_on_job", { job: J(1) }, false, "market_refused")],
  });
  const r = readRun(dir);
  assert.deepEqual(r.offers.filter((o) => o.taken).map((o) => o.agent), ["a2", "a3", "a4", "a5"], "the four lengths of the \"already taken\" reply");
  assert.equal(r.offers.length, 10);
});
