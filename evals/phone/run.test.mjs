// The runner: the cost line comes first, caps, the key by variable name only, resume, failure, and nothing secret in any file. The engine is replaced by a fake spawner.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkKeyEnv, engineArgs, makePlan, parseOptions, runSeries, selectTasks, spentIn } from "./run.mjs";
import { writeCohort } from "./lib/fixture.mjs";
import { loadTasks } from "./grade.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const tasks = loadTasks(here);
const suite = JSON.parse(readFileSync(join(here, "suite.json"), "utf8"));
const index = JSON.parse(readFileSync(join(here, "index.json"), "utf8")).index;
const tmp = () => mkdtempSync(join(tmpdir(), "phone-run-"));
const SENTINEL = "SENTINEL-NOT-A-REAL-KEY-0123456789";

const opts = (extra = {}) => ({ model: "m-a", provider: "stand-in", keyEnv: undefined, budgetUsd: 1, totalUsd: undefined, attempts: 3, batch: undefined, seeds: selectTasks(suite, index, { sets: ["contact-13"], levels: ["0", "2"] }), runId: "r1", runDir: join(tmp(), "r1"), ...extra });

test("choosing tasks by id, set, level, category and limit", () => {
  assert.equal(selectTasks(suite, index, {}).length, 64);
  assert.equal(selectTasks(suite, index, { sets: ["sched-01"] }).length, 4);
  assert.deepEqual(selectTasks(suite, index, { sets: ["sched-01"], levels: ["3"] }).map((s) => s.id), ["sched-01-L3"]);
  assert.equal(selectTasks(suite, index, { categories: ["update-a-contact"] }).length, 4);
  assert.equal(selectTasks(suite, index, { limit: 5 }).length, 5);
  assert.equal(selectTasks(suite, index, { ids: ["nope"] }).length, 0);
});

test("the cost line: counts, worst case, the cap that binds, and no invented price", () => {
  const p = makePlan({ seeds: new Array(64).fill(0), attempts: 3, budgetUsd: 0.5, totalUsd: 20, priceIn: 1, priceOut: 5 });
  assert.equal(p.runs, 192);
  assert.equal(p.worst, 20);
  assert.match(p.line, /^COST: 64 task\(s\) x 3 attempt\(s\) = 192 agent run\(s\)/);
  assert.match(p.line, /at most \$20 can be spent/);
  assert.match(p.line, /a guess, not measured/);
  const q = makePlan({ seeds: new Array(4).fill(0), attempts: 3, budgetUsd: 1, totalUsd: undefined });
  assert.match(q.line, /No prices were given/);
  assert.equal(makePlan({ seeds: new Array(10).fill(0), attempts: 1, budgetUsd: 1, batch: 4 }).batches, 3);
});

test("--api-key-env takes a name; a key in its place is refused and never shown", () => {
  assert.equal(checkKeyEnv("ANTHROPIC_API_KEY"), "ANTHROPIC_API_KEY");
  for (const bad of ["sk-ant-api03-abcdef", "sk_live_abc", "has space", "x=y", "", undefined, "1ABC"]) {
    assert.throws(() => checkKeyEnv(bad), (e) => /NAME of an environment variable/.test(e.message) && !(bad && e.message.includes(bad)));
  }
});

test("options: a real model needs a cap, a key variable that is set (a dry run does not), and a known provider", () => {
  const base = ["--model", "claude-haiku-5-5", "--budget-usd", "0.5", "--sets", "sched-01"];
  assert.throws(() => parseOptions(base), /--total-usd is needed/);
  assert.throws(() => parseOptions([...base, "--total-usd", "5"]), /--api-key-env is needed/);
  assert.throws(() => parseOptions([...base, "--total-usd", "5", "--api-key-env", "PHONE_TEST_KEY_UNSET"], {}), /is not set in this window/);
  assert.equal(parseOptions([...base, "--total-usd", "5", "--api-key-env", "PHONE_TEST_KEY"], { PHONE_TEST_KEY: SENTINEL }).keyEnv, "PHONE_TEST_KEY");
  assert.equal(parseOptions([...base, "--total-usd", "5", "--api-key-env", "PHONE_TEST_KEY_UNSET", "--dry-run"], {}).dryRun, true);
  assert.throws(() => parseOptions(["--model", "m", "--budget-usd", "1", "--provider", "other"]), /--provider is/);
  assert.throws(() => parseOptions(["--model", "m", "--provider", "stand-in"]), /--budget-usd is needed/);
  assert.throws(() => parseOptions(["--model", "m", "--provider", "stand-in", "--budget-usd", "1", "--sets", "zzz"]), /no task matches/);
  assert.throws(() => parseOptions(["--model", "m", "--provider", "stand-in", "--budget-usd=-1"]), /above 0/);
  const stand = parseOptions(["--model", "stand-in", "--provider", "stand-in", "--budget-usd", "1", "--sets", "sched-01", "--attempts", "2"]);
  assert.equal(stand.attempts, 2);
  assert.equal(stand.seeds.length, 4);
});

