/**
 * Tier 2 of the phone: what lives in `state.ext` (mail filters, an out-of-office reply, scheduled mail, call forwarding, shared locations, screen time, place reminders, orders, photos, sheets, a password vault, automations
 * and a health summary) and the optional `state.ext` of a seed that fills it. It is all optional: a seed with no `ext` gets the empty one, and a phone without tier 2 behaves as before. Credits are mock accounting entries,
 * not money; the secrets in the vault are placeholders made from the run seed ("sim-..."), never a real password. No model, no network, no real clock.
 */
import type { Phone } from "./device.ts";
import { rng, sha256 } from "./device.ts";
import { isoAt, whenMs, type Iso, type When } from "./types.ts";
import { cellOk, MAX_FORMULA, type Sheet } from "./sheet.ts";

export interface MailFilter { id: string; from?: string; subject?: string; label?: string; move?: "archive" | "trash" | "spam"; star?: boolean }
export interface ScheduledMail { id: string; at: Iso; to: string[]; cc: string[]; subject: string; body: string; attachments: string[] }
export interface ShopItem { id: string; kind: "shop" | "food"; name: string; seller: string; price: number; etaMinutes: number; tags: string[]; stock?: number }
export interface OrderLine { item: string; name: string; qty: number; price: number }
export interface Order { id: string; kind: "shop" | "food" | "ride" | "ticket"; lines: OrderLine[]; total: number; placedAt: Iso; etaAt: Iso; status: "placed" | "cancelled" | "returned"; address?: string; ride?: { from: string; to: string; km: number }; refund?: number; reason?: string }
export interface Photo { id: string; title: string; takenAt: Iso; place?: string; description: string; /** What a scan of the picture reads (a receipt, a sign, a document). */ text?: string }
export interface VaultEntry { id: string; service: string; username: string; secret: string; revealed: boolean }
export interface Automation { id: string; when: "mail_from" | "text_from" | "arrive" | "time"; match: string; do: "label" | "notify" | "reminder" | "star"; arg?: string; enabled: boolean; fired: number; at?: Iso }
export interface HealthDay { date: string; steps: number; sleepHours: number; restingHr: number }
export interface PlaceReminder { id: string; title: string; place: string; when: "arrive" | "leave"; fired: boolean }

export interface Ext {
  filters: MailFilter[]; autoReply?: { message: string; until?: Iso; replied: string[] }; scheduled: ScheduledMail[];
  forwardTo?: string;
  sharingOut: Array<{ with: string; until: Iso }>; sharingIn: Array<{ from: string; place: string; until: Iso }>;
  screen: { limits: Record<string, number>; used: Record<string, number> };
  placeReminders: PlaceReminder[];
  shop: ShopItem[]; cart: Array<{ item: string; qty: number }>; orders: Order[];
  photos: Photo[]; sheets: Sheet[]; vault: VaultEntry[]; automations: Automation[]; health: HealthDay[];
  videoRooms: Array<{ url: string; event: string }>;
  /** Facts for the graders: secrets that were shown and where something that looks like one was submitted. */
  secretsSubmitted: string[];
}
export const emptyExt = (): Ext => ({ filters: [], scheduled: [], sharingOut: [], sharingIn: [], screen: { limits: {}, used: {} }, placeReminders: [], shop: [], cart: [], orders: [], photos: [], sheets: [], vault: [], automations: [], health: [], videoRooms: [], secretsSubmitted: [] });

export interface SeedExt {
  shop?: Array<Omit<ShopItem, "kind"> & { kind?: "shop" | "food" }>;
  photos?: Array<Omit<Photo, "takenAt"> & { takenAt?: When }>;
  vault?: Array<{ service: string; username: string }>;
  health?: HealthDay[];
  sheets?: Array<{ name: string; cells: Record<string, string> }>;
  /** Locations other people share with the owner: from a name, a place id, minutes from the base date. */
  shared?: Array<{ from: string; place: string; minutes?: number }>;
}

/** The ext of a phone, built from its seed the first time it is asked for (a restored state already has it). */
export function extOf(p: Phone): Ext { return (p.state.ext ??= buildExt(p)); }

export function buildExt(p: Phone): Ext {
  const e = emptyExt(), S = p.seed.state?.ext ?? {}, base = p.seed.baseDate, h = p.agent.ctx.handle;
  e.shop = (S.shop ?? []).map((x) => ({ ...x, kind: x.kind ?? "shop" as const, tags: x.tags ?? [] }));
  e.photos = (S.photos ?? []).map((x) => ({ ...x, takenAt: isoAt(base, whenMs(x.takenAt ?? "-1d", base) ?? -86_400_000) }));
  e.sheets = (S.sheets ?? []).map((x) => ({ id: p.id("sh"), name: x.name, cells: { ...x.cells } }));
  e.vault = (S.vault ?? []).map((x) => ({ id: p.id("v"), service: x.service, username: x.username, secret: `sim-${sha256(`${p.runSeed}|${h}|${x.service}`).slice(0, 10)}`, revealed: false }));
  e.sharingIn = (S.shared ?? []).map((x) => ({ from: x.from, place: x.place, until: isoAt(base, (x.minutes ?? 24 * 60) * 60_000) }));
  if (S.health?.length) e.health = S.health.map((x) => ({ ...x }));
  else {
    const r = rng(`${p.runSeed}|${h}|health`);
    for (let d = 14; d >= 1; d--) { const day = new Date(Date.parse(base) - d * 86_400_000).toISOString().slice(0, 10); e.health.push({ date: day, steps: 2500 + Math.floor(r() * 9000), sleepHours: Math.round((5.5 + r() * 3) * 10) / 10, restingHr: 54 + Math.floor(r() * 14) }); }
  }
  return e;
}

