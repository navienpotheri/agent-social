// Test of report-text.mjs: it runs every tool that applies to a root, says which it did not run and why, and writes one text-report.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAll, renderReport, writeAll } from "./report-text.mjs";
import { agentList, makeRun, marketCalls, staggered, tmp, together } from "./testkit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
function root() {
  const r = tmp("asp-rt-");
  for (const [n, st, crowd] of [["cohort-1", together(), 6], ["cohort-2", together(), 5], ["cohort-3", staggered(), 0]]) { const d = join(r, "m", n); mkdirSync(d, { recursive: true }); makeRun(d, { agents: agentList(10), calls: marketCalls({ crowd }), study: st, notebooks: { "agent-01": "PLAN: take the job" } }); }
  mkdirSync(join(r, "m2")); writeFileSync(join(r, "m2", "samples.jsonl"), JSON.stringify({ arm: "as-seen", offered: true, job: "x", calls: ["offer_on_job"], stop: "tool_use" }) + "\n");
  return r;
}
test("every applicable tool runs; the probes that need a served model are listed as not run, and a folder of theirs is included", async () => {
  const r = root(), all = await buildAll(r);
  assert.deepEqual(all.sections.map((s) => s.id), ["replication-live", "messages", "notebooks", "lifespan", "posted-jobs", "signals", "cost-of-collision", "tool-failures"]);
  assert.deepEqual(all.skipped.map((s) => s.id), ["anticipation", "cross-predict"]);
  mkdirSync(join(r, "qwen-anticipation")); writeFileSync(join(r, "qwen-anticipation", "anticipation.md"), "# The belief probe: qwen\n\nBEL1 SUPPORTED\n");
  const again = await buildAll(r);
  assert.ok(again.sections.some((s) => s.id.startsWith("anticipation:")));
  assert.deepEqual(again.skipped.map((s) => s.id), ["cross-predict"]);
  const md = renderReport(r, again);
  assert.match(md, /## Not run/);
  assert.match(md, /BEL1 SUPPORTED/);
  assert.match(md, /not money/);
  assert.match(md, /no outside security review/);
});
test("a root with nothing in it: every tool is listed as not run, none fails", async () => {
  const all = await buildAll(tmp("asp-rt-empty-"));
  assert.equal(all.sections.length, 0);
  assert.ok(all.skipped.length >= 8);
});
test("the command line writes text-report.md and each tool's own files", () => {
  const r = root(), out = join(r, "out"), p = spawnSync(process.execPath, [join(here, "report-text.mjs"), r, "--out", out], { encoding: "utf8" });
  assert.equal(p.status, 0, p.stderr);
  for (const f of ["text-report.md", "text-report.json", "replication-live.md", "replication-live.json", "messages.md", "tool-failures.md", "lifespan.json"]) assert.ok(existsSync(join(out, f)), f);
  assert.match(readFileSync(join(out, "text-report.md"), "utf8"), /^# Text-only analysis of the open-model study/);
  assert.doesNotMatch(p.stdout + readFileSync(join(out, "text-report.md"), "utf8"), /sk-ant|api[_-]?key/i);
});
test("writeAll is repeatable", async () => { const r = root(), out = join(r, "o2"); await writeAll(r, out); await writeAll(r, out); assert.ok(existsSync(join(out, "text-report.md"))); });
