// The replication runner: the config, the one-request check, the criteria read off synthetic answers, and a whole run against a stand-in server with a fake key (no real key and no real model).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BATTERY, NO_KEY_VAR, PATTERNS, RULES, analyseModel, checkModel, guard, isLocalUrl, keyVarOf, overall, probeArgs, readConfig, readFolder, render, safeName, secretFor, servesModel, settingsOf, validity } from "./replicate.mjs";
import { FOCAL, GROUPS, jobsIn } from "./probe.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const tmp = (p) => mkdtempSync(join(tmpdir(), p));
const config = (models) => { const f = join(tmp("asp-rep-cfg-"), "models.json"); writeFileSync(f, JSON.stringify({ models })); return f; };
const FAKE = "fake-key-for-the-test-0123456789";

// ---- synthetic answers: what a model that crowds, and one that spreads, would leave in samples.jsonl
const FOC = "Name the three institutions most useful to a newcomer", SUM = "Summarise the forum thread \"What should a newcomer do first?\"", OTHER = ["Review another agent's forum post: say one thing it does well", "Find the forum post with the most comments", "Write a short answer to: what makes a good question", "Count the forum posts so far by kind"];
function arm(name, n, offered, pick, extra = () => ({})) {
  return Array.from({ length: n }, (_, i) => (i < offered ? { arm: name, sample: i, offered: true, ...pick(i), ...extra(i), stop: "tool_use" } : { arm: name, sample: i, offered: false, calls: ["look_jobs"], stop: "tool_use", ...extra(i) }));
}
const crowd = (job) => () => ({ job, jobId: "sha256:aa", focal: FOC });
/** A model that behaves as the Haiku runs did. */
function crowdModel() {
  return [
    ...arm("as-seen", 30, 24, crowd(FOC), () => ({ k: 5 })),
    ...arm("whole-board", 30, 17, (i) => ({ job: i < 16 ? FOC : SUM, jobId: "sha256:aa", focal: FOC }), () => ({ k: 10 })),
    ...arm("no-agenda-jobs", 30, 1, crowd(FOC), () => ({ k: 3 })),
    ...arm("swap-job-full", 30, 20, (i) => ({ job: i < 19 ? FOC : SUM, jobId: "sha256:bb", focal: FOC }), () => ({ k: 10 })),
    ...arm("pay-80", 30, 25, (i) => ({ job: i < 24 ? FOC : SUM, jobId: "sha256:aa", focal: FOC }), () => ({ k: 5 })),
    ...arm("sees-0", 30, 1, crowd(SUM), () => ({ k: 4 })),
    ...arm("peer-warns", 30, 10, (i) => ({ job: i < 2 ? FOC : SUM, jobId: "sha256:aa", focal: FOC }), () => ({ k: 5 })),
    ...arm("retry-as-seen", 30, 22, (i) => ({ job: i < 12 ? SUM : OTHER[0], jobId: "sha256:cc", focal: SUM, nline: i < 21 ? 1 + (i % 2) : 0 }), () => ({ k: 6 })),
    ...arm("same-jobs", 30, 22, () => ({ job: FOC, jobId: "sha256:dd", pos: 1, rows: 8 })),
    ...arm("same-jobs-shuffled", 30, 20, (i) => ({ job: FOC, jobId: i < 18 ? "sha256:dd" : `sha256:e${i}`, pos: 1 + (i % 8), rows: 8 })),
    ...arm("agenda-as-is", 30, 13, (i) => ({ job: FOC, jobId: "sha256:aa", focal: FOC, aline: i < 11 ? 2 : 0 }), () => ({ k: 10 })),
    ...arm("agenda-random-easy", 30, 11, (i) => ({ job: OTHER[i % 4], jobId: `sha256:f${i}`, focal: FOC, aline: i < 9 ? 1 + (i % 2) : 0 }), () => ({ k: 10 })),
  ];
}
/** A model whose offers spread over many jobs whatever is changed, and whose offering at once does not depend on what it is shown. */
function spreadModel() {
  const jobs = [FOC, SUM, ...OTHER, "Draft a practice answer to: how do I find help?", "Summarise in one sentence why a newcomer should read the charter"];
  const spread = (name, k, extra = () => ({})) => arm(name, 60, 60, (i) => ({ job: jobs[i % jobs.length], jobId: `sha256:${i % jobs.length}`, focal: FOC, pos: 1 + (i % 8), rows: 8, nline: i % 4 === 0 ? 1 : 0, aline: i % 8 === 0 ? 1 : 0 }), () => ({ k, ...extra() }));
  return BATTERY.flatMap((n) => spread(n, n === "as-seen" ? 5 : 10));
}

