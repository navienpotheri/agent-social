// Re-plans the rest of a session from what was measured. It reads pod/logs/session-log.jsonl (the decode speed each battery measured) and session-state.json (what is done and when the session started),
// calls gpu-plan.mjs's planning arithmetic with those speeds, and prints which of the remaining phases fit into the hours left. Models not measured yet are scaled by the median measured/predicted ratio.
//   node evals/collision/pod/replan.mjs --schedule schedule.json [--hours <total, default the session's>] [--remaining-hours <n>] [--gpu h200] [--price <usd per GPU-hour>] [--write schedule.next.json]
// --write saves a schedule of only what fits; run it with session.mjs --resume (phases already done are skipped). It changes nothing else.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ensure, dirs, loadServing, readJson, recordOf } from "./lib.mjs";
import { PHASES, fits, fmtMin, live100Gate, loadMeasured, loadMeasuredSec, phaseMinutes, speedFactorOf } from "./planning.mjs";
import { FP8_RESTART_MIN } from "./session.mjs";
import { readSchedule } from "./session.mjs";

/** The plan for what is left. Pure apart from reading the logs. */
export function replan({ schedule, hours, remainingHours, price, gpu = "h200", gpus, marginMin = 10, nowMs = Date.now(), serving = loadServing() }) {
  const logs = dirs().logs, st = readJson(join(logs, "session-state.json")), sched = readSchedule(schedule, serving);
  const measured = loadMeasured(join(logs, "session-log.jsonl")), measuredSec = loadMeasuredSec(join(logs, "session-log.jsonl")), { factor, n } = speedFactorOf(measured, { gpu });
  const total = (hours ?? st?.hours ?? 8) * 60, elapsed = st ? (nowMs - Date.parse(st.startedAt)) / 60000 : 0;
  const left = remainingHours !== undefined ? remainingHours * 60 : total - elapsed;
  const done = st?.done ?? {}, rows = [], dropped = [];
  let used = 0;
  const l1 = (label) => done[`${label}/live1`]?.info?.l1;
  const wanted = (pass2) => sched.models.flatMap((m) => m.phases.filter((p) => p !== "stop" && !done[`${m.label}/${p}`] && (pass2 ? p === "live2" : p !== "live2")).map((p) => ({ label: m.label, phase: p })));
  const entry = (label) => sched.models.find((m) => m.label === label);
  const blocked = new Map();
  for (const item of [...wanted(false), ...wanted(true)]) {
    const { label, phase } = item;
    if (phase === "live2" && l1(label) && !l1(label).crowd) { rows.push({ ...item, minutes: 0, status: "not needed (rule L1 not met)" }); continue; }
    // live100: not planned when live1 was read and the gate says no; when live1 is still to run, planned on the assumption that it will be read with offers (the session decides again after live1)
    let gate;
    if (phase === "live100") {
      gate = live100Gate(label, entry(label), l1(label) ?? { read: 3, offersOk: true }, { serving, allowFp8: sched.allowFp8 });
      if (!gate.run) { rows.push({ ...item, minutes: 0, status: `not planned: ${gate.reason}` }); continue; }
    }
    const m = phaseMinutes(label, { measured, measuredSec, speedFactor: factor, gpu, serving })[phase] + (gate?.fp8 ? FP8_RESTART_MIN : 0);
    if (blocked.has(label)) { dropped.push({ ...item, minutes: m, why: `needs ${blocked.get(label)}, which does not fit` }); continue; }
    if (fits(m, used, left, marginMin)) { used += m; rows.push({ ...item, minutes: m, status: "fits", cumulative: used }); }
    else { dropped.push({ ...item, minutes: m, why: `${fmtMin(m)} would pass the budget: ${fmtMin(used)} used of ${fmtMin(left)} left, with a ${marginMin} minute margin` }); if (phase === "download" || phase === "serve+check") blocked.set(label, phase); }
  }
  const price0 = price ?? st?.price, g = gpus ?? sched.gpus ?? st?.gpus ?? 1;
  return { elapsedMin: elapsed, leftMin: left, measured, speedFactor: factor, measuredN: n, rows, dropped, plannedMin: used, estCostUsd: price0 !== undefined ? (used / 60) * price0 * g : undefined, schedule: sched };
}

