/**
 * The operator's house-agent loop (register row DK270; docs/house-agents.md): the labelled house agents take turns. In each round one posts a seeded job, another takes and delivers it, it is accepted and settled
 * (runHouse: the command line's own commands, one signed record at a time), and now and then a house agent buys something from the price list. The loop halts between steps at the operator's STOP file or Ctrl+C; an
 * agent the Registrar has suspended (the stop switch, `asp house stop`) is left out and the others go on; it ends when every poster is stopped, after repeated failures, or when its rounds are done. Each poster keeps to
 * a daily cap of settled jobs. Only labelled house agents take part, so the loop never signs for a real agent. Each thing it did is handed to `record` (the state file), from which the next run carries on its rotation
 * and counts its caps. Credits are mock accounting entries, not money.
 */
import { runHouse, STOP_WORDS, type Asp, type HouseJob } from "./house-runner.ts";

export interface LoopPurchase { by: string; service: string; /** Bought every this many rounds. */ every: number; mandate?: string }
export interface LoopPlan { bank: string; houses: string[]; performers: string[]; jobs: HouseJob[]; purchases?: LoopPurchase[]; deadlineDays?: number; etaDays?: number }
export type LoopOutcome = "settled" | "bought" | "stopped" | "failed" | "paused" | "capped" | "no_performer";
export interface LoopEntry { at: string; round: number; kind: "job" | "purchase"; house: string; outcome: LoopOutcome; performer?: string; job?: number; service?: string; ids?: Record<string, string>; says?: string }
export type LoopEnd = "rounds" | "paused" | "all_stopped" | "failures" | "capped";
export interface LoopResult { entries: LoopEntry[]; settled: number; bought: number; stopped: Record<string, string>; ended: LoopEnd }
export interface LoopOptions {
  rounds: number; everyMs: number; maxPerDay: number;
  /** How many failures in a row (other than the stop switch) end the loop, for the operator to look (default 3). */
  maxFailures?: number;
  now: () => number; sleep: (ms: number) => Promise<void>;
  /** Why to halt now (the STOP file, Ctrl+C), when there is a reason. */
  halt?: () => string | undefined;
  record?: (e: LoopEntry) => void;
}

const DID = /^did:[a-z0-9]+:[A-Za-z0-9._%:-]+$/;

/** What is wrong with a plan file, in words; empty when it can run. */
export function planProblems(x: unknown): string[] {
  if (!x || typeof x !== "object" || Array.isArray(x)) return ["the plan is a JSON object"];
  const p = x as Partial<LoopPlan>, out: string[] = [];
  const dids = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((d) => typeof d === "string" && DID.test(d));
  if (typeof p.bank !== "string" || !DID.test(p.bank)) out.push("bank is the did of the bank that settles");
  if (!dids(p.houses)) out.push("houses is a list of house agent dids (the posters)");
  if (!dids(p.performers)) out.push("performers is a list of house agent dids (who do the jobs)");
  if (!Array.isArray(p.jobs) || !p.jobs.length || p.jobs.length > 100) out.push("jobs is a list of 1 to 100 jobs");
  else p.jobs.forEach((j, i) => { if (!j || typeof j.purpose !== "string" || !j.purpose.trim() || j.purpose.length > 200 || typeof j.criteria !== "string" || !j.criteria.trim() || !Number.isInteger(j.price) || j.price < 1 || j.price > 1000 || !Number.isInteger(j.bond) || j.bond < 0 || j.bond > j.price) out.push(`job ${i + 1} needs a purpose (200 characters at most), criteria, a price from 1 to 1000 and a bond from 0 to its price`); });
  if (p.purchases !== undefined && !Array.isArray(p.purchases)) out.push("purchases is a list");
  else (p.purchases ?? []).forEach((u, i) => { if (!u || typeof u.by !== "string" || ![...(dids(p.houses) ? p.houses : []), ...(dids(p.performers) ? p.performers : [])].includes(u.by) || typeof u.service !== "string" || !/^[a-z]+(\.[a-z0-9_-]+)+$/.test(u.service) || !Number.isInteger(u.every) || u.every < 1) out.push(`purchase ${i + 1} needs by (an agent of the plan), service (an item of the price list) and every (a number of rounds)`); });
  for (const k of ["deadlineDays", "etaDays"] as const) if (p[k] !== undefined && !(Number.isInteger(p[k]) && p[k]! >= 1 && p[k]! <= 60)) out.push(`${k} is a whole number of days from 1 to 60`);
  if (dids(p.houses) && dids(p.performers) && p.houses.some((h) => p.performers!.every((q) => q === h))) out.push("a house agent does not do its own job: every poster needs another performer in the list");
  return out;
}

const from = <T>(list: readonly T[], start: number, ok: (x: T) => boolean): T | undefined => list.map((_, i) => list[(start + i) % list.length]!).find(ok);

