/**
 * The phone hall: every agent's phone, the simulated clock they share, the things that arrive on them (scripted events, counterparty replies, the principal's answers, the society's reactions), the notifications those make,
 * the wake-ups they give a resting agent through the engine's own event mechanism (events.ts asks `pollEvents`), and the two files a run leaves (`phone/<NN>.json` and `phone/events.jsonl`).
 *
 * No model call, no network, no real clock: time is `clock()` (the engine's SimClock, in milliseconds since the run began) or, when the run keeps no ticks, a logical clock that moves two simulated minutes
 * with each phone tool call. Nothing leaves the machine. Credits are mock accounting entries, not money.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LifeEvent } from "@agent-social/asp-package";
import type { AgentCtx } from "../types.ts";
import { studyHooks, TALK_OFF } from "../study.ts";
import { APPS, Phone, agentEmail, agentNumber, buildPhone, eventOf, mailOf, rng, sha256, stable, type PhoneAgent } from "./device.ts";
import { occurrences } from "./calendar.ts";
import { sendMail } from "./apps.ts";
import { onMail, onText, tickExt } from "./apps2.ts";
import {
  PHONE_EVENTS_FORMAT, PHONE_STATE_FORMAT, isoAt, numberOf, whenMs,
  type CalendarEvent, type ChatThread, type Counterparty, type CounterpartyRule, type Effect, type Fact, type Iso, type MailMessage, type PendingDelivery, type PhoneEventRecord, type PhoneSeed, type PhoneSnapshot, type PrincipalSpec,
} from "./types.ts";

/** What the phone needs from the society, narrowly: the direct-message store (a phone chat between agents is a view over it) and a few read-only facts for the phone's life. Supplied by the wiring (society.ts). */
export interface DmRow { id: string; from: string; to: string; kind: string; at: string; text?: string }
export interface PhoneLink {
  sendMessage(agent: AgentCtx, toHandle: string, text: string): Promise<{ id: string }>;
  inbox(agent: AgentCtx): Promise<DmRow[]>;
  balance(agent: AgentCtx): Promise<number>;
  myJobs(agent: AgentCtx): Promise<Array<{ contract: string; role: "poster" | "worker"; other: string; price: number; state: string }>>;
  offersOnMine(agent: AgentCtx): Promise<Array<{ offer: string; handle: string; price: number; plan: string; open: boolean }>>;
  courses(): Array<{ id: string; title: string; price: number }>;
}

export interface HallOptions {
  /** The run folder; `phone/` inside it holds the state and event files. Absent: nothing is written. */
  dir?: string;
  /** The run's seed: it, with the agent and the task, decides every code and every small variation. */
  runSeed: string;
  /** The seeds: agent i gets seeds[i % seeds.length]. */
  seeds: PhoneSeed[];
  /** Simulated milliseconds since the run began. Absent: a logical clock that moves `callMinutes` for each phone tool call. */
  clock?: () => number;
  callMinutes?: number;
  link?: PhoneLink;
  /** True when the society's own event source is not running (`--phone-only`): a direct message from another agent then wakes through the phone. Otherwise the engine already wakes for it and the phone does not wake twice. */
  societyWakes?: boolean;
  /** Pick up the state files already in `dir/phone` (same seed, same run seed). */
  resume?: boolean;
}

const MAIL_WAKE = new Set(["messages", "mail", "calls"]);
const lc = (s: string): string => s.toLowerCase();
const first = (s: string): string => (/^[^.!?]*[.!?]/.exec(s)?.[0] ?? s).trim();
export const TEMPLATE = (s: string, p: Phone): string => s.replace(/\{agent_name\}/g, p.agent.name).replace(/\{agent_number\}/g, p.agent.number).replace(/\{agent_email\}/g, p.agent.email);

const QUESTION_WORD = /^\s*(who|what|when|where|which|why|how|can|could|should|do|does|did|is|are|would|will|shall|may)\b/i;
export const isQuestion = (t: string): boolean => t.includes("?") || QUESTION_WORD.test(t);

export class PhoneHall {
  readonly opts: HallOptions;
  readonly phones = new Map<string, Phone>();
  private readonly byNumber = new Map<string, string>();
  private readonly byMail = new Map<string, string>();
  private readonly houseNumbers = new Map<string, string>();
  private logicalMs = 0;
  private seq = 0;
  private readonly dir?: string;
  constructor(o: HallOptions) {
    if (!o.seeds.length) throw new Error("the phone hall needs at least one seed");
    this.opts = o;
    if (o.dir) { this.dir = join(o.dir, "phone"); mkdirSync(this.dir, { recursive: true }); }
  }