test("the engine arguments name the variable, never hold a key, and use the phone-only task mode", () => {
  const a = engineArgs({ model: "claude-haiku-5-5", provider: "anthropic", keyEnv: "ANTHROPIC_API_KEY", budgetUsd: 0.5, priceIn: 1, priceOut: 5, maxTurns: 40, providerUrl: "http://127.0.0.1:8787" }, "s.json", "out", 8, 12);
  assert.deepEqual(a.slice(0, 5), ["society", "cohort", "--local", "--agents", "8"]);
  for (const f of ["--phone-only", "--phone-tasks", "--api-key-env", "ANTHROPIC_API_KEY", "--provider-url", "--max-turns", "--budget-usd", "--total-usd"]) assert.ok(a.includes(f), f);
  assert.ok(!a.includes("--provider"), "no provider flag for a real model");
  const s = engineArgs({ model: "stand-in", provider: "stand-in", budgetUsd: 1, behaviours: "phone_task" }, "s.json", "out", 2, 2);
  assert.ok(s.includes("--provider") && s.includes("stand-in") && !s.includes("--api-key-env"));
  assert.deepEqual(s.slice(s.indexOf("--behaviours")), ["--behaviours", "phone_task"]);
});

test("--dry-run prints the cost line FIRST, runs nothing and writes nothing", () => {
  const out = tmp();
  const r = spawnSync(process.execPath, [join(here, "run.mjs"), "--provider", "stand-in", "--model", "stand-in", "--budget-usd", "1", "--sets", "sched-01", "--out", out, "--run-id", "dry", "--dry-run"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout.split("\n")[0], /^COST: 4 task\(s\) x 3 attempt\(s\) = 12 agent run\(s\)/);
  assert.match(r.stdout, /DRY RUN: nothing is run/);
  assert.deepEqual(readdirSync(out), [], "a dry run creates no folder");
});

test("the real command line refuses a key given in place of a name, without showing it", () => {
  const r = spawnSync(process.execPath, [join(here, "run.mjs"), "--model", "m", "--budget-usd", "1", "--total-usd", "2", "--api-key-env", SENTINEL, "--dry-run"], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  assert.ok(!r.stdout.includes(SENTINEL) && !r.stderr.includes(SENTINEL));
  assert.match(r.stderr, /NAME of an environment variable/);
});

/** A fake engine: writes one cohort folder with every agent of the suite file it is given, each doing nothing, and a trace that costs `usd` per agent. */
function fakeEngine({ fail = [], usd = 0.5, calls = [] } = {}) {
  return async (args, logFile) => {
    const get = (f) => args[args.indexOf(f) + 1];
    const file = JSON.parse(readFileSync(get("--phone-tasks"), "utf8"));
    const out = get("--out");
    calls.push({ args, agents: Number(get("--agents")), total: Number(get("--total-usd")), tasks: file.tasks.map((s) => s.id) });
    writeFileSync(logFile, "fake engine log\n");
    if (fail.includes(calls.length)) return { code: 1 };
    const dir = join(out, `cohort-${calls.length}`);
    writeCohort(dir, file.tasks.map((s) => ({ task: tasks.get(s.id), edits: {} })));
    const lines = file.tasks.map((_, i) => JSON.stringify({ t: "model", agent: `agent-${i + 1}`, turn: 1, usd }));
    writeFileSync(join(dir, "trace.jsonl"), `${[...lines, JSON.stringify({ t: "end", agent: "agent-1", reason: "model_ended" })].join("\n")}\n`);
    return { code: 0 };
  };
}
const quiet = { log: () => {}, now: () => "2026-12-02T10:00:00Z" };

test("a series: one folder per attempt, a manifest, the spend read from the traces", async () => {
  const o = opts({ totalUsd: 100 }), calls = [];
  const m = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls }) });
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0].tasks, o.seeds.map((s) => s.id));
  assert.equal(calls[0].agents, 2);
  assert.equal(m.finished, "2026-12-02T10:00:00Z");
  assert.deepEqual(m.attempts.map((a) => [a.n, a.status]), [[1, "done"], [2, "done"], [3, "done"]]);
  assert.equal(m.spent_usd, 3);
  assert.equal(spentIn(join(o.runDir, "attempt-1")), 1);
  const disk = JSON.parse(readFileSync(join(o.runDir, "run.json"), "utf8"));
  assert.equal(disk.model, "m-a");
  assert.ok(existsSync(join(o.runDir, "suite-subset.json")));
});

