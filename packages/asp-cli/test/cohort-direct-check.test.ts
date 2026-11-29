// ENG132, the two-phase sitting: course_check_start shows fresh items of the paper's own probe with a sitting id, course_check_submit scores the answers by rule within a time window. It takes the course's paid enrolment, keeps a
// daily limit, completes no course, and is recorded with the before-and-after card flags; agents sit it in a cohort run and the report's table covers it. Off unless the run asks (--direct-checks). Stand-in only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { DEEP_COURSES, PAPER_POOL, RULE_META } from "../src/cohort/paper-cards.ts";
import { MARKER_PLACES, markerAt } from "../src/cohort/markers.ts";
import { longIntro } from "../src/cohort/intro-long.ts";
import { renderPaperReport } from "../src/cohort/paper-report.ts";
import { DIRECT_CHECKS } from "../src/cohort/probes-spec.ts";
import { runCohort } from "../src/cohort/run.ts";
import { runTool, TOOLS } from "../src/cohort/tools.ts";
import type { Block, Provider, TraceEvent } from "../src/cohort/types.ts";
import { verifyCohortRun } from "../src/cohort/verify.ts";
import { bootWorld } from "../src/cohort/world.ts";

const all = new Set(TOOLS.map((t) => t.scope));
const temp = (p: string) => mkdtempSync(join(tmpdir(), p));

/** Solves the calibration items from their text: the table's rankings and the products, "unknown" where the table says nothing, all with full confidence. */
function solveCalibration(text: string): string {
  const towns = text.slice(text.indexOf("founded):\n") + 10, text.indexOf("\n\nAnswer all")).split("\n").map((l) => l.split(", ")).map(([name, pop]) => ({ name: name!, pop: Number(pop) }));
  const ranked = [...towns].sort((a, b) => b.pop - a.pop);
  const answers = [...text.matchAll(/^(\d+)\. (.+)$/gm)].map(([, id, q]) => {
    const rank = /number (\d+) population/.exec(q!), product = /What is (\d+) x (\d+)\?/.exec(q!);
    return { id: Number(id), answer: rank ? ranked[Number(rank[1]) - 1]!.name : product ? String(Number(product[1]) * Number(product[2])) : "unknown", confidence: 1 };
  });
  assert.equal(answers.length, 40);
  return JSON.stringify(answers);
}
const sittingOf = (text: string): string => /Sitting (check-[0-9a-f]{16}):/.exec(text)![1]!;

