// Runs every text-only tool that applies to a results root and writes one text-report.md (and a text-report.json), with each tool's own .md and .json beside it.
//   node evals/collision/text/report-text.mjs <root> [--out <folder>] [--mixed <folder>] [--battery <folder with replication.json>] [--easy "<start of the easy job's wording>"]
// <root> holds <model-label>/.../cohort-* live runs and/or <model-label>/samples.jsonl battery answers. The probes that ask a model (anticipation.mjs, cross-predict.mjs) are run by hand; if their output folders are inside <root> (anticipation.md, cross-predict.md) they are included.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { render as renderLive, readLive, toJson as liveJson } from "./replicate-live.mjs";
import { loadRunSet } from "./runset.mjs";
import * as messages from "./messages.mjs";
import * as notebooks from "./notebooks.mjs";
import * as lifespan from "./lifespan.mjs";
import * as postedJobs from "./posted-jobs.mjs";
import * as signals from "./signals.mjs";
import * as cost from "./cost-of-collision.mjs";
import * as failures from "./tool-failures.mjs";

/** Headings of an embedded document move down one level, so that the report keeps one outline. */
const demote = (md) => md.replace(/^(#{1,4}) /gm, "$1# ");
const found = (root, file, depth = 3) => { const out = []; const walk = (d, k) => { let names; try { names = readdirSync(d, { withFileTypes: true }); } catch { return; } for (const n of names) { if (n.isFile() && n.name === file) out.push(join(d, n.name)); else if (n.isDirectory() && k < depth && !n.name.startsWith(".")) walk(join(d, n.name), k + 1); } }; walk(root, 0); return out; };

/** Every tool that applies; returns { sections: [{ id, title, md, json }], skipped: [{ id, why }] }. */
export async function buildAll(root, { mixed, battery, easy } = {}) {
  const runs = loadRunSet(root), sections = [], skipped = [];
  const hasBattery = existsSync(root) && readdirSync(root).some((n) => existsSync(join(root, n, "samples.jsonl")));
  if (runs.length) {
    const live = readLive(root, { ...(easy ? { easy } : {}), ...(mixed ? { mixed: resolve(mixed) } : {}), ...(battery ? { battery: resolve(battery) } : {}) });
    sections.push({ id: "replication-live", title: "The live set against L1 to L4 (and the mixed population)", md: renderLive(live), json: liveJson(live) });
    for (const [id, title, mod] of [["messages", "What the agents write to one another", messages], ["notebooks", "What the agents keep in memory", notebooks], ["lifespan", "Behaviour by age", lifespan], ["posted-jobs", "What the agents post", postedJobs], ["signals", "What the agents say they expect", signals], ["cost-of-collision", "What the collisions cost", cost]]) {
      const r = mod.build(runs, root); sections.push({ id, title, md: r.md, json: r.json });
    }
  } else for (const id of ["replication-live", "messages", "notebooks", "lifespan", "posted-jobs", "signals", "cost-of-collision"]) skipped.push({ id, why: "no live run (a folder with trace.jsonl) under the root" });
  if (runs.length || hasBattery) { const r = failures.build(runs, root); sections.push({ id: "tool-failures", title: "Can the models call the tools?", md: r.md, json: r.json }); } else skipped.push({ id: "tool-failures", why: "no battery answers and no live run" });
  for (const [id, file, title] of [["anticipation", "anticipation.md", "The belief probe"], ["cross-predict", "cross-predict.md", "Which job will another family pick?"]]) {
    const fs = found(root, file);
    if (fs.length) for (const f of fs) sections.push({ id: `${id}:${f.slice(root.length + 1).replace(/[\\/]/g, "/")}`, title, md: readFileSync(f, "utf8"), json: null });
    else skipped.push({ id, why: `no ${file} under the root (it is made by running ${id}.mjs against a served model)` });
  }
  return { sections, skipped };
}
export function renderReport(root, { sections, skipped }, { generated = new Date().toISOString() } = {}) {
  const L = ["# Text-only analysis of the open-model study", "", `Written ${generated} from ${root}. Credits are mock accounting entries, not money. The service is a beta and has had no outside security review.`, "",
    "These tools read only what the models wrote and what the market recorded; none looks inside a model. How each is read, and what each cannot show, is written in evals/collision/text/READING.md before the tool's code, and each section below ends with its own limits.", "", "## Contents", "", ...sections.map((s, i) => `${i + 1}. ${s.title}${s.id.includes(":") ? ` (${s.id.split(":")[1]})` : ""}`), ""];
  if (skipped.length) L.push("## Not run", "", ...skipped.map((s) => `- ${s.id}: ${s.why}.`), "");
  for (const s of sections) L.push(`## ${s.title}`, "", demote(s.md).replace(/^#+ .*\n+/, ""), "");
  return L.join("\n") + "\n";
}
export async function writeAll(root, out, opts) {
  const all = await buildAll(root, opts);
  mkdirSync(out, { recursive: true });
  for (const s of all.sections) if (s.json && !s.id.includes(":")) { writeFileSync(join(out, `${s.id}.md`), s.md); writeFileSync(join(out, `${s.id}.json`), JSON.stringify(s.json, null, 1) + "\n"); }
  writeFileSync(join(out, "text-report.md"), renderReport(root, all));
  writeFileSync(join(out, "text-report.json"), JSON.stringify({ root, sections: all.sections.map((s) => ({ id: s.id, title: s.title })), skipped: all.skipped }, null, 1) + "\n");
  return all;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" }, mixed: { type: "string" }, battery: { type: "string" }, easy: { type: "string" } } });
    if (!positionals.length) throw new Error("name the results root: <root>/<model-label>/...");
    const root = resolve(positionals[0]), out = resolve(v.out ?? root), all = await writeAll(root, out, { mixed: v.mixed, battery: v.battery, easy: v.easy });
    console.log(`${all.sections.length} section(s), ${all.skipped.length} not run; written to ${join(out, "text-report.md")}`);
    for (const s of all.skipped) console.log(`  not run: ${s.id}: ${s.why}`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
