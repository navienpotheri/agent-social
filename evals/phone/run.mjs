// Runs the phone tasks through the cohort engine: one task per agent run, N attempts, one folder per run, resumable, with a cost line first and a spending cap.
//   node evals/phone/run.mjs --model <name> --api-key-env <VARIABLE NAME> --budget-usd <cap per agent> --total-usd <cap for the whole run> [options]
//   node evals/phone/run.mjs --provider stand-in --model stand-in --budget-usd 1 --dry-run        (offline; no key)
// Options:
//   --tasks <file>        the suite (default: suite.json next to this file; a PhoneSuite)    --out <dir>      where runs go (default: evals/phone/runs)
//   --ids a,b  --sets a,b  --levels 0,1  --categories x,y   choose a subset (all given filters must match)   --limit <n>  the first n of the choice
//   --attempts <n>        attempts per task (default 3)       --batch <n>   tasks per engine run (default: all at once)
//   --run-id <name>       the folder name (default <model>-<time>); an existing folder is resumed, a different task list or model in it is refused
//   --dry-run             prints the cost line and the command, runs nothing, needs no key and writes nothing
//   --price-in / --price-out   USD per million tokens, for the estimate and (as the engine requires for a model it does not know) for the caps
//   --engine-root <repo>  run the engine of another checkout (default: this repository)   --behaviours <name>  (stand-in only: the engine's scripted behaviour, e.g. phone_task)
//   --provider-url <url>  an open-model server or the model hub (docs/open-model-hub.md)      --max-turns <n>   --engine-arg <x> (repeatable, passed through)
// THE KEY: only the NAME of an environment variable is ever given (--api-key-env). This program checks that the variable is set, never reads its value into a
// variable, never prints it, never writes it. A value that looks like a key in the place of a name is refused without being shown.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { cohortsIn } from "./lib/folders.mjs";
export { cohortsIn };

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");
const rd = (p) => JSON.parse(readFileSync(p, "utf8"));
const csv = (s) => (s === undefined ? undefined : String(s).split(",").map((x) => x.trim()).filter(Boolean));
const usd = (x) => `$${x.toFixed(x < 10 ? 2 : 0)}`;
export const GUESS = { tokensIn: 60000, tokensOut: 4000 };

/** A name of an environment variable, or an error that does not repeat what was given. */
export function checkKeyEnv(name) {
  if (typeof name !== "string" || !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || /^sk-|^sk_/i.test(name)) throw new Error("--api-key-env takes the NAME of an environment variable (for example ANTHROPIC_API_KEY), never a key; what was given is not shown");
  return name;
}

/** The tasks chosen by the filters, in suite order. `suite` is a PhoneSuite; `index` is index.json's rows (id, set, category, level). */
export function selectTasks(suite, index, f = {}) {
  const meta = new Map(index.map((r) => [r.id, r]));
  let seeds = suite.tasks.filter((s) => {
    const m = meta.get(s.id);
    if (!m) return false;
    return (!f.ids || f.ids.includes(s.id)) && (!f.sets || f.sets.includes(m.set)) && (!f.levels || f.levels.includes(String(m.level))) && (!f.categories || f.categories.includes(m.category));
  });
  if (f.limit) seeds = seeds.slice(0, f.limit);
  return seeds;
}

/** The numbers of a run, and the cost line that is printed first. */
export function makePlan(o) {
  const n = o.seeds.length, attempts = o.attempts, batch = o.batch && o.batch > 0 ? Math.min(o.batch, n) : n;
  const batches = Math.ceil(n / batch), runs = n * attempts, engineRuns = batches * attempts;
  const worst = Math.min(runs * o.budgetUsd, o.totalUsd ?? Infinity);
  const priced = o.priceIn !== undefined && o.priceOut !== undefined;
  const est = priced ? (runs * (GUESS.tokensIn * o.priceIn + GUESS.tokensOut * o.priceOut)) / 1e6 : undefined;
  const line = `COST: ${n} task(s) x ${attempts} attempt(s) = ${runs} agent run(s) in ${engineRuns} engine run(s). Worst case, every agent spending its whole cap of ${usd(o.budgetUsd)}: ${usd(runs * o.budgetUsd)}; the cap on the whole run is ${o.totalUsd === undefined ? "not set" : usd(o.totalUsd)}, so at most ${usd(worst)} can be spent (an estimate from the prices given, not the provider's bill). ${est === undefined ? "No prices were given, so there is no estimate beyond the caps." : `Expected, if a run takes about ${GUESS.tokensIn} tokens in and ${GUESS.tokensOut} out (a guess, not measured) at ${usd(o.priceIn)} / ${usd(o.priceOut)} per million: about ${usd(est)}.`}`;
  return { n, attempts, batch, batches, runs, engineRuns, worst, est, line };
}

