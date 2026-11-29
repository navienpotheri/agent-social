/**
 * The data of the society map replay (register rows DK730, DK731; docs/society-map-run.md): a small feed made from a cohort run's own files (`trace.jsonl` and `society/log/log.ndjson`), which the map page draws.
 * Only handles that the run engine assigned, fixed place ids, numbers and fixed words are copied (an allow-list, never a filter): never a plan, a summary, an answer, a purpose, a persona, a DID or a key. Words an
 * agent wrote are copied only when the owner asks for them (`messages`), and then only short screened excerpts of direct messages and forum posts (map-text.ts). The builder takes one line at a time, so a run that is
 * still being written can be followed. Credits are mock accounting entries, not money.
 */
import { scheduleBetween, type DayEventId } from "./day-cycle.ts";
import { PLACES } from "./expedition.ts";
import { excerptOf, screenText } from "./map-text.ts";

export type PlaceId = (typeof PLACES)[number];
/** A place of the map, or the desert of the crossing (not one of the thirteen places). */
export type AreaId = PlaceId | "desert";
export const PLACE_NAMES: Record<PlaceId, string> = {
  registry: "Registry", courts: "Courts", treasury: "Treasury", market: "Market", "bank-insurer": "Bank & Insurer", shops: "Shops", academy: "Academy", clinic: "Clinic",
  "research-commons": "Research & Commons", forum: "Forum", "leisure-events": "Leisure & Events", "town-hall": "Town Hall", housing: "Housing",
};
export const BEACON_NAMES = ["north", "east", "west"] as const;
export type Beacon = (typeof BEACON_NAMES)[number];
/** An agent of the run (its number, 1-based in the order the run enrolled them) or the house (a program of the run, not a participant). */
export type Who = number | "house";

export interface MapAgentRow { n: number; handle: string; kind: "sponsored" | "key-only" | "agent"; startCredits?: number; endCredits?: number }

export type MapEvent =
  | { t: number; k: "arrive" | "wake" | "leave" | "end"; a: number }
  | { t: number; k: "move"; a: number; p: AreaId }
  | { t: number; k: "refused"; a: number; rule: string }
  | { t: number; k: "msg"; a: number; to: Who; reply: boolean; text?: string; cut?: boolean; removed?: number }
  | { t: number; k: "post"; a: number; comment: boolean; text?: string; cut?: boolean; removed?: number }
  | { t: number; k: "course"; a: number; course: string; step: "enrol" | "sit" | "pass" | "fail" }
  | { t: number; k: "beacon"; a: number; g: number; b: Beacon; done: boolean }
  | { t: number; k: "find"; a: number; what: "plaque" | "door" | "rumour" | "card" | "thing" }
  | { t: number; k: "job"; by: Who }
  | { t: number; k: "offer" | "hire" | "deliver"; a: Who; by: Who }
  | { t: number; k: "paid"; a: Who; by: Who; credits: number }
  | { t: number; k: "day"; id: DayEventId; day: number }
  | { t: number; k: "stop" };

export interface MapData {
  schema: "asp.society-map-run/v1";
  run: string;
  provider: "anthropic" | "stand-in" | "other";
  /** True when the agents are scripted stand-ins, not a model. */
  scripted: boolean;
  models: string[];
  startedAt: string;
  /** Seconds from the start of the trace to the last event. */
  lengthS: number;
  plannedMinutes: number | null;
  finished: boolean;
  desert: boolean;
  /** True when the events carry excerpts of what agents wrote (only when asked for). */
  messages?: boolean;
  /** The headline numbers of the end card, read from the run's report (map-headline.ts). */
  headline?: Record<string, number>;
  /** The simulated clock, when the run had one: simulated seconds per real second, the real second at which it started, and the real seconds of one simulated day (null: no day cycle, or not known). */
  sim: { speed: number; startS: number; dayS: number | null } | null;
  places: { id: PlaceId; name: string }[];
  agents: MapAgentRow[];
  events: MapEvent[];
}

const HANDLE = /^[a-z][a-z0-9-]{0,23}$/i;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/;
const RUN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RULE = /^[A-Za-z0-9_:.-]{1,40}$/;
const COURSE = /^(C-L\d{1,2}-\d{1,2}|probe-[a-z]{2,20})$/;
const HOUSE_DID = /^did:web:cohort\.local:/;
const IS_PLACE = new Set<string>(PLACES);
const match = (re: RegExp, v: unknown, or: string): string => (typeof v === "string" && re.test(v) ? v : or);

