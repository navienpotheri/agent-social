// Tests of the study's live switches (evals/collision/live.mjs and packages/asp-cli/src/cohort/study.ts): messages off, a late board, random names, and the three that remove the harness's shared signals one at a time
// (a shuffled board, a random agenda, no names in a refusal). No key, no network.
//   node --test evals/collision/live.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootWorld } from "../../packages/asp-cli/src/cohort/world.ts";
import { invitationsFor, runTool, stripExtras, TOOLS } from "../../packages/asp-cli/src/cohort/tools.ts";
import { inTurns, studyHooks } from "../../packages/asp-cli/src/cohort/study.ts";
import { describeSwitches, parseStudyArgs, runLive } from "./live.mjs";
import { mulberry32 } from "./probe.mjs";

const all = new Set(TOOLS.map((t) => t.scope));
const reset = () => { for (const k of ["noMessages", "boardOpensAfterCalls", "randomNames", "shuffleBoard", "randomAgenda", "noNames"]) delete studyHooks[k]; };
const world = async () => {
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-study-")) });
  const a = await w.enrol(0, "agent-01"), b = await w.enrol(1, "agent-02"), hall = w.api.market;
  for (const x of [a, b]) await hall.enrolStandalone(x);
  return { w, a, b, hall, call: (who, name, input = {}) => runTool(w.api, who, all, name, input) };
};
const jobsOf = (r) => JSON.parse(stripExtras(r.text)).result;

test("the switches are read from the command line and the rest is left for the cohort command", () => {
  const { hooks, rest } = parseStudyArgs(["--local", "--board-opens-after", "8", "--agents", "10", "--no-messages", "--minutes", "3"]);
  assert.deepEqual(hooks, { noMessages: true, boardOpensAfterCalls: 8 });
  assert.deepEqual(rest, ["--local", "--agents", "10", "--minutes", "3"]);
  assert.deepEqual(parseStudyArgs(["--board-opens-after=12", "--local"]).hooks, { boardOpensAfterCalls: 12 });
  assert.deepEqual(parseStudyArgs(["--local"]), { hooks: {}, rest: ["--local"] });
  for (const bad of ["0", "-3", "x", "2.5", "5000", ""]) assert.throws(() => parseStudyArgs(["--board-opens-after", bad]), /whole number of tool calls/, `"${bad}"`);
  assert.throws(() => parseStudyArgs(["--board-opens-after"]), /whole number of tool calls/);
  assert.match(describeSwitches({ noMessages: true, boardOpensAfterCalls: 8 }), /messages off.*first 8 tool calls/);
  assert.match(describeSwitches({}), /none/);
});

test("with no switch set the engine is as it was: messages go, and the board and the first invitations show jobs from the first call", async () => {
  reset();
  const { w, a, b, call } = await world();
  try {
    const first = await call(a, "look_jobs");
    assert.ok(jobsOf(first).length > 0);
    assert.match(first.text, /A job you can do/);
    assert.match(first.text, /open jobs? \(look_jobs\)/);
    assert.equal((await call(a, "send_message", { to: "agent-02", text: "zebra-quartz-77" })).ok, true);
    assert.match((await call(b, "my_inbox")).text, /zebra-quartz-77/);
  } finally { await w.close(); }
});

test("messages off: what an agent writes for others is refused with a reason; reads, jobs and the house's own messages are as before", async () => {
  reset(); studyHooks.noMessages = true;
  const { w, a, b, call } = await world();
  try {
    for (const [name, input] of [["send_message", { to: "agent-02", text: "zebra-quartz-77" }], ["forum_post", { title: "t", text: "a post here", tags: [] }], ["forum_comment", { post: "x", text: "a comment" }], ["forum_vote", { post: "x", direction: "up" }], ["post_job", { purpose: "p", budget: 10, criterion: "c" }], ["lesson_publish", { title: "t", lesson: "l", evidence: "e" }], ["library_publish", { name: "n" }]]) {
      const r = await call(a, name, input);
      assert.equal(r.ok, false, name);
      assert.equal(r.refused, "messages_off", name);
      assert.match(r.text, /switched off in this run/, name);
    }
    assert.doesNotMatch((await call(b, "my_inbox")).text, /zebra-quartz-77/);
    assert.ok(jobsOf(await call(a, "look_jobs")).length > 0, "the board is untouched");
    assert.equal((await call(a, "forum_read")).ok, true);
    assert.match((await call(a, "my_inbox")).text, /house greeter|no messages/i, "the house greeter's welcome still reaches the agent");
  } finally { reset(); await w.close(); }
});

