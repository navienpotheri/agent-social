/** A figure per hour is given only for a run of at least this long (register row ENG14): a run of seconds says nothing about an hour. Shorter runs give their totals and say why. */
export const MIN_RATE_RUN_MS = 10 * 60_000;
export const SHORT_RUN = "the run was under 10 minutes";
/** From the first event of a run to its last, in milliseconds. */
export function runSpanMs(events: readonly { at: string }[]): number {
  let lo = Infinity, hi = -Infinity;
  for (const e of events) { const t = Date.parse(e.at); if (Number.isFinite(t)) { if (t < lo) lo = t; if (t > hi) hi = t; } }
  return hi >= lo ? hi - lo : 0;
}
