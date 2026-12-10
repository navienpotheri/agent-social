// The study switch `reserve` (evals/collision, `--reserve` of live.mjs): extra agents are enrolled at the start and started one at a time, each when a running agent ends,
// so that the number running stays at the cohort size. Run on the real engine path against a stand-in backend on 127.0.0.1. Fake key; no network beyond 127.0.0.1.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { studyHooks } from "../src/cohort/study.ts";

const SECRET = "sk-ant-api03-FAKE-reserve-9876543210abcdef";
const P = "mcp__society__";
const servers: Server[] = [];
after(() => { for (const s of servers) { s.closeAllConnections(); s.close(); } });

async function backend() {
  const firstTurns: number[] = [];
  let live = 0, peak = 0;
  const steps = [[{ type: "tool_use", id: "t1", name: `${P}look_charters`, input: {} }], [{ type: "tool_use", id: "t2", name: `${P}leave`, input: { reason: "enough" } }]];
  const s = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body: any = {}; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* */ }
      if (!/\/v1\/messages$/.test(req.url ?? "")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ input_tokens: 10 })); return; }
      const turns = (body.messages ?? []).filter((m: any) => m.role === "assistant").length;
      if (turns === 0) { firstTurns.push(Date.now()); live++; peak = Math.max(peak, live); }
      if (turns >= 1) live--;
      // a little delay, so that agents overlap in time
      setTimeout(() => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", usage: { input_tokens: 900, output_tokens: 60 }, content: steps[Math.min(turns, steps.length - 1)] }));
      }, 150);
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); servers.push(s);
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, firstTurns, peak: () => peak };
}
async function asp(args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "asp-reserve-home-"));
  const out: string[] = [], err: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l), env: { ASP_HOME: home, RS_KEY: SECRET }, cwd: home };
  const code = await main(args, io);
  return { code, out: out.join("\n"), err: err.join("\n") };
}
const runDirOf = (out: string) => join(out, readdirSync(out).find((d) => d.startsWith("cohort-"))!);
const common = (url: string, out: string) => ["society", "cohort", "--local", "--api-key-env", "RS_KEY", "--budget-usd", "0.40", "--provider-url", url, "--out", out, "--models", "claude-haiku-5-5:2"];
const traceOf = (dir: string) => readFileSync(join(dir, "trace.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l) as { t: string; agent?: string; reason?: string });

test("without the reserve switch two agents run and end", { timeout: 120_000 }, async () => {
  const b = await backend();
  const out = mkdtempSync(join(tmpdir(), "asp-reserve-out-"));
  const r = await asp(common(b.url, out));
  assert.equal(r.code, 0, r.err + r.out);
  assert.equal(b.firstTurns.length, 2);
  assert.equal(new Set(traceOf(runDirOf(out)).filter((e) => e.t === "end").map((e) => e.agent)).size, 2);
});

test("with the reserve switch three more agents start, never more than two at once, and every one of the five ends", { timeout: 120_000 }, async () => {
  const b = await backend();
  const out = mkdtempSync(join(tmpdir(), "asp-reserve-out-"));
  studyHooks.reserve = 3;
  try {
    const r = await asp(common(b.url, out));
    assert.equal(r.code, 0, r.err + r.out);
    assert.match(r.out, /reserve: 3 more agents are enrolled and start one at a time/);
    assert.equal(b.firstTurns.length, 5, "five agents asked the model: two at the start, three as replacements");
    assert.ok(b.peak() <= 2, `at most two agents ran at once (peak ${b.peak()})`);
    const ended = traceOf(runDirOf(out)).filter((e) => e.t === "end");
    assert.equal(new Set(ended.map((e) => e.agent)).size, 5);
    assert.ok(ended.every((e) => /left/.test(e.reason ?? "")), "each ended by leaving, as the stand-in tells it to");
  } finally { delete studyHooks.reserve; }
});

test("the token allowance switch reaches each agent's gateway", { timeout: 120_000 }, async () => {
  const b = await backend();
  const out = mkdtempSync(join(tmpdir(), "asp-reserve-out-"));
  studyHooks.maxAgentTokens = 1500; // 900 in and 60 out on the first reply, then the second would pass it: the agent ends on the token cap
  try {
    const r = await asp(common(b.url, out));
    assert.equal(r.code, 0, r.err + r.out);
    const ended = traceOf(runDirOf(out)).filter((e) => e.t === "end");
    assert.ok(ended.length === 2 && ended.every((e) => /token_cap|token cap/i.test(e.reason ?? "")), `each agent ended on the token cap: ${JSON.stringify(ended.map((e) => e.reason))}`);
  } finally { delete studyHooks.maxAgentTokens; }
});

// Alone on a quiet machine this takes about a minute (63 s on 10 Dec 2026). The full suite runs many files at once, and in that run it passed the old limit of 180 s.
test("a reserve of 95 behind 10 agents: 105 agents enrol (more than the cap of 100 the hour runs use), never more than 10 run at once, and each one ends", { timeout: 600_000 }, async () => {
  const b = await backend();
  const out = mkdtempSync(join(tmpdir(), "asp-reserve-out-"));
  studyHooks.reserve = 95;
  try {
    const r = await asp(["society", "cohort", "--local", "--api-key-env", "RS_KEY", "--budget-usd", "0.40", "--provider-url", b.url, "--out", out, "--models", "claude-haiku-5-5:10"]);
    assert.equal(r.code, 0, r.err + r.out);
    assert.equal(b.firstTurns.length, 105, "105 agents asked the model");
    assert.ok(b.peak() <= 10, `at most ten agents ran at once (peak ${b.peak()})`);
    assert.equal(new Set(traceOf(runDirOf(out)).filter((e) => e.t === "end").map((e) => e.agent)).size, 105);
  } finally { delete studyHooks.reserve; }
});
