// The learning-gain study, step 1 (ENG129): `asp academy card-effect` with the stand-in provider: a cost line before any call, three arms (or the control only with --headroom), a table per course with a bootstrap interval, raw answers written, a dollar cap that stops the study.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { bootstrapDiff, digestText, estimate, placeboText, preambleOf, treatmentText } from "../src/cohort/card-effect.ts";
import type { Provider } from "../src/cohort/types.ts";
import { PAPER_COURSES } from "../src/cohort/paper-cards.ts";

const run = async (args: string[]): Promise<{ code: number; out: string }> => {
  const home = mkdtempSync(join(tmpdir(), "asp-ce-home-")), lines: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home };
  return { code: await main(["academy", "card-effect", "--provider", "stand-in", ...args], io), out: lines.join("\n") };
};
test("the arms, the cost line, the table with an interval and the raw files", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-ce-out-"));
  const r = await run(["--courses", "C-L9-1,C-L2-1", "--n", "3", "--seed", "7", "--out", dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Cost: 2 courses x 3 samples x 3 arms = 18 model calls/);
  assert.ok(r.out.indexOf("Cost:") < r.out.indexOf("| Course |"), "the cost is printed before the table");
  assert.match(r.out, /\| C-L9-1 Passing a message another agent can use \| generic rule-writing \| 3 \| [\d.]+ \| [\d.]+ \| [\d.]+ \| [+-]?[\d.]+ \(-?[\d.]+ to -?[\d.]+\) \|/);
  const raw = JSON.parse(readFileSync(join(dir, "card-effect-samples.json"), "utf8")) as { samples: { arm: string; course: string }[] };
  assert.equal(raw.samples.length, 18);
  assert.deepEqual([...new Set(raw.samples.map((s) => s.arm))].sort(), ["control", "placebo", "treatment"]);
  assert.ok(existsSync(join(dir, "card-effect.md")));
});
test("--headroom runs only the control arm; a dollar cap stops the study", async () => {
  const h = await run(["--courses", "C-L9-1", "--n", "2", "--headroom"]);
  assert.match(h.out, /1 course x 2 samples x 1 arm = 2 model calls/);
  assert.match(h.out, /\| C-L9-1 .* \| generic rule-writing \| 2 \| [\d.]+ \| n\/a \| n\/a \| n\/a \|/);
  const capped = await run(["--courses", "C-L9-1", "--n", "5", "--total-usd", "0"]);
  assert.match(capped.out, /The dollar cap \(\$0\.00\) was reached: the study stops here\./);
});
test("the placebo has the length of the treatment and says nothing of the course; the interval of equal samples is a point; the estimate bounds the calls", () => {
  const t = treatmentText("C-L9-1"), p = placeboText(t.length);
  assert.equal(p.length, t.length); assert.ok(t.includes("Part 1 of 4") && !p.includes("Part 1"));
  assert.deepEqual(bootstrapDiff([5, 5, 5], [5, 5, 5], "x"), [0, 0]);
  assert.ok(estimate({ courses: ["a", "b"], n: 10, headroom: false, model: "claude-haiku-5-5" }).calls === 60);
});

