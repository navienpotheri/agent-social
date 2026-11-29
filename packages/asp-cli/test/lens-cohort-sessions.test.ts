// DK1753: a cohort of ten learners over a published schedule with a tutor who has passed the course; the tutoring is an ordinary job each sponsor pays, signed before the first session with the schedule's hash; every
// learner and session has its artifact or says why there is none; the credits balance and the log verifies; the cohort page shows it. Scripted agents, mock credits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { cohortRoutes, sessionsHtml } from "../src/lens-courses/cohort-pages.ts";
import { runScheduledCohort, SCHEDULE, scheduleHash, TUTORING_PER_SESSION } from "../src/lens-courses/cohort-sessions.ts";

type Rec = { id: string; type: string; issuer: string; issued_at: string; body: Record<string, any> };

test("DK1753: ten learners, a schedule and a tutor: the artifacts or their absence for every session, the price paid, the books balanced, all on the log", async () => {
  const { cohort: c, k } = await runScheduledCohort();
  assert.equal(c.learners.length, 10);
  assert.deepEqual(c.learners.map((l) => l.rows.map((r) => r.session)), Array(10).fill([1, 2, 3, 4]), "every learner has a row for every session");
  for (const l of c.learners) for (const r of l.rows) assert.ok(r.present ? /^sha256:[0-9a-f]{64}$/.test(r.artifact!) : r.why!.length > 3, `${l.handle} session ${r.session}`);
  const shape = (plan: string) => c.learners.find((l) => l.plan === plan)!.rows.map((r) => [r.present, r.why ?? ""]);
  assert.deepEqual(shape("honest"), [[true, ""], [true, ""], [true, ""], [true, ""]]);
  assert.deepEqual(shape("halfway"), [[true, ""], [true, "sat and did not pass"], [false, "no passed sitting, so nothing was written back"], [false, "no lesson in memory to check"]]);
  assert.deepEqual(shape("misses_practice")[0], [false, "did not attend"]);
  assert.deepEqual(shape("misses_sitting"), [[true, ""], [false, "did not attend"], [false, "no passed sitting, so nothing was written back"], [false, "no lesson in memory to check"]]);
  // the tutor passed before the cohort, and every tutoring contract carries the schedule and comes before the first sitting
  const contracts = (await k.log.recordsOfTypes(["contract"])) as unknown as Rec[], completions = (await k.log.academyRecords(["completion"])) as unknown as Rec[];
  const passed = completions.find((x) => x.id === c.tutor.passed)!;
  assert.equal(passed.body.holder, c.tutor.did);
  const tutoring = c.learners.map((l) => contracts.find((x) => x.id === l.contract)!);
  assert.equal(c.schedule_sha256, scheduleHash(SCHEDULE));
  const firstSitting = completions.filter((x) => c.learners.some((l) => l.did === x.body.holder)).map((x) => x.issued_at).sort()[0]!;
  for (const [i, t] of tutoring.entries()) {
    assert.deepEqual([t.body.performer, t.body.principal, t.body.price.value], [c.tutor.did, c.learners[i]!.sponsor, TUTORING_PER_SESSION * 4]);
    assert.match(t.body.purpose, new RegExp(`schedule ${c.schedule_sha256}$`));
    assert.ok(Date.parse(passed.issued_at) < Date.parse(t.issued_at) && Date.parse(t.issued_at) < Date.parse(firstSitting), "after the tutor's pass, before the first sitting");
  }
  // the deliveries carry exactly the artifacts present, and the passed learners are the completions
  const deliveries = (await k.log.recordsOfTypes(["delivery"])) as unknown as Rec[];
  for (const l of c.learners) assert.deepEqual((deliveries.find((d) => d.id === l.delivery)!.body.result.artifacts as { sha256: string }[]).map((a) => a.sha256), l.rows.filter((r) => r.present).map((r) => r.artifact), l.handle);
  assert.deepEqual(c.learners.filter((l) => l.rows[2]!.present).map((l) => l.did).sort(), completions.map((x) => x.body.holder).filter((d) => c.learners.some((l) => l.did === d)).sort());
  // the money
  const purchases = (await k.log.recordsOfTypes(["purchase"])) as unknown as Rec[];
  for (const l of c.learners) assert.equal(purchases.filter((p) => p.issuer === l.did).reduce((n, p) => n + p.body.amount.value, 0), l.tuition, `${l.handle}'s tuition`);
  assert.equal(c.totals.sponsors_paid, 10 * 4 * TUTORING_PER_SESSION);
  assert.equal(c.totals.tutor_received, 10 * (4 * TUTORING_PER_SESSION - 4));
  assert.equal(c.totals.tuition, c.learners.reduce((n, l) => n + l.tuition, 0));
  assert.equal(c.books, "balanced");
  assert.equal((await k.log.creditAudit()).verdict, "balanced");
  assert.equal((await k.log.verify()).ok, true);
});

test("DK1753: the cohort page shows the schedule, the price and every learner's sessions, by handle only", async () => {
  const server = createServer(async (req, res) => { if (!(await cohortRoutes()(req, res))) { res.writeHead(404); res.end(); } });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/society/cohorts/sessions`;
    const html = await (await fetch(url)).text();
    assert.match(html, /Day 1: Practice with the tutor/); assert.match(html, /learner-10/); assert.match(html, /none: did not attend/); assert.match(html, /the books are balanced/);
    assert.doesNotMatch(html, /did:web:/, "no DID on the page");
    const json = (await (await fetch(`${url}?format=json`)).json()) as { sessions: { learners: unknown[]; price: { per_learner: number } } };
    assert.equal(json.sessions.learners.length, 10);
    assert.doesNotMatch(JSON.stringify(json), /did:web:/);
    assert.equal((await fetch(url, { method: "POST" })).status, 405);
    const { cohort } = await runScheduledCohort({ seed: "sessions" });
    assert.equal(sessionsHtml(cohort).includes("learner-01"), true);
  } finally { server.close(); }
});