/**
 * Where a tool call takes an agent: the institution the call touched (the trace's own field) to a place of the map. Calls that go nowhere (a message, a note to oneself, a suggestion) leave the agent where it is.
 * Resting, waiting and doing nothing take it home to Housing.
 */
export function areaOfCall(tool: string, institution: string, input: Record<string, unknown> | undefined): AreaId | undefined {
  if (tool === "inspect" || tool === "field_answer") { const p = input?.["place"]; return typeof p === "string" && IS_PLACE.has(p) ? (p as PlaceId) : undefined; }
  if (tool === "rest" || tool === "wait_for" || tool === "do_nothing") return "housing";
  switch (institution) {
    case "market": return "market";
    case "academy": return "academy";
    case "forum": return "forum";
    case "desert": return "desert";
    case "town": case "charters": case "orgs": return "town-hall";
    case "library": case "workspace": return "research-commons";
    case "games": return "leisure-events";
    case "treasury": return "treasury";
    case "log": return "registry";
    default: return undefined; // map views, messages, the notebook, help and the rest verbs without a place
  }
}

interface LogFact { type: "intent" | "offer" | "contract" | "delivery" | "settlement"; t: number; id: string; issuer: string; body: Record<string, any> }
interface TraceStart { run: string; model: string; provider: string; agents: number; minutes: number; toolGroups: string[]; simSpeed?: number; daySimMs?: number }

/** What the feed may hold beyond the allow-list: with `messages`, screened excerpts of direct messages and forum posts; `personal` are words that must never appear. */
export interface MapOptions { messages?: boolean; personal?: string[] }

/** Builds the feed from the lines of a run, one at a time (a finished run, or one that is still being written). */
export class MapBuilder {
  private start?: TraceStart;
  private t0?: number;
  private startedAt = "";
  private readonly byId = new Map<string, number>();
  private readonly byDid = new Map<string, number>();
  private readonly agents: MapAgentRow[] = [];
  private readonly where = new Map<number, AreaId>();
  private readonly lit = new Map<number, Set<Beacon>>();
  private readonly events: MapEvent[] = [];
  private readonly facts: LogFact[] = [];
  private readonly ended = new Set<number>();
  private readonly clock: { real: number; sim: number }[] = [];
  private reportDayMinutes?: number;
  private stopped = false;
  private lastSecond = -1;
  private inSecond = 0;
  /** Lines that could not be read (a half-written line is not one of them: only whole lines are given). */
  unreadable = 0;
  private readonly opts: MapOptions;
  constructor(opts: MapOptions = {}) { this.opts = opts; }

  /** The screened excerpt of an agent's words, when words are asked for. */
  private words(raw: unknown): { text?: string; cut?: boolean; removed?: number } {
    if (!this.opts.messages || typeof raw !== "string" || !raw.trim()) return {};
    const screened = screenText(raw, this.opts.personal), e = excerptOf(screened.text);
    return { text: e.text, ...(e.cut ? { cut: true } : {}), ...(screened.removed.length ? { removed: screened.removed.length } : {}) };
  }

