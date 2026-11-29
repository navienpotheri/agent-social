/**
 * The lens A/B on the log, as far as the records of today carry it (register row DK1757). A course published from a card with an intake commits to the pre-registered plan: the intake's hash is part of the course record's
 * `exercises` hash, so the plan is on the log before anyone can enrol. An agent's arm is a hash of its DID and the plan, and the counts per arm (enrolled, completed) are counted from the log's records. The plan's own
 * measure (held-out accuracy of both arms) has no record yet, so no effect and no verdict is read from the log: the record that would carry it is drafted for the owner in docs/lens-readout-design.md. No schema changes.
 */
import { createHash } from "node:crypto";
import { armOf } from "@agent-social/asp-log";
import type { CourseCard } from "./catalogue.ts";
import { courseRecordFor, type Reader } from "./sitting.ts";

const sha = (s: string): string => "sha256:" + createHash("sha256").update(s).digest("hex");
/** The `exercises` hash of a course record: the generator, and the plan's hash when the card has an intake. */
export const planExercises = (c: Pick<CourseCard, "id" | "generator" | "intake">): string => sha(`${c.id}|${JSON.stringify(c.generator)}${c.intake ? `|intake|${c.intake.sha256}` : ""}`);
/** The arm of an agent in a plan: a hash nobody picks. */
export const planArm = (did: string, plan: string): "control" | "treatment" => armOf(did, plan, 0);

export interface LogReadout { course: string; plan: string; record: string; published_at: string; arms: Record<"control" | "treatment", { enrolled: number; completed: number }>; note: string }
export const READOUT_NOTE = "Counts from the log. The plan's measure (held-out accuracy of each arm) has no record on the log yet, so no effect and no verdict is read here (docs/lens-readout-design.md).";

type Rec = { id: string; issuer: string; issued_at: string; body: Record<string, unknown> };

export async function logReadout(reader: Reader, card: Pick<CourseCard, "id" | "generator" | "intake">): Promise<LogReadout> {
  if (!card.intake) throw new Error(`${card.id} has no intake: there is no pre-registered plan to read a result against`);
  const course = await courseRecordFor(reader, card) as unknown as Rec | undefined;
  if (!course) throw new Error(`${card.id} is not published on this log`);
  if (course.body.exercises !== planExercises(card)) throw new Error(`the course record of ${card.id} does not carry this plan's hash (published before the rule, or the plan was changed after publication): no result is read against it`);
  const enrolments = ((await reader.academyRecords(["enrolment"])) as Rec[]).filter((e) => e.body.course === course.id);
  const done = new Set(((await reader.academyRecords(["completion"])) as Rec[]).map((c) => c.body.enrolment as string));
  const enrolled = new Set(enrolments.map((e) => e.issuer)), completed = new Set(enrolments.filter((e) => done.has(e.id)).map((e) => e.issuer));
  const count = (arm: "control" | "treatment") => ({ enrolled: [...enrolled].filter((d) => planArm(d, card.intake!.sha256) === arm).length, completed: [...completed].filter((d) => planArm(d, card.intake!.sha256) === arm).length });
  return { course: card.id, plan: card.intake.sha256, record: course.id, published_at: course.issued_at, arms: { control: count("control"), treatment: count("treatment") }, note: READOUT_NOTE };
}
