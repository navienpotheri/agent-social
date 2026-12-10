// Starts `vllm serve` for one label of serving.json as a child this script owns (a PID file says which), waits until it answers, and finds the tool-call parser that works.
//   node evals/collision/pod/serve.mjs <label> [--vendor-sampling] [--port 30000] [--gpu-gb 141] [--thinking on|off] [--timeout-s 1500] [--venv <dir>] [--no-check] [--print]
//   node evals/collision/pod/serve.mjs stop
// What it does, in order: for each candidate parser of the label (serving.json) it starts the server, waits for /health and GET /v1/models, then runs
//   node evals/collision/replicate.mjs --config pod/logs/models.pod.json --check --only <label>
// and stops at the first `verdict: OK`. The winning flags go to pod/logs/<label>.flags.json. A server that runs out of memory or fails to load is restarted with the next remedy of the label
// (a shorter context, an 8-bit cache, 8-bit weights), each added to the ones before. `stop` ends ONLY the process (group) that this script started: it never searches for a process by name.
// --vendor-sampling leaves out `--generation-config vllm` (the second pass: each model's own temperature and top-p). --print shows the command and starts nothing.
// It never reads, prints or stores a token: a gated model needs the owner's own `huggingface-cli login` beforehand.
import { spawn, execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { COLLISION_DIR, FAILURE_WORDS, appendLog, buildServeArgs, classifyFailure, dirs, dockerArgs, ensure, get, loadServing, nowIso, readJson, recordOf, remediesOf, servedIds, shellLine, sleep, tailOf, templatePathOf, writePodModels } from "./lib.mjs";

const pidFile = () => join(ensure(dirs().logs), "serve.pid.json");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
/** The start time of a process as Linux records it (to tell our process from a later one that got the same number); null where /proc is not there. */
export function procStartOf(pid) {
  try { const s = readFileSync(`/proc/${pid}/stat`, "utf8"); return s.slice(s.lastIndexOf(")") + 2).split(" ")[19] ?? null; } catch { return null; }
}

/** How to run `vllm`: POD_VLLM_BIN (a path; a .mjs file is run with node: the tests' stand-in), else <venv>/bin/vllm, else `vllm` on the PATH. */
export function vllmCommand(args, { venv } = {}) {
  const bin = process.env.POD_VLLM_BIN ?? (venv ? join(venv, "bin", "vllm") : "vllm");
  return /\.(mjs|js)$/.test(bin) ? { cmd: process.execPath, args: [bin, ...args] } : { cmd: bin, args };
}

// ---- stopping: only what we started
function killTree(pid, { docker } = {}) {
  if (docker) { try { execFileSync("docker", ["stop", "-t", "30", docker], { stdio: "ignore", timeout: 60_000 }); } catch { /* it may be gone already */ } }
  if (process.platform === "win32") { try { execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* gone */ } return; }
  try { process.kill(-pid, "SIGTERM"); } catch { try { process.kill(pid, "SIGTERM"); } catch { /* gone */ } }
}
/** Ends the server this kit started, if it is still running. Returns a sentence. */
export async function stopServer({ graceMs = 30_000 } = {}) {
  const f = pidFile(), rec = readJson(f);
  if (!rec) return "nothing to stop: this kit has not started a server (no pid file)";
  const { pid, label } = rec;
  if (!alive(pid)) { rmSync(f, { force: true }); return `the server for ${label} (pid ${pid}) was not running; pid file removed`; }
  const now = procStartOf(pid);
  if (rec.procStart && now && rec.procStart !== now) { rmSync(f, { force: true }); return `pid ${pid} now belongs to a different process than the one this kit started for ${label}; NOT touching it; pid file removed`; }
  killTree(pid, { docker: rec.docker });
  const t0 = Date.now();
  while (alive(pid) && Date.now() - t0 < graceMs) await sleep(250);
  if (alive(pid) && process.platform !== "win32") { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } await sleep(500); }
  rmSync(f, { force: true });
  return alive(pid) ? `could not end pid ${pid} (${label}): end it yourself` : `stopped the server for ${label} (pid ${pid})`;
}

// ---- starting
async function ensureTemplate(file, say) {
  const p = templatePathOf(file);
  if (existsSync(p)) return null;
  const url = loadServing().defaults.chatTemplateBase + file;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return `the chat template ${file} could not be fetched from ${url} (status ${r.status})`;
    mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, await r.text()); say(`fetched the chat template ${file}`);
    return null;
  } catch (e) { return `the chat template ${file} could not be fetched from ${url}: ${e.message}`; }
}

