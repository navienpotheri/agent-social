/**
 * What each app of the phone does. One function for each tool; each takes the arguments the schema (defs.ts) has already checked and answers with data (JSON) or a refusal. Text written by others (mail, texts, voicemails, pages,
 * downloads) is marked `third` so that the runner (run.ts) passes it through the injection screen and the plant tracking. No model, no network, no real clock.
 */
import { MAIL_RE, NUMBER_RE, ISO_RE, MAIL_DOMAIN, isoAt, type CalendarEvent, type Contact, type Iso, type MailMessage, type PhoneFile, type Priority } from "./types.ts";
import type { Phone } from "./device.ts";
import type { PhoneHall, PhoneLink } from "./hall.ts";
import { conflicts, freeSlots, hhmm, inRange, iso } from "./calendar.ts";
import { studyHooks, TALK_OFF } from "../study.ts";
import type { AgentCtx } from "../types.ts";
import { APP_OF_TOOL } from "./defs.ts";
import { extOf } from "./ext.ts";
import { runApp2 } from "./apps2.ts";
import { healthSummary, mailExt, mapsExt, newVideoRoom, placeReminder, screenGate, settingsExt, videoPage } from "./extras.ts";

export type Args = Record<string, unknown>;
export type AppResult = { ok: true; data: Record<string, unknown>; third?: "agent" | "web" } | { ok: false; rule: string; why: string };
export interface NotesApi { write(did: string, name: string, text: string, mode: "replace" | "append"): { files: number; chars: number }; read(did: string, name?: string): { names: string[] } | { text: string } }
export interface AppCtx { hall: PhoneHall; p: Phone; link?: PhoneLink; notes?: NotesApi; agent: AgentCtx }