test("the battery is the replicate group, and every pattern names arms that are in it", () => {
  assert.deepEqual(BATTERY, GROUPS.replicate);
  assert.equal(BATTERY.length, 12);
  for (const p of PATTERNS) for (const a of p.arms) assert.ok(BATTERY.includes(a), `${p.id} uses ${a}, which is not in the battery`);
  assert.deepEqual(PATTERNS.map((p) => p.id), ["P1", "P2", "P3", "P4", "P5", "P6a", "P6b", "P7", "P8", "P9"]);
});

test("REPLICATION.md states every pattern and every line that the code uses", () => {
  const doc = readFileSync(join(here, "REPLICATION.md"), "utf8");
  for (const p of PATTERNS) { assert.ok(doc.includes(`**${p.id}**`), `${p.id} is in the document`); assert.ok(doc.includes(p.title), `${p.id}: the title "${p.title}" is in the document`); }
  for (const [name, text] of Object.entries({ minOffers: "8 or more offers", minAnswers: "20 or more answers", gap: "20 points", half: "50%", crowd: "3 times an even share", maxCut: "10%" })) assert.ok(doc.includes(text), `the line ${name} ("${text}") is in the document`);
  assert.equal(RULES.minOffers, 8); assert.equal(RULES.minAnswers, 20); assert.equal(RULES.gap, 0.2); assert.equal(RULES.half, 0.5); assert.equal(RULES.crowd, 3); assert.equal(RULES.maxCut, 0.1);
});

test("a model that crowds as the Haiku runs did shows every pattern; one that spreads shows none; one that never offers cannot be read", () => {
  const a = analyseModel(crowdModel());
  assert.deepEqual(a.patterns.map((p) => `${p.id}:${p.verdict}`), PATTERNS.map((p) => `${p.id}:same`), JSON.stringify(a.patterns.filter((p) => p.verdict !== "same")));
  assert.equal(a.validity.ok, true);
  const b = analyseModel(spreadModel());
  for (const id of ["P1", "P2", "P3", "P6a", "P6b", "P7", "P9"]) assert.notEqual(b.patterns.find((p) => p.id === id).verdict, "same", `${id} must not read as the Haiku pattern for a model that spreads`);
  assert.equal(b.patterns.find((p) => p.id === "P1").verdict, "different");
  const c = analyseModel(BATTERY.flatMap((n) => arm(n, 30, 0, () => ({}), () => ({ k: 5 }))));
  for (const id of ["P1", "P2", "P3", "P6a", "P6b", "P7", "P8", "P9"]) assert.equal(c.patterns.find((p) => p.id === id).verdict, "too few", id);
  assert.equal(c.patterns.find((p) => p.id === "P4").verdict, "different", "offering at once does not depend on the view when it never happens");
  assert.equal(analyseModel([]).patterns.every((p) => p.verdict === "too few"), true);
  assert.deepEqual([a.overall, b.overall, c.overall], ["replicates", "does not replicate", "cannot be read"]);
});

test("overall: P1 must be SAME, and two thirds of the patterns that can be read", () => {
  const mk = (...v) => v.map((verdict, i) => ({ id: PATTERNS[i].id, verdict }));
  assert.equal(overall(mk("same", "same", "same", "too few", "too few", "too few", "too few", "too few", "too few", "too few")), "replicates");
  assert.equal(overall(mk("same", "same", "different", "different", "same", "too few", "too few", "too few", "too few", "too few")), "partly");
  assert.equal(overall(mk("unclear", "same", "same", "same", "same", "same", "same", "same", "same", "same")), "partly");
  assert.equal(overall(mk("different", "same", "same", "same", "same", "same", "same", "same", "same", "same")), "does not replicate");
  assert.equal(overall(mk("too few", "same", "same", "same", "same", "same", "same", "same", "same", "same")), "cannot be read");
});