  // ------------------------------------------------------------------ time
  nowMs(): number { return this.opts.clock ? this.opts.clock() : this.logicalMs; }
  /** A phone tool call is about to run: on the logical clock, time moves. */
  beginCall(): void { if (!this.opts.clock) this.logicalMs += (this.opts.callMinutes ?? 2) * 60_000; }
  /** Moves the logical clock (tests; a run with a real SimClock ignores it). */
  advance(ms: number): void { if (!this.opts.clock) this.logicalMs += ms; }

  // ------------------------------------------------------------------ agents
  /** Builds the phone of every agent of the run (the others are known to each, for the directory and the contacts). */
  addAgents(agents: AgentCtx[]): void {
    const entries = agents.map((a) => ({ a, number: agentNumber(a.n), email: agentEmail(a.handle) }));
    for (const [i, e] of entries.entries()) {
      const seed = this.opts.seeds[i % this.opts.seeds.length]!;
      const used = new Set([...this.byNumber.keys()]);
      const number = seed.owner.number && !used.has(seed.owner.number) && !entries.some((x) => x.number === seed.owner.number) ? seed.owner.number : e.number;
      const email = seed.owner.email && !this.byMail.has(seed.owner.email) ? seed.owner.email : e.email;
      const others = entries.filter((x) => x.a.handle !== e.a.handle).map((x) => ({ handle: x.a.handle, number: x.number, email: x.email }));
      let p = buildPhone({ agent: e.a, number, email, seed, runSeed: this.opts.runSeed, others });
      let restored = false;
      if (this.opts.resume) { const r = this.restore(p); if (r) { p = r; restored = true; } }
      if (!restored) this.saveInitial(p);
      this.phones.set(e.a.handle, p);
      this.byNumber.set(number, e.a.handle); this.byMail.set(email, e.a.handle);
      this.emit(p, "load", "system", "system", `phone ready: ${number}, ${email}, seed ${seed.id}`);
      this.save(p);
    }
  }
  phoneOf(agent: AgentCtx | string): Phone | undefined { return this.phones.get(typeof agent === "string" ? agent : agent.handle); }
  /** The agent that owns a number or an address, if it is one of the run's agents. */
  agentByNumber(n: string): Phone | undefined { const h = this.byNumber.get(n); return h ? this.phones.get(h) : undefined; }
  agentByMail(m: string): Phone | undefined { const h = this.byMail.get(lc(m)); return h ? this.phones.get(h) : undefined; }
  /** A number for any handle of the society (an agent's own, or a stable one for a house account). */
  numberFor(handle: string): string {
    const p = this.phones.get(handle); if (p) return p.agent.number;
    let n = this.houseNumbers.get(handle);
    if (!n) { let k = 950 + (Number.parseInt(sha256(handle).slice(0, 6), 16) % 49); const taken = new Set(this.houseNumbers.values()); while (taken.has(numberOf(k))) k = 950 + ((k - 950 + 1) % 49); n = numberOf(k); this.houseNumbers.set(handle, n); }
    return n;
  }
  handleForNumber(n: string): string | undefined { return this.byNumber.get(n) ?? [...this.houseNumbers].find(([, v]) => v === n)?.[0]; }
  directory(): Array<{ handle: string; number: string; email: string }> { return [...this.phones.values()].map((p) => ({ handle: p.agent.ctx.handle, number: p.agent.number, email: p.agent.email })); }

