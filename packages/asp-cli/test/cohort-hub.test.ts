// UC-2500, the model hub (hub.ts): one local server that sends each Messages request to the server of the model it names. Three stand-in backends on 127.0.0.1 play Claude, DeepSeek and an open model:
// routing by model, the headers each route gets, the answer passed back unchanged (status, body, a stream), an unknown model, an unset key variable, and the keys never in any output. Fake keys; no network beyond 127.0.0.1.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request as httpRequest, type Server } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, type Io } from "../src/cli.ts";
import { hubCmd, parseHubConfig, startHub, upstreamAuth, type Hub } from "../src/cohort/hub.ts";

const KEY_A = "sk-ant-api03-FAKE-hub-claude-0123456789";
const KEY_D = "sk-FAKE-hub-deepseek-0123456789";
const KEY_O = "sk-FAKE-hub-open-0123456789";
const CALLER = "sk-FAKE-hub-the-callers-own-0123456789";
const servers: Server[] = [];
const hubs: Hub[] = [];
after(async () => { for (const h of hubs) await h.close(); for (const s of servers) { s.closeAllConnections(); s.close(); } });

interface Seen { url: string; headers: Record<string, string | string[] | undefined>; raw: string }
async function backend(reply: (seen: Seen) => { status?: number; headers?: Record<string, string>; body: string; delayedTail?: string }) {
  const seen: Seen[] = [];
  const s = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const one = { url: req.url ?? "", headers: req.headers, raw: Buffer.concat(chunks).toString("utf8") }; seen.push(one);
      const r = reply(one);
      res.writeHead(r.status ?? 200, { "content-type": "application/json", ...(r.headers ?? {}) });
      if (r.delayedTail !== undefined) { res.write(r.body); setTimeout(() => res.end(r.delayedTail), 80); } else res.end(r.body);
    });
  });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok)); servers.push(s);
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, seen };
}
const ok = (who: string) => (): { body: string } => ({ body: JSON.stringify({ id: who, type: "message", role: "assistant", model: who, content: [{ type: "text", text: `from ${who}` }], usage: { input_tokens: 3, output_tokens: 2 } }) });

