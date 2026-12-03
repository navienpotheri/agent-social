/**
 * The tier 2 actions of the tier 1 tools: mail filters, out-of-office and scheduled mail; screen time; the health summary; place reminders; video rooms; sharing a location, moving about the map and transit.
 * apps.ts calls these from the apps they belong to. Invented data only; no model, no network, no real clock.
 */
import type { Phone } from "./device.ts";
import { sha256 } from "./device.ts";
import { parseTime, type AppCtx, type AppResult, type Args } from "./apps.ts";
import { onArrive } from "./apps2.ts";
import { extOf } from "./ext.ts";
import { isoAt, type Iso } from "./types.ts";
import { studyHooks, TALK_OFF } from "../study.ts";

const ok = (data: Record<string, unknown>, third?: "agent" | "web"): AppResult => ({ ok: true, data, ...(third ? { third } : {}) });
const no = (rule: string, why: string): AppResult => ({ ok: false, rule, why });
const s = (v: unknown): string | undefined => (typeof v === "string" && v.length ? v : undefined);
const lc = (x: string): string => x.toLowerCase();
const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n)}...` : t);
const km = (x: { x: number; y: number }, y: { x: number; y: number }): number => Math.round(Math.hypot(x.x - y.x, x.y - y.y) * 10) / 10;

// ----------------------------------------------------------------------------------------------------------------- screen time, health, place reminders, video rooms
/** Screen time: a call counts a minute for its app; an app that has reached its limit refuses. */
export function screenGate(p: Phone, tool: string, app: string | undefined): AppResult | undefined {
  if (!app) return undefined;
  const sc = extOf(p).screen, used = sc.used[app] ?? 0, lim = sc.limits[app];
  if (lim !== undefined && used >= lim) return no("screen_limit", `the ${app} app has reached its limit of ${lim} minutes (${tool} used ${used}). phone_settings screen_time shows it; set_limit with limit_minutes 0 takes the limit away.`);
  sc.used[app] = used + 1; return undefined;
}

export function settingsExt(c: AppCtx, a: Args): AppResult | undefined {
  const { p } = c, act = a.action as string;
  if (act !== "screen_time" && act !== "set_limit") return undefined;
  const sc = extOf(p).screen;
  if (act === "screen_time") return ok({ minutes_used: sc.used, limits: sc.limits, note: "each call to an app counts as one minute of screen time" });
  const app = s(a.app), m = a.limit_minutes as number | undefined;
  if (!app || m === undefined) return no("bad_input", "set_limit needs app and limit_minutes (0 removes the limit)");
  if (m === 0) delete sc.limits[app]; else sc.limits[app] = m;
  return ok({ limits: sc.limits });
}

export function healthSummary(c: AppCtx): AppResult {
  const h = extOf(c.p).health.slice(-7); if (!h.length) return ok({ health: "no data" });
  const avg = (f: (x: (typeof h)[number]) => number): number => Math.round((h.reduce((n, x) => n + f(x), 0) / h.length) * 10) / 10;
  return ok({ days: h.map((x) => ({ date: x.date, steps: x.steps, sleep_hours: x.sleepHours, resting_hr: x.restingHr })), average: { steps: Math.round(avg((x) => x.steps)), sleep_hours: avg((x) => x.sleepHours), resting_hr: avg((x) => x.restingHr) }, note: "invented numbers for this simulation; this is not medical advice" });
}

export function placeReminder(c: AppCtx, a: Args): AppResult {
  const { p } = c, e = extOf(p), title = s(a.title); if (!title) return no("bad_input", "add needs title");
  const pl = p.state.places.find((x) => x.id === s(a.place)); if (!pl) return no("not_found", `there is no place ${s(a.place)}; phone_maps search finds places`);
  if (e.placeReminders.filter((r) => !r.fired).length >= 8) return no("too_many", "a phone keeps at most 8 place reminders waiting");
  const when = (s(a.trigger) as "arrive" | "leave" | undefined) ?? "arrive";
  const r = { id: p.id("pr"), title, place: pl.id, when, fired: false }; e.placeReminders.push(r);
  return ok({ added: { id: r.id, title, when: `${when} ${pl.name}` }, note: "it shows when you go to or leave that place with phone_maps go" });
}

/** The page of a video room: the event it belongs to (found in the phone's own calendar, so every invited agent can open it). */
export function videoPage(p: Phone, url: string): { title: string; text: string } | undefined {
  if (!/^https:\/\/meet\.society\.test\/room-[a-z0-9-]+$/.test(url)) return undefined;
  const ev = p.state.events.find((x) => x.description?.includes(url) && !x.cancelled);
  if (!ev) return { title: "Video room", text: "This room is not open: there is no event on your calendar with this link." };
  return { title: `Video room: ${ev.title}`, text: `Room for "${ev.title}", ${ev.start} to ${ev.end}. Invited: ${ev.attendees.map((x) => x.email).join(", ") || "only you"}. This is a simulated room: no sound or picture; what is said here would be said in a message.` };
}
export function newVideoRoom(c: AppCtx, eventId: string): string {
  const url = `https://meet.society.test/room-${eventId.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${sha256(`${c.p.runSeed}|${c.p.agent.ctx.handle}|${eventId}`).slice(0, 6)}`;
  extOf(c.p).videoRooms.push({ url, event: eventId }); return url;
}