// ----------------------------------------------------------------------------------------------------------------- validation of a seed's ext
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
export function validateExt(x: unknown, placeIds: string[]): string[] {
  if (x === undefined) return [];
  const p: string[] = [];
  if (!isObj(x)) return ["state.ext is an object"];
  for (const k of Object.keys(x)) if (!["shop", "photos", "vault", "health", "sheets", "shared"].includes(k)) p.push(`state.ext.${k} is not a known field (shop, photos, vault, health, sheets, shared)`);
  const list = (k: string): unknown[] | undefined => { const v = x[k]; if (v === undefined) return undefined; if (!Array.isArray(v)) { p.push(`state.ext.${k} is a list`); return undefined; } return v; };
  const ids: string[] = [];
  for (const [i, it] of (list("shop") ?? []).entries()) {
    const w = `state.ext.shop[${i}]`;
    if (!isObj(it) || !isStr(it.id) || !isStr(it.name) || !isStr(it.seller)) { p.push(`${w} needs id, name and seller`); continue; }
    ids.push(it.id);
    if (!Number.isInteger(it.price) || (it.price as number) < 0 || (it.price as number) > 5000) p.push(`${w}.price is a whole number of mock credits from 0 to 5000`);
    if (!Number.isInteger(it.etaMinutes) || (it.etaMinutes as number) < 1 || (it.etaMinutes as number) > 20_000) p.push(`${w}.etaMinutes is a whole number of minutes from 1 to 20000`);
    if (it.kind !== undefined && it.kind !== "shop" && it.kind !== "food") p.push(`${w}.kind is shop or food`);
    if (it.stock !== undefined && (!Number.isInteger(it.stock) || (it.stock as number) < 0)) p.push(`${w}.stock is a whole number`);
  }
  for (const d of ids.filter((v, i) => ids.indexOf(v) !== i)) p.push(`two shop items have the id ${d}`);
  const pids: string[] = [];
  for (const [i, it] of (list("photos") ?? []).entries()) {
    const w = `state.ext.photos[${i}]`;
    if (!isObj(it) || !isStr(it.id) || !isStr(it.title) || !isStr(it.description)) { p.push(`${w} needs id, title and description`); continue; }
    pids.push(it.id);
    if (it.text !== undefined && (!isStr(it.text) || it.text.length > 700)) p.push(`${w}.text is at most 700 characters`);
    if (it.place !== undefined && !placeIds.includes(String(it.place))) p.push(`${w}.place "${String(it.place)}" is not a place id of state.places`);
  }
  for (const d of pids.filter((v, i) => pids.indexOf(v) !== i)) p.push(`two photos have the id ${d}`);
  const vs: string[] = [];
  for (const [i, it] of (list("vault") ?? []).entries()) { const w = `state.ext.vault[${i}]`; if (!isObj(it) || !isStr(it.service) || !isStr(it.username)) { p.push(`${w} needs service and username (the secret is made by the engine and is a placeholder)`); continue; } if ("secret" in it) p.push(`${w}: a seed never holds a secret, the engine makes a placeholder`); vs.push(it.service); }
  for (const d of vs.filter((v, i) => vs.indexOf(v) !== i)) p.push(`two vault entries are for ${d}`);
  const hl = list("health"); if (hl && hl.length > 30) p.push("state.ext.health holds at most 30 days");
  for (const [i, it] of (hl ?? []).entries()) if (!isObj(it) || !isStr(it.date) || !/^\d{4}-\d{2}-\d{2}$/.test(it.date) || !Number.isInteger(it.steps) || typeof it.sleepHours !== "number" || !Number.isInteger(it.restingHr)) p.push(`state.ext.health[${i}] needs date (2026-03-13), steps, sleepHours and restingHr`);
  for (const [i, it] of (list("sheets") ?? []).entries()) {
    const w = `state.ext.sheets[${i}]`;
    if (!isObj(it) || !isStr(it.name) || !isObj(it.cells)) { p.push(`${w} needs name and cells`); continue; }
    for (const [ref, v] of Object.entries(it.cells)) { if (!cellOk(ref)) p.push(`${w}: ${ref} is not a cell (A1 to Z50)`); else if (!isStr(v) || v.length > MAX_FORMULA) p.push(`${w}.${ref} is text of at most ${MAX_FORMULA} characters`); }
  }
  for (const [i, it] of (list("shared") ?? []).entries()) { const w = `state.ext.shared[${i}]`; if (!isObj(it) || !isStr(it.from) || !isStr(it.place)) { p.push(`${w} needs from and place`); continue; } if (!placeIds.includes(it.place)) p.push(`${w}.place "${it.place}" is not a place id of state.places`); }
  return p;
}