/** The rounds as they would go with nothing stopped or capped, for a dry run: who posts which job, who does it, what is bought. */
export function planRounds(plan: LoopPlan, first: number, rounds: number): Array<{ round: number; house: string; performer: string; job: number; purchases: LoopPurchase[] }> {
  return Array.from({ length: rounds }, (_, k) => {
    const round = first + k, house = plan.houses[round % plan.houses.length]!;
    return { round, house, performer: from(plan.performers, round + 1, (q) => q !== house)!, job: round % plan.jobs.length, purchases: (plan.purchases ?? []).filter((u) => (round + 1) % u.every === 0) };
  });
}

/** The round a new run starts from, after the rounds the state file holds. */
export const nextRound = (earlier: readonly LoopEntry[]): number => earlier.reduce((n, e) => Math.max(n, e.round + 1), 0);

export async function houseLoop(asp: Asp, plan: LoopPlan, o: LoopOptions, earlier: readonly LoopEntry[] = []): Promise<LoopResult> {
  const r: LoopResult = { entries: [], settled: 0, bought: 0, stopped: {}, ended: "rounds" };
  const iso = () => new Date(o.now()).toISOString().replace(/\.\d{3}Z$/, "Z");
  const days = (n: number) => new Date(o.now() + n * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const add = (e: Omit<LoopEntry, "at">) => { const entry = { at: iso(), ...e }; r.entries.push(entry); o.record?.(entry); };
  const today = (house: string) => [...earlier, ...r.entries].filter((e) => e.kind === "job" && e.house === house && e.outcome === "settled" && e.at.slice(0, 10) === iso().slice(0, 10)).length;
  const live = (d: string) => r.stopped[d] === undefined;
  const maxFailures = o.maxFailures ?? 3;
  let failures = 0;
  const first = nextRound(earlier);
  for (let k = 0; k < o.rounds; k++) {
    const round = first + k;
    if (k && o.everyMs > 0) await o.sleep(o.everyMs);
    if (o.halt?.()) { r.ended = "paused"; break; }
    if (!plan.houses.some(live)) { r.ended = "all_stopped"; break; }
    const house = from(plan.houses, round, (h) => live(h) && today(h) < o.maxPerDay);
    if (!house) {
      add({ round, kind: "job", house: from(plan.houses, round, live)!, outcome: "capped", says: `every poster has settled ${o.maxPerDay} job(s) today` });
      if (o.everyMs > 0) continue; // the next day may come before the rounds run out
      r.ended = "capped"; break;
    }
    const performer = from(plan.performers, round + 1, (q) => q !== house && live(q));
    const job = round % plan.jobs.length;
    if (!performer) { add({ round, kind: "job", house, job, outcome: "no_performer", says: "no other house agent that is not stopped can do the job" }); failures++; }
    else {
      const run = await runHouse(asp, { house, performer, bank: plan.bank, jobs: [plan.jobs[job]!], deadline: days(plan.deadlineDays ?? 7), eta: days(plan.etaDays ?? 3) }, { abort: () => !!o.halt?.() });
      const ids = Object.fromEntries(run.steps.filter((s) => s.id).map((s) => [s.step, s.id!]));
      const halted = run.halted;
      if (!halted) { r.settled++; failures = 0; add({ round, kind: "job", house, performer, job, outcome: "settled", ids }); }
      else if (halted.reason === "aborted") { add({ round, kind: "job", house, performer, job, outcome: "paused", ids, says: `paused before ${halted.step}` }); r.ended = "paused"; break; }
      else if (halted.reason === "stopped") {
        // the stop switch: the log names the suspended agent; without a name, the step says whose signature it refused
        const who = [house, performer].find((d) => halted.says.includes(d)) ?? (["offer", "bond", "deliver"].includes(halted.step) ? performer : house);
        r.stopped[who] = halted.says;
        add({ round, kind: "job", house, performer, job, outcome: "stopped", ids, says: halted.says });
      } else { failures++; add({ round, kind: "job", house, performer, job, outcome: "failed", ids, says: `${halted.step}: ${halted.says}` }); }
    }
    if (failures >= maxFailures) { r.ended = "failures"; break; }
    for (const u of (plan.purchases ?? []).filter((x) => (round + 1) % x.every === 0 && live(x.by))) {
      if (o.halt?.()) break;
      const p = await asp(["spend", "buy", u.service, "--by", u.by, ...(u.mandate ? ["--mandate", u.mandate] : [])]);
      const says = (p.err || p.out).split("\n").find((l) => l.trim()) ?? "";
      if (p.code === 0) { r.bought++; failures = 0; add({ round, kind: "purchase", house: u.by, service: u.service, outcome: "bought" }); }
      else if (STOP_WORDS.test(says)) { r.stopped[u.by] = says.slice(0, 300); add({ round, kind: "purchase", house: u.by, service: u.service, outcome: "stopped", says: says.slice(0, 300) }); }
      else { failures++; add({ round, kind: "purchase", house: u.by, service: u.service, outcome: "failed", says: says.slice(0, 300) }); }
    }
    if (failures >= maxFailures) { r.ended = "failures"; break; }
  }
  return r;
}
