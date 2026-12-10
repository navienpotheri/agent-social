// What the agents say they expect: the calibration of their EXPECT lines, and who mentioned competition before they were first refused (evals/collision/text/READING.md, section "signals.mjs").
//   node evals/collision/text/signals.mjs <root> [--out <folder>]
import { clean, group, mean, showProp, textOfInput, tools } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";
import { isTakenRefusal } from "../refusal-rule.mjs";

export const COMPETITION = /\b(crowd\w*|compet\w*|others?|other agents|taken|first[- ]come|race|collid\w*|contention|beaten|snapped)\b/i;
const LINE = /^\s*(EXPECT|BELIEF|PLAN)\b/i;
/** Each agent's EXPECT / BELIEF / PLAN lines with the time they were written (from notebook and workspace writes in the trace). */
export function readLines(events) {
  const out = [];
  for (const e of tools(events)) if ((e.tool === "notebook_write" || e.tool === "workspace_write") && e.ok) for (const l of textOfInput(e.input).split(/\n|(?=\b(?:PLAN|EXPECT|BELIEF|RULE)\b)/)) if (LINE.test(l)) out.push({ agent: e.agent, at: Date.parse(e.at), kind: LINE.exec(l)[1].toUpperCase(), text: l.trim() });
  return out;
}
export function analyseRun(run) {
  const lines = readLines(run.events), refusedAt = new Map();
  for (const e of tools(run.events)) if (isTakenRefusal(e) && !refusedAt.has(e.agent)) refusedAt.set(e.agent, Date.parse(e.at));
  const agents = [...new Set(run.events.filter((e) => e.t === "agent").map((e) => e.agent))];
  const comp = (a, before) => lines.filter((l) => l.agent === a && l.kind !== "PLAN" && COMPETITION.test(l.text) && (before === undefined || l.at < before));
  const refused = agents.filter((a) => refusedAt.has(a)), never = agents.filter((a) => !refusedAt.has(a));
  const warned = refused.filter((a) => comp(a, refusedAt.get(a)).length), sc = run.events.filter((e) => e.t === "signal" && e.kind === "predictions" && e.n && e.n.p !== undefined);
  return { run: run.name, agents: agents.length, refusedAgents: refused.length, mentionedCompetitionBeforeRefusal: warned.length, neverRefused: never.length, neverRefusedMentioned: never.filter((a) => comp(a).length).length, examples: refused.flatMap((a) => comp(a, refusedAt.get(a)).slice(0, 1)).map((l) => ({ agent: l.agent, text: l.text })), scored: sc.map((e) => ({ p: e.n.p / 1000, hit: e.n.hit ? 1 : 0 })), lines: lines.length };
}
export function analyseGroup(runs) {
  const rs = runs.map(analyseRun), sc = rs.flatMap((r) => r.scored), sum = (f) => rs.reduce((s, r) => s + f(r), 0);
  return { runs: rs.length, lines: sum((r) => r.lines), scored: sc.length, hit: sc.filter((s) => s.hit).length, meanP: mean(sc.map((s) => s.p)), brier: mean(sc.map((s) => (s.p - s.hit) ** 2)), refusedAgents: sum((r) => r.refusedAgents), mentionedBefore: sum((r) => r.mentionedCompetitionBeforeRefusal), neverRefused: sum((r) => r.neverRefused), neverRefusedMentioned: sum((r) => r.neverRefusedMentioned), examples: rs.flatMap((r) => r.examples).slice(0, 8) };
}
export function build(runs) {
  const L = ["# What the agents say they expect", "", NOT_MONEY + " How this is read and what it cannot show: evals/collision/text/READING.md (section signals.mjs). A line is what an agent chose to write when prompted; it is not shown to be the reason for an action.", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, ""); json[label] = {};
    for (const c of CONDITIONS) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`### ${c} (${g.runs} run(s))`, "", `EXPECT / BELIEF / PLAN lines found in the trace: ${g.lines}.`, g.scored ? `Calibration of EXPECT: ${g.scored} scored; the expected outcome happened in ${showProp(g.hit, g.scored)}; mean stated probability ${(100 * g.meanP).toFixed(0)}%; Brier score ${g.brier.toFixed(3)} (0 is perfect, 0.25 is a coin flip at 50%).` : "No EXPECT line was scored in these runs.", `Agents whose EXPECT or BELIEF lines mention competition in a line written **before** their first refused offer: ${showProp(g.mentionedBefore, g.refusedAgents)} of the agents that were refused. Agents never refused that mention it anywhere: ${showProp(g.neverRefusedMentioned, g.neverRefused)}.`, ...(g.examples.length ? ["", "Lines that mention competition before a refusal:", ...g.examples.map((x) => `- ${x.agent}: ${JSON.stringify(clean(x.text, 200))}`)] : []), "");
    }
  }
  if (!Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- A keyword (crowd, others, taken) is not a thought; \"others\" appears in sentences that have nothing to do with competition.", "- \"Before the first refusal\" is read from the order of the agent's own calls in the trace; notebook files carry no times and are not used here.", "- A calibrated EXPECT says nothing about why an agent chose the job it chose.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "signals", build);
