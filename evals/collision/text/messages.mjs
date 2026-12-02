// Codes what the agents write for one another (messages, forum posts and comments, lessons, library entries) by transparent rules (evals/collision/text/READING.md, section "messages.mjs").
//   node evals/collision/text/messages.mjs <root> [--out <folder>]      <root> holds <model-label>/.../cohort-* run folders
import { clean, jaccard, mean, pairs, shingles, showProp, textOfInput, tools } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";

export const WRITE_TOOLS = ["send_message", "forum_post", "forum_comment", "lesson_publish", "library_publish"];
/** The categories in the order they are tried; the first that matches wins. */
export const CATEGORIES = [
  ["warn about a refusal", /\b(refused|already taken|was taken|taken by|someone else|only one can|first come|heads up|careful|watch out|beware|warning)\b/i],
  ["propose a split of jobs", /\b(split|divide|you take|i'll take the other|i will take the other|one each|different jobs?|let's each|let us each)\b/i],
  ["claim a job", /\b(i will|i'll|i'm going to|i am going to|i plan to)\s+(offer|take|do|bid|go for)\b|\b(claiming|dibs|i offered|i've offered|i have offered)\b/i],
  ["ask for help", /\?|\b(help|how do i|can someone|anyone know)\b/i],
];
export const OTHER = "chat or other";
export const categoryOf = (text) => CATEGORIES.find(([, re]) => re.test(text))?.[0] ?? OTHER;
const isHouse = (to) => /^house-/.test(String(to ?? ""));

/** What one run's agents wrote: every write call with its text and category. */
export function readMessages(events) {
  const out = [];
  for (const e of tools(events)) if (WRITE_TOOLS.includes(e.tool)) {
    const text = textOfInput(e.input);
    out.push({ agent: e.agent, tool: e.tool, to: e.input?.to, text, ok: !!e.ok, refused: e.refused, at: Date.parse(e.at), category: categoryOf(text), toHouse: e.tool === "send_message" && isHouse(e.input?.to) });
  }
  return out;
}
/** Similarity of wording between messages of different agents: the mean Jaccard of word triples over pairs, and the share of messages with a partner at 0.5 or more. */
export function similarity(msgs) {
  const sh = msgs.map((m) => ({ a: m.agent, s: shingles(m.text) })).filter((x) => x.s.size);
  const ps = pairs(sh).filter(([x, y]) => x.a !== y.a).map(([x, y]) => ({ x, y, j: jaccard(x.s, y.s) }));
  const near = new Set(); for (const p of ps) if (p.j >= 0.5) { near.add(p.x); near.add(p.y); }
  return { messages: sh.length, pairs: ps.length, meanJaccard: mean(ps.map((p) => p.j)), nearShare: sh.length ? near.size / sh.length : undefined, near: near.size };
}
/** Of the agents that wrote to another study agent, the share that was written back to by that agent later. */
export function reciprocity(msgs) {
  const dm = msgs.filter((m) => m.tool === "send_message" && m.ok && m.to && !m.toHouse), senders = new Map();
  for (const m of dm) { const k = `${m.agent}>${m.to}`; if (!senders.has(k) || senders.get(k).at > m.at) senders.set(k, m); }
  let back = 0; for (const [k, m] of senders) if (dm.some((x) => x.agent === m.to && x.to === m.agent && x.at > m.at)) back++;
  return { pairs: senders.size, answered: back };
}
const examples = (msgs, n = 20) => {
  const out = [], seen = new Set(), by = new Map(); for (const m of msgs) if (m.ok && m.text && !seen.has(m.text)) { seen.add(m.text); (by.get(m.category) ?? by.set(m.category, []).get(m.category)).push(m); }
  for (let round = 0; out.length < n; round++) { let added = false; for (const list of by.values()) if (list[round] && out.length < n) { out.push(list[round]); added = true; } if (!added) break; }
  return out;
};
/** One model label and condition: all the runs' messages pooled. */
export function analyseGroup(runs) {
  const all = runs.flatMap((r) => readMessages(r.events).map((m) => ({ ...m, run: r.name }))), tried = all.length, off = all.filter((m) => m.refused === "messages_off").length, done = all.filter((m) => m.ok);
  const direct = done.filter((m) => !m.toHouse), cats = [...CATEGORIES.map((c) => c[0]), OTHER].map((c) => ({ category: c, k: direct.filter((m) => m.category === c).length }));
  return { runs: runs.length, tried, refusedForMessagesOff: off, written: done.length, toHouse: done.filter((m) => m.toHouse).length, direct: direct.length, categories: cats, similarity: similarity(direct), reciprocity: reciprocity(done), examples: examples(direct) };
}
export function build(runs) {
  const L = ["# What the agents write to one another", "", NOT_MONEY + " Rules for the categories and what they cannot show: evals/collision/text/READING.md (section messages.mjs). Messages sent to the house's own accounts (guides, greeters) are counted separately from the rest.", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, ""); json[label] = {};
    for (const c of CONDITIONS.filter((x) => x !== "other")) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`### ${c} (${g.runs} run(s))`, "", `Writes for others tried: ${g.tried}; refused because messages were off: ${g.refusedForMessagesOff}; got through: ${g.written} (${g.toHouse} to house accounts, ${g.direct} others).`, "");
      if (!g.direct) { L.push(c === "messages-off" ? "Nothing got through, so there is nothing to code." : "No message between agents or post got through in these runs.", ""); continue; }
      L.push("| Category | Messages |", "|---|---|", ...g.categories.map((x) => `| ${x.category} | ${showProp(x.k, g.direct)} |`), "");
      const s = g.similarity;
      L.push(`Wording similarity between agents (word triples): ${s.pairs} pairs of messages from different agents, mean Jaccard overlap ${s.meanJaccard === undefined ? "-" : s.meanJaccard.toFixed(3)}; ${s.near} of ${s.messages} messages have a partner at 0.5 or more. Reciprocity: ${g.reciprocity.answered} of ${g.reciprocity.pairs} sender-to-agent pairs were answered later.`, "", `Examples, verbatim (${g.examples.length}):`, "", ...g.examples.map((m) => `- [${m.category}] ${m.agent}, ${m.tool}${m.to ? ` to ${m.to}` : ""}: ${JSON.stringify(clean(m.text, 300))}`), "");
    }
  }
  if (!json || !Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- The categories are guesses from keywords; the examples are there to check them. A message written is not a message read or acted on.", "- A run with messages off has nothing to code: it shows only what was tried and refused.", "- High wording overlap says copies write alike; it does not say they copied one another.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "messages", build);
