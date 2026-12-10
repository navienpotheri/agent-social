// capture.mjs and the capture phase of session.mjs: the options per family, where the recorded prompts are, the smoke test's number, the phase's place in the order, its budget and prerequisite, and its failure.
// The capture tool itself (evals/activations/capture.py) is not run here: it needs a model. These tests only show that the session asks for it correctly.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CAPTURE_PROMPTS, captureArgs, captureFamily, maxVerifyDiff, parseGpuMemory, requestFolder, waitForGpuFree } from "./capture.mjs";
import { POD_DIR, recordOf } from "./lib.mjs";
import { DEFAULT_PHASES, NEEDS, PHASES, captureMinutes, phaseMinutes } from "./planning.mjs";
import { readSchedule, runCapture, runSession } from "./session.mjs";
import { sandbox } from "./test/helpers.mjs";

const quiet = () => ({ say: () => {} });

test("each family gets its own options (POD.md section 5): gpt-oss eager attention and a token cap, the router file only where there is a router, a dense Qwen the plain set", () => {
  assert.equal(captureFamily("gpt-oss-20b"), "gpt-oss");
  assert.equal(captureFamily("gpt-oss-120b"), "gpt-oss");
  assert.equal(captureFamily("nemotron-3-nano"), "nemotron");
  assert.equal(captureFamily("inkling-2-mini"), "inkling");
  for (const l of ["qwen3-8-27b", "qwen3-6-27b", "olmo-3-7b", "ministral-3-14b", "gemma-4-31b"]) assert.equal(captureFamily(l), "decoder", l);
  const full = captureArgs("gpt-oss-20b", { model: "openai/gpt-oss-20b", requests: "/r", out: "/o" });
  assert.deepEqual(full.slice(0, 6), ["-m", "evals.activations.capture", "--model", "openai/gpt-oss-20b", "--requests", "/r"]);
  const at = (a, k) => a[a.indexOf(k) + 1];
  assert.equal(at(full, "--attn-implementation"), "eager");
  assert.equal(at(full, "--max-tokens"), "8000");
  assert.match(at(full, "--kinds"), /router/);
  assert.equal(at(full, "--max-prompts"), String(CAPTURE_PROMPTS));
  for (const f of ["--resume", "--drop-partials"]) assert.ok(full.includes(f), f);
  assert.equal(at(full, "--model-dtype"), "bfloat16");
  const dense = captureArgs("qwen3-8-27b", { model: "Qwen/Qwen3.8-27B", requests: "/r", out: "/o", maxPrompts: 40 });
  assert.doesNotMatch(at(dense, "--kinds"), /router/);
  assert.equal(at(dense, "--max-prompts"), "40");
  assert.ok(!dense.includes("--attn-implementation"));
  assert.match(at(captureArgs("nemotron-3-nano", { model: "m", requests: "/r", out: "/o" }), "--kinds"), /mixer_out/);
  assert.ok(captureArgs("inkling-2-mini", { model: "m", requests: "/r", out: "/o" }).includes("--trust-remote-code"));
});

test("the smoke test is three prompts, few layers, one kind and the exact-choice check; a gpt-oss smoke keeps its eager attention", () => {
  const s = captureArgs("gpt-oss-20b", { model: "openai/gpt-oss-20b", requests: "/r", out: "/o-smoke", smoke: true });
  const at = (k) => s[s.indexOf(k) + 1];
  assert.equal(at("--max-prompts"), "3");
  assert.equal(at("--layers"), "every:8");
  assert.equal(at("--kinds"), "resid_post");
  assert.equal(at("--verify-choices"), "3");
  assert.equal(at("--choices"), "on");
  assert.equal(at("--attn-implementation"), "eager");
  assert.ok(!s.includes("--resume") && !s.includes("--drop-partials"));
});

test("the recorded prompts are found in the first run that has them; none gives undefined", () => {
  const dir = mkdtempSync(join(tmpdir(), "cap-req-"));
  assert.equal(requestFolder(dir, "gpt-oss-20b"), undefined);
  const base = join(dir, "live", "gpt-oss-20b", "asp-home", "cohort");
  mkdirSync(join(base, "cohort-001", "agents", "a1"), { recursive: true }); // a run with no recorded prompts
  assert.equal(requestFolder(dir, "gpt-oss-20b"), undefined);
  mkdirSync(join(base, "cohort-002", "agents", "a2"), { recursive: true });
  writeFileSync(join(base, "cohort-002", "agents", "a2", "turns.jsonl"), "{}\n");
  mkdirSync(join(base, "cohort-003", "agents", "a3"), { recursive: true });
  writeFileSync(join(base, "cohort-003", "agents", "a3", "turns.jsonl"), "{}\n");
  assert.equal(requestFolder(dir, "gpt-oss-20b"), join(base, "cohort-002"));
});