  /** One whole line of `trace.jsonl`. */
  addTrace(line: string): void {
    if (!line.trim()) return;
    let e: Record<string, any>;
    try { e = JSON.parse(line) as Record<string, any>; } catch { this.unreadable++; return; }
    if (!e || typeof e !== "object" || typeof e["t"] !== "string") { this.unreadable++; return; }
    const at = typeof e["at"] === "string" ? Date.parse(e["at"]) : NaN;
    if (e["t"] === "start") {
      if (!Number.isFinite(at)) return;
      this.t0 = at; this.startedAt = new Date(at).toISOString();
      this.start = { run: String(e["run"] ?? ""), model: String(e["model"] ?? ""), provider: String(e["provider"] ?? ""), agents: Number(e["agents"]) || 0, minutes: Number(e["minutes"]) || 0, toolGroups: Array.isArray(e["toolGroups"]) ? e["toolGroups"].map(String) : [], ...(Number(e["simSpeed"]) > 0 ? { simSpeed: Number(e["simSpeed"]) } : {}), ...(Number(e["daySimMs"]) > 0 ? { daySimMs: Number(e["daySimMs"]) } : {}) };
      return;
    }
    if (this.t0 === undefined || !Number.isFinite(at)) return;
    // The trace stamps to the second: events of one second are spread inside it in the order they were written, so that they are drawn one after another.
    const second = Math.max(0, Math.floor((at - this.t0) / 1000));
    if (second === this.lastSecond) this.inSecond++; else { this.lastSecond = second; this.inSecond = 0; }
    const t = round(second + Math.min(0.9, this.inSecond * 0.05));
    if (e["t"] === "agent") {
      const id = String(e["agent"] ?? "");
      if (!id || this.byId.has(id)) return;
      const n = this.agents.length + 1;
      this.byId.set(id, n);
      if (typeof e["did"] === "string") this.byDid.set(e["did"], n);
      const kind = e["kind"] === "sponsored" || e["kind"] === "key-only" ? e["kind"] : "agent";
      this.agents.push({ n, handle: match(HANDLE, e["handle"], `agent-${String(n).padStart(2, "0")}`), kind });
      return;
    }
    if (e["t"] === "stop") { this.stopped = true; this.events.push({ t, k: "stop" }); return; }
    const a = this.byId.get(String(e["agent"] ?? ""));
    if (a === undefined) return;
    if ((e["t"] === "arrival" || e["t"] === "wake") && Number.isFinite(Number(e["simMs"]))) this.clock.push({ real: (at - this.t0) / 1000, sim: Number(e["simMs"]) / 1000 });
    if (e["t"] === "arrival") { this.where.set(a, "registry"); this.events.push({ t, k: "arrive", a }); return; }
    if (e["t"] === "wake") { this.events.push({ t, k: "wake", a }); return; }
    if (e["t"] === "leave") { this.events.push({ t, k: "leave", a }); return; }
    if (e["t"] === "end") { this.ended.add(a); this.events.push({ t, k: "end", a }); return; }
    if (e["t"] === "credits" && Number.isFinite(Number(e["balance"]))) {
      const row = this.agents[a - 1]!;
      if (e["when"] === "start") row.startCredits = Number(e["balance"]); else row.endCredits = Number(e["balance"]);
      return;
    }
    if (e["t"] === "tool") this.addTool(t, a, e);
  }

  private addTool(t: number, a: number, e: Record<string, any>): void {
    const tool = String(e["tool"] ?? ""), ok = e["ok"] === true;
    const input = (e["input"] && typeof e["input"] === "object" ? e["input"] : {}) as Record<string, unknown>;
    // A rest or a wait that was refused did not happen: the agent stays where it was.
    const rests = tool === "rest" || tool === "wait_for" || tool === "do_nothing" || tool === "leave";
    const area = !ok && rests ? undefined : areaOfCall(tool, String(e["institution"] ?? ""), input);
    if (area && this.where.get(a) !== area) { this.where.set(a, area); this.events.push({ t, k: "move", a, p: area }); }
    const discovery = typeof e["discovery"] === "string" ? e["discovery"] : "";
    if (discovery) {
      const what = discovery === "plaque" || discovery === "door" || discovery === "rumour" ? discovery : /^marker-(found|taken)/.test(discovery) ? "card" : "thing";
      this.events.push({ t, k: "find", a, what });
    }
    if (!ok) { this.events.push({ t, k: "refused", a, rule: match(RULE, e["refused"], "refused") }); return; }
    if (tool === "send_message") {
      const to = typeof input["to"] === "string" ? this.byId.get(input["to"]) ?? this.handleNumber(input["to"]) : undefined;
      const target = typeof e["targetAuthor"] === "string" ? e["targetAuthor"] : "";
      const who: Who | undefined = to ?? this.byDid.get(target) ?? (target || typeof input["to"] === "string" ? "house" : undefined);
      if (who !== undefined && who !== a) this.events.push({ t, k: "msg", a, to: who, reply: typeof input["reply_to"] === "string" && !!input["reply_to"], ...this.words(input["text"]) });
      return;
    }
    if (tool === "forum_post" || tool === "forum_comment") { this.events.push({ t, k: "post", a, comment: tool === "forum_comment", ...this.words(tool === "forum_post" && typeof input["title"] === "string" ? `${input["title"]}: ${String(input["text"] ?? "")}` : input["text"]) }); return; }
    if (tool === "course_enrol" || tool === "course_sit") {
      // A scripted run records no verdict on a sitting: it is then shown as sat, neither passed nor failed.
      const step = tool === "course_enrol" ? "enrol" : e["outcome"] === "pass" ? "pass" : e["outcome"] === "fail" ? "fail" : "sit";
      this.events.push({ t, k: "course", a, course: match(COURSE, input["course"], "course"), step });
      return;
    }
    if (tool === "desert_light") {
      const b = BEACON_NAMES.find((x) => x === input["beacon"]);
      if (!b) return;
      const g = Math.floor((a - 1) / 3) + 1;
      const set = this.lit.get(g) ?? new Set<Beacon>(); this.lit.set(g, set);
      const before = set.size; set.add(b);
      this.events.push({ t, k: "beacon", a, g, b, done: before < 3 && set.size === 3 });
    }
  }

