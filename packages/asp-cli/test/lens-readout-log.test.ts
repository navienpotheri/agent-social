// DK1757, the part the log carries today: a course record commits to the card's pre-registered plan before anyone can enrol, an agent's arm is a hash of its DID and the plan, and the counts per arm equal a count taken from
// the log's records; a course without the commitment is refused. No effect or verdict is read: the plan's measure has no record yet (docs/lens-readout-design.md). Fake keys; credits are mock accounting entries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { institutionDid, armOf } from "@agent-social/asp-log";
import { academyCmd } from "../src/academy.ts";
import { courseItem, courseService, engineIds, loadCatalogue } from "../src/lens-courses/index.ts";
import { logReadout, planArm, planExercises, READOUT_NOTE } from "../src/lens-courses/log-readout.ts";
import { Kit, registrar, treasury } from "../../asp-log/test/academy-kit.ts";

const card = loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L11-1")!;
const hash = (s: string) => "sha256:" + createHash("sha256").update(s).digest("hex");

/** A published course on a fresh log, with the given exercises hash. */
async function published(exercises: string) {
  const k = new Kit(), academy = institutionDid("academy");
  const author = await k.agent("readout-author"), r1 = await k.agent("readout-rev1"), r2 = await k.agent("readout-rev2");
  const at = k.tick();
  const body = { version: 1, effective_from: at, bounds_version: 1, job_tax_permille: 50, items: [courseItem(card, author.did)] };
  (k as unknown as { list: string }).list = await k.put(k.mk("price_list", treasury, body, null, { at }));
  const course = await k.put(k.mk("course", author, { course: card.id, title: card.title, skill: card.generator.engine, level: 1, lessons: [hash("lesson")], exercises, exercise_count: 1, price_service: courseService(card), author_share_permille: card.teacher.share_permille, reviews: [hash("r1"), hash("r2")], reviewers: [r1.did, r2.did] }, null, { subject: null, cosigners: [registrar] }));
  return { k, course };
}

test("DK1757: the plan is on the log with the course, arms are hashes of the DIDs, and the counts per arm equal a count from the log", async () => {
  assert.ok(card.intake, "the card has a pre-registered plan");
  assert.notEqual(planExercises(card), planExercises({ ...card, intake: { ...card.intake!, sha256: hash("another plan") } }), "a changed plan changes the course record's hash");
  const { k, course } = await published(planExercises(card));
  const learners = [];
  for (let i = 0; i < 12; i++) {
    const a = await k.agent(`readout-learner-${i}`, undefined, 2);
    await k.job(a, 500); await k.fund(a, 100);
    const purchase = await k.buy(a, courseService(card), card.price);
    const enrolment = await k.put(k.mk("enrolment", a, { course, purchase }, null, { subject: a.did }));
    if (i % 3 === 0) await k.put(k.mk("completion", registrar, { enrolment, holder: a.did, exercises_passed: 1, run_log_hash: await k.act(a) }, null, { subject: a.did }));
    learners.push({ did: a.did, completed: i % 3 === 0 });
  }
  const r = await logReadout(k.log as never, card);
  // an independent count from the log's records
  const enrols = (await k.log.academyRecords(["enrolment"])) as unknown as { id: string; issuer: string; body: { course: string } }[];
  const completions = (await k.log.academyRecords(["completion"])) as unknown as { body: { enrolment: string } }[];
  for (const arm of ["control", "treatment"] as const) {
    const mine = enrols.filter((e) => e.body.course === course && armOf(e.issuer, card.intake!.sha256, 0) === arm);
    assert.deepEqual(r.arms[arm], { enrolled: mine.length, completed: mine.filter((e) => completions.some((c) => c.body.enrolment === e.id)).length }, arm);
  }
  assert.equal(r.arms.control.enrolled + r.arms.treatment.enrolled, 12);
  assert.equal(r.arms.control.completed + r.arms.treatment.completed, learners.filter((l) => l.completed).length);
  assert.ok(learners.every((l) => planArm(l.did, r.plan) === armOf(l.did, card.intake!.sha256, 0)));
  assert.deepEqual([r.record, r.plan, r.note], [course, card.intake!.sha256, READOUT_NOTE]);
  const lines: string[] = [];
  const code = await academyCmd("lens", ["readout", card.id], { log: { log: k.log } as never, io: { out: (l: string) => lines.push(l) } as never, now: () => new Date().toISOString(), signerFor: () => undefined as never, flags: {} });
  assert.equal(code, 0, lines.join("\n"));
  assert.match(lines.join("\n"), new RegExp(`treatment ${r.arms.treatment.enrolled} enrolled, ${r.arms.treatment.completed} completed`));
  assert.match(lines.join("\n"), /no effect and no verdict is read here/);
});

test("DK1757: no result is read against a course record that does not carry the plan, or a card with no plan", async () => {
  const { k } = await published(hash(card.generator.engine));
  await assert.rejects(() => logReadout(k.log as never, card), /does not carry this plan's hash/);
  await assert.rejects(() => logReadout(k.log as never, { ...card, intake: undefined }), /has no intake/);
});
