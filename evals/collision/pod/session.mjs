// Runs the whole rented-GPU session from a schedule, resumes after a failure, and keeps to the budget.
//   node evals/collision/pod/session.mjs --schedule schedule.json --hours 8 --price 4.5 [--resume] [--fresh] [--keep-weights] [--port 30000] [--gpus 1]
// A schedule lists models in order, each with phases (all of them when left out):
//   { "gpus": 1, "models": [ { "label": "gpt-oss-20b" }, { "label": "qwen3-6-27b", "phases": ["download", "serve+check", "battery"] } ] }
// Phases: download (huggingface-cli, only the files needed), serve+check (serve.mjs: start vLLM, find the working parser), battery (replicate.mjs against the local server),
//   live1 (three cohort runs of 10 agents who arrive together), live100 (two runs of 100 agents, baseline and --random-names, only when live1 was read with at least 3 offers a run and the model fits 100 agents on the card),
//   live2 (six more runs of 10, only when live1 showed the crowd: rule L1 of REPLICATION.md),
//   capture (stops the server, then replays the prompts the agents really saw in the first 10-agent run through the same weights loaded in plain Python, with evals/activations/capture.py, and stores the model's internal state
//   at its choices and the exact probability of each choice in results/activations/<label>/; needs live1; "capturePrompts" in a model's entry sets how many prompts, default 150; see capture.mjs and evals/activations/POD.md),
//   stop (ends the server this kit started, then deletes the model's downloaded files unless --keep-weights).
// A marker is written after each phase (pod/logs/session-state.json): --resume skips finished phases. BUDGET GUARD: a phase is not started when its planned time would pass the budget minus 10 minutes;
// it is printed as skipped and what remains is listed. Logs: pod/logs/session-log.jsonl (every phase start and end, timestamps, the MEASURED decode speed), pod/logs/gpu.csv (memory and utilisation every 30 s).
// Nothing here reads, prints or stores a key or token. No Anthropic or DeepSeek key belongs on the pod: it runs open models only.
import { spawn, execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { COLLISION_DIR, appendLog, dirs, ensure, loadServing, nowIso, readJson, recordOf, remediesOf, servedIds, sleep, writePodModels } from "./lib.mjs";
import { DEFAULT_PHASES, LIVE100_OVERHEAD_MIN, NEEDS, PHASES, fits, fmtMin, live100Gate, live100Minutes, loadMeasured, loadMeasuredSec, phaseMinutes, speedFactorOf } from "./planning.mjs";
import { ensureServer, serveLabel, startServer, stopServer } from "./serve.mjs";
import { VERIFY_WARN, captureArgs, maxVerifyDiff, parseGpuMemory, requestFolder, waitForGpuFree } from "./capture.mjs";
import { lastRuns, readRun } from "../read-live.mjs";

const stateFile = () => join(ensure(dirs().logs), "session-state.json");
const logFile = () => join(ensure(dirs().logs), "session-log.jsonl");
export const LIVE1_RUNS = 3, LIVE2_RUNS = 6, LIVE100_RUNS = 2, LIVE1_MIN_OFFERS = 3, FP8_RESTART_MIN = 8;

// ---- the live command (the README's Haiku baseline, pointed at the local server)
/** The arguments of live.mjs for one run of 10 agents who arrive together. `--reply-tokens` and `--record-prompts` come from the engine lane's branch: until that is merged the cohort command refuses them. */
const localModelArgs = (rec, port) => ["--model", rec.hf, "--model-price", `${rec.hf}=0/0`, "--provider-url", `http://127.0.0.1:${port}`, "--api-key-env", "ASP_LOCAL", "--reply-tokens", String(rec.maxTokens), "--record-prompts"];
export function liveArgs(label, { port = 30000, serving = loadServing() } = {}) {
  const rec = recordOf(label, serving);
  return ["--local", "--kinds", "sponsored:5,key-only:5", ...localModelArgs(rec, port),
    "--budget-usd", "1.5", "--total-usd", "6", "--minutes", "3", "--seed", "20261124", "--signals", "all", "--signals-text", "--orientation", "--markers", "--library", "--lessons", "--assess", "--agenda", "--games", "--hard-jobs", "--guide-mode", "half"];
}
/**
 * The arguments of live.mjs for one 100-agent run: the flags of "The 100-agent ladder" in evals/collision/README.md (no --orientation, no --markers), with --max-agents when above 50.
 * The "kinds" are half sponsored and half key-only, as in the ladder's line; the model is the one this kit serves (the ladder's Haiku model and key flag are replaced by the local ones).
 * `minutes` is --minutes (live100Minutes of the measured seconds per call); `randomNames` adds --random-names (the second run).
 */
export function liveArgs100(label, { agents = 100, minutes, randomNames = false, port = 30000, serving = loadServing() } = {}) {
  const rec = recordOf(label, serving), sponsored = Math.ceil(agents / 2), keyOnly = agents - sponsored;
  return ["--local", ...(agents > 50 ? ["--max-agents", String(agents)] : []), "--kinds", `sponsored:${sponsored},key-only:${keyOnly}`, ...localModelArgs(rec, port),
    "--budget-usd", "1.5", "--total-usd", "25", "--minutes", String(minutes), "--seed", "20261124", "--signals", "all", "--signals-text", "--library", "--lessons", "--assess", "--agenda", "--games", "--hard-jobs", "--guide-mode", "half",
    ...(randomNames ? ["--random-names"] : [])];
}
/** Rule L1 of REPLICATION.md: agents who arrive together crowd when, over at least 2 runs read, the mean refused offers per run is 3 or more and the mean pile-up is 3 or more. */
export function l1Verdict(runs) {
  if (runs.length < 2) return { crowd: false, reason: `only ${runs.length} run(s) could be read: L1 needs at least 2`, read: runs.length };
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length, refused = mean(runs.map((r) => r.refused)), pile = mean(runs.map((r) => r.pile));
  const few = runs.filter((r) => (r.offers ?? Infinity) < LIVE1_MIN_OFFERS);
  return { crowd: refused >= 3 && pile >= 3, refused, pile, read: runs.length, offersOk: few.length === 0, offersNote: few.length ? `${few.length} of ${runs.length} runs gave fewer than ${LIVE1_MIN_OFFERS} offers (${runs.map((r) => r.offers ?? "?").join(", ")})` : `offers per run ${runs.map((r) => r.offers ?? "?").join(", ")}`, reason: `mean refused ${refused.toFixed(1)} and mean pile-up ${pile.toFixed(1)} over ${runs.length} runs (L1 needs 3 or more of each)` };
}

// ---- the real phase executors (tests replace them)
function findOnPath(names) {
  for (const n of names) for (const d of (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":")) for (const ext of process.platform === "win32" ? [".exe", ".cmd", ""] : [""]) if (d && existsSync(join(d, n + ext))) return join(d, n + ext);
  return undefined;
}
const hfCli = () => { const o = process.env.POD_HF_CLI; if (o) return /\.(mjs|js)$/.test(o) ? { cmd: process.execPath, pre: [o] } : { cmd: o, pre: [] }; const f = findOnPath(["huggingface-cli", "hf"]); return f ? { cmd: f, pre: [] } : undefined; };
const run = (cmd, args, { env, logPath, cwd } = {}) => new Promise((done) => {
  const out = [];
  const c = spawn(cmd, args, { env: { ...process.env, ...env }, ...(cwd ? { cwd } : {}), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  const eat = (d) => { out.push(String(d)); if (logPath) appendFileSync(logPath, d); };
  c.stdout.on("data", eat); c.stderr.on("data", eat);
  c.on("error", (e) => done({ code: 1, text: e.message }));
  c.on("close", (code) => done({ code, text: out.join("") }));
});
/** Bytes of .safetensors the Hugging Face cache holds for a repo. */
export function cachedWeightBytes(hf, hfHome = process.env.HF_HOME ?? join(process.env.HOME ?? process.env.USERPROFILE ?? ".", ".cache", "huggingface")) {
  const snaps = join(hfHome, "hub", `models--${hf.replace("/", "--")}`, "snapshots");
  let total = 0;
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.safetensors$/.test(e.name)) { try { total += statSync(p).size; } catch { /* a dangling link */ } } } };
  try { if (existsSync(snaps)) walk(snaps); } catch { /* unreadable */ }
  return total;
}
/** The arguments of `hf download` for one model: one --include and one --exclude flag for EVERY pattern. The current hf CLI reads extra values after a single flag as file names, so the earlier form (`--include a b c --exclude x y`) matched nothing and the download fell back to the whole repository, with the original/ and metal/ copies (gpt-oss-20b took 39 GB instead of 14; an attempt on gpt-oss-120b fetched metal/model.bin, 65 GB, and filled the pod's 200 GB disk to 99% on 3 December 2026). The plugin files of a record (`download.files`) are fetched one by one afterwards and are not part of this command: given as file names they would restrict it to those files. */
export function downloadArgs(rec, d) {
  const include = rec.download.include ?? d.downloadInclude, exclude = [...new Set([...(rec.download.exclude ?? []), ...d.downloadExclude.filter(() => !rec.download.include)])];
  return ["download", rec.hf, ...include.flatMap((p) => ["--include", p]), ...exclude.flatMap((p) => ["--exclude", p])];
}

