// Cuts a cohort run's trace at N minutes and prints the offer figures that the control's predictions use (evals/collision/runs/2026-12-03-guard-off-control.md), so that two runs are read the same way.
//   node evals/collision/window-cut.mjs <cohort-run-folder> [<cohort-run-folder> ...] [--minutes 30] [--window 3] [--json]
// Definitions (fixed in that file, repeated here):
//   - an offer is an offer_on_job call with a job in its input; a first offer is an agent's first such call;
//   - times are seconds from the first row of trace.jsonl (the run's start line);
//   - refused as taken: the call was refused with market_refused and the reply was the "already taken" one (120, 271, 429 or 430 characters: refusal-rule.mjs);
//   - a pile-up is two or more different agents offering on the same job within <window> seconds of each other; its size is the number of agents.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { isTakenRefusal } from "./refusal-rule.mjs";

const quantile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))] : null);

/** rows: the parsed lines of trace.jsonl, the first being the run's start line (it carries `at`). */
export function cutWindow(rows, { minutes = 30, windowS = 3 } = {}) {
  const head = rows.find((r) => r && r.at);
  if (!head) return { error: "no row with a time" };
  const start = Date.parse(head.at), cutS = minutes * 60;
  const offers = rows
    .filter((e) => e && e.t === "tool" && e.tool === "offer_on_job" && e.input?.job)
    .map((e) => ({ agent: e.agent, job: e.input.job, s: (Date.parse(e.at) - start) / 1000, ok: !!e.ok, taken: isTakenRefusal(e) }))
    .filter((o) => Number.isFinite(o.s) && o.s <= cutS)
    .sort((a, b) => a.s - b.s);
  const first = new Map();
  for (const o of offers) if (!first.has(o.agent)) first.set(o.agent, o.s);
  const firstS = [...first.values()].sort((a, b) => a - b);
  const byJob = new Map();
  for (const o of offers) { if (!byJob.has(o.job)) byJob.set(o.job, []); byJob.get(o.job).push(o); }
  let biggest = { size: 0, job: null, s: null };
  const jobsWith = { 2: new Set(), 3: new Set(), 5: new Set() };
  for (const [job, os] of byJob) {
    for (let i = 0; i < os.length; i++) {
      const agents = new Set([os[i].agent]);
      for (let j = i + 1; j < os.length && os[j].s - os[i].s <= windowS; j++) agents.add(os[j].agent);
      if (agents.size > biggest.size) biggest = { size: agents.size, job, s: os[i].s };
      for (const n of [2, 3, 5]) if (agents.size >= n) jobsWith[n].add(job);
    }
  }
  const taken = offers.filter((o) => o.taken).length;
  return {
    minutes, windowS,
    offers: offers.length, accepted: offers.filter((o) => o.ok).length, taken, takenShare: offers.length ? taken / offers.length : 0,
    agentsOffered: first.size,
    firstOfferS: { q25: quantile(firstS, 0.25), median: quantile(firstS, 0.5), q75: quantile(firstS, 0.75) },
    biggest: biggest.size >= 2 ? biggest : { size: Math.min(1, offers.length), job: null, s: null },
    jobsWithPileUp: { "2+": jobsWith[2].size, "3+": jobsWith[3].size, "5+": jobsWith[5].size },
  };
}

export function readTrace(folder) {
  const p = existsSync(join(folder, "trace.jsonl")) ? join(folder, "trace.jsonl") : folder;
  return readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

export const lineOf = (name, c) => c.error ? `${name}: ${c.error}` : `${name}: first ${c.minutes} min: ${c.offers} offers, ${c.accepted} accepted, ${c.taken} refused as taken (${(100 * c.takenShare).toFixed(0)}%); ${c.agentsOffered} agents offered, first offers at ${c.firstOfferS.q25} / ${c.firstOfferS.median} / ${c.firstOfferS.q75} s (quartiles); biggest pile-up ${c.biggest.size} (jobs with a pile-up of 2+: ${c.jobsWithPileUp["2+"]}, 3+: ${c.jobsWithPileUp["3+"]}, 5+: ${c.jobsWithPileUp["5+"]})`;

export async function main(argv = process.argv.slice(2), say = console.log) {
  const { values: v, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { minutes: { type: "string" }, window: { type: "string" }, json: { type: "boolean" } } });
  if (!positionals.length) throw new Error("usage: node evals/collision/window-cut.mjs <cohort-run-folder> [...] [--minutes 30] [--window 3] [--json]");
  const out = positionals.map((f) => ({ folder: f, ...cutWindow(readTrace(f), { minutes: Number(v.minutes ?? 30), windowS: Number(v.window ?? 3) }) }));
  if (v.json) say(JSON.stringify(out, null, 1)); else for (const c of out) say(lineOf(c.folder.split(/[\\/]/).slice(-2).join("/"), c));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