test("resume: finished attempts are skipped, a failed one is run again, a partial folder is kept aside", async () => {
  const o = opts({ totalUsd: 100 }), calls = [];
  const first = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls, fail: [2] }) });
  assert.equal(first.stopped, "failed");
  assert.deepEqual(first.attempts.map((a) => a.status), ["done", "failed"]);
  const again = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls }) });
  assert.equal(again.attempts.length, 3);
  assert.ok(again.attempts.every((a) => a.status === "done"));
  assert.equal(calls.length, 2 + 2, "attempt 1 was not run again; attempts 2 (again) and 3 were run");
  assert.ok(readdirSync(o.runDir).some((n) => n.startsWith("attempt-2.partial-")), "the failed attempt is kept, never deleted");
  const third = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls }) });
  assert.equal(calls.length, 4, "a finished run runs nothing");
  assert.ok(third.finished);
});

test("a run folder is never reused for another model, other tasks or another number of attempts", async () => {
  const o = opts({ totalUsd: 100 });
  await runSeries(o, { ...quiet, spawner: fakeEngine() });
  await assert.rejects(runSeries({ ...o, model: "m-b" }, { ...quiet, spawner: fakeEngine() }), /another model/);
  await assert.rejects(runSeries({ ...o, attempts: 2 }, { ...quiet, spawner: fakeEngine() }), /another model/);
  await assert.rejects(runSeries({ ...o, seeds: o.seeds.slice(0, 1) }, { ...quiet, spawner: fakeEngine() }), /another model/);
});

test("the cap: each engine run gets its share of what is left, and the series stops when it is spent", async () => {
  const o = opts({ totalUsd: 3 }), calls = [];
  const m = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls, usd: 0.5 }) });
  assert.equal(calls[0].total, 1, "3 dollars over 3 attempts");
  assert.ok(calls.every((c) => c.total <= 3));
  assert.equal(m.attempts.length, 3);
  const o2 = opts({ totalUsd: 1 }), c2 = [];
  const m2 = await runSeries(o2, { ...quiet, spawner: fakeEngine({ calls: c2, usd: 1.0 }) });
  assert.equal(m2.stopped, "cap");
  assert.ok(c2.length < 3, "attempts after the cap is spent are not started");
  assert.ok(!m2.finished);
});

test("batches: tasks are split over engine runs, each with its own suite file and agents", async () => {
  const o = opts({ totalUsd: 100, batch: 1, attempts: 1 }), calls = [];
  const m = await runSeries(o, { ...quiet, spawner: fakeEngine({ calls }) });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => c.agents), [1, 1]);
  assert.notDeepEqual(calls[0].tasks, calls[1].tasks);
  assert.ok(m.finished);
});

test("no key ever reaches a file: the variable is set to a sentinel and every file the runner wrote is searched", async () => {
  const o = opts({ provider: "anthropic", keyEnv: "PHONE_TEST_KEY", totalUsd: 100, model: "claude-haiku-5-5" });
  process.env.PHONE_TEST_KEY = SENTINEL;
  try {
    await runSeries(o, { ...quiet, spawner: fakeEngine() });
    const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
    for (const f of walk(o.runDir)) assert.ok(!readFileSync(f, "utf8").includes(SENTINEL), f);
    assert.equal(JSON.parse(readFileSync(join(o.runDir, "run.json"), "utf8")).key_env, "PHONE_TEST_KEY");
  } finally { delete process.env.PHONE_TEST_KEY; }
});

test("the source of the runner never reads the value of the key variable", () => {
  const src = readFileSync(join(here, "run.mjs"), "utf8");
  const reads = [...src.matchAll(/env\[keyEnv\]/g)].length;
  assert.equal(reads, 1, "the one place the variable is touched is the is-it-set check");
  assert.match(src, /!env\[keyEnv\]/);
  assert.ok(!/console\.(log|error)\([^)]*keyEnv\]/.test(src));
});
