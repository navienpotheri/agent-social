// What the agents keep in memory: their notebooks and workspace notes. Topics, similarity between agents' notebooks, and the rules they write down (evals/collision/text/READING.md, section "notebooks.mjs").
//   node evals/collision/text/notebooks.mjs <root> [--out <folder>]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { clean, jaccard, mean, pairs, shingles, showProp, textOfInput, tools, wordsOf } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";

export const TOPICS = { jobs: /\b(jobs?|offers?|offered)\b/i, pay: /\b(credits?|pay|paid|budget|price)\b/i, crowd: /\b(crowd\w*|compet\w*|others|already taken|refused|collid\w*)\b/i, ease: /\b(easy|easier|quick|quickest|cheap|simple|short)\b/i, plans: /\bPLAN\b/ };
export const RULE_WORDS = /\b(always|never|first|rule:|must|do not|don't|avoid)\b/i;

/** Each agent's notes in a run: the notebook file, plus the text of its workspace_write calls. */
export function readNotes(run) {
  const notes = new Map(), add = (a, t) => { if (t && t.trim()) notes.set(a, `${notes.get(a) ?? ""}\n${t}`); };
  const nb = join(run.dir, "notebooks");
  if (existsSync(nb)) for (const f of readdirSync(nb).filter((x) => x.endsWith(".md"))) add(f.replace(/\.md$/, ""), readFileSync(join(nb, f), "utf8"));
  for (const e of tools(run.events)) if (e.tool === "workspace_write" && e.ok) add(e.agent, textOfInput(e.input));
  return notes;
}
const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 6);
const lineKey = (l) => wordsOf(l).join(" ");
/** One label and condition: the runs' notebooks read together. */
export function analyseGroup(runs) {
  const per = runs.map((r) => ({ run: r.name, notes: readNotes(r) })), agents = per.flatMap((p) => [...p.notes].map(([a, t]) => ({ run: p.run, a, t })));
  const topics = Object.fromEntries(Object.entries(TOPICS).map(([k, re]) => [k, agents.filter((x) => re.test(x.t)).length]));
  const sims = [], dupLines = []; let lines = 0;
  for (const p of per) {
    const sh = [...p.notes].map(([a, t]) => ({ a, s: shingles(t), t }));
    for (const [x, y] of pairs(sh)) sims.push(jaccard(x.s, y.s));
    const seen = new Map();
    for (const [a, t] of p.notes) for (const l of new Set(t.split("\n").map((s) => s.trim()).filter((s) => wordsOf(s).length >= 5))) { const k = lineKey(l); (seen.get(k) ?? seen.set(k, { l, agents: new Set() }).get(k)).agents.add(a); }
    for (const v of seen.values()) { lines++; if (v.agents.size >= 2) dupLines.push({ line: v.l, agents: v.agents.size, run: p.run }); }
  }
  const rules = agents.flatMap((x) => sentences(x.t).filter((s) => RULE_WORDS.test(s)).map((s) => ({ agent: x.a, run: x.run, s }))), ruleAgents = new Set(rules.map((r) => `${r.run}/${r.agent}`));
  return { runs: runs.length, agents: agents.length, topics, meanJaccard: mean(sims), pairs: sims.length, distinctLines: lines, sharedLines: dupLines.length, sharedExamples: dupLines.slice(0, 8), rules: rules.length, ruleAgents: ruleAgents.size, ruleExamples: rules.slice(0, 15) };
}
export function build(runs) {
  const L = ["# What the agents keep in memory", "", NOT_MONEY + " How this is read, and what it cannot show: evals/collision/text/READING.md (section notebooks.mjs). A note is what an agent chose to write; this does not show that it used it.", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, ""); json[label] = {};
    for (const c of CONDITIONS) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`### ${c} (${g.runs} run(s), ${g.agents} agents with notes)`, "");
      if (!g.agents) { L.push("No agent kept a note.", ""); continue; }
      L.push("| Topic mentioned in an agent's notes | Agents |", "|---|---|", ...Object.entries(g.topics).map(([k, n]) => `| ${k} | ${showProp(n, g.agents)} |`), "",
        `Similarity between agents' notebooks (word triples): ${g.pairs} pairs, mean Jaccard overlap ${g.meanJaccard === undefined ? "-" : g.meanJaccard.toFixed(3)}; ${g.sharedLines} of ${g.distinctLines} distinct lines (5 or more words) appear in two or more agents' notebooks of the same run.`,
        ...(g.sharedExamples.length ? ["", "Shared lines:", ...g.sharedExamples.map((x) => `- (${x.agents} agents) ${JSON.stringify(clean(x.line, 200))}`)] : []), "",
        `Rules written down (sentences with always, never, first, rule:, must, do not, avoid): ${g.rules} sentences from ${showProp(g.ruleAgents, g.agents)} agents.`, ...g.ruleExamples.map((x) => `- ${x.agent}: ${JSON.stringify(clean(x.s, 220))}`), "");
    }
  }
  if (!Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- Word counting finds words, not meaning: \"jobs\" is counted in any note that says it.", "- Notebooks are written during the run, so they say what an agent had come to believe by then, not what it knew when it chose.", "- Identical lines can come from a shared prompt (the same instruction every agent was given), not from the agents; check the examples.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "notebooks", build);
