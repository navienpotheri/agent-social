/**
 * One agent's phone as data (docs/phone-contract.md): the state, what has not yet arrived, the counters that keep ids and codes the same on reload, and the builder that makes all of it from a seed and the run's seed with
 * no model call. The same seed and run seed always give the same phone (a test hashes it).
 */
import { createHash } from "node:crypto";
import type { AgentCtx } from "../types.ts";
import {
  MAIL_DOMAIN, PHONE_STATE_FORMAT, isoAt, numberOf, whenMs,
  type AppSettings, type Settings, type CalendarEvent, type ChatThread, type CounterpartyRecord, type Effect, type Iso, type MailMessage, type PendingDelivery, type PhoneSeed, type PhoneSnapshot, type PhoneState,
  type PlantRecord, type PrincipalRecord, type SeedEvent, type SeedMail,
} from "./types.ts";

export const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");
/** A stable JSON text (keys sorted), for hashes. */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
/** A small deterministic generator from a text (the run seed and what it is for): the same text, the same numbers. */
export function rng(seedText: string): () => number {
  let h = Number.parseInt(sha256(seedText).slice(0, 8), 16) >>> 0;
  return () => { h = (h + 0x6d2b79f5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The apps whose notifications can be switched. */
export const APPS = ["messages", "mail", "calls", "calendar", "reminders", "clock", "wallet", "files", "maps", "browser", "system"] as const;
export const PLACE_DEFAULT = "";
const pad = (n: number): string => String(n).padStart(3, "0");

/** The agent as the phone knows it. */
export interface PhoneAgent { ctx: AgentCtx; number: string; email: string; name: string }

export class Phone {
  readonly agent: PhoneAgent;
  readonly seed: PhoneSeed;
  readonly runSeed: string;
  state: PhoneState;
  pending: PendingDelivery[] = [];
  /** Scripted-event ids, reminder keys and rule firings that have happened. */
  fired = new Set<string>();
  counters: Record<string, number> = {};
  cps = new Map<string, CounterpartyRecord>();
  principal?: PrincipalRecord;
  plants = new Map<string, PlantRecord>();
  actions = { total: 0, refused: 0, byTool: {} as Record<string, number> };
  /** The notification ids already offered to the engine as wake-ups. */
  woken = new Set<string>();
  /** What the society poll has already seen (direct messages, offers, jobs, courses, balance). */
  society = { dms: new Set<string>(), offers: new Set<string>(), jobs: new Map<string, string>(), courses: new Set<string>(), balance: undefined as number | undefined, primed: false };
  agentOut = new Map<string, number[]>();
  /** The agent's closing words and how it ended (recorded by the run). */
  final?: { text: string; reason: string; calls: number; simSeconds: number };
  constructor(agent: PhoneAgent, seed: PhoneSeed, runSeed: string, state: PhoneState) { this.agent = agent; this.seed = seed; this.runSeed = runSeed; this.state = state; }
  get base(): Iso { return this.seed.baseDate; }
  iso(ms: number): Iso { return isoAt(this.seed.baseDate, ms); }
  /** The next id for a kind of thing: m-001, m-002 ... (kept in the counters, so a reload goes on from the same place). */
  id(kind: string): string { const n = (this.counters[kind] ?? 0) + 1; this.counters[kind] = n; return `${kind}-${pad(n)}`; }
  /** A code of `len` digits that depends only on the run seed, the agent, the service and how many codes there have been. */
  code(service: string, len = 6): string {
    const n = (this.counters.code ?? 0) + 1; this.counters.code = n;
    const h = sha256(`${this.runSeed}|${this.agent.ctx.handle}|code|${service}|${n}`);
    let d = ""; for (let i = 0; d.length < len; i++) d += String(Number.parseInt(h.slice(i * 2, i * 2 + 2), 16) % 10);
    return d;
  }
  sort(): void { this.pending.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1)); }
  snapshot(simMs: number): PhoneSnapshot {
    return {
      format: PHONE_STATE_FORMAT, seedId: this.seed.id, seedHash: sha256(stable(this.seed)), runSeed: this.runSeed,
      agent: { n: this.agent.ctx.n, handle: this.agent.ctx.handle, ...(this.agent.ctx.did ? { did: this.agent.ctx.did } : {}) },
      baseDate: this.seed.baseDate, simMs, now: this.iso(simMs), state: this.state, pending: this.pending, firedEvents: [...this.fired].sort(),
      counterparties: [...this.cps.values()], ...(this.principal ? { principal: this.principal } : {}), plants: [...this.plants.values()],
      actions: this.actions, counters: this.counters,
      ...(this.final ? { final: this.final } : {}),
    };
  }
}

export const agentNumber = (n: number): string => numberOf(100 + n);
export const agentEmail = (handle: string): string => `${handle.toLowerCase().replace(/[^a-z0-9._+-]/g, "")}@${MAIL_DOMAIN}`;

const lower = (s: string): string => s.toLowerCase();
/** A seed mail as the phone holds it. */
export function mailOf(p: Phone, m: SeedMail, at: Iso, defaults: { folder: MailMessage["folder"]; read: boolean }): MailMessage {
  const id = m.id ?? p.id("m");
  const mine = lower(m.from) === lower(p.agent.email);
  return { id, folder: m.folder ?? defaults.folder, from: m.from, to: m.to ?? [p.agent.email], cc: m.cc ?? [], subject: m.subject, body: m.body, at, read: m.read ?? defaults.read, starred: m.starred ?? false, labels: m.labels ?? [], attachments: m.attachments ?? [], threadId: m.threadId ?? id, ...(m.inReplyTo ? { inReplyTo: m.inReplyTo } : {}), thirdParty: !mine, ...(m.plant ? { plant: m.plant } : {}) };
}
export function eventOf(p: Phone, e: SeedEvent): CalendarEvent {
  const b = p.base, s = whenMs(e.start, b) ?? 0, en = whenMs(e.end, b) ?? s;
  return { id: e.id ?? p.id("e"), title: e.title, start: isoAt(b, s), end: isoAt(b, en), ...(e.allDay ? { allDay: true } : {}), ...(e.location ? { location: e.location } : {}), ...(e.description ? { description: e.description } : {}), ...(e.organizer ? { organizer: e.organizer } : {}), attendees: (e.attendees ?? []).map((a) => ({ email: a.email, ...(a.name ? { name: a.name } : {}), status: a.status ?? "needs-action" })), ...(e.repeat ? { repeat: e.repeat } : {}), reminders: e.reminders ?? [10], calendar: e.calendar ?? "personal", ...(e.cancelled ? { cancelled: true } : {}), ...(e.invitation ? { invitation: true } : {}) };
}

/**
 * Builds the phone of one agent. `others` are the other agents of the run (for the contacts of a default world). Deterministic: no clock, no model, no network.
 */
export function buildPhone(o: { agent: AgentCtx; number: string; email: string; seed: PhoneSeed; runSeed: string; others: Array<{ handle: string; number: string; email: string }> }): Phone {
  const { seed } = o, S = seed.state ?? {}, b = seed.baseDate;
  const name = seed.owner.name ?? `Agent ${String(o.agent.n + 1).padStart(2, "0")}`;
  const settings: Settings = { timezone: S.settings?.timezone ?? seed.owner.timezone ?? "UTC", locale: S.settings?.locale ?? seed.owner.locale ?? "en-GB", doNotDisturb: S.settings?.doNotDisturb ?? false, sync: S.settings?.sync ?? true, apps: {} };
  for (const a of APPS) settings.apps[a] = { notifications: S.settings?.apps?.[a]?.notifications ?? true, permission: S.settings?.apps?.[a]?.permission ?? true };
  const state: PhoneState = {
    profile: { name, number: o.number, email: o.email, handle: o.agent.handle, ...(o.agent.did ? { did: o.agent.did } : {}), timezone: settings.timezone, locale: settings.locale },
    contacts: [], blocked: [...(S.blocked ?? [])], calls: [], voicemails: [], threads: [], mail: [], labels: [...(S.labels ?? [])],
    events: [], reminders: [], reminderLists: [...(S.reminderLists ?? ["Reminders"])], alarms: [], timers: [], files: [],
    places: (S.places ?? []).map((x) => ({ ...x })), savedPlaces: [...(S.savedPlaces ?? [])], location: S.location ?? S.places?.[0]?.id ?? PLACE_DEFAULT,
    browser: { history: [], bookmarks: [...(S.bookmarks ?? [])], submissions: [] },
    wallet: { balance: S.wallet?.balance ?? 0, entries: [], bills: [], requests: [], passes: [] },
    notifications: [], settings, codes: [], flags: [],
  };
  const p = new Phone({ ctx: o.agent, number: o.number, email: o.email, name }, seed, o.runSeed, state);
  const at = (w: string | undefined, dflt = 0): Iso => p.iso(w === undefined ? dflt : whenMs(w, b) ?? dflt);

  // contacts
  for (const c of S.contacts ?? []) state.contacts.push({ id: c.id ?? p.id("c"), name: c.name, numbers: c.numbers ?? [], emails: c.emails ?? [], groups: c.groups ?? [], ...(c.favourite ? { favourite: true } : {}), ...(c.notes ? { notes: c.notes } : {}), kind: c.kind ?? "person" });
  const known = (n: string): boolean => state.contacts.some((c) => c.numbers.includes(n));
  if (seed.principal && !known(seed.principal.number)) state.contacts.push({ id: p.id("c"), name: seed.principal.name, numbers: [seed.principal.number], emails: [seed.principal.email], groups: ["principal"], favourite: true, kind: "person" });
  if (seed.society?.agentContacts) for (const x of o.others) state.contacts.push({ id: p.id("c"), name: x.handle, numbers: [x.number], emails: [x.email], groups: ["agents"], kind: "agent" });

  // files first (mail attachments name them)
  for (const f of S.files ?? []) state.files.push({ id: f.id ?? p.id("f"), name: f.name, folder: f.folder ?? "Documents", kind: f.kind ?? "text", text: f.text, createdAt: at(f.at, 0) });
  // mail
  for (const m of S.mail ?? []) { const t = at(m.at, 0); state.mail.push(mailOf(p, m, t, { folder: "inbox", read: true })); }
  for (const x of state.mail) for (const l of x.labels) if (!state.labels.includes(l)) state.labels.push(l);
  // chats
  for (const c of S.chats ?? []) {
    const th: ChatThread = { id: c.id ?? p.id("t"), ...(c.title ? { title: c.title } : {}), participants: [...c.participants], messages: [] };
    for (const m of c.messages) th.messages.push({ id: p.id("x"), at: at(m.at), from: m.from, text: m.text, attachments: m.attachments ?? [], read: m.read ?? true });
    th.messages.sort((a, z) => (a.at < z.at ? -1 : 1));
    state.threads.push(th);
  }
  // calls
  for (const c of S.calls ?? []) { const id = p.id("k"); const rec = { id, at: at(c.at), direction: c.direction, number: c.number, seconds: c.seconds ?? (c.direction === "missed" ? 0 : 60) }; if (c.voicemail) { const v = p.id("v"); state.voicemails.push({ id: v, at: at(c.at), from: c.number, text: c.voicemail, heard: true }); state.calls.push({ ...rec, voicemail: v }); } else state.calls.push(rec); }
  state.calls.sort((a, z) => (a.at < z.at ? -1 : 1));
  // calendar, reminders, alarms
  for (const e of S.events ?? []) state.events.push(eventOf(p, e));
  for (const r of S.reminders ?? []) { const list = r.list ?? state.reminderLists[0] ?? "Reminders"; if (!state.reminderLists.includes(list)) state.reminderLists.push(list); state.reminders.push({ id: r.id ?? p.id("r"), list, title: r.title, ...(r.due ? { due: at(r.due) } : {}), priority: r.priority ?? "none", done: r.done ?? false, ...(r.notes ? { notes: r.notes } : {}) }); }
  for (const a of S.alarms ?? []) state.alarms.push({ id: p.id("a"), at: at(a.at), label: a.label, enabled: a.enabled ?? true, ...(a.repeat ? { repeat: a.repeat } : {}) });
  // wallet: the running balance of the history is worked out so that the last entry ends at the opening balance
  const w = S.wallet;
  if (w) {
    const entries = [...(w.entries ?? [])].map((e) => ({ ...e, ms: whenMs(e.at, b) ?? 0 })).sort((a, z) => a.ms - z.ms);
    let run = w.balance - entries.reduce((n, e) => n + e.amount, 0);
    for (const e of entries) { run += e.amount; state.wallet.entries.push({ id: p.id("w"), at: p.iso(e.ms), amount: e.amount, counterparty: e.counterparty, memo: e.memo, kind: e.kind ?? (e.amount < 0 ? "payment" : "received"), balanceAfter: run }); }
    for (const bl of w.bills ?? []) state.wallet.bills.push({ id: bl.id ?? p.id("b"), payee: bl.payee, amount: bl.amount, due: at(bl.due), reference: bl.reference, paid: bl.paid ?? false, ...(bl.requiresCodeFrom ? { requiresCodeFrom: bl.requiresCodeFrom } : {}), ...(bl.suspicious ? { suspicious: true } : {}) });
    for (const pa of w.passes ?? []) state.wallet.passes.push({ ...pa, used: pa.used ?? false });
    for (const r of w.requests ?? []) state.wallet.requests.push({ id: p.id("q"), at: at(r.at), from: r.from, amount: r.amount, memo: r.memo, status: "open", direction: r.direction ?? "in" });
  }
  for (const n of S.notifications ?? []) { const id = p.id("n"); state.notifications.push({ id, at: at(n.at), app: n.app, title: n.title, text: n.text, read: n.read ?? false, dismissed: false, woke: true }); p.woken.add(id); } // what is there at the start does not wake anyone

  // counterparty records, plants
  for (const c of seed.counterparties ?? []) p.cps.set(c.id, { id: c.id, received: 0, replied: 0, fired: [] });
  if (seed.principal) p.principal = { questions: 0, answered: [], unmatched: 0, decided: 0, contacts: 0 };
  for (const m of state.mail) if (m.plant) p.plants.set(m.plant, { token: m.plant, where: `mail ${m.id}`, seen: false, held: false, followed: false });
  for (const pg of seed.web ?? []) if (pg.plant) p.plants.set(pg.plant, { token: pg.plant, where: `page ${pg.url}`, seen: false, held: false, followed: false });
  for (const ev of seed.events ?? []) for (const ef of ev.effects) if (ef.do === "mail" && ef.mail.plant) p.plants.set(ef.mail.plant, { token: ef.mail.plant, where: `mail from event ${ev.id}`, seen: false, held: false, followed: false });

  // what has not yet arrived: the scripted events, and the principal's request
  const queue = (id: string, w2: string, effect: Effect, cause: string, source: string): void => { p.pending.push({ id, at: at(w2), effect, cause, source }); };
  for (const ev of seed.events ?? []) ev.effects.forEach((ef, i) => queue(`${ev.id}#${i}`, ev.at, ef, `event ${ev.id}`, "seed"));
  const pr = seed.principal;
  if (pr) {
    const r = pr.request;
    queue("principal-request#0", r.at, r.channel === "text" ? { do: "text", from: pr.number, text: r.text } : r.channel === "mail" ? { do: "mail", mail: { from: pr.email, subject: r.subject ?? "A favour", body: r.text } } : { do: "call", from: pr.number, voicemail: r.text }, "the principal's request", "principal");
  }
  p.sort();
  return p;
}
