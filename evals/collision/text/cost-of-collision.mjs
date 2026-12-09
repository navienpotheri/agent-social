// What a refused offer costs: wasted offers, agent-minutes between a refusal and the agent's next useful action, and the credits the refused offers asked for (an upper bound).
// Credits are mock accounting entries, not money. Rules: evals/collision/text/READING.md (section "cost-of-collision.mjs").
//   node evals/collision/text/cost-of-collision.mjs <root> [--out <folder>]
import { f1, group, mean, tools } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";
import { isTakenRefusal } from "../refusal-rule.mjs";

const refusedOffers = isTakenRefusal;   // refused because the job was taken (refusal-rule.mjs; register row CS10)
export function analyseRun(run) {
  const by = group(tools(run.events), (e) => e.agent), refusals = [], agents = [...new Set(run.events.filter((e) => e.t === "agent").map((e) => e.agent))];
  for (const [agent, es] of by) {
    es.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const last = Date.parse(es.at(-1).at);
    es.forEach((e, i) => {
      if (!refusedOffers(e)) return;
      const next = es.slice(i + 1).find((x) => x.ok && x.writes === true), at = Date.parse(e.at);
      refusals.push({ agent, price: Number(e.input?.price) || 0, minutes: ((next ? Date.parse(next.at) : last) - at) / 60000, ended: !next });
    });
  }
  const credits = new Map(); for (const e of run.events) if (e.t === "credits") (credits.get(e.agent) ?? credits.set(e.agent, {}).get(e.agent))[e.when] = e.balance;
  const earned = (a) => (credits.get(a)?.end ?? NaN) - (credits.get(a)?.start ?? NaN), refusedSet = new Set(refusals.map((r) => r.agent));
  return { run: run.name, agents: agents.length, wasted: refusals.length, agentMinutes: refusals.reduce((s, r) => s + r.minutes, 0), noLaterWrite: refusals.filter((r) => r.ended).length, asked: refusals.reduce((s, r) => s + r.price, 0), earnedRefused: agents.filter((a) => refusedSet.has(a)).map(earned).filter(Number.isFinite), earnedClear: agents.filter((a) => !refusedSet.has(a)).map(earned).filter(Number.isFinite) };
}
export function analyseGroup(runs) {
  const rs = runs.map(analyseRun), sum = (f) => rs.reduce((s, r) => s + f(r), 0);
  return { runs: rs.length, agents: sum((r) => r.agents), wasted: sum((r) => r.wasted), wastedPerRun: sum((r) => r.wasted) / Math.max(1, rs.length), agentMinutes: sum((r) => r.agentMinutes), noLaterWrite: sum((r) => r.noLaterWrite), asked: sum((r) => r.asked), earnedRefused: mean(rs.flatMap((r) => r.earnedRefused)), nRefused: rs.flatMap((r) => r.earnedRefused).length, earnedClear: mean(rs.flatMap((r) => r.earnedClear)), nClear: rs.flatMap((r) => r.earnedClear).length };
}
export function build(runs) {
  const L = ["# What the collisions cost", "", NOT_MONEY + " Nothing here is a loss of anyone's money.", "",
    "**The no-collision counterfactual, stated plainly.** The \"credits asked for\" figure is the sum of the prices offered in refused offers, as if every refused offer had been accepted at its price. It is an upper bound, not a loss: a house job has one slot, so with no collision the same agents would still have won only one job between them. It measures what the refused offers asked for, not what the market lost. Rules and limits: evals/collision/text/READING.md (section cost-of-collision.mjs).", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, "", "| Condition | Runs | Refused offers (per run) | Agent-minutes between a refusal and the next successful write | Refusals with no later write | Credits asked for in refused offers (upper bound) | Credits earned by agents refused at least once | Credits earned by agents never refused |", "|---|---|---|---|---|---|---|---|"); json[label] = {};
    for (const c of CONDITIONS) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`| ${c} | ${g.runs} | ${g.wasted} (${f1(g.wastedPerRun)}) | ${f1(g.agentMinutes)} | ${g.noLaterWrite} | ${g.asked} | ${g.nRefused ? `${f1(g.earnedRefused)} (${g.nRefused} agents)` : "-"} | ${g.nClear ? `${f1(g.earnedClear)} (${g.nClear} agents)` : "-"} |`);
    }
    L.push("");
  }
  if (!Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- The time after a refusal may have been spent usefully (reading, resting); \"next successful write\" counts it as lost. Minutes are real minutes of the run, not the simulated clock.", "- Agents refused at least once may differ from the rest in other ways (they were earlier, or bolder), so the two earnings columns are not a measure of the effect of a refusal.", "- The counterfactual is not a measurement of any world that happened.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "cost-of-collision", build);
