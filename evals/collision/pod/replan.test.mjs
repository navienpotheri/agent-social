// replan.mjs: the remaining schedule is re-planned from the speeds the session measured; gpu-plan.mjs's old results do not change.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_OPTIONS, loadFacts, plan, render as renderPlan, timeline } from "../gpu-plan.mjs";
import { nextSchedule, render, replan } from "./replan.mjs";
import { phaseMinutes } from "./planning.mjs";
import { sandbox } from "./test/helpers.mjs";

const NOW = Date.parse("2026-12-03T10:00:00Z");
function setup({ elapsedMin = 60, measuredFactor, remaining } = {}) {
  const sb = sandbox(); mkdirSync(sb.POD_LOGS, { recursive: true });
  const at = (m) => new Date(NOW - (elapsedMin - m) * 60_000).toISOString();
  writeFileSync(join(sb.POD_LOGS, "session-state.json"), JSON.stringify({ startedAt: at(0), hours: 8, price: 4.5, gpus: 1, done: { "gpt-oss-20b/download": { at: at(2) }, "gpt-oss-20b/serve+check": { at: at(10) }, "gpt-oss-20b/battery": { at: at(50) } } }));
  const lines = [];
  if (measuredFactor) lines.push(JSON.stringify({ at: at(50), event: "phase-end", label: "gpt-oss-20b", phase: "battery", decode: { tpsPerRequest: phaseMinutes("gpt-oss-20b").tpsSeq * measuredFactor } }));
  writeFileSync(join(sb.POD_LOGS, "session-log.jsonl"), lines.join("\n") + (lines.length ? "\n" : ""));
  const sched = join(sb.root, "schedule.json");
  writeFileSync(sched, JSON.stringify({ gpus: 1, models: ["gpt-oss-20b", "qwen3-6-27b", "gemma-4-31b", "olmo-3-7b"] }));
  return { sb, sched };
}

test("a slow measurement lengthens what is planned and drops what no longer fits; the remaining hours are the budget minus the elapsed time", () => {
  let { sched } = setup({ measuredFactor: undefined });
  const base = replan({ schedule: sched, nowMs: NOW });
  ({ sched } = setup({ measuredFactor: 0.2 }));
  const slow = replan({ schedule: sched, nowMs: NOW });
  assert.ok(Math.abs(base.leftMin - 420) < 1e-6, "8 h less 60 min elapsed");
  assert.equal(base.measuredN, 0); assert.equal(slow.measuredN, 1); assert.ok(Math.abs(slow.speedFactor - 0.2) < 1e-9);
  assert.ok(slow.plannedMin + 1e-9 >= base.plannedMin || slow.dropped.length > base.dropped.length, "slower speeds cost more minutes or drop phases");
  const q = (p, label, phase) => (p.rows.find((r) => r.label === label && r.phase === phase) ?? p.dropped.find((r) => r.label === label && r.phase === phase)).minutes;
  assert.ok(q(slow, "qwen3-6-27b", "battery") > 3 * q(base, "qwen3-6-27b", "battery"), "an unmeasured model is scaled by the measured factor");
  assert.ok(!slow.rows.some((r) => r.label === "gpt-oss-20b" && ["download", "serve+check", "battery"].includes(r.phase)), "finished phases are not planned again");
  assert.match(render(slow), /Measured decode speeds .*gpt-oss-20b/);
});

test("with little time left only the phases that fit are kept; a model whose download does not fit loses its later phases; --write gives a schedule of what fits", () => {
  const { sched } = setup({ measuredFactor: 0.5 });
  const p = replan({ schedule: sched, remainingHours: 0.6, nowMs: NOW });
  assert.ok(p.plannedMin <= 0.6 * 60 - 10 + 1e-9, "never past the budget minus the margin");
  assert.ok(p.dropped.length > 0);
  for (const d of p.dropped) assert.ok(d.why.length > 10);
  const next = nextSchedule(p);
  for (const m of next.models) assert.ok(m.phases.includes("stop"));
  const kept = new Set(p.rows.filter((r) => r.status === "fits").map((r) => `${r.label}/${r.phase}`));
  for (const m of next.models) for (const ph of m.phases) assert.ok(ph === "stop" || kept.has(`${m.label}/${ph}`));
  const none = replan({ schedule: sched, remainingHours: 0.1, nowMs: NOW });
  assert.equal(none.rows.filter((r) => r.status === "fits").length, 0, "6 minutes left minus a 10 minute margin: nothing starts");
});

test("rule L1 is respected: live2 is not planned for a model whose live1 showed no crowd", () => {
  const { sb, sched } = setup({ measuredFactor: 1 });
  const st = JSON.parse(readFileSync(join(sb.POD_LOGS, "session-state.json"), "utf8"));
  st.done["gpt-oss-20b/live1"] = { at: new Date(NOW).toISOString(), info: { l1: { crowd: false, reason: "no crowd" } } };
  writeFileSync(join(sb.POD_LOGS, "session-state.json"), JSON.stringify(st));
  const p = replan({ schedule: sched, nowMs: NOW });
  assert.match(p.rows.find((r) => r.label === "gpt-oss-20b" && r.phase === "live2").status, /not needed/);
});

test("gpu-plan.mjs: the new measured option is additive: without it every number is as before, with it the speed is the measured one", () => {
  const facts = loadFacts(), a = plan(facts, { ...DEFAULT_OPTIONS }), b = plan(facts, { ...DEFAULT_OPTIONS, measured: {} });
  assert.deepEqual(JSON.parse(JSON.stringify(a.rows)), JSON.parse(JSON.stringify(b.rows)));
  assert.equal(renderPlan(a, { hours: 8 }), renderPlan(b, { hours: 8 }));
  const m = plan(facts.filter((f) => f.label === "gpt-oss-20b"), { ...DEFAULT_OPTIONS, measured: { "gpt-oss-20b": 33 } }).rows[0];
  assert.ok(Math.abs(m.t.tpsSeq - 33) < 1e-6, "one request at 8 at once runs at the measured speed");
  assert.ok(typeof timeline === "function");
});