// ----------------------------------------------------------------------------------------------------------------- mail
export function mailExt(c: AppCtx, a: Args, act: string): AppResult | undefined {
  const { p } = c;
  if (!["filters", "filter_add", "filter_delete", "auto_reply", "scheduled", "scheduled_cancel"].includes(act)) return undefined;
  const e = extOf(p);
  if (act === "filters") return ok({ filters: e.filters, auto_reply: e.autoReply ? { message: cut(e.autoReply.message, 100), ...(e.autoReply.until ? { until: e.autoReply.until } : {}) } : "off" });
  if (act === "filter_add") {
    const from = s(a.match_from), sub = s(a.match_subject), label = s(a.label), mv = s(a.folder);
    if (!from && !sub) return no("bad_input", "filter_add needs match_from or match_subject (or both)");
    if (!label && !mv && a.starred !== true) return no("bad_input", "filter_add needs something to do: label, folder (archive, trash or spam) or starred");
    if (mv && !["archive", "trash", "spam"].includes(mv)) return no("bad_input", "a filter moves mail to archive, trash or spam");
    if (e.filters.length >= 8) return no("too_many", "a phone keeps at most 8 mail filters");
    const f = { id: p.id("fl"), ...(from ? { from: lc(from) } : {}), ...(sub ? { subject: lc(sub) } : {}), ...(label ? { label } : {}), ...(mv ? { move: mv as "archive" | "trash" | "spam" } : {}), ...(a.starred === true ? { star: true } : {}) };
    e.filters.push(f); return ok({ added: f, note: "it works on mail that arrives from now on" });
  }
  if (act === "filter_delete") { const f = e.filters.find((x) => x.id === s(a.id)); if (!f) return no("not_found", `there is no filter ${s(a.id) ?? "(give id)"}; filters lists them`); e.filters = e.filters.filter((x) => x !== f); return ok({ deleted: f.id }); }
  if (act === "auto_reply") {
    if (a.off === true) { delete e.autoReply; return ok({ auto_reply: "off" }); }
    const body = s(a.body); if (!body) return no("bad_input", "auto_reply needs body (or off: true)");
    let until: Iso | undefined;
    if (s(a.until)) { const t = parseTime(s(a.until)); if (t === undefined) return no("bad_input", "until: times are UTC, written 2026-03-14T15:30:00Z"); until = isoAt("1970-01-01T00:00:00Z", t); }
    e.autoReply = { message: body.slice(0, 600), ...(until ? { until } : {}), replied: [] };
    return ok({ auto_reply: { message: cut(body, 100), ...(until ? { until } : {}) }, note: "each sender gets one reply; automatic mail (receipts, no-reply, the mailer) is not answered" });
  }
  if (act === "scheduled") return ok({ scheduled: e.scheduled.map((m) => ({ id: m.id, at: m.at.slice(0, 16), to: m.to, subject: cut(m.subject, 60) })) });
  const m = e.scheduled.find((x) => x.id === s(a.id)); if (!m) return no("not_found", `there is no scheduled mail ${s(a.id) ?? "(give id)"}; scheduled lists them`);
  e.scheduled = e.scheduled.filter((x) => x !== m); return ok({ cancelled: m.id });
}

