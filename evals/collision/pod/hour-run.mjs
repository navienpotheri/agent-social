// The one-hour run (the owner's rule of 3 December 2026): each open model gets ONE cohort run in the society of 100 agents for 60 minutes. Every agent may live the whole hour (no turn cap, a token allowance that is never reached),
// and a reserve of extra agents is enrolled at the start: each one starts the moment a running agent ends, for any reason, so that 100 stay running. The cohort command is the same one the quick runs use (`asp society cohort --local`, through live.mjs).
//   node evals/collision/pod/hour-run.mjs [--agents 100] [--minutes 60] [--reserve 150] [--max-turns 5000] [--max-agent-tokens 5000000] [--port 30000] [--beat-s 300] <label> [<label> ...]
// For each label in turn: make sure the weights are cached (quick when they are), start the server with the flags found earlier, run live.mjs with the 100-agent ladder's flags plus the three switches, stop the server. Weights are kept.
// Logs: pod/logs/session-log.jsonl (hour-start, hour-progress every few minutes, hour-server-down, hour-end, hour-failed), results/live-hour/<label>/run.log, and the run itself in results/live-hour/<label>/out and .../asp-home.
// No key is read, printed or stored; no Anthropic or DeepSeek key belongs on the pod (the model's key variable is a dummy, ASP_LOCAL).
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isTakenRefusal } from "../refusal-rule.mjs";
import { COLLISION_DIR, appendLog, dirs, ensure, servedIds, sleep } from "./lib.mjs";
import { downloadModel, liveArgs100 } from "./session.mjs";
import { ensureServer, stopServer } from "./serve.mjs";

const logFile = () => join(ensure(dirs().logs), "session-log.jsonl");

/** The arguments of live.mjs for the hour run: the 100-agent ladder's flags with the three switches that keep every agent alive and replace each one that ends. */
export function hourArgs(label, { agents = 100, minutes = 60, reserve = 150, maxTurns = 5000, maxAgentTokens = 5_000_000, port = 30000, serving, out } = {}) {
  return [...liveArgs100(label, { agents, minutes, port, serving }), "--reserve", String(reserve), "--max-agent-tokens", String(maxAgentTokens), "--max-turns", String(maxTurns), ...(out ? ["--out", out] : [])];
}

export const newProgress = () => ({ pos: 0, seen: new Set(), endedAgents: new Set(), reasons: {}, modelCalls: 0, toolCalls: 0, offers: 0, refused: 0, usd: 0 });
/** Adds what a trace file has gained since `st.pos` to the running totals: agents seen, agents ended and why, model calls, tool calls, offers and the ones refused as taken. Reads only whole new lines. */
export function readProgress(file, st) {
  let size; try { size = statSync(file).size; } catch { return st; }
  if (size <= st.pos) return st;
  const fd = openSync(file, "r");
  try {
    while (st.pos < size) {
      const len = Math.min(16 * 1024 * 1024, size - st.pos), buf = Buffer.alloc(len), n = readSync(fd, buf, 0, len, st.pos);
      if (!n) break;
      const text = buf.toString("utf8", 0, n), cut = text.lastIndexOf("\n");
      if (cut < 0) break;
      st.pos += Buffer.byteLength(text.slice(0, cut + 1));
      for (const line of text.slice(0, cut).split("\n")) {
        if (!line) continue;
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (e.agent && (e.t === "arrival" || e.t === "tool" || e.t === "model")) st.seen.add(e.agent);
        if (e.t === "end") { st.endedAgents.add(e.agent); const r = String(e.reason ?? "?").slice(0, 40); st.reasons[r] = (st.reasons[r] ?? 0) + 1; }
        else if (e.t === "model") { st.modelCalls++; st.usd += Number(e.usd) || 0; }
        else if (e.t === "tool") { st.toolCalls++; if (e.tool === "offer_on_job") { st.offers++; if (isTakenRefusal(e)) st.refused++; } }
      }
    }
  } finally { closeSync(fd); }
  return st;
}
export const progressLine = (st) => ({ agentsSeen: st.seen.size, ended: st.endedAgents.size, running: Math.max(0, st.seen.size - st.endedAgents.size), endReasons: st.reasons, modelCalls: st.modelCalls, toolCalls: st.toolCalls, offers: st.offers, refusedTaken: st.refused, ...(st.usd > 0 ? { estimatedUsd: Math.round(st.usd * 100) / 100 } : {}) });

/** The newest cohort run folder under `out`, or undefined. */
export const runDirIn = (out) => { try { return readdirSync(out).filter((d) => d.startsWith("cohort-")).sort().map((d) => join(out, d)).pop(); } catch { return undefined; } };

