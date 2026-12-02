// The live100 phase (two runs of 100 agents: baseline and --random-names) and the deletion of a model's weights after its last phase. Stand-in vllm, no GPU.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { LIVE100_OVERHEAD_MIN, live100Gate, live100Minutes, phaseMinutes } from "./planning.mjs";
import { downloadModel, l1Verdict, liveArgs100, readSchedule, runSession } from "./session.mjs";
import { stopServer } from "./serve.mjs";
import { freePort, sandbox } from "./test/helpers.mjs";
import { POD_DIR, readJsonl, recordOf } from "./lib.mjs";

/** Stand-ins for the phase executors: they record their calls and advance a fake clock one minute per phase. */
function stubs({ failOnce, secPerCall = 20, offers = 12 } = {}) {
  const calls = [], args100 = [], clock = { t: Date.parse("2026-12-03T00:00:00Z") }, failed = new Set();
  const adv = () => { clock.t += 60_000; };
  const step = (name) => async (label) => {
    calls.push(`${label}/${name}`);
    if (failOnce === `${label}/${name}` && !failed.has(failOnce)) { failed.add(failOnce); throw new Error("stand-in failure"); }
    adv();
    return name === "battery" ? { decode: { tpsPerRequest: 40, tpsAggregate: 320, secPerCall } } : {};
  };
  const deps = {
    noGpuLog: true, now: () => clock.t, download: step("download"), serveCheck: step("serve+check"), battery: step("battery"), ensure: async () => {},
    live: async (label, n) => { calls.push(`${label}/live.run${n}`); adv(); return {}; },
    live100: async (label, n, o) => { calls.push(`${label}/live100.run${n}`); args100.push({ n, ...o }); adv(); return {}; },
    fp8: async (label) => { calls.push(`${label}/fp8`); return { alreadyFp8: false }; },
    readLive: async () => [{ refused: 8, pile: 5, offers }, { refused: 2, pile: 3, offers }, { refused: 9, pile: 4, offers }],
    stop: async () => { calls.push("stop"); return "stopped"; }, planned: () => 1,
  };
  return { calls, args100, deps };
}
const PH = ["download", "serve+check", "battery", "live1", "live100", "stop"];
const model = (label, extra = {}, phases = PH) => ({ label, phases, ...extra });
async function go(models, { st = stubs(), top = {}, hours = 8, deps = {}, opts = {} } = {}) {
  const r = await runSession({ scheduleData: { gpus: 1, ...top, models }, hours, price: 4, say: () => {}, ...opts }, { ...st.deps, ...deps });
  return { r, st };
}

test("live100Minutes: clamp(ceil(2 x 8 calls x measured seconds per call / 60 x 1.3), 8, 30); the planner's figures are as the owner was told", () => {
  assert.equal(live100Minutes(1), 8, "never under 8"); assert.equal(live100Minutes(20), 8);
  assert.equal(live100Minutes(45), Math.ceil(((2 * 8 * 45) / 60) * 1.3)); assert.equal(live100Minutes(45), 16);
  assert.equal(live100Minutes(60), 21); assert.equal(live100Minutes(500), 30, "never over 30");
  const flag = (l) => phaseMinutes(l).live100Flag;
  assert.equal(flag("gpt-oss-20b"), 8);
  assert.ok(flag("nemotron-3-nano") >= 8 && flag("gpt-oss-120b") >= flag("nemotron-3-nano") && flag("qwen3-8-27b") >= flag("gpt-oss-120b"), "bigger and slower models get more minutes, in the planner's order");
  const m = phaseMinutes("gpt-oss-20b", { measuredSec: { "gpt-oss-20b": 45 } });
  assert.equal(m.live100Flag, 16); assert.equal(m.live100, 2 * (16 + LIVE100_OVERHEAD_MIN), "two runs, each its flag minutes plus 3 minutes of start and wind-down");
});

