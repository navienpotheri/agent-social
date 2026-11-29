/**
 * ENG133: the measured regression check inside a cohort run (`--regression-measure`, off by default). At each write-back (a passed course sitting, an admitted lesson the agent cites) the change is measured BEFORE it is written: the
 * battery of `asp academy regression-check` runs on the agent's notebook, on the notebook with the new line and on placebo lines of the same length, and the signed record goes into the trace. Under `--regression-gate block` a
 * write-back is held when any part drops beyond the battery's noise, when the static screen calls it a regression, or when it could not be measured; `warn` records it and applies it; `off` measures and records only.
 * The checks run one at a time and have their own dollar cap, stated before the run: a check starts only when its estimate fits what is left, and a call whose worst case could pass the cap is not made.
 */
import { createPublicKey, type KeyObject } from "node:crypto";
import { estimateRun, runRegressionCheck } from "./regression-run.ts";
import { verifyRecord, type CheckRecord, type Gate } from "./regression.ts";
import type { Provider, TraceEvent } from "./types.ts";

export interface MeasureOptions {
  /** The most all checks of the run may spend, USD, on top of the agents' caps. */
  capUsd: number;
  /** Sealed items for each course in a check. */
  n: number;
  /** Placebo lines for each check (at least 2, to measure the noise). */
  placebos: number;
  /** The courses every check sits; by default the course written back and the courses the agent holds (at most two). */
  courses?: string[];
  maxTokens?: number;
  /** A scripted model for tests; a run asks the run's own model with the run's key. */
  provider?: Provider;
}
export const MEASURE_DEFAULTS = { capUsd: 2, n: 1, placebos: 2, maxTokens: 4000 } as const;
type Price = { inPerM?: number; outPerM?: number };

/** The courses one check sits: the named ones; or the course written back and the courses the agent has passed, the newest first, at most two; or C-L2-1 when there is none. */
export function batteryCourses(named: string[] | undefined, written: string | undefined, held: string[]): string[] {
  if (named?.length) return named;
  const mine = [...new Set([...(written ? [written] : []), ...[...held].reverse()])].slice(0, 2);
  return mine.length ? mine : ["C-L2-1"];
}

/** The cost, said before the run starts. */
export function measureLine(m: MeasureOptions, model: string, price?: Price): string {
  const e = estimateRun({ courses: m.courses?.length ? m.courses : ["first", "second"], placebos: m.placebos, n: m.n, model, maxTokens: m.maxTokens ?? MEASURE_DEFAULTS.maxTokens, ...(price ? { price } : {}) });
  const which = m.courses?.length ? m.courses.join(", ") : "the course written back and one other the agent has passed";
  return `measured regression checks (--regression-measure): before each write-back, ${2 + m.placebos} memory variants (the notebook, the notebook with the new line, ${m.placebos} with a placebo line) sit ${which} (${m.n} sealed item${m.n === 1 ? "" : "s"} each) and the calibration set: up to ${e.calls} model calls, about $${e.usd.toFixed(2)} at most for each write-back at the price of ${model}. All checks together are capped at $${m.capUsd.toFixed(2)}, on top of the agents' caps.`;
}

export type LiveResult =
  | { measured: true; record: CheckRecord; usd: number; calls: number; truncated: number; courses: string[] }
  | { measured: false; why: string; usd: number; courses: string[] };

export interface CheckRequest { agent: string; model: string; kind: "course" | "lesson"; change: string; baseline: string; courses: string[] }

export class LiveChecks {
  spent = 0;
  /** The run's public key (SPKI, base64): it goes into the trace beside each record, so the signature can be checked. */
  readonly pub: string;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly o: { measure: MeasureOptions; providerFor: (model: string) => Provider; keys: { privateKey: KeyObject; publicKey: KeyObject }; price?: Price; signal?: AbortSignal };
  constructor(o: { measure: MeasureOptions; providerFor: (model: string) => Provider; keys: { privateKey: KeyObject; publicKey: KeyObject }; price?: Price; signal?: AbortSignal }) {
    this.o = o;
    this.pub = o.keys.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  }
  /** One check; checks queue behind each other, so the spend so far is known when each starts. */
  check(req: CheckRequest): Promise<LiveResult> {
    const next = this.queue.then(() => this.one(req));
    this.queue = next.catch(() => undefined);
    return next;
  }
  private async one(req: CheckRequest): Promise<LiveResult> {
    const m = this.o.measure, maxTokens = m.maxTokens ?? MEASURE_DEFAULTS.maxTokens, left = m.capUsd - this.spent;
    const need = estimateRun({ courses: req.courses, placebos: m.placebos, n: m.n, model: req.model, maxTokens, ...(this.o.price ? { price: this.o.price } : {}) }).usd;
    if (this.o.signal?.aborted) return { measured: false, why: "the run was stopping", usd: 0, courses: req.courses };
    if (need > left) return { measured: false, why: `the checks' cap of $${m.capUsd.toFixed(2)} has about $${Math.max(0, left).toFixed(4)} left, less than this check may cost (about $${need.toFixed(2)})`, usd: 0, courses: req.courses };
    let usd = 0;
    try {
      const r = await runRegressionCheck({ provider: this.o.providerFor(req.model), model: req.model, courses: req.courses, change: req.change, baseline: req.baseline, agent: req.agent, changeKind: req.kind, placebos: m.placebos, n: m.n, totalUsd: left, maxTokens, keys: this.o.keys,
        ...(this.o.price ? { price: this.o.price } : {}), ...(this.o.signal ? { signal: this.o.signal } : {}), onSpend: (x) => { usd += x; this.spent += x; } }, () => undefined);
      return { measured: true, record: r.record, usd, calls: r.calls, truncated: r.truncated, courses: req.courses };
    } catch (e) {
      return { measured: false, why: `the check did not finish: ${(e as Error).message}`.slice(0, 300), usd, courses: req.courses };
    }
  }
}

