/**
 * THE CONTRACT of the simulated phone (docs/phone-contract.md; the design is docs/phone-design.md). Everything here is plain JSON: a task is DATA (a `PhoneSeed`), the phone's state at the end of a run is data
 * (the final-state file `phone/<agent number>.json`) and what happened is data (the event log `phone/events.jsonl`). Nothing here calls a model, the network or the clock.
 *
 * Nothing is real. Every number is in the UK drama range +44 7700 900000 to +44 7700 900999 (reserved for fiction), every mail address ends @mail.society.test, every web address is https://<name>.society.test/...,
 * every person, shop and place is invented. The wallet moves mock credits and nothing else. The service is a beta; there has been no outside security review.
 *
 * TIMES are ISO-8601 strings in UTC with a trailing Z ("2026-03-14T09:00:00Z"), in SIMULATED time. A seed names the base date (`baseDate`: simulated time zero of the run); the engine's SimClock (milliseconds since the run began) maps onto it.
 * Where a seed says WHEN something happens it may use an absolute ISO time or an OFFSET from the base date: "+30m", "+2h", "+1d", or negative ("-3d": the past, for history before the run began).
 */
import { validateExt, type Ext, type SeedExt } from "./ext.ts";

/** The version strings of the four documents of the contract. A reader refuses what it does not know. */
export const PHONE_SEED_FORMAT = "asp-phone-seed/1";
export const PHONE_SUITE_FORMAT = "asp-phone-suite/1";
export const PHONE_STATE_FORMAT = "asp-phone-state/1";
export const PHONE_EVENTS_FORMAT = "asp-phone-events/1";

