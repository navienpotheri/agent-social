// UC-2501, the open-model flags of the cohort command: --reply-tokens (the cap of one reply, shown in the plan, default unchanged), --record-prompts (every model call to turns.jsonl, no key) and --model-price (an open model in a --models mix),
// run on the real engine path through the model hub against two stand-in backends on 127.0.0.1. Fake keys; no network beyond 127.0.0.1.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { parseModelPrices } from "../src/cohort/cmd.ts";
import { parseModels } from "../src/cohort/models.ts";
import { parseHubConfig, startHub, type Hub } from "../src/cohort/hub.ts";

const SECRET = "sk-ant-api03-FAKE-open-models-9876543210abcdef";
const ROUTE_KEY = "sk-ant-api03-FAKE-open-models-route-0123456789";
const P = "mcp__society__";
const servers: Server[] = []; const hubs: Hub[] = [];
after(async () => { for (const h of hubs) await h.close(); for (const s of servers) { s.closeAllConnections(); s.close(); } });
const filesUnder = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? filesUnder(p) : [p]; });

interface Hit { headers: Record<string, string | string[] | undefined>; body: { model: string; max_tokens: number } }
async function backend(usage = { input_tokens: 900, output_tokens: 60 }) {
  const hits: Hit[] = [];
  const steps = [[{ type: "tool_use", id: "t1", name: `${P}look_charters`, input: {} }], [{ type: "tool_use", id: "t2", name: `${P}leave`, input: { reason: "enough" } }]];
  const s = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body: any = {}; try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* */ }
      if (!/\/v1\/messages$/.test(req.url ?? "")) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ input_tokens: 10 })); return; }
      hits.push({ headers: req.headers, body });
      const turns = (body.messages ?? []).filter((m: any) => m.role === "assistant").length;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", usage, content: steps[Math.min(turns, steps.length - 1)] }));
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r)); servers.push(s);
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, hits };
}
async function asp(args: string[]) {
  const home = mkdtempSync(join(tmpdir(), "asp-openmodels-home-"));
  const out: string[] = [], err: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l), env: { ASP_HOME: home, OM_KEY: SECRET, OM_ROUTE_KEY: ROUTE_KEY }, cwd: home };
  const code = await main(args, io);
  return { code, out: out.join("\n"), err: err.join("\n"), home };
}
const runDirOf = (out: string) => join(out, readdirSync(out).find((d) => d.startsWith("cohort-"))!);
const common = (url: string, out: string) => ["society", "cohort", "--local", "--api-key-env", "OM_KEY", "--budget-usd", "0.40", "--provider-url", url, "--out", out];

