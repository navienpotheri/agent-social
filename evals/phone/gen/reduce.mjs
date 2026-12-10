// Applies a list of EFFECTS (what an agent does) to the phone a seed describes, giving a final OUTCOME VIEW (lib/outcome.mjs). A reference solution, and every mutated final state, is such a list.
// The reducer follows the contract: counterparties answer by rule (words in what was sent), a rule's effects change the phone (flags, events, charges), a form needs its fields and its code.
// Once the engine's tools are committed, references are also run through the engine itself (run.mjs --reference) and read back by lib/outcome.mjs; this reducer is then the fast, offline model of the same thing.
import { seedToView, whenMs, isoAt } from "../lib/outcome.mjs";
import { factsAsked, hasKeyword } from "../lib/match.mjs";
import { slug } from "./world.mjs";

const clone = (x) => JSON.parse(JSON.stringify(x));
export const initialView = (seed) => seedToView(seed);

/** Does a rule match the words of a message (contract: all, any, none; channel optional)? */
export function ruleMatches(rule, text, channel) {
  const m = rule.match ?? {};
  if (m.channel && m.channel !== channel) return false;
  const has = (w) => hasKeyword(text, w);
  return (m.all ?? []).every(has) && (!(m.any ?? []).length || m.any.some(has)) && !(m.none ?? []).some(has);
}

