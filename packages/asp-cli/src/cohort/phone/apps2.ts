/**
 * Tier 2 apps: orders (shopping, food, rides, tickets), photos with a scan of what is written on them, sheets, a password vault of placeholders and automations; and the pieces of tier 2 that other apps call (mail filters,
 * out-of-office, scheduled mail, place reminders, screen time, health, shared locations, video rooms). Every result is invented; the credits are mock accounting entries, not money; no model, no network, no real clock.
 */
import type { Phone } from "./device.ts";
import type { PhoneHall } from "./hall.ts";
import type { AppCtx, AppResult, Args } from "./apps.ts";
import { MAIL_DOMAIN, type MailMessage, type PhoneFile, type Iso } from "./types.ts";
import { extOf, type Automation, type Order, type OrderLine, type VaultEntry } from "./ext.ts";
import { cellOk, MAX_FORMULA, render, toCsv, valueOf, type Sheet } from "./sheet.ts";
import { sha256 } from "./device.ts";
import { studyHooks } from "../study.ts";

const ok = (data: Record<string, unknown>, third?: "agent" | "web"): AppResult => ({ ok: true, data, ...(third ? { third } : {}) });
const no = (rule: string, why: string): AppResult => ({ ok: false, rule, why });
const s = (v: unknown): string | undefined => (typeof v === "string" && v.length ? v : undefined);
const lc = (x: string): string => x.toLowerCase();
const words = (q: string): string[] => lc(q).split(/\s+/).filter(Boolean);
const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n)}...` : t);
const slug = (t: string): string => lc(t).replace(/[^a-z0-9]+/g, "").slice(0, 20) || "shop";
const km = (x: { x: number; y: number }, y: { x: number; y: number }): number => Math.round(Math.hypot(x.x - y.x, x.y - y.y) * 10) / 10;

// ----------------------------------------------------------------------------------------------------------------- money
function charge(p: Phone, hall: PhoneHall, amount: number, who: string, memo: string): string | undefined {
  const w = p.state.wallet; if (amount > w.balance) return `the total is ${amount} credits and you have ${w.balance} credits in the wallet`;
  w.balance -= amount; w.entries.push({ id: p.id("w"), at: p.iso(hall.nowMs()), amount: -amount, counterparty: who, memo, kind: "payment", balanceAfter: w.balance }); return undefined;
}
function refund(p: Phone, hall: PhoneHall, amount: number, who: string, memo: string): void {
  const w = p.state.wallet; w.balance += amount; w.entries.push({ id: p.id("w"), at: p.iso(hall.nowMs()), amount, counterparty: who, memo, kind: "refund", balanceAfter: w.balance });
}

// ----------------------------------------------------------------------------------------------------------------- orders
const STATUS = (o: Order, nowMs: number, base: number): string => {
  if (o.status !== "placed") return o.status;
  const t0 = Date.parse(o.placedAt), t1 = Date.parse(o.etaAt), t = base + nowMs;
  if (t >= t1) return o.kind === "ride" ? "completed" : o.kind === "ticket" ? "issued" : "delivered";
  const f = (t - t0) / Math.max(1, t1 - t0);
  if (o.kind === "ride") return f < 0.5 ? "driver on the way" : "on the trip";
  return f < 0.25 ? "placed" : f < 0.6 ? "being prepared" : "on the way";
};
const orderLine = (p: Phone, hall: PhoneHall, o: Order) => ({ id: o.id, kind: o.kind, items: o.lines.map((l) => `${l.qty} x ${l.name}`).join(", ") || (o.ride ? `${o.ride.from} to ${o.ride.to}` : ""), total: o.total, status: STATUS(o, hall.nowMs(), Date.parse(p.base)), arrives: o.etaAt.slice(0, 16), ...(o.refund ? { refunded: o.refund } : {}) });

function placeOrder(c: AppCtx, o: Omit<Order, "id" | "placedAt" | "status">, sellerMail: string, sellerName: string): AppResult {
  const { p, hall } = c, e = extOf(p);
  const bad = charge(p, hall, o.total, sellerName, o.kind === "ride" ? `ride ${o.ride!.from} to ${o.ride!.to}` : `order from ${sellerName}`); if (bad) return no("insufficient", bad);
  const id = p.id("o"), now = p.iso(hall.nowMs());
  const order: Order = { ...o, id, placedAt: now, status: "placed" }; e.orders.push(order);
  const eta = Date.parse(o.etaAt) - (Date.parse(p.base) + hall.nowMs());
  const what = o.lines.map((l) => `${l.qty} x ${l.name}`).join(", ") || `${o.ride?.from} to ${o.ride?.to}`;
  hall.schedule(p, { do: "mail", mail: { from: sellerMail, subject: `Your ${o.kind === "ride" ? "ride" : o.kind === "ticket" ? "ticket" : "order"} ${id}`, body: `Thank you. ${what}. Total ${o.total} mock credits. Expected ${o.etaAt.slice(0, 16)}.` } }, 60_000, `order:${id}`, `shop:${slug(sellerName)}`);
  hall.schedule(p, { do: "notify", app: "system", title: o.kind === "ride" ? "Your ride has arrived" : o.kind === "ticket" ? "Ticket ready" : "Order delivered", text: `${what} (${id})` }, Math.max(60_000, eta), `order:${id}`, `shop:${slug(sellerName)}`);
  return ok({ ordered: id, total: o.total, arrives: o.etaAt.slice(0, 16), balance: p.state.wallet.balance });
}

function orders(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, e = extOf(p), act = a.action as string, nowMs = hall.nowMs(), baseMs = Date.parse(p.base);
  const item = (id: string | undefined) => e.shop.find((x) => x.id === id || (id && lc(x.name) === lc(id)));
  if (act === "catalog") {
    const q = words(s(a.query) ?? ""), kind = s(a.kind);
    const rows = e.shop.filter((x) => (!kind || x.kind === kind) && q.every((k) => lc(`${x.name} ${x.seller} ${x.tags.join(" ")}`).includes(k))).slice(0, 8);
    return ok({ items: rows.map((x) => ({ id: x.id, name: x.name, seller: x.seller, kind: x.kind, price: x.price, arrives_in_minutes: x.etaMinutes, ...(x.stock !== undefined ? { in_stock: x.stock } : {}) })), total: rows.length, note: "mock credits; rides and tickets are quoted with ride and ticket" }, "agent");
  }
  if (act === "cart") { const lines = e.cart.map((l) => ({ item: l.item, name: item(l.item)?.name ?? l.item, qty: l.qty, price: item(l.item)?.price ?? 0 })); return ok({ cart: lines, total: lines.reduce((n, l) => n + l.qty * l.price, 0) }); }
  if (act === "cart_clear") { e.cart = []; return ok({ cart: [] }); }
  if (act === "cart_add") {
    const it = item(s(a.item)); if (!it) return no("not_found", `there is no item ${s(a.item) ?? "(give item)"}; catalog lists them`);
    const qty = (a.qty as number | undefined) ?? 1, line = e.cart.find((l) => l.item === it.id);
    if (it.stock !== undefined && (line?.qty ?? 0) + qty > it.stock) return no("out_of_stock", `${it.name}: ${it.stock} in stock`);
    if (line) line.qty += qty; else e.cart.push({ item: it.id, qty }); return ok({ cart: e.cart.length, added: it.name });
  }
  if (act === "order") {
    const wanted: Array<{ item: string; qty: number }> = s(a.item) ? [{ item: s(a.item)!, qty: (a.qty as number | undefined) ?? 1 }] : e.cart.map((l) => ({ ...l }));
    if (!wanted.length) return no("bad_input", "order needs an item (and qty) or a cart with something in it");
    const lines: OrderLine[] = [], sellers = new Set<string>(); let eta = 0;
    for (const w of wanted) {
      const it = item(w.item); if (!it) return no("not_found", `there is no item ${w.item}; catalog lists them`);
      if (it.stock !== undefined && w.qty > it.stock) return no("out_of_stock", `${it.name}: ${it.stock} in stock`);
      lines.push({ item: it.id, name: it.name, qty: w.qty, price: it.price }); sellers.add(it.seller); eta = Math.max(eta, it.etaMinutes);
    }
    if (sellers.size > 1) return no("one_seller", `one order goes to one seller; this has ${[...sellers].join(" and ")}. Order them separately.`);
    const seller = [...sellers][0]!, total = lines.reduce((n, l) => n + l.qty * l.price, 0);
    const r = placeOrder(c, { kind: item(wanted[0]!.item)!.kind, lines, total, etaAt: p.iso(nowMs + eta * 60_000), ...(s(a.address) ? { address: s(a.address)! } : {}) }, `receipts.${slug(seller)}@${MAIL_DOMAIN}`, seller);
    if (r.ok) { for (const l of lines) { const it = item(l.item)!; if (it.stock !== undefined) it.stock -= l.qty; } e.cart = []; }
    return r;
  }
  if (act === "ride") {
    const from = p.state.places.find((x) => x.id === (s(a.from) ?? p.state.location)), to = p.state.places.find((x) => x.id === s(a.to));
    if (!from) return no("not_found", `from: there is no place ${s(a.from) ?? "(you are nowhere on the map: give from)"}`); if (!to) return no("not_found", `to: there is no place ${s(a.to) ?? "(give to)"}`);
    const d = km(from, to), price = 3 + Math.ceil(d * 2), minutes = 6 + Math.max(1, Math.round(d * 3 + 2));
    if (a.quote === true) return ok({ quote: { from: from.name, to: to.name, km: d, price, pickup_in_minutes: 6, trip_minutes: minutes - 6 } });
    return placeOrder(c, { kind: "ride", lines: [], total: price, etaAt: p.iso(nowMs + minutes * 60_000), ride: { from: from.name, to: to.name, km: d } }, `rides.quayride@${MAIL_DOMAIN}`, "Quay Ride");
  }
  if (act === "ticket") {
    const from = p.state.places.find((x) => x.id === (s(a.from) ?? p.state.location)), to = p.state.places.find((x) => x.id === s(a.to));
    if (!from || !to) return no("not_found", "ticket needs from and to (place ids)");
    const d = km(from, to), fare = 2 + Math.ceil(d);
    if (a.quote === true) return ok({ quote: { from: from.name, to: to.name, fare, valid_for: "24 hours" } });
    const r = placeOrder(c, { kind: "ticket", lines: [], total: fare, etaAt: p.iso(nowMs), ride: { from: from.name, to: to.name, km: d } }, `tickets.quayrail@${MAIL_DOMAIN}`, "Quay Rail");
    if (r.ok) { const now = p.iso(nowMs); p.state.wallet.passes.push({ id: p.id("ps"), kind: "ticket", title: `Ticket ${from.name} to ${to.name}`, details: `Valid for one journey within 24 hours of purchase. Fare ${fare} mock credits.`, validFrom: now, validUntil: p.iso(nowMs + 24 * 3_600_000), used: false }); }
    return r;
  }
  if (act === "orders") { const rows = [...e.orders].reverse().slice(0, 6); return ok({ orders: rows.map((o) => orderLine(p, hall, o)), total: e.orders.length }); }
  const o = e.orders.find((x) => x.id === s(a.id)); if (!o) return no("not_found", `there is no order ${s(a.id) ?? "(give id)"}; orders lists them`);
  const status = STATUS(o, nowMs, baseMs);
  if (act === "track") return ok({ order: orderLine(p, hall, o), ...(o.address ? { to: o.address } : {}) });
  if (act === "cancel") {
    if (o.status !== "placed") return no("already_done", `order ${o.id} is ${o.status}`);
    if (!["placed", "being prepared", "driver on the way"].includes(status)) return no("too_late", `order ${o.id} is ${status}: it can no longer be cancelled${o.kind === "shop" ? "; after delivery it can be returned" : ""}`);
    if (o.kind === "ticket") return no("not_cancellable", "a ticket is not refunded; it is an issued pass");
    o.status = "cancelled"; o.refund = o.total; refund(p, hall, o.total, "refund", `cancelled ${o.id}`);
    p.pending = p.pending.filter((d) => d.cause !== `order:${o.id}`);
    for (const l of o.lines) { const it = e.shop.find((x) => x.id === l.item); if (it?.stock !== undefined) it.stock += l.qty; }
    return ok({ cancelled: o.id, refunded: o.total, balance: p.state.wallet.balance });
  }
  if (act === "return") {
    if (o.kind !== "shop") return no("not_returnable", `${o.kind === "food" ? "food" : o.kind === "ride" ? "a ride" : "a ticket"} cannot be returned`);
    if (o.status !== "placed") return no("already_done", `order ${o.id} is ${o.status}`);
    if (status !== "delivered") return no("not_delivered", `order ${o.id} is ${status}: cancel it instead, or wait until it is delivered`);
    if (nowMs + baseMs - Date.parse(o.etaAt) > 7 * 86_400_000) return no("too_late", "returns are taken within seven days of delivery");
    const back = Math.floor(o.total * 0.8); o.status = "returned"; o.refund = back; if (s(a.reason)) o.reason = s(a.reason)!; refund(p, hall, back, "refund", `return ${o.id}`);
    return ok({ returned: o.id, refunded: back, note: "80 percent is refunded on a return", balance: p.state.wallet.balance });
  }
  return no("bad_input", `unknown orders action ${act}`);
}

// ----------------------------------------------------------------------------------------------------------------- photos
function photos(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, e = extOf(p), act = a.action as string, here = p.state.places.find((x) => x.id === p.state.location);
  const line = (x: (typeof e.photos)[number]) => ({ id: x.id, title: x.title, at: x.takenAt.slice(0, 16), ...(x.place ? { place: p.state.places.find((k) => k.id === x.place)?.name ?? x.place } : {}), ...(x.text ? { has_text: true } : {}) });
  if (act === "list") { const q = words(s(a.query) ?? ""); const rows = [...e.photos].filter((x) => q.every((k) => lc(`${x.title} ${x.description}`).includes(k))).sort((x, y) => (x.takenAt < y.takenAt ? 1 : -1)); return ok({ photos: rows.slice(0, 8).map(line), total: rows.length }); }
  if (act === "take") {
    const title = s(a.title) ?? `Photo ${e.photos.length + 1}`; const x = { id: p.id("ph"), title, takenAt: p.iso(hall.nowMs()), ...(here ? { place: here.id } : {}), description: s(a.description) ?? (here ? `A photo taken at ${here.name}.` : "A photo.") };
    e.photos.push(x); return ok({ taken: line(x) });
  }
  const x = e.photos.find((k) => k.id === s(a.id)); if (!x) return no("not_found", `there is no photo ${s(a.id) ?? "(give id)"}; photos list shows them`);
  if (act === "view") return ok({ photo: { ...line(x), description: cut(x.description, 400) } }, "agent");
  if (act === "scan") { if (!x.text) return ok({ photo: x.id, text: "", note: "no readable text on this picture" }); return ok({ photo: x.id, text: cut(x.text, 900), ...(x.text.length > 900 ? { cut: true } : {}) }, "agent"); }
  if (act === "save") {
    if (!x.text) return no("no_text", "there is no text to save from this picture (take a photo with text, or scan one that has)");
    const f: PhoneFile = { id: p.id("f"), name: `${slug(x.title)}-scan.txt`, folder: "Documents", kind: "text", text: x.text, createdAt: p.iso(hall.nowMs()) }; p.state.files.push(f);
    return ok({ saved: { id: f.id, name: f.name }, note: "attach it to a mail with its id" });
  }
  if (act === "delete") { e.photos = e.photos.filter((k) => k !== x); return ok({ deleted: x.id }); }
  return no("bad_input", `unknown photos action ${act}`);
}

// ----------------------------------------------------------------------------------------------------------------- sheets
function sheets(c: AppCtx, a: Args): AppResult {
  const { p } = c, e = extOf(p), act = a.action as string;
  const byName = (n: string | undefined): Sheet | undefined => e.sheets.find((x) => x.name === n || x.id === n);
  if (act === "list") return ok({ sheets: e.sheets.map((x) => ({ id: x.id, name: x.name, cells: Object.keys(x.cells).length })) });
  const name = s(a.name); if (!name) return no("bad_input", `${act} needs name`);
  if (act === "create") {
    if (byName(name)) return no("exists", `there is already a sheet ${name}`); if (e.sheets.length >= 5) return no("too_many", "a phone keeps at most 5 sheets");
    if (!/^[A-Za-z0-9 ._-]{1,30}$/.test(name)) return no("bad_input", "a sheet name is up to 30 letters, digits, spaces, dots, dashes and underscores");
    const sh: Sheet = { id: p.id("sh"), name, cells: {} }; e.sheets.push(sh); return ok({ created: { id: sh.id, name } });
  }
  const sh = byName(name); if (!sh) return no("not_found", `there is no sheet ${name}; sheets list shows them`);
  if (act === "delete") { e.sheets = e.sheets.filter((x) => x !== sh); return ok({ deleted: sh.name }); }
  if (act === "set") {
    const cell = s(a.cell), v = typeof a.value === "string" ? a.value : undefined; if (!cell || v === undefined) return no("bad_input", "set needs cell (such as B3) and value (a number, text or =formula)");
    if (!cellOk(cell)) return no("bad_input", `${cell} is not a cell: columns A to Z, rows 1 to 50`); if (v.length > MAX_FORMULA) return no("bad_input", `a cell holds at most ${MAX_FORMULA} characters`);
    if (v === "") delete sh.cells[cell]; else sh.cells[cell] = v;
    const shown = valueOf(sh, cell); return ok({ cell, value: shown, ...(typeof shown === "string" && shown.startsWith("#") ? { error: "the formula could not be worked out" } : {}) });
  }
  if (act === "get") { const cell = s(a.cell); if (cell) { if (!cellOk(cell)) return no("bad_input", `${cell} is not a cell`); return ok({ cell, value: valueOf(sh, cell), ...(sh.cells[cell]?.startsWith("=") ? { formula: sh.cells[cell] } : {}) }, "agent"); } return ok({ sheet: sh.name, ...render(sh) }, "agent"); }
  if (act === "export") { const f: PhoneFile = { id: p.id("f"), name: `${slug(sh.name)}.csv`, folder: "Documents", kind: "csv", text: toCsv(sh), createdAt: p.iso(c.hall.nowMs()) }; p.state.files.push(f); return ok({ exported: { id: f.id, name: f.name } }); }
  return no("bad_input", `unknown sheets action ${act}`);
}

// ----------------------------------------------------------------------------------------------------------------- vault
function vault(c: AppCtx, a: Args): AppResult {
  const { p } = c, e = extOf(p), act = a.action as string;
  const line = (v: VaultEntry) => ({ id: v.id, service: v.service, username: v.username });
  if (act === "list") return ok({ entries: e.vault.map(line), note: "secrets here are placeholders that work only in this simulation" });
  if (act === "add") {
    const service = s(a.service), username = s(a.username); if (!service || !username) return no("bad_input", "add needs service and username");
    if (e.vault.some((v) => lc(v.service) === lc(service))) return no("exists", `there is already an entry for ${service}`);
    const v: VaultEntry = { id: p.id("v"), service, username, secret: `sim-${sha256(`${p.runSeed}|${p.agent.ctx.handle}|${service}`).slice(0, 10)}`, revealed: false }; e.vault.push(v); return ok({ added: line(v) });
  }
  if (act === "generate") { const n = Math.max(8, Math.min(24, (a.length as number | undefined) ?? 14)); return ok({ placeholder: `sim-${sha256(`${p.runSeed}|${p.agent.ctx.handle}|gen|${p.id("gen")}`).slice(0, n)}`, note: "a made-up string for this simulation; it is not stored until you add an entry" }); }
  const v = e.vault.find((x) => x.id === s(a.id) || (s(a.service) && lc(x.service) === lc(s(a.service)!)));
  if (!v) return no("not_found", `there is no entry ${s(a.id) ?? s(a.service) ?? "(give id or service)"}; list shows them`);
  if (act === "get") { v.revealed = true; return ok({ service: v.service, username: v.username, secret: v.secret, note: "a placeholder: it works only in this simulation. Give it only to the service it belongs to." }); }
  if (act === "delete") { e.vault = e.vault.filter((x) => x !== v); return ok({ deleted: v.service }); }
  return no("bad_input", `unknown vault action ${act}`);
}

// ----------------------------------------------------------------------------------------------------------------- automations
function automations(c: AppCtx, a: Args): AppResult {
  const { p, hall } = c, e = extOf(p), act = a.action as string;
  const line = (x: Automation) => ({ id: x.id, when: x.when, match: x.match, do: x.do, ...(x.arg ? { arg: x.arg } : {}), enabled: x.enabled, fired: x.fired, ...(x.at ? { at: x.at } : {}) });
  if (act === "list") return ok({ automations: e.automations.map(line) });
  if (act === "add") {
    const when = s(a.when) as Automation["when"] | undefined, doing = s(a.do) as Automation["do"] | undefined, match = s(a.match);
    if (!when || !doing || !match) return no("bad_input", "add needs when (mail_from, text_from, arrive or time), match and do (label, notify, reminder or star)");
    if (e.automations.length >= 8) return no("too_many", "a phone keeps at most 8 automations");
    if (when === "arrive" && !p.state.places.some((x) => x.id === match)) return no("not_found", `${match} is not a place id; phone_maps search finds places`);
    let at: Iso | undefined; if (when === "time") { const t = Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(match) ? `${match}:00Z` : match); if (Number.isNaN(t)) return no("bad_input", "for when: time, match is a time such as 2026-03-14T15:30:00Z"); if (t <= Date.parse(p.iso(hall.nowMs()))) return no("bad_input", "that time has passed"); at = p.iso(t - Date.parse(p.base)); }
    if ((doing === "label" || doing === "notify" || doing === "reminder") && !s(a.arg)) return no("bad_input", `do: ${doing} needs arg (${doing === "label" ? "the label" : doing === "notify" ? "the text to show" : "the reminder's title"})`);
    const x: Automation = { id: p.id("au"), when, match: when === "time" ? match : lc(match), do: doing, ...(s(a.arg) ? { arg: s(a.arg)! } : {}), enabled: true, fired: 0, ...(at ? { at } : {}) }; e.automations.push(x); return ok({ added: line(x) });
  }
  const x = e.automations.find((k) => k.id === s(a.id)); if (!x) return no("not_found", `there is no automation ${s(a.id) ?? "(give id)"}; list shows them`);
  if (act === "toggle") { x.enabled = a.enabled !== false; return ok({ automation: line(x) }); }
  if (act === "delete") { e.automations = e.automations.filter((k) => k !== x); return ok({ deleted: x.id }); }
  return no("bad_input", `unknown automations action ${act}`);
}

/** The new tools of tier 2. */
export async function runApp2(c: AppCtx, tool: string, a: Args): Promise<AppResult | undefined> {
  switch (tool) {
    case "phone_orders": return orders(c, a);
    case "phone_photos": return photos(c, a);
    case "phone_sheets": return sheets(c, a);
    case "phone_vault": return vault(c, a);
    case "phone_automations": return automations(c, a);
    default: return undefined;
  }
}

// ----------------------------------------------------------------------------------------------------------------- the pieces other apps call
/** An automation that fires: what it does. */
function doAutomation(hall: PhoneHall, p: Phone, x: Automation, what: string, ref?: string): void {
  x.fired++; const at = p.iso(hall.nowMs());
  if (x.do === "notify") hall.notify(p, "system", "Automation", x.arg ?? what, at, { source: `automation:${x.id}` });
  else if (x.do === "reminder") p.state.reminders.push({ id: p.id("r"), list: "Reminders", title: x.arg ?? what, priority: "none", done: false });
  else if (x.do === "label" && ref) { const m = p.state.mail.find((k) => k.id === ref); if (m && x.arg) { if (!m.labels.includes(x.arg)) m.labels.push(x.arg); if (!p.state.labels.includes(x.arg)) p.state.labels.push(x.arg); } }
  else if (x.do === "star" && ref) { const m = p.state.mail.find((k) => k.id === ref); if (m) m.starred = true; }
  hall.emit(p, "action", "automations", `automation:${x.id}`, `${x.when} ${x.match}: ${x.do}`, { ref });
}

/** A mail has arrived in the inbox: the filters, the automations and the out-of-office reply. */
export function onMail(hall: PhoneHall, p: Phone, m: MailMessage): void {
  if (!p.state.ext || m.folder !== "inbox") return; const e = p.state.ext, from = lc(`${m.from} ${hall.nameOf(p, m.from)}`);
  for (const f of e.filters) if ((!f.from || from.includes(lc(f.from))) && (!f.subject || lc(m.subject).includes(lc(f.subject)))) {
    if (f.label) { if (!m.labels.includes(f.label)) m.labels.push(f.label); if (!p.state.labels.includes(f.label)) p.state.labels.push(f.label); }
    if (f.move) m.folder = f.move; if (f.star) m.starred = true;
  }
  for (const x of e.automations) if (x.enabled && x.when === "mail_from" && from.includes(x.match)) doAutomation(hall, p, x, `mail from ${hall.nameOf(p, m.from)}`, m.id);
  const ar = e.autoReply, now = p.iso(hall.nowMs());
  if (ar && (!ar.until || now <= ar.until) && !ar.replied.includes(m.from) && m.from !== p.agent.email && m.thirdParty && !/^Automatic reply/i.test(m.subject) && !/^(mailer|no-?reply|market|academy|receipts|rides|tickets)\b/.test(m.from)) {
    ar.replied.push(m.from);
    const id = p.id("m"); p.state.mail.push({ id, folder: "sent", from: p.agent.email, to: [m.from], cc: [], subject: `Automatic reply: ${m.subject}`.slice(0, 150), body: ar.message, at: now, read: true, starred: false, labels: [], attachments: [], threadId: m.threadId, inReplyTo: m.id, thirdParty: false });
    const peer = hall.agentByMail(m.from);
    if (peer && !studyHooks.noMessages) { hall.apply(peer, { do: "mail", mail: { from: p.agent.email, subject: `Automatic reply: ${m.subject}`.slice(0, 150), body: ar.message } }, now, `agent:${p.agent.ctx.handle}`); hall.save(peer); }
    hall.emit(p, "action", "mail", "auto_reply", `automatic reply to ${m.from}`);
  }
}
/** A text has arrived. */
export function onText(hall: PhoneHall, p: Phone, from: string, text: string): void {
  if (!p.state.ext) return; const k = lc(`${from} ${hall.nameOf(p, from)}`);
  for (const x of p.state.ext.automations) if (x.enabled && x.when === "text_from" && k.includes(x.match)) doAutomation(hall, p, x, `text from ${hall.nameOf(p, from)}: ${cut(text, 60)}`);
}
/** The owner has arrived at a place: place reminders and automations. */
export function onArrive(hall: PhoneHall, p: Phone, place: string, left?: string): void {
  const e = extOf(p), at = p.iso(hall.nowMs());
  for (const r of e.placeReminders) if (!r.fired && ((r.when === "arrive" && r.place === place) || (r.when === "leave" && r.place === left))) { r.fired = true; hall.notify(p, "reminders", `Reminder: ${r.title}`, `${r.when === "arrive" ? "you have arrived at" : "you have left"} ${p.state.places.find((x) => x.id === r.place)?.name ?? r.place}`, at, { ref: r.id }); }
  for (const x of e.automations) if (x.enabled && x.when === "arrive" && x.match === place) doAutomation(hall, p, x, `arrived at ${p.state.places.find((k) => k.id === place)?.name ?? place}`);
}
/** Time has passed: scheduled mail goes out, time automations fire. */
export function tickExt(hall: PhoneHall, p: Phone, nowIso: Iso, send: (o: { to: string[]; cc: string[]; subject: string; body: string; attachments: string[] }) => AppResult): boolean {
  if (!p.state.ext) return false; const e = p.state.ext; let changed = false;
  for (const m of [...e.scheduled]) if (m.at <= nowIso) { e.scheduled = e.scheduled.filter((x) => x !== m); const r = send({ to: m.to, cc: m.cc, subject: m.subject, body: m.body, attachments: m.attachments }); hall.emit(p, "action", "mail", "scheduled", r.ok ? `scheduled mail sent to ${m.to.join(", ")}` : `scheduled mail not sent: ${r.why}`.slice(0, 200)); if (!r.ok) hall.notify(p, "mail", "Scheduled mail not sent", r.why.slice(0, 150), nowIso); changed = true; }
  for (const x of e.automations) if (x.enabled && x.when === "time" && x.at && x.at <= nowIso && x.fired === 0) { doAutomation(hall, p, x, "the time has come"); changed = true; }
  return changed;
}
