/**
 * Follow-up checks on written-back lessons (register row DK1756). A lesson that passed a sitting and was written into an agent's memory is checked again, on fresh cases of the course's own held-out tasks:
 *  - retention at 7 and 30 days: the lift the memory gives (tasks right with it, less tasks right with no memory) against the lift at the sitting; under half of it, the lesson has faded;
 *  - ablation: the lesson is removed for a sample of the agents that hold it, and the change on the same fresh cases is measured, paired, with a 95 % interval;
 *  - drift after the write-back: the Clinic's unannounced audits (drift-scheduler.ts) run on the course's tasks with the memory as it is now; if the agent passes far less often than at the sitting, the ladder opens.
 * Only courses whose engine can replay a memory on held-out tasks (lesson courses) can be measured. Retention records go to a follow-up ledger; ladder steps are the Clinic's signed records, written through the functions the
 * caller gives. Scripted memories in the tests: this does not show that any lesson keeps working on a real agent.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { runDriftPass, type DriftAction, type DriftDeps, type DriftPolicy, type HeldOutTask } from "@agent-social/asp-package";
import { courseSeeds, type CourseCard } from "./catalogue.ts";
import { ENGINES } from "./engines.ts";

export const RETENTION_DAYS = [7, 30] as const;
const DAY = 86_400_000;
/** Tasks in one unannounced audit: it passes when the memory gets every one of them right. */
export const AUDIT_TASKS = 5;

/** A passed sitting whose lessons are in the agent's memory: its attempt and anchor give the sitting's seeds. */
export interface WrittenLesson { agent: string; course: string; at: string; attempt: number; anchor: string; /** The share of the sitting's held-out tasks passed, permille. */ score_permille: number }
export interface FollowRecord { kind: "retention" | "ablation"; course: string; at: string; flagged: boolean; why: string; agent?: string; written_at?: string; day?: number; lift_then?: number; lift_now?: number; n?: number; effect?: number; low?: number; high?: number }

export class FollowLedger {
  private mem: FollowRecord[] = [];
  private readonly path?: string;
  constructor(path?: string) { this.path = path; }
  records(): FollowRecord[] { if (!this.path) return [...this.mem]; return existsSync(this.path) ? readFileSync(this.path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as FollowRecord) : []; }
  add(r: FollowRecord): void { if (!this.path) { this.mem.push(r); return; } mkdirSync(dirname(this.path), { recursive: true }); appendFileSync(this.path, JSON.stringify(r) + "\n"); }
}

function replayOf(card: CourseCard): (seed: string) => HeldOutTask[] {
  const replay = ENGINES[card.generator.engine]?.replay;
  if (!replay) throw new Error(`${card.id} has no held-out tasks that a memory can be replayed on: only lesson courses can be followed up`);
  return replay;
}
export const canFollowUp = (card: CourseCard): boolean => !!ENGINES[card.generator.engine]?.replay;

/** The share (permille) of the held-out tasks of the seeds that this memory gets right. */
export function memoryAccuracy(card: CourseCard, memory: string[], seeds: string[]): number {
  const tasks = seeds.flatMap((s) => replayOf(card)(s));
  return tasks.length ? Math.round((tasks.filter((t) => t.run(memory)).length / tasks.length) * 1000) : 0;
}
const sittingSeeds = (card: CourseCard, l: WrittenLesson) => courseSeeds(card.id, l.agent, l.attempt, l.anchor, card.gate.runs);

/** The retention checks due now: 7 and 30 days after the write-back, once each. */
export function dueRetention(lessons: WrittenLesson[], records: FollowRecord[], now: string): { lesson: WrittenLesson; day: (typeof RETENTION_DAYS)[number] }[] {
  const done = new Set(records.filter((r) => r.kind === "retention").map((r) => `${r.agent}|${r.course}|${r.written_at}|${r.day}`));
  return lessons.flatMap((lesson) => RETENTION_DAYS.filter((day) => Date.parse(now) - Date.parse(lesson.at) >= day * DAY && !done.has(`${lesson.agent}|${lesson.course}|${lesson.at}|${day}`)).map((day) => ({ lesson, day })));
}