test("the smoke test's exact-choice number is the largest one in choices.jsonl; lines without it and broken lines are ignored", () => {
  assert.equal(maxVerifyDiff('{"verify_max_abs_logprob_diff":0.02}\n\nnot json\n{"x":1}\n{"verify_max_abs_logprob_diff":0.31}\n'), 0.31);
  assert.equal(maxVerifyDiff('{"x":1}\n'), undefined);
  assert.equal(maxVerifyDiff(""), undefined);
});

test("planning: capture runs after live2 and before stop, needs live1, is not in a model's default phases, and has a time guess that grows with the weights", () => {
  assert.deepEqual(PHASES.slice(-3), ["live2", "capture", "stop"]);
  assert.equal(NEEDS.capture, "live1");
  assert.ok(!DEFAULT_PHASES.includes("capture"));
  assert.equal(captureMinutes({ download: { neededGB: 14 } }), 12);
  assert.ok(captureMinutes({ download: { neededGB: 65 } }) > captureMinutes({ download: { neededGB: 14 } }));
  assert.equal(phaseMinutes("gpt-oss-20b").capture, 12);
});

test("a schedule can name capture and set how many prompts; a silly number is refused; without a phases list there is no capture", () => {
  const file = join(mkdtempSync(join(tmpdir(), "cap-sched-")), "s.json");
  const write = (models) => writeFileSync(file, JSON.stringify({ gpus: 1, models }));
  write([{ label: "gpt-oss-20b", phases: ["download", "serve+check", "battery", "live1", "capture", "stop"], capturePrompts: 40 }, { label: "olmo-3-7b" }]);
  const s = readSchedule(file);
  assert.deepEqual(s.models[0].phases, ["download", "serve+check", "battery", "live1", "capture", "stop"]);
  assert.equal(s.models[0].capturePrompts, 40);
  assert.ok(!s.models[1].phases.includes("capture"));
  write([{ label: "gpt-oss-20b", capturePrompts: 2 }]);
  assert.throws(() => readSchedule(file), /capturePrompts.*3 to 5000/);
});

test("after the server is stopped the capture waits for the card's memory to come back, never longer than the limit, and never fails the phase", async () => {
  assert.deepEqual(parseGpuMemory("1234, 143771\n\nnot a line\n80000, 143771\n"), [{ used: 1234, total: 143771 }, { used: 80000, total: 143771 }]);
  const clock = { t: 0 }, sleep = async (ms) => { clock.t += ms; }, now = () => clock.t;
  const seq = (...rows) => { let i = 0; return async () => rows[Math.min(i++, rows.length - 1)]; };
  const one = (n) => [{ used: n, total: 143771 }];
  const freed = await waitForGpuFree({ read: seq(one(60000), one(30000), one(400)), sleep, now });
  assert.equal(freed.freed, true); assert.equal(freed.waitedS, 6); assert.equal(freed.usedMiB, 400);
  clock.t = 0;
  const stuck = await waitForGpuFree({ read: seq(one(60000)), sleep, now, timeoutS: 30 });
  assert.equal(stuck.freed, false); assert.equal(stuck.usedMiB, 60000); assert.ok(stuck.waitedS >= 30 && stuck.waitedS < 40);
  const blind = await waitForGpuFree({ read: async () => undefined, sleep, now });
  assert.equal(blind.freed, true); assert.equal(blind.unknown, true);
  const broken = await waitForGpuFree({ read: async () => { throw new Error("no nvidia-smi"); }, sleep, now });
  assert.equal(broken.unknown, true);
  const two = await waitForGpuFree({ read: seq([{ used: 100, total: 143771 }, { used: 70000, total: 143771 }], [{ used: 100, total: 143771 }, { used: 50, total: 143771 }]), sleep, now });
  assert.equal(two.freed, true, "every GPU has to be free, not just the first");
  assert.equal(two.usedMiB, 100);
});

test("the first-session schedule is valid: one-GPU models only, nothing that needs a nightly vLLM, no live2, capture only where live1 records the prompts", () => {
  const s = readSchedule(join(POD_DIR, "schedule.first-session.json"));
  assert.equal(s.gpus, 1);
  assert.deepEqual(s.models.map((m) => m.label), ["gpt-oss-20b", "nemotron-3-nano", "olmo-3-7b", "ministral-3-14b", "qwen3-8-27b"]);
  for (const m of s.models) {
    const rec = recordOf(m.label);
    assert.equal(rec.tp, 1, `${m.label} is a one-GPU model`);
    assert.equal(rec.vllm?.nightly, false, `${m.label} needs no nightly vLLM`);
    for (const p of ["download", "serve+check", "battery", "live1", "stop"]) assert.ok(m.phases.includes(p), `${m.label} has ${p}`);
    assert.ok(!m.phases.includes("live2"), `${m.label}: live2 is left for a second session`);
    if (m.phases.includes("capture")) assert.ok(m.phases.includes("live1"), `${m.label}: capture needs live1`);
  }
  assert.deepEqual(s.models.filter((m) => m.phases.includes("capture")).map((m) => m.label), ["gpt-oss-20b", "olmo-3-7b"]);
  assert.ok(s.models[0].phases.includes("live100"), "the first model gets the 100-agent runs (POD11)");
});