/** `huggingface-cli download` of only what is needed. If the filtered download leaves no weights, it is repeated without the filters. */
export async function downloadModel(label, { say, serving = loadServing() }) {
  const rec = recordOf(label, serving), d = serving.defaults, cli = hfCli();
  if (!cli) throw new Error("huggingface-cli (or hf) is not installed: run bootstrap.sh first");
  const hfHome = process.env.HF_HOME;
  try { const s = statfsSync(hfHome ?? "."); const freeGB = (s.bavail * s.bsize) / 1e9; if (freeGB < rec.download.neededGB * 1.1) throw new Error(`NOT ENOUGH DISK: ${rec.hf} needs about ${rec.download.neededGB} GB and ${hfHome ?? "."} has ${freeGB.toFixed(0)} GB free. Rent more disk or drop this model from the schedule`); } catch (e) { if (/NOT ENOUGH DISK/.test(e.message)) throw e; }
  const args = downloadArgs(rec, d);
  const logPath = join(ensure(dirs().logs), `${label}.download.log`);
  say(`[${label}] downloading ${rec.hf} (about ${rec.download.neededGB} GB)`);
  let r = await run(cli.cmd, [...cli.pre, ...args], { logPath });
  const gated = (t) => /401|403|gated|Access to model|authenticated|Repository Not Found/i.test(t);
  if (r.code !== 0) throw new Error(gated(r.text) ? `${rec.hf} is GATED: accept its licence on huggingface.co with your own account and type  huggingface-cli login  yourself on the pod, then --resume. (No token was read or stored by this kit.)` : `the download failed (exit ${r.code}); last words: ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)}`);
  let bytes = cachedWeightBytes(rec.hf, hfHome), repeated = false;
  if (!bytes) {
    if (rec.download.neededGB >= 30) throw new Error(`the filtered download left no .safetensors weights for ${rec.hf}: its patterns in serving.json matched nothing. A download without filters can fetch every copy of the weights (original/, metal/: about three times the ${rec.download.neededGB} GB needed) and fill the disk, so it is not tried for a model this size. Fix the patterns`);
    say(`[${label}] the filtered download left no .safetensors weights (the file-name patterns in serving.json matched nothing): repeating it without filters`);
    r = await run(cli.cmd, [...cli.pre, "download", rec.hf], { logPath }); repeated = true;
    if (r.code !== 0) throw new Error(`the unfiltered download failed (exit ${r.code})`);
    bytes = cachedWeightBytes(rec.hf, hfHome);
    if (!bytes) throw new Error(`no .safetensors weights in the cache for ${rec.hf} after a full download: look at ${logPath}`);
  }
  for (const f of rec.download.files ?? []) {
    const target = join(dirs().work, label); mkdirSync(target, { recursive: true });
    const r2 = await run(cli.cmd, [...cli.pre, "download", rec.hf, f, "--local-dir", target], { logPath });
    if (r2.code !== 0) throw new Error(`the file ${f} (a parser plugin) could not be fetched from ${rec.hf}`);
  }
  return { weightBytes: bytes, repeatedWithoutFilters: repeated };
}

