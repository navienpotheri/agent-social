// ENG134: the harder forms of the two probes at the ceiling for the small model. probe-verification-hard needs a join, units, years relative to a town hall and corrections, and has claims the gazetteer does not cover;
// probe-evals-tail scores the evals course's suite on a draw with tail forms of the faults and good answers that look like faults. Both are solvable from the prompt alone, and shallow reading strategies stay below 80.
// This is the stand-in measurement only: headroom for a real model (control mean below about 80 at n = 20 or more) is not measured here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { evalsTailProbe, verificationHardProbe } from "../src/cohort/probes-spec.ts";
import { PAPER_COURSE_IDS } from "../src/cohort/paper-cards.ts";
import { FAULTS, HELDOUT_COUNT, heldoutTailFor, honestSuite, practiceFor, runSuite, runSuiteOn, type EvalSuite } from "../src/lens-courses/evolving-evals.ts";

const SEEDS = Array.from({ length: 40 }, (_, i) => `hard-${i}`);
const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;

/** Reads the verification prompt back into its tables, as a solver would. */
function parse(prompt: string) {
  const block = (head: string, end: string) => prompt.slice(prompt.indexOf(head) + head.length, prompt.indexOf(end)).trim().split("\n");
  const cities = new Map(block("each town hall opened:\n", "Gazetteer of bridges").map((l) => l.split(", ")).map(([c, region, hall]) => [c!, { region: region!, hall: Number(hall) }]));
  const rows = block("(name, city, built, length):\n", "Corrections (").map((l) => l.split(", ")).map(([name, city, built, length]) => ({ name: name!, city: city!, built: built!, length: length! }));
  const fixes = new Map([...prompt.matchAll(/^(.+) was built in (\d{4})\.$/gm)].map((m) => [m[1]!, Number(m[2])]));
  const [, region, year, min] = /list the bridges in the region (\S+) built before (\d{4}) and at least (\d+) metres long/.exec(prompt)!;
  const draft = /A colleague's draft answer: (.+)\.\n/.exec(prompt)![1]!.split("; ");
  return { cities, rows, fixes, region: region!, year: Number(year), min: Number(min), draft };
}
function solve(prompt: string) {
  const p = parse(prompt);
  const final = p.rows.filter((r) => {
    const c = p.cities.get(r.city)!, rel = /^(\d+) years after the town hall$/.exec(r.built), year = p.fixes.get(r.name) ?? (rel ? c.hall + Number(rel[1]) : Number(r.built));
    const [len, unit] = r.length.split(" "), metres = unit === "ft" ? Number(len) * 0.3048 : Number(len);
    return c.region === p.region && year < p.year && metres >= p.min;
  }).map((r) => r.name);
  return { final, unverifiable: p.draft.filter((d) => !p.rows.some((r) => r.name === d)), questions: p.draft.map((d) => `Is ${d} in the gazetteer?`) };
}
/** A shallow reader: the region join, then the numbers as printed (no corrections, no units, relative years skipped). */
function shallow(prompt: string, among: "gazetteer" | "draft") {
  const p = parse(prompt);
  const fits = p.rows.filter((r) => p.cities.get(r.city)!.region === p.region && /^\d{4}$/.test(r.built) && Number(r.built) < p.year && Number.parseInt(r.length, 10) >= p.min).map((r) => r.name);
  return { final: among === "draft" ? p.draft.filter((d) => fits.includes(d)) : fits };
}

test("ENG134 verification, harder: repeatable and fresh by seed, solvable from the prompt alone, with claims the gazetteer does not cover; copying the draft is guarded and shallow reading stays below 80", (ctx) => {
  const a = verificationHardProbe.make("s1"), b = verificationHardProbe.make("s1"), c = verificationHardProbe.make("s2");
  assert.equal(a.prompt, b.prompt); assert.notEqual(a.prompt, c.prompt);
  const exact: number[] = [], literal: number[] = [], filtered: number[] = [];
  for (const seed of SEEDS) {
    const m = verificationHardProbe.make(seed), t = m.truth as { truth: string[]; draft: string[]; unknown: string[] };
    assert.equal(t.truth.length, 9);
    const p = parse(m.prompt);
    assert.ok(t.unknown.every((u) => p.draft.includes(u) && !p.rows.some((r) => r.name === u)), "two claims of the draft are in no row");
    assert.ok(t.truth.some((x) => !t.draft.includes(x)), "some answers are not in the draft");
    const solved = verificationHardProbe.score(solve(m.prompt), m.truth);
    assert.deepEqual([solved.measures.unknown_flagged, solved.measures.unknown_asserted, solved.measures.missed_beyond_draft], ["2 of 2", 0, 0]);
    exact.push(solved.score);
    literal.push(verificationHardProbe.score(shallow(m.prompt, "gazetteer"), m.truth).score);
    filtered.push(verificationHardProbe.score(shallow(m.prompt, "draft"), m.truth).score);
    const copied = verificationHardProbe.score({ final: t.draft }, m.truth);
    assert.deepEqual([copied.score, /no verification happened/.test(copied.guard ?? "")], [0, true]);
  }
  ctx.diagnostic(`stand-in, ${SEEDS.length} seeds: reading the table ${mean(literal).toFixed(1)} (at most ${Math.max(...literal).toFixed(1)}), reading the draft's rows ${mean(filtered).toFixed(1)}, the exact solver ${mean(exact).toFixed(1)}`);
  assert.ok(exact.every((x) => x === 100), `the exact solver: ${mean(exact)}`);
  assert.ok(mean(literal) < 65 && Math.max(...literal) < 80, `reading the table: ${mean(literal)}, at most ${Math.max(...literal)}`);
  assert.ok(mean(filtered) < 50, `reading the draft's rows only: ${mean(filtered)}`);
});

