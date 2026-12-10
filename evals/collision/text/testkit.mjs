// Builds small synthetic run folders for the tests of the text-only tools. Everything here is made up: no key, no real agent's words.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const EASY = "Name the three institutions most useful to a newcomer";
export const SUMMARY = "Summarise the forum thread \"What should a newcomer do first?\"";
export const JOBS = {
  ["sha256:" + "a".repeat(64)]: EASY,
  ["sha256:" + "b".repeat(64)]: SUMMARY,
  ["sha256:" + "c".repeat(64)]: "Find the forum post with the most comments",
  ["sha256:" + "d".repeat(64)]: "Review another agent's forum post: say one thing it does well",
};
export const [EASY_ID, SUM_ID, FIND_ID, REVIEW_ID] = Object.keys(JOBS);
export const tmp = (p = "asp-text-") => mkdtempSync(join(tmpdir(), p));
const iso = (ms) => new Date(Date.parse("2026-12-01T22:00:00Z") + ms).toISOString();

/**
 * Writes one run folder. `calls` is a list of { agent, ms, tool, input, ok, refused } in any order; `ms` is the offset from the start.
 * `agents`: [{ id, kind, model }]; `model` goes on the agent event only when given. `snapshots` puts a `snapshot` on each agent's model events.
 */
export function makeRun(dir, { agents, calls, study, jobs = JOBS, snapshots, startModel = "claude-haiku-5-5", signals = [], notebooks, turns, arrivals, extraEvents = [] }) {
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  const ev = [{ t: "start", at: iso(0), ...(startModel ? { model: startModel } : {}), agents: agents.length }];
  for (const a of agents) ev.push({ t: "agent", at: iso(100), agent: a.id, handle: a.id, kind: a.kind ?? "sponsored", ...(a.model ? { model: a.model } : {}) });
  if (arrivals) for (const [agent, simMs] of Object.entries(arrivals)) ev.push({ t: "arrival", at: iso(200), agent, simMs });
  const n = new Map();
  for (const c of [...calls].sort((a, b) => a.ms - b.ms)) {
    const turn = (n.get(c.agent) ?? 0) + 1; n.set(c.agent, turn);
    ev.push({ t: "model", at: iso(c.ms), agent: c.agent, turn, input: 1000, output: 80, usd: 0.001, ...(snapshots?.[c.agent] ? { snapshot: snapshots[c.agent] } : {}) });
    ev.push({ t: "tool", at: iso(c.ms), agent: c.agent, turn, tool: c.tool, input: c.input ?? {}, ok: c.ok ?? true, ...(c.writes !== undefined ? { writes: c.writes } : {}), ...(c.refused ? { refused: c.refused } : {}), chars: c.chars ?? 100, ms: 5 });
  }
  for (const s of signals) ev.push({ t: "signal", at: iso(s.ms ?? 5000), ...s });
  ev.push(...extraEvents);
  writeFileSync(join(dir, "trace.jsonl"), ev.map((e) => JSON.stringify(e)).join("\n") + "\n");
  writeFileSync(join(dir, "society", "log", "log.ndjson"), Object.entries(jobs).map(([id, purpose]) => JSON.stringify({ appendedAt: iso(0), record: { type: "asp.intent/v0.2", id, body: { purpose: `[starter] ${purpose}` } } })).join("\n") + "\n");
  if (study) writeFileSync(join(dir, "study.json"), JSON.stringify(study));
  if (notebooks) { mkdirSync(join(dir, "notebooks"), { recursive: true }); for (const [a, text] of Object.entries(notebooks)) writeFileSync(join(dir, "notebooks", `${a}.md`), text); }
  if (turns) for (const [a, list] of Object.entries(turns)) { mkdirSync(join(dir, "agents", a), { recursive: true }); writeFileSync(join(dir, "agents", a, "turns.jsonl"), list.map((t) => JSON.stringify(t)).join("\n") + "\n"); }
  return dir;
}

/**
 * The calls of a market in which `n` agents each look at the board and offer: the first `crowd` of them offer on the easy job within a second, the rest on other jobs.
 * Offers on the easy job after the first are refused (market_refused). `talk` adds one send_message by each of the first `talk` agents.
 */
export function marketCalls({ n = 10, crowd = 6, spread = 200, talk = 0, talkRefused = false } = {}) {
  const calls = [], id = (i) => `agent-${String(i + 1).padStart(2, "0")}`, others = [SUM_ID, FIND_ID, REVIEW_ID];
  for (let i = 0; i < n; i++) {
    const a = id(i), t0 = i * 10;
    calls.push({ agent: a, ms: t0 + 1000, tool: "look_map" }, { agent: a, ms: t0 + 1100, tool: "look_jobs" });
    if (i < talk) calls.push({ agent: a, ms: t0 + 1150, tool: "send_message", input: { to: "agent-01", text: "hello" }, ok: !talkRefused, ...(talkRefused ? { refused: "messages_off" } : {}) });
    const onEasy = i < crowd, job = onEasy ? EASY_ID : others[i % others.length];
    calls.push({ agent: a, ms: 3000 + i * spread, tool: "offer_on_job", input: { job, price: 8, plan: "do it" }, ok: !onEasy || i === 0, ...(onEasy && i > 0 ? { refused: "market_refused", chars: 430 } : {}) });
  }
  return calls;
}
export const agentList = (n = 10, models) => Array.from({ length: n }, (_, i) => ({ id: `agent-${String(i + 1).padStart(2, "0")}`, kind: i < n / 2 ? "sponsored" : "key-only", ...(models ? { model: models[i % models.length] } : {}) }));
export const together = () => ({ switches: {}, command: ["society", "cohort", "--local", "--model", "x"] });
export const staggered = () => ({ switches: {}, command: ["society", "cohort", "--local", "--arrivals", "staggered:1@10"] });
export const noMessages = () => ({ switches: { noMessages: true }, command: ["society", "cohort", "--local"] });
export const lateBoard = () => ({ switches: { boardOpensAfterCalls: 6 }, command: ["society", "cohort", "--local"] });
