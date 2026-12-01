// Cuts the part of a recorded cohort run that holds an offer pile-up into a small fixture the replay can use (evals/collision/README.md).
// Reads only the run's trace, the agents' run logs, the local society's public records (jobs) and its forum posts. It reads no key file, and refuses to write anything that looks like a secret.
//   node evals/collision/extract.mjs --run <cohort run folder> --out evals/collision/fixtures/<name>.json [--seconds 15]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

const { values: v } = parseArgs({ options: { run: { type: "string" }, out: { type: "string" }, seconds: { type: "string", default: "15" } } });
if (!v.run || !v.out) throw new Error("usage: node evals/collision/extract.mjs --run <run folder> --out <fixture.json> [--seconds 15]");
const windowMs = Number(v.seconds) * 1000;
const lines = (p) => readFileSync(p, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

const trace = lines(join(v.run, "trace.jsonl"));
const start = trace.find((e) => e.t === "start");
const agents = trace.filter((e) => e.t === "agent").map((e) => ({ handle: e.handle, did: e.did, ...(e.kind ? { kind: e.kind } : {}) }));

// Every model turn of every agent from its run log: the calls it made (with the exact input), in order, with millisecond times, and what came back.
const turns = [];
for (const a of agents) {
  const log = lines(join(v.run, "agents", a.handle, "run-log.ndjson"));
  let turn = 0, cur;
  const done = () => { if (cur && cur.calls.length) turns.push(cur); cur = undefined; };
  for (const e of log) {
    if (e.kind === "model_request") { done(); turn++; cur = { agent: a.handle, turn, at: e.at, calls: [] }; }
    else if (cur && e.kind === "model_reply") cur.reply = { tokensIn: e.data.tokens_in, tokensOut: e.data.tokens_out };
    else if (cur && e.kind === "tool_call") {
      let input; try { input = JSON.parse(e.data.input); } catch { input = { _truncated: String(e.data.input).slice(0, 1200) }; }
      cur.calls.push({ tool: e.data.tool.replace(/^mcp__society__/, ""), input, at: e.at });
    } else if (cur && e.kind === "tool_result") {
      const c = cur.calls.find((x) => x.result === undefined);
      if (c) c.result = String(e.data.text ?? "").slice(0, 600);
    }
  }
  done();
}
// The trace says for each call whether it was accepted and by which rule it was refused.
const traced = new Map();
for (const e of trace) if (e.t === "tool") { const k = `${e.agent}|${e.turn}`; (traced.get(k) ?? traced.set(k, []).get(k)).push(e); }
for (const t of turns) {
  const list = traced.get(`${t.agent}|${t.turn}`) ?? [];
  t.calls.forEach((c, i) => { const e = list[i]; if (e && e.tool === c.tool) { c.ok = e.ok; if (e.refused) c.refused = e.refused; } });
}
const first = Math.min(...turns.flatMap((t) => t.calls.map((c) => Date.parse(c.at))));
const kept = turns
  .map((t) => ({ ...t, calls: t.calls.map((c) => ({ ...c, ms: Date.parse(c.at) - first })) }))
  .filter((t) => t.calls[0].ms <= windowMs)
  .sort((x, y) => x.calls[0].ms - y.calls[0].ms || x.agent.localeCompare(y.agent));

// Job ids to purposes and budgets, from the local society's own signed records; post ids to titles, from its forum.
const jobs = {};
for (const l of lines(join(v.run, "society", "log", "log.ndjson"))) {
  const r = l.record ?? l;
  if (typeof r.type === "string" && r.type.startsWith("asp.intent")) jobs[r.id] = { purpose: r.body.purpose, budget: r.body.budget?.value ?? r.body.budget, issued: r.issued_at };
}
const posts = {};
const docs = join(v.run, "society", "forum", "docs");
if (existsSync(docs)) for (const f of readdirSync(docs)) {
  try { const d = JSON.parse(readFileSync(join(docs, f), "utf8")); const title = d.title ?? d.doc?.title ?? d.body?.title; if (title) posts[f.replace(/\.json$/, "").replace("-", ":")] = String(title); } catch { /* not a post */ }
}
// Which job each accepted offer turned into which contract (the replay's contract ids differ).
const contracts = {};
for (const t of turns) for (const c of t.calls) if (c.tool === "offer_on_job" && c.ok) { const m = /contract is (sha256:[0-9a-f]{64})/.exec(c.result ?? ""); if (m) contracts[m[1]] = c.input.job; }

const usedJobs = new Set(JSON.stringify(kept).match(/sha256:[0-9a-f]{64}/g) ?? []);
const fixture = {
  source: { run: start.run, startedAt: start.at, seconds: Number(v.seconds), note: "Cut from a real cohort run of mock agents; mock credits; the text is the model's own output. No keys." },
  start: { model: start.model, provider: start.provider, agents: start.agents, minutes: start.minutes, voices: !!start.voices, toolGroups: start.toolGroups, toolChars: start.toolChars, tools: start.tools, briefingSha256: start.briefingSha256, capUsdPerAgent: start.capUsdPerAgent, capUsdTotal: start.capUsdTotal },
  agents,
  jobs: Object.fromEntries(Object.entries(jobs).filter(([id]) => usedJobs.has(id) || JSON.stringify(contracts).includes(id))),
  posts: Object.fromEntries(Object.entries(posts).filter(([id]) => usedJobs.has(id))),
  contracts: Object.fromEntries(Object.entries(contracts).filter(([c]) => usedJobs.has(c))),
  turns: kept.map((t) => ({ agent: t.agent, turn: t.turn, reply: t.reply, calls: t.calls.map(({ at, ...c }) => c) })),
};
const text = JSON.stringify(fixture, null, 1);
const secret = /("(recovery|secret|apiKey|api_key|privateKey|private_key|seed)"\s*:)|sk-ant-|sk-or-|BEGIN [A-Z ]*PRIVATE KEY/i.exec(text);
if (secret) throw new Error(`refusing to write: the fixture holds something that looks like a secret near: ${text.slice(Math.max(0, secret.index - 20), secret.index + 10)}`);
mkdirSync(dirname(v.out), { recursive: true });
writeFileSync(v.out, text + "\n");
const offers = kept.flatMap((t) => t.calls.filter((c) => c.tool === "offer_on_job"));
console.log(`${v.out}: ${agents.length} agents, ${kept.length} turns in the first ${v.seconds} s, ${offers.length} offers (${offers.filter((c) => !c.ok).length} refused), ${Object.keys(fixture.jobs).length} jobs, ${Object.keys(fixture.posts).length} posts`);