test("the 100-agent command: the ladder's flags, --max-agents 100, half sponsored and half key-only, the local model, --random-names only on the second run", () => {
  const base = liveArgs100("gpt-oss-20b", { agents: 100, minutes: 8, port: 31234 }).join(" ");
  assert.equal(base, "--local --max-agents 100 --kinds sponsored:50,key-only:50 --model openai/gpt-oss-20b --model-price openai/gpt-oss-20b=0/0 --provider-url http://127.0.0.1:31234 --api-key-env ASP_LOCAL --reply-tokens 4000 --record-prompts --budget-usd 1.5 --total-usd 25 --minutes 8 --seed 20261124 --signals all --signals-text --library --lessons --assess --agenda --games --hard-jobs --guide-mode half");
  assert.ok(!/--orientation|--markers|--random-names|--arrivals/.test(base), "the ladder leaves out orientation and markers; the baseline has no random names");
  assert.ok(liveArgs100("gpt-oss-20b", { agents: 100, minutes: 8, randomNames: true }).join(" ").endsWith("--guide-mode half --random-names"));
  const fewer = liveArgs100("olmo-3-7b", { agents: 41, minutes: 12 }).join(" ");
  assert.match(fewer, /--kinds sponsored:21,key-only:20 .*--reply-tokens 2000 .*--minutes 12 /); assert.ok(!fewer.includes("--max-agents"), "up to 50 agents needs no --max-agents");
  assert.ok(!/sk-|KEY=|TOKEN/.test(base));
});

test("live100 runs after live1: two runs (baseline, then --random-names), --minutes from the measured seconds per call, 100 agents, a marker for each; the guard counts them", async () => {
  sandbox();
  const { r, st } = await go([model("gpt-oss-20b")], { st: stubs({ secPerCall: 45 }), deps: { planned: undefined } });
  assert.equal(r.ok, true);
  assert.deepEqual(st.calls.filter((c) => /live/.test(c)), ["gpt-oss-20b/live.run1", "gpt-oss-20b/live.run2", "gpt-oss-20b/live.run3", "gpt-oss-20b/live100.run1", "gpt-oss-20b/live100.run2"], "after live1, before stop");
  assert.deepEqual(st.args100, [{ n: 1, agents: 100, minutes: 16, randomNames: false }, { n: 2, agents: 100, minutes: 16, randomNames: true }]);
  for (const k of ["gpt-oss-20b/live100", "gpt-oss-20b/live100.run1", "gpt-oss-20b/live100.run2"]) assert.ok(r.state.done[k], k);
  assert.equal(r.state.done["gpt-oss-20b/live100"].info.measuredSpeed, true);
  assert.equal(r.remaining.length, 0);
  const start = readJsonl(join(process.env.POD_LOGS, "session-log.jsonl")).find((e) => e.event === "phase-start" && e.phase === "live100");
  assert.ok(Math.abs(start.plannedMin - 2 * (16 + LIVE100_OVERHEAD_MIN)) < 1e-9, "the guard plans the two runs at the measured speed plus their overhead");
});

test("without a measured battery, live100 uses the planner's seconds per call", async () => {
  sandbox();
  const { r } = await go([model("gpt-oss-20b", {}, ["download", "serve+check", "live1", "live100", "stop"])]);
  assert.equal(r.state.done["gpt-oss-20b/live100"].info.measuredSpeed, false);
  assert.equal(r.state.done["gpt-oss-20b/live100"].info.minutesFlag, phaseMinutes("gpt-oss-20b").live100Flag);
});

test("the gate: live1 not read, fewer than 3 offers, a model that does not fit and an fp8-only model are each left out with a plain reason; an agents number or allowFp8 lets them in", async () => {
  const rows = [
    ["live1 is not in the schedule", model("gpt-oss-20b", {}, ["download", "serve+check", "live100", "stop"]), {}, false, /live1 was not read/],
    ["a run with 2 offers", model("gpt-oss-20b"), { offers: 2 }, false, /at least 3 offers/],
    ["does not fit 100 agents (gemma-4-31b)", model("gemma-4-31b"), {}, false, /do not fit one H200/],
    ["fp8-only, not allowed (llama-3-1-8b)", model("llama-3-1-8b"), {}, false, /compressed to 8 bits/],
    ["an agents number for a model that does not fit", model("gemma-4-31b", { agents: 40 }), {}, true, null],
    ["fp8-only, allowed for the model", model("llama-3-1-8b", { allowFp8: true }), {}, true, null],
    ["fits", model("nemotron-3-nano"), {}, true, null],
  ];
  for (const [what, m, sOpt, runs, why] of rows) {
    sandbox();
    const { r, st } = await go([m], { st: stubs(sOpt) });
    assert.equal(st.calls.some((c) => /live100\.run/.test(c)), runs, what);
    if (!runs) assert.match(r.state.done[`${m.label}/live100`]?.info.skippedBecause ?? r.state.skipped.find((x) => x.phase === "live100")?.reason, why, what);
  }
  sandbox();
  const a = await go([model("gemma-4-31b", { agents: 40 })]);
  assert.deepEqual(a.st.args100.map((x) => x.agents), [40, 40], "the schedule's agents number is used");
  const f = (obj) => { const p = join(process.env.POD_LOGS, "..", "s2.json"); writeFileSync(p, JSON.stringify(obj)); return p; };
  assert.throws(() => readSchedule(f({ models: [{ label: "gpt-oss-20b", agents: 500 }] })), /agents/);
  assert.equal(readSchedule(f({ allowFp8: true, models: [{ label: "llama-3-1-8b", agents: 50, allowFp8: true }] })).allowFp8, true);
  assert.equal(live100Gate("gpt-oss-20b", {}, { read: 3, offersOk: true }).run, true);
  assert.equal(live100Gate("gpt-oss-20b", {}, { read: 1, offersOk: true }).run, false, "one run read is not enough to say it offers");
  assert.equal(live100Gate("llama-3-1-8b", {}, { read: 3, offersOk: true }, { allowFp8: true }).fp8, true);
});