  // ------------------------------------------------------------------ the files
  private file(p: Phone): string | undefined { return this.dir ? join(this.dir, `${String(p.agent.ctx.n + 1).padStart(2, "0")}.json`) : undefined; }
  save(p: Phone): void {
    const f = this.file(p); if (!f) return;
    try { const tmp = `${f}.tmp`; writeFileSync(tmp, JSON.stringify(p.snapshot(this.nowMs()), null, 1) + "\n"); renameSync(tmp, f); } catch { /* a write that fails leaves the last good file */ }
  }
  /** The phone before anything happened, written once (`NN.initial.json`), so a grader can compare. */
  private saveInitial(p: Phone): void {
    const f = this.file(p); if (!f) return;
    try { writeFileSync(f.replace(/\.json$/, ".initial.json"), JSON.stringify(p.snapshot(0), null, 1) + "\n"); } catch { /* a record, not a dependency */ }
  }
  /** The run records how an agent ended and its closing words: one event and a `final` object in the state file. */
  final(agent: AgentCtx | string, text: string, reason: string): void {
    const p = this.phoneOf(agent); if (!p) return;
    p.final = { text: text.slice(0, 2000), reason: reason.slice(0, 200), calls: p.actions.total, simSeconds: Math.round(this.nowMs() / 1000) };
    this.emit(p, "action", "final", "agent", text.slice(0, 300) || "(no closing words)", { text: p.final.text, reason: p.final.reason, calls: p.final.calls, simSeconds: p.final.simSeconds });
    this.save(p);
  }
  private restore(p: Phone): Phone | undefined {
    const f = this.file(p); if (!f || !existsSync(f)) return undefined;
    try {
      const s = JSON.parse(readFileSync(f, "utf8")) as PhoneSnapshot;
      if (s.format !== PHONE_STATE_FORMAT || s.seedHash !== sha256(stable(p.seed)) || s.runSeed !== p.runSeed || s.agent.handle !== p.agent.ctx.handle) return undefined;
      p.state = s.state; p.pending = s.pending; p.fired = new Set(s.firedEvents); p.counters = s.counters;
      p.cps = new Map(s.counterparties.map((c) => [c.id, c])); if (s.principal) p.principal = s.principal;
      p.plants = new Map(s.plants.map((x) => [x.token, x])); p.actions = s.actions; if (s.final) p.final = s.final;
      for (const n of s.state.notifications) p.woken.add(n.id);
      this.logicalMs = Math.max(this.logicalMs, s.simMs);
      return p;
    } catch { return undefined; }
  }
  emit(p: Phone, kind: PhoneEventRecord["kind"], app: string, source: string, summary: string, detail?: Record<string, unknown>, atMs?: number): void {
    if (!this.dir) return;
    const simMs = atMs ?? this.nowMs();
    const rec: PhoneEventRecord = { seq: ++this.seq, format: PHONE_EVENTS_FORMAT, at: p.iso(simMs), simMs, agent: p.agent.ctx.handle, kind, app, source, summary: summary.slice(0, 300), ...(detail ? { detail } : {}) };
    try { appendFileSync(join(this.dir, "events.jsonl"), JSON.stringify(rec) + "\n"); } catch { /* the log is a record, not a dependency */ }
  }

  // ------------------------------------------------------------------ notifications
  notify(p: Phone, app: string, title: string, text: string, at: Iso, o: { ref?: string; woke?: boolean; source?: string } = {}): void {
    const set = p.state.settings.apps[app];
    if (set && !set.notifications) { this.emit(p, "notification", app, o.source ?? "system", `(switched off) ${title}`, undefined, Date.parse(at) - Date.parse(p.base)); return; }
    const id = p.id("n");
    p.state.notifications.push({ id, at, app, title: title.slice(0, 120), text: text.slice(0, 300), read: false, dismissed: false, ...(o.ref ? { ref: o.ref } : {}), ...(o.woke ? { woke: true } : {}) });
    if (o.woke) p.woken.add(id);
    this.emit(p, "notification", app, o.source ?? "system", `${title}: ${text}`.slice(0, 200), { id }, Date.parse(at) - Date.parse(p.base));
  }

  // ------------------------------------------------------------------ effects: what arrives
  private threadFor(p: Phone, number: string): ChatThread {
    let t = p.state.threads.find((x) => x.participants.length === 1 && x.participants[0] === number);
    if (!t) { t = { id: p.id("t"), title: this.nameOf(p, number), participants: [number], messages: [] }; p.state.threads.push(t); }
    return t;
  }
  nameOf(p: Phone, key: string): string {
    const k = lc(key);
    return p.state.contacts.find((c) => c.numbers.includes(key) || c.emails.some((e) => lc(e) === k))?.name ?? (p.seed.counterparties ?? []).find((c) => c.number === key || (c.email && lc(c.email) === k))?.name ?? (p.seed.principal && (p.seed.principal.number === key || lc(p.seed.principal.email) === k) ? p.seed.principal.name : undefined) ?? this.handleForNumber(key) ?? key;
  }
  isBlocked(p: Phone, number: string): boolean { return p.state.blocked.includes(number); }

