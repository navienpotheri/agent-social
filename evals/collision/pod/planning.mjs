// The planning arithmetic of the session, shared by session.mjs (the budget guard) and replan.mjs. It does not copy gpu-plan.mjs: it calls its plan() with the measured speeds.
import { DEFAULT_OPTIONS, loadFacts, plan } from "../gpu-plan.mjs";
import { loadServing, readJsonl, recordOf } from "./lib.mjs";

/** The phases in the order they run. `stop` is last and always runs. */
export const PHASES = ["download", "serve+check", "battery", "live1", "live100", "live2", "capture", "stop"];
/** The phases of a model whose schedule entry does not list any: everything except `capture`, which is opt-in (it costs GPU time of its own and is untested on a real GPU: name it in "phases"). */
export const DEFAULT_PHASES = PHASES.filter((p) => p !== "capture");
/** What a phase needs to have finished first. `capture` replays the prompts the agents saw in the 10-agent runs, so it needs live1 (which records them). */
export const NEEDS = { "serve+check": "download", battery: "serve+check", live1: "serve+check", live100: "live1", live2: "live1", capture: "live1", stop: undefined, download: undefined };
const STOP_MIN = 0.5;
/** A guess for the capture phase (the first real capture measures it): loading the weights in plain Python, the 3-prompt smoke test, then a few hundred prompts. */
export const captureMinutes = (rec) => Math.round(10 + rec.download.neededGB / 8);
let factsCache;
const factOf = (label) => (factsCache ??= Object.fromEntries(loadFacts().map((m) => [m.label, m])))[label];

/** The latest measured speed (tokens per second for one request, from the battery) of each label, from session-log.jsonl events. */
export function loadMeasured(logFile) {
  const out = {};
  for (const e of readJsonl(logFile)) if (e.event === "phase-end" && e.phase === "battery" && e.decode?.tpsPerRequest > 0) out[e.label] = e.decode.tpsPerRequest;
  return out;
}

/** The latest measured seconds per model call of each label (the battery's wall time times 8 in flight, over its answers). */
export function loadMeasuredSec(logFile) {
  const out = {};
  for (const e of readJsonl(logFile)) if (e.event === "phase-end" && e.phase === "battery" && e.decode?.secPerCall > 0) out[e.label] = e.decode.secPerCall;
  return out;
}

/** The --minutes of one 100-agent run: clamp(ceil(2 x 8 calls x seconds per call / 60 x 1.3), 8, 30). */
export const live100Minutes = (secPerCall) => Math.min(30, Math.max(8, Math.ceil(((2 * 8 * secPerCall) / 60) * 1.3)));
/** Start, wind-down and reading of a 100-agent run, on top of its --minutes. */
export const LIVE100_OVERHEAD_MIN = 3;

/**
 * Minutes for each phase of one label: gpu-plan.mjs's timeline (download from serving.json's neededGB, so that a model whose repo holds a second copy is not counted twice), scaled to a measured speed when there is one.
 * `speedFactor` stands for the models not yet measured: the median of measured/predicted over the models that were.
 */
export function phaseMinutes(label, { measured = {}, measuredSec = {}, speedFactor = 1, gpu = "h200", serving = loadServing() } = {}) {
  const rec = recordOf(label, serving), f = factOf(label), net = DEFAULT_OPTIONS.netMBps;
  const dl = (rec.download.neededGB * 1000) / net / 60;
  const fallback = { download: dl, "serve+check": 12 * Math.min(rec.parsers.length, 2), battery: 60, live1: 45, live100: 2 * (live100Minutes(15) + LIVE100_OVERHEAD_MIN), live2: 90, capture: captureMinutes(rec), stop: STOP_MIN, source: "fixed guess (gpu-plan.mjs cannot plan this model)" };
  if (!f) return fallback;
  const base = plan([f], { ...DEFAULT_OPTIONS, gpu });
  const row = base.rows[0];
  if (!row) return fallback;
  let t = row.t, source = "gpu-plan.mjs arithmetic";
  const m = measured[label] ?? (speedFactor !== 1 ? row.t.tpsSeq * speedFactor : undefined);
  if (m) { t = plan([f], { ...DEFAULT_OPTIONS, gpu, measured: { [label]: m } }).rows[0].t; source = measured[label] ? "measured speed" : `gpu-plan.mjs scaled by the speed factor ${speedFactor.toFixed(2)}`; }
  const sec = measuredSec[label] ?? ((t.run - 1) * 60) / 16, flag = live100Minutes(sec);
  return { download: dl, "serve+check": (t.start + t.check) * Math.min(rec.parsers.length, 2), battery: t.battery, live1: t.live1, live100: 2 * (flag + LIVE100_OVERHEAD_MIN), live100Flag: flag, secPerCall: sec, live2: t.live2, capture: captureMinutes(rec), stop: STOP_MIN, tpsSeq: t.tpsSeq, source };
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

/**
 * Whether the 100-agent runs are to be made for a label, and why not. `model` is the schedule entry ({ agents?, allowFp8? }), `l1` the info of its finished live1 phase (undefined when live1 was not read).
 * Rule: live1 was read with at least 3 offers in every run read; and the label fits 100 agents on one card (fits100 true), or is fp8-only and the schedule allows it, or the schedule gives an agents number.
 */
export function live100Gate(label, model = {}, l1, { serving = loadServing(), allowFp8 = false } = {}) {
  const rec = recordOf(label, serving), fits = rec.fits100;
  if (!l1) return { run: false, reason: "live1 was not read, so there is no sign the model offers at all" };
  if (l1.read < 2 || l1.offersOk === false) return { run: false, reason: `live1 did not give at least 3 offers in each run read (${l1.offersNote ?? "too few runs read"})` };
  if (model.agents) return { run: true, agents: model.agents, fp8: false, reason: `the schedule gives ${model.agents} agents` };
  if (fits === true) return { run: true, agents: 100, fp8: false };
  if (fits === "fp8-only") return (model.allowFp8 ?? allowFp8) ? { run: true, agents: 100, fp8: true } : { run: false, reason: "100 agents fit one card only with the weights compressed to 8 bits: add allowFp8 to the schedule to accept a compressed copy" };
  return { run: false, reason: "100 agents do not fit one H200 for this model (gpu-plan.mjs --seqs 100 --ctx 8000): give an agents number in the schedule to run fewer" };
}
