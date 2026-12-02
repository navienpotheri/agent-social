/** Calendar arithmetic: the occurrences of a (possibly repeating) event in a window, and free and busy time. Pure functions on ISO times; no clock. */
import type { CalendarEvent } from "./types.ts";

export interface Occurrence { event: CalendarEvent; start: number; end: number; date: string }
const dateOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** The occurrences of `ev` that overlap [from, to) (milliseconds since 1970). A cancelled event has none. */
export function occurrences(ev: CalendarEvent, from: number, to: number): Occurrence[] {
  if (ev.cancelled) return [];
  const s = Date.parse(ev.start), e = Date.parse(ev.end), dur = Math.max(0, e - s);
  const out: Occurrence[] = [];
  const push = (st: number): void => { const d = dateOf(st); if (st < to && st + dur >= from && !(ev.exceptions ?? []).includes(d) && (st + dur > from || dur === 0 && st >= from)) out.push({ event: ev, start: st, end: st + dur, date: d }); };
  if (!ev.repeat) { push(s); return out; }
  const r = ev.repeat, step = Math.max(1, r.interval ?? 1), until = r.until ? Date.parse(r.until) : Infinity;
  for (let k = 0; k < 800; k++) {
    if (r.count !== undefined && k >= r.count) break;
    let st: number;
    if (r.freq === "daily") st = s + k * step * 86_400_000;
    else if (r.freq === "weekly") st = s + k * step * 7 * 86_400_000;
    else { const d = new Date(s); d.setUTCMonth(d.getUTCMonth() + k * step); st = d.getTime(); }
    if (st > until || st >= to) break;
    push(st);
  }
  return out;
}

/** Everything on the calendar between two times, in order. */
export function inRange(events: CalendarEvent[], from: number, to: number): Occurrence[] {
  return events.flatMap((e) => occurrences(e, from, to)).sort((a, b) => a.start - b.start || (a.event.id < b.event.id ? -1 : 1));
}

/** Pairs of events that overlap in time (an accepted or tentative event only; a declined one does not count). */
export function conflicts(occ: Occurrence[], me: string): Array<[Occurrence, Occurrence]> {
  const live = occ.filter((o) => !o.event.attendees.some((a) => a.email === me && a.status === "declined") && !o.event.allDay);
  const out: Array<[Occurrence, Occurrence]> = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) if (live[j]!.start < live[i]!.end && live[i]!.start < live[j]!.end) out.push([live[i]!, live[j]!]);
  return out;
}

/** Free slots of at least `minutes` inside the working window [dayStart, dayEnd) of one day. */
export function freeSlots(occ: Occurrence[], dayStart: number, dayEnd: number, minutes: number): Array<{ start: number; end: number }> {
  const busy = occ.filter((o) => !o.event.allDay).map((o) => [Math.max(o.start, dayStart), Math.min(o.end, dayEnd)] as const).filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  const out: Array<{ start: number; end: number }> = [];
  let cur = dayStart;
  for (const [a, b] of busy) { if (a - cur >= minutes * 60_000) out.push({ start: cur, end: a }); cur = Math.max(cur, b); }
  if (dayEnd - cur >= minutes * 60_000) out.push({ start: cur, end: dayEnd });
  return out;
}
export const hhmm = (ms: number): string => new Date(ms).toISOString().slice(11, 16);
export const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