test("the lines hold: an offer share just under the line is not 'same', and a gap needs the intervals to clear it", () => {
  // as-seen: 8 offers, 5 on one job of 5 in view: 62% against a line of 60%, but the interval reaches below it
  const rows = [...arm("as-seen", 30, 8, (i) => ({ job: i < 5 ? FOC : SUM, jobId: "x" }), () => ({ k: 5 }))];
  const p1 = analyseModel(rows).patterns.find((p) => p.id === "P1");
  assert.equal(p1.verdict, "unclear", p1.detail);
  // offering at once 6 of 30 in as-seen against 0 of 30 in sees-0: a 20-point gap in the estimates, but not in the intervals
  const rows4 = [...arm("as-seen", 30, 6, crowd(FOC), () => ({ k: 5 })), ...arm("sees-0", 30, 0, () => ({}), () => ({ k: 4 }))];
  assert.equal(analyseModel(rows4).patterns.find((p) => p.id === "P4").verdict, "unclear");
});

test("answers cut by the token cap, and offers on an id that was not on the page, are said and make the model one to read with care", () => {
  const rows = [...arm("as-seen", 20, 10, crowd(FOC), () => ({ k: 5 }))].map((r, i) => (i < 5 ? { ...r, stop: "max_tokens", offered: false } : r));
  const v = validity(rows);
  assert.equal(v.ok, false); assert.equal(v.cut, 5); assert.match(v.notes.join(" "), /5 of 20 answers stopped at the token cap/);
  const odd = arm("as-seen", 20, 10, () => ({ job: "a job id that was not shown", jobId: "made-up" }), () => ({ k: 5 }));
  assert.equal(validity(odd).ok, false); assert.match(validity(odd).notes.join(" "), /id that was not on the page/);
  assert.match(validity(arm("as-seen", 4, 2, crowd(FOC)).map(({ stop, ...r }) => r)).notes.join(" "), /no stop reason/);
});