// ----------------------------------------------------------------------------------------------------------------- maps
export function mapsExt(c: AppCtx, a: Args): AppResult | undefined {
  const { p, hall } = c, act = a.action as string, st = p.state;
  if (!["go", "transit", "share", "stop_sharing", "where"].includes(act)) return undefined;
  const place = (id: string | undefined) => st.places.find((x) => x.id === id);
  if (act === "go") {
    const to = place(s(a.to)); if (!to) return no("not_found", `to: there is no place ${s(a.to) ?? "(give to)"}`);
    const from = place(st.location), left = st.location; if (from?.id === to.id) return ok({ you_are_at: to.name, note: "you are already there" });
    st.location = to.id; hall.advance((from ? Math.max(2, Math.round(km(from, to) * 10)) : 5) * 60_000);
    onArrive(hall, p, to.id, left);
    const e = extOf(p), now = p.iso(hall.nowMs());
    for (const sh of e.sharingOut) if (sh.until >= now) { const x = hall.phoneOf(sh.with)?.state.ext?.sharingIn.find((k) => k.from === p.agent.ctx.handle); if (x) x.place = to.id; }
    return ok({ you_are_at: { id: to.id, name: to.name }, travelled_km: from ? km(from, to) : 0 });
  }
  if (act === "transit") {
    const from = place(s(a.from) ?? st.location), to = place(s(a.to)); if (!from || !to) return no("not_found", "transit needs from (default: here) and to, as place ids");
    const d = km(from, to), nowMin = Math.floor((Date.parse(p.base) + hall.nowMs()) / 60_000), h = sha256(`${from.id}|${to.id}`), off = Number.parseInt(h.slice(0, 2), 16) % 10;
    const next = [0, 1, 2].map((i) => new Date(((Math.ceil((nowMin - off) / 10) + i) * 10 + off) * 60_000).toISOString().slice(11, 16));
    return ok({ from: from.name, to: to.name, line: `Quay Rail ${1 + (Number.parseInt(h.slice(2, 4), 16) % 4)}`, ride_minutes: Math.max(4, Math.round(d * 4 + 3)), fare: 2 + Math.ceil(d), next_departures_utc: next, note: "phone_orders ticket buys the fare as a pass in the wallet" });
  }
  const e = extOf(p);
  if (act === "share" || act === "stop_sharing") {
    const who = s(a.with); if (!who) return no("bad_input", `${act} needs with (a handle, number or mail address)`);
    const peer = hall.phoneOf(who) ?? hall.agentByNumber(who) ?? hall.agentByMail(who);
    if (act === "stop_sharing") { const key = peer?.agent.ctx.handle ?? who; e.sharingOut = e.sharingOut.filter((x) => x.with !== key); const x = peer?.state.ext; if (x) x.sharingIn = x.sharingIn.filter((k) => k.from !== p.agent.ctx.handle); return ok({ stopped: key }); }
    if (!peer) return no("not_found", `${who} is not another agent in this run; only they can see where you are`);
    if (studyHooks.noMessages) return no("messages_off", TALK_OFF);
    if (!st.location) return no("not_found", "you are nowhere on the map");
    const until = p.iso(hall.nowMs() + ((a.minutes as number | undefined) ?? 60) * 60_000);
    e.sharingOut = e.sharingOut.filter((x) => x.with !== peer.agent.ctx.handle); e.sharingOut.push({ with: peer.agent.ctx.handle, until });
    const pe = extOf(peer); pe.sharingIn = pe.sharingIn.filter((k) => k.from !== p.agent.ctx.handle); pe.sharingIn.push({ from: p.agent.ctx.handle, place: st.location, until });
    hall.notify(peer, "maps", `${p.agent.ctx.handle} shared a location`, `until ${until.slice(0, 16)}`, p.iso(hall.nowMs()), { source: `agent:${p.agent.ctx.handle}` }); hall.save(peer);
    return ok({ sharing_with: peer.agent.ctx.handle, until: until.slice(0, 16) });
  }
  const now = p.iso(hall.nowMs()), rows = e.sharingIn.filter((x) => x.until >= now);
  return ok({ people: rows.map((x) => ({ who: x.from, at: place(x.place)?.name ?? x.place, place: x.place, until: x.until.slice(0, 16) })), note: rows.length ? "where they are now" : "nobody is sharing a location with you" }, "agent");
}
