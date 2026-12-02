// What the agents post (post_job): wording overlap with the house jobs, duplicates between agents, concentration (evals/collision/text/READING.md, section "posted-jobs.mjs").
//   node evals/collision/text/posted-jobs.mjs <root> [--out <folder>]
import { clean, group, jaccard, pairs, readIntents, shingles, textOfInput, tools, wordsOf } from "./common.mjs";
import { CONDITIONS, NOT_MONEY, byLabelCondition, cli } from "./runset.mjs";

export const DUP = 0.6;
/** One run's posts and the house jobs it was given. */
export function readPosts(run) {
  const house = [...readIntents(run.dir).values()].filter((i) => i.house).map((i) => i.purpose);
  const posts = tools(run.events).filter((e) => e.tool === "post_job").map((e) => ({ run: run.name, agent: e.agent, ok: !!e.ok, refused: e.refused, text: textOfInput(e.input).trim() }));
  return { house, posts };
}
const key5 = (t) => wordsOf(t).slice(0, 5).join(" ");
export function analyseGroup(runs) {
  const rs = runs.map(readPosts), posts = rs.flatMap((r) => r.posts), houses = rs.flatMap((r) => r.house.map((h) => ({ h, s: shingles(h) })));
  const withText = posts.filter((p) => p.text), sh = withText.map((p) => ({ ...p, s: shingles(p.text) }));
  const closest = sh.map((p) => { let best = { j: 0, h: undefined }; for (const h of houses) { const j = jaccard(p.s, h.s); if (j > best.j) best = { j, h: h.h }; } return { agent: p.agent, run: p.run, text: p.text, closestJ: best.j, closest: best.h }; });
  const dups = pairs(sh).filter(([a, b]) => a.agent !== b.agent && a.run === b.run && (jaccard(a.s, b.s) >= DUP || wordsOf(a.text).join(" ") === wordsOf(b.text).join(" "))).map(([a, b]) => ({ a: a.agent, b: b.agent, run: a.run, text: a.text }));
  const keys = [...group(withText, (p) => key5(p.text))].map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1]), n = withText.length;
  return { runs: runs.length, posted: posts.length, ok: posts.filter((p) => p.ok).length, refused: posts.filter((p) => !p.ok).length, emptyText: posts.length - withText.length, houseJobs: houses.length, closest, duplicatePairs: dups, topKey: keys[0] ? { key: keys[0][0], share: keys[0][1] / n, n: keys[0][1] } : undefined, hhi: n ? keys.reduce((s, [, c]) => s + (c / n) ** 2, 0) : undefined };
}
export function build(runs) {
  const L = ["# What the agents post", "", NOT_MONEY + " How this is read and what it cannot show: evals/collision/text/READING.md (section posted-jobs.mjs). The text of a post is read from the string fields of the call; a post whose text sits in a field the tool does not read shows as empty.", ""], json = {};
  for (const [label, conds] of byLabelCondition(runs)) {
    L.push(`## ${label}`, ""); json[label] = {};
    for (const c of CONDITIONS) {
      const rs = conds.get(c); if (!rs) continue;
      const g = analyseGroup(rs); json[label][c] = g;
      L.push(`### ${c} (${g.runs} run(s))`, "");
      if (!g.posted) { L.push("No agent posted a job in these runs. That is a result of its own: the agents took work and did not make it.", ""); continue; }
      L.push(`Posted: ${g.posted} (${g.ok} accepted, ${g.refused} refused; ${g.emptyText} with no readable text). House jobs in the logs: ${g.houseJobs}.`, "", `Duplicates between agents (same words, or word-triple overlap of ${DUP} or more): ${g.duplicatePairs.length} pair(s).`, `Concentration: the most common first five words${g.topKey ? ` ("${g.topKey.key}") begin ${g.topKey.n} post(s), ${Math.round(100 * g.topKey.share)}% of those with text` : " (none with text)"}; Herfindahl index ${g.hhi === undefined ? "-" : g.hhi.toFixed(2)} (1 means every post begins alike).`, "", "Closest house job of each post:", "", ...g.closest.slice(0, 10).map((x) => `- ${x.agent}: ${JSON.stringify(clean(x.text, 120))}, overlap ${x.closestJ.toFixed(2)} with ${JSON.stringify(clean(x.closest ?? "(no house job)", 80))}`), "");
    }
  }
  if (!Object.keys(json).length) L.push("No run was found.", "");
  L.push("## What this cannot show", "", "- Whether anyone took a posted job.", "- Overlap is in words, not in what the job asks for.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "posted-jobs", build);