/** Removes the Hugging Face cache folder of one model (only a folder named models--<owner>--<name> inside HF_HOME/hub). Returns what it removed. */
export function deleteWeights(label, serving = loadServing()) {
  const hfHome = process.env.HF_HOME; if (!hfHome) return "HF_HOME is not set: nothing deleted";
  const name = `models--${recordOf(label, serving).hf.replace("/", "--")}`, p = join(hfHome, "hub", name);
  if (!existsSync(p)) return `${name} was not there`;
  rmSync(p, { recursive: true, force: true }); return name;
}
const venvFor = (rec) => (rec.vllm?.nightly && process.env.ASP_POD_ROOT ? join(process.env.ASP_POD_ROOT, "venv-nightly") : undefined);

/** The battery: replicate.mjs against the local server, then the speed it measured. */
export async function runBattery(label, { port, say, samples }) {
  const out = join(ensure(dirs().results), "replication"), dir = join(out, label), cfg = writePodModels({ port, samples: samples ? { [label]: samples } : {} });
  const rows = (f) => (existsSync(f) ? readFileSync(f, "utf8").split("\n").filter(Boolean).length : 0);
  const again = rows(join(dir, "samples.jsonl")) > 0; // a half-finished earlier try: keep it under another name
  const serving = loadServing(), want = 12 * (samples ?? serving.defaults.samples);
  const logPath = join(ensure(out), `${label}.battery.log`);
  say(`[${label}] battery: 12 arms x ${samples ?? serving.defaults.samples} answers against http://127.0.0.1:${port}${again ? " (an earlier partial try is kept under another name)" : ""}`);
  const t0 = Date.now();
  const r = await run(process.execPath, [join(COLLISION_DIR, "replicate.mjs"), "--config", cfg, "--only", label, "--out", out, ...(again ? ["--again"] : [])], { logPath });
  const wallS = (Date.now() - t0) / 1000;
  if (r.code !== 0) throw new Error(`replicate.mjs exited with ${r.code}: ${r.text.trim().split("\n").slice(-2).join(" | ")}`);
  const got = rows(join(dir, "samples.jsonl"));
  if (got < 0.9 * want) throw new Error(`the battery wrote ${got} of ${want} answers (see ${join(dir, "probe.log")}): not counted as done`);
  const rs = readFileSync(join(dir, "samples.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)), outTok = rs.reduce((s, x) => s + (x.outTok ?? 0), 0), par = serving.defaults.parallel;
  const tpsAggregate = outTok / wallS;
  return { answers: got, wallS, outTok, decode: { tpsAggregate, tpsPerRequest: tpsAggregate / par, secPerCall: (wallS * par) / got, parallel: par, note: "tokens written divided by the battery's wall time (prefill and tool latency included, so it under-states pure decode); per request = aggregate / parallel; seconds per call = wall time x parallel / answers" } };
}

/** One cohort run of 10 agents. The model is the one this kit's server serves; every run gets its own ASP home so that runs of different models are never mixed. */
export async function runLive(label, runNo, { port, say }) {
  const home = join(ensure(dirs().results), "live", label, "asp-home"), script = process.env.POD_LIVE_SCRIPT ?? join(COLLISION_DIR, "live.mjs");
  mkdirSync(home, { recursive: true });
  const logPath = join(dirs().results, "live", label, `run-${runNo}.log`);
  say(`[${label}] live run ${runNo}: 10 agents arrive together, 3 minutes`);
  const r = await run(process.execPath, [script, ...liveArgs(label, { port })], { env: { ASP_HOME: home, ASP_LOCAL: "local" }, logPath });
  if (r.code !== 0) throw new Error(`live run ${runNo} ended with code ${r.code}: ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)} (if the cohort command does not know --reply-tokens or --record-prompts, the engine lane's branch is not merged yet)`);
  return { home };
}
/** One cohort run of 100 agents (or the schedule's number). Its own ASP home, `results/live100/<label>/asp-home`; `randomNames` is the second run. */
export async function runLive100(label, runNo, { port, say, agents, minutes, randomNames }) {
  const home = join(ensure(dirs().results), "live100", label, "asp-home"), script = process.env.POD_LIVE_SCRIPT ?? join(COLLISION_DIR, "live.mjs");
  mkdirSync(home, { recursive: true });
  const logPath = join(dirs().results, "live100", label, `run-${runNo}.log`);
  say(`[${label}] live100 run ${runNo}: ${agents} agents arrive together, ${minutes} minutes${randomNames ? ", refused agents are told random jobs (--random-names)" : ", baseline"}`);
  const r = await run(process.execPath, [script, ...liveArgs100(label, { agents, minutes, randomNames, port })], { env: { ASP_HOME: home, ASP_LOCAL: "local" }, logPath });
  if (r.code !== 0) throw new Error(`live100 run ${runNo} ended with code ${r.code}: ${r.text.trim().split("\n").slice(-3).join(" | ").slice(0, 300)} (if the cohort command does not know --max-agents, --random-names, --reply-tokens or --record-prompts, the engine lane's branch is not merged yet)`);
  return { home };
}
/**
 * The capture phase (POD.md of evals/activations): the caller has stopped the server (it and this tool both want the GPU's memory). A 3-prompt smoke test checks the plumbing and the exact-choice parity,
 * then the prompts of the label's first 10-agent run are replayed through the weights in plain Python. Its own failure is the finding: the phase fails with the last words of the log, and the weights are kept.
 */
export async function runCapture(label, { say, maxPrompts, serving = loadServing(), python } = {}) {
  const rec = recordOf(label, serving), results = ensure(dirs().results), req = requestFolder(results, label);
  if (!req) throw new Error(`no recorded prompts for ${label}: ${join(results, "live", label, "asp-home", "cohort")} holds no cohort run with agents/<id>/turns.jsonl (the 10-agent runs need --record-prompts, and live1 must have run)`);
  const venv = venvFor(rec) ?? process.env.VIRTUAL_ENV, py = python ?? process.env.POD_PYTHON ?? (venv ? join(venv, "bin", "python") : "python3");
  const root = join(COLLISION_DIR, "..", ".."), outDir = ensure(join(results, "activations")), out = join(outDir, label), smoke = join(outDir, `${label}-smoke`), logPath = join(outDir, `${label}.capture.log`);
  // the server was just stopped: its memory comes back a few seconds later, and the tool needs it (a card that stays full is only warned about; the tool's own out-of-memory message is then the finding)
  const gpu = await waitForGpuFree({ read: readGpuMemory, sleep });
  if (!gpu.freed) say?.(`[${label}] capture: WARNING: the GPU still holds ${Math.round(gpu.usedMiB)} MiB ${Math.round(gpu.waitedS)} s after the server was stopped: if the capture runs out of memory, that is why`);
  else if (!gpu.unknown && gpu.waitedS >= 1) say?.(`[${label}] capture: the GPU's memory was free again after ${Math.round(gpu.waitedS)} s`);
  say?.(`[${label}] capture: smoke test (3 prompts) on the recorded prompts of ${req}`);
  const t0 = Date.now();
  let r = await run(py, captureArgs(label, { model: rec.hf, requests: req, out: smoke, smoke: true }), { cwd: root, logPath });
  const tail = (x) => x.text.trim().split("\n").slice(-4).join(" | ").slice(0, 400);
  if (r.code !== 0) throw new Error(`the capture smoke test failed (exit ${r.code}): ${tail(r)} (the full log is ${logPath}; POD.md of evals/activations says what to send back)`);
  let verifyDiff; try { verifyDiff = maxVerifyDiff(readFileSync(join(smoke, "choices.jsonl"), "utf8")); } catch { /* no choices file */ }
  rmSync(smoke, { recursive: true, force: true });
  const warn = verifyDiff !== undefined && verifyDiff > VERIFY_WARN ? `the exact-choice check differs by ${verifyDiff.toFixed(3)} (more than ${VERIFY_WARN}): read the capture's numbers with that in mind` : undefined;
  if (warn) say?.(`[${label}] capture: WARNING: ${warn}`);
  say?.(`[${label}] capture: smoke test passed${verifyDiff !== undefined ? ` (largest logprob difference ${verifyDiff.toFixed(3)})` : ""}; replaying up to ${maxPrompts ?? "the default number of"} prompts`);
  r = await run(py, captureArgs(label, { model: rec.hf, requests: req, out, ...(maxPrompts ? { maxPrompts } : {}) }), { cwd: root, logPath });
  if (r.code !== 0) throw new Error(`the capture failed (exit ${r.code}): ${tail(r)} (the full log is ${logPath}; it can be restarted with the same command: it resumes)`);
  let summary; try { summary = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")).capture_summary; } catch { /* no manifest */ }
  return { requests: req, out, seconds: (Date.now() - t0) / 1000, ...(gpu.unknown ? {} : { gpuWait: { freed: gpu.freed, waitedS: gpu.waitedS, usedMiB: gpu.usedMiB } }), ...(verifyDiff !== undefined ? { verifyMaxAbsLogprobDiff: verifyDiff } : {}), ...(warn ? { warning: warn } : {}), ...(summary ? { summary } : {}) };
}

/** The memory in use on each GPU, from nvidia-smi (POD_NVIDIA_SMI names a stand-in, "none" turns it off); undefined when it cannot be read. */
const readGpuMemory = () => new Promise((done) => {
  const bin = process.env.POD_NVIDIA_SMI ?? "nvidia-smi";
  if (bin === "none") return done(undefined);
  const [cmd, pre] = /\.(mjs|js)$/.test(bin) ? [process.execPath, [bin]] : [bin, []];
  execFile(cmd, [...pre, "--query-gpu=memory.used,memory.total", "--format=csv,noheader,nounits"], { timeout: 20_000 }, (e, out) => done(e ? undefined : parseGpuMemory(out)));
});

/** The runs of a label read with read-live.mjs: [{ refused, pile, offers }]. `sub` is "live" (the 10-agent runs) or "live100". */
export function readLiveRuns(label, n, sub = "live") {
  const home = join(dirs().results, sub, label, "asp-home");
  return lastRuns(home, n).map((d) => { const r = readRun(d); return { dir: d, refused: r.refused, pile: r.pile.size, offers: r.offers, agents: r.agents }; });
}

// ---- the GPU log
export function startGpuSampler(file, { everyMs = Number(process.env.POD_GPU_SAMPLE_MS ?? 30_000) } = {}) {
  const bin = process.env.POD_NVIDIA_SMI ?? "nvidia-smi";
  if (bin === "none") return { stop() {} };
  let dead = false;
  if (!existsSync(file)) writeFileSync(file, "time,gpu,memory_used_mib,memory_total_mib,utilization_pct\n");
  const [cmd, pre] = /\.(mjs|js)$/.test(bin) ? [process.execPath, [bin]] : [bin, []];
  const tick = () => execFile(cmd, [...pre, "--query-gpu=index,memory.used,memory.total,utilization.gpu", "--format=csv,noheader,nounits"], { timeout: 20_000 }, (e, out) => {
    if (e) { if (!dead) { dead = true; appendFileSync(file, `# nvidia-smi unavailable at ${nowIso()}: ${String(e.message).slice(0, 80)}\n`); clearInterval(h); } return; }
    appendFileSync(file, out.split("\n").filter(Boolean).map((l) => `${nowIso()},${l.split(",").map((x) => x.trim()).join(",")}`).join("\n") + "\n");
  });
  const h = setInterval(tick, everyMs); h.unref(); tick();
  return { stop() { clearInterval(h); } };
}

// ---- the schedule
export function readSchedule(file, serving = loadServing()) {
  let j; try { j = JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new Error(`could not read the schedule ${file}: ${e.message}`); }
  if (!Array.isArray(j?.models) || !j.models.length) throw new Error(`${file} needs a "models" list`);
  const seen = new Set();
  // A model's downloaded files are deleted after its last phase unless "keepWeights": true (or --keep-weights); the older "deleteWeightsAfter": false means the same as keepWeights.
  return { gpus: j.gpus ?? 1, keepWeights: j.keepWeights ?? j.deleteWeightsAfter === false, allowFp8: !!j.allowFp8, models: j.models.map((m, i) => {
    if (typeof m === "string") m = { label: m };
    recordOf(m.label, serving); // throws for an unknown label
    if (seen.has(m.label)) throw new Error(`the label ${m.label} is in the schedule twice`);
    seen.add(m.label);
    const phases = m.phases ?? DEFAULT_PHASES;
    for (const p of phases) if (!PHASES.includes(p)) throw new Error(`models[${i}] (${m.label}): "${p}" is not a phase; the phases are ${PHASES.join(", ")}`);
    if (m.agents !== undefined && !(Number.isInteger(m.agents) && m.agents >= 2 && m.agents <= 100)) throw new Error(`models[${i}] (${m.label}): "agents" is a whole number from 2 to 100 (the number of agents in the 100-agent runs)`);
    if (m.capturePrompts !== undefined && !(Number.isInteger(m.capturePrompts) && m.capturePrompts >= 3 && m.capturePrompts <= 5000)) throw new Error(`models[${i}] (${m.label}): "capturePrompts" is a whole number from 3 to 5000 (the prompts the capture phase replays)`);
    return { label: m.label, phases: PHASES.filter((p) => phases.includes(p)), samples: m.samples, ...(m.agents !== undefined ? { agents: m.agents } : {}), ...(m.allowFp8 !== undefined ? { allowFp8: !!m.allowFp8 } : {}), ...(m.capturePrompts !== undefined ? { capturePrompts: m.capturePrompts } : {}) };
  }) };
}

/** The elapsed minutes, the money so far and the schedule's remainder, as one block of text. */
export function summarise(st, { totalMin, price, gpus, nowMs }) {
  const el = (nowMs - Date.parse(st.startedAt)) / 60000, cost = (el / 60) * price * gpus;
  const L = [`elapsed ${fmtMin(el)} of ${fmtMin(totalMin)}; about $${cost.toFixed(2)} so far at $${price}/GPU-hour x ${gpus} GPU(s)`];
  const done = Object.keys(st.done), skipped = st.skipped ?? [], failed = st.failed ?? [];
  L.push(`finished phases (${done.length}): ${done.join(", ") || "none"}`);
  if (failed.length) L.push(`FAILED (${failed.length}): ${failed.map((f) => `${f.label}/${f.phase}: ${f.error}`).join("; ")}`);
  if (skipped.length) L.push(`SKIPPED (${skipped.length}):\n${skipped.map((s) => `  ${s.label}/${s.phase}: ${s.reason}`).join("\n")}`);
  return L.join("\n");
}

/**
 * The session. `deps` replaces the phase executors (the tests do): { download, serveCheck, battery, live, readLive, stop, planned, now }.
 * Returns { ok, state, summary }.
 */
export async function runSession(o, deps = {}) {
  const say = o.say ?? ((l) => console.log(l)), serving = loadServing(), sched = { ...(o.scheduleData ?? readSchedule(o.schedule, serving)) };
  if (o.keepWeights) sched.keepWeights = true;
  const now = deps.now ?? Date.now, port = o.port ?? 30000, gpus = o.gpus ?? sched.gpus, totalMin = o.hours * 60, margin = o.marginMin ?? 10;
  let st = readJson(stateFile());
  if (st && !o.resume) {
    if (!o.fresh) throw new Error(`a session is already recorded in ${stateFile()} (started ${st.startedAt}). To continue it: add --resume. To start over: add --fresh (the old record is kept under another name)`);
    renameSync(stateFile(), `${stateFile()}.old-${Date.now()}`); st = undefined;
  }
  if (!st) { st = { startedAt: new Date(now()).toISOString(), hours: o.hours, price: o.price, gpus, schedule: sched.models.map((m) => m.label), done: {}, skipped: [], failed: [] }; }
  else say(`resuming the session that started ${st.startedAt}: ${Object.keys(st.done).length} phase(s) already finished`);
  st.skipped = []; st.failed = []; // these are decided again on each run
  const save = () => writeFileSync(stateFile(), JSON.stringify(st, null, 1) + "\n");
  const log = (e) => appendLog(logFile(), e);
  const elapsedMin = () => (now() - Date.parse(st.startedAt)) / 60000;
  for (const m of sched.models) { const r = recordOf(m.label, serving); if (r.tp > gpus) say(`WARNING: ${m.label} needs ${r.tp} GPUs (tensor-parallel ${r.tp}) and the schedule says ${gpus}`); }
  log({ event: o.resume ? "session-resume" : "session-start", hours: o.hours, price: o.price, gpus, labels: sched.models.map((m) => m.label) });
  const sampler = deps.noGpuLog ? { stop() {} } : startGpuSampler(join(ensure(dirs().logs), "gpu.csv"));
  const impl = {
    download: deps.download ?? ((label) => downloadModel(label, { say })),
    serveCheck: deps.serveCheck ?? (async (label, m) => { const rec = recordOf(label, serving); const r = await serveLabel(label, { port, venv: venvFor(rec), samples: m.samples ? { [label]: m.samples } : undefined }, say); if (!r.ok) throw new Error(r.message); return { parser: r.flags.parser, remedies: r.flags.remedies, check: r.flags.check }; }),
    battery: deps.battery ?? ((label, m) => runBattery(label, { port, say, samples: m.samples })),
    ensure: deps.ensure ?? (async (label) => { const rec = recordOf(label, serving), r = await ensureServer(label, { port, venv: venvFor(rec) }, say); if (!r.ok) throw new Error(r.message); }),
    live: deps.live ?? ((label, n) => runLive(label, n, { port, say })),
    readLive: deps.readLive ?? ((label, n) => readLiveRuns(label, n)),
    live100: deps.live100 ?? ((label, n, o2) => runLive100(label, n, { port, say, ...o2 })),
    // A model that fits 100 agents on one card only with 8-bit weights: restart it with that remedy (a compressed copy; the report must say so). Flags found earlier are not overwritten, so later phases restart the full model.
    fp8: deps.fp8 ?? (async (label) => {
      const rec = recordOf(label, serving), flags = readJson(join(dirs().logs, `${label}.flags.json`)), fp8 = remediesOf(rec, serving).find((r) => r.id === "weights-fp8");
      if (!flags || !fp8) throw new Error(`cannot restart ${label} with 8-bit weights: no saved flags or no weights-fp8 remedy`);
      if ((flags.appliedRemedies ?? []).some((r) => r.id === "weights-fp8")) return { alreadyFp8: true };
      await stopServer();
      const r = await startServer(label, { candidate: flags.candidate, remedies: [...(flags.appliedRemedies ?? []), fp8], gpuGb: flags.gpuGb, thinking: flags.thinking, port, venv: venvFor(rec) }, say);
      if (!r.ok) throw new Error(`${label} did not start with 8-bit weights: ${r.message}`);
      return { alreadyFp8: false };
    }),
    stop: deps.stop ?? (() => stopServer()),
    capture: deps.capture ?? ((label, m) => runCapture(label, { say, maxPrompts: m.capturePrompts, serving })),
  };
  let anyFailed = false;
  try {
    for (const m of sched.models) {
      const label = m.label;
      const failedHere = () => st.failed.some((f) => f.label === label);
      for (const phase of m.phases) {
        const key = `${label}/${phase}`;
        if (st.done[key]) { say(`[${label}] ${phase}: already finished (${st.done[key].at}); skipped on resume`); log({ event: "phase-resume-skip", label, phase }); continue; }
        let gate, measuredSec = {}, pm = {};
        if (phase !== "stop") {
          const need = NEEDS[phase];
          if (need && m.phases.includes(need) && !st.done[`${label}/${need}`]) { const why = failedHere() ? `${need} failed` : `${need} was not run`; st.skipped.push({ label, phase, reason: `prerequisite: ${why}` }); log({ event: "phase-skip", label, phase, reason: why }); continue; }
          if (phase === "live2" && st.done[`${label}/live1`]?.info?.l1 && !st.done[`${label}/live1`].info.l1.crowd) { st.done[key] = { at: new Date(now()).toISOString(), minutes: 0, info: { skippedBecause: "L1 not met", l1: st.done[`${label}/live1`].info.l1 } }; say(`[${label}] live2: not run: ${st.done[`${label}/live1`].info.l1.reason}`); log({ event: "phase-skip", label, phase, reason: "L1 not met", l1: st.done[`${label}/live1`].info.l1 }); save(); continue; }
          if (phase === "live100") {
            const l1 = st.done[`${label}/live1`]?.info?.l1;
            gate = live100Gate(label, m, l1, { serving, allowFp8: sched.allowFp8 });
            if (!gate.run) {
              if (!l1) { st.skipped.push({ label, phase, reason: gate.reason }); log({ event: "phase-skip", label, phase, reason: gate.reason }); }
              else st.done[key] = { at: new Date(now()).toISOString(), minutes: 0, info: { skippedBecause: gate.reason } };
              say(`[${label}] live100: not run: ${gate.reason}`); log({ event: "live100-not-run", label, reason: gate.reason }); save(); continue;
            }
          }
          const measured = loadMeasured(logFile()), { factor } = speedFactorOf(measured); measuredSec = loadMeasuredSec(logFile());
          pm = phaseMinutes(label, { measured, measuredSec, speedFactor: factor, serving });
          const planned = deps.planned ? deps.planned(label, phase) : pm[phase] + (gate?.fp8 ? FP8_RESTART_MIN : 0);
          if (!fits(planned, elapsedMin(), totalMin, margin)) {
            const reason = `planned ${fmtMin(planned)} would pass the budget: ${fmtMin(elapsedMin())} used of ${fmtMin(totalMin)}, with a ${margin} minute margin`;
            st.skipped.push({ label, phase, reason }); say(`[${label}] ${phase}: SKIPPED: ${reason}`); log({ event: "phase-skip", label, phase, reason, plannedMin: planned, elapsedMin: elapsedMin() }); save(); continue;
          }
          log({ event: "phase-start", label, phase, plannedMin: planned, elapsedMin: elapsedMin() });
        } else log({ event: "phase-start", label, phase, plannedMin: 0.5, elapsedMin: elapsedMin() });
        const t0 = now(); say(`[${label}] ${phase}: start (${fmtMin(elapsedMin())} into the session)`);
        try {
          let info = {};
          if (phase === "download") info = await impl.download(label, m);
          else if (phase === "serve+check") info = await impl.serveCheck(label, m);
          else if (phase === "battery") { await impl.ensure(label, m); info = await impl.battery(label, m); }
          else if (phase === "live1" || phase === "live2") {
            await impl.ensure(label, m);
            const first = phase === "live1" ? 1 : LIVE1_RUNS + 1, n = phase === "live1" ? LIVE1_RUNS : LIVE2_RUNS;
            for (let i = first; i < first + n; i++) {
              const rk = `${label}/${phase}.run${i}`;
              if (st.done[rk]) { say(`[${label}] live run ${i}: already finished`); continue; }
              await impl.live(label, i, m); st.done[rk] = { at: new Date(now()).toISOString(), minutes: 0 }; save();
            }
            if (phase === "live1") { let l1; try { l1 = l1Verdict(await impl.readLive(label, LIVE1_RUNS)); } catch (e) { l1 = { crowd: false, reason: `the runs could not be read: ${e.message}`, read: 0 }; } info = { l1 }; say(`[${label}] rule L1: ${l1.crowd ? "the crowd formed" : "no crowd"}: ${l1.reason}`); }
          } else if (phase === "live100") {
            // --minutes from this label's measured battery speed (live100Minutes); the planner's figure when the battery was not measured. Run 1 is the baseline, run 2 adds --random-names.
            const minutes100 = live100Minutes(measuredSec[label] ?? pm.secPerCall ?? 15), agents = gate.agents;
            info = { agents, minutesFlag: minutes100, secPerCall: measuredSec[label] ?? pm.secPerCall, measuredSpeed: measuredSec[label] !== undefined };
            if (gate.fp8) { const r = await impl.fp8(label, m); info.compressedCopy = true; info.note = "served with 8-bit weights (--quantization fp8): these runs are of a compressed copy of the model"; say(`[${label}] live100: served with 8-bit weights${r?.alreadyFp8 ? " (already)" : ""}: the runs are of a COMPRESSED COPY; the report must say so`); }
            else await impl.ensure(label, m);
            for (let i = 1; i <= LIVE100_RUNS; i++) {
              const rk = `${label}/live100.run${i}`;
              if (st.done[rk]) { say(`[${label}] live100 run ${i}: already finished`); continue; }
              await impl.live100(label, i, { agents, minutes: minutes100, randomNames: i === 2 }); st.done[rk] = { at: new Date(now()).toISOString(), minutes: 0 }; save();
            }
            if (gate.fp8) await impl.stop(label); // later phases restart the full-precision model from the flags found earlier
          } else if (phase === "capture") {
            // the server and the capture tool both want the GPU's memory: stop the server first (the stop phase after this one finds nothing to stop and then deletes the weights)
            info = { server: await impl.stop(label) }; info = { ...info, ...(await impl.capture(label, m)) };
          } else if (phase === "stop") info = { said: await impl.stop(label) };
          const minutes = (now() - t0) / 60000;
          st.done[key] = { at: new Date(now()).toISOString(), minutes, info }; save();
          log({ event: "phase-end", label, phase, minutes, elapsedMin: elapsedMin(), ...(info.decode ? { decode: info.decode } : {}), ...(info.check ? { check: info.check } : {}), ...(info.l1 ? { l1: info.l1 } : {}) });
          say(`[${label}] ${phase}: done in ${fmtMin(minutes)}${info.decode ? `; measured ${info.decode.tpsPerRequest.toFixed(1)} tokens/s per request (${info.decode.tpsAggregate.toFixed(1)} in all)` : ""}`);
        } catch (e) {
          anyFailed = true; st.failed.push({ label, phase, error: String(e.message).slice(0, 400) });
          log({ event: "phase-failed", label, phase, error: String(e.message).slice(0, 800), minutes: (now() - t0) / 60000 }); say(`[${label}] ${phase}: FAILED: ${e.message}`); save();
        }
      }
      // After a label's last phase its downloaded files are deleted, so that a 500 GB disk is enough (the largest single model is 129 GB). Not when --keep-weights, when the label failed,
      // when a phase of it is still to do (skipped for time: a resume would have to download again), or when its server was not stopped by this schedule.
      const pending = m.phases.filter((p) => !st.done[`${label}/${p}`]);
      if (!sched.keepWeights && m.phases.includes("stop") && !pending.length && !failedHere()) {
        const d = (deps.deleteWeights ?? deleteWeights)(label, serving); st.deleted = { ...st.deleted, [label]: d }; save(); log({ event: "weights-deleted", label, what: d });
        say(`[${label}] deleted its downloaded weights (${d}) to keep the disk free (--keep-weights keeps them)`);
      } else if (!sched.keepWeights) {
        const why = failedHere() ? "the label failed" : pending.length ? `${pending.join(", ")} not done` : "no stop phase in its schedule";
        say(`[${label}] its downloaded weights are KEPT: ${why}`); log({ event: "weights-kept", label, why });
      }
    }
  } finally { sampler.stop(); save(); }
  const remaining = [];
  for (const m of sched.models) for (const p of m.phases) if (!st.done[`${m.label}/${p}`]) remaining.push(`${m.label}/${p}`);
  const summary = summarise(st, { totalMin, price: o.price, gpus, nowMs: now() }) + (remaining.length ? `\nREMAINING (not done): ${remaining.join(", ")}\nTo continue in a new pod or later: node evals/collision/pod/session.mjs --schedule ${o.schedule ?? "<schedule>"} --hours <hours left> --price ${o.price} --resume   (node evals/collision/pod/replan.mjs fits what is left into the hours left)` : "\nEverything in the schedule is done.");
  log({ event: "session-end", remaining, failed: st.failed.length, skipped: st.skipped.length, elapsedMin: elapsedMin() });
  say(`\n${summary}\n\nNOW: copy the results back (scp -r), then STOP AND DELETE THE POD in the provider's console. A running pod costs money whether or not it is working.`);
  return { ok: !anyFailed, state: st, summary, remaining };
}

export async function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }) {
  const { values: v } = parseArgs({ args: argv, options: { schedule: { type: "string" }, hours: { type: "string" }, price: { type: "string" }, resume: { type: "boolean" }, fresh: { type: "boolean" }, "keep-weights": { type: "boolean" }, port: { type: "string" }, gpus: { type: "string" } } });
  if (!v.schedule || !v.hours || !v.price) throw new Error("usage: node evals/collision/pod/session.mjs --schedule <schedule.json> --hours <n> --price <usd per GPU-hour> [--resume] [--fresh] [--keep-weights] [--gpus <n>] [--port 30000]");
  const hours = Number(v.hours), price = Number(v.price);
  if (!(hours > 0) || !(price >= 0)) throw new Error("--hours is above 0 and --price is 0 or more (dollars per GPU-hour)");
  const r = await runSession({ schedule: v.schedule, hours, price, resume: v.resume, fresh: v.fresh, keepWeights: v["keep-weights"], port: v.port ? Number(v.port) : 30000, gpus: v.gpus ? Number(v.gpus) : undefined, say: io.out });
  return r.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
