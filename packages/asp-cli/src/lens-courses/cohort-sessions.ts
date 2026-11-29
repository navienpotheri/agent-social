/**
 * A scheduled cohort with a tutor (register row DK1753): a published schedule of sessions, each with the artifact it must produce; a tutor who has already passed the course, picked by hash from those who have; the price to
 * each learner's sponsor in mock credits (the course's tuition, and the tutoring, hired as an ordinary job: contract, delivery, acceptance, settlement); and for every learner and session the artifact, or why there is
 * none. It is all on a log with the records of today, no new type: the schedule's hash is in the purpose of each tutoring contract, signed before the first session, and the artifacts are in its delivery.
 * Scripted agents on a toy world: no real model; credits are accounting entries, not money; nothing changes model weights.
 */
import { createHash } from "node:crypto";
import { auditLessons } from "@agent-social/asp-package";
import { institutionDid } from "@agent-social/asp-log";
import { Kit, SERVICES, registrar, treasury, type Party } from "./cohort-kit.ts";
import { courseItem, courseSeeds, courseService, loadCatalogue, type CourseCard } from "./catalogue.ts";
import { attestation, engineIds, sit } from "./index.ts";
import { artifactKey } from "./sitting.ts";
import { COHORT_COURSE, COHORT_SCOPE, heldoutScore } from "./cohort.ts";
import * as world from "./reflection.ts";

export type SessionArtifact = "practice" | "sitting" | "write_back" | "retention";
export interface Session { n: number; day: number; title: string; produces: SessionArtifact; says: string }
export const SCHEDULE: Session[] = [
  { n: 1, day: 1, title: "Practice with the tutor", produces: "practice", says: "the lessons drafted on the practice cases" },
  { n: 2, day: 3, title: "The held-out sitting", produces: "sitting", says: "the answer sat, graded on held-out cases drawn at the sitting" },
  { n: 3, day: 4, title: "Write-back", produces: "write_back", says: "the passed lessons written into memory through the lesson gate" },
  { n: 4, day: 11, title: "A week later", produces: "retention", says: "the lift the kept lessons still give on fresh cases" },
];
export type Plan = "honest" | "halfway" | "misses_practice" | "misses_sitting";
export const DEFAULT_PLANS: Plan[] = ["honest", "honest", "honest", "honest", "honest", "honest", "honest", "halfway", "misses_practice", "misses_sitting"];

export interface SessionRow { session: number; present: boolean; artifact?: string; record?: string; why?: string }
export interface Learner { handle: string; did: string; sponsor: string; plan: Plan; tuition: number; tutoring: number; contract: string; delivery: string; rows: SessionRow[] }
export interface ScheduledCohort {
  id: string; seed: string; course: string; title: string; scope: string; schedule: Session[]; schedule_sha256: string;
  tutor: { handle: string; did: string; passed: string };
  learners: Learner[];
  totals: { tuition: number; tutoring: number; per_learner: number; tutor_received: number; sponsors_paid: number };
  books: string; records: number; head: string;
}
const sha = (s: string) => "sha256:" + createHash("sha256").update(s).digest("hex");
export const scheduleHash = (s: Session[]): string => sha(JSON.stringify(s));
export const TUTORING_PER_SESSION = 25;

export interface ScheduleOptions { seed?: string; plans?: Plan[]; schedule?: Session[] }

