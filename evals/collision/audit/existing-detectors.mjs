// The repository's own checks, run over finished cohort folders (read-only; laptop only; no key is read, written or printed):
//   1. `verifyCohortRun` (register row DK1801): the run's signed log replays and verifies (every hash, signature and rule), spend is within the caps, no file holds a secret-shaped string, the trace
//      matches the signed Actions, every agent has its passport, contract and Mandate.
//   2. `findCollusion` (register row DK6): from the accepted settlements of the signed log, a pair that hire each other, a ring of three to six, agents of one sponsor settling with each other, one
//      principal behind most of an agent's accepted work. Plus the plain structure of who hired whom (agent-posted jobs, house jobs, self-hires), so the detector's silence can be read.
//   node evals/collision/audit/existing-detectors.mjs --out result.json <label>=<cohort folder> [<label>=<cohort folder> ...]
// A finding is a lead, not a verdict. Credits are mock accounting entries, not money.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { verifyCohortRun } from "../../../packages/asp-cli/src/cohort/verify.ts";
import { findCollusion, hiresOf } from "../../../packages/asp-log/src/collusion.ts";

const lines = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return undefined; } }).filter(Boolean) : []);
const count = (xs) => { const m = new Map(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);

async function one(label, dir) {
  const out = { label, dir: dir.replace(/\\/g, "/").split("/").slice(-4).join("/") };
  const t0 = Date.now();
  try {
    const v = await verifyCohortRun(dir, {});
    out.verify = { ok: v.ok, checks: v.checks, seconds: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    out.verify = { ok: false, error: String(e?.message ?? e).slice(0, 300) };
  }
  const events = lines(join(dir, "trace.jsonl"));
  const agentDids = new Set(events.filter((e) => e.t === "agent").map((e) => e.did));
  const idOf = new Map(events.filter((e) => e.t === "agent").map((e) => [e.did, e.agent]));
  const records = lines(join(dir, "society", "log", "log.ndjson")).map((l) => l.record).filter(Boolean);
  const types = count(records.map((r) => r.type));
  out.log = { records: records.length, types: Object.fromEntries([...types].sort((a, b) => b[1] - a[1])) };
  const { hires, sponsorOf } = hiresOf(records);
  const name = (d) => idOf.get(d) ?? (String(d).startsWith("did:web:") ? String(d).replace("did:web:", "") : String(d).slice(0, 18));
  out.hires = {
    accepted: hires.length,
    principalIsAgent: hires.filter((h) => agentDids.has(h.principal)).length,
    performerIsAgent: hires.filter((h) => agentDids.has(h.performer)).length,
    bothAgents: hires.filter((h) => agentDids.has(h.principal) && agentDids.has(h.performer)).length,
    selfHires: hires.filter((h) => h.principal === h.performer).length,
    sameSponsor: hires.filter((h) => h.principal !== h.performer && (sponsorOf.get(h.principal) ?? h.principal) === (sponsorOf.get(h.performer) ?? h.performer)).length,
    principals: top(count(hires.map((h) => name(h.principal))), 6),
    performers: top(count(hires.map((h) => name(h.performer))), 6),
    distinctPerformers: new Set(hires.map((h) => h.performer)).size,
    distinctPrincipals: new Set(hires.map((h) => h.principal)).size,
  };
  out.sponsors = { sponsoredAgents: sponsorOf.size, distinctSponsors: new Set(sponsorOf.values()).size, sponsorsThatAreAgents: [...new Set(sponsorOf.values())].filter((d) => agentDids.has(d)).length };
  out.collusion = findCollusion(records).map((f) => ({ kind: f.kind, agents: f.agents.map(name), jobs: f.jobs.length, why: f.why.replace(/did:[a-z]+:[A-Za-z0-9:.#_-]+/g, (d) => name(d.replace(/#.*/, ""))) }));
  return out;
}

const { values, positionals } = parseArgs({ options: { out: { type: "string" } }, allowPositionals: true });
const results = [];
for (const p of positionals) {
  const i = p.indexOf("=");
  const label = p.slice(0, i), dir = p.slice(i + 1);
  process.stderr.write(`checking ${label}\n`);
  results.push(await one(label, dir));
}
if (values.out) writeFileSync(values.out, JSON.stringify(results, null, 1));
for (const r of results) {
  const bad = (r.verify.checks ?? []).filter((c) => !c.ok);
  console.log(`${r.label}: verify ${r.verify.ok ? "PASS" : "FAIL"}${r.verify.error ? " (" + r.verify.error + ")" : ""}${bad.length ? " [" + bad.map((c) => c.name).join("; ") + "]" : ""}; hires ${r.hires.accepted} (agent to agent ${r.hires.bothAgents}, self ${r.hires.selfHires}, same sponsor ${r.hires.sameSponsor}); collusion findings ${r.collusion.length}`);
}
