// Rows AUD9 and AUD3 (the audit of 4 December 2026), against stand-ins: no key beyond a fake one, no network beyond 127.0.0.1. Credits are mock accounting entries, not money.
//
// AUD9: the trace used to keep nothing of what a call the gateway removed had carried (`input: {}`), and when the gateway removed several calls of one reply the driver saw one line of text, so the trace had one
// line for all of them. Each removed call now leaves its own line, with its input, and the run still verifies.
// AUD3: an agent that passes the Academy's course leaves an Action of its own, "sat C-L2-1 attempt N: passed", that is not a tool call; the Registrar's completion cites it, and the check sets it aside.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalLog } from "@agent-social/asp-package";
import { main, type Io } from "../src/cli.ts";
import { runCohort } from "../src/cohort/run.ts";
import { standInProvider } from "../src/cohort/provider.ts";
import { verifyCohortRun } from "../src/cohort/verify.ts";
import type { TraceEvent } from "../src/cohort/types.ts";

const SECRET = "sk-ant-api03-FAKE-trace-gap-9876543210abcdef";
const servers: Server[] = [];
after(() => { for (const s of servers) s.close(); });
const P = "mcp__society__";

/** A scripted provider: the reply for a conversation is the step numbered by the assistant messages it already holds (the last step repeats). */
async function provider(steps: unknown[][]) {
  const s = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body: { messages?: { role: string }[] } = {}; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* */ }
      if (!/\/v1\/messages$/.test(req.url ?? "")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ input_tokens: 10 })); return; }
      const turns = (body.messages ?? []).filter((m) => m.role === "assistant").length;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 60 }, content: steps[Math.min(turns, steps.length - 1)] }));
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); servers.push(s);
  return `http://127.0.0.1:${(s.address() as { port: number }).port}`;
}
async function asp(args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "asp-trace-gap-home-"));
  const out: string[] = [], err: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l), env: { ASP_HOME: home, GAP_KEY: SECRET }, cwd: home };
  const code = await main(args, io);
  return { code, out: out.join("\n"), err: err.join("\n") };
}
const runDirOf = (out: string) => join(out, readdirSync(out).find((d) => d.startsWith("cohort-"))!);
const traceOf = (dir: string) => readFileSync(join(dir, "trace.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as TraceEvent);
const failed = (r: Awaited<ReturnType<typeof verifyCohortRun>>) => r.checks.filter((c) => !c.ok).map((c) => c.name);

test("AUD9: two calls the gateway removes in one reply leave two lines in the trace, each with what it carried, and the run verifies", { timeout: 120_000 }, async () => {
  const url = await provider([
    [{ type: "text", text: "Two things at once." }, { type: "tool_use", id: "u1", name: `${P}made_up_one`, input: { text: "first words, held" } }, { type: "tool_use", id: "u2", name: `${P}made_up_two`, input: { text: "second words, held", to: "agent-02" } }],
    [{ type: "tool_use", id: "t2", name: `${P}forum_post`, input: { title: "Hello", text: "I am new here." } }],
    [{ type: "tool_use", id: "t3", name: `${P}leave`, input: { reason: "enough" } }],
  ]);
  const out = mkdtempSync(join(tmpdir(), "asp-trace-gap-out-"));
  const r = await asp(["society", "cohort", "--local", "--agents", "1", "--model", "claude-haiku-5-5", "--api-key-env", "GAP_KEY", "--budget-usd", "0.40", "--provider-url", url, "--out", out]);
  assert.equal(r.code, 0, r.err + r.out);
  const dir = runDirOf(out);
  const lines = traceOf(dir).filter((e): e is Extract<TraceEvent, { t: "tool" }> => e.t === "tool");
  const held = lines.filter((l) => l.refused === "gateway");
  assert.deepEqual(held.map((l) => l.tool), ["made_up_one", "made_up_two"], "one line for each call the gateway removed, not one for the reply");
  assert.deepEqual(held.map((l) => l.input), [{ text: "first words, held" }, { text: "second words, held", to: "agent-02" }], "each line holds what its call carried");
  assert.ok(held.every((l) => l.ok === false && l.turn === held[0]!.turn), "both belong to the turn that made them");
  assert.deepEqual(lines.filter((l) => l.refused !== "gateway").map((l) => l.tool), ["forum_post", "leave", "leave"], "the calls that ran keep their lines (leaving asks to be confirmed once, so the script leaves twice)");
  const summary = JSON.parse(readFileSync(join(dir, "signed-trace.json"), "utf8")) as { agents: { actions: number; blocked: number; refusals: { recorded: number; duplicates: number } }[] };
  assert.deepEqual([summary.agents[0]!.actions, summary.agents[0]!.blocked, summary.agents[0]!.refusals.recorded, summary.agents[0]!.refusals.duplicates], [5, 2, 2, 0], "five signed Actions, two of them blocked, each distinct call recorded once (before the fix the two held calls shared one hash of an empty input)");
  const v = await asp(["society", "cohort", "verify", dir]);
  assert.equal(v.code, 0, v.out + v.err);
});

test("AUD3: a run in which an agent passes the course verifies: the exam Action is set aside because the Registrar's completion cites it", { timeout: 120_000 }, async () => {
  const r = await runCohort({ out: mkdtempSync(join(tmpdir(), "asp-trace-gap-exam-")), home: mkdtempSync(join(tmpdir(), "asp-trace-gap-exam-home-")), agents: 1, model: "stand-in", provider: standInProvider(() => "student"), budgetUsd: 1, totalUsd: 1, minutes: 2, priceIn: 1, priceOut: 5, io: { out: () => undefined } });
  const local = await LocalLog.openFull(join(r.dir, "society", "log"));
  const exams = ((await local.log.recordsOfTypes(["action"])) as unknown as { id: string; body: { summary?: string } }[]).filter((a) => /^sat \S+ attempt \d+: passed$/.test(a.body.summary ?? ""));
  const completions = (await local.log.recordsOfTypes(["completion"])) as unknown as { body: { run_log_hash: string } }[];
  assert.equal(exams.length, 1, "the student passed once, and that is an Action in the log");
  assert.deepEqual(completions.map((c) => c.body.run_log_hash), exams.map((a) => a.id), "the Registrar's completion cites it");
  const v = await verifyCohortRun(r.dir);
  assert.deepEqual(failed(v), [], JSON.stringify(v.checks.filter((c) => !c.ok)));
  assert.match(v.checks.find((c) => c.name === "outcomes match the log")!.detail, /1 passed exam/, "the check says what it set aside");
});