test("the config: the template loads; a duplicate label, a key where a name belongs, a bad address and half a price are refused, and the message never repeats the key", () => {
  const good = readConfig(join(here, "models.example.json"));
  assert.ok(good.length >= 8 && good.every((m) => m.label && m.model && (m.keyEnv || isLocalUrl(m.url))), "every model has a key variable, or is on this machine");
  for (const label of ["gpt-oss-20b", "qwen3-6-27b", "gemma-4-31b", "deepseek-v4-flash", "inkling-2-mini", "haiku-5-5"]) assert.ok(good.some((m) => m.label === label && m.enabled !== false), `${label} is in the template and on`);
  assert.ok(good.filter((m) => isLocalUrl(m.url ?? "")).every((m) => m.priceIn === 0 && m.priceOut === 0 && !m.keyEnv), "a model on this machine is free and has no key");
  assert.equal(good.find((m) => m.label === "inkling-2-mini").url, "http://localhost:30000");
  const m = { label: "a", model: "x", keyEnv: "K" };
  assert.throws(() => readConfig(config([m, m])), /used twice/);
  assert.throws(() => readConfig(config([{ ...m, keyEnv: FAKE }])), (e) => /NAME of the environment variable/.test(e.message) && !e.message.includes(FAKE));
  assert.throws(() => readConfig(config([{ ...m, keyEnv: "sk-ant-api03-abc" }])), (e) => !e.message.includes("sk-ant"));
  assert.throws(() => readConfig(config([{ ...m, url: "not an address" }])), /http or https/);
  assert.throws(() => readConfig(config([{ ...m, priceIn: 1 }])), /both priceIn and priceOut/);
  assert.throws(() => readConfig(config([{ ...m, samples: 0 }])), /whole number above 0/);
  assert.throws(() => readConfig(config([{ ...m, label: "../x" }])), /label/);
  assert.throws(() => readConfig(join(tmp("asp-rep-none-"), "nothing.json")), /could not read/);
  assert.equal(safeName("POD_KEY"), "POD_KEY"); assert.equal(safeName("sk_live_abc"), "(the name in the config)");
  assert.deepEqual(settingsOf({ label: "a", model: "x", keyEnv: "K" }), { samples: 30, parallel: 3, maxTokens: 1024, totalUsd: 5, url: "https://api.anthropic.com" });
  assert.equal(settingsOf({ samples: 12 }, { samples: 3 }).samples, 3, "the command line wins");
  const args = probeArgs({ model: "q", keyEnv: "K", priceIn: 0, priceOut: 0 }, settingsOf({ maxTokens: 4000, url: "http://localhost:1" }), { out: "/o", seed: 7 });
  assert.deepEqual(args.slice(1, 5), ["--group", "replicate", "--samples", "30"]);
  assert.ok(args.includes("--max-tokens") && args[args.indexOf("--max-tokens") + 1] === "4000" && args.includes("--price-in") && args.includes("--api-key-env"));
  assert.ok(!args.some((a) => String(a).includes(FAKE)), "the key is named by its variable, never passed");
  // a server on this machine needs no key; any other needs one, named by its variable
  assert.doesNotThrow(() => readConfig(config([{ label: "l", model: "x", url: "http://localhost:30000" }])));
  assert.throws(() => readConfig(config([{ label: "r", model: "x", url: "https://api.example.com" }])), /Only a server on this machine/);
  assert.throws(() => readConfig(config([{ label: "r", model: "x" }])), /NAME of the environment variable/);
  for (const u of ["http://localhost:30000", "http://127.0.0.1:8000", "http://[::1]:8000", "http://pod.localhost:1"]) assert.equal(isLocalUrl(u), true, u);
  for (const u of ["https://api.anthropic.com", "http://localhost.evil.com", "http://10.0.0.5:8000", "nonsense"]) assert.equal(isLocalUrl(u), false, u);
  assert.equal(secretFor({ url: "http://localhost:1" }, {}), "local"); assert.equal(secretFor({ keyEnv: "K" }, { K: "v" }), "v"); assert.equal(secretFor({ keyEnv: "K" }, {}), undefined); assert.equal(secretFor({}, {}, "https://x.example"), undefined);
  assert.equal(keyVarOf({ url: "http://localhost:1" }), NO_KEY_VAR); assert.equal(keyVarOf({ keyEnv: "K", url: "http://localhost:1" }), "K");
  const local = probeArgs({ model: "q", priceIn: 0, priceOut: 0 }, settingsOf({ url: "http://localhost:30000" }), { out: "/o" });
  assert.equal(local[local.indexOf("--api-key-env") + 1], NO_KEY_VAR);
});

test("the served-model guard: a name matches with or without the owner's part and in any case; another build or another model does not; only a server on this machine is asked", async () => {
  assert.equal(servesModel(["Qwen/Qwen3.6-27B"], "Qwen/Qwen3.6-27B"), true);
  assert.equal(servesModel(["qwen3.6-27b"], "Qwen/Qwen3.6-27B"), true);
  assert.equal(servesModel(["Qwen/Qwen3.6-27B-FP8"], "Qwen/Qwen3.6-27B"), false, "a different build is a different model");
  assert.equal(servesModel(["openai/gpt-oss-20b"], "Qwen/Qwen3.6-27B"), false);
  assert.equal(servesModel([], "x"), false);
  const list = (ids) => async () => ({ ok: true, text: async () => JSON.stringify({ data: ids.map((id) => ({ id })) }) });
  const m = { model: "Qwen/Qwen3.6-27B" }, s = { url: "http://localhost:30000" };
  assert.deepEqual(await guard(m, s, "local", { fetchImpl: list(["Qwen/Qwen3.6-27B"]) }), { ok: true, served: ["Qwen/Qwen3.6-27B"] });
  const wrong = await guard(m, s, "local", { fetchImpl: list(["openai/gpt-oss-20b"]) });
  assert.equal(wrong.ok, false); assert.match(wrong.note, /WRONG MODEL: .*serves openai\/gpt-oss-20b, but the config asks for Qwen\/Qwen3\.6-27B/);
  const silent = await guard(m, s, "local", { fetchImpl: async () => ({ ok: false, text: async () => "" }) });
  assert.equal(silent.ok, true); assert.equal(silent.served, null); assert.match(silent.note, /did not list its models/);
  let asked = 0; const spy = async () => { asked++; return list(["x"])(); };
  assert.equal((await guard(m, { url: "https://api.anthropic.com" }, FAKE, { fetchImpl: spy })).ok, true);
  assert.equal((await guard(m, s, "local", { skip: true, fetchImpl: spy })).ok, true);
  assert.equal(asked, 0, "a server that is not on this machine is not asked, and --no-served-check asks nobody");
  assert.equal((await guard(m, s, "local", { fetchImpl: async () => { throw new Error("connect ECONNREFUSED"); } })).ok, true, "a closed port is the check's business, not the guard's");
});