/**
 * Starts one server and waits for it. Returns { ok, pid, logPath, command } or { ok: false, kind: "parser"|"oom"|"load"|"timeout"|"template"|"busy", message, tail }.
 * On any failure it ends the process it started.
 */
export async function startServer(label, o = {}, say = () => {}) {
  const port = o.port ?? 30000, d = dirs(), logPath = join(ensure(d.logs), `${label}.server.log`), rec = recordOf(label);
  const known = readJson(pidFile());
  if (known && alive(known.pid)) say(`a server this kit started earlier (${known.label}, pid ${known.pid}) is still up: stopping it first`), say(await stopServer());
  else if (known) rmSync(pidFile(), { force: true });
  const taken = await servedIds(port);
  if (taken) return { ok: false, kind: "busy", message: `port ${port} already answers (it serves ${taken.join(", ")}) and this kit did not start it: NOT touching it. Stop it yourself or give --port`, tail: "" };
  if (o.candidate?.chatTemplate) { const bad = await ensureTemplate(o.candidate.chatTemplate, say); if (bad) return { ok: false, kind: "template", message: bad, tail: "" }; }
  const { args, env } = buildServeArgs(label, { candidate: o.candidate, remedies: o.remedies, vendorSampling: o.vendorSampling, gpuGb: o.gpuGb, thinking: o.thinking, port });
  let cmd, cargs, docker;
  if (rec.runtime?.kind === "docker") { docker = `asp-pod-${label}`; cmd = "docker"; cargs = dockerArgs(label, args, { name: docker, port }); }
  else ({ cmd, args: cargs } = vllmCommand(args, { venv: o.venv }));
  const command = shellLine(cmd === process.execPath ? "vllm" : cmd, cmd === process.execPath ? args : cargs, env);
  say(`starting: ${command}`);
  appendFileBanner(logPath, `${nowIso()} ${command}`);
  const out = openSync(logPath, "a");
  let child, exited = false, exitCode;
  try { child = spawn(cmd, cargs, { env: { ...process.env, ...env }, stdio: ["ignore", out, out], detached: true, windowsHide: true }); }
  catch (e) { closeSync(out); return { ok: false, kind: "load", message: `could not start ${cmd}: ${e.message}`, tail: "" }; }
  closeSync(out);
  child.on("exit", (c) => { exited = true; exitCode = c; });
  child.on("error", (e) => { exited = true; exitCode = `error: ${e.message}`; });
  child.unref();
  writeFileSync(pidFile(), JSON.stringify({ pid: child.pid, label, port, startedAt: nowIso(), procStart: procStartOf(child.pid), command, ...(docker ? { docker } : {}) }, null, 1) + "\n");
  const timeoutMs = (o.timeoutS ?? 1500) * 1000, pollMs = o.pollMs ?? 1000, t0 = Date.now();
  let healthy = false;
  while (Date.now() - t0 < timeoutMs) {
    if (exited) break;
    if (!healthy) healthy = (await get(`http://127.0.0.1:${port}/health`)).ok;
    if (healthy) { const ids = await servedIds(port); if (ids?.length) return { ok: true, pid: child.pid, logPath, command, served: ids }; }
    await sleep(pollMs);
  }
  const tail = tailOf(logPath), kind = exited ? classifyFailure(tail) : "timeout";
  await stopServer({ graceMs: 5000 });
  return { ok: false, kind, message: exited ? `the server stopped at once (exit ${exitCode}): ${FAILURE_WORDS[kind]}` : `the server did not answer within ${Math.round(timeoutMs / 1000)} s; ended it`, tail };
}
function appendFileBanner(file, line) { ensure(dirname(file)); writeFileSync(file, `\n=== ${line}\n`, { flag: "a" }); }