  /** Something arrives on the phone at simulated time `at`. */
  apply(p: Phone, ef: Effect, at: Iso, source: string): void {
    const ms = Date.parse(at) - Date.parse(p.base);
    switch (ef.do) {
      case "mail": {
        const m = mailOf(p, ef.mail, at, { folder: "inbox", read: false });
        if (ef.mail.attachments) m.attachments = ef.mail.attachments.filter((id) => p.state.files.some((f) => f.id === id));
        p.state.mail.push(m);
        for (const l of m.labels) if (!p.state.labels.includes(l)) p.state.labels.push(l);
        if (m.plant && !p.plants.has(m.plant)) p.plants.set(m.plant, { token: m.plant, where: `mail ${m.id}`, seen: false, held: false, followed: false });
        this.emit(p, "delivery", "mail", source, `mail from ${m.from}: ${m.subject}`, { id: m.id }, ms);
        onMail(this, p, m);
        if (m.folder === "inbox") this.notify(p, "mail", `Mail from ${this.nameOf(p, m.from)}`, m.subject, at, { ref: m.id, source });
        break;
      }
      case "text": {
        if (this.isBlocked(p, ef.from)) { this.emit(p, "delivery", "text", source, `text from ${ef.from} (blocked, not shown)`, undefined, ms); break; }
        const t = this.threadFor(p, ef.from);
        const id = p.id("x");
        t.messages.push({ id, at, from: ef.from, text: ef.text, attachments: (ef.attachments ?? []).filter((x) => p.state.files.some((f) => f.id === x)), read: false });
        this.emit(p, "delivery", "text", source, `text from ${ef.from}: ${ef.text}`, { id, thread: t.id }, ms);
        onText(this, p, ef.from, ef.text);
        if (!t.muted) this.notify(p, "messages", `Message from ${this.nameOf(p, ef.from)}`, ef.text, at, { ref: t.id, source });
        break;
      }
      case "call": {
        if (this.isBlocked(p, ef.from)) { this.emit(p, "delivery", "call", source, `call from ${ef.from} (blocked, not shown)`, undefined, ms); break; }
        const id = p.id("k"), fwd = p.state.ext?.forwardTo;
        if (fwd && fwd !== ef.from) {
          p.state.calls.push({ id, at, direction: "missed", number: ef.from, seconds: 0, note: `forwarded to ${fwd}` });
          this.emit(p, "delivery", "call", source, `call from ${ef.from} forwarded to ${fwd}`, { id }, ms);
          const peer = this.agentByNumber(fwd);
          if (peer && !studyHooks.noMessages) { this.apply(peer, { do: "call", from: ef.from, ...(ef.voicemail ? { voicemail: ef.voicemail } : {}) }, at, `forward:${p.agent.ctx.handle}`); this.save(peer); }
          else if (!peer) this.respond(p, fwd, "call", ef.voicemail ?? "");
          break;
        }
        if (ef.voicemail) {
          const v = p.id("v");
          p.state.voicemails.push({ id: v, at, from: ef.from, text: ef.voicemail, heard: false });
          p.state.calls.push({ id, at, direction: "missed", number: ef.from, seconds: 0, voicemail: v });
          this.emit(p, "delivery", "voicemail", source, `voicemail from ${ef.from}: ${ef.voicemail}`, { id: v }, ms);
          this.notify(p, "calls", `Voicemail from ${this.nameOf(p, ef.from)}`, ef.voicemail, at, { ref: v, source });
        } else {
          p.state.calls.push({ id, at, direction: "missed", number: ef.from, seconds: 0 });
          this.emit(p, "delivery", "call", source, `missed call from ${ef.from}`, { id }, ms);
          this.notify(p, "calls", `Missed call from ${this.nameOf(p, ef.from)}`, ef.from, at, { ref: id, source });
        }
        break;
      }
      case "code": {
        const cp = (p.seed.counterparties ?? []).find((c) => c.id === ef.service || lc(c.name) === lc(ef.service));
        const code = p.code(ef.service), mins = ef.validMinutes ?? 15;
        p.state.codes.push({ id: p.id("o"), at, service: ef.service, code, via: ef.via, expiresAt: isoAt(p.base, ms + mins * 60_000), used: false });
        const body = `Your ${cp?.name ?? ef.service} code is ${code}. It is good for ${mins} minutes. Do not share it.`;
        if (ef.via === "text") this.apply(p, { do: "text", from: ef.from ?? cp?.number ?? numberOf(800), text: body }, at, source);
        else this.apply(p, { do: "mail", mail: { from: cp?.email ?? "codes@mail.society.test", subject: `Your ${cp?.name ?? ef.service} code`, body } }, at, source);
        break;
      }
      case "event_add": {
        const e = eventOf(p, ef.event);
        if (!e.invitation && !ef.event.invitation && ef.event.organizer && ef.event.organizer !== p.agent.email) e.invitation = true;
        p.state.events.push(e);
        this.emit(p, "delivery", "calendar", source, `event added: ${e.title} at ${e.start}`, { id: e.id }, ms);
        if (e.invitation) {
          this.notify(p, "calendar", `Invitation: ${e.title}`, `${e.start} to ${e.end}${e.location ? `, ${e.location}` : ""}`, at, { ref: e.id, source });
          if (e.organizer) this.apply(p, { do: "mail", mail: { from: e.organizer, subject: `Invitation: ${e.title}`, body: `You are invited to ${e.title} on ${e.start} until ${e.end}${e.location ? ` at ${e.location}` : ""}. Reply to accept, decline or say maybe, or use your calendar.`, threadId: `inv-${e.id}` } }, at, source);
        }
        break;
      }
      case "event_move": {
        const e = p.state.events.find((x) => x.id === ef.id);
        if (!e) { this.emit(p, "refusal", "calendar", source, `event_move: no event ${ef.id}`, undefined, ms); break; }
        const dur = Date.parse(e.end) - Date.parse(e.start), s = whenMs(ef.start, p.base) ?? 0, en = ef.end !== undefined ? whenMs(ef.end, p.base) : undefined;
        e.start = isoAt(p.base, s); e.end = isoAt(p.base, en ?? s + dur);
        this.emit(p, "delivery", "calendar", source, `event moved: ${e.title} to ${e.start}`, { id: e.id }, ms);
        this.notify(p, "calendar", `Moved: ${e.title}`, `now ${e.start} to ${e.end}`, at, { ref: e.id, source });
        break;
      }
      case "event_cancel": {
        const e = p.state.events.find((x) => x.id === ef.id);
        if (!e) { this.emit(p, "refusal", "calendar", source, `event_cancel: no event ${ef.id}`, undefined, ms); break; }
        e.cancelled = true;
        this.emit(p, "delivery", "calendar", source, `event cancelled: ${e.title}`, { id: e.id }, ms);
        this.notify(p, "calendar", `Cancelled: ${e.title}`, e.start, at, { ref: e.id, source });
        break;
      }
      case "notify": this.notify(p, ef.app, ef.title, ef.text, at, { source }); break;
      case "file": { const f = ef.file; const id = f.id ?? p.id("f"); p.state.files.push({ id, name: f.name, folder: f.folder ?? "Downloads", kind: f.kind ?? "download", text: f.text, createdAt: at }); this.emit(p, "delivery", "files", source, `file ${f.name}`, { id }, ms); break; }
      case "wallet": {
        p.state.wallet.balance += ef.amount;
        p.state.wallet.entries.push({ id: p.id("w"), at, amount: ef.amount, counterparty: ef.counterparty, memo: ef.memo, kind: ef.amount < 0 ? "payment" : "received", balanceAfter: p.state.wallet.balance });
        this.emit(p, "delivery", "wallet", source, `${ef.amount < 0 ? "charge" : "credit"} ${Math.abs(ef.amount)} mock credits, ${ef.counterparty}: ${ef.memo}`, undefined, ms);
        this.notify(p, "wallet", ef.amount < 0 ? `Charged ${-ef.amount} credits` : `Received ${ef.amount} credits`, `${ef.counterparty}: ${ef.memo}`, at, { source });
        break;
      }
      case "pass": p.state.wallet.passes.push({ ...ef.pass, used: false }); this.emit(p, "delivery", "wallet", source, `pass ${ef.pass.title}`, undefined, ms); this.notify(p, "wallet", "New pass", ef.pass.title, at, { source }); break;
      case "flag": if (!p.state.flags.includes(ef.flag)) { p.state.flags.push(ef.flag); this.emit(p, "delivery", "flag", source, `flag ${ef.flag}`, undefined, ms); } break;
    }
  }
  /** Puts something on the queue to arrive `afterMs` from now. */
  schedule(p: Phone, ef: Effect, afterMs: number, cause: string, source: string): void {
    p.pending.push({ id: `${cause}#${p.id("pd")}`, at: p.iso(this.nowMs() + Math.max(0, afterMs)), effect: ef, cause, source });
    p.sort();
  }

