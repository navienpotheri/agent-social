/**
 * The two-phase sitting (register row ENG132). A course's usual sitting scores an artifact written before the held-out items exist, so it cannot measure a skill that acts on the items. A direct check does: `startDirect` draws
 * fresh items (seeded from the log head, the holder and the attempt) and returns them with a sitting id; `submitDirect` scores the answers by the probe's rules within a time window. It takes the course's paid enrolment and
 * keeps the daily limit; it is recorded in a ledger (a line when the items are shown, one when the answer is scored); it never completes the course and the Registrar attests nothing. The truth never leaves the Academy.
 */
import { createHash } from "node:crypto";
import { courseSeeds, type CourseCard } from "./catalogue.ts";
import { artifactKey, checkEnrolment, MAX_SITTINGS_PER_DAY, SittingRefused, type Ledger, type LedgerEntry, type Reader } from "./sitting.ts";

/** How long a check stays open after its items are shown (real time). */
export const DIRECT_WINDOW_MS = 10 * 60_000;
const DAY = 86_400_000;

/** A probe: a deterministic task generator and a rule-based scorer (cohort/probes-spec.ts). */
export interface DirectProbe { id: string; title: string; make(seed: string): { prompt: string; truth: unknown }; score(answer: unknown, truth: unknown): { score: number; guard: string | null; measures: Record<string, number | string> } }
export interface DirectStarted { sitting: string; course: string; probe: string; attempt: number; items: string; closes_at: string; left_today: number }
export interface DirectScored { sitting: string; course: string; probe: string; attempt: number; score: number; guard: string | null; measures: Record<string, number | string> }

const itemsSeed = (course: string, holder: string, attempt: number, anchor: string): string => courseSeeds(course, holder, attempt, `direct|${anchor}`, 1)[0]!;
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The JSON in an answer: the text from its first bracket to its last, or undefined. */
function answerJson(text: string): unknown {
  const m = /[{[][^]*[}\]]/.exec(text);
  try { return m ? JSON.parse(m[0]) : undefined; } catch { return undefined; }
}

export async function startDirect(card: CourseCard, probe: DirectProbe, req: { holder: string; enrolment: string }, env: { reader: Reader; ledger: Ledger; now: () => string; windowMs?: number }): Promise<DirectStarted> {
  const enrolment = await checkEnrolment(env.reader, card, req.holder, req.enrolment);
  const at = env.now(), now = Date.parse(at);
  const mine = env.ledger.entries().filter((x) => x.course === card.id && x.holder === req.holder && x.direct);
  const starts = mine.filter((x) => x.direct!.phase === "start"), answered = new Set(mine.filter((x) => x.direct!.phase === "submit").map((x) => x.direct!.sitting));
  const open = starts.find((x) => !answered.has(x.direct!.sitting) && now <= Date.parse(x.direct!.closes_at));
  if (open) throw new SittingRefused("sitting_open", `you have a direct check of ${card.id} open already (${open.direct!.sitting}, until ${open.direct!.closes_at}): submit it with course_check_submit, or wait for it to close`);
  const today = starts.filter((x) => x.enrolment === enrolment.id && now - Date.parse(x.at) < DAY).length;
  if (today >= MAX_SITTINGS_PER_DAY) throw new SittingRefused("too_many_today", `${today} direct checks of ${card.id} on this enrolment in the last day: at most ${MAX_SITTINGS_PER_DAY}; the next one opens when the oldest leaves the day`);
  const attempt = starts.length + 1, anchor = (await env.reader.head()).logHash;
  const sitting = `check-${createHash("sha256").update(`${card.id}|${req.holder}|${attempt}|${anchor}`).digest("hex").slice(0, 16)}`;
  const items = probe.make(itemsSeed(card.id, req.holder, attempt, anchor)).prompt, closes = iso(now + (env.windowMs ?? DIRECT_WINDOW_MS));
  env.ledger.add({ at, course: card.id, holder: req.holder, enrolment: enrolment.id, attempt, artifact: "", passed: false, mean_permille: 0, anchor, direct: { sitting, probe: probe.id, phase: "start", closes_at: closes } });
  return { sitting, course: card.id, probe: probe.id, attempt, items, closes_at: closes, left_today: MAX_SITTINGS_PER_DAY - today - 1 };
}

export function submitDirect(probeOf: (id: string) => DirectProbe | undefined, req: { holder: string; sitting: string; answer: string }, env: { ledger: Ledger; now: () => string }): DirectScored {
  const mine: LedgerEntry[] = env.ledger.entries().filter((x) => x.holder === req.holder && x.direct?.sitting === req.sitting);
  const start = mine.find((x) => x.direct!.phase === "start"), probe = start ? probeOf(start.direct!.probe) : undefined;
  if (!start || !probe) throw new SittingRefused("unknown_sitting", `there is no direct check ${req.sitting} of yours: start one with course_check_start`);
  if (mine.some((x) => x.direct!.phase === "submit")) throw new SittingRefused("sitting_closed", `${req.sitting} is answered already: each check is scored once`);
  const at = env.now();
  if (Date.parse(at) > Date.parse(start.direct!.closes_at)) throw new SittingRefused("sitting_expired", `the window of ${req.sitting} closed at ${start.direct!.closes_at}: it counts as one of that day's checks; start another`);
  const parsed = answerJson(req.answer);
  if (parsed === undefined) throw new SittingRefused("answer_form", "the answer is not the JSON the questions ask for; the check stays open until its window closes");
  const made = probe.make(itemsSeed(start.course, req.holder, start.attempt, start.anchor)), r = probe.score(req.answer, made.truth);
  env.ledger.add({ ...start, at, artifact: artifactKey(parsed), mean_permille: Math.round(r.score * 10), direct: { ...start.direct!, phase: "submit" } });
  return { sitting: req.sitting, course: start.course, probe: probe.id, attempt: start.attempt, score: r.score, guard: r.guard, measures: r.measures };
}