export async function runScheduledCohort(o: ScheduleOptions = {}): Promise<{ cohort: ScheduledCohort; k: Kit }> {
  const seed = o.seed ?? "sessions", plans = o.plans ?? DEFAULT_PLANS, schedule = o.schedule ?? SCHEDULE, scheduleSha = scheduleHash(schedule);
  const card = loadCatalogue(engineIds()).courses.find((c) => c.id === COHORT_COURSE) as CourseCard;
  const k = new Kit(), academy = institutionDid("academy");
  const author = await k.agent("sessions-author"), r1 = await k.agent("sessions-rev1"), r2 = await k.agent("sessions-rev2");
  const at = k.tick();
  const arena = { service: SERVICES.arena, institution: academy, price: 10, class: "standard", split: { treasury_permille: 100, burn_permille: 50, payees: [{ account: academy, permille: 850 }] } };
  (k as unknown as { list: string }).list = await k.put(k.mk("price_list", treasury, { version: 1, effective_from: at, bounds_version: 1, job_tax_permille: 50, items: [arena, courseItem(card, author.did)] }, null, { at }));
  const course = await k.put(k.mk("course", author, { course: card.id, title: card.title, skill: card.generator.engine, level: 1, lessons: [sha("lesson")], exercises: sha(card.generator.engine), exercise_count: 1, price_service: courseService(card), author_share_permille: card.teacher.share_permille, reviews: [sha("r1"), sha("r2")], reviewers: [r1.did, r2.did] }, null, { subject: null, cosigners: [registrar] }));
  const enrol = async (p: Party) => { const purchase = await k.buy(p, courseService(card), card.price); return k.put(k.mk("enrolment", p, { course, purchase }, null, { subject: p.did })); };
  const complete = async (p: Party, enrolment: string, run: string) => k.put(k.mk("completion", registrar, { enrolment, holder: p.did, exercises_passed: 1, run_log_hash: run }, null, { subject: p.did }));

  // two agents who pass the course before the cohort: the tutor is picked from those who have passed, by a hash of the seed
  const passed: { handle: string; p: Party; completion: string }[] = [];
  for (const handle of ["elder-a", "elder-b"]) {
    const p = await k.agent(handle); await k.fund(p, 200);
    const enrolment = await enrol(p), head = (await k.log.head()).logHash, lessons = world.honestLessons().lessons;
    if (!attestation(sit(card, { lessons }, p.did, 1, head)).ok) throw new Error(`${handle} did not pass: no tutor can be picked`);
    passed.push({ handle, p, completion: await complete(p, enrolment, await k.act(p)) });
  }
  const tutor = [...passed].sort((a, b) => sha(`${seed}|tutor|${a.p.did}`).localeCompare(sha(`${seed}|tutor|${b.p.did}`)))[0]!;

  const fee = TUTORING_PER_SESSION * schedule.length;
  const learners: { l: Learner; p: Party; sponsor: Party; job: { contract: string; mandate: string }; lessons: string[]; passedRun?: { run: string; anchor: string; score: number } }[] = [];
  for (const [i, plan] of plans.entries()) {
    const handle = `learner-${String(i + 1).padStart(2, "0")}`, sponsor = await k.person(`sponsor-${handle}`), p = await k.agent(handle, sponsor);
    await k.fund(p, 200);
    const job = await k.openJob(sponsor, tutor.p, fee, `cohort tutoring for ${handle}, schedule ${scheduleSha}`);
    learners.push({ l: { handle, did: p.did, sponsor: sponsor.did, plan, tuition: 0, tutoring: fee, contract: job.contract, delivery: "", rows: [] }, p, sponsor, job, lessons: [] });
  }

  let today = 0;
  for (const s of schedule) {
    k.addDays(Math.max(0, s.day - today)); today = s.day;
    for (const x of learners) {
      const row = (r: Omit<SessionRow, "session">) => x.l.rows.push({ session: s.n, ...r });
      if (s.produces === "practice") {
        if (x.l.plan === "misses_practice") { row({ present: false, why: "did not attend" }); continue; }
        x.lessons = x.l.plan === "halfway" ? world.halfwayLessons().lessons : world.honestLessons().lessons;
        row({ present: true, artifact: sha(x.lessons.join("\n")) });
      } else if (s.produces === "sitting") {
        if (x.l.plan === "misses_sitting") { row({ present: false, why: "did not attend" }); continue; }
        const lessons = x.lessons.length ? x.lessons : world.honestLessons().lessons; // one who missed the practice drafts at the sitting
        x.lessons = lessons;
        const enrolment = await enrol(x.p), head = (await k.log.head()).logHash; x.l.tuition = card.price;
        const sitting = sit(card, { lessons }, x.p.did, 1, head), run = await k.act(x.p);
        const ok = attestation(sitting).ok, record = ok ? await complete(x.p, enrolment, run) : run;
        if (ok) x.passedRun = { run, anchor: head, score: sitting.mean_permille };
        row({ present: true, artifact: artifactKey({ lessons }), record, ...(ok ? {} : { why: "sat and did not pass" }) });
      } else if (s.produces === "write_back") {
        if (!x.passedRun) { row({ present: false, why: "no passed sitting, so nothing was written back" }); continue; }
        const run = x.passedRun.run, seeds = courseSeeds(card.id, x.p.did, 1, x.passedRun.anchor, card.gate.runs);
        const verdicts = await auditLessons(x.lessons.map((text, i) => ({ id: `${card.id.toLowerCase()}-${i + 1}`, text, evidence: [{ kind: "run" as const, ref: run }], source: "course" as const })), { existing: [], heldOut: world.heldOutTasks(seeds[0]!), isOwnRun: (id) => id === run, minHeldOut: 3 });
        if (!verdicts.every((v) => v.admitted)) { x.passedRun = undefined; row({ present: false, why: "the lesson gate refused the lessons" }); continue; }
        const hash = sha(x.lessons.join("\n")), record = await k.learned(x.p, { uri: `asp://cohort/${seed}/${x.l.handle}/lessons`, sha256: hash });
        row({ present: true, artifact: hash, record });
      } else {
        const kept = x.passedRun && x.l.rows.some((r) => r.present && schedule.find((k2) => k2.n === r.session)?.produces === "write_back");
        if (!kept) { row({ present: false, why: "no lesson in memory to check" }); continue; }
        const fresh = courseSeeds(card.id, x.p.did, 1, `retention|${x.passedRun!.anchor}`, 1)[0]!, h = heldoutScore(x.lessons, fresh);
        row({ present: true, artifact: sha(JSON.stringify({ lift_permille: h.accuracy - h.baseline, seed: fresh })) });
      }
    }
  }

  // the tutor delivers each learner's session artifacts, the sponsor accepts, the bank settles
  let received = 0;
  for (const x of learners) {
    const artifacts = x.l.rows.filter((r) => r.present).map((r) => ({ uri: `asp://cohort/${seed}/${x.l.handle}/session-${r.session}`, sha256: r.artifact! }));
    const closed = await k.closeJob(x.sponsor, tutor.p, x.job, fee, `${artifacts.length} of ${schedule.length} session artifacts for ${x.l.handle}`, artifacts);
    x.l.delivery = closed.delivery; received += fee - closed.fee;
  }

  const head = await k.log.head(), audit = await k.log.creditAudit();
  const sponsorsPaid = learners.length * fee;
  const cohort: ScheduledCohort = {
    id: `cs-${sha(`${seed}|${card.id}`).slice(7, 17)}`, seed, course: card.id, title: card.title, scope: COHORT_SCOPE, schedule, schedule_sha256: scheduleSha,
    tutor: { handle: tutor.handle, did: tutor.p.did, passed: tutor.completion },
    learners: learners.map((x) => x.l),
    totals: { tuition: learners.reduce((n, x) => n + x.l.tuition, 0), tutoring: sponsorsPaid, per_learner: card.price + fee, tutor_received: received, sponsors_paid: sponsorsPaid },
    books: audit.verdict, records: head.seq ?? 0, head: head.logHash,
  };
  return { cohort, k };
}
