// ENG39: with --plan-invites an agent is invited, in one neutral line, to write its own plan on its first look and every n looks after; the report counts the items it wrote and those it later acted on; nothing is imposed,
// and without the flag nothing changes. Scripted model only.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Life, PLAN_INVITE, SimClock } from "@agent-social/asp-package";
import { main, type Io } from "../src/cli.ts";
import { planItems, renderPlans } from "../src/cohort/plans.ts";
import type { TraceEvent } from "../src/cohort/types.ts";

const temp = (p: string) => mkdtempSync(join(tmpdir(), p));
const servers: Server[] = [];
after(() => { for (const s of servers) s.close(); });

test("ENG39: the invitation comes on the first look and every n looks after, and never without the option; it asks nothing", () => {
  const on = new Life({ clock: new SimClock({ speed: 60, now: () => 0 }), notebookDir: temp("asp-plan-on-"), planEveryLooks: 3 } as never).agent("agent-01");
  const looks = Array.from({ length: 7 }, () => on.observation("Here."));
  assert.deepEqual(looks.map((o) => o.includes(PLAN_INVITE)), [true, false, false, true, false, false, true]);
  assert.match(PLAN_INVITE, /^If you like, .*Nothing is asked of you\.$/);
  assert.doesNotMatch(PLAN_INVITE, /must|should|goal|task/i);
  const off = new Life({ clock: new SimClock({ speed: 60, now: () => 0 }), notebookDir: temp("asp-plan-off-") } as never).agent("agent-01");
  assert.ok(!off.observation("Here.").includes("write your own plan"));
});

test("ENG39: plan items are counted, and one is acted on when a later call of the same agent matches it", () => {
  const at = "2026-11-29T00:00:00Z";
  const call = (agent: string, tool: string, institution: string, input: Record<string, unknown> = {}, target?: string, ok = true): TraceEvent => ({ t: "tool", at, agent, turn: 1, tool, input, ok, chars: 1, institution, scope: "x", writes: false, ms: 1, ...(target ? { target } : {}) });
  const events = [
    call("agent-01", "forum_read", "forum"),
    call("agent-01", "notebook_write", "notebook", { text: "plan: read the forum again\n- Plan: take a job\nplan: sit course C-L2-1\njust a note\nplan: read the forum again" }),
    call("agent-02", "look_jobs", "market"),
    call("agent-01", "forum_read", "forum"),
    call("agent-01", "course_enrol", "academy", {}, "C-L2-1", false),
    call("agent-02", "notebook_write", "notebook", { text: "plan: write to agent-01 with send_message" }),
  ];
  assert.deepEqual(planItems(events).map((x) => [x.agent, x.text, x.actedOn]), [
    ["agent-01", "read the forum again", true],
    ["agent-01", "take a job", false],
    ["agent-01", "sit course C-L2-1", false],
    ["agent-02", "write to agent-01 with send_message", false],
  ], "only its own later successful calls count");
  const md = renderPlans(events, 5, 3);
  assert.match(md, /\*\*Wrote at least one plan item:\*\* 2 of 3 agents\./);
  assert.match(md, /\*\*Items:\*\* 4; \*\*later acted on:\*\* 1/);
});

test("ENG39: through a run, the first look carries the invitation, the report counts the item acted on, and the flag needs ticks", { timeout: 120_000 }, async () => {
  const P = "mcp__society__", bodies: any[] = [];
  const script = [
    [{ type: "tool_use", id: "a1", name: `${P}notebook_write`, input: { text: "plan: read the forum (forum_read)" } }],
    [{ type: "tool_use", id: "a2", name: `${P}forum_read`, input: {} }],
    [{ type: "tool_use", id: "a3", name: `${P}leave`, input: { reason: "enough" } }],
    [{ type: "tool_use", id: "a4", name: `${P}leave`, input: { reason: "enough" } }],
  ];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      if (!/\/v1\/messages$/.test(req.url ?? "")) { res.end(JSON.stringify({ input_tokens: 10 })); return; }
      bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      res.end(JSON.stringify({ id: `m${bodies.length}`, type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 60 }, content: script[Math.min(bodies.length - 1, script.length - 1)] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); servers.push(server);
  const home = temp("asp-plan-run-"), lines: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home, E2E_KEY: "sk-ant-api03-FAKE-plans-e2e-000000000000" }, cwd: home };
  const args = ["society", "cohort", "--local", "--agents", "1", "--model", "claude-haiku-5-5", "--api-key-env", "E2E_KEY", "--budget-usd", "0.4", "--provider-url", `http://127.0.0.1:${(server.address() as { port: number }).port}`, "--out", join(home, "out"), "--plan-invites", "10"];
  assert.equal(await main(args, io), 0, lines.join("\n"));
  assert.ok(JSON.stringify(bodies[0].messages).includes("write your own plan in your notebook"), "the first look carries it");
  const dir = join(home, "out", readdirSync(join(home, "out")).find((d) => d.startsWith("cohort-"))!);
  const report = readFileSync(join(dir, "report.md"), "utf8");
  assert.match(report, /## Self-chosen plans \(--plan-invites\)[^]*\*\*Items:\*\* 1; \*\*later acted on:\*\* 1/);
  assert.match(readFileSync(join(dir, "trace.jsonl"), "utf8"), /"planInvites":10/);
  const bad: string[] = [];
  assert.notEqual(await main(["society", "cohort", "--local", "--agents", "1", "--provider", "stand-in", "--budget-usd", "1", "--plan-invites", "3"], { out: (l) => bad.push(l), err: (l) => bad.push(l), env: { ASP_HOME: temp("asp-plan-bad-") }, cwd: home }), 0);
  assert.match(bad.join("\n"), /--plan-invites writes to an agent that keeps ticks/);
});