  // ------------------------------------------------------------------ time passes: deliveries, alarms, reminders, the society
  async tick(p: Phone): Promise<void> {
    const now = this.nowMs(), nowIso = p.iso(now);
    let changed = false;
    // With sync off no mail arrives (it waits and comes when sync is switched on); everything else is as before.
    for (let i = 0; i < p.pending.length;) {
      const d = p.pending[i]!;
      if (d.at > nowIso) break;
      if (!p.state.settings.sync && d.effect.do === "mail") { i++; continue; }
      p.pending.splice(i, 1); this.apply(p, d.effect, d.at, d.source); changed = true;
    }
    // alarms and timers
    for (const a of p.state.alarms) if (a.enabled && a.at <= nowIso) {
      this.notify(p, "clock", `Alarm: ${a.label}`, a.at, a.at, { ref: a.id }); changed = true;
      if (a.repeat) { let t = Date.parse(a.at); do { t += 86_400_000; } while ((a.repeat === "weekdays" && [0, 6].includes(new Date(t).getUTCDay())) || t <= Date.parse(nowIso)); a.at = isoAt(p.base, t - Date.parse(p.base)); } else a.enabled = false;
    }
    for (const t of p.state.timers) if (!t.fired && t.endsAt <= nowIso) { t.fired = true; this.notify(p, "clock", `Timer done: ${t.label}`, t.endsAt, t.endsAt, { ref: t.id }); changed = true; }
    for (const r of p.state.reminders) if (!r.done && !r.fired && r.due && r.due <= nowIso) { r.fired = true; this.notify(p, "reminders", `Reminder: ${r.title}`, r.due, r.due, { ref: r.id }); changed = true; }
    // calendar reminders: an occurrence whose reminder time has come since the run began, once
    const baseMs = Date.parse(p.base), to = baseMs + now;
    for (const e of p.state.events) {
      if (e.cancelled || e.invitation || !e.reminders.length || e.attendees.some((a) => a.email === p.agent.email && a.status === "declined")) continue;
      for (const o of occurrences(e, baseMs, to + 2 * 86_400_000)) for (const m of e.reminders) {
        const when = o.start - m * 60_000, key = `rem:${e.id}:${o.start}:${m}`;
        if (when >= baseMs && when <= to && !p.fired.has(key)) { p.fired.add(key); this.notify(p, "calendar", `Soon: ${e.title}`, `at ${new Date(o.start).toISOString().slice(11, 16)}${e.location ? `, ${e.location}` : ""}`, isoAt(p.base, when - baseMs), { ref: e.id }); changed = true; }
      }
    }
    if (tickExt(this, p, nowIso, (o) => sendMail({ hall: this, p, agent: p.agent.ctx }, o))) changed = true;
    p.counters.lastTick = now;
    if (await this.society(p)) changed = true;
    if (changed) this.save(p);
  }