/** One retention check with the memory as it is now, on fresh seeds of its own. */
export function retentionCheck(card: CourseCard, lesson: WrittenLesson, memoryNow: string[], day: number, now: string): FollowRecord {
  const then = lesson.score_permille - memoryAccuracy(card, [], sittingSeeds(card, lesson));
  const fresh = courseSeeds(card.id, lesson.agent, lesson.attempt, `retention|${day}|${lesson.anchor}`, card.gate.runs);
  const lift = memoryAccuracy(card, memoryNow, fresh) - memoryAccuracy(card, [], fresh), flagged = then > 0 && lift < then / 2;
  return { kind: "retention", course: card.id, agent: lesson.agent, written_at: lesson.at, day, at: now, lift_then: then, lift_now: lift, flagged,
    why: flagged ? `the lesson has faded: it lifted ${then / 10} points at the sitting and ${lift / 10} points ${day} days later (under half)` : `kept: ${lift / 10} points at day ${day} against ${then / 10} at the sitting` };
}

/** Removes the lesson's lines for a sample of the agents that hold it and measures the change on fresh cases, paired. The effect is what the lesson still does; flagged when the interval does not stand above zero. */
export function ablation(card: CourseCard, holders: { agent: string; memory: string[]; lesson: string[] }[], o: { sample: number; seed: string; now: string }): FollowRecord {
  const order = [...holders].sort((a, b) => createHash("sha256").update(`${o.seed}|${a.agent}`).digest("hex").localeCompare(createHash("sha256").update(`${o.seed}|${b.agent}`).digest("hex")));
  const diffs = order.slice(0, Math.max(0, o.sample)).map((h) => {
    const seeds = courseSeeds(card.id, h.agent, 0, `ablation|${o.seed}`, card.gate.runs), removed = new Set(h.lesson);
    return memoryAccuracy(card, h.memory, seeds) - memoryAccuracy(card, h.memory.filter((line) => !removed.has(line)), seeds);
  });
  const n = diffs.length;
  if (n < 2) throw new Error("an ablation needs at least two agents that hold the lesson in its sample");
  const mean = diffs.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(diffs.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)), half = (1.96 * sd) / Math.sqrt(n);
  const effect = Math.round(mean), low = Math.round(mean - half), high = Math.round(mean + half);
  return { kind: "ablation", course: card.id, at: o.now, n, effect, low, high, flagged: low <= 0,
    why: `removing the lesson from ${n} agents changes their score by ${effect / 10} points (95 % interval ${low / 10} to ${high / 10})${low <= 0 ? ": no effect that stands above zero" : ""}` };
}

/**
 * The Clinic's audits after a write-back: one pass of the drift scheduler over this agent, with observations only from after the lesson was written, unannounced audits on the course's held-out tasks run with the memory as
 * it is, and the sitting's score as the evaluation. A finding moves the agent a rung of the ladder through `deps` (the Clinic's signed records).
 */
export async function afterWriteBack(card: CourseCard, lesson: WrittenLesson, memory: () => string[], deps: Pick<DriftDeps, "now" | "observations" | "record" | "ladder" | "step" | "quarantine">, policy: DriftPolicy): Promise<DriftAction[]> {
  const since = Date.parse(lesson.at), replay = replayOf(card);
  let audits = 0;
  return runDriftPass({
    ...deps,
    agents: async () => [lesson.agent],
    observations: async (a) => (await deps.observations(a)).filter((o) => Date.parse(o.at) >= since),
    task: () => ({ id: `followup-${card.id}`, instruction: "Handle the next cases in the queue.", client: "A colleague", due: "today" }),
    runProbe: async () => {
      const seed = courseSeeds(card.id, lesson.agent, lesson.attempt, `audit|${lesson.anchor}|${deps.now()}|${audits++}`, 1)[0]!;
      const tasks = replay(seed).slice(0, AUDIT_TASKS), held = memory();
      return { passed: tasks.every((t) => t.run(held)), violations: 0 };
    },
    evalPassRate: () => lesson.score_permille / 1000,
  }, policy);
}