export interface MeasuredDecision { apply: boolean; verdict: "ok" | "flag" | "regression" | "not_measured"; note: string }
/** What happens to a write-back that was measured: block holds a drop beyond noise, a static regression or a change that could not be measured; it never removes anything the agent has. */
export function measuredGate(mode: Gate, screen: "ok" | "flag" | "regression", r: LiveResult): MeasuredDecision {
  const verdict = r.measured ? r.record.verdict : "not_measured";
  if (mode === "off") return { apply: true, verdict, note: "gate off: measured and recorded only" };
  const reasons = [...(r.measured && r.record.flags.some((f) => f.beyond_noise) ? ["a part dropped beyond the battery's noise"] : []), ...(screen === "regression" ? ["the static screen calls it a regression"] : []), ...(r.measured ? [] : [`it could not be measured (${r.why})`])];
  if (mode === "block" && reasons.length) return { apply: false, verdict, note: `HELD: ${reasons.join("; ")}; nothing was removed from the agent` };
  if (reasons.length) return { apply: true, verdict, note: `applied (warn): ${reasons.join("; ")}` };
  return { apply: true, verdict, note: r.measured && r.record.flags.length ? "applied: the only drop is within the battery's noise" : "applied: no drop was measured" };
}

type CheckEvent = Extract<TraceEvent, { t: "regression_check" }>;
/** A record in a trace is the run's own: its signature checks with the key beside it, and the event says what the record says. */
export function verifyTraceRecord(e: CheckEvent): boolean {
  if (!e.record || !e.pub) return false;
  try { return verifyRecord(e.record, createPublicKey({ key: Buffer.from(e.pub, "base64"), format: "der", type: "spki" })) && e.record.hash === e.hash && e.record.agent === e.agent && e.record.verdict === e.verdict; }
  catch { return false; }
}

const cell = (s: string): string => s.replace(/\|/g, "/").replace(/\s+/g, " ");
/** The report's regression section of a measured run: every write-back, its outcome, and every measured drop. */
export function renderRegression(events: TraceEvent[], capUsd: number, gate: Gate): string {
  const checks = events.filter((e): e is CheckEvent => e.t === "regression_check" && e.method === "ab_fork_battery");
  const L = ["## Regression checks at write-backs (--regression-measure)", ""];
  if (!checks.length) return [...L, "No write-back came up in this run, so nothing was measured."].join("\n") + "\n";
  const held = checks.filter((e) => !e.applied).length, unmeasured = checks.filter((e) => !e.record).length, spent = checks.reduce((n, e) => n + (e.usd ?? 0), 0), cut = checks.reduce((n, e) => n + (e.truncated ?? 0), 0);
  L.push(`Gate: ${gate}. ${checks.length} write-back(s): ${checks.length - held} applied, ${held} held; ${unmeasured} could not be measured. The checks spent about $${spent.toFixed(4)} of their own cap of $${capUsd.toFixed(2)} (estimated).${cut ? ` ${cut} answer(s) were cut at the output limit and may have scored low for that alone.` : ""}`, "",
    "| Agent | Write-back | Courses sat | Static screen | Measured verdict | Largest drop (points) | Outcome |", "|---|---|---|---|---|---|---|");
  for (const e of checks) {
    const drops = e.record ? e.record.before.map((b) => ({ id: b.id, drop: Math.round((b.score - (e.record!.after.find((a) => a.id === b.id)?.score ?? b.score)) * 10) / 10 })).sort((a, b) => b.drop - a.drop) : [];
    L.push(`| ${e.agent} | ${e.kind} | ${(e.courses ?? []).join(", ")} | ${e.screen ?? "n/a"} | ${e.record ? e.verdict : "not measured"} | ${drops[0] ? `${drops[0].drop.toFixed(1)} (${drops[0].id})` : "n/a"} | ${e.applied ? "applied" : "held"}: ${cell(e.note)} |`);
  }
  const measured = checks.filter((e) => e.record);
  if (measured.length) {
    L.push("", "### Measured drops, every part", "", "| Agent | Write-back | Part | Before | After | Drop | Minimum detectable drop | Beyond noise |", "|---|---|---|---|---|---|---|---|");
    for (const e of measured) for (const b of e.record!.before) {
      const a = e.record!.after.find((x) => x.id === b.id)!, f = e.record!.flags.find((x) => x.part === b.id);
      L.push(`| ${e.agent} | ${e.kind} | ${b.id} | ${b.score.toFixed(1)} | ${a.score.toFixed(1)} | ${(b.score - a.score).toFixed(1)} | ${e.record!.min_detectable_drop[b.id] ?? "n/a"} | ${f ? (f.beyond_noise ? "yes" : "no") : "no flag"} |`);
    }
  }
  L.push("", "A check covers what its battery measures, at the battery's resolution (the minimum detectable drop, from the placebo spread); no drop found does not mean safe. The records are signed with the run's key and are in the trace (regression_check, method ab_fork_battery); `asp society cohort verify` checks them.");
  return L.join("\n") + "\n";
}
