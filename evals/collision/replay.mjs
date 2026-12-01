// Re-runs the recorded cohort run's own command, on this branch's code (the code of the run plus one opt-in hook), against a stand-in model that plays back each agent's recorded moves in the recorded order.
// It needs no key and no network. It checks that the same offers are accepted and refused, with the same suggestions, and it keeps the exact request each agent's model saw just before it offered on a job,
// so probe.mjs can put the same moment to a real model. See evals/collision/README.md.
//   node evals/collision/replay.mjs [--fixture <file>] [--captures <file>] [--full-results] [--job-slots] [--keep]
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { didKeyFromPublicKey, publicKeyFromSeed } from "@agent-social/asp-core";
import { voiceOf, voiceText } from "../../packages/asp-cli/src/cohort/voice.ts";
import { studyHooks } from "../../packages/asp-cli/src/cohort/world.ts";
import { main } from "../../packages/asp-cli/src/cli.ts";

const here = dirname(fileURLToPath(import.meta.url));
const { values: v } = parseArgs({ options: {
  fixture: { type: "string", default: join(here, "fixtures", "r3-first-seconds.json") },
  captures: { type: "string" },
  "full-results": { type: "boolean" }, "job-slots": { type: "boolean" }, keep: { type: "boolean" }, quiet: { type: "boolean" },
} });
const fixture = JSON.parse(readFileSync(v.fixture, "utf8"));
const say = (s) => { if (!v.quiet) console.log(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. A throwaway key for each agent whose identity-derived voice is the recorded agent's voice (the voice is part of the system prompt).
const seeds = fixture.agents.map((a) => {
  const want = JSON.stringify(voiceOf(a.did));
  for (let i = 0; i < 3_000_000; i++) {
    const seed = new Uint8Array(createHash("sha256").update(`asp-collision-replay:${a.handle}:${i}`).digest());
    if (JSON.stringify(voiceOf(didKeyFromPublicKey(publicKeyFromSeed(seed)))) === want) return seed;
  }
  throw new Error(`no key found with the voice of ${a.handle}`);
});
studyHooks.seedFor = (n) => (n >= 0 ? seeds[n] : undefined);
// As in the run, each tool result is cut at 2,000 characters; --full-results sends them whole, for the comparison arm.
if (v["full-results"]) studyHooks.maxResultChars = 100_000;
const capturesFile = v.captures ?? join(here, "captures", v["full-results"] ? "r3-full-results.json" : v["job-slots"] ? "r3-job-slots.json" : "r3.json");
const persona = new Map(fixture.agents.map((a) => [a.handle, voiceText(voiceOf(a.did))]));

// 2. The stand-in model. It releases the recorded replies one at a time, in the order the recorded run made them.
const turnOf = new Map(fixture.turns.map((t) => [`${t.agent}|${t.turn}`, t]));
const order = fixture.turns.map((t) => `${t.agent}|${t.turn}`);
const strip = (p) => String(p ?? "").replace(/^\[starter\] /, "");
const seen = { job: new Map(), post: new Map(), contractByJob: new Map(), offerIds: new Map() };
const unj = (s) => { try { return JSON.parse(`"${s}"`); } catch { return s; } };
function learn(body) {
  for (const m of body.messages) {
    const blocks = Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }];
    for (const b of blocks) {
      if (m.role === "assistant" && b.type === "tool_use" && b.name === "mcp__society__offer_on_job") seen.offerIds.set(b.id, b.input.job);
      const text = b.type === "tool_result" ? String(b.content) : b.type === "text" ? String(b.text) : "";
      if (!text) continue;
      for (const x of text.matchAll(/"job":"(sha256:[0-9a-f]{64})"[^{}]*?"purpose":"((?:\\.|[^"\\])*)"/g)) seen.job.set(x[1], strip(unj(x[2])));
      for (const x of text.matchAll(/(?:a job: |can do: |; )"(.{8,120}?)" pays \d+[^(]{0,80}\(offer_on_job (sha256:[0-9a-f]{64})\)/g)) if (!seen.job.has(x[2])) seen.job.set(x[2], strip(x[1]));
      for (const x of text.matchAll(/"id":"(sha256:[0-9a-f]{64})"[^{}]*?"title":"((?:\\.|[^"\\])*)"/g)) seen.post.set(unj(x[2]), x[1]);
      const c = /contract is (sha256:[0-9a-f]{64})/.exec(text);
      if (c && b.type === "tool_result" && seen.offerIds.has(b.tool_use_id)) seen.contractByJob.set(seen.offerIds.get(b.tool_use_id), c[1]);
    }
  }
}
const missing = [];
function newJobFor(recorded) {
  const want = strip(fixture.jobs[recorded]?.purpose);
  if (!want) return undefined;
  let best, len = 0;
  for (const [id, shown] of seen.job) if (shown.length > len && want.startsWith(shown)) { best = id; len = shown.length; }
  return best;
}
function translate(input) {
  return JSON.parse(JSON.stringify(input).replace(/sha256:[0-9a-f]{64}/g, (id) => {
    if (fixture.jobs[id]) { const n = newJobFor(id); if (n) return n; missing.push(`job ${strip(fixture.jobs[id].purpose).slice(0, 40)}`); return id; }
    if (fixture.posts[id]) { const n = seen.post.get(fixture.posts[id]); if (n) return n; missing.push(`post ${fixture.posts[id]}`); return id; }
    if (fixture.contracts[id]) { const n = seen.contractByJob.get(newJobFor(fixture.contracts[id])); if (n) return n; missing.push("contract"); return id; }
    return id;
  }));
}
const base = (agent, turn) => ({ id: `msg_replay_${agent}_${turn}`, type: "message", role: "assistant", model: fixture.start.model, stop_sequence: null });
const pauseReply = (agent, turn) => ({ ...base(agent, turn), content: [{ type: "text", text: "(The replay of this agent ends here.)" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } });
const recordedReply = (t) => ({
  ...base(t.agent, t.turn), stop_reason: "tool_use",
  content: t.calls.map((c, i) => ({ type: "tool_use", id: `toolu_${t.agent}_${t.turn}_${i}`, name: `mcp__society__${c.tool}`, input: translate(c.input) })),
  usage: { input_tokens: t.reply?.tokensIn ?? 100, output_tokens: t.reply?.tokensOut ?? 50 },
});

const counts = new Map(), pending = new Map(), onNext = new Map(), captures = [];
let pumping = false, finished = false;
const skipped = [];
async function pump() {
  pumping = true;
  for (const key of order) {
    const until = Date.now() + 8000;
    while (!pending.has(key) && Date.now() < until) await sleep(5);
    if (!pending.has(key)) { skipped.push(key); continue; }
    const agent = key.split("|")[0];
    const next = new Promise((r) => onNext.set(agent, r));
    pending.get(key)(); pending.delete(key);
    await Promise.race([next, sleep(1500)]);
  }
  finished = true;
  for (const [k, release] of pending) { release(); pending.delete(k); }
}
const server = createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    const body = JSON.parse(raw);
    const system = Array.isArray(body.system) ? body.system.map((b) => b.text).join("\n") : String(body.system);
    const agent = [...persona].find(([, p]) => system.includes(p))?.[0];
    if (!agent) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: "the replay does not know this agent" } })); return; }
    const turn = (counts.get(agent) ?? 0) + 1; counts.set(agent, turn);
    onNext.get(agent)?.(); onNext.delete(agent);
    learn(body);
    const key = `${agent}|${turn}`, t = turnOf.get(key);
    const send = (reply) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(reply)); };
    if (!t || finished) return send(pauseReply(agent, turn));
    if (t.calls.some((c) => c.tool === "offer_on_job")) captures.push({ agent, turn, system: body.system, messages: body.messages, tools: body.tools });
    await new Promise((release) => { pending.set(key, release); if (!pumping) void pump(); });
    send(recordedReply(t));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}`;

// 3. The recorded run's command (flags as recorded in the run's start event and the owner's plan), with the stand-in as the provider.
const home = mkdtempSync(join(tmpdir(), "asp-collision-"));
const kinds = []; for (const a of fixture.agents) { const k = a.kind ?? "sponsored"; if (kinds.at(-1)?.[0] === k) kinds.at(-1)[1]++; else kinds.push([k, 1]); }
const argv = ["society", "cohort", "--local", "--kinds", kinds.map(([k, n]) => `${k}:${n}`).join(","), "--model", fixture.start.model, "--api-key-env", "ASP_REPLAY_KEY", "--budget-usd", String(fixture.start.capUsdPerAgent), "--total-usd", String(fixture.start.capUsdTotal), "--minutes", "1", "--provider-url", url, "--seed", "20261124", "--signals", "all", "--signals-text", "--orientation", "--markers", "--library", "--lessons", "--assess", "--agenda", "--games", "--hard-jobs", "--guide-mode", "half", ...(v["job-slots"] ? ["--job-slots"] : [])];
const log = [];
say(`replaying ${fixture.source.run} (first ${fixture.source.seconds} s, ${fixture.turns.length} recorded turns of ${fixture.agents.length} agents); this takes about a minute`);
const code = await main(argv, { out: (l) => log.push(l), err: (l) => log.push(l), env: { ASP_HOME: home, ASP_REPLAY_KEY: "replay-no-key" }, cwd: home });
server.close();
if (code !== 0) { console.error(log.join("\n")); throw new Error(`the replay run ended with code ${code}`); }

// 4. Read the replayed run the same way the recorded one was read, and compare.
const cohortDir = join(home, "cohort");
const runDir = join(cohortDir, readdirSync(cohortDir).find((d) => d.startsWith("cohort-")));
const again = join(home, "replayed.json");
execFileSync(process.execPath, [join(here, "extract.mjs"), "--run", runDir, "--out", again, "--seconds", "60"], { stdio: "pipe" });
const replayed = JSON.parse(readFileSync(again, "utf8"));
const offersOf = (f) => new Map(f.turns.flatMap((t) => t.calls.map((c, i) => [t, c, i])).filter(([, c]) => c.tool === "offer_on_job").map(([t, c, i]) => [`${t.agent} T${t.turn}.${i}`, {
  agent: t.agent, turn: t.turn, ok: c.ok, job: strip(f.jobs[c.input.job]?.purpose).slice(0, 55), price: c.input.price,
  suggested: [...String(c.result ?? "").matchAll(/(?:can do: |; )"(.{8,70}?)" pays/g)].map((m) => m[1].slice(0, 40)),
}]));
const want = offersOf(fixture), got = offersOf(replayed);
let sameOutcome = 0, sameSuggest = 0, refusals = 0;
const rows = [];
for (const [k, w] of want) {
  const g = got.get(k);
  const ok = !!g && g.ok === w.ok && g.job === w.job;
  if (ok) sameOutcome++;
  if (!w.ok) { refusals++; if (g && JSON.stringify(g.suggested) === JSON.stringify(w.suggested)) sameSuggest++; }
  rows.push(`${ok ? "same" : "DIFF"}  ${k.padEnd(14)} ${w.ok ? "accepted" : "refused "} -> ${g ? (g.ok ? "accepted" : "refused ") : "missing "}  ${w.job}`);
}
const start = readFileSync(join(runDir, "trace.jsonl"), "utf8").split("\n").map((l) => l && JSON.parse(l)).find((e) => e && e.t === "start");
const fidelity = { sameToolNames: JSON.stringify(start.tools) === JSON.stringify(fixture.start.tools), toolChars: [fixture.start.toolChars, start.toolChars], sameBriefing: start.briefingSha256 === fixture.start.briefingSha256, voices: !!start.voices };
say(rows.join("\n"));
say(`\noffers with the same job and outcome: ${sameOutcome} of ${want.size}; refusals with the same suggestions: ${sameSuggest} of ${refusals}`);
say(`setup: same tool list ${fidelity.sameToolNames} (characters ${fidelity.toolChars.join(" vs ")}); same briefing hash ${fidelity.sameBriefing}; voices on ${fidelity.voices}`);
if (skipped.length) say(`recorded turns not reached: ${skipped.join(", ")}`);
if (missing.length) say(`ids not translated: ${[...new Set(missing)].join("; ")}`);

// 5. Keep the request each offering model saw (the exact moment of choice), for probe.mjs.
const tools = captures[0]?.tools;
mkdirSync(dirname(capturesFile), { recursive: true });
const refusedBefore = (c) => fixture.turns.some((t) => t.agent === c.agent && t.turn < c.turn && t.calls.some((x) => x.tool === "offer_on_job" && !x.ok));
writeFileSync(capturesFile, JSON.stringify({ source: fixture.source, jobSlots: !!v["job-slots"], fullResults: !!v["full-results"], model: fixture.start.model, tools,
  contexts: captures.map(({ tools: _t, ...c }) => ({ ...c, kind: refusedBefore(c) ? "after-refusal" : "first-offer", recordedChoice: strip(fixture.jobs[turnOf.get(`${c.agent}|${c.turn}`).calls.find((x) => x.tool === "offer_on_job").input.job]?.purpose) })) }, null, 1) + "\n");
say(`kept ${captures.length} moments of choice in ${capturesFile}`);
if (v.keep) say(`replayed run folder: ${runDir}`); else rmSync(home, { recursive: true, force: true });
process.exitCode = sameOutcome === want.size && sameSuggest === refusals ? 0 : 1;
