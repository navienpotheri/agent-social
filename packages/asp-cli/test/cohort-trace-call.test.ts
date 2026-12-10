// Row AUD9: the lines the cohort trace owes a tool call that does not come back the usual way (it threw, or it never came back before the run ended), and what a removed call carried. And row AUD3: which Actions of
// the signed log the check sets aside. Pure functions and a stand-in call: no run, no key, no network. A real tool cannot be made to throw or to hang in a stand-in run, so the paths that need it are tested here, on
// the helper that run.ts puts around every tool call (the held calls and the exam are tested in a stand-in run in cohort-trace-gap.test.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AspRecord } from "@agent-social/asp-core";
import { OpenCalls, failedLine, failureText, inputOf, tracedRun, type CallInfo } from "../src/cohort/trace-call.ts";
import { splitExamActions } from "../src/cohort/verify.ts";
import { EXAM_SUMMARY, examSummary } from "../src/cohort/market.ts";
import type { TraceEvent } from "../src/cohort/types.ts";

const call = (tool = "forum_post"): CallInfo => ({ agent: "agent-01", turn: 7, tool, input: { title: "Hi", text: "words the agent wrote" }, institution: "forum", scope: "society.forum.write", writes: true });
const sink = () => {
  const lines: TraceEvent[] = [];
  let t = 1_000;
  return { lines, out: { trace: (e: TraceEvent) => { lines.push(e); }, stamp: () => "2026-12-04T07:00:00.000Z", now: () => (t += 250) } };
};

test("AUD9: a call that comes back leaves no line of its own here (run.ts writes the usual one), and is no longer open", async () => {
  const open = new OpenCalls();
  const s = sink();
  const { r, live } = await tracedRun(open, call(), 1_000, async () => ({ ok: true, text: "Done" }), s.out);
  assert.deepEqual([r.ok, live], [true, true]);
  assert.deepEqual(s.lines, []);
  assert.deepEqual(open.closeAll(), [], "nothing was left open");
});

test("AUD9: a call whose tool throws leaves a line with its input and the error, not ok and not refused, and the error goes on unchanged", async () => {
  const open = new OpenCalls();
  const s = sink();
  const boom = new Error("fetch failed");
  await assert.rejects(tracedRun(open, call(), 1_000, async () => { throw boom; }, s.out), (e) => e === boom, "the same error reaches the driver, so the agent is told what it was told before");
  assert.equal(s.lines.length, 1);
  const line = s.lines[0] as Extract<TraceEvent, { t: "tool" }>;
  assert.deepEqual([line.t, line.agent, line.turn, line.tool, line.ok, line.error, line.chars, line.scope, line.writes], ["tool", "agent-01", 7, "forum_post", false, "fetch failed", 0, "society.forum.write", true]);
  assert.deepEqual(line.input, { title: "Hi", text: "words the agent wrote" }, "the text the agent wrote is in the line");
  assert.equal("refused" in line, false, "it is the harness that failed, not the society that refused");
  assert.equal(line.ms, 250, "how long it ran before it failed");
  assert.deepEqual(open.closeAll(), []);
});

test("AUD9: a call still out when the run ends gets its line from the end of the run, once; when it comes back or throws afterwards it writes nothing", async () => {
  const open = new OpenCalls();
  const s = sink();
  let release!: (v: { ok: boolean; text: string }) => void;
  const stuck = tracedRun(open, call("send_message"), 1_000, () => new Promise((res) => { release = res; }), s.out);
  let fail!: (e: Error) => void;
  const stuck2 = tracedRun(open, call("forum_comment"), 1_100, () => new Promise((_, rej) => { fail = rej; }), s.out);
  const out = open.closeAll();
  assert.deepEqual(out.map((c) => c.call.tool), ["send_message", "forum_comment"]);
  for (const c of out) s.out.trace(failedLine(c, "still running when the run ended", "2026-12-04T07:59:00.000Z", 9_000));
  assert.deepEqual(s.lines.map((l) => (l as Extract<TraceEvent, { t: "tool" }>).error), ["still running when the run ended", "still running when the run ended"]);
  assert.equal((s.lines[0] as Extract<TraceEvent, { t: "tool" }>).ms, 8_000);
  assert.deepEqual(open.closeAll(), [], "a second close finds nothing");
  release({ ok: true, text: "Done" });
  assert.equal((await stuck).live, false, "the line was written at the end: the caller leaves none");
  fail(new Error("too late"));
  await assert.rejects(stuck2, /too late/, "the error still goes on to its caller");
  assert.equal(s.lines.length, 2, "nothing was added after the end of the run");
  const late = await tracedRun(open, call(), 9_500, async () => ({ ok: true, text: "x" }), s.out);
  assert.equal(late.live, false, "a call that begins after the end is not traced either: the log is being closed");
});