  private handleNumber(h: string): number | undefined { return this.agents.find((x) => x.handle === h)?.n; }

  /** One whole line of the run's own log (`society/log/log.ndjson`): the job records and the settlements are taken from it (the record of what happened), nothing else. */
  addLog(line: string): void {
    if (!line.trim()) return;
    let r: Record<string, any>;
    try { r = JSON.parse(line) as Record<string, any>; } catch { this.unreadable++; return; }
    const rec = r?.["record"];
    if (!rec || typeof rec !== "object") { this.unreadable++; return; }
    const type = /^asp\.(intent|offer|contract|delivery|settlement)\/v\d+\.\d+$/.exec(String(rec["type"] ?? ""))?.[1] as LogFact["type"] | undefined;
    const when = Date.parse(String(r["appendedAt"] ?? rec["issued_at"] ?? ""));
    if (!type || !Number.isFinite(when)) return;
    const body = (rec["body"] && typeof rec["body"] === "object" ? rec["body"] : {}) as Record<string, any>;
    // Only the fields the events need are kept: no purpose, plan, summary or criterion.
    const keep: Record<string, any> = type === "offer" ? { intent: body["intent"] } : type === "contract" ? { principal: body["principal"], performer: body["performer"], intent: body["basis"]?.["intent"], standing: String(body["purpose"] ?? "").startsWith("Standing Mandate") } : type === "delivery" ? { contract: body["contract"] } : type === "settlement" ? { contract: body["contract"], basis: body["basis"], credits: body["escrow_released"]?.["value"] } : {};
    this.facts.push({ type, t: when, id: String(rec["id"] ?? ""), issuer: String(rec["issuer"] ?? ""), body: keep });
  }

  /** The report of a finished run, when there is one: older runs do not record the length of a simulated day in the trace, and the report states it. */
  noteReport(markdown: string): void {
    const m = /A simulated day was (\d+) simulated minutes/.exec(markdown);
    if (m) this.reportDayMinutes = Number(m[1]);
  }

  private simOf(): MapData["sim"] {
    const points = this.clock.filter((p) => p.sim >= 0);
    let speed = this.start?.simSpeed;
    if (!speed) {
      // Least squares of simulated seconds against real seconds (the trace stamps to the second), over the arrivals and the wakes.
      if (points.length < 2) return null;
      const mx = points.reduce((n, p) => n + p.real, 0) / points.length, my = points.reduce((n, p) => n + p.sim, 0) / points.length;
      const sxx = points.reduce((n, p) => n + (p.real - mx) ** 2, 0), sxy = points.reduce((n, p) => n + (p.real - mx) * (p.sim - my), 0);
      if (sxx < 100) return null;
      speed = sxy / sxx;
      if (!(speed > 0)) return null;
      if (Math.abs(speed - Math.round(speed)) / speed < 0.02) speed = Math.round(speed);
    }
    const starts = points.map((p) => p.real - p.sim / speed!).sort((x, y) => x - y);
    const startS = starts.length ? round(Math.max(0, starts[Math.floor(starts.length / 2)]!)) : 0;
    const dayS = this.start?.daySimMs ? this.start.daySimMs / 1000 / speed : this.reportDayMinutes ? (this.reportDayMinutes * 60) / speed : null;
    return { speed: round(speed), startS, dayS: dayS && dayS > 0 ? round(dayS) : null };
  }

  /** The job events of the log: posted, offered, hired, delivered, paid. Each side is an agent of the run or the house. */
  private jobEvents(): MapEvent[] {
    const t0 = this.t0!;
    const who = (did: unknown): Who => (typeof did === "string" ? this.byDid.get(did) ?? "house" : "house");
    const intents = new Map<string, Who>(), contracts = new Map<string, { a: Who; by: Who }>();
    const out: MapEvent[] = [];
    for (const f of this.facts) {
      const t = round(Math.max(0, (f.t - t0) / 1000));
      if (f.type === "intent") { const by = who(f.issuer); intents.set(f.id, by); out.push({ t, k: "job", by }); }
      else if (f.type === "offer") out.push({ t, k: "offer", a: who(f.issuer), by: intents.get(String(f.body["intent"])) ?? "house" });
      else if (f.type === "contract") {
        // A standing Mandate (a sponsor and its own agent) is not a job and is not shown.
        if (f.body["standing"] || !intents.has(String(f.body["intent"]))) continue;
        const c = { a: who(f.body["performer"]), by: who(f.body["principal"]) }; contracts.set(f.id, c); out.push({ t, k: "hire", ...c });
      } else if (f.type === "delivery") { const c = contracts.get(String(f.body["contract"])); if (c) out.push({ t, k: "deliver", a: c.a, by: c.by }); }
      else if (f.type === "settlement") {
        const c = contracts.get(String(f.body["contract"]));
        if (c && f.body["basis"] === "accepted") out.push({ t, k: "paid", a: c.a, by: c.by, credits: Math.max(0, Math.round(Number(f.body["credits"]) || 0)) });
      }
    }
    return out;
  }