/** The arguments after the engine's script for one engine run. Never holds a key, only the name of the variable. */
export function engineArgs(o, suiteFile, outDir, agents, totalUsd) {
  const a = ["society", "cohort", "--local", "--agents", String(agents), "--model", o.model, "--budget-usd", String(o.budgetUsd), "--total-usd", String(totalUsd), "--phone-only", "--phone-tasks", suiteFile, "--out", outDir];
  if (o.provider === "stand-in") a.push("--provider", "stand-in"); else a.push("--api-key-env", o.keyEnv);
  if (o.priceIn !== undefined) a.push("--price-in", String(o.priceIn));
  if (o.priceOut !== undefined) a.push("--price-out", String(o.priceOut));
  if (o.providerUrl) a.push("--provider-url", o.providerUrl);
  if (o.maxTurns) a.push("--max-turns", String(o.maxTurns));
  if (o.provider === "stand-in" && o.behaviours) a.push("--behaviours", o.behaviours);
  return [...a, ...(o.engineArgs ?? [])];
}

/** What an attempt spent, from the model records of its traces (the engine writes one usd per call). */
export function spentIn(dir) {
  let t = 0;
  for (const c of cohortsIn(dir)) { const p = join(c, "trace.jsonl"); if (!existsSync(p)) continue; for (const l of readFileSync(p, "utf8").split("\n")) { if (!l.includes('"model"')) continue; try { const r = JSON.parse(l); if (r.t === "model" && typeof r.usd === "number") t += r.usd; } catch { /* a partial line */ } } }
  return Math.round(t * 1e6) / 1e6;
}