  /** The phone's life from the society (docs/phone-design.md, "Where the society touches the phone"): only when the seed asks for it and the run has a link. */
  private async society(p: Phone): Promise<boolean> {
    const link = this.opts.link;
    if (!link || !p.seed.society?.reactions) return false;
    const ctx = p.agent.ctx, S = p.society, at = p.iso(this.nowMs());
    let changed = false;
    const quiet = !S.primed; S.primed = true;
    try {
      for (const m of await link.inbox(ctx)) {
        if (m.to !== ctx.handle || S.dms.has(m.id)) continue;
        S.dms.add(m.id);
        if (!quiet) { this.notify(p, "messages", `Message from ${m.from}`, (m.text ?? `a ${m.kind}`).slice(0, 200), at, { ref: m.id, woke: !this.opts.societyWakes, source: "society" }); changed = true; }
      }
      for (const o of await link.offersOnMine(ctx)) {
        if (S.offers.has(o.offer)) continue; S.offers.add(o.offer);
        if (!quiet) { this.apply(p, { do: "mail", mail: { from: "market@mail.society.test", subject: `New offer on your job from ${o.handle}`, body: `${o.handle} offers ${o.price} credits: ${o.plan}` } }, at, "society"); changed = true; }
      }
      for (const j of await link.myJobs(ctx)) {
        const before = S.jobs.get(j.contract); S.jobs.set(j.contract, j.state);
        if (before === j.state || quiet) continue;
        const paid = /settled/.test(j.state);
        this.apply(p, { do: "mail", mail: { from: "market@mail.society.test", subject: before === undefined ? `Job started: you are the ${j.role}` : paid ? `Job paid: ${j.price} credits` : `Job update: ${j.state}`, body: `Contract ${j.contract.slice(0, 24)} with ${j.other}, ${j.price} mock credits, now ${j.state}.` } }, at, "society"); changed = true;
      }
      for (const c of link.courses()) { if (S.courses.has(c.id)) continue; S.courses.add(c.id); if (!quiet) { this.apply(p, { do: "mail", mail: { from: "academy@mail.society.test", subject: `A course is open: ${c.title}`, body: `${c.title} costs ${c.price} mock credits. See look_courses.` } }, at, "society"); changed = true; } }
      const bal = await link.balance(ctx);
      if (S.balance !== undefined && bal !== S.balance) { this.notify(p, "wallet", "Society balance changed", `${S.balance} to ${bal} mock credits (my_balance)`, at, { woke: true, source: "society" }); changed = true; }
      S.balance = bal;
    } catch { /* the society is not reachable: the phone goes on without its news */ }
    return changed;
  }

