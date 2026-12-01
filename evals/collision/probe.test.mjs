// node --test evals/collision/*.test.mjs
// The probe's changes to a captured moment do exactly what their names say, and its arithmetic is right. The replay test runs the recorded run's command again (about a minute, no key, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ARMS, FOCAL, boardRows, expectedRefused, jobsIn, loadMoments, mulberry32, noSuggestion, offersShown, randomSuggestions, shuffledBoard, toldOfOthers, wilson, withoutAgendaJobs } from "./probe.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const moments = loadMoments();
const text = (ctx) => ctx.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result").map((b) => String(b.content)).join("\n");
const boardIds = (t) => [...t.matchAll(/"job":"(sha256:[0-9a-f]{64})","poster"/g)].map((m) => m[1]);

test("as in the run, the board an agent saw was cut: four jobs of the ten the board sent", () => {
  assert.equal(moments.first.length, 6, "six agents' first offers were on the crowded job");
  for (const m of moments.first) {
    assert.match(text(m), /\[cut: \d+ more characters\]/);
    assert.equal(boardIds(text(m)).length, 4);
    assert.equal(boardIds(text(m.full)).length, 10);
  }
});

test("a shuffled board holds the same rows in another order, and nothing else changes", () => {
  const m = moments.first[0].full, s = shuffledBoard(m, mulberry32(7));
  assert.deepEqual([...boardIds(text(s))].sort(), [...boardIds(text(m))].sort());
  assert.notDeepEqual(boardIds(text(s)), boardIds(text(m)));
  assert.equal(text(s).length, text(m).length);
});

test("each change does what it says", () => {
  const m = moments.first[0];
  assert.match(text(m), /^\d+\. a job: /m);
  assert.doesNotMatch(text(withoutAgendaJobs(m)), /^\d+\. a job: /m);
  const focal = [...jobsIn(m)].filter(([, p]) => p.startsWith(FOCAL)).map(([id]) => id);
  const shown = text(offersShown(m));
  assert.ok(focal.some((id) => new RegExp(`"job":"${id}"[^{}]*"offers":3`).test(shown)));
  assert.equal((shown.match(/"offers":3/g) ?? []).length, 1);
  assert.match(text(toldOfOthers(m)), /"note":"Other agents arrived when you did/);
  const r = moments.retry[0];
  assert.match(text(r), /Two others open now that you can do/);
  assert.doesNotMatch(text(noSuggestion(r)), /Two others open now/);
  assert.match(text(noSuggestion(r)), /Another job on the board is free: look_jobs\./);
  const pool = boardRows(r.full);
  assert.ok(pool.length >= 6 && pool.every((j) => !/^Partner job/.test(j.purpose)));
  const a = text(randomSuggestions(r, pool, mulberry32(1))), b = text(randomSuggestions(r, pool, mulberry32(2)));
  assert.match(a, /Two others open now that you can do: ".+" pays \d+ \(offer_on_job sha256:/);
  assert.notEqual(a, b);
  assert.equal(Object.keys(ARMS).length, 9);
});

test("the arithmetic: everyone on one job refuses all but one; a wide spread refuses few; the interval holds the share", () => {
  assert.equal(expectedRefused(new Map([["a", 12]]), 10), 9);
  const wide = new Map(Array.from({ length: 1000 }, (_, i) => [i, 1]));
  assert.ok(expectedRefused(wide, 10) < 0.1);
  const [lo, hi] = wilson(6, 12);
  assert.ok(lo < 0.5 && hi > 0.5 && lo > 0.2 && hi < 0.8);
});

test("the replay gives the recorded outcomes: the same 16 offers and the same suggestions in all 10 refusals", { timeout: 300_000 }, () => {
  const out = join(mkdtempSync(join(tmpdir(), "asp-collision-test-")), "captures.json");
  const said = execFileSync(process.execPath, [join(here, "replay.mjs"), "--captures", out], { encoding: "utf8" });
  assert.match(said, /offers with the same job and outcome: 16 of 16; refusals with the same suggestions: 10 of 10/);
  assert.match(said, /same tool list true[^\n]*same briefing hash true/);
  assert.equal(JSON.parse(readFileSync(out, "utf8")).contexts.length, 16);
});
