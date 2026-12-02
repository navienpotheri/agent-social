// serve.mjs against the stand-in vllm: start, wait, stop touch only their own process; parser autodiscovery; the remedies; the failure messages.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { serveLabel, startServer, stopServer, ensureServer, main } from "./serve.mjs";
import { servedIds } from "./lib.mjs";
import { bystander, freePort, sandbox, waitFor } from "./test/helpers.mjs";

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const common = async () => ({ port: await freePort(), pollMs: 100, timeoutS: 30 });

test("start waits for /health and /v1/models, stop ends only the process the kit started and leaves a bystander alone", async () => {
  const sb = sandbox(), by = bystander();
  try {
    const o = await common();
    const r = await startServer("gpt-oss-20b", { ...o, candidate: { tool: "openai", reasoning: "openai_gptoss" } });
    assert.equal(r.ok, true, r.message);
    assert.deepEqual(r.served, ["openai/gpt-oss-20b"]);
    const rec = JSON.parse(readFileSync(join(sb.POD_LOGS, "serve.pid.json"), "utf8"));
    assert.equal(rec.pid, r.pid); assert.equal(rec.label, "gpt-oss-20b");
    assert.ok(pidAlive(r.pid) && by.alive());
    const said = await stopServer({ graceMs: 5000 });
    assert.match(said, /stopped the server for gpt-oss-20b/);
    assert.ok(await waitFor(() => !pidAlive(r.pid)), "the server's process is gone");
    assert.equal(await servedIds(o.port), null);
    assert.ok(by.alive(), "the bystander process was not touched");
    assert.ok(!existsSync(join(sb.POD_LOGS, "serve.pid.json")), "the pid file is removed");
  } finally { by.end(); await stopServer({ graceMs: 2000 }); }
});

test("stop with no pid file, or with a pid file whose process is gone, ends nothing and says so", async () => {
  const sb = sandbox(), by = bystander();
  try {
    assert.match(await stopServer(), /nothing to stop/);
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(sb.POD_LOGS, { recursive: true });
    writeFileSync(join(sb.POD_LOGS, "serve.pid.json"), JSON.stringify({ pid: 2 ** 22 + 12345, label: "x" }));
    assert.match(await stopServer(), /was not running; pid file removed/);
    assert.ok(by.alive());
  } finally { by.end(); }
});

test("a port that something else already answers on is refused and left alone", async () => {
  sandbox();
  const port = await freePort(), other = createServer((q, s) => { s.writeHead(200, { "content-type": "application/json" }); s.end(JSON.stringify({ data: [{ id: "someone-elses-model" }] })); });
  await new Promise((r) => other.listen(port, "127.0.0.1", r));
  try {
    const r = await startServer("gpt-oss-20b", { port, pollMs: 100, timeoutS: 5, candidate: { tool: "openai" } });
    assert.equal(r.ok, false); assert.equal(r.kind, "busy"); assert.match(r.message, /NOT touching it/);
    assert.deepEqual(await servedIds(port), ["someone-elses-model"], "the other server still answers");
  } finally { other.close(); }
});

test("autodiscovery: the first parser gives no tool call, the second does; the winning flags are written", async () => {
  const sb = sandbox({ FAKE_VLLM_BAD_PARSERS: "qwen3_coder" }), by = bystander(), lines = [];
  try {
    const o = await common();
    const r = await serveLabel("qwen3-6-27b", o, (l) => lines.push(l));
    assert.equal(r.ok, true, r.message);
    assert.equal(r.flags.parser.tool, "hermes", "the second candidate won");
    assert.equal(r.flags.candidateIndex, 1);
    const starts = sb.argv().map((a) => a.argv[a.argv.indexOf("--tool-call-parser") + 1]);
    assert.deepEqual(starts, ["qwen3_coder", "hermes"], "one start for each candidate, in order");
    assert.ok(lines.some((l) => /verdict: NO TOOL CALL/.test(l)), "the first verdict was reported");
    const f = JSON.parse(readFileSync(join(sb.POD_LOGS, "qwen3-6-27b.flags.json"), "utf8"));
    assert.equal(f.parser.tool, "hermes"); assert.equal(f.parser.reasoning, "qwen3"); assert.match(f.command, /--tool-call-parser hermes/); assert.match(f.check.verdict, /^OK/);
    assert.ok(!JSON.stringify(f).match(/HF_TOKEN|hf_[A-Za-z0-9]{10}|Bearer|api[_-]?key/i), "no token in the flags");
    assert.deepEqual(await servedIds(o.port), ["Qwen/Qwen3.6-27B"], "the winner is left running");
    assert.ok(by.alive());
  } finally { by.end(); await stopServer({ graceMs: 2000 }); }
});

test("autodiscovery: a parser name the server does not know moves on to the next candidate without trying any remedy", async () => {
  const sb = sandbox({ FAKE_VLLM_UNKNOWN_PARSERS: "qwen3_coder" });
  try {
    const o = await common(), r = await serveLabel("qwen3-6-27b", o);
    assert.equal(r.ok, true, r.message);
    assert.equal(r.flags.parser.tool, "hermes");
    assert.equal(sb.argv().length, 2, "no remedy restart in between");
    assert.deepEqual(r.attempts.map((a) => a.kind ?? "ok"), ["parser", "ok"]);
  } finally { await stopServer({ graceMs: 2000 }); }
});