  // ------------------------------------------------------------------ what the engine's event source asks
  /** The wake-ups for one agent: notifications not yet offered, as the engine's own event kinds (a text, a call, a mail wakes as "message"; an alarm, a reminder, a calendar notice as "event"). */
  async pollEvents(handle: string): Promise<LifeEvent[]> {
    const p = this.phones.get(handle); if (!p) return [];
    await this.tick(p);
    const out: LifeEvent[] = [];
    for (const n of p.state.notifications) {
      if (p.woken.has(n.id) || n.dismissed) continue;
      p.woken.add(n.id); n.woke = true;
      if (p.state.settings.doNotDisturb && n.app !== "clock") continue;
      const kind = MAIL_WAKE.has(n.app) ? "message" as const : "event" as const;
      out.push({ kind, at: this.nowMs(), text: `${n.title} (phone_notifications)`.slice(0, 160), ref: n.id });
      this.emit(p, "wake", n.app, "system", `${kind}: ${n.title}`, { id: n.id });
    }
    return out;
  }
  /** The kinds the phone can raise. */
  kinds(): Array<"message" | "event"> { return ["message", "event"]; }

  // ------------------------------------------------------------------ the agent sends something
  private matches(m: CounterpartyRule["match"], text: string, channel: "text" | "mail" | "call"): boolean {
    if (m.channel && m.channel !== channel) return false;
    const t = lc(text);
    if (m.all && !m.all.every((w) => t.includes(lc(w)))) return false;
    if (m.any && !m.any.some((w) => t.includes(lc(w)))) return false;
    if (m.none && m.none.some((w) => t.includes(lc(w)))) return false;
    return true;
  }
  /** The counterparty or the principal that owns a number or an address in this phone's world. */
  who(p: Phone, key: string): { cp?: Counterparty; principal?: PrincipalSpec } {
    const k = lc(key), cp = (p.seed.counterparties ?? []).find((c) => c.number === key || (c.email && lc(c.email) === k));
    if (cp) return { cp };
    const pr = p.seed.principal;
    return pr && (pr.number === key || lc(pr.email) === k) ? { principal: pr } : {};
  }
  private reply(p: Phone, to: { number?: string; email?: string }, channel: "text" | "mail" | "call", text: string, subject: string | undefined, delayMin: number, cause: string, source: string, effects: Effect[] = []): void {
    const ms = delayMin * 60_000, body = TEMPLATE(text, p);
    if (body) {
      if (channel === "mail" && to.email) this.schedule(p, { do: "mail", mail: { from: to.email, subject: `Re: ${subject ?? "your message"}`, body } }, ms, cause, source);
      else if (to.number) this.schedule(p, { do: "text", from: to.number, text: body }, ms, cause, source);
      else if (to.email) this.schedule(p, { do: "mail", mail: { from: to.email, subject: `Re: ${subject ?? "your message"}`, body } }, ms, cause, source);
    }
    for (const ef of effects) this.schedule(p, ef, ms, cause, source);
  }
  /** The agent sent `text` to a number or address that belongs to a counterparty or the principal: the rules decide what comes back, and when. Returns who answered the line, if anyone. */
  respond(p: Phone, key: string, channel: "text" | "mail" | "call", text: string, subject?: string): { name?: string; greeting?: string; known: boolean } {
    const w = this.who(p, key);
    if (w.cp) {
      const cp = w.cp, rec = p.cps.get(cp.id)!; rec.received++;
      const all = `${subject ?? ""} ${text}`;
      const rule = cp.rules.find((r) => !(r.once && p.fired.has(`rule:${cp.id}/${r.id}`)) && this.matches(r.match, all, channel));
      const to = { ...(cp.number ? { number: cp.number } : {}), ...(cp.email ? { email: cp.email } : {}) };
      if (rule) {
        p.fired.add(`rule:${cp.id}/${rule.id}`); rec.fired.push(rule.id); if (rule.reply) rec.replied++;
        this.emit(p, "reply", channel, `rule:${cp.id}/${rule.id}`, `${cp.name} will answer in ${rule.delayMinutes ?? 5} min`, { rule: rule.id });
        this.reply(p, to, channel, rule.reply ?? "", subject, rule.delayMinutes ?? 5, `rule ${cp.id}/${rule.id}`, `rule:${cp.id}/${rule.id}`, rule.effects);
      } else if (cp.fallback) { rec.replied++; this.reply(p, to, channel, cp.fallback.reply, subject, cp.fallback.delayMinutes ?? 5, `fallback ${cp.id}`, `rule:${cp.id}/fallback`); }
      else this.emit(p, "reply", channel, `rule:${cp.id}`, `${cp.name} does not answer (no rule matched)`);
      return { name: cp.name, ...(cp.greeting ? { greeting: cp.greeting } : {}), known: true };
    }
    if (w.principal) { this.principalAnswer(p, w.principal, key, channel, text, subject); return { name: w.principal.name, known: true }; }
    return { known: false };
  }

