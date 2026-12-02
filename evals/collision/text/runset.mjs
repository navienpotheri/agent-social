// What the run-reading tools share: finding a results root's runs, their condition and model label, and the command line (<root> [--out <folder>]).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { classifyRun } from "./replicate-live.mjs";
import { findRuns, group, loadTrace } from "./common.mjs";

/** Every run under `root`: { dir, label, name, condition, why, events }. */
export const loadRunSet = (root) => findRuns(root).map((e) => ({ ...e, ...classifyRun(e.dir), events: loadTrace(e.dir) }));
/** The runs grouped by model label and condition: Map(label -> Map(condition -> runs)). */
export const byLabelCondition = (runs) => { const m = group(runs, (r) => r.label); return new Map([...m].map(([l, rs]) => [l, group(rs, (r) => r.condition)])); };
export const CONDITIONS = ["together", "staggered", "messages-off", "other"];

/**
 * Runs a tool's command line: `<root> [--out <folder>]`, then writes `<name>.md` and `<name>.json` and prints the markdown.
 * `build(runs, root)` returns { md, json }.
 */
export async function cli(metaUrl, name, build) {
  if (!process.argv[1] || metaUrl !== pathToFileURL(process.argv[1]).href) return;
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
    if (!positionals.length) throw new Error("name the results root: <root>/<model-label>/.../cohort-*");
    const root = resolve(positionals[0]), r = await build(loadRunSet(root), root), out = resolve(v.out ?? root);
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, `${name}.md`), r.md); writeFileSync(join(out, `${name}.json`), JSON.stringify(r.json, null, 1) + "\n");
    console.log(r.md); console.log(`written to ${join(out, `${name}.md`)} and .json`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
export const NOT_MONEY = "Credits are mock accounting entries, not money.";