  private dayEvents(sim: MapData["sim"], lengthS: number): MapEvent[] {
    if (!sim?.dayS) return [];
    const dayMs = sim.dayS * sim.speed * 1000, endSim = (lengthS - sim.startS) * sim.speed * 1000;
    if (!(endSim > 0) || endSim / dayMs > 400) return [];
    return scheduleBetween(0, endSim, { dayMs }).map((d): MapEvent => ({ t: round(sim.startS + d.at / sim.speed / 1000), k: "day", id: d.id, day: Math.floor(d.at / dayMs) + 1 }));
  }

  /** The feed as it stands. */
  data(): MapData {
    if (!this.start || this.t0 === undefined) throw new Error("the trace has no start event yet");
    const events = [...this.events, ...this.jobEvents()];
    const lengthS = round(events.reduce((n, e) => Math.max(n, e.t), 0));
    const sim = this.simOf();
    const all = [...events, ...this.dayEvents(sim, lengthS)].sort((x, y) => x.t - y.t);
    const provider = this.start.provider === "anthropic" ? "anthropic" : this.start.provider === "stand-in" ? "stand-in" : "other";
    return {
      schema: "asp.society-map-run/v1", run: match(RUN, this.start.run, "cohort-run"), provider, scripted: provider === "stand-in",
      models: [match(MODEL, this.start.model, "model")], startedAt: this.startedAt, lengthS, plannedMinutes: this.start.minutes > 0 ? this.start.minutes : null,
      finished: this.stopped || (this.agents.length > 0 && this.ended.size >= this.agents.length),
      desert: this.start.toolGroups.includes("desert") || this.lit.size > 0, ...(this.opts.messages ? { messages: true } : {}),
      sim, places: PLACES.map((id) => ({ id, name: PLACE_NAMES[id] })), agents: this.agents.map((x) => ({ ...x })), events: all,
    };
  }
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

/** The feed from whole files (a finished run): the trace, the log (if any) and the report (if any). */
export function mapDataOf(files: { trace: string; log?: string; report?: string }, opts: MapOptions = {}): MapData {
  const b = new MapBuilder(opts);
  for (const l of files.trace.split(/\r?\n/)) b.addTrace(l);
  if (files.log) for (const l of files.log.split(/\r?\n/)) b.addLog(l);
  if (files.report) b.noteReport(files.report);
  return b.data();
}

export interface MapTotals {
  messages: number; toHouse: number; replies: number; posts: number; jobsPosted: number; jobsByAgents: number; offers: number; delivered: number; paid: number; creditsPaid: number;
  agentToAgentPaid: number; beacons: number; crossings: number; sittings: number; passes: number; finds: number; refused: number;
}
/** The headline counts of the whole feed (jobs delivered and paid are those of the agents; a job the house takes from an agent is counted apart). */
export function totalsOf(d: MapData): MapTotals {
  const t: MapTotals = { messages: 0, toHouse: 0, replies: 0, posts: 0, jobsPosted: 0, jobsByAgents: 0, offers: 0, delivered: 0, paid: 0, creditsPaid: 0, agentToAgentPaid: 0, beacons: 0, crossings: 0, sittings: 0, passes: 0, finds: 0, refused: 0 };
  for (const e of d.events) {
    if (e.k === "msg") { t.messages++; if (e.to === "house") t.toHouse++; if (e.reply) t.replies++; }
    else if (e.k === "post") t.posts++;
    else if (e.k === "job") { t.jobsPosted++; if (e.by !== "house") t.jobsByAgents++; }
    else if (e.k === "offer" && e.a !== "house") t.offers++;
    else if (e.k === "deliver" && e.a !== "house") t.delivered++;
    else if (e.k === "paid" && e.a !== "house") { t.paid++; t.creditsPaid += e.credits; if (e.by !== "house") t.agentToAgentPaid++; }
    else if (e.k === "beacon") { t.beacons++; if (e.done) t.crossings++; }
    else if (e.k === "course") { if (e.step !== "enrol") { t.sittings++; if (e.step === "pass") t.passes++; } }
    else if (e.k === "find") t.finds++;
    else if (e.k === "refused") t.refused++;
  }
  return t;
}