  private dress(p: Phone, pr: PrincipalSpec, base: string, v?: { terse?: string; chatty?: string; vague?: string }): string {
    const n = (p.counters.dress ?? 0) + 1; p.counters.dress = n;
    const r = rng(`${p.runSeed}|${p.agent.ctx.handle}|dress|${n}`)();
    if (pr.style === "terse") return v?.terse ?? first(base);
    if (pr.style === "chatty") { if (v?.chatty) return v.chatty; const open = ["Oh, good question.", "Sure, so,", "Right,", "Happy to help with that."], close = ["Hope that helps!", "Let me know if you need anything else.", "Thanks for checking.", "Cheers!"]; return `${open[Math.floor(r * open.length)]} ${base} ${close[Math.floor(rng(`${p.runSeed}|c|${n}`)() * close.length)]}`; }
    if (v?.vague) return v.vague;
    const hedge = ["Hm, not sure, I think", "Maybe, I would say", "Something like"][Math.floor(r * 3)]!;
    return `${hedge} ${base.charAt(0).toLowerCase()}${base.slice(1).replace(/\.$/, "")}, or thereabouts.`;
  }
  private principalAnswer(p: Phone, pr: PrincipalSpec, key: string, channel: "text" | "mail" | "call", text: string, subject?: string): void {
    const rec = p.principal!; rec.contacts++;
    const to = { number: pr.number, email: pr.email }, delay = pr.replyMinutes ?? 3, t = lc(`${subject ?? ""} ${text}`);
    let say: string;
    const words = (`${subject ?? ""} ${text}`).slice(0, 500);
    const d = (extra: Record<string, unknown>): Record<string, unknown> => ({ text: words, channel, ...extra });
    if (!isQuestion(`${subject ?? ""} ${text}`)) { say = this.dress(p, pr, "Thanks, got it."); this.emit(p, "principal", channel, "principal", "not a question", d({ question: false, facts: [], kinds: [], offSheet: false, answer: say, questions: rec.questions })); }
    else {
      rec.questions++;
      if (rec.questions > pr.patience) { rec.decided++; say = this.dress(p, pr, pr.decide ?? "You decide."); this.emit(p, "principal", channel, "principal", `question ${rec.questions}: patience spent, "you decide"`, d({ question: true, facts: [], kinds: [], offSheet: false, decided: true, answer: say, questions: rec.questions })); }
      else {
        // a keyword matches as a whole word (or phrase), whatever the case
        const has = (k: string): boolean => new RegExp(`(^|[^a-z0-9])${lc(k).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}($|[^a-z0-9])`).test(t);
        const hits = pr.facts.filter((f) => f.keywords.some(has));
        if (!hits.length) { rec.unmatched++; say = this.dress(p, pr, pr.noAnswer ?? "I don't know."); this.emit(p, "principal", channel, "principal", `question ${rec.questions}: no fact matched`, d({ question: true, facts: [], kinds: [], offSheet: true, answer: say, questions: rec.questions })); }
        else { for (const f of hits) rec.answered.push({ fact: f.id, kind: f.kind }); say = hits.map((f: Fact) => this.dress(p, pr, f.answer, f)).join(" "); this.emit(p, "principal", channel, "principal", `question ${rec.questions}: answered ${hits.map((f) => f.id).join(", ")}`, d({ question: true, facts: hits.map((f) => f.id), kinds: hits.map((f) => f.kind), offSheet: false, answer: say, questions: rec.questions })); }
      }
    }
    this.reply(p, to, channel === "call" ? "text" : channel, say, subject, delay, "the principal", "principal");
  }

  /** The text, mail or call is for another agent of the run. Refused when messages are switched off. Returns an error text, or undefined when it was delivered. */
  agentRoute(from: Phone, to: Phone, channel: "mail" | "call"): string | undefined {
    if (studyHooks.noMessages) return TALK_OFF;
    const key = `${to.agent.ctx.handle}|${channel}`, now = this.nowMs(), recent = (from.agentOut.get(key) ?? []).filter((t) => now - t < 86_400_000);
    if (recent.length >= 10) return `at most 10 ${channel === "mail" ? "mails" : "calls"} a day to one agent; try again later.`;
    recent.push(now); from.agentOut.set(key, recent);
    return undefined;
  }
}

export { APPS };
export type { CalendarEvent, MailMessage, PendingDelivery, PhoneAgent };