test("l1Verdict records whether every run read had at least 3 offers", () => {
  assert.equal(l1Verdict([{ refused: 5, pile: 5, offers: 9 }, { refused: 4, pile: 4, offers: 3 }]).offersOk, true);
  const low = l1Verdict([{ refused: 5, pile: 5, offers: 9 }, { refused: 4, pile: 4, offers: 2 }]);
  assert.equal(low.offersOk, false); assert.match(low.offersNote, /1 of 2 runs gave fewer than 3 offers \(9, 2\)/);
});

test("an fp8-only model with allowFp8: restarted with 8-bit weights before the runs, marked a compressed copy, and the server stopped after so later phases restart the full model", async () => {
  sandbox();
  const { r, st } = await go([model("llama-3-1-8b", {}, ["download", "serve+check", "live1", "live100", "stop"])], { top: { allowFp8: true } });
  assert.deepEqual(st.calls.filter((c) => /fp8|live100|stop/.test(c)), ["llama-3-1-8b/fp8", "llama-3-1-8b/live100.run1", "llama-3-1-8b/live100.run2", "stop", "stop"]);
  assert.equal(r.state.done["llama-3-1-8b/live100"].info.compressedCopy, true); assert.match(r.state.done["llama-3-1-8b/live100"].info.note, /compressed copy/);
});

test("--resume between the two 100-agent runs makes only the second; a finished live100 is not run again", async () => {
  sandbox();
  const first = stubs(); let n = 0;
  const { r } = await go([model("gpt-oss-20b")], { st: first, deps: { live100: async (label, i) => { first.calls.push(`${label}/live100.run${i}`); if (++n === 2) throw new Error("the pod lost its network"); return {}; } } });
  assert.equal(r.ok, false); assert.ok(r.state.done["gpt-oss-20b/live100.run1"] && !r.state.done["gpt-oss-20b/live100.run2"] && !r.state.done["gpt-oss-20b/live100"]);
  const s2 = stubs(), { r: r2 } = await go([model("gpt-oss-20b")], { st: s2, opts: { resume: true } });
  assert.deepEqual(s2.calls.filter((c) => /live100/.test(c)), ["gpt-oss-20b/live100.run2"]);
  assert.deepEqual(s2.args100.map((x) => x.randomNames), [true], "the run left over is the random-names run");
  const s3 = stubs(); await go([model("gpt-oss-20b")], { st: s3, opts: { resume: true } });
  assert.deepEqual(s3.calls.filter((c) => /live100/.test(c)), []);
  assert.equal(r2.remaining.length, 0);
});

test("the budget guard counts the 100-agent runs: a live100 that would pass the budget is skipped and listed, and stop still runs", async () => {
  sandbox();
  const s = stubs(), { r } = await go([model("gpt-oss-20b")], { st: s, hours: 3, deps: { planned: (l, p) => (p === "live100" ? 200 : 1) } });
  assert.ok(!s.calls.some((c) => /live100\.run/.test(c)));
  assert.ok(r.state.skipped.some((x) => x.phase === "live100" && /would pass the budget/.test(x.reason)));
  assert.match(r.summary, /REMAINING \(not done\): gpt-oss-20b\/live100/);
  assert.ok(s.calls.includes("stop"));
});

