// DK1752 (the rest): a course engine written from the template draws practice and held-out cases from separate seed streams and cannot let one into the other; its card lints clean and a seeded leak fails; and the lint of
// an exemplar's lesson text refuses a held-out string and a worked example that passes the course itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { loadCatalogue, type CourseCard } from "../src/lens-courses/catalogue.ts";
import { ENGINES, engineIds } from "../src/lens-courses/index.ts";
import { lintCard, lintExemplar } from "../src/lens-courses/lint.ts";
import { templateEngine, type TemplateSpec } from "../src/lens-courses/template.ts";
import { honestLessons } from "../src/lens-courses/reflection.ts";

interface Parcel { code: string; town: string; late: boolean }
const TOWNS = ["Ashby", "Brill", "Corran", "Dunmow"];
const spec: TemplateSpec<Parcel> = {
  id: "template-parcels", practice: 12, heldout: 20,
  makeCase: (r) => { const town = TOWNS[Math.floor(r() * TOWNS.length)]!; return { code: `PX-${Math.floor(r() * 1e6).toString().padStart(6, "0")}`, town, late: town === "Dunmow" }; },
  tokens: (c) => [c.code],
  show: (cases) => ({ parcels: cases }),
  score: (artifact, held) => {
    const town = (artifact as { late_town?: string })?.late_town, right = held.filter((c) => (c.town === town) === c.late).length, score = Math.round((right / held.length) * 1000);
    return { score_permille: score, passed: score >= 900, measures: { right }, failures: score >= 900 ? [] : ["too many wrong"] };
  },
};

test("DK1752 template: the two sets of a seed come from separate streams and share no distinctive string; the held-out set does not depend on the practice set; a generator that cannot keep them apart is refused", () => {
  const e = templateEngine(spec);
  for (let i = 0; i < 30; i++) {
    const seed = `s${i}`, { practice, heldout } = e.sets(seed);
    assert.deepEqual([practice.length, heldout.length], [12, 20]);
    assert.ok(practice.every((p) => !heldout.some((h) => h.code === p.code)), seed);
    assert.deepEqual(e.leakTokens!(seed).sort(), [...new Set(heldout.map((c) => c.code))].sort());
    assert.deepEqual(templateEngine({ ...spec, practice: 3 }).sets(seed).heldout, heldout, "the held-out set is the same whatever the practice set");
    assert.deepEqual(e.sets(seed), e.sets(seed));
  }
  assert.equal(e.run({ late_town: "Dunmow" }, "s1", {} as never).score_permille, 1000);
  const stuck = templateEngine({ ...spec, id: "template-stuck", makeCase: () => ({ code: "PX-000001", town: "Ashby", late: false }) });
  assert.throws(() => stuck.practice("s"), /cannot keep the two sets apart/);
});

test("DK1752: a card of a template course lints clean, and a held-out string seeded into its lesson text fails", () => {
  const e = templateEngine(spec);
  const base = loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L2-1")!;
  const card: CourseCard = { ...base, id: "C-L99-1", concept: "Which town's parcels arrive late: learned from practice parcels and checked on parcels nobody has seen.", free_first_lesson: "read the practice parcels", generator: { ...base.generator, engine: spec.id } };
  const clean = lintCard(card, e);
  assert.deepEqual([clean.linted, clean.problems], [true, []]);
  const token = e.leakTokens!("sha256:x")[0]!;
  const sampled = lintCard({ ...card, free_first_lesson: `parcel ${e.leakTokens!(sampledSeed(card.id))[0]!} was late` }, e);
  assert.ok(sampled.problems.some((p) => /free_first_lesson carries PX-/.test(p)), `${token}: ${sampled.problems.join("; ")}`);
});
/** The first seed the lint samples for a card (lint.ts). */
function sampledSeed(id: string): string { return "sha256:" + createHash("sha256").update(`lint|${id}|0`).digest("hex"); }

test("DK1752 exemplar: a worked example that passes the course, or carries a held-out string, fails the lint; a partial one passes; the command checks it", async () => {
  const card = loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L2-1")!, engine = ENGINES[card.generator.engine]!;
  const full = honestLessons().lessons.map((l) => `- ${l}`).join("\n");
  assert.match(lintExemplar(card, engine, full).problems.join("; "), /passes the held-out tasks of a sampled seed when sat as the answer/);
  const part = `- ${honestLessons().lessons[0]}`;
  assert.deepEqual(lintExemplar(card, engine, part).problems, [], "one worked rule does not give the course away");
  const leaked = engine.leakTokens!(sampledSeed(card.id))[0]!;
  assert.match(lintExemplar(card, engine, `${part}\n- when the service is ${leaked} then wait`).problems.join("; "), new RegExp(`the exemplar carries ${leaked}`));
  const dir = mkdtempSync(join(tmpdir(), "asp-exemplar-")), good = join(dir, "good.txt"), bad = join(dir, "bad.txt"), lines: string[] = [];
  writeFileSync(good, part); writeFileSync(bad, full);
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: dir }, cwd: dir };
  assert.equal(await main(["academy", "lens", "lint", "C-L2-1", "--exemplar", good], io), 0, lines.join("\n"));
  assert.equal(await main(["academy", "lens", "lint", "C-L2-1", "--exemplar", bad], io), 1);
  assert.match(lines.join("\n"), /gives the course away/);
  assert.notEqual(await main(["academy", "lens", "lint", "--all", "--exemplar", good], io), 0);
});