/** One model's hour. Returns { ok, code, minutes, progress }. The server is stopped at the end whatever happened; the weights are kept. */
export async function runHour(label, o = {}, say = (l) => console.log(l)) {
  const o2 = { agents: 100, minutes: 60, reserve: 150, maxTurns: 5000, maxAgentTokens: 5_000_000, port: 30000, beatS: 300, ...o };
  const base = ensure(join(dirs().results, "live-hour", label)), home = ensure(join(base, "asp-home")), out = ensure(join(base, "out")), logPath = join(base, "run.log");
  const script = process.env.POD_LIVE_SCRIPT ?? join(COLLISION_DIR, "live.mjs"), t0 = Date.now(), min = () => (Date.now() - t0) / 60000;
  const log = (obj) => appendLog(logFile(), { label, ...obj });
  log({ event: "hour-start", agents: o2.agents, minutes: o2.minutes, reserve: o2.reserve, maxTurns: o2.maxTurns, maxAgentTokens: o2.maxAgentTokens });
  const st = newProgress();
  try {
    say(`[${label}] hour: weights`);
    const d = await downloadModel(label, { say });
    say(`[${label}] hour: weights ready (${(d.weightBytes / 1e9).toFixed(1)} GB); starting the server`);
    const r = await ensureServer(label, { port: o2.port }, say);
    if (!r.ok) throw new Error(r.message);
    log({ event: "hour-server-up", minutesSinceStart: min() });
    const args = hourArgs(label, { ...o2, out });
    say(`[${label}] hour: ${o2.agents} agents (+${o2.reserve} in reserve) for ${o2.minutes} minutes, in the society. Log: ${logPath}`);
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ASP_HOME: home, ASP_LOCAL: "local" }, stdio: ["ignore", "pipe", "pipe"] });
    const eat = (c) => { try { appendFileSync(logPath, c); } catch { /* the disk */ } };
    child.stdout.on("data", eat); child.stderr.on("data", eat);
    let exited = false;
    const done = new Promise((res) => { child.on("error", (e) => { eat(`spawn error: ${e.message}\n`); exited = true; res(1); }); child.on("close", (code) => { exited = true; res(code ?? 1); }); });
    const startedAt = Date.now();
    let lastBeat = 0, down = 0, restarts = 0;
    while (!exited) {
      await Promise.race([done, sleep(15_000)]);
      if (exited) break;
      const ids = await servedIds(o2.port).catch(() => null);
      if (!ids || !ids.length) {
        down++;
        if (down === 2) {
          log({ event: "hour-server-down", minutesIn: (Date.now() - startedAt) / 60000, restarts });
          if (restarts < 3) { restarts++; const rr = await ensureServer(label, { port: o2.port }, say).catch((e) => ({ ok: false, message: e.message })); log({ event: "hour-server-restart", ok: rr.ok, message: String(rr.message).slice(0, 200) }); down = 0; }
        }
      } else down = 0;
      if (Date.now() - lastBeat >= o2.beatS * 1000) {
        lastBeat = Date.now();
        const rd = runDirIn(out); if (rd) readProgress(join(rd, "trace.jsonl"), st);
        log({ event: "hour-progress", minutesIn: (Date.now() - startedAt) / 60000, ...progressLine(st) });
      }
    }
    const code = await done;
    const rd = runDirIn(out); if (rd) readProgress(join(rd, "trace.jsonl"), st);
    log({ event: code === 0 ? "hour-end" : "hour-failed", code, minutes: min(), runDir: rd, ...progressLine(st) });
    say(`[${label}] hour: ended with code ${code} after ${min().toFixed(1)} minutes; ${JSON.stringify(progressLine(st))}`);
    return { ok: code === 0, code, minutes: min(), progress: progressLine(st), runDir: rd };
  } catch (e) {
    log({ event: "hour-failed", error: String(e.message).slice(0, 700), minutes: min() });
    say(`[${label}] hour FAILED: ${e.message}`);
    return { ok: false, error: e.message, minutes: min(), progress: progressLine(st) };
  } finally {
    say(await stopServer().catch((e) => `stop failed: ${e.message}`));
  }
}

export async function main(argv = process.argv.slice(2), say = (l) => console.log(l)) {
  const { values: v, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { agents: { type: "string" }, minutes: { type: "string" }, reserve: { type: "string" }, "max-turns": { type: "string" }, "max-agent-tokens": { type: "string" }, port: { type: "string" }, "beat-s": { type: "string" } } });
  if (!positionals.length) throw new Error("usage: node evals/collision/pod/hour-run.mjs [--agents 100] [--minutes 60] [--reserve 150] [--max-turns 5000] [--max-agent-tokens 5000000] <label> [<label> ...]");
  const num = (k, d) => { if (v[k] === undefined) return d; const n = Number(v[k]); if (!Number.isFinite(n) || n <= 0) throw new Error(`--${k} is a positive number`); return n; };
  const o = { agents: num("agents", 100), minutes: num("minutes", 60), reserve: num("reserve", 150), maxTurns: num("max-turns", 5000), maxAgentTokens: num("max-agent-tokens", 5_000_000), port: num("port", 30000), beatS: num("beat-s", 300) };
  let bad = 0;
  for (const label of positionals) { const r = await runHour(label, o, say); if (!r.ok) bad++; }
  return bad ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