test("AUD9: what an error says is kept short and on one line", () => {
  assert.equal(failureText(new Error("The operation was aborted")), "The operation was aborted");
  assert.equal(failureText(new Error(`line one\n   line two ${"x".repeat(400)}`)).length, 200);
  assert.ok(!failureText(new Error("a\nb")).includes("\n"));
  assert.equal(failureText("plain text"), "plain text");
  assert.equal(failureText(new Error("")), "the call failed");
  assert.equal(failedLine({ call: call(), t0: 5_000 }, "e", "2026-12-04T07:00:00.000Z", 4_000).ms, 0, "a clock that went back does not give a negative time");
});

test("AUD9: what a removed call carried is kept as an object when the gateway's run log states JSON, and as the command when it does not", () => {
  assert.deepEqual(inputOf('{"to":"agent-02","text":"hello"}'), { to: "agent-02", text: "hello" });
  assert.deepEqual(inputOf("ls -la"), { input: "ls -la" }, "a shell command");
  assert.deepEqual(inputOf("[1,2]"), { input: "[1,2]" }, "JSON that is not an object");
  assert.deepEqual(inputOf('"just a string"'), { input: '"just a string"' });
  assert.deepEqual(inputOf(""), {}, "a malformed call with no name carried nothing");
});

const rec = (id: string, issuer: string, body: Record<string, unknown>) => ({ id, issuer, body }) as unknown as AspRecord;
const sat = (id: string, attempt = 1) => rec(id, "did:agent:1", { contract: "c", scopes_used: [], summary: examSummary("C-L2-1", attempt) });
const completion = (cites: string) => rec(`done-${cites}`, "did:registrar", { enrolment: "e", holder: "did:agent:1", exercises_passed: 1, run_log_hash: cites });

test("AUD3: an Action that reports a passed exam is set aside only when a completion of the Registrar cites it; one that no completion cites stays among the calls and is named", () => {
  const call1 = rec("a1", "did:agent:1", { contract: "c", scopes_used: ["society.forum.write"], summary: "n=1 turn=1 tool=forum_post inst=forum outcome=ok" });
  const withScope = rec("a2", "did:agent:1", { contract: "c", scopes_used: ["society.forum.write"], summary: examSummary("C-L2-1", 1) });
  const cited = sat("s1", 1), loose = sat("s2", 2);
  const r = splitExamActions([call1, cited, loose, withScope], [completion("s1")]);
  assert.deepEqual(r.exams.map((x) => x.id), ["s1"]);
  assert.deepEqual(r.uncited.map((x) => x.id), ["s2"]);
  assert.deepEqual(r.calls.map((x) => x.id), ["a1", "s2", "a2"], "the uncited one and the one that used a scope stay among the calls, so the counts disagree and the check fails");
  assert.deepEqual(splitExamActions([call1], []), { calls: [call1], exams: [], uncited: [] }, "a run with no exam is unchanged");
  assert.deepEqual(splitExamActions([cited], [completion("someone-else")]).uncited.map((x) => x.id), ["s1"], "a completion that cites another Action does not cover this one");
});

test("AUD3: the summary the market writes is the shape the check looks for", () => {
  assert.match(examSummary("C-L2-1", 3), EXAM_SUMMARY);
  assert.doesNotMatch("n=1 turn=1 tool=course_sit inst=academy outcome=ok", EXAM_SUMMARY, "a tool call's own summary is not an exam");
  assert.doesNotMatch("sat C-L2-1 attempt 2: failed", EXAM_SUMMARY);
});