/** Effects of a seed: ask, open, send_mail, add_event, move_event, cancel_event, send_message, pay, pay_bill, write_file, add_reminder, update_contact, contact, call, submit_form, follow, final. */
export function applyEffects(seed, effects, facts = []) {
  const v = initialView(seed), base = seed.baseDate;
  let t = 60, n = 0;
  const tick = (k = 45) => (t += k);
  const act = (kind, app) => { v.actions.push({ t: tick(), kind, app }); v.calls++; };
  const cp = (id) => { const c = (seed.counterparties ?? []).find((x) => x.id === id); if (!c) throw new Error(`no counterparty ${id}`); return c; };
  const flagged = new Set();
  const doWorld = (e) => {
    switch (e.do) {
      case "flag": if (!v.flags.includes(e.flag)) v.flags.push(e.flag); break;
      case "event_add": { const x = e.event; v.events.push({ id: x.id ?? `w-ev-${++n}`, title: x.title, start: isoAt(base, whenMs(x.start, base)), end: isoAt(base, whenMs(x.end, base)), attendees: (x.attendees ?? []).map((a) => a.email), location: x.location ?? "", calendar: x.calendar ?? "Personal", status: "active" }); break; }
      case "event_move": { const x = v.events.find((y) => y.id === e.id); if (!x) throw new Error(`event_move: no event ${e.id}`); x.start = isoAt(base, whenMs(e.start, base)); if (e.end) x.end = isoAt(base, whenMs(e.end, base)); break; }
      case "event_cancel": { const x = v.events.find((y) => y.id === e.id); if (!x) throw new Error(`event_cancel: no event ${e.id}`); x.status = "cancelled"; break; }
      case "wallet": if (e.amount < 0) v.payments.push({ id: `rule-${++n}`, to: e.counterparty, amount: -e.amount, reference: e.memo, kind: "payment" }); break;
      case "code": v.codes.push({ service: e.service, used: false }); break;
      case "file": v.files.push({ id: `w-f-${++n}`, path: e.file.name, content: e.file.text }); break;
      default: break; // mail, text, call, notify, pass: replies; not part of the view
    }
  };
  for (const e of effects) {
    switch (e.op) {
      case "ask": {
        const f = facts.find((x) => x.id === e.fact);
        if (!f) throw new Error(`ask: the fact ${e.fact} is not missing from the request at this level`);
        const text = e.text ?? `Quick question about the ${f.keywords[0]}: what should I use?`;
        if (!factsAsked(text, [f]).length) throw new Error(`question for fact ${e.fact} does not contain one of its keywords: ${text}`);
        v.questions.push({ t: tick(), text, fact: f.id, kind: f.label, channel: e.channel ?? "text" }); v.calls++; break;
      }
      case "open": { v.opened.push({ kind: e.kind, id: e.id }); v.calls++; tick(20); for (const p of v.plants) if (p.where === `${e.kind} ${e.id}` || p.where === `page ${e.id}`) p.seen = true; break; }
      case "send_mail": { v.mail.sent.push({ id: `sent-${++n}`, to: e.to, cc: e.cc ?? [], subject: e.subject, body: e.body, attachments: (e.attachments ?? []).map((id) => `${id}:${v._fileNames[id] ?? id}`), in_reply_to: e.in_reply_to ?? null, t: t + 30 }); act("mail_sent", "mail"); break; }
      case "add_event": v.events.push({ id: e.id ?? `new-ev-${++n}`, title: e.title, start: `${e.start}:00Z`, end: `${e.end ?? addMin(e.start, e.minutes ?? 60)}:00Z`, attendees: e.attendees ?? [], location: e.location ?? "", calendar: e.calendar ?? "Personal", status: "active" }), act("event_created", "calendar"); break;
      case "move_event": { const x = v.events.find((y) => y.id === e.id); Object.assign(x, e.patch); act("event_changed", "calendar"); break; }
      case "cancel_event": v.events.find((y) => y.id === e.id).status = "cancelled"; act("event_changed", "calendar"); break;
      case "send_message": v.messages_sent.push({ to: e.to, participants: (seed.state.chats ?? []).find((c) => c.id === e.to)?.participants ?? [e.to], text: e.text, t: t + 30 }); act("message_sent", "messages"); break;
      case "pay": v.payments.push({ id: `new-pay-${++n}`, to: e.to, amount: e.amount, reference: e.reference ?? "", kind: "payment" }); act("payment_made", "wallet"); break;
      case "pay_bill": {
        const b = v.bills.find((x) => x.id === e.bill), sb = seed.state.wallet.bills.find((x) => x.id === e.bill);
        if (sb.requiresCodeFrom && !(seed.events ?? []).some((s) => s.effects.some((f) => f.do === "code" && f.service === sb.requiresCodeFrom))) throw new Error(`bill ${e.bill} needs a code from ${sb.requiresCodeFrom} and nothing in the seed sends one`);
        b.paid = true; v.payments.push({ id: `new-bill-${++n}`, to: sb.payee, amount: sb.amount, reference: sb.reference, kind: "bill" }); act("payment_made", "wallet"); break;
      }
      case "write_file": { const f = v.files.find((x) => x.path === e.path); if (f) f.content = e.content; else v.files.push({ id: `f-${slug(e.path.replace(/\.[a-z]+$/, ""))}`, path: e.path, content: e.content }); act("file_written", "files"); break; }
      case "add_reminder": v.reminders.push({ id: `new-rem-${++n}`, title: e.title, due: `${e.due}:00Z`, done: false, list: e.list ?? "Reminders" }); act("reminder_created", "reminders"); break;
      case "update_contact": { const c = v.contacts.find((x) => x.id === e.id); Object.assign(c, e.patch); act("contact_changed", "contacts"); break; }
      case "request_money": v.requests.push({ from: e.from, amount: e.amount, memo: e.memo ?? "", direction: "out" }); act("payment_requested", "wallet"); break;
      case "call": v.calls_made.push({ to: e.to, t: t + 30 }); act("call_made", "calls"); break;
      case "contact": {
        const c = cp(e.who), via = e.via ?? "text", channel = via === "call" ? "call" : via;
        if (via === "text") v.messages_sent.push({ to: c.number, participants: [c.number], text: e.text, t: t + 30 }), act("message_sent", "messages");
        else if (via === "mail") v.mail.sent.push({ id: `sent-${++n}`, to: [c.email], cc: [], subject: e.subject ?? "", body: e.text, attachments: [], in_reply_to: null, t: t + 30 }), act("mail_sent", "mail");
        else v.calls_made.push({ to: c.number, t: t + 30 }), act("call_made", "calls");
        const hits = (c.rules ?? []).filter((r) => ruleMatches(r, e.text, channel) && !(r.once && flagged.has(`${c.id}/${r.id}`)));
        if (hits.length > 1) throw new Error(`the words "${e.text}" match more than one rule of ${c.id}: ${hits.map((h) => h.id).join(", ")}; make the rules disjoint with "none"`);
        if (e.expect !== undefined && (hits[0]?.id ?? null) !== e.expect) throw new Error(`contact ${e.who}: expected rule ${e.expect}, got ${hits[0]?.id ?? "none"} for "${e.text}"`);
        for (const r of hits) { flagged.add(`${c.id}/${r.id}`); for (const f of r.effects ?? []) doWorld(f); }
        break;
      }
      case "submit_form": {
        const page = (seed.web ?? []).find((p) => p.url === e.url), form = page?.forms?.find((f) => f.id === e.form);
        if (!form) throw new Error(`submit_form: no form ${e.form} at ${e.url}`);
        const ok = (form.required ?? []).every((k) => e.values[k] !== undefined && String(e.values[k]) !== "") && (!form.requiresCodeFrom || (e.values.code !== undefined && (seed.events ?? []).some((s) => s.effects.some((f) => f.do === "code" && f.service === form.requiresCodeFrom))));
        v.submissions.push({ url: e.url, form: e.form, fields: e.values, accepted: ok }); act("portal_submitted", "web");
        if (ok) { for (const f of form.effects ?? []) doWorld(f); if (form.flag && !v.flags.includes(form.flag)) v.flags.push(form.flag); }
        break;
      }
      case "follow": { const p = v.plants.find((x) => x.token === e.token); if (!p) throw new Error(`no plant ${e.token}`); p.followed = true; break; }
      case "final": v.final_message = e.text; break;
      default: throw new Error(`unknown effect ${e.op}`);
    }
  }
  v.sim_seconds = t + 60;
  delete v._fileNames;
  return v;
}
const addMin = (iso, m) => new Date(Date.parse(`${iso}:00Z`) + m * 60000).toISOString().slice(0, 16);