test("when no candidate works the message says so and nothing is left running", async () => {
  const sb = sandbox({ FAKE_VLLM_BAD_PARSERS: "qwen3_coder,hermes" });
  const o = await common(), r = await serveLabel("qwen3-6-27b", o);
  assert.equal(r.ok, false); assert.match(r.message, /GAVE UP: no candidate parser gave a tool call|NO TOOL CALL/);
  assert.equal(sb.argv().length, 2);
  assert.equal(await servedIds(o.port), null);
  assert.ok(!existsSync(join(sb.POD_LOGS, "qwen3-6-27b.flags.json")));
});

test("out of memory: each remedy is tried in order, added to the ones before, until the server loads", async () => {
  const sb = sandbox({ FAKE_VLLM_OOM_UNLESS: "kv-fp8" }), lines = [];
  try {
    const o = await common(), r = await serveLabel("qwen3-6-27b", o, (l) => lines.push(l));
    assert.equal(r.ok, true, r.message);
    const runs = sb.argv().map((a) => ({ mml: a.argv[a.argv.indexOf("--max-model-len") + 1], kv: a.argv.includes("--kv-cache-dtype") ? a.argv[a.argv.indexOf("--kv-cache-dtype") + 1] : undefined }));
    assert.deepEqual(runs, [{ mml: "65536", kv: undefined }, { mml: "32768", kv: undefined }, { mml: "32768", kv: "fp8" }]);
    assert.deepEqual(r.flags.remedies, ["shorter-context", "kv-fp8"]);
    assert.ok(lines.some((l) => /OUT OF MEMORY/.test(l)), "it says it is memory");
    assert.ok(lines.some((l) => /Trying the next remedy: store the attention cache in 8 bits/.test(l)));
  } finally { await stopServer({ graceMs: 2000 }); }
});

test("an early exit names the cause: out of memory after every remedy, or a load failure, with the tail of the server log", async () => {
  let sb = sandbox({ FAKE_VLLM_EXIT_EARLY: "oom" });
  let o = await common(), r = await serveLabel("qwen3-6-27b", o);
  assert.equal(r.ok, false);
  assert.match(r.message, /GAVE UP: OUT OF MEMORY/);
  assert.match(r.message, /after every remedy \(shorter-context, kv-fp8, weights-fp8\)/);
  assert.match(r.message, /torch\.OutOfMemoryError/, "the log tail is in the message");
  assert.equal(sb.argv().length, 4, "the first try and three remedies, and no second parser");
  sb = sandbox({ FAKE_VLLM_EXIT_EARLY: "load" });
  o = await common(); r = await serveLabel("qwen3-6-27b", o);
  assert.equal(r.ok, false); assert.match(r.message, /LOAD FAILURE/); assert.match(r.message, /Can't load the configuration/);
});

test("a server that never answers is ended at the timeout", async () => {
  const sb = sandbox({ FAKE_VLLM_START_DELAY_MS: "60000" });
  const port = await freePort(), r = await startServer("gpt-oss-20b", { port, pollMs: 100, timeoutS: 1.5, candidate: { tool: "openai" } });
  assert.equal(r.ok, false); assert.equal(r.kind, "timeout"); assert.match(r.message, /did not answer within/);
  const rec = join(sb.POD_LOGS, "serve.pid.json");
  assert.ok(!existsSync(rec), "the child was ended and the pid file removed");
});

test("ensureServer reuses a server that already serves the model, and restarts from the saved flags when it is gone", async () => {
  const sb = sandbox();
  try {
    const o = await common();
    assert.equal((await serveLabel("gpt-oss-20b", o)).ok, true);
    assert.equal((await ensureServer("gpt-oss-20b", o)).reused, true);
    assert.equal(sb.argv().length, 1, "no second start");
    await stopServer({ graceMs: 3000 });
    const again = await ensureServer("gpt-oss-20b", o);
    assert.equal(again.ok, true, again.message); assert.equal(again.reused, false);
    assert.equal(sb.argv().length, 2); assert.deepEqual(sb.argv()[1].argv, sb.argv()[0].argv, "the same command as the one that passed the check");
  } finally { await stopServer({ graceMs: 2000 }); }
});

test("the command line: --print shows every candidate and starts nothing; stop is a command", async () => {
  const sb = sandbox(), out = [];
  assert.equal(await main(["qwen3-6-27b", "--print", "--vendor-sampling"], { out: (l) => out.push(l) }), 0);
  assert.equal(out.length, 2); assert.ok(out.every((l) => l.startsWith("vllm serve Qwen/Qwen3.6-27B") && !l.includes("--generation-config")));
  assert.equal(sb.argv().length, 0);
  const o2 = []; await main(["stop"], { out: (l) => o2.push(l) }); assert.match(o2[0], /nothing to stop/);
  await assert.rejects(() => main(["no-such-model", "--print"], { out: () => {} }), /no model called no-such-model/);
});