// ---- the check
/** Runs replicate.mjs --check for the label and reads the verdict (and the one-request speed) from what it prints. */
export function runCheck(label, { port = 30000, samples } = {}) {
  const cfg = writePodModels({ port, samples: samples ?? {} });
  return new Promise((done) => {
    const c = spawn(process.execPath, [join(COLLISION_DIR, "replicate.mjs"), "--config", cfg, "--check", "--only", label], { stdio: ["ignore", "pipe", "pipe"] });
    let text = ""; c.stdout.on("data", (x) => (text += x)); c.stderr.on("data", (x) => (text += x));
    c.on("error", (e) => done({ ok: false, verdict: `could not run the check: ${e.message}`, text }));
    c.on("close", () => {
      const verdict = (/verdict: (.*)/.exec(text) ?? [])[1] ?? `no verdict in the check's output: ${text.trim().split("\n").slice(-3).join(" | ").slice(0, 200)}`;
      const sec = Number((/reached: yes \(status \d+, ([\d.]+) s\)/.exec(text) ?? [])[1]), out = Number((/tokens in [^,]+, out (\d+)/.exec(text) ?? [])[1]);
      done({ ok: /^OK/.test(verdict), verdict, text, seconds: sec || undefined, outTok: out || undefined });
    });
  });
}
// a verdict that a different parser might fix; the others (CUT, REFUSED, WRONG MODEL, NOT REACHABLE) are not the parser's fault
const PARSER_FAULT = /^(NO TOOL CALL|UNKNOWN TOOL|NOT A MESSAGES REPLY)/;

/**
 * The whole job for one label: try the candidate parsers in turn, each with the remedies in turn, until the check says OK.
 * Returns { ok, flags, message, attempts }. The server is left running on success and stopped on failure.
 */
export async function serveLabel(label, o = {}, say = () => {}) {
  const serving = loadServing(), rec = recordOf(label, serving), cands = o.candidates ?? rec.parsers, remedies = remediesOf(rec, serving), attempts = [];
  const flagsFile = join(ensure(dirs().logs), `${label}${o.vendorSampling ? ".vendor" : ""}.flags.json`);
  if (rec.special) say(`NOTE for ${label}: ${rec.special}`);
  if (rec.unresolved) say(`NOTE for ${label}: ${rec.unresolved}`);
  let last = { message: "no candidate parser to try" };
  for (let ci = 0; ci < cands.length; ci++) {
    const candidate = cands[ci];
    const applied = [];
    for (;;) {
      say(`[${label}] candidate ${ci + 1} of ${cands.length}: tool parser ${candidate.tool ?? "none"}${candidate.reasoning ? `, reasoning parser ${candidate.reasoning}` : ""}${applied.length ? `; remedies so far: ${applied.map((r) => r.id).join(", ")}` : ""}`);
      const r = await startServer(label, { ...o, candidate, remedies: applied }, say);
      attempts.push({ candidate, remedies: applied.map((x) => x.id), ok: r.ok, kind: r.kind, message: r.message });
      if (r.ok) {
        say(`[${label}] the server answers; running the check`);
        const chk = o.noCheck ? { ok: true, verdict: "OK (check skipped by --no-check)" } : await runCheck(label, { port: o.port ?? 30000, samples: o.samples });
        attempts[attempts.length - 1].verdict = chk.verdict;
        say(`[${label}] verdict: ${chk.verdict}`);
        if (chk.ok) {
          let version; try { const v = vllmCommand(["--version"], { venv: o.venv }); version = execFileSync(v.cmd, v.args, { encoding: "utf8", timeout: 60_000 }).trim().split("\n").pop(); } catch { version = undefined; }
          const flags = { label, hf: rec.hf, at: nowIso(), vendorSampling: !!o.vendorSampling, parser: { tool: candidate.tool, reasoning: candidate.reasoning, chatTemplate: candidate.chatTemplate, reasoningPlugin: candidate.reasoningPlugin }, candidateIndex: ci, remedies: applied.map((x) => x.id), command: r.command, pid: r.pid, check: { verdict: chk.verdict, seconds: chk.seconds, outTok: chk.outTok }, vllmVersion: version, thinking: o.thinking, gpuGb: o.gpuGb ?? 141, port: o.port ?? 30000, verified: rec.verified, candidate, appliedRemedies: applied };
          writeFileSync(flagsFile, JSON.stringify(flags, null, 1) + "\n");
          appendLog(join(dirs().logs, "discovery.jsonl"), { label, attempts });
          return { ok: true, flags, attempts, message: `${label} is served and answers with a tool call (${candidate.tool ?? "no parser"}); flags written to ${flagsFile}` };
        }
        last = { message: `the check said: ${chk.verdict}`, verdict: chk.verdict };
        say(await stopServer());
        if (!PARSER_FAULT.test(chk.verdict)) { appendLog(join(dirs().logs, "discovery.jsonl"), { label, attempts }); return { ok: false, attempts, message: `${label}: ${chk.verdict}` }; }
        break; // the next parser
      }
      last = { message: r.message, tail: r.tail, kind: r.kind };
      say(`[${label}] ${r.message}`);
      if (r.kind === "busy" || r.kind === "template") { return { ok: false, attempts, message: `${label}: ${r.message}` }; }
      if (r.kind === "parser") break; // the next parser; no remedy helps a parser name
      const next = remedies.find((x) => !applied.includes(x));
      if (!next) { say(`[${label}] no remedy left. Last lines of the server log:\n${r.tail}`); appendLog(join(dirs().logs, "discovery.jsonl"), { label, attempts }); return { ok: false, attempts, message: `${label}: GAVE UP: ${FAILURE_WORDS[r.kind] ?? r.kind}, after every remedy (${applied.map((x) => x.id).join(", ") || "none"}). Last lines of the server log:\n${r.tail}` }; }
      say(`[${label}] ${FAILURE_WORDS[r.kind] ?? r.kind}. Trying the next remedy: ${next.says}`);
      applied.push(next);
    }
  }
  appendLog(join(dirs().logs, "discovery.jsonl"), { label, attempts });
  const kinds = new Set(attempts.map((a) => a.kind).filter(Boolean));
  const why = kinds.has("oom") ? `${FAILURE_WORDS.oom}, after every remedy` : kinds.has("load") ? FAILURE_WORDS.load : kinds.has("timeout") ? "the server never became ready in time" : kinds.has("parser") ? "no candidate parser name was accepted by this vLLM version" : "no candidate parser gave a tool call";
  return { ok: false, attempts, message: `${label}: GAVE UP: ${why}. Last: ${last.message}${last.tail ? `\nLast lines of the server log:\n${last.tail}` : ""}` };
}

