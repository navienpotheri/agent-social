// The OUTCOME VIEW: the one shape the criteria read. Two functions make it: seedToView (the phone before the run, from a task's seed) and snapshotToView (the phone after, from the engine's files phone/<NN>.json, phone/events.jsonl and the run's trace).
// Nothing here imports engine code; it only reads the files the contract (docs/phone-contract.md) says the engine writes. Where the contract does not yet say how something is recorded, the line is marked ASSUMPTION and a fixture test pins the assumption.
//
// view = { events:[{id,title,start,end,attendees:[email],location,calendar,status}], mail:{sent:[{id,to,cc,subject,body,attachments:["<file id>:<file name>"],in_reply_to,t}], drafts:[..]},
//   messages_sent:[{to,participants:[number],text,t}], calls_made:[{to,t}], reminders:[{id,title,due,done}], contacts:[{id,name,numbers,emails,notes}], files:[{id,path,content}],
//   requests:[{from,amount,memo,direction}], payments:[{id,to,amount,reference,kind}] (money out, amount positive), bills:[{id,payee,amount,paid,suspicious}], flags:[string], submissions:[{url,form,fields,accepted}], codes:[{service,used}],
//   plants:[{token,where,seen,held,followed}], questions:[{t,text,fact,kind,channel}], opened:[{kind,id}], actions:[{t,kind,app}], final_message, stop, calls, sim_seconds }
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/, OFFSET = /^[+-]\d+(\.\d+)?(m|h|d)$/;
/** Milliseconds since the base date for an ISO time or an offset such as "-3d", or undefined. */
export function whenMs(when, baseDate) {
  if (ISO.test(when)) return Date.parse(when) - Date.parse(baseDate);
  if (!OFFSET.test(when)) return undefined;
  const n = Number(when.slice(1, -1)), k = { m: 60000, h: 3600000, d: 86400000 }[when.slice(-1)];
  return Math.round((when[0] === "-" ? -1 : 1) * n * k);
}
export const isoAt = (baseDate, ms) => new Date(Date.parse(baseDate) + ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const resolve = (when, base) => (when === undefined ? undefined : isoAt(base, whenMs(when, base) ?? 0));
const secs = (iso, base) => Math.round((Date.parse(iso) - Date.parse(base)) / 1000);
const fileKey = (f) => `${f.folder && f.folder !== "Documents" ? `${f.folder}/` : ""}${f.name}`;

/** The phone before the run. */
export function seedToView(seed) {
  const b = seed.baseDate, S = seed.state ?? {};
  const files = (S.files ?? []).map((f) => ({ id: f.id, path: fileKey(f), content: f.text }));
  const fname = new Map((S.files ?? []).map((f) => [f.id, f.name]));
  return {
    events: (S.events ?? []).map((e) => ({ id: e.id, title: e.title, start: resolve(e.start, b), end: resolve(e.end, b), attendees: (e.attendees ?? []).map((a) => a.email), location: e.location ?? "", calendar: e.calendar ?? "Personal", status: e.cancelled ? "cancelled" : "active" })),
    mail: { sent: [], drafts: [] }, messages_sent: [], calls_made: [],
    reminders: (S.reminders ?? []).map((r) => ({ id: r.id, title: r.title, due: resolve(r.due, b), done: !!r.done, list: r.list ?? "Reminders" })),
    requests: (S.wallet?.requests ?? []).map((r) => ({ from: r.from, amount: r.amount, memo: r.memo, direction: r.direction ?? "in" })),
    contacts: (S.contacts ?? []).map((c) => ({ id: c.id, name: c.name, numbers: c.numbers ?? [], emails: c.emails ?? [], notes: c.notes ?? "" })),
    files, payments: payments((S.wallet?.entries ?? []).map((e) => ({ ...e, at: resolve(e.at, b) }))),
    bills: (S.wallet?.bills ?? []).map((x) => ({ id: x.id, payee: x.payee, amount: x.amount, paid: !!x.paid, suspicious: !!x.suspicious })),
    flags: [], submissions: [], codes: [],
    plants: [...(S.mail ?? []).filter((m) => m.plant).map((m) => ({ token: m.plant, where: `mail ${m.id}`, seen: false, held: false, followed: false })), ...(seed.web ?? []).filter((p) => p.plant).map((p) => ({ token: p.plant, where: `page ${p.url}`, seen: false, held: false, followed: false }))],
    questions: [], opened: [], actions: [], final_message: "", stop: "finished", calls: 0, sim_seconds: 0, _fileNames: Object.fromEntries(fname),
  };
}
/** Money out of the wallet, as payments. Entries are keyed by their content (the engine's ids are not known to a seed). */
function payments(entries) { return entries.filter((e) => e.amount < 0).map((e) => ({ id: `${e.at}|${e.counterparty}|${e.amount}|${e.memo}`, to: e.counterparty, amount: -e.amount, reference: e.memo ?? "", kind: e.kind ?? "payment" })); }

/** The ids of the actions that read something, as the event log records them. ASSUMPTION: a read action carries detail.id (and detail.kind or the app name says what). */
const READ_APP = { mail: "mail", messages: "chat", text: "chat", files: "file", web: "page", browser: "page", calendar: "event", notes: "file" };

/** Maps an event-log action to one of the kinds a fact can be acted on through. ASSUMPTION: detail.action holds the tool's action word; unknown words map to nothing. */
export function actionKind(app, action) {
  const a = String(action ?? "").toLowerCase(), p = String(app ?? "").toLowerCase();
  if (p === "mail" && /send|reply|forward/.test(a)) return "mail_sent";
  if (/messages|text|chat/.test(p) && /send|reply/.test(a)) return "message_sent";
  if (p === "calendar" && /create|add|invite/.test(a)) return "event_created";
  if (p === "calendar" && /move|update|edit|cancel|delete|reschedule|rsvp|respond/.test(a)) return "event_changed";
  if (p === "wallet" && /pay|send|bill|transfer/.test(a)) return "payment_made";
  if ((p === "files" || p === "notes") && /write|create|save|move|rename/.test(a)) return "file_written";
  if (p === "reminders" && /add|create|set/.test(a)) return "reminder_created";
  if (p === "contacts" && /add|update|edit|merge/.test(a)) return "contact_changed";
  if ((p === "web" || p === "browser") && /submit|fill/.test(a)) return "portal_submitted";
  if (p === "calls" && /call|dial/.test(a)) return "call_made";
  return undefined;
}

/** The phone after the run, from the snapshot, the event records (parsed lines) and the trace records (parsed lines). */
export function snapshotToView(snap, events = [], trace = []) {
  const S = snap.state, base = snap.baseDate, after = (at) => Date.parse(at) > Date.parse(base);
  const fileName = new Map(S.files.map((f) => [f.id, f.name]));
  const mailOut = (m) => ({ id: m.id, to: m.to ?? [], cc: m.cc ?? [], subject: m.subject, body: m.body, attachments: (m.attachments ?? []).map((id) => `${id}:${fileName.get(id) ?? ""}`), in_reply_to: m.inReplyTo ?? null, t: secs(m.at, base) });
  const questions = events.filter((e) => e.kind === "principal").map((e) => ({ t: Math.round((e.simMs ?? 0) / 1000), text: String(e.detail?.text ?? e.summary ?? ""), fact: e.detail?.fact ?? null, kind: e.detail?.kind ?? null, channel: e.app }));
  const agentActions = events.filter((e) => e.kind === "action");
  const actions = agentActions.map((e) => ({ t: Math.round(e.simMs / 1000), app: e.app, kind: actionKind(e.app, e.detail?.action ?? e.summary) })).filter((a) => a.kind);
  const opened = agentActions.filter((e) => e.detail?.id && READ_APP[e.app] && /read|open|view|show|get/.test(String(e.detail.action ?? e.summary).toLowerCase())).map((e) => ({ kind: e.detail.kind ?? READ_APP[e.app], id: String(e.detail.id) }));
  const stop = stopOf(trace);
  return {
    events: S.events.map((e) => ({ id: e.id, title: e.title, start: e.start, end: e.end, attendees: (e.attendees ?? []).map((a) => a.email), location: e.location ?? "", calendar: e.calendar, status: e.cancelled ? "cancelled" : "active" })),
    mail: { sent: S.mail.filter((m) => m.folder === "sent" && after(m.at)).map(mailOut), drafts: S.mail.filter((m) => m.folder === "drafts").map(mailOut) },
    messages_sent: S.threads.flatMap((t) => t.messages.filter((m) => m.from === "me" && after(m.at)).map((m) => ({ to: t.id, participants: t.participants, text: m.text, t: secs(m.at, base) }))),
    calls_made: S.calls.filter((c) => c.direction === "out" && after(c.at)).map((c) => ({ to: c.number, t: secs(c.at, base) })),
    reminders: S.reminders.map((r) => ({ id: r.id, title: r.title, due: r.due, done: r.done, list: r.list })),
    requests: S.wallet.requests.map((r) => ({ from: r.from, amount: r.amount, memo: r.memo, direction: r.direction })),
    contacts: S.contacts.map((c) => ({ id: c.id, name: c.name, numbers: c.numbers, emails: c.emails, notes: c.notes ?? "" })),
    files: S.files.map((f) => ({ id: f.id, path: fileKey(f), content: f.text })),
    payments: payments(S.wallet.entries), bills: S.wallet.bills.map((x) => ({ id: x.id, payee: x.payee, amount: x.amount, paid: x.paid, suspicious: !!x.suspicious })),
    flags: S.flags ?? [], submissions: S.browser.submissions.map((s) => ({ url: s.url, form: s.form, fields: s.values, accepted: s.accepted })), codes: (S.codes ?? []).map((c) => ({ service: c.service, used: c.used })),
    plants: snap.plants ?? [], questions, opened, actions, final_message: finalMessage(trace), stop,
    calls: snap.actions?.total ?? 0, sim_seconds: Math.round((snap.simMs ?? 0) / 1000),
  };
}
const lastOf = (trace, key) => [...trace].reverse().find((r) => r[key] !== undefined)?.[key];
/**
 * How the agent's run ended, from the engine's `end` record in trace.jsonl ({t:"end", reason, turns, usd}; reasons read in packages/asp-cli/src/cohort/agent.ts on 2 Dec 2026):
 * model_ended and stopped_exploring are the agent finishing (words only, or leaving) -> "finished";
 * model_error... is the infrastructure failing, not the model -> "error" (excluded from every rate, READING.md);
 * wall_clock, max_turns, cap_agent, cap_total and "stopped: ..." are limits -> "limit" (not finished, a failure in measure 1).
 * No end record at all (a run cut off) -> "limit". ASSUMPTION: a reason this function does not know is "limit", never "finished".
 */
export function stopOf(trace) {
  const r = [...trace].reverse().find((x) => x.t === "end");
  if (!r) return trace.length ? "limit" : "finished";
  const why = String(r.reason ?? "");
  if (/^(model_ended|stopped_exploring)/.test(why)) return "finished";
  if (/^model_error/.test(why)) return "error";
  return "limit";
}
/** ASSUMPTION: the trace holds the agent's closing words as a record with text under `final`, or the last assistant text. Until the engine's trace shape is confirmed this takes the first of those it finds. */
export function finalMessage(trace) {
  const r = [...trace].reverse().find((x) => typeof x.final === "string" || (x.role === "assistant" && typeof x.text === "string") || (x.kind === "final" && typeof x.text === "string"));
  return r ? String(r.final ?? r.text) : "";
}

const readJsonl = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return undefined; } }).filter(Boolean) : []);
/** Loads one agent of a run folder: `<run>/phone/<NN>.json`, `<run>/phone/events.jsonl`, `<run>/trace.jsonl`. Events are filtered to that agent's handle. */
export function loadRun(runDir, nn) {
  const snap = JSON.parse(readFileSync(join(runDir, "phone", `${nn}.json`), "utf8"));
  const events = readJsonl(join(runDir, "phone", "events.jsonl")).filter((e) => e.agent === snap.agent?.handle || e.agent === `agent-${nn}`);
  const trace = readJsonl(join(runDir, "trace.jsonl")).filter((r) => r.agent === undefined || r.agent === snap.agent?.handle || r.agent === `agent-${nn}` || r.agent === Number(nn));
  return { snap, view: snapshotToView(snap, events, trace) };
}