test("a late board: shut for an agent's first calls and open from the next, and each agent counts its own calls", async () => {
  reset(); studyHooks.boardOpensAfterCalls = 3;
  const { w, a, b, hall, call } = await world();
  try {
    const open = (await hall.openJobList(a, 20)).find((j) => !j.partner);
    assert.ok(open, "the house has a solo job posted");
    // calls 1 to 3 of agent a: the board, the agenda and an offer all find no job
    const c1 = await call(a, "look_jobs");
    assert.equal(jobsOf(c1).length, 0, "call 1: no job is listed");
    assert.doesNotMatch(c1.text, /A job you can do/, "the first invitations name no job");
    assert.doesNotMatch(c1.text, /open jobs? \(look_jobs\)/, "the open-items line names no job");
    const c2 = await call(a, "my_agenda");
    assert.doesNotMatch(c2.text, /a job: /, "call 2: the agenda lists no job");
    const c3 = await call(a, "offer_on_job", { job: open.job, price: open.budget, plan: "I will write it" });
    assert.equal(c3.ok, false);
    assert.equal(c3.refused, "market_refused");
    assert.match(c3.text, /there is no such job on the board/);
    // call 4 is the first with the board open
    const c4 = await call(a, "look_jobs");
    assert.ok(jobsOf(c4).length > 0, "call 4: the jobs are listed");
    assert.match(c4.text, /open jobs? \(look_jobs\)/, "and the open-items line names them");
    const c5 = await call(a, "offer_on_job", { job: open.job, price: open.budget, plan: "I will write it" });
    assert.equal(c5.ok, true, c5.text);
    // agent b has made no call yet: its board is shut although a's is open
    assert.equal(jobsOf(await call(b, "look_jobs")).length, 0);
    assert.equal(jobsOf(await call(b, "look_jobs")).length, 0);
    assert.equal(jobsOf(await call(b, "look_jobs")).length, 0);
    const b4 = jobsOf(await call(b, "look_jobs"));
    assert.ok(b4.length > 0, "b's fourth call sees the board");
    assert.ok(!b4.some((j) => j.job === open.job), "and the job a took is gone from it");
  } finally { reset(); await w.close(); }
});

