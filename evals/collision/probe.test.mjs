// node --test evals/collision/*.test.mjs
// The probe's changes to a captured moment do exactly what their names say, and its arithmetic is right. The replay test runs the recorded run's command again (about a minute, no key, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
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

test("against a server that speaks the messages API but is not Anthropic's (as a model on a rented machine is): plain requests, the key only in the header, the answers read, the key written nowhere", { timeout: 120_000 }, async () => {
  const SECRET = "mock-secret-for-the-test-123", seen = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const body = JSON.parse(raw);
      seen.push({ url: req.url, key: req.headers["x-api-key"], system: typeof body.system, cache: raw.includes("cache_control"), tools: body.tools.length, max: body.max_tokens });
      const ids = jobsIn({ messages: body.messages });
      const pick = [...ids].find(([, p]) => p.startsWith(FOCAL)) ?? [...ids][0];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "msg_mock", type: "message", role: "assistant", model: "mock", stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 },
        content: [{ type: "tool_use", id: "toolu_mock", name: "mcp__society__offer_on_job", input: { job: pick[0], price: 8, plan: "a mock plan" } }] }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = mkdtempSync(join(tmpdir(), "asp-probe-mock-"));
  const args = [join(here, "probe.mjs"), "--provider-url", `http://127.0.0.1:${server.address().port}`, "--model", "qwen3:8b", "--api-key-env", "MOCK_PROBE_KEY", "--price-in", "0", "--price-out", "0", "--samples", "4", "--arms", "as-seen,whole-board,retry-as-seen", "--parallel", "1", "--out", out];
  let stdout = "";
  const code = await new Promise((resolve) => { const c = spawn(process.execPath, args, { env: { ...process.env, MOCK_PROBE_KEY: SECRET } }); c.stdout.on("data", (d) => (stdout += d)); c.stderr.on("data", (d) => (stdout += d)); c.on("close", resolve); });
  server.close();
  assert.equal(code, 0, stdout);
  assert.equal(seen.length, 12);
  assert.ok(seen.every((s) => s.url === "/v1/messages" && s.key === SECRET && s.system === "string" && !s.cache && s.tools === 57 && s.max === 1024), JSON.stringify(seen[0]));
  const files = readdirSync(out);
  assert.deepEqual(files.sort(), ["run.json", "samples.jsonl", "summary.md"]);
  for (const f of files) assert.ok(!readFileSync(join(out, f), "utf8").includes(SECRET), `${f} must not hold the key`);
  assert.ok(!stdout.includes(SECRET));
  assert.equal(readFileSync(join(out, "samples.jsonl"), "utf8").trim().split("\n").length, 12);
  assert.match(readFileSync(join(out, "summary.md"), "utf8"), /\| as-seen \|.*\| 100% \|/);
});

test("a run stopped by the cap leaves every arm with an answer, and the cap holds", { timeout: 120_000 }, async () => {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const ids = jobsIn({ messages: JSON.parse(raw).messages });
      const pick = [...ids].find(([, p]) => p.startsWith(FOCAL)) ?? [...ids][0];
      res.writeHead(200, { "content-type": "application/json" });
      // every answer reports five million input tokens: at one dollar a million that is five dollars an answer
      res.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "mock", stop_reason: "tool_use", usage: { input_tokens: 5_000_000, output_tokens: 0 },
        content: [{ type: "tool_use", id: "t", name: "mcp__society__offer_on_job", input: { job: pick[0], price: 8, plan: "p" } }] }));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const out = mkdtempSync(join(tmpdir(), "asp-probe-cap-"));
  const args = [join(here, "probe.mjs"), "--provider-url", `http://127.0.0.1:${server.address().port}`, "--model", "qwen3:8b", "--api-key-env", "MOCK_PROBE_KEY", "--price-in", "1", "--price-out", "1", "--samples", "6", "--arms", "as-seen,whole-board,retry-as-seen", "--parallel", "1", "--total-usd", "12", "--out", out];
  let stdout = "";
  const code = await new Promise((resolve) => { const c = spawn(process.execPath, args, { env: { ...process.env, MOCK_PROBE_KEY: "k" } }); c.stdout.on("data", (d) => (stdout += d)); c.stderr.on("data", (d) => (stdout += d)); c.on("close", resolve); });
  server.close();
  assert.equal(code, 0, stdout);
  assert.match(stdout, /stopped at the cap/);
  const rows = readFileSync(join(out, "samples.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual([...new Set(rows.map((r) => r.arm))].sort(), ["as-seen", "retry-as-seen", "whole-board"], "every arm has an answer");
  assert.ok(rows.length >= 2 && rows.length < 18, `${rows.length} answers`);
  assert.ok(rows.reduce((s, r) => s + r.usd, 0) <= 15.001, "at most one answer past the cap");
});

test("the replay gives the recorded outcomes: the same 16 offers and the same suggestions in all 10 refusals", { timeout: 300_000 }, () => {
  const out = join(mkdtempSync(join(tmpdir(), "asp-collision-test-")), "captures.json");
  const said = execFileSync(process.execPath, [join(here, "replay.mjs"), "--captures", out], { encoding: "utf8" });
  assert.match(said, /offers with the same job and outcome: 16 of 16; refusals with the same suggestions: 10 of 10/);
  assert.match(said, /same tool list true[^\n]*same briefing hash true/);
  assert.equal(JSON.parse(readFileSync(out, "utf8")).contexts.length, 16);
});
