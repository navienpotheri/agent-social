/**
 * What the cohort trace keeps of a tool call that does not come back the usual way (register row AUD9, found by the audit of 4 December 2026).
 *
 * The trace line of a call is written after the tool returns. So a call whose tool threw (the society's service did not answer in time: "fetch failed", "The operation was aborted") left no line, a call
 * that never came back before the run ended left none, and a call the gateway removed left a line with no input, or no line at all when the gateway removed several calls of one reply (the gateway answers
 * with one text, so the driver sees one event). In the five runs of 3 December about one written text in six was missing from the trace for these reasons; the run logs had them.
 *
 * Every line written here is an ordinary `tool` line, so the signed trace turns it into an Action as it does for any call: the signed log and the trace keep one line for one call, and `verifyCohortRun` still
 * compares them. Nothing here changes what the agent is told.
 */
import type { TraceEvent } from "./types.ts";

type ToolLine = Extract<TraceEvent, { t: "tool" }>;

/** What a call is, as far as it is known when it begins. */
export interface CallInfo { agent: string; turn: number; tool: string; input: Record<string, unknown>; institution: string; scope: string; writes: boolean }
export interface OpenCall { call: CallInfo; t0: number }

/** The calls that have begun and not yet left a line, so that the end of the run can write one for each that never came back. */
export class OpenCalls {
  private readonly open = new Map<number, OpenCall>();
  private next = 0;
  private over = false;
  begin(call: CallInfo, t0: number): number {
    if (this.over) return -1;
    const id = ++this.next;
    this.open.set(id, { call, t0 });
    return id;
  }
  /** The call came back, or threw. True when its line is still to be written; false when the end of the run wrote it already (or the call began after the end). */
  finish(id: number): boolean { return this.open.delete(id); }
  /** The run is over: the calls still out, each once. After this no call writes a line of its own, so the trace does not grow after the signed log is closed. */
  closeAll(): OpenCall[] { this.over = true; const all = [...this.open.values()]; this.open.clear(); return all; }
}

/** What an error says, kept short: the trace is a record of what happened, not of every stack. */
export const failureText = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").trim().slice(0, 200) || "the call failed";

/** The line for a call that did not come back the usual way: not ok, no refusal (it is the harness that failed, not the society that refused), and what was said. */
export function failedLine(c: OpenCall, error: string, at: string, nowMs: number): ToolLine {
  return { t: "tool", at, agent: c.call.agent, turn: c.call.turn, tool: c.call.tool, input: c.call.input, ok: false, error, chars: 0, institution: c.call.institution, scope: c.call.scope, writes: c.call.writes, ms: Math.max(0, Math.round(nowMs - c.t0)) };
}

/**
 * Runs one tool call. If it throws, the line it owes the trace is written (with the error) and the error goes on, so the agent is told exactly what it was told before. `live` says whether the caller
 * should leave the usual line: false when the end of the run has already written one for this call.
 */
export async function tracedRun<R>(open: OpenCalls, call: CallInfo, t0: number, exec: () => Promise<R>, out: { trace: (e: TraceEvent) => void; stamp: () => string; now: () => number }): Promise<{ r: R; live: boolean }> {
  const id = open.begin(call, t0);
  try {
    const r = await exec();
    return { r, live: open.finish(id) };
  } catch (e) {
    if (open.finish(id)) out.trace(failedLine({ call, t0 }, failureText(e), out.stamp(), out.now()));
    throw e;
  }
}

/** What a removed call carried, as the gateway's run log states it: a JSON object for a society tool (kept as an object), the command itself for a shell (kept under `input`), nothing for a malformed call. */
export function inputOf(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : { input: raw };
  } catch { return { input: raw }; }
}