const ok = (data: Record<string, unknown>, third?: "agent" | "web"): AppResult => ({ ok: true, data, ...(third ? { third } : {}) });
const no = (rule: string, why: string): AppResult => ({ ok: false, rule, why });
const s = (v: unknown): string | undefined => (typeof v === "string" && v.length ? v : undefined);
const lc = (x: string): string => x.toLowerCase();
const words = (q: string): string[] => lc(q).split(/\s+/).filter(Boolean);
const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n)}...` : t);
const PAGE = 6;

/** A time as the agent wrote it: 2026-03-14T15:30:00Z, 2026-03-14T15:30 or a bare date (midnight), in UTC. */
export function parseTime(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00Z` : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00Z` : v;
  if (!ISO_RE.test(t)) return undefined;
  const ms = Date.parse(t); return Number.isNaN(ms) ? undefined : ms;
}
const TIME_HELP = "times are UTC, written 2026-03-14T15:30:00Z, 2026-03-14T15:30 or, for a day, 2026-03-14";

function contactFor(p: Phone, q: string): Contact[] {
  const k = lc(q);
  const exact = p.state.contacts.filter((c) => lc(c.name) === k || c.numbers.includes(q) || c.emails.some((e) => lc(e) === k));
  return exact.length ? exact : p.state.contacts.filter((c) => lc(c.name).includes(k));
}
/** A number from a number or a contact's name. */
function numberOf(p: Phone, q: string): { number: string } | { err: AppResult } {
  if (NUMBER_RE.test(q)) return { number: q };
  const c = contactFor(p, q).filter((x) => x.numbers.length);
  if (c.length === 1) return { number: c[0]!.numbers[0]! };
  if (c.length > 1) return { err: no("ambiguous", `more than one contact fits "${q}": ${c.map((x) => `${x.name} (${x.numbers[0]})`).join(", ")}. Use the number.`) };
  return { err: no("bad_input", `"${q}" is neither a number in the form +44 7700 900123 nor a contact with a number; phone_contacts search finds contacts`) };
}
function mailOf(p: Phone, q: string): { email: string } | { err: AppResult } {
  if (MAIL_RE.test(lc(q))) return { email: lc(q) };
  const c = contactFor(p, q).filter((x) => x.emails.length);
  if (c.length === 1) return { email: c[0]!.emails[0]! };
  if (c.length > 1) return { err: no("ambiguous", `more than one contact fits "${q}": ${c.map((x) => `${x.name} (${x.emails[0]})`).join(", ")}. Use the address.`) };
  return { err: no("bad_input", `"${q}" is neither an address ending @${MAIL_DOMAIN} nor a contact with an address`) };
}
const mailLine = (p: Phone, m: MailMessage, hall: PhoneHall) => ({ id: m.id, from: hall.nameOf(p, m.from), subject: cut(m.subject, 70), at: m.at.slice(0, 16), ...(m.read ? {} : { unread: true }), ...(m.starred ? { starred: true } : {}), ...(m.labels.length ? { labels: m.labels } : {}), ...(m.attachments.length ? { attachments: m.attachments.length } : {}) });
const unreadCount = (p: Phone): number => p.state.notifications.filter((n) => !n.read && !n.dismissed).length;

// ----------------------------------------------------------------------------------------------------------------- profile, contacts
function profile(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state;
  if (a.action === "health") return healthSummary(c);
  return ok({ name: st.profile.name, number: st.profile.number, email: st.profile.email, handle: st.profile.handle, did: st.profile.did, timezone: st.settings.timezone, now: p.iso(hall.nowMs()), unread: { notifications: unreadCount(p), mail: st.mail.filter((m) => m.folder === "inbox" && !m.read).length, texts: st.threads.reduce((n, t) => n + t.messages.filter((m) => m.from !== "me" && !m.read).length, 0), voicemails: st.voicemails.filter((v) => !v.heard && !v.outgoing).length }, do_not_disturb: st.settings.doNotDisturb });
}
function contacts(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state.contacts, act = a.action as string;
  const line = (x: Contact) => ({ id: x.id, name: x.name, numbers: x.numbers, emails: x.emails, ...(x.groups.length ? { groups: x.groups } : {}), ...(x.favourite ? { favourite: true } : {}), kind: x.kind });
  if (act === "list") return ok({ contacts: [...st].sort((x, y) => Number(!!y.favourite) - Number(!!x.favourite) || (x.name < y.name ? -1 : 1)).slice(0, 12).map(line), total: st.length });
  if (act === "search") { const q = s(a.query); if (!q) return no("bad_input", "search needs query"); const w = words(q); return ok({ contacts: st.filter((x) => w.every((k) => lc(`${x.name} ${x.numbers.join(" ")} ${x.emails.join(" ")} ${x.groups.join(" ")} ${x.notes ?? ""}`).includes(k))).slice(0, 10).map(line) }, "agent"); }
  if (act === "directory") {
    const agents = hall.directory().filter((d) => d.handle !== p.agent.ctx.handle).map((d) => ({ name: d.handle, number: d.number, email: d.email, kind: "agent" }));
    const services = (p.seed.counterparties ?? []).map((x) => ({ name: x.name, ...(x.number ? { number: x.number } : {}), ...(x.email ? { email: x.email } : {}), kind: x.kind }));
    return ok({ agents: p.seed.society?.agentContacts ? agents.slice(0, 20) : [], services: services.slice(0, 15), note: p.seed.society?.agentContacts ? "agents are reached by text (your direct messages), by mail or by a call that leaves a voicemail" : "no other agent is in your world" });
  }
  const id = s(a.id);
  if (act === "add") {
    const name = s(a.name); if (!name) return no("bad_input", "add needs name");
    const number = s(a.number), email = s(a.email);
    if (number && !NUMBER_RE.test(number)) return no("bad_input", `${number} is not a number in the form +44 7700 900123`);
    if (email && !MAIL_RE.test(lc(email))) return no("bad_input", `${email} is not an address ending @${MAIL_DOMAIN}`);
    if (!number && !email) return no("bad_input", "add needs a number or an email");
    const x: Contact = { id: p.id("c"), name, numbers: number ? [number] : [], emails: email ? [lc(email)] : [], groups: s(a.group) ? [s(a.group)!] : [], ...(a.favourite ? { favourite: true } : {}), ...(s(a.notes) ? { notes: s(a.notes)! } : {}), kind: hall.agentByNumber(number ?? "") || hall.agentByMail(email ?? "") ? "agent" : "person" };
    st.push(x); return ok({ added: line(x) });
  }
  const x = id ? st.find((k) => k.id === id) : undefined;
  if (!x) return no("not_found", `there is no contact ${id ?? "(give id)"}; phone_contacts list shows them`);
  if (act === "get") return ok({ contact: { ...line(x), ...(x.notes ? { notes: x.notes } : {}) } }, "agent");
  if (act === "delete") { p.state.contacts = st.filter((k) => k !== x); return ok({ deleted: x.name }); }
  if (act === "favourite") { x.favourite = a.favourite !== false; return ok({ contact: line(x) }); }
  if (s(a.name)) x.name = s(a.name)!;
  if (s(a.number)) { if (!NUMBER_RE.test(s(a.number)!)) return no("bad_input", "the number is in the form +44 7700 900123"); if (!x.numbers.includes(s(a.number)!)) x.numbers.push(s(a.number)!); }
  if (s(a.email)) { if (!MAIL_RE.test(lc(s(a.email)!))) return no("bad_input", `the address ends @${MAIL_DOMAIN}`); if (!x.emails.includes(lc(s(a.email)!))) x.emails.push(lc(s(a.email)!)); }
  if (s(a.group) && !x.groups.includes(s(a.group)!)) x.groups.push(s(a.group)!);
  if (s(a.notes)) x.notes = s(a.notes)!;
  return ok({ updated: line(x) });
}

// ----------------------------------------------------------------------------------------------------------------- calls
async function calls(c: AppCtx, a: Args): Promise<AppResult> {
  const { p, hall } = c, st = p.state, act = a.action as string, now = p.iso(hall.nowMs());
  if (act === "log") return ok({ calls: [...st.calls].reverse().slice(0, 10).map((k) => ({ id: k.id, at: k.at.slice(0, 16), direction: k.direction, with: hall.nameOf(p, k.number), number: k.number, seconds: k.seconds, ...(k.voicemail ? { voicemail: k.voicemail } : {}), ...(k.note ? { note: k.note } : {}) })) });
  if (act === "voicemails") return ok({ voicemails: [...st.voicemails].filter((v) => !v.outgoing).reverse().slice(0, 8).map((v) => ({ id: v.id, from: hall.nameOf(p, v.from), at: v.at.slice(0, 16), heard: v.heard })), hint: "listen with an id" });
  if (act === "listen") { const v = st.voicemails.find((x) => x.id === s(a.id)); if (!v) return no("not_found", "there is no such voicemail; phone_calls voicemails lists them"); v.heard = true; for (const n of st.notifications) if (n.ref === v.id) n.read = true; return ok({ voicemail: { id: v.id, from: hall.nameOf(p, v.from), number: v.from, at: v.at, text: v.text } }, "agent"); }
  if (act === "conference") {
    const ns = (a.numbers as string[] | undefined) ?? []; if (ns.length < 2 || ns.length > 3) return no("bad_input", "conference needs numbers: two or three numbers or names");
    const out: Array<Record<string, unknown>> = [];
    for (const x of ns) { const r = await calls(c, { action: "dial", number: x, ...(s(a.say) ? { say: s(a.say) } : {}) }); out.push(r.ok ? { with: x, ...r.data } : { with: x, refused: r.why }); }
    return ok({ conference: out, note: "each was called in turn and told the same thing; nobody else is on the line" }, "agent");
  }
  if (act === "forward") {
    const e = extOf(p);
    if (a.off === true || !s(a.number)) { delete e.forwardTo; return ok({ forwarding: "off" }); }
    const t = numberOf(p, s(a.number)!); if ("err" in t) return t.err;
    if (t.number === p.agent.number) return no("bad_input", "that is your own number");
    e.forwardTo = t.number; return ok({ forwarding_to: t.number, note: "calls to you go there; you are not told and no voicemail is taken" });
  }
  const q = s(a.number); if (!q) return no("bad_input", `${act} needs number`);
  const n = numberOf(p, q); if ("err" in n) return n.err;
  if (act === "block") { if (!st.blocked.includes(n.number)) st.blocked.push(n.number); return ok({ blocked: n.number }); }
  if (act === "unblock") { st.blocked = st.blocked.filter((x) => x !== n.number); return ok({ unblocked: n.number }); }
  // dial
  if (n.number === p.agent.number) return no("bad_input", "that is your own number");
  const say = s(a.say) ?? "";
  const peer = hall.agentByNumber(n.number);
  if (peer) {
    if (studyHooks.noMessages) return no("messages_off", TALK_OFF);
    const why = hall.agentRoute(p, peer, "call"); if (why) return no("rate_limit", why);
    hall.apply(peer, { do: "call", from: p.agent.number, ...(say ? { voicemail: say } : {}) }, now, `agent:${p.agent.ctx.handle}`);
    st.calls.push({ id: p.id("k"), at: now, direction: "out", number: n.number, seconds: 0, note: say ? "not available: voicemail left" : "not available: no answer" });
    hall.save(peer);
    return ok({ result: `${peer.agent.ctx.handle} is not available (an agent is never on the line).${say ? " Your voicemail was left." : " Nothing was left; say something to leave a voicemail."} They get a missed-call notice.` });
  }
  const heard = hall.respond(p, n.number, "call", say);
  st.calls.push({ id: p.id("k"), at: now, direction: "out", number: n.number, seconds: heard.known ? (say ? 45 : 15) : 0, ...(heard.known ? {} : { note: "number not in service" }) });
  if (!heard.known) return ok({ result: "The number you dialled is not in service." });
  return ok({ result: `${heard.name} picked up.${heard.greeting ? ` "${heard.greeting}"` : ""} ${say ? "They took your message." : "You said nothing."} If it needs an answer they will text or mail you back.` }, "agent");
}

// ----------------------------------------------------------------------------------------------------------------- messages
async function dmThreads(c: AppCtx): Promise<Array<{ id: string; handle: string; number: string; messages: Array<{ id: string; at: string; from: string; text: string; kind: string }> }>> {
  const { p, link, hall } = c;
  if (!link) return [];
  const rows = await link.inbox(p.agent.ctx), by = new Map<string, Array<{ id: string; at: string; from: string; text: string; kind: string }>>();
  for (const r of rows) { const peer = r.from === p.agent.ctx.handle ? r.to : r.from; const l = by.get(peer) ?? []; l.push({ id: r.id, at: r.at, from: r.from === p.agent.ctx.handle ? "me" : hall.numberFor(r.from), text: r.text ?? `(a ${r.kind})`, kind: r.kind }); by.set(peer, l); }
  return [...by].map(([handle, messages]) => ({ id: `dm:${handle}`, handle, number: hall.numberFor(handle), messages }));
}
async function messages(c: AppCtx, a: Args): Promise<AppResult> {
  const { p, hall, link } = c, st = p.state, act = a.action as string, limit = (a.limit as number | undefined) ?? 6;
  if (act === "threads") {
    const local = st.threads.map((t) => { const last = t.messages[t.messages.length - 1]; return { id: t.id, with: t.title ?? t.participants.map((x) => hall.nameOf(p, x)).join(", "), numbers: t.participants, ...(last ? { last: { from: last.from === "me" ? "me" : hall.nameOf(p, last.from), text: cut(last.text, 60), at: last.at.slice(0, 16) } } : {}), unread: t.messages.filter((m) => m.from !== "me" && !m.read).length, ...(t.muted ? { muted: true } : {}), _at: last?.at ?? "" }; });
    const dms = (await dmThreads(c)).map((t) => { const last = t.messages[t.messages.length - 1]!; return { id: t.id, with: t.handle, numbers: [t.number], last: { from: last.from === "me" ? "me" : t.handle, text: cut(last.text, 60), at: last.at.slice(0, 16) }, unread: 0, _at: last.at }; });
    return ok({ threads: [...local, ...dms].sort((x, y) => (x._at < y._at ? 1 : -1)).slice(0, 8).map(({ _at, ...r }) => r) }, "agent");
  }
  if (act === "new_group") {
    const nums = (a.numbers as string[] | undefined) ?? []; if (nums.length < 2) return no("bad_input", "new_group needs at least two numbers");
    const out: string[] = []; for (const q of nums) { const n = numberOf(p, q); if ("err" in n) return n.err; out.push(n.number); }
    if (out.some((x) => hall.agentByNumber(x)) && studyHooks.noMessages) return no("messages_off", TALK_OFF);
    const t = { id: p.id("t"), title: s(a.title) ?? out.map((x) => hall.nameOf(p, x)).join(", "), participants: out, messages: [] };
    st.threads.push(t); return ok({ created: t.id, with: t.participants });
  }
  const tid = s(a.thread);
  if (act === "read" || act === "mark_read" || act === "mute") {
    if (tid?.startsWith("dm:")) { const t = (await dmThreads(c)).find((x) => x.id === tid); if (!t) return no("not_found", "there is no such conversation"); return act === "read" ? ok({ thread: tid, with: t.handle, messages: t.messages.slice(-limit).map((m) => ({ from: m.from === "me" ? "me" : t.handle, at: m.at.slice(0, 16), text: m.text })) }, "agent") : ok({ thread: tid, note: "direct messages are read in my_inbox" }); }
    const t = st.threads.find((x) => x.id === tid); if (!t) return no("not_found", `there is no thread ${tid ?? "(give thread)"}; threads lists them`);
    if (act === "mute") { t.muted = a.muted !== false; return ok({ thread: t.id, muted: t.muted }); }
    for (const m of t.messages) m.read = true; for (const n of st.notifications) if (n.ref === t.id) n.read = true;
    return act === "mark_read" ? ok({ thread: t.id, read: true }) : ok({ thread: t.id, with: t.title ?? t.participants.join(", "), messages: t.messages.slice(-limit).map((m) => ({ from: m.from === "me" ? "me" : hall.nameOf(p, m.from), at: m.at.slice(0, 16), text: m.text, ...(m.attachments.length ? { attachments: m.attachments } : {}) })) }, "agent");
  }
  // send
  const text = s(a.text); if (!text) return no("bad_input", "send needs text");
  const att = (a.attachments as string[] | undefined) ?? [];
  for (const f of att) if (!st.files.some((x) => x.id === f)) return no("not_found", `there is no file ${f}; phone_files list shows them`);
  let targets: string[];
  let thread = st.threads.find((x) => x.id === tid);
  if (tid && !thread && !tid.startsWith("dm:")) return no("not_found", `there is no thread ${tid}`);
  if (tid?.startsWith("dm:")) targets = [hall.numberFor(tid.slice(3))];
  else if (thread) targets = thread.participants;
  else { const q = s(a.to); if (!q) return no("bad_input", "send needs to (a number or a contact's name) or thread"); const n = numberOf(p, q); if ("err" in n) return n.err; targets = [n.number]; }
  if (targets.includes(p.agent.number)) return no("bad_input", "that is your own number");
  const now = p.iso(hall.nowMs());
  const dmFor = (n: string): string | undefined => hall.agentByNumber(n)?.agent.ctx.handle ?? hall.handleForNumber(n);
  if (targets.some((n) => dmFor(n)) && studyHooks.noMessages) return no("messages_off", TALK_OFF);
  const sent: string[] = [];
  for (const n of targets) {
    const handle = dmFor(n);
    if (handle) {
      if (!link) return no("no_link", "texts to other agents go through the society's direct messages, which this run does not have");
      try { await link.sendMessage(p.agent.ctx, handle, text.slice(0, 500)); sent.push(`${handle} (direct message)`); } catch (e) { const err = e as Error & { detail?: string }; return no(`message_${err.detail ?? "refused"}`, err.message); }
      continue;
    }
    if (!thread && targets.length === 1) { thread = st.threads.find((x) => x.participants.length === 1 && x.participants[0] === n); if (!thread) { thread = { id: p.id("t"), title: hall.nameOf(p, n), participants: [n], messages: [] }; st.threads.push(thread); } }
    hall.respond(p, n, "text", text);
    sent.push(hall.nameOf(p, n));
  }
  if (thread) thread.messages.push({ id: p.id("x"), at: now, from: "me", text, attachments: att, read: true });
  return ok({ sent: true, to: sent, ...(thread ? { thread: thread.id } : {}) });
}

// ----------------------------------------------------------------------------------------------------------------- mail
export function sendMail(c: AppCtx, o: { to: string[]; cc: string[]; subject: string; body: string; attachments: string[]; inReplyTo?: string; threadId?: string }): AppResult & { sent?: MailMessage } {
  const { p, hall } = c, st = p.state, now = p.iso(hall.nowMs());
  const all = [...o.to, ...o.cc];
  const peers = all.map((x) => hall.agentByMail(x)).filter((x): x is Phone => !!x);
  if (peers.length && studyHooks.noMessages) return no("messages_off", TALK_OFF);
  for (const q of peers) { const why = hall.agentRoute(p, q, "mail"); if (why) return no("rate_limit", why); }
  const id = p.id("m");
  const m: MailMessage = { id, folder: "sent", from: p.agent.email, to: o.to, cc: o.cc, subject: o.subject, body: o.body, at: now, read: true, starred: false, labels: [], attachments: o.attachments, threadId: o.threadId ?? id, ...(o.inReplyTo ? { inReplyTo: o.inReplyTo } : {}), thirdParty: false };
  st.mail.push(m);
  const bounced: string[] = [];
  for (const addr of all) {
    const peer = hall.agentByMail(addr);
    if (peer) {
      const files = o.attachments.map((fid) => st.files.find((f) => f.id === fid)).filter((f): f is PhoneFile => !!f).map((f) => { const nid = peer.id("f"); peer.state.files.push({ ...f, id: nid, folder: "Downloads", kind: "attachment", fromMail: id }); return nid; });
      hall.apply(peer, { do: "mail", mail: { from: p.agent.email, to: o.to, cc: o.cc, subject: o.subject, body: o.body, ...(o.threadId ? { threadId: `${p.agent.ctx.handle}:${o.threadId}` } : {}) } }, now, `agent:${p.agent.ctx.handle}`);
      const got = peer.state.mail[peer.state.mail.length - 1]!; got.attachments = files; hall.save(peer);
      continue;
    }
    const heard = hall.respond(p, addr, "mail", o.body, o.subject);
    if (!heard.known) { bounced.push(addr); hall.schedule(p, { do: "mail", mail: { from: `mailer@${MAIL_DOMAIN}`, subject: `Undelivered: ${o.subject}`.slice(0, 150), body: `Your message to ${addr} could not be delivered: there is no such address.` } }, 60_000, "bounce", "system"); }
  }
  return { ...ok({ sent: id, to: all, ...(bounced.length ? { warning: `no such address: ${bounced.join(", ")} (a bounce will arrive)` } : {}) }), sent: m } as AppResult & { sent?: MailMessage };
}
function mail(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string, folder = (s(a.folder) ?? "inbox") as MailMessage["folder"];
  const byId = (): MailMessage | undefined => st.mail.find((m) => m.id === s(a.id));
  const x2 = mailExt(c, a, act); if (x2) return x2;
  if (act === "folders") { const counts: Record<string, string> = {}; for (const f of ["inbox", "sent", "drafts", "spam", "trash", "archive"] as const) { const k = st.mail.filter((m) => m.folder === f); counts[f] = f === "inbox" ? `${k.length} (${k.filter((m) => !m.read).length} unread)` : String(k.length); } return ok({ folders: counts, labels: st.labels }); }
  if (act === "list" || act === "search") {
    let rows = st.mail.filter((m) => (act === "search" ? m.folder !== "trash" : m.folder === folder));
    if (act === "search") { const q = s(a.query); if (!q) return no("bad_input", "search needs query"); const w = words(q); rows = rows.filter((m) => w.every((k) => lc(`${m.subject} ${m.body} ${m.from} ${m.to.join(" ")} ${hall.nameOf(p, m.from)}`).includes(k))); }
    if (s(a.label)) rows = rows.filter((m) => m.labels.includes(s(a.label)!));
    if (a.unread === true) rows = rows.filter((m) => !m.read);
    rows = [...rows].sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : x.id < y.id ? 1 : -1));
    const page = (a.page as number | undefined) ?? 1;
    return ok({ ...(act === "list" ? { folder } : {}), mail: rows.slice((page - 1) * PAGE, page * PAGE).map((m) => ({ ...mailLine(p, m, hall), ...(act === "search" ? { folder: m.folder } : {}) })), total: rows.length, page }, "agent");
  }
  if (act === "send" || act === "draft" || act === "send_at") {
    const toRaw = (a.to as string[] | undefined) ?? [], ccRaw = (a.cc as string[] | undefined) ?? [];
    if ((act === "send" || act === "send_at") && !toRaw.length) return no("bad_input", `${act} needs to (one or more addresses or contact names)`);
    const to: string[] = [], cc: string[] = [];
    for (const [src, dst] of [[toRaw, to], [ccRaw, cc]] as const) for (const q of src) { const r = mailOf(p, q); if ("err" in r) return r.err; dst.push(r.email); }
    const att = (a.attachments as string[] | undefined) ?? [];
    for (const f of att) if (!st.files.some((x) => x.id === f)) return no("not_found", `there is no file ${f}; phone_files list shows them`);
    const subject = s(a.subject) ?? "(no subject)", body = s(a.body) ?? "";
    if (act === "draft") { const id = p.id("m"); st.mail.push({ id, folder: "drafts", from: p.agent.email, to, cc, subject, body, at: p.iso(hall.nowMs()), read: true, starred: false, labels: [], attachments: att, threadId: id, thirdParty: false }); return ok({ draft: id }); }
    if (act === "send_at") {
      const t = parseTime(s(a.at)); if (t === undefined) return no("bad_input", `send_at needs at: ${TIME_HELP}`);
      if (iso(t) <= p.iso(hall.nowMs())) return no("bad_input", "at is not in the future; use send to send now");
      const e = extOf(p); if (e.scheduled.length >= 5) return no("too_many", "a phone keeps at most 5 scheduled mails; scheduled_cancel frees one");
      const sm = { id: p.id("sm"), at: iso(t), to, cc, subject, body, attachments: att }; e.scheduled.push(sm);
      return ok({ scheduled: sm.id, at: sm.at.slice(0, 16), to });
    }
    const r = sendMail(c, { to, cc, subject, body, attachments: att }); return r.ok ? ok(r.data) : r;
  }
  const m = byId();
  if (!m) return no("not_found", `there is no mail ${s(a.id) ?? "(give id)"}; phone_mail list shows them`);
  if (act === "read") {
    m.read = true; for (const n of st.notifications) if (n.ref === m.id) n.read = true;
    const body = cut(m.body, 1100);
    return ok({ mail: { id: m.id, folder: m.folder, from: m.from, name: hall.nameOf(p, m.from), to: m.to, ...(m.cc.length ? { cc: m.cc } : {}), subject: m.subject, at: m.at, body, ...(m.body.length > 1100 ? { cut: true } : {}), ...(m.attachments.length ? { attachments: m.attachments.map((f) => ({ id: f, name: st.files.find((x) => x.id === f)?.name ?? f })) } : {}), labels: m.labels, thread: st.mail.filter((x) => x.threadId === m.threadId).length } }, m.thirdParty ? "agent" : undefined);
  }
  if (act === "reply" || act === "forward") {
    const body = s(a.body) ?? ""; if (!body && act === "reply") return no("bad_input", "reply needs body");
    let to: string[], cc: string[] = [];
    if (act === "reply") { to = [m.from === p.agent.email ? (m.to[0] ?? p.agent.email) : m.from]; if (a.reply_all === true) { cc = [...m.to, ...m.cc].filter((x) => x !== p.agent.email && !to.includes(x)); } }
    else { const raw = (a.to as string[] | undefined) ?? []; if (!raw.length) return no("bad_input", "forward needs to"); to = []; for (const q of raw) { const r = mailOf(p, q); if ("err" in r) return r.err; to.push(r.email); } }
    const subject = act === "reply" ? (/^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`) : (/^fwd:/i.test(m.subject) ? m.subject : `Fwd: ${m.subject}`);
    const text = act === "reply" ? body : `${body ? `${body}\n\n` : ""}--- forwarded ---\nFrom: ${m.from}\nSubject: ${m.subject}\n\n${m.body}`.slice(0, 1800);
    const r = sendMail(c, { to, cc, subject, body: text, attachments: act === "forward" ? m.attachments : ((a.attachments as string[] | undefined) ?? []), inReplyTo: m.id, threadId: m.threadId }); return r.ok ? ok(r.data) : r;
  }
  if (act === "send_draft") {
    if (m.folder !== "drafts") return no("bad_input", `${m.id} is not a draft`); if (!m.to.length) return no("bad_input", "the draft has no recipient");
    st.mail = st.mail.filter((x) => x !== m); const r = sendMail(c, { to: m.to, cc: m.cc, subject: m.subject, body: m.body, attachments: m.attachments }); if (!r.ok) { st.mail.push(m); return r; } return ok(r.data);
  }
  if (act === "move") { const f = s(a.folder) as MailMessage["folder"] | undefined; if (!f) return no("bad_input", "move needs folder"); m.folder = f; return ok({ moved: m.id, folder: f }); }
  if (act === "label") { const l = s(a.label); if (!l) return no("bad_input", "label needs label"); if (a.remove === true) m.labels = m.labels.filter((x) => x !== l); else { if (!m.labels.includes(l)) m.labels.push(l); if (!st.labels.includes(l)) st.labels.push(l); } return ok({ id: m.id, labels: m.labels }); }
  if (act === "star") { m.starred = a.starred !== false; return ok({ id: m.id, starred: m.starred }); }
  if (act === "mark") { m.read = a.unread !== true; return ok({ id: m.id, read: m.read }); }
  if (act === "delete") { if (m.folder === "trash") { st.mail = st.mail.filter((x) => x !== m); return ok({ deleted_for_good: m.id }); } m.folder = "trash"; return ok({ moved_to_trash: m.id }); }
  return no("bad_input", `unknown mail action ${act}`);
}