/** Makes sure the server of `label` is up, reusing the flags found earlier (no new discovery); discovers when there are none. */
export async function ensureServer(label, o = {}, say = () => {}) {
  const rec = recordOf(label), port = o.port ?? 30000, ids = await servedIds(port);
  if (ids?.some((i) => i === rec.hf)) return { ok: true, message: `${label} already served on port ${port}`, reused: true };
  const flagsFile = join(dirs().logs, `${label}${o.vendorSampling ? ".vendor" : ""}.flags.json`), flags = readJson(flagsFile);
  if (!flags) return serveLabel(label, o, say);
  say(`[${label}] restarting with the flags found earlier (${flagsFile})`);
  const r = await startServer(label, { ...o, candidate: flags.candidate, remedies: flags.appliedRemedies ?? [], gpuGb: flags.gpuGb, thinking: flags.thinking }, say);
  return r.ok ? { ok: true, message: `${label} restarted`, reused: false } : { ok: false, message: `${label}: ${r.message}\n${r.tail}` };
}

export async function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }) {
  const { values: v, positionals: [what] } = parseArgs({ args: argv, allowPositionals: true, options: { "vendor-sampling": { type: "boolean" }, port: { type: "string" }, "gpu-gb": { type: "string" }, thinking: { type: "string" }, "timeout-s": { type: "string" }, venv: { type: "string" }, "no-check": { type: "boolean" }, print: { type: "boolean" } } });
  if (!what) throw new Error("usage: node evals/collision/pod/serve.mjs <label> [options]  |  node evals/collision/pod/serve.mjs stop");
  if (what === "stop") { io.out(await stopServer()); return 0; }
  if (v.thinking && !["on", "off"].includes(v.thinking)) throw new Error("--thinking is on or off");
  const o = { vendorSampling: v["vendor-sampling"], port: v.port ? Number(v.port) : 30000, gpuGb: v["gpu-gb"] ? Number(v["gpu-gb"]) : 141, thinking: v.thinking, timeoutS: v["timeout-s"] ? Number(v["timeout-s"]) : undefined, venv: v.venv, noCheck: v["no-check"] };
  const rec = recordOf(what);
  if (v.print) {
    for (const c of rec.parsers) { const { args, env } = buildServeArgs(what, { candidate: c, vendorSampling: o.vendorSampling, gpuGb: o.gpuGb, thinking: o.thinking, port: o.port }); io.out(shellLine("vllm", args, env)); }
    return 0;
  }
  const r = await serveLabel(what, o, (l) => io.out(l));
  io.out(r.message);
  return r.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