test("the launcher runs the cohort command with the switches on, labels the run, and puts the switches back", { timeout: 120_000 }, async () => {
  reset();
  const home = mkdtempSync(join(tmpdir(), "asp-study-run-")), lines = [];
  const code = await runLive(["--no-messages", "--board-opens-after", "2", "--local", "--provider", "stand-in", "--behaviours", "messenger,replier", "--agents", "2", "--budget-usd", "1", "--minutes", "1", "--out", join(home, "o")], { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home });
  assert.equal(code, 0, lines.join("\n"));
  assert.match(lines[0], /messages off.*first 2 tool calls/);
  const dir = /raw trace: (.+)[\\/]trace\.jsonl/.exec(lines.join("\n"))?.[1];
  assert.ok(dir, "the run printed where its trace is");
  const study = JSON.parse(readFileSync(join(dir, "study.json"), "utf8"));
  assert.deepEqual(study.switches, { noMessages: true, boardOpensAfterCalls: 2 });
  assert.ok(!JSON.stringify(study).match(/sk-|api[_-]?key["']?\s*:/i), "no key in the label");
  const trace = readFileSync(join(dir, "trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(trace.some((e) => e.t === "tool" && e.tool === "send_message" && e.refused === "messages_off"), "the messenger's message was refused");
  assert.equal(studyHooks.noMessages, undefined);
  assert.equal(studyHooks.boardOpensAfterCalls, undefined);
});

test("a run without switches is labelled too, with none on", { timeout: 120_000 }, async () => {
  reset();
  const home = mkdtempSync(join(tmpdir(), "asp-study-run-")), lines = [];
  const code = await runLive(["--local", "--provider", "stand-in", "--behaviours", "explorer", "--agents", "1", "--budget-usd", "1", "--minutes", "1", "--out", join(home, "o")], { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home });
  assert.equal(code, 0, lines.join("\n"));
  const dir = /raw trace: (.+)[\\/]trace\.jsonl/.exec(lines.join("\n"))[1];
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "study.json"), "utf8")).switches, {});
});

test("the new switches are read from the command line: a raised cap, random names and the draw's seed", () => {
  const { hooks, rest } = parseStudyArgs(["--local", "--max-agents", "100", "--random-names", "--study-seed", "7", "--agents", "100"]);
  assert.deepEqual(hooks, { maxAgents: 100, randomNames: true, studySeed: 7 });
  assert.deepEqual(rest, ["--local", "--agents", "100"]);
  for (const bad of [["--max-agents", "0"], ["--max-agents", "x"], ["--max-agents", "1001"], ["--max-agents"]]) assert.throws(() => parseStudyArgs(bad), /--max-agents is a whole number from 1 to 1000/, bad.join(" "));
  for (const bad of [["--study-seed", "-1"], ["--study-seed", "0"], ["--study-seed", "x"], ["--study-seed", "2147483648"], ["--study-seed=1.5"], ["--study-seed"]]) assert.throws(() => parseStudyArgs(bad), /--study-seed is a whole number from 1 to 2147483647/, bad.join(" "));
  assert.match(describeSwitches(hooks), /random.*seed 7.*up to 100 agents/);
});

test("the controls' own seeds, 20261201 and up, are accepted as the draw seed, by flag and by equals sign, and the largest allowed seed still draws", () => {
  assert.deepEqual(parseStudyArgs(["--seed", "20261201", "--study-seed", "20261201", "--shuffle-board"]), { hooks: { studySeed: 20261201, shuffleBoard: true }, rest: ["--seed", "20261201"] });
  assert.equal(parseStudyArgs(["--study-seed=20261208"]).hooks.studySeed, 20261208);
  assert.equal(parseStudyArgs(["--study-seed", "2147483647"]).hooks.studySeed, 2147483647);
  assert.equal(parseStudyArgs(["--max-agents", "1000"]).hooks.maxAgents, 1000, "the cap on agents is as it was");
  for (const seed of [20261201, 20261208, 2147483647]) { const rng = mulberry32(seed); const xs = Array.from({ length: 50 }, () => rng()); assert.ok(xs.every((x) => x >= 0 && x < 1) && new Set(xs).size === 50, `seed ${seed} draws`); }
});

test("the cap on the number of agents is 50 until a script raises it, in the three places that check it", async () => {
  const { parseKinds } = await import("../../packages/asp-cli/src/cohort/kinds.ts");
  const { planCmd } = await import("../../packages/asp-cli/src/cohort/plan.ts");
  reset(); delete studyHooks.maxAgents;
  assert.throws(() => parseKinds("sponsored:60,key-only:40"), /at most 50 agents/);
  assert.throws(() => planCmd({ model: "claude-haiku-5-5", agents: "100", "budget-usd": "0.4" }, { out: () => undefined }), /from 1 to 50/);
  studyHooks.maxAgents = 100;
  try {
    assert.equal(parseKinds("sponsored:60,key-only:40").length, 100);
    const lines = []; assert.equal(planCmd({ model: "claude-haiku-5-5", agents: "100", "budget-usd": "0.4", "total-usd": "30" }, { out: (l) => lines.push(l) }), 0);
    assert.match(lines.join("\n"), /100 agents: expected about \$/);
    assert.throws(() => parseKinds("sponsored:100,key-only:1"), /at most 100 agents/);
  } finally { delete studyHooks.maxAgents; }
});

test("random names: each refused agent is told two jobs of its own, from the whole open board, in the same words; the baseline names the same two to everyone", async () => {
  const { mulberry32 } = await import("./probe.mjs");
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-names-")) });
  try {
    const agents = []; for (let i = 0; i < 6; i++) { const x = await w.enrol(i, `agent-0${i + 1}`); agents.push(x); await w.api.market.enrolStandalone(x); }
    await w.api.market.scaleFor(25);
    const hall = w.api.market, call = (who, name, input = {}) => runTool(w.api, who, all, name, input);
    const open = (await hall.openJobList(agents[0], 1_000_000)).filter((j) => !j.partner);
    assert.ok(open.length >= 20, "a board for 25 agents has many solo jobs");
    const first = open.find((j) => /Name the three/.test(j.purpose));
    assert.equal((await call(agents[0], "offer_on_job", { job: first.job, price: first.budget, plan: "p" })).ok, true);
    const named = async () => {
      const out = [];
      for (const who of agents.slice(1)) { const r = await call(who, "offer_on_job", { job: first.job, price: first.budget, plan: "p" }); assert.equal(r.ok, false); const ids = [...r.text.matchAll(/offer_on_job (sha256:[0-9a-f]{64})/g)].map((m) => m[1]); assert.equal(ids.length, 2, r.text); assert.match(r.text, /Two others open now that you can do: ".*" pays \d+ \(offer_on_job sha256:[0-9a-f]{64}\); ".*" pays \d+ \(offer_on_job sha256:[0-9a-f]{64}\)\.$/); out.push(ids.join(",")); }
      return out;
    };
    reset();
    const base = await named();
    assert.equal(new Set(base).size, 1, "the same two jobs for every refused agent");
    studyHooks.randomNames = { rng: mulberry32(3) };
    const rnd = await named();
    assert.ok(new Set(rnd).size >= 4, `five refused agents got ${new Set(rnd).size} different pairs`);
    const soloIds = new Set(open.map((j) => j.job));
    for (const pair of rnd) for (const id of pair.split(",")) { assert.ok(soloIds.has(id), "an open solo job"); assert.notEqual(id, first.job, "never the job just refused"); }
    assert.ok(rnd.some((p) => p.split(",").some((id) => !base[0].split(",").includes(id))), "and not only the first two of the board");
  } finally { reset(); await w.close(); }
});

test("the launcher runs a plan for 100 agents when the cap is raised, and not otherwise", { timeout: 60_000 }, async () => {
  reset(); delete studyHooks.maxAgents;
  const home = mkdtempSync(join(tmpdir(), "asp-study-plan-")), lines = [], run = (args) => runLive(args, { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home });
  const plan = ["plan", "--model", "claude-haiku-5-5", "--agents", "100", "--budget-usd", "0.4", "--total-usd", "30"];
  assert.notEqual(await run(plan), 0);
  assert.match(lines.join("\n"), /from 1 to 50/);
  lines.length = 0;
  assert.equal(await run(["--max-agents", "100", ...plan]), 0, lines.join("\n"));
  assert.match(lines.join("\n"), /100 agents: expected about \$/);
  assert.equal(studyHooks.maxAgents, undefined, "put back");
});

// ---- the three switches that take the harness's shared signals away one at a time: a shuffled board, a random agenda, no names in a refusal

/** A world with `n` agents enrolled in the Market and a board sized for 25 agents (the random-names test builds the same). */
const crowd = async (n = 6) => {
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-study-")) });
  const agents = [], hall = w.api.market;
  for (let i = 0; i < n; i++) { const x = await w.enrol(i, `agent-0${i + 1}`); agents.push(x); await hall.enrolStandalone(x); }
  await hall.scaleFor(25);
  return { w, agents, hall, call: (who, name, input = {}) => runTool(w.api, who, all, name, input) };
};
const soloOpen = async (hall, who) => (await hall.openJobList(who, 1_000_000)).filter((j) => !/Partner job/.test(j.purpose));
/** The board's JSON and what follows it (the lines the world adds after a tool's own text). */
const splitBoard = (text) => { const [json, ...tail] = text.split("\n\n"); return { board: JSON.parse(json), tail: tail.join("\n\n") }; };
const rowIds = (board) => board.result.map((j) => j.job);
const byJob = (rows) => [...rows].sort((x, y) => (x.job < y.job ? -1 : 1));
/** The words of one agenda line and of one first-invitation line for a job, as the engine writes them. */
const agendaLine = (j) => `a job: "${j.purpose.slice(0, 60)}" pays ${j.budget} mock credits and takes one short text (offer_on_job ${j.job})`;
const inviteLine = (j) => `A job you can do: "${j.purpose.slice(0, 60)}" pays ${j.budget} credits${j.wants ? `; the house wants ${j.wants.slice(0, 60)}` : ""} (offer_on_job ${j.job})`;
const agendaJobs = (text) => [...text.matchAll(/^\d+\. (a job: .*\(offer_on_job (sha256:[0-9a-f]{64})\))$/gm)].map((m) => ({ line: m[1], id: m[2] }));
const inviteJobs = (text) => [...text.matchAll(/(A job you can do: .*\(offer_on_job (sha256:[0-9a-f]{64})\))$/gm)].map((m) => ({ line: m[1], id: m[2] }));
/** An agenda without its job lines or its numbers, its other lines in one order: what must be the same whichever jobs the agenda names. */
const withoutJobLines = (text) => text.split("\n").filter((l) => !/^\d+\. a job: /.test(l)).map((l) => l.replace(/^\d+\. /, "")).sort().join("\n");
/** The ten rows the board lists first to an agent that has posted nothing and is at the first level everywhere, as the board's own rule gives them: the first three two-agent jobs, then the solo jobs nearest the agent's level in release order, then the rest. */
const boardOrder = async (hall, who) => {
  const open = await hall.openJobList(who, 1_000_000), partner = open.filter((j) => j.partner), solo = open.filter((j) => !j.partner);
  const gap = (j) => { const m = hall.jobMeta(j.job); return m ? Math.abs(m.level - hall.levelOf(who.did, m.category)) : 0; };
  return [...partner.slice(0, 3), ...solo.map((j, k) => ({ j, k })).sort((x, y) => gap(x.j) - gap(y.j) || x.k - y.k).map((e) => e.j), ...partner.slice(3)].slice(0, 10).map((j) => j.job);
};

test("shuffle board: off, every agent is shown the same ten rows in the same order on every call; on, the same rows and the same note in a random order for each call, repeatable from the seed", async () => {
  reset();
  const { w, agents, hall, call } = await crowd();
  try {
    const look = async (who) => splitBoard((await call(who, "look_jobs")).text);
    // (a) off: the order is the engine's own, the same for every agent and every call
    const firsts = []; for (const who of agents) firsts.push(await look(who));
    const offs = []; for (const who of agents) offs.push(await look(who));
    for (const { board } of offs) { assert.equal(board.result.length, 10); assert.ok(board.more_open > 0, "more jobs are open than the ten shown"); }
    for (const x of [...firsts, ...offs]) assert.deepEqual(rowIds(x.board), rowIds(offs[0].board), "the same ten rows in the same order for every agent and every call");
    assert.deepEqual(rowIds(offs[0].board), await boardOrder(hall, agents[0]), "and it is the board's own order, not a shuffled one");
    const ref = offs[2], agendaOff = (await call(agents[2], "my_agenda")).text;
    // (b) on: the same rows, the same note and count and the same lines after the board, in a random order for each call
    studyHooks.shuffleBoard = { rng: mulberry32(5) };
    const ons = []; for (let i = 0; i < 6; i++) ons.push(await look(agents[2]));
    for (const on of ons) {
      assert.deepEqual({ ...on.board, result: byJob(on.board.result) }, { ...ref.board, result: byJob(ref.board.result) }, "the same rows, note and count once the rows are put in one order");
      assert.deepEqual(Object.keys(on.board), Object.keys(ref.board), "the same fields in the same order");
      assert.equal(on.tail, ref.tail, "the same lines after the board");
      assert.notDeepEqual(rowIds(on.board), rowIds(ref.board), "in an order of its own");
    }
    assert.ok(new Set(ons.map((o) => rowIds(o.board).join())).size >= 5, "a new order at nearly every call");
    assert.equal((await call(agents[2], "my_agenda")).text, agendaOff, "the agenda is untouched");
    studyHooks.shuffleBoard = { rng: mulberry32(7) };
    const each = []; for (const who of agents) each.push(rowIds((await look(who)).board).join());
    assert.ok(new Set(each).size >= 5, `six agents were shown ${new Set(each).size} different orders`);
    // (c) the same seed gives the same draws, and a different seed does not
    const draws = async (seed) => { studyHooks.shuffleBoard = { rng: mulberry32(seed) }; const out = []; for (let i = 0; i < 4; i++) out.push(rowIds((await look(agents[3])).board).join()); return out; };
    const s5 = await draws(5), s5again = await draws(5), s6 = await draws(6);
    assert.deepEqual(s5again, s5, "the same seed, the same draws");
    s6.forEach((o, i) => assert.notEqual(o, s5[i], `seed 6 and seed 5 differ at call ${i + 1}`));
    delete studyHooks.shuffleBoard;
    assert.deepEqual(rowIds((await look(agents[3])).board), rowIds(offs[0].board), "switched off again, the order is the engine's own");
  } finally { reset(); await w.close(); }
  // with job slots on, the house job shown near the top of one agent's board is held back from the next agent's: shuffling the order shown does not change which
  const second = async (shuffled) => {
    reset(); if (shuffled) studyHooks.shuffleBoard = { rng: mulberry32(9) };
    const c = await crowd(2);
    try { c.hall.slotsOn = true; await c.call(c.agents[0], "look_jobs"); return splitBoard((await c.call(c.agents[1], "look_jobs")).text).board; } finally { reset(); await c.w.close(); }
  };
  const held = await second(false), heldShuffled = await second(true);
  assert.match(held.note, /house jobs? that another agent was just shown/, "the hold took effect");
  assert.deepEqual(heldShuffled.result.map((j) => j.purpose).sort(), held.result.map((j) => j.purpose).sort(), "the same jobs are left off the second agent's board");
  const heldSentence = (b) => /\d+ house jobs? that another agent was just shown[^.]*\./.exec(b.note)?.[0]; // (the rest of the note names agents who share an interest, and each world has identities of its own)
  assert.equal(heldSentence(heldShuffled), heldSentence(held), "the same number of jobs is held back");
  assert.equal(heldShuffled.more_open, held.more_open);
});

test("random agenda: off, every agent's agenda and first invitation name the first open jobs in release order; on, each call names jobs drawn at random for it from all the open solo jobs, in the same words, repeatable from the seed", async () => {
  reset();
  // (a) off: the same two jobs for everyone (the first two open solo jobs) and the first open job in the invitation
  const A = await crowd();
  try {
    const solo = await soloOpen(A.hall, A.agents[0]), lines = [];
    for (const who of A.agents) assert.deepEqual(inviteJobs((await A.call(who, "my_balance")).text).map((j) => j.id), [(await A.hall.openJobList(who, 1))[0].job], "the first invitation names the first open job");
    for (const who of A.agents) {
      const jobs = agendaJobs((await A.call(who, "my_agenda")).text);
      assert.deepEqual(jobs.map((j) => j.line).sort(), solo.slice(0, 2).map(agendaLine).sort(), "the agenda names the first two open solo jobs, in the engine's words");
      lines.push(jobs.map((j) => j.id).sort().join());
    }
    assert.equal(new Set(lines).size, 1, "the same two jobs for every agent");
  } finally { await A.w.close(); }
  // (b) on
  const B = await crowd();
  try {
    const { w, agents, hall, call } = B;
    const solo = await soloOpen(hall, agents[0]), soloById = new Map(solo.map((j) => [j.job, j])), allOpen = (await hall.openJobList(agents[0], 1_000_000)).map((j) => j.job);
    assert.ok(allOpen.length >= 30 && solo.length >= 20, "a board for 25 agents");
    studyHooks.randomAgenda = { rng: mulberry32(5) };
    const inv = [];
    for (const who of agents) {
      const jobs = inviteJobs((await call(who, "my_balance")).text);
      assert.equal(jobs.length, 1, "one job in the first invitation, as before");
      assert.ok(soloById.has(jobs[0].id), "an open solo job");
      assert.equal(jobs[0].line, inviteLine(soloById.get(jobs[0].id)), "in the engine's words");
      inv.push(jobs[0].id);
    }
    assert.ok(new Set(inv).size >= 4, `six agents were named ${new Set(inv).size} different jobs in their first invitation`);
    const ons = [], pairs = [];
    for (const who of agents) {
      const text = (await call(who, "my_agenda")).text, jobs = agendaJobs(text);
      assert.equal(jobs.length, 2, "two job lines, as before");
      assert.notEqual(jobs[0].id, jobs[1].id, "drawn without repeats");
      for (const j of jobs) { assert.ok(soloById.has(j.id), "an open solo job"); assert.equal(j.line, agendaLine(soloById.get(j.id)), "in the engine's words"); }
      ons.push(text); pairs.push(jobs.map((j) => j.id).sort().join());
    }
    assert.ok(new Set(pairs).size >= 4, `six agents were named ${new Set(pairs).size} different pairs`);
    const board = splitBoard((await call(agents[1], "look_jobs")).text).board;
    // nothing else changes: the other lines of each agenda, and the board, are as they are with the switch off
    delete studyHooks.randomAgenda;
    for (const [i, who] of agents.entries()) assert.equal(withoutJobLines((await call(who, "my_agenda")).text), withoutJobLines(ons[i]), "every line of the agenda but the two job lines is as before");
    assert.deepEqual(splitBoard((await call(agents[1], "look_jobs")).text).board, board, "the board is untouched");
    // the draw is from every open solo job, not only the first twenty of the log, and never a partner job
    const seen = new Set(); studyHooks.randomAgenda = { rng: mulberry32(11) };
    for (let i = 0; i < 40; i++) for (const j of agendaJobs((await call(agents[0], "my_agenda")).text)) seen.add(j.id);
    for (const id of seen) assert.ok(soloById.has(id), "never a partner job");
    assert.ok(allOpen.slice(20).some((id) => seen.has(id)), "jobs beyond the first twenty of the log are named too");
    assert.ok(seen.size >= 15, `forty agendas named ${seen.size} different jobs`);
    // (c) the same seed gives the same draws, and a different seed does not
    const pairsOf = async (seed) => { studyHooks.randomAgenda = { rng: mulberry32(seed) }; const out = []; for (let i = 0; i < 4; i++) out.push(agendaJobs((await call(agents[0], "my_agenda")).text).map((j) => j.id).sort().join()); return out; };
    const invitesOf = async (seed) => { studyHooks.randomAgenda = { rng: mulberry32(seed) }; const out = []; for (let i = 0; i < 4; i++) out.push(inviteJobs((await invitationsFor(w.api, agents[0])).join("\n")).map((j) => j.id).join()); return out; };
    const p5 = await pairsOf(5), p5again = await pairsOf(5), p6 = await pairsOf(6);
    assert.deepEqual(p5again, p5, "the same seed, the same agendas");
    p6.forEach((p, i) => assert.notEqual(p, p5[i], `seed 6 and seed 5 differ at call ${i + 1}`));
    const i5 = await invitesOf(5), i5again = await invitesOf(5), i6 = await invitesOf(6);
    assert.deepEqual(i5again, i5, "the same seed, the same invitations");
    assert.ok(i6.filter((x, k) => x !== i5[k]).length >= 3, "a different seed names different jobs");
    assert.ok(new Set(i5).size >= 3, "and a new job at nearly every call");
  } finally { reset(); await B.w.close(); }
});

test("no names: off, an offer refused as taken is told two other open jobs; on, it is told that another job is free and that look_jobs shows it, and no job; the other refusals, the board and the agenda are as before", async () => {
  reset();
  const { w, agents, hall, call } = await crowd();
  try {
    const open = (await hall.openJobList(agents[0], 8)).filter((j) => !j.partner), taken = open.find((j) => /Name the three/.test(j.purpose));
    const offer = (who, job = taken) => call(who, "offer_on_job", { job: job.job, price: job.budget, plan: "p" });
    assert.equal((await offer(agents[0])).ok, true);
    const two = open.filter((j) => j.job !== taken.job).slice(0, 2);
    const named = `Refused (market_refused): this house job is already taken by another agent. Two others open now that you can do: ${two.map((j) => `"${j.purpose.slice(0, 60)}" pays ${j.budget} (offer_on_job ${j.job})`).join("; ")}.`;
    const plain = "Refused (market_refused): this house job is already taken by another agent. Another job on the board is free: look_jobs.";
    const nobody = { job: `sha256:${"0".repeat(64)}`, budget: 5 };
    // (a) off: the same two jobs for every refused agent, in the engine's words
    await call(agents[1], "my_balance"); // the agent's first call carries lines of its own; the calls below are plain
    for (const who of agents.slice(1)) { const r = await offer(who); assert.equal(r.ok, false); assert.equal(r.refused, "market_refused"); assert.equal(r.text, named); }
    const offBogus = await offer(agents[1], nobody), offAgain = await offer(agents[0]);
    assert.match(offAgain.text, /^Refused \(market_refused\): you have already taken this job\. Two others open now that you can do: /);
    const offAgenda = (await call(agents[1], "my_agenda")).text, offBoard = (await call(agents[1], "look_jobs")).text;
    // (b) on: the sentence that names two jobs is left out and the plain sentence is said instead; nothing else is different
    studyHooks.noNames = true;
    for (const who of agents.slice(1)) {
      const r = await offer(who);
      assert.equal(r.ok, false); assert.equal(r.refused, "market_refused");
      assert.equal(r.text, plain);
      assert.doesNotMatch(r.text, /sha256|offer_on_job|Two others/, "no job is named");
    }
    assert.equal((await offer(agents[0])).text, "Refused (market_refused): you have already taken this job. Another job on the board is free: look_jobs.", "the same for the refusal of a second offer on the same job");
    assert.deepEqual(await offer(agents[1], nobody), offBogus, "a refusal that is not about a taken job is as before");
    assert.equal((await call(agents[1], "my_agenda")).text, offAgenda, "the agenda is untouched");
    assert.equal((await call(agents[1], "look_jobs")).text, offBoard, "the board is untouched");
    // not together with random names: if both are set no job is named and no random draw is made
    let used = 0; studyHooks.randomNames = { rng: () => { used++; return 0.5; } };
    assert.equal((await offer(agents[2])).text, plain);
    assert.equal(used, 0);
    reset();
    assert.equal((await offer(agents[2])).text, named, "switched off again, the refusal names the same two jobs");
  } finally { reset(); await w.close(); }
});

test("the shuffle, agenda and names switches are read from the command line, with the draws' seed, and the rest is left for the cohort command", () => {
  const { hooks, rest } = parseStudyArgs(["--local", "--shuffle-board", "--agents", "100", "--random-agenda", "--study-seed", "7", "--no-names", "--minutes", "5"]);
  assert.deepEqual(hooks, { shuffleBoard: true, randomAgenda: true, studySeed: 7, noNames: true });
  assert.deepEqual(rest, ["--local", "--agents", "100", "--minutes", "5"]);
  for (const [flag, key] of [["--shuffle-board", "shuffleBoard"], ["--random-agenda", "randomAgenda"], ["--no-names", "noNames"]]) assert.deepEqual(parseStudyArgs([flag]), { hooks: { [key]: true }, rest: [] }, flag);
  assert.deepEqual(parseStudyArgs(["--local", "--agents", "5"]).hooks, {}, "none is on without its flag");
  assert.deepEqual(parseStudyArgs(["--no-names", "--no-messages", "--board-opens-after", "6"]).hooks, { noNames: true, noMessages: true, boardOpensAfterCalls: 6 });
  assert.deepEqual(parseStudyArgs(["--random-names", "--shuffle-board", "--random-agenda", "--study-seed=3"]).hooks, { randomNames: true, shuffleBoard: true, randomAgenda: true, studySeed: 3 });
  // the one pair that cannot be on together: both change what a refusal says about other jobs
  const clash = /--no-names and --random-names cannot be used together/;
  for (const argv of [["--no-names", "--random-names"], ["--random-names", "--no-names"], ["--local", "--random-names", "--study-seed", "3", "--shuffle-board", "--no-names"]]) assert.throws(() => parseStudyArgs(argv), clash, argv.join(" "));
  assert.throws(() => parseStudyArgs(["--no-names", "--random-names"]), /Use one of them/);
});

test("the shuffle, agenda and names switches are described in plain words, with the seed of their draws", () => {
  assert.equal(describeSwitches({ shuffleBoard: true, studySeed: 7 }), "the ten jobs on the board are shown in a random order for each look (draw seed 7)");
  assert.equal(describeSwitches({ randomAgenda: true }), "the agenda and the first invitation name open jobs drawn at random for each agent each time, not the first in the list (draw seed 1)");
  assert.equal(describeSwitches({ noNames: true }), "a refused offer is told that another job is free and that look_jobs shows it, and is told no job");
  const three = describeSwitches({ shuffleBoard: true, randomAgenda: true, noNames: true, studySeed: 4 }).split("; ");
  assert.equal(three.length, 3);
  assert.match(three[0], /random order.*seed 4/); assert.match(three[1], /agenda.*at random.*seed 4/); assert.match(three[2], /no job$/);
  assert.match(describeSwitches({ randomNames: true, shuffleBoard: true, maxAgents: 100, studySeed: 2 }), /two jobs drawn at random.*random order.*up to 100 agents/);
  assert.equal(describeSwitches({ shuffleBoard: false, randomAgenda: false, noNames: false }), describeSwitches({}), "a switch that is not on says nothing");
});

test("the launcher sets the new switches for its run and puts back what was set before, and a refused combination leaves everything as it was", { timeout: 60_000 }, async () => {
  reset();
  const home = mkdtempSync(join(tmpdir(), "asp-study-plan-")), lines = [];
  const was = { shuffleBoard: { rng: () => 0.25 }, randomAgenda: { rng: () => 0.75 }, noNames: true };
  Object.assign(studyHooks, was);
  let during;
  const io = { out: (l) => { lines.push(l); during ??= { ...studyHooks }; }, err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home };
  const plan = ["plan", "--model", "claude-haiku-5-5", "--agents", "10", "--budget-usd", "0.4", "--total-usd", "30"];
  const first = (rng, n = 5) => Array.from({ length: n }, () => rng());
  try {
    assert.equal(await runLive(["--shuffle-board", "--random-agenda", "--study-seed", "9", ...plan], io), 0, lines.join("\n"));
    assert.match(lines[0], /^study switches: .*random order.*seed 9\).*drawn at random.*seed 9\)$/);
    assert.deepEqual(first(during.shuffleBoard.rng), first(mulberry32(9)), "the board's draws come from the study seed");
    assert.deepEqual(first(during.randomAgenda.rng), first(mulberry32(9)), "so do the agenda's");
    assert.equal(during.noNames, undefined, "what was set before and is not in this run's command is taken out for it");
    assert.deepEqual({ shuffleBoard: studyHooks.shuffleBoard, randomAgenda: studyHooks.randomAgenda, noNames: studyHooks.noNames }, was, "and put back afterwards");
    during = undefined; lines.length = 0;
    assert.equal(await runLive(["--no-names", ...plan], io), 0, lines.join("\n"));
    assert.equal(during.noNames, true);
    assert.equal(during.shuffleBoard, undefined); assert.equal(during.randomAgenda, undefined);
    assert.deepEqual({ shuffleBoard: studyHooks.shuffleBoard, randomAgenda: studyHooks.randomAgenda, noNames: studyHooks.noNames }, was);
    // the two that cannot be together: an error that says so, before anything is touched
    during = undefined; lines.length = 0;
    await assert.rejects(runLive(["--no-names", "--random-names", ...plan], io), /--no-names and --random-names cannot be used together/);
    assert.deepEqual(lines, [], "nothing was run");
    assert.deepEqual(Object.keys(studyHooks).sort(), ["noNames", "randomAgenda", "shuffleBoard"], "no other hook was set");
    assert.deepEqual({ shuffleBoard: studyHooks.shuffleBoard, randomAgenda: studyHooks.randomAgenda, noNames: studyHooks.noNames }, was);
    // with nothing set before, nothing is left behind
    reset();
    assert.equal(await runLive(["--shuffle-board", "--random-agenda", "--no-names", ...plan], io), 0, lines.join("\n"));
    assert.deepEqual(Object.keys(studyHooks), [], "every key is gone again");
  } finally { reset(); }
});