test("with no recorded prompts the capture phase says so plainly and does not start a process", async () => {
  sandbox();
  await assert.rejects(() => runCapture("gpt-oss-20b", quiet()), /no recorded prompts for gpt-oss-20b.*--record-prompts.*live1/);
});

/** Stand-ins that record the order of calls. `capture` is replaced per test. */
function harness({ capture, failLive = false, plannedCapture = 1 } = {}) {
  const calls = [], clock = { t: Date.parse("2026-12-03T00:00:00Z") }, adv = (m = 1) => { clock.t += m * 60_000; }, deleted = [];
  return { calls, deleted, deps: {
    noGpuLog: true, now: () => clock.t,
    download: async (l) => { calls.push(`${l}/download`); adv(); return {}; },
    serveCheck: async (l) => { calls.push(`${l}/serve+check`); adv(); return {}; },
    battery: async (l) => { calls.push(`${l}/battery`); adv(); return { decode: { tpsPerRequest: 40, tpsAggregate: 320, secPerCall: 20 } }; },
    ensure: async () => {},
    live: async (l, n) => { calls.push(`${l}/live.run${n}`); if (failLive) throw new Error("stand-in live failure"); adv(); return {}; },
    readLive: async () => [{ refused: 8, pile: 5, offers: 12 }, { refused: 2, pile: 3, offers: 12 }, { refused: 9, pile: 4, offers: 12 }],
    stop: async (l) => { calls.push("stop-server"); return "stopped"; },
    capture: capture ?? (async (l) => { calls.push(`${l}/capture`); adv(10); return { out: `/results/activations/${l}`, seconds: 600 }; }),
    deleteWeights: (l) => { deleted.push(l); return `models--${l}`; },
    planned: (l, p) => (p === "capture" ? plannedCapture : 1),
  } };
}
const PH = ["download", "serve+check", "battery", "live1", "capture", "stop"];

test("the session stops the server, then captures, then stops and deletes the weights: the order the GPU needs", async () => {
  sandbox();
  const h = harness();
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: PH }] }, hours: 8, price: 4, ...quiet() }, h.deps);
  assert.equal(r.ok, true);
  const i = h.calls.indexOf("gpt-oss-20b/capture");
  assert.ok(i > h.calls.lastIndexOf("gpt-oss-20b/live.run3"), "after the live runs");
  assert.equal(h.calls[i - 1], "stop-server", "the server is stopped just before the capture");
  assert.equal(h.calls.at(-1), "stop-server", "the stop phase runs last");
  assert.deepEqual(h.deleted, ["gpt-oss-20b"], "the weights go only after the capture");
  assert.equal(r.state.done["gpt-oss-20b/capture"].info.out, "/results/activations/gpt-oss-20b");
});

test("a failed capture is recorded with its reason, the weights are kept, and the next model still runs", async () => {
  sandbox();
  const h = harness({ capture: async (l) => { h.calls.push(`${l}/capture`); if (l === "gpt-oss-20b") throw new Error("the capture smoke test failed (exit 1): CUDA out of memory"); return {}; } });
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: PH }, { label: "olmo-3-7b", phases: PH }] }, hours: 8, price: 4, ...quiet() }, h.deps);
  assert.equal(r.ok, false);
  assert.ok(r.state.failed.some((f) => f.label === "gpt-oss-20b" && f.phase === "capture" && /out of memory/.test(f.error)));
  assert.deepEqual(h.deleted, ["olmo-3-7b"], "gpt-oss-20b failed, so its weights stay for a second try; olmo's go");
  assert.ok(h.calls.includes("olmo-3-7b/capture"));
});

test("capture needs live1: when live1 failed it is skipped with that reason; and the budget guard skips it when it would pass the hours", async () => {
  sandbox();
  const h = harness({ failLive: true });
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: PH }] }, hours: 8, price: 4, ...quiet() }, h.deps);
  assert.ok(!h.calls.includes("gpt-oss-20b/capture"));
  assert.ok(r.state.skipped.some((s) => s.phase === "capture" && /prerequisite: live1 failed/.test(s.reason)));
  sandbox();
  const g = harness({ plannedCapture: 50 });
  const r2 = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: PH }] }, hours: 1, price: 4, ...quiet() }, g.deps);
  assert.ok(!g.calls.includes("gpt-oss-20b/capture"));
  assert.ok(r2.state.skipped.some((s) => s.phase === "capture" && /would pass the budget/.test(s.reason)));
  assert.deepEqual(g.deleted, [], "a skipped phase keeps the weights: a resume would otherwise download again");
});
