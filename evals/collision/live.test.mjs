// Tests of the study's live switches (evals/collision/live.mjs and packages/asp-cli/src/cohort/study.ts): messages off and a late board. No key, no network.
//   node --test evals/collision/live.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootWorld } from "../../packages/asp-cli/src/cohort/world.ts";
import { runTool, stripExtras, TOOLS } from "../../packages/asp-cli/src/cohort/tools.ts";
import { studyHooks } from "../../packages/asp-cli/src/cohort/study.ts";
import { describeSwitches, parseStudyArgs, runLive } from "./live.mjs";

const all = new Set(TOOLS.map((t) => t.scope));
const reset = () => { delete studyHooks.noMessages; delete studyHooks.boardOpensAfterCalls; };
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
  for (const bad of [["--max-agents", "0"], ["--max-agents", "x"], ["--study-seed", "-1"], ["--max-agents"]]) assert.throws(() => parseStudyArgs(bad), /whole number from 1 to 1000/, bad.join(" "));
  assert.match(describeSwitches(hooks), /random.*seed 7.*up to 100 agents/);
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