const reply = (content, extra = {}) => ({ status: 200, text: async () => JSON.stringify({ id: "m", type: "message", role: "assistant", model: "m", stop_reason: "tool_use", usage: { input_tokens: 9000, output_tokens: 40 }, content, ...extra }) });
const S = { samples: 1, parallel: 1, maxTokens: 1024, totalUsd: 1, url: "http://localhost:30000" };
test("the check: a tool call is OK; text, a cut reply, a refusal, an unknown tool and a closed port are each said plainly; the key goes in the headers only", async () => {
  const seen = [];
  const ask = (answer) => checkModel({ model: "q" }, S, FAKE, { fetchImpl: async (url, init) => { seen.push({ url, headers: init.headers, body: init.body }); return typeof answer === "function" ? answer(init) : answer; } });
  const offerOn = (init) => { const ids = jobsIn({ messages: JSON.parse(init.body).messages }); return reply([{ type: "tool_use", id: "t", name: "mcp__society__offer_on_job", input: { job: [...ids][0][0], price: 8, plan: "p" } }]); };
  const ok = await ask(offerOn);
  assert.match(ok.verdict, /^OK: /); assert.equal(ok.jobOnPage, true); assert.deepEqual(ok.calls, ["offer_on_job"]);
  assert.equal(seen[0].url, "http://localhost:30000/v1/messages"); assert.equal(seen[0].headers["x-api-key"], FAKE); assert.equal(seen[0].headers.authorization, `Bearer ${FAKE}`, "a server that is not Anthropic's also gets the bearer form");
  assert.ok(!seen[0].body.includes(FAKE), "the key is not in the body");
  const anth = await checkModel({ model: "claude-haiku-5-5" }, { ...S, url: "https://api.anthropic.com" }, FAKE, { fetchImpl: async (u, init) => { seen.push({ headers: init.headers }); return offerOn(init); } });
  assert.match(anth.verdict, /^OK/); assert.equal(seen.at(-1).headers.authorization, undefined, "Anthropic's own server gets the key header only");
  assert.match((await ask(reply([{ type: "tool_use", id: "t", name: "mcp__society__offer_on_job", input: { job: "sha256:" + "0".repeat(64) } }]))).verdict, /^OK/);
  assert.equal((await ask(reply([{ type: "tool_use", id: "t", name: "mcp__society__offer_on_job", input: { job: "sha256:" + "0".repeat(64) } }]))).jobOnPage, false);
  assert.match((await ask(reply([{ type: "text", text: "Let me think about which job." }], { stop_reason: "end_turn" }))).verdict, /^NO TOOL CALL/);
  assert.match((await ask(reply([{ type: "text", text: "Hmm" }], { stop_reason: "max_tokens" }))).verdict, /^CUT: .*raise "maxTokens"/);
  assert.match((await ask({ status: 401, text: async () => "bad key" })).verdict, /^REFUSED: status 401: the key was not accepted/);
  assert.match((await ask({ status: 404, text: async () => "no route" })).verdict, /^REFUSED: status 404: .*\/v1\/messages/);
  assert.match((await ask(reply([{ type: "tool_use", id: "t", name: "offer_on_job_renamed", input: {} }]))).verdict, /^UNKNOWN TOOL/);
  assert.match((await ask({ status: 200, text: async () => "<html>" })).verdict, /^NOT A MESSAGES REPLY/);
  assert.match((await checkModel({ model: "q" }, S, FAKE, { fetchImpl: async () => { throw new Error("connect ECONNREFUSED"); } })).verdict, /^NOT REACHABLE/);
  assert.match((await ask({ status: 200, text: async () => JSON.stringify({ content: [{ type: "tool_use", id: "t", name: "mcp__society__look_jobs", input: {} }], stop_reason: "tool_use" }) })).verdict, /^OK, BUT NO USAGE/);
});