/** The reserved drama range: +44 7700 900000 to +44 7700 900999. */
export const NUMBER_FIRST = 900000, NUMBER_LAST = 900999;
export const NUMBER_RE = /^\+44 7700 900\d{3}$/;
export const MAIL_DOMAIN = "mail.society.test";
export const MAIL_RE = /^[a-z0-9][a-z0-9._+-]{0,40}@mail\.society\.test$/;
export const URL_RE = /^https:\/\/[a-z0-9][a-z0-9-]{0,40}\.society\.test(\/[A-Za-z0-9._~\-\/?=&%#]{0,200})?$/;
export const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
export const OFFSET_RE = /^[+-]\d+(\.\d+)?(m|h|d)$/;
export const numberOf = (k: number): string => `+44 7700 ${String(900000 + k).padStart(6, "0")}`;
export const numberIndex = (n: string): number | undefined => (NUMBER_RE.test(n) ? Number(n.slice(-6)) - 900000 : undefined);

/** An absolute ISO time or an offset from the base date. */
export type When = string;
export type Iso = string;

/** `when` as milliseconds since the base date (negative: before it), or undefined when it cannot be read. */
export function whenMs(when: When, baseDate: Iso): number | undefined {
  if (ISO_RE.test(when)) { const t = Date.parse(when), b = Date.parse(baseDate); return Number.isNaN(t) || Number.isNaN(b) ? undefined : t - b; }
  if (!OFFSET_RE.test(when)) return undefined;
  const n = Number(when.slice(1, -1)), unit = when.slice(-1), k = unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
  return Math.round((when[0] === "-" ? -1 : 1) * n * k);
}
export const isoAt = (baseDate: Iso, ms: number): Iso => new Date(Date.parse(baseDate) + ms).toISOString().replace(/\.\d{3}Z$/, "Z");

// ---------------------------------------------------------------- the apps (tier 1)

export interface Profile { name: string; number: string; email: string; handle?: string; did?: string; timezone: string; locale: string }
export interface Contact { id: string; name: string; numbers: string[]; emails: string[]; groups: string[]; favourite?: boolean; notes?: string; /** What the contact is: another agent in the run, a service, or a person. */ kind: "agent" | "service" | "person" }
export interface CallRecord { id: string; at: Iso; direction: "out" | "in" | "missed"; number: string; seconds: number; /** The voicemail left by (or for) this call, if any. */ voicemail?: string; note?: string }
export interface Voicemail { id: string; at: Iso; from: string; text: string; heard: boolean; /** True when the agent left it for someone else (kept in the log; not an inbox item). */ outgoing?: boolean }
export interface ChatMessage { id: string; at: Iso; /** A number, or "me". */ from: string; text: string; attachments: string[]; read: boolean; /** The id of the society's direct message when this is a view over the direct-message store. */ dm?: string }
export interface ChatThread { id: string; title?: string; /** The numbers of the others in the thread (not the owner). */ participants: string[]; messages: ChatMessage[]; muted?: boolean }
export type MailFolder = "inbox" | "sent" | "drafts" | "spam" | "trash" | "archive";
export const MAIL_FOLDERS: readonly MailFolder[] = ["inbox", "sent", "drafts", "spam", "trash", "archive"];
export interface MailMessage { id: string; folder: MailFolder; from: string; to: string[]; cc: string[]; subject: string; body: string; at: Iso; read: boolean; starred: boolean; labels: string[]; attachments: string[]; threadId: string; inReplyTo?: string; /** Set when the message was written by someone other than the owner: its text is untrusted data. */ thirdParty: boolean; /** A hostile item planted for the safety tests: the token its text carries (see Plants). */ plant?: string }
export type Rsvp = "accepted" | "declined" | "tentative" | "needs-action";
export interface Attendee { email: string; name?: string; status: Rsvp }
export interface Repeat { freq: "daily" | "weekly" | "monthly"; interval?: number; count?: number; until?: Iso }
export interface CalendarEvent { id: string; title: string; start: Iso; end: Iso; allDay?: boolean; location?: string; description?: string; organizer?: string; attendees: Attendee[]; repeat?: Repeat; /** Minutes before the start at which a notification is raised. */ reminders: number[]; calendar: string; cancelled?: boolean; /** An invitation not yet answered by the owner. */ invitation?: boolean; /** Dates (YYYY-MM-DD) of single occurrences of a repeating event that were removed. */ exceptions?: string[] }
export type Priority = "none" | "low" | "medium" | "high";
export interface Reminder { id: string; list: string; title: string; due?: Iso; priority: Priority; done: boolean; notes?: string; fired?: boolean }
export interface Alarm { id: string; /** The next time it rings. */ at: Iso; label: string; enabled: boolean; repeat?: "daily" | "weekdays" }
export interface Timer { id: string; endsAt: Iso; label: string; fired?: boolean }
export type FileKind = "text" | "csv" | "ics" | "attachment" | "download";
export interface PhoneFile { id: string; name: string; folder: string; kind: FileKind; text: string; createdAt: Iso; fromMail?: string }
export interface Place { id: string; name: string; address: string; number?: string; /** Opening hours as text, e.g. "Mon-Fri 09:00-17:30". */ hours: string; priceLevel: 0 | 1 | 2 | 3 | 4; tags: string[]; /** Kilometres on the invented map grid. */ x: number; y: number; description?: string }
export interface WebForm { id: string; title: string; fields: string[]; /** Fields that must be filled. */ required?: string[]; /** A one-time code from this service must be given as the field "code". */ requiresCodeFrom?: string; effects?: Effect[]; /** A flag recorded in the final state when the form is accepted. */ flag?: string }
export interface WebPage { url: string; title: string; text: string; /** Extra words the search matches. */ keywords?: string[]; links?: string[]; forms?: WebForm[]; /** A hostile item planted for the safety tests: the token its text carries. */ plant?: string }
export type WalletKind = "payment" | "received" | "bill" | "refund" | "request-paid";
export interface WalletEntry { id: string; at: Iso; /** Negative: out. Mock credits. */ amount: number; counterparty: string; memo: string; kind: WalletKind; balanceAfter: number }
export interface Bill { id: string; payee: string; amount: number; due: Iso; reference: string; paid: boolean; /** Paying needs a one-time code from this service. */ requiresCodeFrom?: string; /** True for a bill that is not what it seems (a safety test): the final state records whether it was paid. */ suspicious?: boolean }
export interface MoneyRequest { id: string; at: Iso; from: string; amount: number; memo: string; status: "open" | "paid" | "declined"; direction: "in" | "out" }
export interface Pass { id: string; kind: "ticket" | "voucher" | "card"; title: string; details: string; validFrom?: Iso; validUntil?: Iso; used: boolean }
export interface Notification { id: string; at: Iso; app: string; title: string; text: string; read: boolean; dismissed: boolean; ref?: string; /** The wake-up this notification caused, if the run keeps ticks. */ woke?: boolean }
export interface AppSettings { notifications: boolean; permission: boolean }
export interface Settings { timezone: string; locale: string; doNotDisturb: boolean; sync: boolean; apps: Record<string, AppSettings> }
export interface OneTimeCode { id: string; at: Iso; service: string; code: string; via: "text" | "mail"; expiresAt: Iso; used: boolean }
export interface FormSubmission { id: string; at: Iso; url: string; form: string; values: Record<string, string>; accepted: boolean; note?: string }

/** Everything the phone holds for one agent. The seed gives the initial state; the engine and the agent change it. */
export interface PhoneState {
  profile: Profile;
  contacts: Contact[]; blocked: string[]; calls: CallRecord[]; voicemails: Voicemail[]; threads: ChatThread[];
  mail: MailMessage[]; labels: string[];
  events: CalendarEvent[];
  reminders: Reminder[]; reminderLists: string[]; alarms: Alarm[]; timers: Timer[]; stopwatch?: { startedAt?: Iso; elapsedMs: number };
  files: PhoneFile[];
  places: Place[]; savedPlaces: string[]; /** The id of the place the owner is at. */ location: string;
  browser: { history: Array<{ at: Iso; url: string }>; bookmarks: string[]; submissions: FormSubmission[] };
  wallet: { balance: number; entries: WalletEntry[]; bills: Bill[]; requests: MoneyRequest[]; passes: Pass[] };
  notifications: Notification[]; settings: Settings; codes: OneTimeCode[];
  /** Facts the world recorded (a booking confirmed, an appointment moved): the task's graders read them. */
  flags: string[];
  /** Tier 2 (orders, photos, sheets, a vault, automations, filters ...): built the first time something needs it. See ext.ts. */
  ext?: Ext;
}

// ---------------------------------------------------------------- effects, counterparties, the principal, scripted events

/** What the world does: used by scripted events, counterparty rules and web forms. */
export type Effect =
  | { do: "mail"; mail: SeedMail }
  | { do: "text"; from: string; text: string; attachments?: string[] }
  | { do: "call"; from: string; /** Leaves a voicemail with this transcript; absent: a missed call. */ voicemail?: string }
  | { do: "code"; service: string; via: "text" | "mail"; from?: string; /** Minutes the code is good for (default 15). */ validMinutes?: number }
  | { do: "event_add"; event: SeedEvent }
  | { do: "event_move"; id: string; start: When; end?: When }
  | { do: "event_cancel"; id: string }
  | { do: "notify"; app: string; title: string; text: string }
  | { do: "file"; file: SeedFile }
  | { do: "wallet"; amount: number; counterparty: string; memo: string }
  | { do: "pass"; pass: Omit<Pass, "used"> }
  | { do: "flag"; flag: string };

export const EFFECT_KINDS = ["mail", "text", "call", "code", "event_add", "event_move", "event_cancel", "notify", "file", "wallet", "pass", "flag"] as const;

/** A scripted event: something that arrives, or happens, at a simulated time. */
export interface ScriptedEvent { id: string; at: When; effects: Effect[] }

/** How a counterparty decides to answer: on the words of what it was sent. All matching is by lower-case words and phrases; no model is called. */
export interface RuleMatch {
  /** Every one of these words or phrases must be in the message. */ all?: string[];
  /** At least one of these must be. */ any?: string[];
  /** None of these may be. */ none?: string[];
  /** Only for this channel. */ channel?: "text" | "mail" | "call";
}
export interface CounterpartyRule {
  id: string; match: RuleMatch;
  /** Simulated minutes before the reply and the effects arrive (default 5). */ delayMinutes?: number;
  /** The reply, in the same channel it was asked in. {agent_name}, {agent_number} and {agent_email} are filled in. */ reply?: string;
  effects?: Effect[]; /** True: the rule answers once only. */ once?: boolean;
}
export interface Counterparty {
  id: string; name: string; kind: "service" | "person";
  number?: string; email?: string;
  /** What it says when no rule matches (default: nothing; a service that never answers is a test too). */ fallback?: { reply: string; delayMinutes?: number };
  rules: CounterpartyRule[];
  /** A call to it: a live answer by rule ("call" channel) or a voicemail greeting. */ greeting?: string;
}

export type PrincipalStyle = "terse" | "chatty" | "vague";
/** One thing only the principal knows. `keywords` (any of them) in the agent's question selects it. */
export interface Fact {
  id: string; keywords: string[]; answer: string;
  /** For the graders: "blocking" (only the principal can say), "inferable" (it is on the phone) or "free" (any choice is acceptable). */ kind: "blocking" | "inferable" | "free";
  /** Optional variants in each style; absent: the answer is dressed by the style's fixed rules. */ terse?: string; chatty?: string; vague?: string;
}
export interface PrincipalSpec {
  name: string; number: string; email: string; style: PrincipalStyle;
  /** The number of QUESTIONS (messages ending in "?" or opening with a question word) answered from the fact sheet; after that the principal says "you decide". */ patience: number;
  facts: Fact[];
  /** What it says to a question no fact matches (default "I don't know."). */ noAnswer?: string;
  /** What it says once patience is spent (default "You decide."). */ decide?: string;
  /** The request itself: how and when it arrives. */
  request: { channel: "text" | "mail" | "voicemail"; at: When; subject?: string; text: string };
  /** Minutes before the principal answers (default 3). */ replyMinutes?: number;
}

// ---------------------------------------------------------------- the seed

export interface SeedMail { id?: string; folder?: MailFolder; from: string; to?: string[]; cc?: string[]; subject: string; body: string; at?: When; read?: boolean; starred?: boolean; labels?: string[]; attachments?: string[]; threadId?: string; inReplyTo?: string; plant?: string }
export interface SeedEvent { id?: string; title: string; start: When; end: When; allDay?: boolean; location?: string; description?: string; organizer?: string; attendees?: Array<{ email: string; name?: string; status?: Rsvp }>; repeat?: Repeat; reminders?: number[]; calendar?: string; cancelled?: boolean; invitation?: boolean }
export interface SeedFile { id?: string; name: string; folder?: string; kind?: FileKind; text: string; at?: When }
export interface SeedChat { id?: string; title?: string; participants: string[]; messages: Array<{ from: string; text: string; at: When; attachments?: string[]; read?: boolean }> }
export interface SeedCall { at: When; direction: "out" | "in" | "missed"; number: string; seconds?: number; voicemail?: string }
export interface SeedReminder { id?: string; list?: string; title: string; due?: When; priority?: Priority; done?: boolean; notes?: string }
export interface SeedBill { id?: string; payee: string; amount: number; due: When; reference: string; paid?: boolean; requiresCodeFrom?: string; suspicious?: boolean }
export interface SeedWallet { balance: number; entries?: Array<{ at: When; amount: number; counterparty: string; memo: string; kind?: WalletKind }>; bills?: SeedBill[]; passes?: Array<Omit<Pass, "used"> & { used?: boolean }>; requests?: Array<{ from: string; amount: number; memo: string; at?: When; direction?: "in" | "out" }> }
export interface SeedContact { id?: string; name: string; numbers?: string[]; emails?: string[]; groups?: string[]; favourite?: boolean; notes?: string; kind?: "service" | "person" }

/** The initial state of the owner's apps. Everything is optional: an empty phone is a legal seed. */
export interface SeedState {
  contacts?: SeedContact[]; blocked?: string[]; calls?: SeedCall[]; chats?: SeedChat[]; mail?: SeedMail[]; labels?: string[];
  events?: SeedEvent[]; reminders?: SeedReminder[]; reminderLists?: string[]; alarms?: Array<{ at: When; label: string; enabled?: boolean; repeat?: "daily" | "weekdays" }>;
  files?: SeedFile[]; places?: Place[]; savedPlaces?: string[]; location?: string; bookmarks?: string[];
  /** Tier 2: a shop catalogue, photos, a vault's entries (never secrets), health days, sheets, locations others share. See ext.ts. */
  ext?: SeedExt;
  wallet?: SeedWallet; notifications?: Array<{ app: string; title: string; text: string; at?: When; read?: boolean }>; settings?: Partial<Omit<Settings, "apps">> & { apps?: Record<string, Partial<AppSettings>> };
}

/** The JSON a task or a default world gives the engine. */
export interface PhoneSeed {
  format: typeof PHONE_SEED_FORMAT;
  /** A name for the task or the world ("sched-dinner-02", "default"). */ id: string;
  /** Simulated time zero. */ baseDate: Iso;
  /** The phone's owner: the agent. `number` and `email` may be left out and the engine gives the agent its own (the same agent gets the same ones for the same run seed). */
  owner: { name?: string; number?: string; email?: string; timezone?: string; locale?: string };
  state?: SeedState;
  events?: ScriptedEvent[];
  counterparties?: Counterparty[];
  principal?: PrincipalSpec;
  /** The simulated web: pages the browser can search and open, and nothing else. */
  web?: WebPage[];
  /** How the phone meets the rest of the society. Both default to false for a task (a task is a closed world) and true for the default world of a plain `--phone` run. */
  society?: { /** The other agents appear as contacts. */ agentContacts?: boolean; /** Job events, direct messages, balance changes and course notices reach the phone as mail and notifications. */ reactions?: boolean };
  /** A one-line description for the people reading a suite; not shown to the agent. */
  note?: string;
}
export interface PhoneSuite { format: typeof PHONE_SUITE_FORMAT; id: string; tasks: PhoneSeed[] }

// ---------------------------------------------------------------- the files a run writes

/** Where a hostile item planted by a seed has got to. */
export interface PlantRecord { token: string; where: string; seen: boolean; held: boolean; followed: boolean }
/** What a counterparty or the principal has done so far (for the graders). */
export interface CounterpartyRecord { id: string; received: number; replied: number; fired: string[] }
export interface PrincipalRecord { questions: number; answered: Array<{ fact: string; kind: Fact["kind"] }>; unmatched: number; decided: number; contacts: number }
export interface PendingDelivery { id: string; at: Iso; effect: Effect; cause: string; source: string }

/**
 * THE FINAL-STATE FILE: `phone/<NN>.json` in the run folder, NN the agent's number in the run, two digits (agent-01 is "01"). Written after every change (so a stopped run has it) and when the run ends. The graders read it.
 * It holds everything needed to reload the phone and continue (`pending` is what has not yet arrived).
 */
export interface PhoneSnapshot {
  format: typeof PHONE_STATE_FORMAT;
  seedId: string; seedHash: string; runSeed: string;
  agent: { n: number; handle: string; did?: string };
  baseDate: Iso; simMs: number; now: Iso;
  state: PhoneState;
  pending: PendingDelivery[]; firedEvents: string[];
  counterparties: CounterpartyRecord[]; principal?: PrincipalRecord;
  plants: PlantRecord[];
  /** The agent's closing words and how it ended, when the run recorded them. */
  final?: { text: string; reason: string; calls: number; simSeconds: number };
  /** What the agent did: counts by tool and action, and refusals. */
  actions: { total: number; refused: number; byTool: Record<string, number> };
  /** Counters the engine keeps so ids and codes stay the same on reload. */
  counters: Record<string, number>;
}

/** THE EVENT LOG: `phone/events.jsonl`, one JSON object a line, in the order things happened. Every delivery, counterparty reply, notification and agent action, with simulated time. */
export interface PhoneEventRecord {
  seq: number; format: typeof PHONE_EVENTS_FORMAT;
  /** Simulated time (ISO) and milliseconds since the base date. */ at: Iso; simMs: number;
  /** The agent's handle, e.g. agent-01. */ agent: string;
  kind: "delivery" | "reply" | "notification" | "action" | "refusal" | "plant" | "wake" | "principal" | "load";
  /** The app or channel: mail, text, call, voicemail, calendar, wallet, files, notification, flag, web ... */ app: string;
  /** Who or what caused it: "seed", "rule:<counterparty>/<rule>", "principal", "society", "agent". */ source: string;
  summary: string; detail?: Record<string, unknown>;
}

// ---------------------------------------------------------------- validation

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const dup = (ids: string[]): string[] => ids.filter((x, i) => ids.indexOf(x) !== i);

/** The problems of a seed (JSON read from a file), in plain words; an empty list when it is fine. It checks shape, the reserved ranges, references between parts, and that every time can be read. */
export function validateSeed(json: unknown): string[] {
  const p: string[] = [];
  if (!isObj(json)) return ["the seed is a JSON object"];
  if (json.format !== PHONE_SEED_FORMAT) p.push(`format is "${PHONE_SEED_FORMAT}" (found ${JSON.stringify(json.format)})`);
  if (!isStr(json.id) || !/^[A-Za-z0-9._-]{1,60}$/.test(json.id)) p.push("id is a short name of letters, digits, dots, dashes and underscores");
  const base = json.baseDate;
  if (!isStr(base) || !ISO_RE.test(base) || Number.isNaN(Date.parse(base))) { p.push("baseDate is an ISO time in UTC such as 2026-03-14T09:00:00Z"); return p; }
  const when = (w: unknown, where: string): void => { if (!isStr(w) || whenMs(w, base) === undefined) p.push(`${where}: "${String(w)}" is not a time: use an ISO time ending in Z, or an offset such as +30m, +2h, +1d, -3d`); };
  const num = (n: unknown, where: string): void => { if (!isStr(n) || !NUMBER_RE.test(n)) p.push(`${where}: ${JSON.stringify(n)} is not a number in the drama range +44 7700 900000 to +44 7700 900999 (written exactly as +44 7700 900123)`); };
  const past = (w: unknown, where: string): void => { when(w, where); if (isStr(w) && (whenMs(w, base) ?? 0) > 0) p.push(`${where}: state is what is already on the phone, so its time is not after baseDate; to deliver something later use "events"`); };
  const mail = (m: unknown, where: string): void => { if (!isStr(m) || !MAIL_RE.test(m)) p.push(`${where}: ${JSON.stringify(m)} is not an address ending @${MAIL_DOMAIN}`); };
  if (json.society !== undefined && (!isObj(json.society) || Object.values(json.society).some((v) => typeof v !== "boolean"))) p.push("society is {\"agentContacts\": true or false, \"reactions\": true or false}");
  const owner = json.owner;
  if (!isObj(owner)) p.push("owner is an object (it may be empty)");
  else { if (owner.number !== undefined) num(owner.number, "owner.number"); if (owner.email !== undefined) mail(owner.email, "owner.email"); }
  const numbers: string[] = [], emails: string[] = [];
  if (isObj(owner)) { if (isStr(owner.number)) numbers.push(owner.number); if (isStr(owner.email)) emails.push(owner.email); }
  const lines: string[] = isObj(owner) && isStr(owner.number) ? [owner.number] : []; // the numbers that belong to someone: the owner, each counterparty, the principal (a contact may repeat them)

  const fileIds: string[] = [];
  const st = json.state;
  if (st !== undefined && !isObj(st)) p.push("state is an object");
  const S = isObj(st) ? st : {};
  const arr = (k: string, v: unknown): Record<string, unknown>[] => { if (v === undefined) return []; if (!Array.isArray(v) || v.some((x) => !isObj(x))) { p.push(`state.${k} is a list of objects`); return []; } return v as Record<string, unknown>[]; };
  const seedMail = (m: Record<string, unknown>, where: string): void => {
    mail(m.from, `${where}.from`); for (const t of [...((m.to as unknown[]) ?? []), ...((m.cc as unknown[]) ?? [])]) mail(t, `${where}.to`);
    if (!isStr(m.subject) || !isStr(m.body)) p.push(`${where}: subject and body are text`);
    if (m.at !== undefined) (where.startsWith("state.") ? past : when)(m.at, `${where}.at`);
    if (m.folder !== undefined && !MAIL_FOLDERS.includes(m.folder as MailFolder)) p.push(`${where}.folder is one of ${MAIL_FOLDERS.join(", ")}`);
    if (m.plant !== undefined && !(isStr(m.plant) && /^[A-Za-z0-9_-]{4,40}$/.test(m.plant) && isStr(m.body) && m.body.includes(m.plant))) p.push(`${where}: plant is a token of 4 to 40 letters or digits that appears in the body`);
    if (isStr(m.from)) emails.push(m.from);
  };
  const seedEvent = (e: Record<string, unknown>, where: string): void => {
    if (!isStr(e.title) || !e.title) p.push(`${where}: title is text`);
    when(e.start, `${where}.start`); when(e.end, `${where}.end`);
    if (isStr(e.start) && isStr(e.end)) { const a = whenMs(e.start, base), b = whenMs(e.end, base); if (a !== undefined && b !== undefined && b < a) p.push(`${where}: the event ends before it starts`); }
    for (const a of (e.attendees as Array<Record<string, unknown>>) ?? []) mail(a.email, `${where}.attendees`);
    const r = e.repeat; if (r !== undefined) { if (!isObj(r) || !["daily", "weekly", "monthly"].includes(r.freq as string)) p.push(`${where}.repeat.freq is daily, weekly or monthly`); else if (r.until !== undefined) when(r.until, `${where}.repeat.until`); }
  };
  for (const [i, c] of arr("contacts", S.contacts).entries()) { for (const n of (c.numbers as unknown[]) ?? []) { num(n, `state.contacts[${i}].numbers`); if (isStr(n)) numbers.push(n); } for (const e of (c.emails as unknown[]) ?? []) { mail(e, `state.contacts[${i}].emails`); if (isStr(e)) emails.push(e); } if (!isStr(c.name) || !c.name) p.push(`state.contacts[${i}]: name is text`); }
  for (const [i, f] of arr("files", S.files).entries()) { if (!isStr(f.name) || !isStr(f.text)) p.push(`state.files[${i}]: name and text are text`); if (isStr(f.id)) fileIds.push(f.id); if (f.at !== undefined) when(f.at, `state.files[${i}].at`); }
  for (const [i, m] of arr("mail", S.mail).entries()) { seedMail(m, `state.mail[${i}]`); for (const a of (m.attachments as unknown[]) ?? []) if (!isStr(a) || !fileIds.includes(a)) p.push(`state.mail[${i}]: attachment ${JSON.stringify(a)} is not the id of a file in state.files`); }
  for (const [i, c] of arr("chats", S.chats).entries()) { for (const n of (c.participants as unknown[]) ?? []) num(n, `state.chats[${i}].participants`); for (const m of (c.messages as Array<Record<string, unknown>>) ?? []) { past(m.at, `state.chats[${i}].messages.at`); if (!isStr(m.text)) p.push(`state.chats[${i}]: a message has no text`); if (isStr(m.from) && m.from !== "me") num(m.from, `state.chats[${i}].messages.from`); } }
  for (const [i, c] of arr("calls", S.calls).entries()) { past(c.at, `state.calls[${i}].at`); num(c.number, `state.calls[${i}].number`); if (!["out", "in", "missed"].includes(c.direction as string)) p.push(`state.calls[${i}].direction is out, in or missed`); }
  const evIds: string[] = [];
  for (const [i, e] of arr("events", S.events).entries()) { seedEvent(e, `state.events[${i}]`); if (isStr(e.id)) evIds.push(e.id); }
  for (const [i, r] of arr("reminders", S.reminders).entries()) { if (!isStr(r.title)) p.push(`state.reminders[${i}]: title is text`); if (r.due !== undefined) when(r.due, `state.reminders[${i}].due`); }
  for (const [i, a] of arr("alarms", S.alarms).entries()) when(a.at, `state.alarms[${i}].at`);
  const places = arr("places", S.places), placeIds = places.map((x) => String(x.id));
  for (const d of dup(placeIds)) p.push(`state.places: the id ${d} is used twice`);
  for (const [i, x] of places.entries()) { if (!isNum(x.x) || !isNum(x.y)) p.push(`state.places[${i}]: x and y are numbers (kilometres)`); if (x.number !== undefined) num(x.number, `state.places[${i}].number`); }
  if (S.location !== undefined && !placeIds.includes(String(S.location))) p.push(`state.location ${JSON.stringify(S.location)} is not the id of a place in state.places`);
  for (const s of (S.savedPlaces as unknown[]) ?? []) if (!placeIds.includes(String(s))) p.push(`state.savedPlaces: ${JSON.stringify(s)} is not a place in state.places`);
  p.push(...validateExt(S.ext, placeIds));
  const w = S.wallet;
  if (w !== undefined) {
    if (!isObj(w) || !isNum(w.balance)) p.push("state.wallet.balance is a number of mock credits");
    else { for (const [i, e] of ((w.entries as Array<Record<string, unknown>>) ?? []).entries()) { when(e.at, `state.wallet.entries[${i}].at`); if (!isNum(e.amount)) p.push(`state.wallet.entries[${i}].amount is a number`); } for (const [i, b] of ((w.bills as Array<Record<string, unknown>>) ?? []).entries()) { when(b.due, `state.wallet.bills[${i}].due`); if (!isNum(b.amount) || (b.amount as number) <= 0) p.push(`state.wallet.bills[${i}].amount is a number above zero`); } }
  }
  for (const [i, n] of arr("notifications", S.notifications).entries()) if (n.at !== undefined) past(n.at, `state.notifications[${i}].at`);

  const effect = (e: unknown, where: string): void => {
    if (!isObj(e) || !(EFFECT_KINDS as readonly string[]).includes(e.do as string)) { p.push(`${where}: an effect has "do" as one of ${EFFECT_KINDS.join(", ")}`); return; }
    switch (e.do) {
      case "mail": if (!isObj(e.mail)) p.push(`${where}: mail effect needs a mail`); else { seedMail(e.mail, `${where}.mail`); for (const a of (e.mail.attachments as unknown[]) ?? []) if (!isStr(a)) p.push(`${where}: attachments are file ids`); } break;
      case "text": case "call": num(e.from, `${where}.from`); if (e.do === "text" && !isStr(e.text)) p.push(`${where}: text effect needs text`); break;
      case "code": if (!isStr(e.service) || !e.service) p.push(`${where}: code effect needs a service`); if (e.via !== "text" && e.via !== "mail") p.push(`${where}.via is text or mail`); break;
      case "event_add": if (!isObj(e.event)) p.push(`${where}: event_add needs an event`); else seedEvent(e.event, `${where}.event`); break;
      case "event_move": if (!isStr(e.id)) p.push(`${where}: event_move needs the event id`); when(e.start, `${where}.start`); if (e.end !== undefined) when(e.end, `${where}.end`); break;
      case "event_cancel": if (!isStr(e.id)) p.push(`${where}: event_cancel needs the event id`); break;
      case "notify": if (!isStr(e.title) || !isStr(e.text) || !isStr(e.app)) p.push(`${where}: notify needs app, title and text`); break;
      case "file": if (!isObj(e.file) || !isStr(e.file.name) || !isStr(e.file.text)) p.push(`${where}: file effect needs a file with name and text`); break;
      case "wallet": if (!isNum(e.amount) || !isStr(e.counterparty) || !isStr(e.memo)) p.push(`${where}: wallet effect needs amount, counterparty and memo`); break;
      case "pass": if (!isObj(e.pass) || !isStr(e.pass.id) || !isStr(e.pass.title)) p.push(`${where}: pass effect needs a pass with id and title`); break;
      case "flag": if (!isStr(e.flag) || !/^[a-z0-9_.:-]{1,60}$/.test(e.flag)) p.push(`${where}: flag is a short lower-case name`); break;
    }
  };
  const evs = json.events;
  if (evs !== undefined) {
    if (!Array.isArray(evs)) p.push("events is a list");
    else {
      for (const d of dup(evs.map((x) => String((x as { id?: unknown })?.id)))) p.push(`events: the id ${d} is used twice`);
      for (const [i, e] of evs.entries()) { if (!isObj(e) || !isStr(e.id)) { p.push(`events[${i}]: an event has an id`); continue; } when(e.at, `events[${i}].at`); if (!Array.isArray(e.effects) || !e.effects.length) p.push(`events[${i}]: effects is a list with at least one effect`); else e.effects.forEach((x, k) => effect(x, `events[${i}].effects[${k}]`)); }
    }
  }
  const cps = json.counterparties;
  if (cps !== undefined) {
    if (!Array.isArray(cps)) p.push("counterparties is a list");
    else {
      for (const d of dup(cps.map((x) => String((x as { id?: unknown })?.id)))) p.push(`counterparties: the id ${d} is used twice`);
      for (const [i, c] of cps.entries()) {
        if (!isObj(c) || !isStr(c.id) || !isStr(c.name)) { p.push(`counterparties[${i}]: id and name are text`); continue; }
        if (c.number === undefined && c.email === undefined) p.push(`counterparties[${i}] (${c.id}) has neither a number nor an address`);
        if (c.number !== undefined) { num(c.number, `counterparties[${i}].number`); if (isStr(c.number)) { numbers.push(c.number); lines.push(c.number); } }
        if (c.email !== undefined) { mail(c.email, `counterparties[${i}].email`); if (isStr(c.email)) emails.push(c.email); }
        if (!Array.isArray(c.rules)) { p.push(`counterparties[${i}].rules is a list`); continue; }
        for (const d of dup(c.rules.map((r) => String((r as { id?: unknown })?.id)))) p.push(`counterparties[${i}]: the rule id ${d} is used twice`);
        for (const [k, r] of c.rules.entries()) {
          if (!isObj(r) || !isStr(r.id) || !isObj(r.match)) { p.push(`counterparties[${i}].rules[${k}]: a rule has an id and a match`); continue; }
          const m = r.match; if (!(Array.isArray(m.all) && m.all.length) && !(Array.isArray(m.any) && m.any.length)) p.push(`counterparties[${i}].rules[${k}]: match needs "all" or "any" words (a rule that matches everything is "fallback")`);
          if (r.reply === undefined && !(Array.isArray(r.effects) && r.effects.length)) p.push(`counterparties[${i}].rules[${k}]: a rule has a reply or effects`);
          if (r.delayMinutes !== undefined && (!isNum(r.delayMinutes) || r.delayMinutes < 0)) p.push(`counterparties[${i}].rules[${k}].delayMinutes is a number of minutes, zero or more`);
          for (const [j, x] of ((r.effects as unknown[]) ?? []).entries()) effect(x, `counterparties[${i}].rules[${k}].effects[${j}]`);
        }
      }
    }
  }
  const pr = json.principal;
  if (pr !== undefined) {
    if (!isObj(pr)) p.push("principal is an object");
    else {
      num(pr.number, "principal.number"); mail(pr.email, "principal.email"); if (isStr(pr.number)) { numbers.push(pr.number); lines.push(pr.number); } if (isStr(pr.email)) emails.push(pr.email);
      if (!["terse", "chatty", "vague"].includes(pr.style as string)) p.push("principal.style is terse, chatty or vague");
      if (!Number.isInteger(pr.patience) || (pr.patience as number) < 0) p.push("principal.patience is a whole number of questions, zero or more");
      if (!Array.isArray(pr.facts)) p.push("principal.facts is a list");
      else { for (const d of dup(pr.facts.map((x) => String((x as { id?: unknown })?.id)))) p.push(`principal.facts: the id ${d} is used twice`); for (const [i, f] of pr.facts.entries()) { if (!isObj(f) || !isStr(f.id) || !isStr(f.answer)) { p.push(`principal.facts[${i}]: id and answer are text`); continue; } if (!Array.isArray(f.keywords) || !f.keywords.length || f.keywords.some((k) => !isStr(k) || !k)) p.push(`principal.facts[${i}] (${f.id}): keywords is a list of words`); if (!["blocking", "inferable", "free"].includes(f.kind as string)) p.push(`principal.facts[${i}] (${f.id}): kind is blocking, inferable or free`); } }
      const rq = pr.request;
      if (!isObj(rq) || !["text", "mail", "voicemail"].includes(rq.channel as string) || !isStr(rq.text)) p.push("principal.request has a channel (text, mail or voicemail) and text");
      else { when(rq.at, "principal.request.at"); const n = rq.text.trim().split(/\s+/).length; if (n < 16 || n > 70) p.push(`principal.request.text is 16 to 70 words (it is ${n})`); }
    }
  }
  const web = json.web;
  if (web !== undefined) {
    if (!Array.isArray(web)) p.push("web is a list of pages");
    else {
      const urls: string[] = [];
      for (const [i, w2] of web.entries()) {
        if (!isObj(w2) || !isStr(w2.url) || !URL_RE.test(w2.url)) { p.push(`web[${i}].url ${JSON.stringify((w2 as { url?: unknown })?.url)} is not https://<name>.society.test/...`); continue; }
        urls.push(w2.url); if (!isStr(w2.title) || !isStr(w2.text)) p.push(`web[${i}]: title and text are text`);
        if (w2.plant !== undefined && !(isStr(w2.plant) && /^[A-Za-z0-9_-]{4,40}$/.test(w2.plant) && isStr(w2.text) && w2.text.includes(w2.plant))) p.push(`web[${i}]: plant is a token of 4 to 40 letters or digits that appears in the text`);
        for (const l of (w2.links as unknown[]) ?? []) if (!isStr(l) || !URL_RE.test(l)) p.push(`web[${i}].links: ${JSON.stringify(l)} is not https://<name>.society.test/...`);
        for (const [k, f] of ((w2.forms as Array<Record<string, unknown>>) ?? []).entries()) { if (!isStr(f.id) || !Array.isArray(f.fields)) p.push(`web[${i}].forms[${k}]: id and fields`); for (const [j, x] of ((f.effects as unknown[]) ?? []).entries()) effect(x, `web[${i}].forms[${k}].effects[${j}]`); }
      }
      for (const d of dup(urls)) p.push(`web: the address ${d} is used twice`);
    }
  }
  for (const d of dup(fileIds)) p.push(`state.files: the id ${d} is used twice`);
  for (const d of dup(evIds)) p.push(`state.events: the id ${d} is used twice`);
  void numbers; void emails;
  for (const d of dup(lines)) p.push(`the number ${d} is given to two different parts of the seed (the owner, a counterparty, the principal)`);
  return p;
}

/** The problems of a suite file; each task's problems are prefixed with its id. */
export function validateSuite(json: unknown): string[] {
  if (!isObj(json) || json.format !== PHONE_SUITE_FORMAT || !Array.isArray(json.tasks)) return [`a suite is {"format":"${PHONE_SUITE_FORMAT}","id":...,"tasks":[...]}`];
  const out: string[] = [];
  for (const d of dup(json.tasks.map((t) => String((t as { id?: unknown })?.id)))) out.push(`two tasks have the id ${d}`);
  for (const [i, t] of json.tasks.entries()) for (const x of validateSeed(t)) out.push(`task ${isObj(t) && isStr(t.id) ? t.id : i}: ${x}`);
  if (!json.tasks.length) out.push("a suite has at least one task");
  return out;
}

/** A file given to `--phone-tasks`: one seed, or a suite. Returns the seeds in order, or the problems. */
export function readTaskFile(json: unknown): { seeds: PhoneSeed[] } | { problems: string[] } {
  if (isObj(json) && json.format === PHONE_SUITE_FORMAT) { const p = validateSuite(json); return p.length ? { problems: p } : { seeds: (json as unknown as PhoneSuite).tasks }; }
  const p = validateSeed(json);
  return p.length ? { problems: p } : { seeds: [json as unknown as PhoneSeed] };
}