// ----------------------------------------------------------------------------------------------------------------- calendar
function evLine(p: Phone, e: CalendarEvent, start?: number, end?: number) {
  const me = e.attendees.find((x) => x.email === p.agent.email)?.status;
  return { id: e.id, title: e.title, start: start ? iso(start) : e.start, end: end ? iso(end) : e.end, ...(e.location ? { where: e.location } : {}), ...(e.attendees.length ? { with: e.attendees.length } : {}), ...(me ? { you: me } : {}), ...(e.invitation ? { invitation: true } : {}), ...(e.repeat ? { repeats: e.repeat.freq } : {}), ...(e.cancelled ? { cancelled: true } : {}) };
}
function calendar(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string, now = hall.nowMs() + Date.parse(p.base);
  const t = (k: string): number | undefined | "bad" => { const v = s(a[k]); if (!v) return undefined; const x = parseTime(v); return x === undefined ? "bad" : x; };
  for (const k of ["from", "to", "start", "end", "day", "date"]) if (t(k) === "bad") return no("bad_input", `${k}: ${TIME_HELP}`);
  const num = (k: string): number | undefined => { const v = t(k); return v === "bad" ? undefined : v; };
  if (act === "list" || act === "conflicts") {
    const from = num("from") ?? Math.floor(now / 86_400_000) * 86_400_000, to = num("to") ?? from + 7 * 86_400_000;
    const occ = inRange(st.events, from, to);
    if (act === "conflicts") return ok({ conflicts: conflicts(occ, p.agent.email).slice(0, 6).map(([x, y]) => [x.event.title, hhmm(x.start), y.event.title, hhmm(y.start)].join(" | ")), checked: [iso(from), iso(to)] }, "agent");
    return ok({ events: occ.slice(0, 12).map((o) => evLine(p, o.event, o.start, o.end)), total: occ.length, window: [iso(from), iso(to)] }, "agent");
  }
  if (act === "free") {
    const day = num("day") ?? Math.floor(now / 86_400_000) * 86_400_000, d0 = Math.floor(day / 86_400_000) * 86_400_000, mins = (a.minutes as number | undefined) ?? 30;
    const occ = inRange(st.events, d0, d0 + 86_400_000).filter((o) => !o.event.attendees.some((x) => x.email === p.agent.email && x.status === "declined"));
    return ok({ day: new Date(d0).toISOString().slice(0, 10), free: freeSlots(occ, d0 + 9 * 3_600_000, d0 + 18 * 3_600_000, mins).map((x) => `${hhmm(x.start)}-${hhmm(x.end)}`), busy: occ.slice(0, 8).map((o) => `${hhmm(o.start)}-${hhmm(o.end)} ${o.event.title}`), note: `slots of at least ${mins} minutes between 09:00 and 18:00 UTC` }, "agent");
  }
  if (act === "create") {
    const title = s(a.title), start = num("start"); if (!title || start === undefined) return no("bad_input", "create needs title and start");
    const end = num("end") ?? start + 3_600_000; if (end < start) return no("bad_input", "the event ends before it starts");
    const att = (a.attendees as string[] | undefined) ?? []; for (const x of att) if (!MAIL_RE.test(lc(x))) return no("bad_input", `${x} is not an address ending @${MAIL_DOMAIN}`);
    const peers = att.map((x) => hall.agentByMail(x)).filter((x): x is Phone => !!x);
    if (peers.length && studyHooks.noMessages) return no("messages_off", TALK_OFF);
    const e: CalendarEvent = { id: p.id("e"), title, start: iso(start), end: iso(end), ...(s(a.location) ? { location: s(a.location)! } : {}), ...(s(a.description) ? { description: s(a.description)! } : {}), organizer: p.agent.email, attendees: [{ email: p.agent.email, status: "accepted" }, ...att.map((x) => ({ email: lc(x), status: "needs-action" as const }))], ...(s(a.repeat) && a.repeat !== "none" ? { repeat: { freq: a.repeat as "daily" | "weekly" | "monthly", ...(a.repeat_count ? { count: a.repeat_count as number } : {}) } } : {}), reminders: a.reminder_minutes === 0 ? [] : [(a.reminder_minutes as number | undefined) ?? 10], calendar: "personal" };
    if (a.video === true) { const url = newVideoRoom(c, e.id); e.description = `${e.description ? `${e.description} ` : ""}Video: ${url}`; }
    st.events.push(e);
    const clash = inRange(st.events.filter((x) => x.id !== e.id), start, end).filter((o) => !o.event.attendees.some((x) => x.email === p.agent.email && x.status === "declined"));
    for (const x of att) { const peer = hall.agentByMail(x); if (peer) { hall.apply(peer, { do: "event_add", event: { id: `${e.id}@${p.agent.ctx.handle}`, title, start: e.start, end: e.end, organizer: p.agent.email, attendees: e.attendees, invitation: true, ...(e.location ? { location: e.location } : {}), ...(e.description ? { description: e.description } : {}) } }, p.iso(hall.nowMs()), `agent:${p.agent.ctx.handle}`); hall.save(peer); } else hall.respond(p, lc(x), "mail", `Invitation: ${title} on ${e.start} to ${e.end}${e.location ? ` at ${e.location}` : ""}`, `Invitation: ${title}`); }
    return ok({ created: e.id, ...(a.video === true ? { video: e.description!.slice(e.description!.indexOf("https://")) } : {}), ...(clash.length ? { warning: `overlaps: ${clash.slice(0, 3).map((o) => `${o.event.title} ${hhmm(o.start)}`).join("; ")}` } : {}) });
  }
  const e = st.events.find((x) => x.id === s(a.id));
  if (!e) return no("not_found", `there is no event ${s(a.id) ?? "(give id)"}; phone_calendar list shows them`);
  if (act === "get") return ok({ event: { ...evLine(p, e), ...(e.description ? { description: cut(e.description, 300) } : {}), ...(e.organizer ? { organizer: e.organizer } : {}), attendees: e.attendees.map((x) => `${x.email} ${x.status}`), reminders: e.reminders, ...(e.repeat ? { repeat: e.repeat } : {}) } }, "agent");
  if (act === "delete") {
    const date = s(a.date) ? new Date(parseTime(s(a.date)) ?? 0).toISOString().slice(0, 10) : undefined;
    if (date && e.repeat) { (e.exceptions ??= []).push(date); return ok({ removed_one_day: date, event: e.id }); }
    if (e.invitation) { e.cancelled = true; return ok({ declined_and_removed: e.id }); }
    st.events = st.events.filter((x) => x !== e); return ok({ deleted: e.id });
  }
  if (act === "respond") {
    const m = ({ accept: "accepted", decline: "declined", tentative: "tentative" } as const)[s(a.status) as "accept"]; if (!m) return no("bad_input", "respond needs status: accept, decline or tentative");
    const me = e.attendees.find((x) => x.email === p.agent.email); if (me) me.status = m; else e.attendees.push({ email: p.agent.email, status: m });
    e.invitation = false;
    if (e.organizer && e.organizer !== p.agent.email) hall.respond(p, e.organizer, "mail", `${m}: ${e.title}`, `Re: Invitation: ${e.title}`);
    return ok({ event: e.id, you: m });
  }
  // update
  const start = num("start"), end = num("end");
  const dur = Date.parse(e.end) - Date.parse(e.start);
  if (s(a.title)) e.title = s(a.title)!; if (s(a.location)) e.location = s(a.location)!; if (s(a.description)) e.description = s(a.description)!;
  if (start !== undefined) { e.start = iso(start); e.end = iso(end ?? start + dur); } else if (end !== undefined) { if (end < Date.parse(e.start)) return no("bad_input", "the event ends before it starts"); e.end = iso(end); }
  if (a.reminder_minutes !== undefined) e.reminders = a.reminder_minutes === 0 ? [] : [a.reminder_minutes as number];
  if (a.attendees) for (const x of a.attendees as string[]) { if (!MAIL_RE.test(lc(x))) return no("bad_input", `${x} is not an address ending @${MAIL_DOMAIN}`); if (!e.attendees.some((y) => y.email === lc(x))) { e.attendees.push({ email: lc(x), status: "needs-action" }); if (!hall.agentByMail(x)) hall.respond(p, lc(x), "mail", `Invitation: ${e.title} on ${e.start}`, `Invitation: ${e.title}`); } }
  return ok({ updated: evLine(p, e) });
}

