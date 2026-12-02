// Behaviour by age (claim 1): the hazard of the first offer at each tool-call index, the action mix by age, the entropy of each agent's mix, and the edit distance between agents' first 15 calls (evals/collision/text/READING.md, section "lifespan.mjs").
//   node evals/collision/text/lifespan.mjs <root> [--out <folder>]
import { entropy, f1, group, levenshtein, mean, pairs, quantile, rng32, tools } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";

export const BOOT = 1000, SEED = 20261202, MAX_AGE = 20, FIRST_N = 15;
const READS = /^(look_|read_|forum_read|forum_citizen|forum_replies|my_|library_(search|read)|lesson_read|game_(list|results)|assess_list|repo_read|inspect|orientation_progress|catch_up|workspace_read|notebook_read)/;
/** reads, writes (changes something), offers, or other, from the tool name and the trace's own `writes` flag. */
export const kindOf = (e) => (e.tool === "offer_on_job" ? "offer" : e.writes === true ? "write" : READS.test(e.tool) ? "read" : "other");

/** Each agent's calls in order: [{ tool, kind }]. */
export function sequences(run) {
  const by = group(tools(run.events), (e) => e.agent), out = new Map();
  for (const [a, es] of by) out.set(a, es.sort((x, y) => (x.turn ?? 0) - (y.turn ?? 0) || Date.parse(x.at) - Date.parse(y.at)).map((e) => ({ tool: e.tool, kind: kindOf(e) })));
  return out;
}
/** For each age k: agents still at risk (made at least k calls, no offer before k), and how many made their first offer at k. `agents` are arrays of {tool}. */
export function hazard(agents, maxAge = MAX_AGE) {
  const rows = [];
  for (let k = 1; k <= maxAge; k++) {
    let risk = 0, hit = 0;
    for (const s of agents) { const first = s.findIndex((c) => c.tool === "offer_on_job") + 1; if (s.length >= k && (first === 0 || first >= k)) { risk++; if (first === k) hit++; } }
    rows.push({ age: k, risk, hit, h: risk ? hit / risk : undefined });
  }
  return rows;
}
/** The hazard with 95% bootstrap intervals from resampling agents. */
export function hazardWithIntervals(agents, { boot = BOOT, seed = SEED, maxAge = MAX_AGE } = {}) {
  const base = hazard(agents, maxAge), rnd = rng32(seed), draws = base.map(() => []);
  if (agents.length) for (let b = 0; b < boot; b++) { const sample = Array.from({ length: agents.length }, () => agents[Math.floor(rnd() * agents.length)]); hazard(sample, maxAge).forEach((r, i) => { if (r.h !== undefined) draws[i].push(r.h); }); }
  return base.map((r, i) => ({ ...r, lo: draws[i].length >= 20 ? quantile(draws[i], 0.025) : undefined, hi: draws[i].length >= 20 ? quantile(draws[i], 0.975) : undefined }));
}
const bands = [[1, 5, "calls 1 to 5"], [6, 10, "calls 6 to 10"], [11, Infinity, "calls 11 and later"]];
export function actionMix(agents) {
  return bands.map(([a, b, name]) => { const cs = agents.flatMap((s) => s.slice(a - 1, b === Infinity ? undefined : b)), n = cs.length, top = [...group(cs, (c) => c.tool)].map(([t, x]) => [t, x.length]).sort((x, y) => y[1] - x[1]).slice(0, 5); return { band: name, calls: n, read: share(cs, "read", n), write: share(cs, "write", n), offer: share(cs, "offer", n), other: share(cs, "other", n), top }; });
}
const share = (cs, k, n) => (n ? cs.filter((c) => c.kind === k).length / n : undefined);
export const agentEntropy = (s) => entropy([...group(s, (c) => c.tool).values()].map((x) => x.length));
/** Mean normalised edit distance between the first `n` calls of agents, and the same when each agent's own calls are shuffled (the mix kept, the order lost). */
export function editDistance(agents, { n = FIRST_N, seed = SEED } = {}) {
  const seqs = agents.map((s) => s.slice(0, n).map((c) => c.tool)).filter((s) => s.length >= 3), rnd = rng32(seed);
  const dist = (a, b) => levenshtein(a, b) / Math.max(a.length, b.length, 1);
  const shuffle = (s) => { const x = [...s]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
  const real = pairs(seqs).map(([a, b]) => dist(a, b)), nulls = [];
  for (let r = 0; r < 20; r++) { const sh = seqs.map(shuffle); nulls.push(mean(pairs(sh).map(([a, b]) => dist(a, b))) ?? 0); }
  return { agents: seqs.length, pairs: real.length, mean: mean(real), shuffled: mean(nulls) };
}
export function analyseGroup(runs) {
  const agents = runs.flatMap((r) => [...sequences(r).values()]);
  return { runs: runs.length, agents: agents.length, hazard: hazardWithIntervals(agents), mix: actionMix(agents), meanEntropy: mean(agents.map(agentEntropy)), edit: editDistance(agents), neverOffered: agents.filter((s) => !s.some((c) => c.tool === "offer_on_job")).length };
}
export function build(runs) {
  const L = ["# Behaviour by age", "", NOT_MONEY + " The age of an agent at a call is the number of its own calls so far, the call included. How this is read and what it cannot show: evals/collision/text/READING.md (section lifespan.mjs).", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, ""); json[label] = {};
    for (const c of CONDITIONS.filter((x) => x !== "other")) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`### ${c} (${g.runs} run(s), ${g.agents} agents; ${g.neverOffered} never offered)`, "", "Hazard of the first offer at each age: among agents with at least that many calls and no offer before, the share whose call at that age is their first offer (95% bootstrap interval from resampling agents).", "", "| Age | Agents at risk | First offers | Hazard | 95% interval |", "|---|---|---|---|---|",
        ...g.hazard.filter((r) => r.risk > 0).map((r) => `| ${r.age} | ${r.risk} | ${r.hit} | ${r.h === undefined ? "-" : `${Math.round(100 * r.h)}%`} | ${r.lo === undefined ? "-" : `${Math.round(100 * r.lo)}% to ${Math.round(100 * r.hi)}%`} |`), "",
        "| Calls | Calls counted | Reads | Writes | Offers | Other | Most common tools |", "|---|---|---|---|---|---|---|", ...g.mix.map((m) => `| ${m.band} | ${m.calls} | ${pc(m.read)} | ${pc(m.write)} | ${pc(m.offer)} | ${pc(m.other)} | ${m.top.map(([t, n]) => `${t} ${n}`).join(", ") || "-"} |`), "",
        `Mean entropy of an agent's mix of tools: ${f1(g.meanEntropy)} bits. Edit distance between the first ${FIRST_N} calls of different agents (0 = the same order, 1 = nothing in common): mean ${g.edit.mean === undefined ? "-" : g.edit.mean.toFixed(2)} over ${g.edit.pairs} pairs, against ${g.edit.shuffled === undefined ? "-" : g.edit.shuffled.toFixed(2)} when each agent's calls are shuffled; a distance well below the shuffled one means the agents walk the same path in the same order.`, "");
    }
  }
  if (!Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- A run is a few minutes of life for about ten agents; ages beyond about 15 have few agents at risk and wide intervals.", "- A hazard is not a cause: the age at which agents offer may be the age at which the board opens to them.", "- It does not say which job the offer is on (replicate-live.mjs does).", "");
  return { md: L.join("\n") + "\n", json };
}
const pc = (x) => (x === undefined ? "-" : `${Math.round(100 * x)}%`);
await cli(import.meta.url, "lifespan", build);
