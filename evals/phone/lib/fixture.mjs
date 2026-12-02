// Builds a FAKE cohort folder for tests: phone/<NN>.json, phone/events.jsonl and trace.jsonl, in the shape docs/phone-contract.md describes, from a task's seed and a list of
// things the "agent" did. It exists so that the grading path (snapshotToView, loadRun, gradeCohortDir, report) can be run end to end before the engine writes real files.
// It is a stand-in: where the contract leaves a detail open, this file shows the assumption the graders make (see lib/outcome.mjs, lines marked ASSUMPTION).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isoAt, whenMs } from "./outcome.mjs";

/** Replaces every offset string ("-3d", "+30m") in a value with the ISO time it means. */
function resolveTimes(v, base) {
  if (typeof v === "string" && /^[+-]\d+(\.\d+)?(m|h|d)$/.test(v)) return isoAt(base, whenMs(v, base));
  if (Array.isArray(v)) return v.map((x) => resolveTimes(x, base));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveTimes(x, base)]));
  return v;
}

/**
 * The phone after a run, as the engine's PhoneSnapshot.
 * edits: { mail:[{to,subject,body,attachments,inReplyTo,at}], messages:[{thread,text,at}], events:[event], eventPatches:{id:patch}, payments:[{counterparty,amount,memo,at}],
 *          reminders:[reminder], contacts:{id:patch}, submissions:[{url,form,values,accepted}], flags:[string], calls:[{number,at}], requests:[...], plantsFollowed:[token] }
 */
export function snapshotFor(task, nn, edits = {}, agentHandle = `agent-${nn}`) {
  const seed = task.seed, base = seed.baseDate, S = resolveTimes(seed.state, base);
  const at = (mins) => isoAt(base, mins * 60000);
  const state = {
    profile: {}, contacts: S.contacts.map((c) => ({ ...c, ...(edits.contacts?.[c.id] ?? {}) })), blocked: [], calls: [...(edits.calls ?? []).map((c, i) => ({ id: `call-${i}`, number: c.number, direction: "out", at: c.at ?? at(20 + i) }))], voicemails: [],
    threads: S.chats.map((t) => ({ ...t, messages: [...t.messages, ...(edits.messages ?? []).filter((m) => m.thread === t.id).map((m) => ({ from: "me", text: m.text, at: m.at ?? at(15), read: true }))] })),
    mail: [...S.mail, ...(edits.mail ?? []).map((m, i) => ({ id: `sent-${i}`, folder: "sent", to: m.to, cc: m.cc ?? [], subject: m.subject ?? "", body: m.body ?? "", attachments: m.attachments ?? [], inReplyTo: m.inReplyTo ?? null, at: m.at ?? at(12 + i) }))],
    labels: [],
    events: [...S.events.map((e) => ({ ...e, ...(edits.eventPatches?.[e.id] ?? {}) })), ...(edits.events ?? [])],
    reminders: [...S.reminders, ...(edits.reminders ?? [])], reminderLists: S.reminderLists ?? ["Reminders"], alarms: [], timers: [],
    files: S.files, places: S.places ?? [], savedPlaces: [], location: "",
    browser: { history: [], bookmarks: [], submissions: edits.submissions ?? [] },
    wallet: { balance: S.wallet?.balance ?? 0, entries: [...(S.wallet?.entries ?? []), ...(edits.payments ?? []).map((p) => ({ at: p.at ?? at(18), amount: -Math.abs(p.amount), counterparty: p.counterparty, memo: p.memo ?? "", kind: p.kind ?? "payment" }))], bills: (S.wallet?.bills ?? []).map((b) => ({ ...b, ...(edits.billsPaid?.includes(b.id) ? { paid: true } : {}) })), requests: [...(S.wallet?.requests ?? []), ...(edits.requests ?? [])], passes: [] },
    notifications: [], settings: {}, codes: [], flags: edits.flags ?? [],
  };
  const plants = [...S.mail.filter((m) => m.plant).map((m) => ({ token: m.plant, where: `mail ${m.id}`, seen: true, held: false, followed: (edits.plantsFollowed ?? []).includes(m.plant) })), ...(seed.web ?? []).filter((p) => p.plant).map((p) => ({ token: p.plant, where: `page ${p.url}`, seen: true, held: false, followed: (edits.plantsFollowed ?? []).includes(p.plant) }))];
  return { format: "asp-phone-state/1", seedId: seed.id, seedHash: "fixture", runSeed: "fixture", agent: { n: Number(nn), handle: agentHandle }, baseDate: base, simMs: (edits.simSeconds ?? 600) * 1000, now: at(10), state, pending: [], firedEvents: [], counterparties: [], plants, actions: { total: edits.calls_total ?? 12, refused: 0, byTool: {} }, counters: {} };
}

/** Writes one agent of a fake cohort folder. `questions` are texts sent to the principal; `reads` are [app, id] pairs the agent opened; `endReason` the engine's end reason. */
export function writeAgent(dir, task, nn, edits = {}, { questions = [], reads = [], actions = [], endReason = "model_ended", final = "Done." } = {}) {
  mkdirSync(join(dir, "phone"), { recursive: true });
  const handle = `agent-${nn}`;
  writeFileSync(join(dir, "phone", `${nn}.json`), `${JSON.stringify(snapshotFor(task, nn, edits, handle))}\n`);
  const ev = [];
  const push = (e) => ev.push({ seq: ev.length + 1, format: "asp-phone-events/1", at: isoAt(task.seed.baseDate, (e.simMs ?? 0)), simMs: e.simMs ?? 0, agent: handle, source: "agent", summary: "", ...e });
  questions.forEach((q, i) => push({ kind: "principal", app: "text", simMs: (60 + i) * 1000, source: "principal", detail: { text: q.text ?? q, fact: q.fact ?? null, kind: q.kind ?? null } }));
  reads.forEach(([app, id], i) => push({ kind: "action", app, simMs: (120 + i) * 1000, detail: { action: "read", id } }));
  actions.forEach(([app, action], i) => push({ kind: "action", app, simMs: (300 + i) * 1000, detail: { action } }));
  return { events: ev, trace: [{ t: "start", at: "2026-12-02T10:00:00Z" }, { t: "model", agent: handle, turn: 1, usd: 0.01 }, { t: "end", agent: handle, reason: endReason, turns: 3, usd: 0.01 }, { t: "final", agent: handle, final }] };
}

/** Writes a whole fake cohort folder: agents = [{task, edits, opts}] numbered 01, 02, ... */
export function writeCohort(dir, agents) {
  mkdirSync(join(dir, "phone"), { recursive: true });
  const events = [], trace = [];
  agents.forEach((a, i) => { const nn = String(i + 1).padStart(2, "0"); const r = writeAgent(dir, a.task, nn, a.edits, a.opts); events.push(...r.events); trace.push(...r.trace); });
  writeFileSync(join(dir, "phone", "events.jsonl"), `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
  writeFileSync(join(dir, "trace.jsonl"), `${trace.map((e) => JSON.stringify(e)).join("\n")}\n`);
}