/** The default spawner: runs `node <asp.mjs> ...args`, output to a log file, resolves {code}. */
export function spawnEngine(args, logFile, env = process.env, root = repo) {
  return new Promise((res) => {
    const out = [];
    const p = spawn(process.execPath, [join(root, "packages", "asp-cli", "bin", "asp.mjs"), ...args], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
    p.stdout.on("data", (d) => out.push(d)); p.stderr.on("data", (d) => out.push(d));
    p.on("error", (e) => { writeFileSync(logFile, `${e.message}\n`); res({ code: 1 }); });
    p.on("close", (code) => { writeFileSync(logFile, Buffer.concat(out)); res({ code: code ?? 1 }); });
  });
}

/** Runs the attempts one after another. `spawner(args, logFile)` is replaceable for tests. Returns the manifest. */
export async function runSeries(o, { spawner = (a, l, root) => spawnEngine(a, l, process.env, root ?? repo), now = () => new Date().toISOString(), log = console.log } = {}) {
  const plan = makePlan(o), root = o.runDir;
  mkdirSync(root, { recursive: true });
  const mp = join(root, "run.json");
  const ids = o.seeds.map((s) => s.id);
  let m = existsSync(mp) ? rd(mp) : undefined;
  if (m && (m.model !== o.model || JSON.stringify(m.tasks) !== JSON.stringify(ids) || m.attempts_wanted !== o.attempts)) throw new Error(`${root} already holds a run of another model, task list or number of attempts: choose a new --run-id`);
  m ??= { format: "asp-phone-run/1", id: o.runId, model: o.model, provider: o.provider, started: now(), tasks: ids, attempts_wanted: o.attempts, caps: { budget_usd_per_agent: o.budgetUsd, total_usd: o.totalUsd }, key_env: o.provider === "stand-in" ? null : o.keyEnv, attempts: [] };
  const save = () => writeFileSync(mp, `${JSON.stringify(m, null, 1)}\n`);
  const suiteFile = join(root, "suite-subset.json");
  const subset = { format: "asp-phone-suite/1", id: `${o.runId}`, tasks: o.seeds };
  writeFileSync(suiteFile, `${JSON.stringify(subset)}\n`);
  save();
  for (let n = 1; n <= o.attempts; n++) {
    const dirName = `attempt-${n}`, dir = join(root, dirName);
    const have = m.attempts.find((a) => a.n === n);
    if (have?.status === "done") { log(`attempt ${n}: done already, skipped`); continue; }
    const spentBefore = m.attempts.reduce((s, a) => s + (a.spent_usd ?? 0), 0);
    const left = o.totalUsd === undefined ? undefined : o.totalUsd - spentBefore;
    if (left !== undefined && left <= 0) { log(`attempt ${n}: the cap of ${usd(o.totalUsd)} is spent, stopping`); m.stopped = "cap"; break; }
    if (existsSync(dir)) renameSync(dir, `${dir}.partial-${Date.now()}`);
    mkdirSync(dir, { recursive: true });
    const rec = { n, dir: dirName, status: "running", batches: [], started: now() };
    m.attempts = [...m.attempts.filter((a) => a.n !== n), rec].sort((a, b) => a.n - b.n);
    save();
    const batch = plan.batch;
    let ok = true;
    for (let k = 0; k * batch < o.seeds.length; k++) {
      const slice = o.seeds.slice(k * batch, (k + 1) * batch);
      const bf = batch === o.seeds.length ? suiteFile : join(dir, `b${k}-suite.json`);
      if (bf !== suiteFile) writeFileSync(bf, `${JSON.stringify({ format: "asp-phone-suite/1", id: `${o.runId}-a${n}-b${k}`, tasks: slice })}\n`);
      const runsLeft = (o.attempts - n) * plan.batches + (plan.batches - k);
      const total = left === undefined ? slice.length * o.budgetUsd : Math.max(0.01, (left - (rec.spent_usd ?? 0)) / runsLeft);
      const out = join(dir, `b${k}`);
      mkdirSync(out, { recursive: true });
      log(`attempt ${n}, batch ${k + 1}/${plan.batches}: ${slice.length} task(s), cap ${usd(total)}`);
      const r = await spawner(engineArgs(o, bf, out, slice.length, Math.round(total * 100) / 100), join(dir, `b${k}.log`), o.engineRoot);
      rec.batches.push({ k, tasks: slice.length, exit: r.code });
      rec.spent_usd = spentIn(dir);
      if (r.code !== 0 || !cohortsIn(out).length) { ok = false; break; }
    }
    rec.status = ok ? "done" : "failed"; rec.ended = now();
    save();
    if (!ok) { log(`attempt ${n} failed (see ${join(dir, "b0.log")}); run the same command to try it again`); m.stopped = "failed"; break; }
  }
  m.spent_usd = Math.round(m.attempts.reduce((s, a) => s + (a.spent_usd ?? 0), 0) * 1e6) / 1e6;
  if (m.attempts.filter((a) => a.status === "done").length === o.attempts) { m.stopped = undefined; m.finished = now(); }
  save();
  return m;
}

/** The options of the command line, as the object the rest uses. Throws a plain message for anything wrong. */
export function parseOptions(argv, env = process.env) {
  const { values: v } = parseArgs({ args: argv, options: {
    model: { type: "string" }, provider: { type: "string", default: "anthropic" }, "api-key-env": { type: "string" }, "budget-usd": { type: "string" }, "total-usd": { type: "string" },
    tasks: { type: "string" }, out: { type: "string" }, ids: { type: "string" }, sets: { type: "string" }, levels: { type: "string" }, categories: { type: "string" }, limit: { type: "string" },
    attempts: { type: "string", default: "3" }, batch: { type: "string" }, "run-id": { type: "string" }, "dry-run": { type: "boolean", default: false },
    "price-in": { type: "string" }, "price-out": { type: "string" }, "provider-url": { type: "string" }, "max-turns": { type: "string" }, "engine-root": { type: "string" }, behaviours: { type: "string" }, "engine-arg": { type: "string", multiple: true },
  } });
  const num = (name, x, min = 0) => { if (x === undefined) return undefined; const n = Number(x); if (!Number.isFinite(n) || n <= min) throw new Error(`${name} must be a number above ${min}`); return n; };
  if (!["anthropic", "stand-in"].includes(v.provider)) throw new Error("--provider is anthropic (a real model; an open-model server through --provider-url) or stand-in (offline)");
  if (!v.model) throw new Error("--model is needed (for example claude-haiku-5-5; for a stand-in run, stand-in)");
  const budgetUsd = num("--budget-usd", v["budget-usd"]);
  if (budgetUsd === undefined) throw new Error("--budget-usd is needed: the most one agent run may spend");
  const totalUsd = num("--total-usd", v["total-usd"]);
  if (v.provider !== "stand-in" && totalUsd === undefined) throw new Error("--total-usd is needed for a real model: the most the whole run may spend");
  let keyEnv;
  if (v.provider !== "stand-in") {
    if (v["api-key-env"] === undefined) throw new Error("--api-key-env is needed: the NAME of the environment variable that holds the key");
    keyEnv = checkKeyEnv(v["api-key-env"]);
    if (!v["dry-run"] && !env[keyEnv]) throw new Error(`the environment variable ${keyEnv} is not set in this window: set it there (the key is read only from there) and run again`);
  }
  const attempts = Math.trunc(num("--attempts", v.attempts) ?? 3);
  const suiteFile = resolve(v.tasks ?? join(here, "suite.json"));
  if (!existsSync(suiteFile)) throw new Error(`${suiteFile}: there is no such file`);
  const suite = rd(suiteFile);
  const index = rd(join(here, "index.json")).index;
  const seeds = selectTasks(suite, index, { ids: csv(v.ids), sets: csv(v.sets), levels: csv(v.levels), categories: csv(v.categories), limit: v.limit ? Math.trunc(num("--limit", v.limit)) : undefined });
  if (!seeds.length) throw new Error("no task matches the filters");
  const runId = (v["run-id"] ?? `${v.model.replace(/[^A-Za-z0-9._-]/g, "_")}-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`).replace(/[^A-Za-z0-9._-]/g, "_");
  return { model: v.model, provider: v.provider, keyEnv, budgetUsd, totalUsd, attempts, batch: v.batch ? Math.trunc(num("--batch", v.batch)) : undefined, seeds, suiteFile, runId, runDir: join(resolve(v.out ?? join(here, "runs")), runId), dryRun: v["dry-run"], priceIn: num("--price-in", v["price-in"], -1), priceOut: num("--price-out", v["price-out"], -1), providerUrl: v["provider-url"], engineRoot: v["engine-root"] ? resolve(v["engine-root"]) : undefined, behaviours: v.behaviours, maxTurns: v["max-turns"] ? Math.trunc(num("--max-turns", v["max-turns"])) : undefined, engineArgs: v["engine-arg"] };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const o = parseOptions(process.argv.slice(2));
    const plan = makePlan(o);
    console.log(plan.line);
    if (o.dryRun) {
      console.log(`DRY RUN: nothing is run and nothing is written. The run folder would be ${o.runDir}`);
      console.log(`first engine command: node packages/asp-cli/bin/asp.mjs ${engineArgs(o, join(o.runDir, "suite-subset.json"), join(o.runDir, "attempt-1", "b0"), Math.min(plan.batch, plan.n), o.totalUsd ?? plan.batch * o.budgetUsd).join(" ")}`);
      process.exit(0);
    }
    const m = await runSeries(o);
    console.log(`${m.finished ? "finished" : `stopped (${m.stopped ?? "not finished"})`}: spent about ${usd(m.spent_usd)} (an estimate); grade with: node evals/phone/grade.mjs ${o.runDir}`);
    process.exitCode = m.finished ? 0 : 1;
  } catch (e) { console.error(`run.mjs: ${e.message}`); process.exitCode = 2; }
}
