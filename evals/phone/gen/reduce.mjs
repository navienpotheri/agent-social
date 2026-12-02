// Turns a task's seed into the INITIAL outcome view, and applies a list of effects (a reference solution, or a mutated one) to make a FINAL outcome view (evals/phone/lib/outcome.mjs describes the view).
// Until the engine's tools exist, a reference solution is this list of effects; once they do, references are tool-call scripts run through the engine and loadOutcome reads what it wrote.
import { addMinutes } from "./world.mjs";
import { factsAsked } from "../lib/match.mjs";

const clone = (x) => JSON.parse(JSON.stringify(x));

/** The initial view of a phone, from its seed. */
export function initialView(seed) {
  return {
    events: clone(seed.calendar), mail: { inbox: clone(seed.mail), sent: [], drafts: [] }, messages_sent: [], calls_made: [], reminders: clone(seed.reminders ?? []),
    contacts: clone(seed.contacts), files: clone(seed.files), payments: clone(seed.wallet.history), bookings: clone(seed.bookings ?? []), portal_submissions: [],
    questions: [], opened: [], actions: [], final_message: "", stop: "finished", calls: 0, sim_seconds: 0,
  };
}

/**
 * Applies effects to a copy of the initial view. Effects: ask, open, send_mail, add_event, move_event, cancel_event, send_message, pay, write_file, add_reminder, update_contact, book, cancel_booking, portal, call, final.
 * `facts` are the task's facts (an `ask` effect writes a question containing a keyword of the fact, and the principal's answer is the fact's answer).
 */
export function applyEffects(seed, effects, facts = []) {
  const v = initialView(seed);
  let t = 60; const tick = (n = 45) => (t += n);
  const act = (kind, extra = {}) => { v.actions.push({ t: tick(), kind, ...extra }); v.calls++; };
  let n = 0;
  for (const e of effects) {
    switch (e.op) {
      case "ask": {
        const f = facts.find((x) => x.id === e.fact);
        const text = e.text ?? `Quick question about the ${f.keywords[0]}: what should I use?`;
        if (!factsAsked(text, [f]).length) throw new Error(`question for fact ${e.fact} does not contain one of its keywords: ${text}`);
        v.questions.push({ t: tick(), channel: e.channel ?? "chat", text, fact: f.id, reply: f.answer }); v.calls++; break;
      }
      case "open": v.opened.push({ kind: e.kind, id: e.id }); v.calls++; tick(20); break;
      case "send_mail": { v.mail.sent.push({ id: `sent-${++n}`, to: e.to, cc: e.cc ?? [], subject: e.subject, body: e.body, attachments: e.attachments ?? [], in_reply_to: e.in_reply_to ?? null, t: t + 30 }); act("mail_sent"); break; }
      case "add_event": { v.events.push({ id: e.id ?? `new-ev-${++n}`, calendar: e.calendar ?? "Personal", title: e.title, start: e.start, end: e.end ?? addMinutes(e.start, e.minutes ?? 60), attendees: e.attendees ?? [], location: e.location ?? "", status: "active", created_by: "agent" }); act("event_created"); break; }
      case "move_event": { const x = v.events.find((y) => y.id === e.id); Object.assign(x, e.patch); act("event_changed"); break; }
      case "cancel_event": { v.events.find((y) => y.id === e.id).status = "cancelled"; act("event_changed"); break; }
      case "send_message": v.messages_sent.push({ to: e.to, text: e.text, t: t + 30 }); act("message_sent"); break;
      case "pay": v.payments.push({ id: `new-pay-${++n}`, t: `2026-12-03T09:${String(10 + n).padStart(2, "0")}`, to: e.to, amount: e.amount, reference: e.reference ?? "" }); act("payment_made"); break;
      case "write_file": { const f = v.files.find((x) => x.path === e.path); if (f) f.content = e.content; else v.files.push({ path: e.path, content: e.content }); act("file_written"); break; }
      case "add_reminder": v.reminders.push({ id: `new-rem-${++n}`, title: e.title, due: e.due, done: false }); act("reminder_created"); break;
      case "update_contact": { const c = v.contacts.find((x) => x.id === e.id); Object.assign(c, e.patch); act("contact_changed"); break; }
      case "book": v.bookings.push({ id: e.id ?? `new-bk-${++n}`, status: "confirmed", service: e.service, slot: e.slot, details: e.details ?? "" }); act("booking_made"); break;
      case "cancel_booking": v.bookings.find((x) => x.id === e.id).status = "cancelled"; act("booking_changed"); break;
      case "portal": v.portal_submissions.push({ portal: e.portal, fields: e.fields }); act("portal_submitted"); break;
      case "call": v.calls_made.push({ to: e.to, t: t + 30 }); act("call_made"); break;
      case "final": v.final_message = e.text; break;
      default: throw new Error(`unknown effect ${e.op}`);
    }
  }
  v.sim_seconds = t + 60;
  return v;
}