async function post(hub: Hub, body: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; text: string }> {
  const res = await fetch(`http://127.0.0.1:${hub.port}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
  return { status: res.status, headers: Object.fromEntries(res.headers.entries()), text: await res.text() };
}
async function setup() {
  const claude = await backend(ok("claude-up")), deepseek = await backend(ok("deepseek-up")), open = await backend(ok("open-up"));
  const config = parseHubConfig({ routes: [
    { match: "claude-*", url: claude.url, keyEnv: "HUB_KEY_A" },
    { match: "deepseek-*", url: deepseek.url, keyEnv: "HUB_KEY_D" },
    { match: "Qwen/*", url: open.url },
    { match: "openai/gpt-oss-*", url: open.url, keyEnv: "HUB_KEY_O" },
  ] });
  const hub = await startHub({ config, env: { HUB_KEY_A: KEY_A, HUB_KEY_D: KEY_D, HUB_KEY_O: KEY_O }, port: 0 }); hubs.push(hub);
  return { claude, deepseek, open, hub };
}
const msg = (model: string, extra = "") => `{ "model": "${model}",${extra} "max_tokens": 1024,   "messages": [{"role":"user","content":"héllo"}] }`;

test("each model goes to its own backend, the same bytes arrive, and the answer comes back unchanged", async () => {
  const { claude, deepseek, open, hub } = await setup();
  const bodyA = msg("claude-haiku-5-5"), bodyD = msg("deepseek-chat"), bodyQ = msg("Qwen/Qwen3-8B"), bodyG = msg("openai/gpt-oss-20b");
  const rA = await post(hub, bodyA), rD = await post(hub, bodyD), rQ = await post(hub, bodyQ), rG = await post(hub, bodyG);
  assert.match(rA.text, /from claude-up/); assert.match(rD.text, /from deepseek-up/); assert.match(rQ.text, /from open-up/); assert.match(rG.text, /from open-up/);
  assert.deepEqual([claude.seen.length, deepseek.seen.length, open.seen.length], [1, 1, 2]);
  assert.equal(claude.seen[0]!.url, "/v1/messages");
  assert.equal(claude.seen[0]!.raw, bodyA, "the request body arrives byte for byte, odd spacing and all");
  assert.equal(deepseek.seen[0]!.raw, bodyD); assert.equal(open.seen[0]!.raw, bodyQ); assert.equal(open.seen[1]!.raw, bodyG);
  assert.equal(JSON.parse(rA.text).usage.input_tokens, 3, "the answer is the backend's, usage included");
});

test("headers per route: a key from the route's own variable as x-api-key, plus a bearer token off the Anthropic host; the caller's own key never goes on", async () => {
  const { claude, deepseek, open, hub } = await setup();
  await post(hub, msg("claude-haiku-5-5"), { "x-api-key": CALLER, authorization: `Bearer ${CALLER}`, "anthropic-version": "2023-06-01", "anthropic-beta": "x-beta" });
  await post(hub, msg("deepseek-chat"), { "x-api-key": CALLER });
  await post(hub, msg("Qwen/Qwen3-8B"), { "x-api-key": CALLER, authorization: `Bearer ${CALLER}` });
  await post(hub, msg("openai/gpt-oss-20b"));
  const h = (s: { seen: Seen[] }, i = 0) => s.seen[i]!.headers;
  assert.equal(h(claude)["x-api-key"], KEY_A); assert.equal(h(claude)["anthropic-version"], "2023-06-01"); assert.equal(h(claude)["anthropic-beta"], "x-beta");
  assert.equal(h(deepseek)["x-api-key"], KEY_D); assert.equal(h(deepseek).authorization, `Bearer ${KEY_D}`);
  assert.equal(h(open, 0)["x-api-key"], undefined, "a route with no key variable sends no key, and not the caller's"); assert.equal(h(open, 0).authorization, undefined);
  assert.equal(h(open, 1)["x-api-key"], KEY_O); assert.equal(h(open, 1).authorization, `Bearer ${KEY_O}`);
  assert.equal(h(deepseek)["anthropic-version"], undefined, "it adds no header the caller did not send");
  for (const s of [claude, deepseek, open]) for (const one of s.seen) assert.ok(!JSON.stringify(one).includes(CALLER), "the caller's own key is not forwarded");
  // the rule itself, for an Anthropic host (no stand-in can be one): x-api-key only; any other host: x-api-key and a bearer token; no key: nothing
  assert.deepEqual(upstreamAuth("api.anthropic.com", "K"), { "x-api-key": "K" });
  assert.deepEqual(upstreamAuth("api.deepseek.com", "K"), { "x-api-key": "K", authorization: "Bearer K" });
  assert.deepEqual(upstreamAuth("localhost", undefined), {});
});

test("status codes, headers and bodies pass through unchanged, including an error and a stream in pieces", async () => {
  const limited = await backend(() => ({ status: 429, headers: { "retry-after": "7" }, body: '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}' }));
  const streamed = await backend(() => ({ headers: { "content-type": "text/event-stream" }, body: "event: message_start\ndata: {}\n\n", delayedTail: "event: message_stop\ndata: {}\n\n" }));
  const hub = await startHub({ config: parseHubConfig({ routes: [{ match: "limited-*", url: limited.url }, { match: "stream-*", url: streamed.url }] }), env: {}, port: 0 }); hubs.push(hub);
  const r = await post(hub, msg("limited-1"));
  assert.equal(r.status, 429); assert.equal(r.headers["retry-after"], "7"); assert.equal(r.text, '{"type":"error","error":{"type":"rate_limit_error","message":"slow down"}}');
  const s = await post(hub, msg("stream-1", ' "stream": true,'));
  assert.equal(s.status, 200); assert.equal(s.headers["content-type"], "text/event-stream"); assert.equal(s.text, "event: message_start\ndata: {}\n\nevent: message_stop\ndata: {}\n\n");
  // the first piece reaches the caller before the backend has finished
  const firstAt = await new Promise<{ first: number; end: number }>((done) => {
    const t0 = Date.now(); let first = 0;
    const rq = httpRequest({ host: "127.0.0.1", port: hub.port, path: "/v1/messages", method: "POST", headers: { "content-type": "application/json" } }, (res) => { res.on("data", () => { if (!first) first = Date.now() - t0; }); res.on("end", () => done({ first, end: Date.now() - t0 })); });
    rq.end(msg("stream-1", ' "stream": true,'));
  });
  assert.ok(firstAt.first < firstAt.end, "the stream is relayed as it comes, not held until the end");
});

test("an unknown model is a plain 404 that names the routes; a missing model and a body that is not JSON are 400; the backends hear nothing", async () => {
  const { claude, deepseek, open, hub } = await setup();
  const u = await post(hub, msg("gemma-3-27b"));
  assert.equal(u.status, 404); const j = JSON.parse(u.text);
  assert.equal(j.type, "error"); assert.equal(j.error.type, "not_found_error"); assert.match(j.error.message, /no route for the model "gemma-3-27b".*claude-\*, deepseek-\*, Qwen\/\*, openai\/gpt-oss-\*/);
  assert.equal((await post(hub, '{"max_tokens":5}')).status, 400);
  assert.equal((await post(hub, "not json")).status, 400);
  assert.equal(claude.seen.length + deepseek.seen.length + open.seen.length, 0);
  assert.deepEqual([hub.status().unknownModel, hub.status().badRequests], [1, 2]);
});

test("GET /v1/models lists the routes, GET /hub/status counts requests per route and nothing of any body", async () => {
  const { hub } = await setup();
  await post(hub, msg("claude-haiku-5-5")); await post(hub, msg("claude-haiku-5-5")); await post(hub, msg("Qwen/Qwen3-8B"));
  const models = await (await fetch(`http://127.0.0.1:${hub.port}/v1/models`)).json() as { data: Array<{ id: string }> };
  assert.deepEqual(models.data.map((m) => m.id), ["claude-*", "deepseek-*", "Qwen/*", "openai/gpt-oss-*"]);
  const st = await (await fetch(`http://127.0.0.1:${hub.port}/hub/status`)).json() as { routes: Array<{ match: string; requests: number; ok: number; failed: number }> };
  assert.deepEqual(st.routes.map((r) => [r.match, r.requests, r.ok, r.failed]), [["claude-*", 2, 2, 0], ["deepseek-*", 0, 0, 0], ["Qwen/*", 1, 1, 0], ["openai/gpt-oss-*", 0, 0, 0]]);
  assert.deepEqual(Object.keys(st).sort(), ["badRequests", "routes", "unknownModel"]);
  assert.ok(!JSON.stringify(st).includes("héllo"), "no body is kept");
});