test("a mixed run through the hub: Claude and an unpriced open model, a 4000-token reply cap, every call recorded, no key anywhere", { timeout: 120_000 }, async () => {
  const claude = await backend(), qwen = await backend();
  const hub = await startHub({ config: parseHubConfig({ routes: [{ match: "claude-*", url: claude.url, keyEnv: "OM_ROUTE_KEY" }, { match: "Qwen/*", url: qwen.url }] }), env: { OM_ROUTE_KEY: ROUTE_KEY }, port: 0 }); hubs.push(hub);
  const out = mkdtempSync(join(tmpdir(), "asp-openmodels-out-"));
  const r = await asp([...common(`http://127.0.0.1:${hub.port}`, out), "--models", "claude-haiku-5-5:1,Qwen/Qwen3-8B:1", "--model-price", "Qwen/Qwen3-8B=0/0", "--reply-tokens", "4000", "--record-prompts"]);
  assert.equal(r.code, 0, r.err + r.out);
  assert.ok(claude.hits.length >= 1 && qwen.hits.length >= 1, "each model's backend was asked");
  for (const h of claude.hits) { assert.equal(h.body.model, "claude-haiku-5-5"); assert.equal(h.body.max_tokens, 4000); assert.equal(h.headers["x-api-key"], ROUTE_KEY, "the route's key, not the one the cohort was started with"); }
  for (const h of qwen.hits) { assert.equal(h.body.model, "Qwen/Qwen3-8B"); assert.equal(h.body.max_tokens, 4000); assert.equal(h.headers["x-api-key"], undefined); }
  assert.match(r.out, /one reply may write up to 4,000 tokens \(--reply-tokens; 1,024 when not given\)/, "the plan says it");
  const dir = runDirOf(out);
  const turns = (id: string) => readFileSync(join(dir, "agents", id, "turns.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { turn: number; at: string; request: { model: string; max_tokens: number; system: unknown; tools: unknown[]; messages: unknown[] }; reply: { content: Array<{ type: string }>; usage: unknown } });
  const t1 = turns("agent-01"), t2 = turns("agent-02");
  assert.equal(t1.length, claude.hits.length); assert.equal(t2.length, qwen.hits.length);
  assert.deepEqual(Object.keys(t1[0]!).sort(), ["at", "reply", "request", "turn"]);
  assert.equal(t1[0]!.request.model, "claude-haiku-5-5"); assert.equal(t2[0]!.request.model, "Qwen/Qwen3-8B"); assert.equal(t2[0]!.request.max_tokens, 4000);
  assert.ok(Array.isArray(t2[0]!.request.tools) && t2[0]!.request.tools.length > 0 && JSON.stringify(t2[0]!.request.system).length > 100);
  assert.equal(t2[0]!.reply.content[0]!.type, "tool_use"); assert.ok(t2[0]!.reply.usage);
  assert.ok(t2.length < 2 || t2[1]!.request.messages.length > t2[0]!.request.messages.length, "the next request carries the history as sent");
  // an unpriced open model at 0/0 costs nothing against the cap; the Claude agent is priced from the table
  const trace = readFileSync(join(dir, "trace.jsonl"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  const spent = (agent: string) => trace.filter((e) => e.t === "model" && e.agent === agent).reduce((n: number, e) => n + (e.usd ?? 0), 0);
  assert.equal(spent("agent-02"), 0); assert.ok(spent("agent-01") > 0);
  for (const f of [...filesUnder(out), ...filesUnder(r.home)]) { const b = readFileSync(f); assert.ok(!b.includes(SECRET) && !b.includes(ROUTE_KEY), `${f} holds a key`); }
  assert.ok(!r.out.includes(SECRET) && !r.err.includes(SECRET) && !r.out.includes(ROUTE_KEY));
});

test("with none of the new flags the request still asks for 1024 tokens, nothing is recorded and the plan has no new line", { timeout: 120_000 }, async () => {
  const b = await backend();
  const out = mkdtempSync(join(tmpdir(), "asp-openmodels-default-"));
  const r = await asp([...common(b.url, out), "--agents", "1", "--model", "claude-haiku-5-5"]);
  assert.equal(r.code, 0, r.err + r.out);
  assert.ok(b.hits.length >= 1); for (const h of b.hits) assert.equal(h.body.max_tokens, 1024);
  assert.ok(!existsSync(join(runDirOf(out), "agents", "agent-01", "turns.jsonl")));
  assert.doesNotMatch(r.out, /--reply-tokens/);
});

test("--reply-tokens in the standalone plan, and a number below 256 is raised to 256", async () => {
  const withFlag = await asp(["society", "cohort", "plan", "--model", "claude-haiku-5-5", "--budget-usd", "0.4", "--agents", "10", "--reply-tokens", "4000"]);
  assert.equal(withFlag.code, 0, withFlag.err); assert.match(withFlag.out, /one reply may write up to 4,000 tokens/);
  const without = await asp(["society", "cohort", "plan", "--model", "claude-haiku-5-5", "--budget-usd", "0.4", "--agents", "10"]);
  assert.doesNotMatch(without.out, /reply may write/);
  assert.equal(withFlag.out.split("\n").filter((l) => !/reply may write/.test(l)).join("\n"), without.out, "that one line is the only difference");
  const low = await asp(["society", "cohort", "plan", "--model", "claude-haiku-5-5", "--budget-usd", "0.4", "--reply-tokens", "10"]);
  assert.match(low.out, /up to 256 tokens/);
});

test("--model-price: an open model joins a mix; without it the old refusal stands, and a mistake is said in plain words", async () => {
  const base = ["society", "cohort", "--local", "--api-key-env", "OM_KEY", "--budget-usd", "0.4", "--out", mkdtempSync(join(tmpdir(), "asp-openmodels-refuse-"))];
  const noPrice = await asp([...base, "--models", "claude-haiku-5-5:1,google/gemma-3-27b-it:1"]);
  assert.equal(noPrice.code, 2); assert.match(noPrice.err, /^.*google\/gemma-3-27b-it is not in the price table: a model mix is run only with models whose dollar cap can be checked \(a priced model\)/);
  assert.match(noPrice.err, /--model-price google\/gemma-3-27b-it=<input>\/<output>/);
  const typo = await asp([...base, "--models", "claude-haiku-5-5:1", "--model-price", "gemma=0/0"]);
  assert.equal(typo.code, 2); assert.match(typo.err, /--model-price names gemma, which no agent of this run uses \(the models are claude-haiku-5-5\)/);
  const bad = await asp([...base, "--models", "claude-haiku-5-5:1", "--model-price", "gemma"]);
  assert.equal(bad.code, 2); assert.match(bad.err, /--model-price is <model>=<input>\/<output>/);
  const twice = await asp([...base, "--models", "google/gemma-3-27b-it:1", "--model-price", "google/gemma-3-27b-it=0/0", "--model-price", "google/gemma-3-27b-it=1/1"]);
  assert.match(twice.err, /names google\/gemma-3-27b-it twice/);
  // an unpriced single model is refused as before unless it has a price of its own
  const single = await asp([...base, "--agents", "1", "--model", "google/gemma-3-27b-it"]);
  assert.match(single.err, /google\/gemma-3-27b-it is not in the price table, so a dollar cap cannot be checked against it: pass --price-in and --price-out/);
});

test("the parsers: model names with a slash, prices in dollars per million tokens", () => {
  assert.deepEqual(parseModels("Qwen/Qwen3-8B:2,claude-haiku-5-5:1"), ["Qwen/Qwen3-8B", "Qwen/Qwen3-8B", "claude-haiku-5-5"]);
  assert.throws(() => parseModels("claude-haiku-5-5:1,claude-haiku-5-5:2"), /twice/);
  assert.deepEqual(parseModelPrices(["Qwen/Qwen3-8B=0/0", "x=0.2/1.5"]), { "Qwen/Qwen3-8B": { inPerM: 0, outPerM: 0 }, x: { inPerM: 0.2, outPerM: 1.5 } });
  assert.deepEqual(parseModelPrices(undefined), {});
  for (const bad of ["x", "x=1", "x=a/b", "=0/0", "x=-1/0"]) assert.throws(() => parseModelPrices([bad]), /--model-price is <model>=<input>\/<output>/);
});
