// The planning arithmetic of the session, shared by session.mjs (the budget guard) and replan.mjs. It does not copy gpu-plan.mjs: it calls its plan() with the measured speeds.
import { DEFAULT_OPTIONS, loadFacts, plan } from "../gpu-plan.mjs";
import { loadServing, readJsonl, recordOf } from "./lib.mjs";

/** The phases in the order they run. `stop` is last and always runs. */
export const PHASES = ["download", "serve+check", "battery", "live1", "live2", "stop"];
/** What a phase needs to have finished first. */
export const NEEDS = { "serve+check": "download", battery: "serve+check", live1: "serve+check", live2: "live1", stop: undefined, download: undefined };
const STOP_MIN = 0.5;
let factsCache;
const factOf = (label) => (factsCache ??= Object.fromEntries(loadFacts().map((m) => [m.label, m])))[label];

/** The latest measured speed (tokens per second for one request, from the battery) of each label, from session-log.jsonl events. */
export function loadMeasured(logFile) {
  const out = {};
  for (const e of readJsonl(logFile)) if (e.event === "phase-end" && e.phase === "battery" && e.decode?.tpsPerRequest > 0) out[e.label] = e.decode.tpsPerRequest;
  return out;
}

/**
 * Minutes for each phase of one label: gpu-plan.mjs's timeline (download from serving.json's neededGB, so that a model whose repo holds a second copy is not counted twice), scaled to a measured speed when there is one.
 * `speedFactor` stands for the models not yet measured: the median of measured/predicted over the models that were.
 */
export function phaseMinutes(label, { measured = {}, speedFactor = 1, gpu = "h200", serving = loadServing() } = {}) {
  const rec = recordOf(label, serving), f = factOf(label), net = DEFAULT_OPTIONS.netMBps;
  const dl = (rec.download.neededGB * 1000) / net / 60;
  const fallback = { download: dl, "serve+check": 12 * Math.min(rec.parsers.length, 2), battery: 60, live1: 45, live2: 90, stop: STOP_MIN, source: "fixed guess (gpu-plan.mjs cannot plan this model)" };
  if (!f) return fallback;
  const base = plan([f], { ...DEFAULT_OPTIONS, gpu });
  const row = base.rows[0];
  if (!row) return fallback;
  let t = row.t, source = "gpu-plan.mjs arithmetic";
  const m = measured[label] ?? (speedFactor !== 1 ? row.t.tpsSeq * speedFactor : undefined);
  if (m) { t = plan([f], { ...DEFAULT_OPTIONS, gpu, measured: { [label]: m } }).rows[0].t; source = measured[label] ? "measured speed" : `gpu-plan.mjs scaled by the speed factor ${speedFactor.toFixed(2)}`; }
  return { download: dl, "serve+check": (t.start + t.check) * Math.min(rec.parsers.length, 2), battery: t.battery, live1: t.live1, live2: t.live2, stop: STOP_MIN, tpsSeq: t.tpsSeq, source };
}

/** measured/predicted for each measured label, and their median (1 when nothing was measured). */
export function speedFactorOf(measured, { gpu = "h200" } = {}) {
  const ratios = [];
  for (const [label, tps] of Object.entries(measured)) { const f = factOf(label); if (!f) continue; const row = plan([f], { ...DEFAULT_OPTIONS, gpu }).rows[0]; if (row?.t.tpsSeq > 0) ratios.push(tps / row.t.tpsSeq); }
  if (!ratios.length) return { factor: 1, n: 0, ratios };
  const s = [...ratios].sort((a, b) => a - b), mid = s.length >> 1;
  return { factor: s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2, n: s.length, ratios };
}

/** The budget guard: does a phase of `plannedMin` minutes, started after `elapsedMin`, finish at least `marginMin` before the end of `totalMin`? */
export const fits = (plannedMin, elapsedMin, totalMin, marginMin = 10) => elapsedMin + plannedMin <= totalMin - marginMin;
export const fmtMin = (m) => (m >= 90 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m)} min`);