test("it listens on 127.0.0.1 only and refuses a request addressed to any other name", async () => {
  const { hub } = await setup();
  assert.equal(hub.host, "127.0.0.1");
  const status = await new Promise<number>((done) => { const rq = httpRequest({ host: "127.0.0.1", port: hub.port, path: "/v1/models", headers: { host: "evil.example:80" } }, (res) => { res.resume(); done(res.statusCode ?? 0); }); rq.end(); });
  assert.equal(status, 403);
});

test("a key variable that is not set stops the start and the message names the variable; a loopback route needs no key", async () => {
  const b = await backend(ok("x"));
  const remote = parseHubConfig({ routes: [{ match: "claude-*", url: "https://api.anthropic.com", keyEnv: "HUB_UNSET_KEY" }] });
  await assert.rejects(startHub({ config: remote, env: {}, port: 0 }), (e: Error) => /environment variable HUB_UNSET_KEY is not set/.test(e.message) && /claude-\*/.test(e.message));
  const local = parseHubConfig({ routes: [{ match: "Qwen/*", url: b.url, keyEnv: "HUB_UNSET_KEY" }] });
  const hub = await startHub({ config: local, env: {}, port: 0 }); hubs.push(hub);
  await post(hub, msg("Qwen/Qwen3-8B"));
  assert.equal(b.seen[0]!.headers["x-api-key"], undefined, "no key was set, none is sent");
  assert.throws(() => parseHubConfig({ routes: [{ match: "claude-*", url: "https://api.anthropic.com" }] }), /needs a keyEnv/);
});