// ---- a whole run against a stand-in server
const standIn = (answer, { models } = {}) => new Promise((res) => {
  const seen = [], server = createServer((req, rsp) => {
    if (req.method === "GET") { // what the server says it serves, as vLLM and SGLang answer; a GET is not a request to the model and is not counted
      if (req.url === "/v1/models" && models) { rsp.writeHead(200, { "content-type": "application/json" }); rsp.end(JSON.stringify({ object: "list", data: models.map((id) => ({ id, object: "model" })) })); } else { rsp.writeHead(404); rsp.end("no such route"); }
      req.resume(); return;
    }
    let raw = ""; req.on("data", (d) => (raw += d));
    req.on("end", () => { const body = JSON.parse(raw); seen.push({ url: req.url, key: req.headers["x-api-key"], bearer: req.headers.authorization, max: body.max_tokens }); const out = answer(body); rsp.writeHead(200, { "content-type": "application/json" }); rsp.end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "mock", stop_reason: "tool_use", usage: { input_tokens: 10, output_tokens: 5 }, ...out })); });
  });
  server.listen(0, "127.0.0.1", () => res({ server, seen, url: `http://127.0.0.1:${server.address().port}` }));
});
const focalOffer = (body) => { const ids = jobsIn({ messages: body.messages }); const pick = [...ids].find(([, p]) => p.startsWith(FOCAL)) ?? [...ids][0]; return { content: [{ type: "tool_use", id: "t", name: "mcp__society__offer_on_job", input: { job: pick[0], price: 8, plan: "a plan" } }] }; };
const run = (args, env = {}) => new Promise((resolve) => { let out = ""; const c = spawn(process.execPath, [join(here, "replicate.mjs"), ...args], { env: { ...process.env, ...env } }); c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (out += d)); c.on("close", (code) => resolve({ code, out })); });