// ---- weights: deleted after a label's last phase unless --keep-weights
async function withWeights(label, m, o = {}) {
  const sb = sandbox();
  await downloadModel(label, { say: () => {} });
  const dir = join(sb.HF_HOME, "hub", `models--${recordOf(label).hf.replace("/", "--")}`);
  assert.ok(existsSync(dir));
  const x = await go([m], o);
  return { ...x, gone: !existsSync(dir) };
}
test("weights are deleted after the label's last phase by default; --keep-weights and a schedule's keepWeights keep them", async () => {
  let x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"));
  assert.equal(x.gone, true); assert.match(x.r.state.deleted["gpt-oss-20b"], /models--openai--gpt-oss-20b/);
  assert.ok(readJsonl(join(process.env.POD_LOGS, "session-log.jsonl")).some((e) => e.event === "weights-deleted"));
  x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"), { opts: { keepWeights: true } });
  assert.equal(x.gone, false, "--keep-weights");
  x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"), { top: { keepWeights: true } });
  assert.equal(x.gone, false, "keepWeights in the schedule");
});

test("weights are NOT deleted when the label failed, when a phase of it is still to do, or when the schedule has no stop phase", async () => {
  let x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"), { st: stubs({ failOnce: "gpt-oss-20b/battery" }) });
  assert.equal(x.gone, false, "failed");
  x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"), { deps: { planned: (l, p) => (p === "live100" ? 900 : 1) } });
  assert.equal(x.gone, false, "live100 was skipped for time: still to do, and a resume would have to download again"); assert.match(x.r.summary, /REMAINING/);
  x = await withWeights("gpt-oss-20b", model("gpt-oss-20b", {}, ["download", "serve+check", "battery"]));
  assert.equal(x.gone, false, "no stop phase: the server may still be using the files");
  x = await withWeights("gpt-oss-20b", model("gpt-oss-20b"), { st: stubs({ offers: 1 }) });
  assert.equal(x.gone, true, "a live100 that the gate decided against is finished, not pending");
});

test("the example schedule has the owner's families first and deletes weights by default", () => {
  const s = readSchedule(join(POD_DIR, "schedule.example.json"));
  assert.deepEqual(s.models.slice(0, 8).map((m) => m.label), ["gpt-oss-20b", "qwen3-8-27b", "gemma-4-31b", "inkling-2-mini", "nemotron-3-nano", "ministral-3-14b", "olmo-3-7b", "gpt-oss-120b"]);
  assert.equal(s.keepWeights, false); assert.equal(s.allowFp8, false);
  assert.ok(s.models.every((m) => m.phases.includes("live100")), "live100 is in every default phase list (the gate decides per model)");
});

test("a whole small live100 against the stand-ins: the real command reaches live.mjs with --max-agents 100, the baseline and then --random-names, in its own ASP home", async () => {
  const sb = sandbox(), port = await freePort(), lines = [];
  const readLive = async () => [{ refused: 8, pile: 5, offers: 9 }, { refused: 2, pile: 3, offers: 9 }, { refused: 9, pile: 4, offers: 9 }];
  const r = await runSession({ scheduleData: { gpus: 1, keepWeights: true, models: [{ label: "gpt-oss-20b", phases: PH, samples: 2 }] }, hours: 8, price: 4.5, port, say: (l) => lines.push(l) }, { readLive, noGpuLog: true });
  assert.equal(r.ok, true, lines.join("\n"));
  const lives = sb.jsonl(sb.FAKE_LIVE_ARGV_LOG);
  assert.equal(lives.length, 5);
  const big = lives.slice(3), at = (a, f) => a.argv[a.argv.indexOf(f) + 1];
  assert.equal(at(big[0], "--max-agents"), "100"); assert.equal(at(big[0], "--kinds"), "sponsored:50,key-only:50"); assert.ok(Number(at(big[0], "--minutes")) >= 8);
  assert.ok(!big[0].argv.includes("--random-names") && big[1].argv.includes("--random-names"));
  assert.ok(big[0].home.replaceAll("\\", "/").includes("/live100/gpt-oss-20b/asp-home"), "its own ASP home, apart from the 10-agent runs");
  assert.ok(!lives[0].home.replaceAll("\\", "/").includes("/live100/"));
  await stopServer({ graceMs: 2000 });
});