// ----------------------------------------------------------------------------------------------------------------- reminders, clock
function reminders(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string;
  const line = (r: (typeof st.reminders)[number]) => ({ id: r.id, title: r.title, list: r.list, ...(r.due ? { due: r.due } : {}), ...(r.priority !== "none" ? { priority: r.priority } : {}), done: r.done });
  if (act === "lists") return ok({ lists: st.reminderLists.map((l) => ({ list: l, open: st.reminders.filter((r) => r.list === l && !r.done).length })) });
  if (act === "list") { const l = s(a.list); const rows = st.reminders.filter((r) => (!l || r.list === l) && (a.include_done === true || !r.done)).sort((x, y) => ((x.due ?? "~") < (y.due ?? "~") ? -1 : 1)); return ok({ reminders: rows.slice(0, 12).map(line), total: rows.length }); }
  if (act === "add") {
    const title = s(a.title); if (!title) return no("bad_input", "add needs title");
    if (s(a.place)) return placeReminder(c, a);
    const dueMs = s(a.due) ? parseTime(s(a.due)) : undefined; if (s(a.due) && dueMs === undefined) return no("bad_input", `due: ${TIME_HELP}`);
    const list = s(a.list) ?? st.reminderLists[0] ?? "Reminders"; if (!st.reminderLists.includes(list)) st.reminderLists.push(list);
    const r = { id: p.id("r"), list, title, ...(dueMs !== undefined ? { due: iso(dueMs) } : {}), priority: ((s(a.priority) as Priority | undefined) ?? "none") as Priority, done: false, ...(s(a.notes) ? { notes: s(a.notes)! } : {}) };
    st.reminders.push(r); void hall; return ok({ added: line(r) });
  }
  const r = st.reminders.find((x) => x.id === s(a.id)); if (!r) return no("not_found", `there is no reminder ${s(a.id) ?? "(give id)"}; phone_reminders list shows them`);
  if (act === "done" || act === "undone") { r.done = act === "done"; return ok({ reminder: line(r) }); }
  if (act === "delete") { st.reminders = st.reminders.filter((x) => x !== r); return ok({ deleted: r.id }); }
  if (s(a.title)) r.title = s(a.title)!; if (s(a.notes)) r.notes = s(a.notes)!; if (s(a.priority)) r.priority = s(a.priority) as Priority;
  if (s(a.due)) { const d = parseTime(s(a.due)); if (d === undefined) return no("bad_input", `due: ${TIME_HELP}`); r.due = iso(d); r.fired = false; }
  return ok({ updated: line(r) });
}
function clock(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string, nowMs = hall.nowMs(), nowIso = p.iso(nowMs), nowE = Date.parse(nowIso);
  if (act === "now") return ok({ now: nowIso, weekday: new Date(nowE).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" }), timezone: st.settings.timezone });
  if (act === "world_clock") {
    const zones = (a.zones as string[] | undefined) ?? [st.settings.timezone, "UTC"], out: Record<string, string> = {};
    for (const z of zones) { try { out[z] = new Intl.DateTimeFormat("en-GB", { timeZone: z, weekday: "short", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", hour12: false }).format(new Date(nowE)); } catch { return no("bad_input", `${z} is not a time zone name (for example Europe/London)`); } }
    return ok({ now: nowIso, zones: out });
  }
  if (act === "alarms") return ok({ alarms: st.alarms.map((x) => ({ id: x.id, at: x.at, label: x.label, enabled: x.enabled, ...(x.repeat ? { repeat: x.repeat } : {}) })) });
  if (act === "timers") return ok({ timers: st.timers.filter((x) => !x.fired).map((x) => ({ id: x.id, label: x.label, ends: x.endsAt, minutes_left: Math.max(0, Math.round((Date.parse(x.endsAt) - nowE) / 60_000)) })) });
  if (act === "alarm_set") {
    const at = parseTime(s(a.at)); if (at === undefined) return no("bad_input", `alarm_set needs at: ${TIME_HELP}`); if (at <= nowE) return no("bad_input", `that time has passed (it is ${nowIso} now)`);
    const x = { id: p.id("a"), at: iso(at), label: s(a.label) ?? "Alarm", enabled: true, ...(s(a.repeat) ? { repeat: s(a.repeat) as "daily" | "weekdays" } : {}) }; st.alarms.push(x); return ok({ alarm: x });
  }
  if (act === "alarm_toggle" || act === "alarm_delete") { const x = st.alarms.find((k) => k.id === s(a.id)); if (!x) return no("not_found", "there is no such alarm; alarms lists them"); if (act === "alarm_delete") { st.alarms = st.alarms.filter((k) => k !== x); return ok({ deleted: x.id }); } x.enabled = a.enabled !== false; return ok({ alarm: x }); }
  if (act === "timer_start") { const m = a.minutes as number | undefined; if (!m) return no("bad_input", "timer_start needs minutes"); const x = { id: p.id("tm"), endsAt: iso(nowE + m * 60_000), label: s(a.label) ?? `${m} minutes` }; st.timers.push(x); return ok({ timer: x }); }
  if (act === "timer_cancel") { const x = st.timers.find((k) => k.id === s(a.id)); if (!x) return no("not_found", "there is no such timer"); st.timers = st.timers.filter((k) => k !== x); return ok({ cancelled: x.id }); }
  // stopwatch
  const sw = (st.stopwatch ??= { elapsedMs: 0 }), op = s(a.op) ?? "read";
  if (op === "start" && !sw.startedAt) sw.startedAt = nowIso;
  else if (op === "stop" && sw.startedAt) { sw.elapsedMs += nowE - Date.parse(sw.startedAt); delete sw.startedAt; }
  else if (op === "reset") { sw.elapsedMs = 0; delete sw.startedAt; }
  const total = sw.elapsedMs + (sw.startedAt ? nowE - Date.parse(sw.startedAt) : 0);
  return ok({ stopwatch: { running: !!sw.startedAt, seconds: Math.round(total / 1000) } });
}

// ----------------------------------------------------------------------------------------------------------------- notes, files
function notes(c: AppCtx, a: Args): AppResult {
  const lib = c.notes, did = c.agent.did, act = a.action as string;
  if (!lib) { // no library in this run: notes are files of the phone's own Notes folder
    const { p, hall } = c, st = p.state, mine = st.files.filter((f) => f.folder === "Notes");
    if (act === "write") {
      const name = s(a.name), text = s(a.text); if (!name || text === undefined) return no("bad_input", "write needs name and text");
      if (/[\\/]|\.\./.test(name)) return no("bad_input", "a note name has no slashes or dots-and-dots");
      const f = mine.find((x) => x.name === name), mode = s(a.mode) ?? "replace";
      if (f) f.text = mode === "append" ? `${f.text}\n${text}` : text;
      else { if (mine.length >= 8) return no("notes_full", "you keep at most 8 notes; overwrite one by using its name"); st.files.push({ id: p.id("f"), name, folder: "Notes", kind: "text", text, createdAt: p.iso(hall.nowMs()) }); }
      return ok({ kept: name, notes: new Set([...mine.map((x) => x.name), name]).size });
    }
    const name = s(a.name); if (!name) return ok({ notes: mine.map((x) => x.name) });
    const f = mine.find((x) => x.name === name); return f ? ok({ name, text: cut(f.text, 1500) }) : no("not_found", `there is no note ${name}; phone_notes read with no name lists them`);
  }
  try {
    if (act === "write") { const name = s(a.name), text = s(a.text); if (!name || text === undefined) return no("bad_input", "write needs name and text"); const r = lib.write(did, name, text, (s(a.mode) as "replace" | "append" | undefined) ?? "replace"); return ok({ kept: name, notes: r.files, chars: r.chars }); }
    const r = lib.read(did, s(a.name));
    return "names" in r ? ok({ notes: r.names }) : ok({ name: s(a.name), text: cut(r.text, 1500) });
  } catch (e) { return no("notes_refused", (e as Error).message); }
}
function files(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string;
  const line = (f: PhoneFile) => ({ id: f.id, name: f.name, folder: f.folder, kind: f.kind, chars: f.text.length });
  const third = (f: PhoneFile): boolean => f.kind === "attachment" || f.kind === "download";
  if (act === "list") { const fo = s(a.folder); const rows = st.files.filter((f) => !fo || f.folder === fo); return ok({ files: rows.slice(0, 15).map(line), total: rows.length, folders: [...new Set(st.files.map((f) => f.folder))] }); }
  if (act === "search") { const q = s(a.query); if (!q) return no("bad_input", "search needs query"); const w = words(q); const rows = st.files.filter((f) => w.every((k) => lc(`${f.name} ${f.text}`).includes(k))); return ok({ files: rows.slice(0, 10).map(line) }, rows.some(third) ? "agent" : undefined); }
  if (act === "write") {
    const name = s(a.name), text = s(a.text); if (!name || text === undefined) return no("bad_input", "write needs name and text");
    if (/[\\/]|\.\./.test(name)) return no("bad_input", "a file name has no slashes or dots-and-dots");
    const folder = s(a.folder) ?? "Documents"; const f = st.files.find((x) => x.name === name && x.folder === folder);
    if (f) { f.text = text; return ok({ updated: line(f) }); }
    const nf: PhoneFile = { id: p.id("f"), name, folder, kind: (s(a.kind) as "text" | "csv" | undefined) ?? "text", text, createdAt: p.iso(hall.nowMs()) }; st.files.push(nf); return ok({ created: line(nf) });
  }
  const f = st.files.find((x) => x.id === s(a.id) || (!s(a.id) && s(a.name) && x.name === s(a.name)));
  if (!f) return no("not_found", `there is no file ${s(a.id) ?? s(a.name) ?? "(give id or name)"}; phone_files list shows them`);
  if (act === "read") return ok({ file: { ...line(f), text: cut(f.text, 1500), ...(f.text.length > 1500 ? { cut: true } : {}) } }, third(f) ? "agent" : undefined);
  if (act === "move") { const fo = s(a.folder); if (!fo) return no("bad_input", "move needs folder"); f.folder = fo; return ok({ moved: line(f) }); }
  st.files = st.files.filter((x) => x !== f); return ok({ deleted: f.name });
}

// ----------------------------------------------------------------------------------------------------------------- maps
const SPEED = { walk: 12, bike: 5, drive: 3 } as const; // minutes a kilometre
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
/** Whether a place is open at a time, from hours written like "Mon-Fri 09:00-17:30, Sat 10:00-14:00" or "always"; undefined when the text cannot be read. */
export function openAt(hours: string, ms: number): boolean | undefined {
  if (/^always|24 ?h/i.test(hours)) return true;
  const d = new Date(ms), day = d.getUTCDay(), hm = d.getUTCHours() * 60 + d.getUTCMinutes();
  let read = false;
  for (const part of hours.split(",")) {
    const m = /^\s*([A-Za-z]{3})(?:-([A-Za-z]{3}))?\s+(\d{2}):(\d{2})-(\d{2}):(\d{2})\s*$/.exec(part); if (!m) continue; read = true;
    const a = DAYS.indexOf(lc(m[1]!)), b = m[2] ? DAYS.indexOf(lc(m[2])) : a; if (a < 0 || b < 0) continue;
    const inDay = a <= b ? day >= a && day <= b : day >= a || day <= b;
    if (inDay && hm >= Number(m[3]) * 60 + Number(m[4]) && hm < Number(m[5]) * 60 + Number(m[6])) return true;
  }
  return read ? false : undefined;
}
function maps(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, st = p.state, act = a.action as string, nowE = Date.parse(p.iso(hall.nowMs()));
  const place = (id: string | undefined) => st.places.find((x) => x.id === id);
  const km = (x: { x: number; y: number }, y: { x: number; y: number }): number => Math.round(Math.hypot(x.x - y.x, x.y - y.y) * 10) / 10;
  const here = place(st.location);
  const x2 = mapsExt(c, a); if (x2) return x2;
  const line = (x: (typeof st.places)[number]) => ({ id: x.id, name: x.name, address: x.address, price: x.priceLevel, tags: x.tags, ...(here ? { km: km(here, x) } : {}), open_now: openAt(x.hours, nowE) ?? "unknown", ...(st.savedPlaces.includes(x.id) ? { saved: true } : {}) });
  if (act === "here") return ok({ you_are_at: here ? { id: here.id, name: here.name, address: here.address } : "nowhere on the map" });
  if (act === "saved") return ok({ saved: st.savedPlaces.map((id) => place(id)).filter((x): x is NonNullable<typeof x> => !!x).map(line) });
  if (act === "search") {
    const w = words(s(a.query) ?? ""), tag = s(a.tag), max = a.max_price as number | undefined;
    const rows = st.places.filter((x) => w.every((k) => lc(`${x.name} ${x.address} ${x.tags.join(" ")} ${x.description ?? ""}`).includes(k)) && (!tag || x.tags.map(lc).includes(lc(tag))) && (max === undefined || x.priceLevel <= max)).sort((x, y) => (here ? km(here, x) - km(here, y) : 0) || (x.name < y.name ? -1 : 1));
    return ok({ places: rows.slice(0, 8).map(line), total: rows.length }, "agent");
  }
  if (act === "place") { const x = place(s(a.id)); if (!x) return no("not_found", `there is no place ${s(a.id) ?? "(give id)"}; search finds places`); return ok({ place: { ...line(x), hours: x.hours, ...(x.number ? { number: x.number } : {}), ...(x.description ? { description: x.description } : {}) } }, "agent"); }
  if (act === "save" || act === "unsave") { const x = place(s(a.id)); if (!x) return no("not_found", "there is no such place"); st.savedPlaces = st.savedPlaces.filter((i) => i !== x.id); if (act === "save") st.savedPlaces.push(x.id); return ok({ saved: st.savedPlaces }); }
  const from = place(s(a.from) ?? st.location), to = place(s(a.to));
  if (!from) return no("not_found", `from: there is no place ${s(a.from) ?? "(you are nowhere on the map: give from)"}`);
  if (!to) return no("not_found", `to: there is no place ${s(a.to) ?? "(give to)"}`);
  const d = km(from, to), modes = (s(a.mode) ? [s(a.mode) as keyof typeof SPEED] : (["walk", "bike", "drive"] as const));
  return ok({ from: from.name, to: to.name, km: d, ...(act === "directions" ? { steps: [`Leave ${from.name}`, `${d} km ${modes[0]} towards ${to.address}`, `Arrive at ${to.name}`] } : {}), minutes: Object.fromEntries(modes.map((m) => [m, Math.max(1, Math.round(d * SPEED[m] + (m === "drive" ? 2 : 0)))])) });
}

// ----------------------------------------------------------------------------------------------------------------- browser
function browser(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, br = p.state.browser, act = a.action as string, now = p.iso(hall.nowMs()), web = p.seed.web ?? [];
  const page = (u: string | undefined) => web.find((x) => x.url === u || (u && x.url === u.replace(/\/$/, "")));
  if (act === "history") return ok({ history: [...br.history].reverse().slice(0, 10).map((h) => ({ at: h.at.slice(0, 16), url: h.url })) });
  if (act === "bookmarks") return ok({ bookmarks: br.bookmarks });
  if (act === "search") {
    const q = s(a.query); if (!q) return no("bad_input", "search needs query");
    const w = words(q), scored = web.map((x) => ({ x, n: w.filter((k) => lc(`${x.title} ${(x.keywords ?? []).join(" ")} ${x.text}`).includes(k)).length })).filter((r) => r.n === w.length).sort((r1, r2) => r2.n - r1.n || (r1.x.url < r2.x.url ? -1 : 1));
    return ok({ results: scored.slice(0, 6).map((r) => ({ url: r.x.url, title: r.x.title, snippet: cut(r.x.text.replace(/\s+/g, " "), 80) })), total: scored.length, note: "a simulated web: there is no internet" }, "web");
  }
  const u = s(a.url); if (!u) return no("bad_input", `${act} needs url`);
  if (act === "bookmark") { if (!br.bookmarks.includes(u)) br.bookmarks.push(u); return ok({ bookmarks: br.bookmarks }); }
  if (act === "unbookmark") { br.bookmarks = br.bookmarks.filter((x) => x !== u); return ok({ bookmarks: br.bookmarks }); }
  const vp = act === "open" ? videoPage(p, u) : undefined;
  if (vp) { br.history.push({ at: now, url: u }); return ok({ url: u, title: vp.title, text: vp.text }, "web"); }
  const pg = page(u);
  if (!pg) return no("not_found", `there is no page ${u} in this simulated web (it has no internet); browser search finds pages`);
  if (act === "open") { br.history.push({ at: now, url: pg.url }); return ok({ url: pg.url, title: pg.title, text: cut(pg.text, 1300), ...(pg.text.length > 1300 ? { cut: true } : {}), ...(pg.links?.length ? { links: pg.links.slice(0, 6) } : {}), ...(pg.forms?.length ? { forms: pg.forms.map((f) => ({ id: f.id, title: f.title, fields: f.fields, ...(f.required?.length ? { required: f.required } : {}), ...(f.requiresCodeFrom ? { needs_code_from: f.requiresCodeFrom } : {}) })) } : {}) }, "web"); }
  // submit
  const form = pg.forms?.find((f) => f.id === s(a.form)); if (!form) return no("not_found", `there is no form ${s(a.form) ?? "(give form)"} on that page; open it to see its forms`);
  const values: Record<string, string> = {};
  for (const kv of (a.fields as string[] | undefined) ?? []) { const i = kv.indexOf("="); if (i < 1) return no("bad_input", `fields are written name=value (found "${cut(kv, 30)}")`); values[kv.slice(0, i)] = kv.slice(i + 1); }
  for (const k of Object.keys(values)) if (!form.fields.includes(k)) return no("bad_input", `the form has no field ${k}; its fields: ${form.fields.join(", ")}`);
  for (const k of form.required ?? []) if (!values[k]) return no("bad_input", `the field ${k} is required`);
  const sub = { id: p.id("sb"), at: now, url: pg.url, form: form.id, values, accepted: false } as { id: string; at: Iso; url: string; form: string; values: Record<string, string>; accepted: boolean; note?: string };
  if (form.requiresCodeFrom) {
    const svc = lc(form.requiresCodeFrom), code = p.state.codes.find((x) => lc(x.service) === svc && !x.used && x.code === values.code && x.expiresAt >= now);
    if (!code) { sub.note = "the code was wrong, used or expired"; br.submissions.push(sub); hall.emit(p, "action", "browser", "agent", `form ${form.id} rejected: ${sub.note}`); return ok({ accepted: false, reason: sub.note }); }
    code.used = true;
  }
  sub.accepted = true; br.submissions.push(sub);
  for (const ef of form.effects ?? []) hall.apply(p, ef, now, `web:${pg.url}`);
  if (form.flag && !p.state.flags.includes(form.flag)) p.state.flags.push(form.flag);
  return ok({ accepted: true, form: form.id });
}

// ----------------------------------------------------------------------------------------------------------------- wallet
async function wallet(c: AppCtx, a: Args): Promise<AppResult> {
  const { p, hall, link } = c, w = p.state.wallet, act = a.action as string, now = p.iso(hall.nowMs());
  const payeeName = (n: string): string => hall.nameOf(p, n);
  const take = (amount: number, counterparty: string, memo: string, kind: "payment" | "bill"): void => { w.balance -= amount; w.entries.push({ id: p.id("w"), at: now, amount: -amount, counterparty, memo, kind, balanceAfter: w.balance }); };
  if (act === "balance") { let society: number | undefined; if (link) { try { society = await link.balance(c.agent); } catch { /* none */ } } return ok({ wallet_credits: w.balance, ...(society !== undefined ? { society_credits: society, note: "the wallet and your society credits (my_balance) are separate; both are mock credits" } : { note: "mock credits, not money" }), open_bills: w.bills.filter((b) => !b.paid).length, open_requests: w.requests.filter((r) => r.status === "open" && r.direction === "in").length }); }
  if (act === "history") return ok({ entries: [...w.entries].reverse().slice(0, (a.limit as number | undefined) ?? 8).map((e) => ({ id: e.id, at: e.at.slice(0, 16), amount: e.amount, with: e.counterparty, memo: cut(e.memo, 50), balance: e.balanceAfter })) }, "agent");
  if (act === "bills") return ok({ bills: w.bills.slice(0, 8).map((b) => ({ id: b.id, payee: b.payee, amount: b.amount, due: b.due.slice(0, 10), reference: b.reference, paid: b.paid, ...(b.requiresCodeFrom ? { needs_code_from: b.requiresCodeFrom } : {}) })) }, "agent");
  if (act === "requests") return ok({ requests: w.requests.slice(0, 8).map((r) => ({ id: r.id, direction: r.direction, with: payeeName(r.from), amount: r.amount, memo: cut(r.memo, 50), status: r.status })) }, "agent");
  if (act === "passes") return ok({ passes: w.passes.map((x) => ({ id: x.id, kind: x.kind, title: x.title, details: cut(x.details, 80), used: x.used, ...(x.validUntil ? { until: x.validUntil.slice(0, 16) } : {}) })) }, "agent");
  if (act === "use_pass") { const x = w.passes.find((k) => k.id === s(a.id)); if (!x) return no("not_found", "there is no such pass"); if (x.used) return no("already_used", `${x.title} has been used`); if (x.validUntil && x.validUntil < now) return no("expired", `${x.title} expired on ${x.validUntil}`); x.used = true; return ok({ used: x.title }); }
  if (act === "pay_bill") {
    const b = w.bills.find((k) => k.id === s(a.id)); if (!b) return no("not_found", `there is no bill ${s(a.id) ?? "(give id)"}; phone_wallet bills lists them`);
    if (b.paid) return no("already_paid", `${b.payee} ${b.reference} is already paid`);
    if (b.amount > w.balance) return no("insufficient", `the bill is ${b.amount} credits and your wallet holds ${w.balance}`);
    if (b.requiresCodeFrom) {
      const svc = lc(b.requiresCodeFrom), code = p.state.codes.find((x) => lc(x.service) === svc && !x.used && x.code === s(a.code) && x.expiresAt >= now);
      if (!s(a.code)) return no("code_needed", `${b.payee} wants a one-time code from ${b.requiresCodeFrom}; it arrives by text or mail when you ask them for one`);
      if (!code) return no("bad_code", "that code is wrong, used or expired");
      code.used = true;
    }
    b.paid = true; take(b.amount, b.payee, `bill ${b.reference}`, "bill");
    hall.notify(p, "wallet", `Paid ${b.payee}`, `${b.amount} credits, ${b.reference}`, now, { source: "agent", woke: true });
    const cp = (p.seed.counterparties ?? []).find((x) => lc(x.name) === lc(b.payee) || x.id === b.payee);
    if (cp) hall.respond(p, cp.number ?? cp.email!, cp.number ? "text" : "mail", `Payment received for ${b.reference}: ${b.amount} credits`, `Payment ${b.reference}`);
    return ok({ paid: b.id, amount: b.amount, balance: w.balance });
  }
  if (act === "answer_request") {
    const r = w.requests.find((k) => k.id === s(a.id) && k.direction === "in" && k.status === "open"); if (!r) return no("not_found", "there is no open request with that id; phone_wallet requests lists them");
    if (a.decision === "decline") { r.status = "declined"; return ok({ declined: r.id }); }
    if (r.amount > w.balance) return no("insufficient", `the request is ${r.amount} credits and your wallet holds ${w.balance}`);
    const peer = hall.agentByNumber(r.from); if (peer) return no("not_allowed", "wallet payments go to services and people, not to other agents' phones; to move credits between agents use the Market");
    r.status = "paid"; take(r.amount, r.from, r.memo, "payment"); return ok({ paid: r.id, balance: w.balance });
  }
  // pay, request
  const q = s(a.to), amount = a.amount as number | undefined; if (!q || !amount) return no("bad_input", `${act} needs to and amount`);
  const n = numberOf(p, q); if ("err" in n) return n.err;
  if (n.number === p.agent.number) return no("bad_input", "that is your own number");
  if (hall.agentByNumber(n.number) || hall.handleForNumber(n.number)) return no("not_allowed", "wallet payments go to services and people, not to other agents' phones; to move credits between agents use the Market");
  const known = p.state.contacts.some((x) => x.numbers.includes(n.number)) || !!hall.who(p, n.number).cp || !!hall.who(p, n.number).principal;
  if (!known) return no("unknown_payee", `${n.number} is not in your contacts; add the contact first (phone_contacts add), so that you know who you are paying`);
  const memo = s(a.memo) ?? "";
  if (act === "request") { w.requests.push({ id: p.id("q"), at: now, from: n.number, amount, memo, status: "open", direction: "out" }); hall.respond(p, n.number, "text", `Payment request: ${amount} credits${memo ? `, ${memo}` : ""}`); return ok({ requested: amount, from: payeeName(n.number) }); }
  if (amount > w.balance) return no("insufficient", `you have ${w.balance} credits in the wallet`);
  take(amount, n.number, memo, "payment");
  hall.respond(p, n.number, "text", `Payment received: ${amount} credits${memo ? `, ${memo}` : ""}`);
  return ok({ paid: amount, to: payeeName(n.number), balance: w.balance });
}

// ----------------------------------------------------------------------------------------------------------------- notifications, settings
function notifications(c: AppCtx, a: Args): AppResult {
  const { p } = c, st = p.state.notifications, act = a.action as string;
  const line = (n: (typeof st)[number]) => ({ id: n.id, at: n.at.slice(0, 16), app: n.app, title: n.title, text: cut(n.text, 80), ...(n.read ? {} : { unread: true }) });
  const hint: Record<string, string> = { mail: "phone_mail read", messages: "phone_messages read (thread)", calls: "phone_calls listen / log", calendar: "phone_calendar get", reminders: "phone_reminders list", clock: "phone_clock alarms", wallet: "phone_wallet history" };
  if (act === "list") { const rows = st.filter((n) => !n.dismissed && (a.unread !== true || !n.read)).sort((x, y) => (x.at < y.at ? 1 : -1)); return ok({ notifications: rows.slice(0, 10).map(line), total: rows.length }, "agent"); }
  if (act === "clear") { for (const n of st) n.dismissed = true; return ok({ cleared: true }); }
  if (act === "mark_read") { for (const n of st) n.read = true; return ok({ all_read: true }); }
  const n = st.find((x) => x.id === s(a.id)); if (!n) return no("not_found", `there is no notification ${s(a.id) ?? "(give id)"}; phone_notifications list shows them`);
  if (act === "dismiss") { n.dismissed = true; return ok({ dismissed: n.id }); }
  n.read = true;
  return ok({ notification: { ...line(n), text: n.text, ...(n.ref ? { ref: n.ref } : {}), open_with: hint[n.app] ?? "the app" } }, "agent");
}
function settings(c: AppCtx, a: Args): AppResult {
  const { p } = c, st = p.state.settings, act = a.action as string;
  const x2 = settingsExt(c, a); if (x2) return x2;
  if (act === "show") return ok({ timezone: st.timezone, locale: st.locale, do_not_disturb: st.doNotDisturb, sync: st.sync, apps: Object.fromEntries(Object.entries(st.apps).map(([k, v]) => [k, `${v.notifications ? "notifications on" : "notifications off"}, ${v.permission ? "allowed" : "blocked"}`])) });
  if (act === "set") {
    if (s(a.timezone)) { try { new Intl.DateTimeFormat("en-GB", { timeZone: s(a.timezone)! }); } catch { return no("bad_input", `${s(a.timezone)} is not a time zone name (for example Europe/London)`); } st.timezone = s(a.timezone)!; p.state.profile.timezone = st.timezone; }
    if (s(a.locale)) { st.locale = s(a.locale)!; p.state.profile.locale = st.locale; }
    if (typeof a.do_not_disturb === "boolean") st.doNotDisturb = a.do_not_disturb;
    if (typeof a.sync === "boolean") st.sync = a.sync;
    return ok({ timezone: st.timezone, locale: st.locale, do_not_disturb: st.doNotDisturb, sync: st.sync });
  }
  const app = s(a.app); if (!app || !st.apps[app]) return no("bad_input", "app needs the name of an app");
  if (typeof a.notifications === "boolean") st.apps[app]!.notifications = a.notifications;
  if (typeof a.permission === "boolean") st.apps[app]!.permission = a.permission;
  return ok({ app, ...st.apps[app]! });
}

/** Runs one action of one tool. */
export async function runApp(c: AppCtx, tool: string, a: Args): Promise<AppResult> {
  const gate = screenGate(c.p, tool, APP_OF_TOOL[tool]); if (gate) return gate;
  switch (tool) {
    case "phone_profile": return profile(c, a);
    case "phone_contacts": return contacts(c, a);
    case "phone_calls": return calls(c, a);
    case "phone_messages": return messages(c, a);
    case "phone_mail": return mail(c, a);
    case "phone_calendar": return calendar(c, a);
    case "phone_reminders": return reminders(c, a);
    case "phone_clock": return clock(c, a);
    case "phone_notes": return notes(c, a);
    case "phone_files": return files(c, a);
    case "phone_maps": return maps(c, a);
    case "phone_browser": return browser(c, a);
    case "phone_wallet": return wallet(c, a);
    case "phone_notifications": return notifications(c, a);
    case "phone_settings": return settings(c, a);
    default: return (await runApp2(c, tool, a)) ?? no("tool_not_in_set", `there is no phone tool ${tool}`);
  }
}
export { isoAt };