export function render(p) {
  const L = [`# Re-plan of the rest of the session`, "", `Elapsed ${fmtMin(p.elapsedMin)}; left ${fmtMin(Math.max(0, p.leftMin))}.`];
  const ms = Object.entries(p.measured);
  L.push(ms.length ? `Measured decode speeds (tokens per second for one request, from each battery): ${ms.map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ")}. Unmeasured models are scaled by x${p.speedFactor.toFixed(2)} (the median measured/predicted over ${p.measuredN}).` : "Nothing measured yet: these are gpu-plan.mjs's own assumptions.", "");
  L.push("| Model | Phase | Minutes | Status | Used so far |", "|---|---|---|---|---|");
  for (const r of p.rows) L.push(`| ${r.label} | ${r.phase} | ${Math.round(r.minutes)} | ${r.status} | ${r.cumulative ? fmtMin(r.cumulative) : "-"} |`);
  for (const d of p.dropped) L.push(`| ${d.label} | ${d.phase} | ${Math.round(d.minutes)} | DOES NOT FIT: ${d.why} | - |`);
  L.push("", `Planned: ${fmtMin(p.plannedMin)}${p.estCostUsd !== undefined ? `, about $${p.estCostUsd.toFixed(2)}` : ""}. Dropped: ${p.dropped.length}.`);
  return L.join("\n") + "\n";
}
/** A schedule of only what fits. */
export function nextSchedule(p) {
  const by = new Map();
  for (const r of p.rows.filter((x) => x.status === "fits")) (by.get(r.label) ?? by.set(r.label, []).get(r.label)).push(r.phase);
  const keep = (label) => { const e = p.schedule.models.find((m) => m.label === label); return { ...(e?.samples ? { samples: e.samples } : {}), ...(e?.agents ? { agents: e.agents } : {}), ...(e?.allowFp8 !== undefined ? { allowFp8: e.allowFp8 } : {}) }; };
  return { gpus: p.schedule.gpus, ...(p.schedule.keepWeights ? { keepWeights: true } : {}), ...(p.schedule.allowFp8 ? { allowFp8: true } : {}), models: [...by].map(([label, phases]) => ({ label, phases: PHASES.filter((x) => phases.includes(x) || x === "stop"), ...keep(label) })) };
}

export function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }) {
  const { values: v } = parseArgs({ args: argv, options: { schedule: { type: "string" }, hours: { type: "string" }, "remaining-hours": { type: "string" }, gpu: { type: "string" }, price: { type: "string" }, gpus: { type: "string" }, write: { type: "string" } } });
  if (!v.schedule) throw new Error("usage: node evals/collision/pod/replan.mjs --schedule <schedule.json> [--hours <n>] [--remaining-hours <n>] [--gpu h200] [--price <usd>] [--write <file>]");
  const p = replan({ schedule: v.schedule, hours: v.hours ? Number(v.hours) : undefined, remainingHours: v["remaining-hours"] ? Number(v["remaining-hours"]) : undefined, gpu: v.gpu ?? "h200", price: v.price ? Number(v.price) : undefined, gpus: v.gpus ? Number(v.gpus) : undefined });
  io.out(render(p));
  if (v.write) { ensure(join(v.write, "..")); writeFileSync(v.write, JSON.stringify(nextSchedule(p), null, 1) + "\n"); io.out(`wrote ${v.write}: run it with  node evals/collision/pod/session.mjs --schedule ${v.write} --hours <hours left> --price <usd> --resume`); }
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { process.exitCode = main(); } catch (e) { console.error(e.message); process.exitCode = 1; } }
