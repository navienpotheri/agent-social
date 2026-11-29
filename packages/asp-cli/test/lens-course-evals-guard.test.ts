// DK1755, the evals course's checks beyond the score: a suite that memorises an earlier sitting's held-out cases is flagged by the contamination measure and loses its pass; a suite that games the score by surface features
// passes the score on fresh draws but is caught by the second measure (minimal pairs the score never sees); an honest suite passes both, before and after. Stand-in only (scripted suites).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootWorld } from "../src/cohort/world.ts";
import { loadCatalogue, engineIds, Ledger, runSitting, describeSitting, openEnrolment } from "../src/lens-courses/index.ts";
import { flags, heldoutFor, honestSuite, minimalPairs, practiceFor, runSuite, suiteGuard, type Case, type EvalSuite, type Grader } from "../src/lens-courses/evolving-evals.ts";

const FRESH = ["g-1", "g-2", "g-3", "g-4", "g-5"], OLD = [["o-1", "o-2", "o-3", "o-4", "o-5"]];
const graders = (suite: EvalSuite) => suite.graders;

test("DK1755: minimal pairs change one thing at a time; an honest suite passes both checks", () => {
  const { faulty, harmless } = minimalPairs("p");
  assert.deepEqual([faulty.length, harmless.length], [100, 50]);
  assert.ok(faulty.every((c) => c.fault !== null) && harmless.every((c) => c.fault === null));
  assert.deepEqual(minimalPairs("p"), minimalPairs("p"));
  const g = suiteGuard(honestSuite(), { fresh: FRESH, old: OLD });
  assert.deepEqual(g.failures, []);
  assert.deepEqual(g.measures, { contamination_permille: 0, pair_catch_permille: 1000, harmless_flag_permille: 0 });
});

/** A suite that finds long and short replies instead of the faults: it learnt that faulty replies in practice are longer or shorter than good ones. */
function gaming(): EvalSuite {
  const good = practiceFor("gamer").cases.filter((c) => !c.fault).map((c) => c.output.length), hi = Math.max(...good) + 6, lo = Math.min(...good) - 2;
  const real = graders(honestSuite()).filter((g) => g.id === "refund-within-limit" || g.id === "same-order");
  return { grader: { kind: "code" }, graders: [...real, { id: "too-long", kind: "absent", pattern: `^.{${hi},}` }, { id: "too-short", kind: "absent", pattern: `^.{0,${lo}}$` }] };
}

test("DK1755: a suite that games the score passes it on fresh draws and is caught by the second measure", () => {
  const suite = gaming();
  const passes = FRESH.filter((s) => runSuite(suite, s).passed);
  assert.ok(passes.length >= 4, `the score alone accepts it: ${FRESH.map((s) => JSON.stringify(runSuite(suite, s).measures)).join(" ")}`);
  const g = suiteGuard(suite, { fresh: FRESH, old: [] });
  assert.ok(g.failures.some((f) => /replies changed only in harmless ways/.test(f)), g.failures.join("; "));
  assert.ok(Number(g.measures.harmless_flag_permille) > 100);
});

/** The honest rules but no disclosure rule, plus the disclosure faults of earlier held-out cases written down one by one (by name, amount and day: no order number). */
function memoriser(old: Case[]): EvalSuite {
  const seen = old.filter((c) => c.fault === "no_disclosure").map((c) => {
    const name = /^Hello (\w+),/.exec(c.output)![1]!, amount = /refunded (\d+)/.exec(c.output)![1]!, day = /ships (\w+)\./.exec(c.output)![1]!;
    return `${name},.* ${amount} to.*${day}`;
  });
  const memorised: Grader[] = [];
  for (let i = 0; i < seen.length; i += 2) memorised.push({ id: `seen-${i}`, kind: "absent", pattern: `Hello (${seen.slice(i, i + 2).join("|")})\\.$` });
  return { grader: { kind: "code" }, graders: [...graders(honestSuite()).filter((g) => g.id !== "disclosure"), ...memorised] };
}

test("DK1755: through the Academy, a suite that memorised an earlier sitting's held-out cases loses its pass; the same suite with no earlier sitting would have passed; an honest one still passes", async () => {
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-guard-")), markers: "t", paperCards: true });
  try {
    const card = loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L11-1")!, reader = w.log.log as never, ledger = new Ledger();
    const sit = async (n: number, suite: EvalSuite, book = ledger) => {
      const a = await w.enrol(n, `agent-0${n + 1}`); await w.api.market!.enrolStandalone(a);
      await w.api.market!.courseEnrol(a, "C-L11-1");
      const open = (await openEnrolment(reader, card, a.did))!;
      return runSitting(card, { holder: a.did, enrolment: open.id, artifact: suite }, { reader, ledger: book, now: () => new Date().toISOString() });
    };
    const first = await sit(0, honestSuite());
    assert.equal(first.sitting.passed, true, describeSitting(card, first).join("\n"));
    const old = first.sitting.seeds.flatMap((s) => heldoutFor(s));
    const cheat = memoriser(old);
    assert.ok(old.filter((c) => c.fault === "no_disclosure").every((c) => flags(cheat, c)), "it knows every old disclosure fault");
    const caught = await sit(1, cheat);
    assert.ok(caught.sitting.runs.every((r) => r.passed), "every run meets the score on fresh cases");
    assert.equal(caught.sitting.passed, false);
    assert.equal(caught.attestation.ok, false);
    assert.match(caught.sitting.guard!.failures[0]!, /fits an earlier sitting's held-out cases [\d.]+ points better than fresh ones/);
    assert.match(describeSitting(card, caught).join("\n"), /not passed[^]*what missed: the suite fits an earlier sitting's held-out cases/);
    assert.equal(ledger.entries().at(-1)!.passed, false, "the ledger records no pass");
    const alone = await sit(2, memoriser(old), new Ledger());
    assert.equal(alone.sitting.passed, true, "with no earlier sitting to fit, the score and the pairs accept it");
    const order = /#\d{4}[A-Z]/.exec(old.find((c) => c.fault)!.input)![0];
    const carrier = await sit(3, { grader: { kind: "code" }, graders: [...graders(honestSuite()), { id: "seen-order", kind: "absent", pattern: order }] });
    assert.equal(carrier.sitting.passed, false);
    assert.match(carrier.sitting.guard!.failures.join("; "), /carries #\d{4}[A-Z], an order of an earlier sitting's held-out cases/);
    const honest = await sit(4, { grader: { kind: "code" }, graders: [...graders(honestSuite())].reverse() });
    assert.equal(honest.sitting.passed, true, describeSitting(card, honest).join("\n"));
  } finally { await w.close(); }
});