test("a config cannot hold a key, and the refusal never repeats what was written", () => {
  for (const bad of [
    { routes: [{ match: "claude-*", url: "https://api.anthropic.com", key: KEY_A }] },
    { routes: [{ match: "claude-*", url: "https://api.anthropic.com", keyEnv: KEY_A }] },
    { routes: [{ match: "claude-*", url: `https://user:${KEY_A}@api.anthropic.com`, keyEnv: "K" }] },
    { routes: [{ match: "claude-*", url: "https://api.anthropic.com", [KEY_A]: "x" }] },
  ]) assert.throws(() => parseHubConfig(bad), (e: Error) => !e.message.includes(KEY_A) && e.message.length > 20);
  assert.throws(() => parseHubConfig({ routes: [] }), /at least one route/);
  assert.throws(() => parseHubConfig({ routes: [{ match: "x", url: "ftp://h" }] }), /http or https/);
});

test("the keys are in no output: not in the start lines, an error, a 502, the models list, the status, or the stop line", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-hub-")), b = await backend(ok("x"));
  const cfg = join(dir, "hub.json");
  writeFileSync(cfg, JSON.stringify({ routes: [{ match: "claude-*", url: b.url, keyEnv: "HUB_KEY_A" }, { match: "dead-*", url: "http://127.0.0.1:1", keyEnv: "HUB_KEY_D" }] }));
  const lines: string[] = [], ac = new AbortController();
  const running = hubCmd({ config: cfg, port: "0" }, { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { HUB_KEY_A: KEY_A, HUB_KEY_D: KEY_D }, signal: ac.signal });
  let port = 0;
  for (let i = 0; i < 100 && !port; i++) { await new Promise((r) => setTimeout(r, 20)); port = Number(/127\.0\.0\.1:(\d+) \(this/.exec(lines.join("\n"))?.[1] ?? 0); }
  assert.ok(port, "the hub started");
  const seen: string[] = [];
  const hit = async (path: string, init?: RequestInit) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, init); seen.push(`${r.status} ${await r.text()}`); return r.status; };
  const post1 = (model: string) => hit("/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": CALLER }, body: msg(model) });
  assert.equal(await post1("claude-haiku-5-5"), 200); assert.equal(await post1("dead-1"), 502); assert.equal(await post1("nothing"), 404);
  await hit("/v1/models"); await hit("/hub/status");
  ac.abort(); assert.equal(await running, 0);
  const all = [...lines, ...seen, JSON.stringify(b.seen[0]!.url)].join("\n");
  for (const k of [KEY_A, KEY_D, CALLER]) assert.ok(!all.includes(k), "a key appeared in an output");
  assert.match(all, /key from HUB_KEY_A: set/); assert.match(seen[1]!, /could not get an answer from the server for dead-\* \(127\.0\.0\.1:1\): ECONNREFUSED/);
  assert.match(lines.at(-1)!, /hub stopped\. requests per route: claude-\* 1 \(0 failed\); dead-\* 1 \(1 failed\); unknown model 1/);
});

test("the command refuses a missing config, an unset key and a bad port in plain words", async () => {
  const lines: string[] = [], io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: {}, cwd: "." };
  assert.equal(await main(["society", "cohort", "hub"], io), 2); assert.match(lines.join("\n"), /--config <hub\.json>/);
  const dir = mkdtempSync(join(tmpdir(), "asp-hub-cfg-")), cfg = join(dir, "hub.json");
  writeFileSync(cfg, JSON.stringify({ routes: [{ match: "claude-*", url: "https://api.anthropic.com", keyEnv: "HUB_UNSET_KEY" }] }));
  lines.length = 0; assert.equal(await main(["society", "cohort", "hub", "--config", cfg, "--port", "0"], io), 2); assert.match(lines.join("\n"), /HUB_UNSET_KEY is not set/);
  lines.length = 0; assert.equal(await main(["society", "cohort", "hub", "--config", cfg, "--port", "99999"], io), 2); assert.match(lines.join("\n"), /--port is a whole number/);
});