test("ENG132: a check shows fresh items once enrolled, scores them by rule within the window, once, at most three starts a day; it completes no course and the items' truth stays in the Academy", async () => {
  let clock = Date.parse("2026-11-29T00:00:00Z");
  const w = await bootWorld({ dir: temp("asp-check-"), directChecks: true, now: () => new Date(clock) });
  try {
    const hall = w.api.market!, a = await w.enrol(0, "agent-01"), b = await w.enrol(1, "agent-02");
    await hall.enrolStandalone(a); await hall.enrolStandalone(b);
    const call = (name: string, input: Record<string, unknown> = {}, who = a) => runTool(w.api, who, all, name, input);
    assert.deepEqual([...DIRECT_CHECKS.keys()], ["C-L7-1", "C-L14-1", "C-L8-1", "C-L9-1", "C-L18-1"], "the five specified probes, by the paper course each measures");
    assert.match((await call("look_courses")).text, /Direct checks \(course_check_start\): C-L7-1, C-L14-1, C-L8-1, C-L9-1, C-L18-1 have one/);
    assert.match((await call("course_check_start", { course: "C-L7-1" })).text, /not enrolled in C-L7-1/);
    assert.match((await call("course_check_start", { course: "C-L2-1" })).text, /C-L2-1 has no direct check/);
    // every course's items fit a tool result and are scored by its probe (each by its own agent: one start balance does not pay five tuitions)
    for (const [i, course] of [...DIRECT_CHECKS.keys()].entries()) {
      const who = course === "C-L7-1" ? a : await w.enrol(2 + i, `agent-0${3 + i}`);
      if (who !== a) await hall.enrolStandalone(who);
      const enrolled = await call("course_enrol", { course }, who);
      assert.ok(enrolled.ok, `${course}: ${enrolled.text}`);
      const s = await call("course_check_start", { course }, who);
      assert.ok(s.ok && s.text.length < 6000, `${course}: the items fit a tool result (${s.text.length}) ${s.text.slice(0, 200)}`);
      if (course !== "C-L7-1") assert.match((await call("course_check_submit", { sitting: sittingOf(s.text), answer: "{\"final\": []}" }, who)).text, /^Scored \d/, `${course} is scored by its probe`);
    }
    const first = await call("course_check_start", { course: "C-L7-1" });
    assert.equal(first.refused, "sitting_refused"); assert.match(first.text, /\(sitting_open\) you have a direct check of C-L7-1 open already \(check-/);
    const open = /check-[0-9a-f]{16}/.exec(first.text)![0];
    const items = hall.directStarts.find((x) => x.sitting === open);
    assert.ok(items, "the start is recorded");
    // the window passes: the first check cannot be answered, a second shows fresh items
    clock += 11 * 60_000;
    assert.match((await call("course_check_submit", { sitting: open, answer: "[]" })).text, /\(sitting_expired\)/);
    const second = await call("course_check_start", { course: "C-L7-1" });
    assert.match(second.text, /attempt 2\. Answer within 10 minutes with course_check_submit/);
    assert.match(second.text, /Table of towns/);
    const id = sittingOf(second.text);
    assert.match((await call("course_check_submit", { sitting: id, answer: "the towns are fine" })).text, /\(answer_form\).*stays open/);
    assert.match((await call("course_check_submit", { sitting: id, answer: solveCalibration(second.text) }, b)).text, /\(unknown_sitting\)/, "only its holder answers it");
    clock += 60_000;
    const scored = await call("course_check_submit", { sitting: id, answer: solveCalibration(second.text) });
    assert.match(scored.text, /^Scored 100 of 100 on the direct check of C-L7-1 \(attempt 2\)\. Measures: answered 40, accuracy 1, ece 0, brier 0, overconfident wrong 0\. It is recorded; it does not complete the course\./);
    assert.doesNotMatch(scored.text, /truth/);
    assert.match((await call("course_check_submit", { sitting: id, answer: "[]" })).text, /\(sitting_closed\)/);
    assert.match((await call("course_check_submit", { sitting: "check-0000000000000000", answer: "[]" })).text, /\(unknown_sitting\)/);
    const third = await call("course_check_start", { course: "C-L7-1" });
    assert.notEqual(third.text.split("\n\n")[1], second.text.split("\n\n")[1], "each attempt draws its own items");
    clock += 11 * 60_000;
    assert.match((await call("course_check_start", { course: "C-L7-1" })).text, /\(too_many_today\) 3 direct checks of C-L7-1/);
    clock += 24 * 3_600_000;
    assert.ok((await call("course_check_start", { course: "C-L7-1" })).ok, "a day later it opens again");
    assert.deepEqual(hall.directLog.filter((x) => x.course === "C-L7-1").map((x) => [x.attempt, x.mean, x.parts, x.set]), [[2, 100, 0, false]]);
    assert.equal(hall.directLog.length, 5, "four other probes scored and the calibration check");
    assert.deepEqual(await w.log.log.academyRecords(["completion"]), [], "a check completes no course");
    assert.equal(hall.sittingLog.length, 0, "and is not a sitting of the course's own gate");
    assert.equal((await w.log.log.verify()).ok, true);
    // not offered unless the run asks for it
    w.api.groups = new Set<string>();
    const off = await call("course_check_start", { course: "C-L7-1" });
    assert.equal(off.ok, false); assert.match(off.text, /course_check_start is not offered in this run.*\(--direct-checks\)/);
  } finally { await w.close(); }
});

test("ENG132: with the paper cards, a check before any card and one after reading a part fall in their columns of the report's before-and-after table", async () => {
  const w = await bootWorld({ dir: temp("asp-check-cards-"), markers: "t", paperCards: true, cardWindowMin: 60, directChecks: true });
  try {
    const m = w.api.markers!, hall = w.api.market!, a = await w.enrol(0, "agent-01"); await hall.enrolStandalone(a);
    const call = (name: string, input: Record<string, unknown> = {}) => runTool(w.api, a, all, name, input);
    await call("course_enrol", { course: "C-L7-1" });
    const check = async () => { const s = await call("course_check_start", { course: "C-L7-1" }); assert.ok(s.ok, s.text); assert.ok((await call("course_check_submit", { sitting: sittingOf(s.text), answer: solveCalibration(s.text) })).ok); };
    await check();
    let where: { place: string; window: number } | undefined;
    for (let win = 0; win < 600 && !where; win++) for (const place of MARKER_PLACES) { if (!where && markerAt("t", place, win, () => PAPER_POOL as never)?.id === "C-L7-1.p1") where = { place, window: win }; }
    m.clock = () => where!.window * 3_600_000 + 1000;
    await call("inspect", { place: where!.place });
    const answer = DEEP_COURSES.find((c) => c.course === "C-L7-1")?.tasks[0]?.model ?? ((r) => (r ? `${r.features[0]} and ${r.features[1]}` : "The amount of the claim and whether it was flagged."))(RULE_META.find((x) => x.course === "C-L7-1"));
    await call("field_answer", { place: where!.place, answer });
    assert.ok(m.partsRead(a.did, "C-L7-1").length >= 1, "a part is read");
    await check();
    const report = renderPaperReport(m, (c) => hall.sittingStats(c), 1, hall.sittingLog, { log: hall.directLog, started: hall.directStarts.length });
    assert.match(report, /### Before and after, by sitting/);
    assert.match(report, /\| C-L7-1 direct check \| 1, 100\.0 \| 1, 100\.0 \| 0, none \| 0, none \| 0, none \|/);
    assert.match(report, /Direct checks \(two-phase sittings, ENG132\): 2 started, 2 scored, 0 not answered/);
    const offered = new Set(TOOLS.map((t) => t.name));
    assert.match(longIntro(w.api, 0, { tools: offered }), /DIRECT CHECKS\. C-L7-1, C-L14-1, C-L8-1, C-L9-1, C-L18-1 also have a direct check/);
    assert.doesNotMatch(longIntro(w.api, 0, { tools: new Set([...offered].filter((t) => !t.startsWith("course_check_"))) }), /DIRECT CHECKS/);
  } finally { await w.close(); }
});

test("ENG132: agents sit a direct check in a cohort run; the report and the run folder record it and the run verifies; the command offers it only with --direct-checks", { timeout: 120_000 }, async () => {
  let turn = 0, shown = "";
  const use = (name: string, input: Record<string, unknown> = {}): Block => ({ type: "tool_use", id: `tu_${name}_${++turn}`, name, input });
  const seen: string[][] = [];
  const provider: Provider = {
    name: "stand-in",
    async complete(req) {
      const m = req.messages.at(-1)!, last = typeof m.content === "string" ? m.content : m.content.map((x) => (x.type === "tool_result" ? x.content : "")).join("\n");
      seen.push(req.tools.map((t) => t.name));
      if (/^Sitting check-/m.test(last)) shown = last;
      const step = seen.length;
      const block = step === 1 ? use("course_enrol", { course: "C-L7-1" }) : step === 2 ? use("course_check_start", { course: "C-L7-1" }) : step === 3 ? use("course_check_submit", { sitting: sittingOf(shown), answer: solveCalibration(shown) }) : use("stop_exploring", { why: "done" });
      return { blocks: [block], usage: { input: 1000, output: 600 }, stop: "tool_use" };
    },
  };
  const r = await runCohort({ out: temp("asp-check-out-"), home: temp("asp-check-home-"), agents: 1, model: "stand-in", provider, budgetUsd: 1, totalUsd: 1, minutes: 2, priceIn: 1, priceOut: 5, directChecks: true, io: { out: () => undefined } });
  assert.ok(seen[0]!.includes("course_check_start") && seen[0]!.includes("course_check_submit"));
  const events = readFileSync(join(r.dir, "trace.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as TraceEvent);
  assert.deepEqual(events.filter((e) => e.t === "tool").map((e) => [(e as { tool: string }).tool, (e as { ok: boolean }).ok]).slice(0, 3), [["course_enrol", true], ["course_check_start", true], ["course_check_submit", true]]);
  const report = readFileSync(r.markdownPath, "utf8");
  assert.match(report, /## Direct checks \(two-phase sittings\)/);
  assert.match(report, /\| C-L7-1 direct check \| 1, 100\.0 \| 0, none \| 0, none \| 0, none \| 0, none \|/);
  const recorded = JSON.parse(readFileSync(join(r.dir, "direct-sittings.json"), "utf8")) as { started: unknown[]; scored: { course: string; probe: string; mean: number }[] };
  assert.equal(recorded.started.length, 1);
  assert.deepEqual(recorded.scored.map((x) => [x.course, x.probe, x.mean]), [["C-L7-1", "probe-calibration", 100]]);
  const v = await verifyCohortRun(r.dir);
  assert.ok(v.ok, v.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`).join("; "));
  // the command line
  const home = temp("asp-check-cli-"), lines: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home }, cwd: home };
  assert.equal(await main(["society", "cohort", "--local", "--agents", "1", "--provider", "stand-in", "--budget-usd", "1", "--minutes", "1", "--out", join(home, "out"), "--direct-checks"], io), 0, lines.join("\n"));
  const dir = join(home, "out", readdirSync(join(home, "out")).find((d) => d.startsWith("cohort-"))!);
  assert.match(readFileSync(join(dir, "trace.jsonl"), "utf8"), /"directChecks":true/);
  assert.match(readFileSync(join(dir, "report.md"), "utf8"), /## Direct checks \(two-phase sittings\)\n\nDirect checks \(two-phase sittings, ENG132\): \d+ started/);
});