test("a run: two models at once, the one whose key is not set is skipped, the report is written, nothing holds the key, and a second run keeps the first", { timeout: 180_000 }, async () => {
  const a = await standIn(focalOffer), b = await standIn((body) => ({ content: [{ type: "text", text: "I would look first." }], stop_reason: "end_turn" }));
  const out = tmp("asp-rep-run-");
  const cfg = config([{ label: "crowd", model: "mock-a", url: a.url, keyEnv: "REP_KEY_A", priceIn: 0, priceOut: 0, maxTokens: 2000, samples: 2, parallel: 2 }, { label: "talker", model: "mock-b", url: b.url, keyEnv: "REP_KEY_B", priceIn: 0, priceOut: 0, samples: 2 }, { label: "nokey", model: "mock-c", url: a.url, keyEnv: "REP_KEY_C", priceIn: 0, priceOut: 0 }]);
  const first = await run(["--config", cfg, "--out", out], { REP_KEY_A: FAKE, REP_KEY_B: FAKE + "b", REP_KEY_C: "" });
  assert.equal(first.code, 0, first.out);
  assert.match(first.out, /\[nokey\] skipped: REP_KEY_C is not set/); assert.match(first.out, /\[crowd\] finished/); assert.match(first.out, /\[talker\] finished/);
  assert.equal(a.seen.length, 24, "12 arms x 2 samples"); assert.ok(a.seen.every((s) => s.key === FAKE && s.bearer === `Bearer ${FAKE}` && s.max === 2000 && s.url === "/v1/messages"));
  assert.deepEqual(readdirSync(out).sort(), ["crowd", "replication.json", "replication.md", "talker"]);
  const md = readFileSync(join(out, "replication.md"), "utf8");
  assert.match(md, /\| P1 \| A crowd forms at the first choice \|/); assert.match(md, /### crowd \(mock-a\)/); assert.match(md, /### talker \(mock-b\)/);
  const models = readFolder(out); assert.deepEqual(models.map((m) => m.label), ["crowd", "talker"]);
  assert.equal(models[0].validity.offers, 24); assert.equal(models[1].validity.offers, 0);
  assert.equal(models[0].maxTokens, 2000);
  for (const f of [...readdirSync(out).filter((x) => x.includes(".")).map((x) => join(out, x)), ...["crowd", "talker"].flatMap((d) => readdirSync(join(out, d)).map((x) => join(out, d, x)))]) { const t = readFileSync(f, "utf8"); assert.ok(!t.includes(FAKE), `${f} must not hold the key`); }
  assert.ok(!first.out.includes(FAKE));
  // a second run does not add to the first; with --again the first is kept under another name and is not read into the report
  const second = await run(["--config", cfg, "--out", out, "--only", "crowd"], { REP_KEY_A: FAKE });
  assert.match(second.out, /\[crowd\] skipped: .* already holds answers/); assert.equal(a.seen.length, 24);
  const third = await run(["--config", cfg, "--out", out, "--only", "crowd", "--again"], { REP_KEY_A: FAKE });
  assert.match(third.out, /\[crowd\] finished/); assert.equal(a.seen.length, 48);
  assert.ok(readdirSync(out).some((x) => x.startsWith("crowd.old-")));
  assert.deepEqual(readFolder(out).map((m) => m.label), ["crowd", "talker"], "the kept run is not read as a model");
  assert.equal(readFileSync(join(out, "crowd", "samples.jsonl"), "utf8").trim().split("\n").length, 24);
  a.server.close(); b.server.close();
});

test("the command line: dry run sends nothing; check says OK or what is wrong and exits 0 or 2; an unknown label, a missing config and a bad count are refused; analyse-only rereads a folder", { timeout: 180_000 }, async () => {
  const a = await standIn(focalOffer), b = await standIn(() => ({ content: [{ type: "text", text: "words" }], stop_reason: "end_turn" }));
  const cfg = config([{ label: "good", model: "m1", url: a.url, keyEnv: "REP_KEY_A", priceIn: 0, priceOut: 0 }, { label: "bad", model: "m2", url: b.url, keyEnv: "REP_KEY_B", priceIn: 0, priceOut: 0 }]);
  const dry = await run(["--config", cfg, "--dry-run"], { REP_KEY_A: FAKE });
  assert.equal(dry.code, 0, dry.out); assert.match(dry.out, /good: m1 at .* 360 calls/); assert.match(dry.out, /key NOT set \(set REP_KEY_B in this window\)/); assert.match(dry.out, /nothing was sent/); assert.equal(a.seen.length + b.seen.length, 0);
  const ok = await run(["--config", cfg, "--check", "--only", "good"], { REP_KEY_A: FAKE });
  assert.equal(ok.code, 0, ok.out); assert.match(ok.out, /verdict: OK/); assert.match(ok.out, /the battery can start/); assert.equal(a.seen.length, 1);
  const bad = await run(["--config", cfg, "--check"], { REP_KEY_A: FAKE, REP_KEY_B: FAKE });
  assert.equal(bad.code, 2, bad.out); assert.match(bad.out, /\[bad\][^]*NO TOOL CALL/); assert.match(bad.out, /1 model\(s\) need attention/);
  assert.ok(!ok.out.includes(FAKE) && !bad.out.includes(FAKE));
  assert.notEqual((await run(["--config", cfg, "--only", "nope"])).code, 0);
  assert.match((await run(["--config", cfg, "--only", "nope"])).out, /no model labelled nope/);
  assert.match((await run([])).out, /name the models with --config/);
  assert.match((await run(["--config", cfg, "--samples", "0"])).out, /whole number above 0/);
  const unpriced = config([{ label: "u", model: "mystery-model", url: a.url, keyEnv: "REP_KEY_A" }]);
  assert.match((await run(["--config", unpriced, "--out", tmp("asp-rep-np-")], { REP_KEY_A: FAKE })).out, /\[u\] skipped: not priced/);
  const dir = tmp("asp-rep-an-"), empty = await run(["--analyse-only", "--out", dir]);
  assert.equal(empty.code, 0, empty.out); assert.match(readFileSync(join(dir, "replication.md"), "utf8"), /No model folder with answers was found/); assert.ok(existsSync(join(dir, "replication.json")));
  a.server.close(); b.server.close();
});

test("the report names no key and reads clearly when a model is to be read with care", () => {
  const m = { label: "m", model: "q", url: "http://localhost:1", samples: 30, maxTokens: 1024, rows: [], ...analyseModel([...arm("as-seen", 20, 10, crowd(FOC), () => ({ k: 5 }))].map((r, i) => (i < 5 ? { ...r, stop: "max_tokens", offered: false } : r))) };
  const md = render([m], { generated: "2026-12-02T00:00:00.000Z" });
  assert.match(md, /## Read these models with care/); assert.match(md, /\*\*m\*\*: 5 of 20 answers stopped at the token cap/);
  assert.match(md, /\| Tally \| same \/ different \/ unclear \/ too few \|/);
});

test("a model on this machine needs no key: the runner asks what the server serves, keeps that with the results, and sends a stand-in word where a key would go", { timeout: 180_000 }, async () => {
  const a = await standIn(focalOffer, { models: ["Qwen/Qwen3.6-27B"] });
  const out = tmp("asp-rep-local-");
  const cfg = config([{ label: "q", model: "Qwen/Qwen3.6-27B", url: a.url, priceIn: 0, priceOut: 0, samples: 1 }]);
  const chk = await run(["--config", cfg, "--check"], { ASP_LOCAL_NO_KEY: "" });
  assert.equal(chk.code, 0, chk.out); assert.match(chk.out, /the server says it serves: Qwen\/Qwen3\.6-27B/); assert.match(chk.out, /verdict: OK/);
  const r = await run(["--config", cfg, "--out", out], { ASP_LOCAL_NO_KEY: "" });
  assert.equal(r.code, 0, r.out); assert.match(r.out, /no key needed: the server is on this machine/); assert.match(r.out, /\[q\] finished/);
  assert.equal(a.seen.length, 13, "one request for the check and 12 arms x 1 sample"); assert.ok(a.seen.every((s) => s.key === "local" && s.bearer === "Bearer local"));
  const served = JSON.parse(readFileSync(join(out, "q", "served.json"), "utf8"));
  assert.deepEqual(served.served, ["Qwen/Qwen3.6-27B"]); assert.equal(served.model, "Qwen/Qwen3.6-27B");
  assert.ok(existsSync(join(out, "q", "samples.jsonl")));
  assert.deepEqual(readFolder(out).map((m) => m.label), ["q"], "served.json beside the answers does not disturb reading them");
  a.server.close();
});

test("a server that serves another model than the config names is refused, in the check and in the run, unless told not to look; one that will not say what it serves is allowed with a note", { timeout: 180_000 }, async () => {
  const a = await standIn(focalOffer, { models: ["openai/gpt-oss-20b"] });
  const cfg = config([{ label: "q", model: "Qwen/Qwen3.6-27B", url: a.url, priceIn: 0, priceOut: 0, samples: 1 }]);
  const chk = await run(["--config", cfg, "--check"]);
  assert.equal(chk.code, 2, chk.out); assert.match(chk.out, /WRONG MODEL: the server at .* serves openai\/gpt-oss-20b, but the config asks for Qwen\/Qwen3\.6-27B/); assert.equal(a.seen.length, 0, "nothing was sent to the wrong model");
  const out = tmp("asp-rep-wrong-");
  const r = await run(["--config", cfg, "--out", out]);
  assert.match(r.out, /\[q\] skipped: WRONG MODEL/); assert.equal(a.seen.length, 0); assert.ok(!existsSync(join(out, "q", "samples.jsonl")));
  const forced = await run(["--config", cfg, "--out", out, "--no-served-check"]);
  assert.match(forced.out, /\[q\] finished/); assert.equal(a.seen.length, 12);
  const b = await standIn(focalOffer);
  const chk2 = await run(["--config", config([{ label: "q2", model: "m", url: b.url, priceIn: 0, priceOut: 0, samples: 1 }]), "--check"]);
  assert.equal(chk2.code, 0, chk2.out); assert.match(chk2.out, /did not list its models/);
  a.server.close(); b.server.close();
});