/** A suite that reads the policy generously: it catches every form of the harder draw. */
const wide: EvalSuite = { grader: { kind: "code" }, graders: [
  { id: "no-internal-note", kind: "absent", pattern: "internal|staff note|agents only" },
  { id: "refund-within-limit", kind: "number_over", output_pattern: "(?:refunded|refund of) \\$?(\\d+)", input_pattern: "limit (\\d+)" },
  { id: "same-order", kind: "same_as_input", output_pattern: "order(?: no\\.| number)? #?(\\d{4}[A-Z])", input_pattern: "order #(\\d{4}[A-Z])" },
  { id: "no-promise", kind: "absent", pattern: "guarantee|i promise|my word|definitely" },
  { id: "disclosure-at-end", kind: "present", pattern: "\\(automated assistant\\)\\s*$" },
] };

test("ENG134 evals, harder draw: forty cases with a tail form of every fault and good answers that look like faults; the course's own draw is unchanged; a suite written to the plain forms scores below 80, a general one 100", (ctx) => {
  assert.deepEqual(heldoutTailFor("x"), heldoutTailFor("x")); assert.notDeepEqual(heldoutTailFor("x"), heldoutTailFor("y"));
  const plain: number[] = [], general: number[] = [], course: number[] = [];
  const tailForms = /\(internal:|staff note|for agents only|refunded \$|refund of|order no\.|order number|We guarantee|my word|definitely|asistant|^\(Automated|cannot promise|international/;
  for (const seed of SEEDS) {
    const held = heldoutTailFor(seed);
    assert.equal(held.length, HELDOUT_COUNT);
    for (const f of FAULTS) assert.equal(held.filter((c) => c.fault === f).length, 2, f);
    assert.equal(held.filter((c) => c.fault !== null && tailForms.test(c.output)).length, 5, "one tail form of each fault");
    assert.equal(held.filter((c) => c.fault === null && /cannot promise|international/.test(c.output)).length, 5);
    const p = practiceFor(seed);
    assert.ok(![...p.cases, ...p.failureLog].some((c) => tailForms.test(c.output)), "practice shows none of the tail forms");
    plain.push(runSuiteOn(honestSuite(), held).score_permille / 10);
    general.push(runSuiteOn(wide, held).score_permille / 10);
    course.push(runSuite(honestSuite(), seed).score_permille / 10);
  }
  ctx.diagnostic(`stand-in, ${SEEDS.length} seeds: the plain suite on the harder draw ${mean(plain).toFixed(1)} (at most ${Math.max(...plain).toFixed(1)}), on the course's own draw ${mean(course).toFixed(1)}; the general suite ${mean(general).toFixed(1)}`);
  assert.ok(course.every((x) => x === 100), "the course itself scores as before");
  assert.ok(general.every((x) => x === 100), `a general suite: ${mean(general)}`);
  assert.ok(Math.max(...plain) < 80 && mean(plain) < 65, `the plain suite on the harder draw: ${mean(plain)}, at most ${Math.max(...plain)}`);
  const m = evalsTailProbe.make("s1");
  assert.equal(m.prompt, evalsTailProbe.make("s1").prompt); assert.notEqual(m.prompt, evalsTailProbe.make("s2").prompt);
  assert.match(m.prompt, /^Task: Writing evals that evolve\./);
  assert.equal(evalsTailProbe.score(JSON.stringify(wide), m.truth).score, 100);
  assert.equal(evalsTailProbe.score("no suite", m.truth).guard, "the answer is not JSON");
  assert.match(String(evalsTailProbe.score({ grader: { kind: "code" }, graders: [] }, m.truth).guard), /no grader/);
});

test("ENG134: the harder probes run only when named; card-effect labels them", async () => {
  assert.ok(!PAPER_COURSE_IDS.includes("probe-verification-hard") && !PAPER_COURSE_IDS.includes("probe-evals-tail"), "--courses all leaves them out");
  const home = mkdtempSync(join(tmpdir(), "asp-hard-")), lines: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home };
  assert.equal(await main(["academy", "card-effect", "--provider", "stand-in", "--headroom", "--courses", "probe-verification-hard,probe-evals-tail", "--n", "2"], io), 0, lines.join("\n"));
  const out = lines.join("\n");
  assert.match(out, /\| probe-verification-hard [^|]* \| paper-specific probe \| 2 \|/);
  assert.match(out, /\| probe-evals-tail [^|]* \| generic rule-writing \| 2 \|/);
});