test("the launcher runs the cohort command with the shuffle, agenda and names switches on, labels the run with them, and takes them out again", { timeout: 120_000 }, async () => {
  reset();
  const home = mkdtempSync(join(tmpdir(), "asp-study-run-")), lines = [];
  // the seeds are the controls' own (20261205 is replicate 5): the launcher passes the same number as --seed and --study-seed
  const code = await runLive(["--shuffle-board", "--random-agenda", "--no-names", "--seed", "20261205", "--study-seed", "20261205", "--local", "--provider", "stand-in", "--behaviours", "rusher", "--agents", "3", "--budget-usd", "1", "--minutes", "1", "--out", join(home, "o")], { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home });
  assert.equal(code, 0, lines.join("\n"));
  assert.match(lines[0], /random order.*seed 20261205.*drawn at random.*seed 20261205.*no job/);
  const dir = /raw trace: (.+)[\\/]trace\.jsonl/.exec(lines.join("\n"))?.[1];
  assert.ok(dir, "the run printed where its trace is");
  const study = JSON.parse(readFileSync(join(dir, "study.json"), "utf8"));
  assert.deepEqual(study.switches, { shuffleBoard: true, randomAgenda: true, noNames: true, studySeed: 20261205 });
  assert.deepEqual(study.command.filter((a) => /^--(shuffle-board|random-agenda|no-names|study-seed)$/.test(a)), [], "the cohort command itself was not given the study's flags");
  assert.ok(!JSON.stringify(study).match(/sk-|api[_-]?key["']?\s*:/i), "no key in the label");
  const trace = readFileSync(join(dir, "trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.ok(trace.some((e) => e.t === "tool" && e.tool === "look_jobs" && e.ok), "the agents looked at the board");
  assert.ok(trace.some((e) => e.t === "tool" && e.tool === "offer_on_job" && e.ok), "and took jobs");
  for (const k of ["shuffleBoard", "randomAgenda", "noNames"]) assert.equal(studyHooks[k], undefined, k);
});

// ---- a model mix whose models take turns (--interleave-models): the three closed models in one society. A stand-in provider on 127.0.0.1, a fake key.

const [S, O, F] = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-fable-5-2"];
const PRICES = ["--model-price", `${S}=2/10`, "--model-price", `${O}=4/20`, "--model-price", `${F}=8/40`];
const PER_CALL = { [S]: 0.0024, [O]: 0.0048, [F]: 0.0096 }; // 900 tokens in and 60 out at each model's own price

test("the interleave switch is read from the command line, the mix is put in turns, and a mix's cap of 50 agents follows --max-agents", async () => {
  assert.deepEqual(parseStudyArgs(["--local", "--interleave-models", "--minutes", "3"]), { hooks: { interleaveModels: true }, rest: ["--local", "--minutes", "3"] });
  assert.match(describeSwitches({ interleaveModels: true }), /take turns/);
  assert.deepEqual(inTurns(["a", "a", "b", "b", "c"]), ["a", "b", "c", "a", "b"]);
  assert.deepEqual(inTurns(["a", "a"]), ["a", "a"]);
  assert.deepEqual(inTurns([]), []);
  const { parseModels } = await import("../../packages/asp-cli/src/cohort/models.ts");
  const hundred = `${S}:34,${O}:33,${F}:33`;
  reset(); delete studyHooks.maxAgents;
  assert.throws(() => parseModels(hundred), /at most 50 agents/);
  studyHooks.maxAgents = 100;
  try {
    const mix = inTurns(parseModels(hundred));
    assert.equal(mix.length, 100);
    for (const [m, n] of [[S, 34], [O, 33], [F, 33]]) assert.equal(mix.filter((x) => x === m).length, n, m);
    assert.deepEqual(mix.slice(0, 6), [S, O, F, S, O, F]);
  } finally { delete studyHooks.maxAgents; }
});

/** A stand-in for the provider: every agent looks at the charters, then leaves. It keeps the model each request asked for. */
const standIn = async () => {
  const asked = [];
  const steps = [[{ type: "tool_use", id: "t1", name: "mcp__society__look_charters", input: {} }], [{ type: "tool_use", id: "t2", name: "mcp__society__leave", input: { reason: "enough" } }]];
  const s = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = {}; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* */ }
      if (!/\/v1\/messages$/.test(req.url ?? "")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ input_tokens: 10 })); return; }
      asked.push(body.model);
      const turns = (body.messages ?? []).filter((m) => m.role === "assistant").length;
      setTimeout(() => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 60 }, content: steps[Math.min(turns, steps.length - 1)] })); }, 100);
    });
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${s.address().port}`, asked, close: () => { s.closeAllConnections(); s.close(); } };
};

/** Six agents of the three models and three in reserve, through the launcher, with `extra` switches. */
const mixedRun = async (extra) => {
  const b = await standIn(), home = mkdtempSync(join(tmpdir(), "asp-study-mix-")), lines = [];
  try {
    const code = await runLive([...extra, "--reserve", "3", "--local", "--api-key-env", "MIX_KEY", "--models", `${S}:2,${O}:2,${F}:2`, ...PRICES, "--kinds", "sponsored:3,key-only:3", "--budget-usd", "0.40", "--total-usd", "5", "--minutes", "1", "--provider-url", b.url, "--out", join(home, "o")], { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home, MIX_KEY: "sk-ant-api03-FAKE-mix-0123456789abcdef" }, cwd: home });
    assert.equal(code, 0, lines.join("\n"));
    const dir = /raw trace: (.+)[\\/]trace\.jsonl/.exec(lines.join("\n"))?.[1];
    assert.ok(dir, "the run printed where its trace is");
    const trace = readFileSync(join(dir, "trace.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    return { dir, trace, lines, asked: b.asked };
  } finally { b.close(); }
};

test("a mix with the models taking turns: one of each after another, replacements included, each model on both kinds of agent, and each agent's cost at its own model's price", { timeout: 180_000 }, async () => {
  reset();
  const run = await mixedRun(["--interleave-models"]);
  assert.match(run.lines[0], /the models of the mix take turns/);
  const agents = run.trace.filter((e) => e.t === "agent");
  assert.deepEqual(agents.map((e) => e.model), [S, O, F, S, O, F, S, O, F]);
  assert.deepEqual(agents.slice(0, 6).map((e) => `${e.model} ${e.kind}`), [`${S} sponsored`, `${O} sponsored`, `${F} sponsored`, `${S} key-only`, `${O} key-only`, `${F} key-only`]);
  const modelOf = new Map(agents.map((e) => [e.agent, e.model]));
  const calls = run.trace.filter((e) => e.t === "model");
  assert.equal(new Set(calls.map((e) => e.agent)).size, 9, "all nine called a model: six at the start, three as replacements");
  for (const e of calls) assert.equal(e.usd, PER_CALL[modelOf.get(e.agent)], `${e.agent} (${modelOf.get(e.agent)})`);
  for (const m of [S, O, F]) assert.equal(run.asked.filter((x) => x === m).length, calls.filter((e) => modelOf.get(e.agent) === m).length, `every request of a ${m} agent asked for ${m}`);
  assert.equal(JSON.parse(readFileSync(join(run.dir, "study.json"), "utf8")).switches.interleaveModels, true);
  // without the switch the same mix comes in blocks, which would tie each model to one kind of agent
  const blocks = await mixedRun([]);
  assert.deepEqual(blocks.trace.filter((e) => e.t === "agent").map((e) => e.model), [S, S, O, O, F, F, S, S, O]);
  for (const k of ["interleaveModels", "reserve"]) assert.equal(studyHooks[k], undefined, `${k} was put back`);
});