test("--interference gives the artifact written for each course as memory to the other courses and reports the change with an interval and the worst course", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-ce-int-"));
  const r = await run(["--courses", "C-L9-1,C-L2-1,C-L11-1", "--n", "2", "--interference", "--out", dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /## Interference: does the memory written for course A make the model worse on the other courses\?/);
  assert.match(r.out, /\| C-L9-1 \| 4 \| [+-]?[\d.]+ \(-?[\d.]+ to -?[\d.]+\) \| C-L[\d-]+ [+-]?[\d.]+ \|/);
  const raw = JSON.parse(readFileSync(join(dir, "card-effect-samples.json"), "utf8")) as { samples: { arm: string; from?: string }[] };
  assert.equal(raw.samples.filter((s) => s.arm === "memory").length, 3 * 2 * 2, "three memories, two other courses, two samples");
});

import { parseJson, formHint, renderDiagnostics, runCardEffect, type Sample } from "../src/cohort/card-effect.ts";
import { ENGINES, engineIds, loadCatalogue } from "../src/lens-courses/index.ts";
test("the answer's JSON is read from fences and from prose with braces; the form hint names the exact fields; truncation and zeros are diagnosed with the engine's reason", async () => {
  assert.deepEqual(parseJson('Here you go:\n```json\n{"lessons": ["when a=b then c"]}\n```\nDone.'), { lessons: ["when a=b then c"] });
  assert.deepEqual(parseJson('I think {this} is fine: {"lessons": ["x"]} and that is all'), { lessons: ["x"] });
  assert.equal(parseJson("no json here"), undefined);
  const cat = loadCatalogue(engineIds()).courses;
  assert.match(formHint(cat.find((c) => c.id === "C-L19-1")!), /"lessons": \["when <feature>=<value>/);
  assert.match(formHint(cat.find((c) => c.id === "C-L11-1")!), /"grader": \{"kind": "code"\}, "graders"/);
  // a provider that is cut at the cap and one that answers in the wrong shape
  let n = 0;
  const provider = { name: "fake", async complete() { n++; return n % 2 ? { blocks: [{ type: "text" as const, text: '{"lessons": [' }], usage: { input: 10, output: 4000 }, stop: "max_tokens" } : { blocks: [{ type: "text" as const, text: '{"rules": ["a"]}' }], usage: { input: 10, output: 10 }, stop: "end_turn" }; } };
  const r = await runCardEffect({ provider, model: "fake", courses: ["C-L19-1"], n: 2, seed: "1", totalUsd: 5, headroom: true }, () => undefined);
  const s = r.samples as Sample[];
  assert.ok(s.some((x) => x.truncated && x.unparsable), "a cut answer is marked");
  assert.ok(s.some((x) => !x.unparsable && x.score === 0 && /rule lines/.test(x.reason ?? "")), "a parsable zero carries the engine's reason");
  assert.match(renderDiagnostics(s, ["C-L19-1"]), /\| C-L19-1 \| control \| 2 \| 1 \| 1 \| 1 \| /);
  assert.ok(ENGINES["rule-triage"]);
});

test("--digest-arm adds the first sentence of each card part and unrelated text of its length, five arms in all, with their own table", async () => {
  const short = digestText("C-L2-1"), long = treatmentText("C-L2-1");
  assert.ok(short.length > 0 && short.length < long.length / 2, `${short.length} against ${long.length}`);
  const course = PAPER_COURSES.find((x) => x.course === "C-L2-1")!;
  for (const part of course.parts) assert.ok(short.includes(part.digest.split(". ")[0]!), `part ${part.n}: its first sentence`);
  assert.ok(course.parts.every((part) => !short.includes(part.digest)), "never a whole part");
  assert.ok(!short.includes("Part 1 of"));
  assert.equal(preambleOf("placebo-short", "C-L2-1").length, preambleOf("digest", "C-L2-1").length);
  const dir = mkdtempSync(join(tmpdir(), "asp-ce-digest-"));
  const r = await run(["--courses", "C-L2-1,probe-household", "--n", "2", "--seed", "7", "--digest-arm", "--out", dir]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /2 courses x 2 samples x 5 arms = 20 model calls/);
  assert.match(r.out, /## The digest-only arm[\s\S]*\| C-L2-1 \| 2 \| [\d.]+ \| [\d.]+ \| [\d.]+ \| [+-]?[\d.]+ \(-?[\d.]+ to -?[\d.]+\) \|/);
  const raw = JSON.parse(readFileSync(join(dir, "card-effect-samples.json"), "utf8")) as { samples: { arm: string }[] };
  assert.deepEqual([...new Set(raw.samples.map((x) => x.arm))].sort(), ["control", "digest", "placebo", "placebo-short", "treatment"]);
  assert.doesNotMatch((await run(["--courses", "C-L2-1", "--n", "1"])).out, /digest-only arm/);
});

test("the household probe is given 12,000 output tokens, so that a long answer under a long preamble is not cut at 4,000; a cut answer is recorded as one", async () => {
  const caps: number[] = [];
  const provider: Provider = { name: "stand-in", async complete(req) { caps.push(req.maxTokens); return { blocks: [{ type: "text", text: "[{\"month\": 1" }], usage: { input: 100, output: req.maxTokens }, stop: "max_tokens" }; } };
  const r = await runCardEffect({ provider, model: "stand-in", courses: ["probe-household", "probe-memory"], n: 1, seed: "1", totalUsd: 5, headroom: true, price: { inPerM: 1, outPerM: 5 } }, () => undefined);
  assert.deepEqual(caps, [12_000, 4000]);
  assert.deepEqual(r.samples.map((s) => [s.course, s.score, s.truncated, s.reason]), [["probe-household", 0, true, "the answer was cut at the output-token cap"], ["probe-memory", 0, true, "the answer was cut at the output-token cap"]]);
  assert.match(estimate({ courses: ["probe-household"], n: 1, headroom: true, model: "x", price: { inPerM: 1, outPerM: 5 } }).line, /12000 out per call/);
});
