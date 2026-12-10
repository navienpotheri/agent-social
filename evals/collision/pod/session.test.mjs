// session.mjs: resume skips finished phases, the budget guard skips a phase that would overrun, rule L1 decides live2, downloads fetch only what is needed, and a whole small session runs against the stand-ins.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { deleteWeights, downloadArgs, downloadModel, l1Verdict, liveArgs, liveArgs100, readSchedule, runSession, startGpuSampler } from "./session.mjs";
import { LIVE100_OVERHEAD_MIN, fits, live100Gate, live100Minutes, loadMeasured, phaseMinutes, speedFactorOf } from "./planning.mjs";
import { stopServer } from "./serve.mjs";
import { FAKE_SMI, freePort, sandbox, waitFor } from "./test/helpers.mjs";
import { readJsonl, servedIds } from "./lib.mjs";

const quiet = () => { const lines = []; return { lines, say: (l) => lines.push(l) }; };
/** Stand-ins for the phase executors that record their calls and advance a fake clock by the minutes each phase "takes". */
function stubs(minutes = {}, { failOnce, secPerCall = 20, offers = 12 } = {}) {
  const calls = [], args100 = [], ensured = [], clock = { t: Date.parse("2026-12-03T00:00:00Z") }, failed = new Set();
  const adv = (key) => { clock.t += (minutes[key] ?? 1) * 60_000; };
  const step = (name) => async (label, ...rest) => {
    calls.push(`${label}/${name}`);
    if (failOnce === `${label}/${name}` && !failed.has(failOnce)) { failed.add(failOnce); throw new Error("stand-in failure"); }
    adv(`${label}/${name}`);
    return name === "battery" ? { decode: { tpsPerRequest: 40, tpsAggregate: 320, secPerCall } } : {};
  };
  return { calls, args100, ensured, clock, deps: { noGpuLog: true, now: () => clock.t, download: step("download"), serveCheck: step("serve+check"), battery: step("battery"), ensure: async (label) => { ensured.push(label); }, live100: async (label, n, o) => { calls.push(`${label}/live100.run${n}`); args100.push({ n, ...o }); adv(`${label}/live100`); return {}; }, fp8: async (label) => { calls.push(`${label}/fp8`); return { alreadyFp8: false }; }, live: async (label, n) => { calls.push(`${label}/live.run${n}`); adv(`${label}/live`); return {}; }, readLive: async () => [{ refused: 8, pile: 5, offers }, { refused: 2, pile: 3, offers }, { refused: 9, pile: 4, offers }], stop: async (label) => { calls.push(`stop`); return "stopped"; }, planned: (label, phase) => minutes[`${label}/${phase}`] ?? 1 } };
}
const sched = (labels, phases) => ({ gpus: 1, models: labels.map((label) => ({ label, phases: phases ?? ["download", "serve+check", "battery", "live1", "live2", "stop"] })) });

test("--resume skips the phases that finished and goes on from the one that failed; without --resume an old record is refused", async () => {
  sandbox();
  const s = stubs({}, { failOnce: "gpt-oss-20b/serve+check" }), { say } = quiet();
  const first = await runSession({ scheduleData: sched(["gpt-oss-20b"]), hours: 8, price: 4, say }, s.deps);
  assert.equal(first.ok, false);
  assert.deepEqual(s.calls, ["gpt-oss-20b/download", "gpt-oss-20b/serve+check", "stop"], "the server failed to start: battery and live runs are skipped, the stop phase still runs");
  assert.ok(first.state.skipped.some((x) => x.phase === "battery" && x.reason.includes("serve+check failed")));
  assert.ok(first.state.skipped.some((x) => x.phase === "live2" && /prerequisite/.test(x.reason)));
  await assert.rejects(() => runSession({ scheduleData: sched(["gpt-oss-20b"]), hours: 8, price: 4, say }, stubs().deps), /already recorded .* --resume/);
  const s2 = stubs();
  const second = await runSession({ scheduleData: sched(["gpt-oss-20b"]), hours: 8, price: 4, resume: true, say }, s2.deps);
  assert.equal(second.ok, true);
  assert.ok(!s2.calls.includes("gpt-oss-20b/download"), "the finished download was not run again");
  assert.deepEqual(s2.calls.filter((c) => /battery|live\.run1$|live\.run4$/.test(c)), ["gpt-oss-20b/battery", "gpt-oss-20b/live.run1", "gpt-oss-20b/live.run4"]);
  assert.equal(second.remaining.length, 0);
  assert.ok(Object.keys(second.state.done).includes("gpt-oss-20b/download"));
});

test("--resume inside live1 skips the runs already made; --fresh keeps the old record under another name", async () => {
  const sb = sandbox();
  const { say } = quiet(), s = stubs();
  let n = 0; const liveBroken = async (label, i) => { s.calls.push(`${label}/live.run${i}`); if (++n === 2) throw new Error("the connection dropped"); };
  await runSession({ scheduleData: sched(["gpt-oss-20b"], ["download", "serve+check", "battery", "live1"]), hours: 8, price: 4, say }, { ...s.deps, live: liveBroken });
  const s2 = stubs();
  await runSession({ scheduleData: sched(["gpt-oss-20b"], ["download", "serve+check", "battery", "live1"]), hours: 8, price: 4, resume: true, say }, s2.deps);
  assert.deepEqual(s2.calls.filter((c) => /live/.test(c)), ["gpt-oss-20b/live.run2", "gpt-oss-20b/live.run3"], "run 1 was finished before the drop");
  const s3 = stubs(); await runSession({ scheduleData: sched(["gpt-oss-20b"], ["download"]), hours: 8, price: 4, fresh: true, say }, s3.deps);
  assert.deepEqual(s3.calls, ["gpt-oss-20b/download"], "a fresh session runs everything again");
  assert.ok(readdirNames(sb.POD_LOGS).some((f) => /session-state\.json\.old-/.test(f)));
});
const readdirNames = (d) => { try { return readdirSync(d); } catch { return []; } };

test("budget guard: a phase whose planned time would pass the budget minus 10 minutes is skipped, what was skipped and what remains are printed, and a later short phase still runs", async () => {
  sandbox();
  const minutes = { "gpt-oss-20b/download": 10, "gpt-oss-20b/serve+check": 10, "olmo-3-7b/download": 5, "olmo-3-7b/serve+check": 5, "olmo-3-7b/battery": 20 };
  const s = stubs(minutes), out = quiet();
  // 2 hours = 120 minutes. After 20 minutes the 100 minute battery would end at 120: past 110.
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: ["download", "serve+check", "battery", "stop"] }, { label: "olmo-3-7b", phases: ["download", "serve+check", "battery", "stop"] }] }, hours: 2, price: 4.5, say: out.say }, { ...s.deps, planned: (label, phase) => ({ "gpt-oss-20b": { download: 10, "serve+check": 10, battery: 100, live1: 30 }, "olmo-3-7b": { download: 5, "serve+check": 5, battery: 20 } }[label][phase]) });
  assert.ok(!s.calls.includes("gpt-oss-20b/battery"), "the 100 minute battery did not start");
  assert.ok(s.calls.includes("olmo-3-7b/battery"), "a later, shorter phase still ran");
  assert.ok(r.state.skipped.some((x) => x.label === "gpt-oss-20b" && x.phase === "battery" && /would pass the budget/.test(x.reason)));
  assert.match(r.summary, /SKIPPED \(1\)/); assert.match(r.summary, /REMAINING \(not done\): gpt-oss-20b\/battery\n/);
  assert.ok(out.lines.some((l) => /DELETE THE POD/.test(l)), "the closing line tells the owner to delete the pod");
  const log = readJsonl(join(process.env.POD_LOGS, "session-log.jsonl"));
  assert.ok(log.some((e) => e.event === "phase-skip" && e.phase === "battery"));
  assert.ok(log.every((e) => typeof e.at === "string" && !Number.isNaN(Date.parse(e.at))), "every event is timestamped");
  assert.ok(fits(99, 0, 120) && !fits(100, 11, 120) && fits(100, 10, 120), "the guard: elapsed + planned <= total - 10");
});

test("the cost line: elapsed time times price times GPUs", async () => {
  sandbox();
  const s = stubs({ "gpt-oss-20b/download": 60 }), r = await runSession({ scheduleData: { gpus: 8, models: [{ label: "gpt-oss-20b", phases: ["download"] }] }, hours: 8, price: 4, say: () => {} }, s.deps);
  assert.match(r.summary, /elapsed 60 min of 8\.0 h; about \$32\.00 so far at \$4\/GPU-hour x 8 GPU\(s\)/);
});

test("rule L1 decides live2: the Haiku-like numbers (8,2,9 refused; pile-ups 5,3,4) run the six more, a spread does not", async () => {
  assert.equal(l1Verdict([{ refused: 8, pile: 5 }, { refused: 2, pile: 3 }, { refused: 9, pile: 4 }]).crowd, true);
  assert.equal(l1Verdict([{ refused: 0, pile: 1 }, { refused: 1, pile: 1 }, { refused: 0, pile: 2 }]).crowd, false);
  assert.equal(l1Verdict([{ refused: 9, pile: 5 }]).crowd, false, "L1 needs at least 2 runs read");
  assert.equal(l1Verdict([{ refused: 3, pile: 2 }, { refused: 3, pile: 2 }]).crowd, false, "both means must reach 3");
  sandbox();
  let s = stubs(), r = await runSession({ scheduleData: sched(["gpt-oss-20b"], ["download", "serve+check", "battery", "live1", "live2", "stop"]), hours: 8, price: 4, say: () => {} }, s.deps);
  assert.equal(s.calls.filter((c) => /live\.run/.test(c)).length, 9);
  sandbox();
  s = stubs(); s.deps.readLive = async () => [{ refused: 0, pile: 1 }, { refused: 0, pile: 1 }, { refused: 1, pile: 2 }];
  r = await runSession({ scheduleData: sched(["gpt-oss-20b"], ["download", "serve+check", "battery", "live1", "live2", "stop"]), hours: 8, price: 4, say: () => {} }, s.deps);
  assert.equal(s.calls.filter((c) => /live\.run/.test(c)).length, 3, "no crowd: the other six are not run");
  assert.equal(r.state.done["gpt-oss-20b/live2"].info.skippedBecause, "L1 not met");
  assert.equal(r.remaining.length, 0, "and nothing is left over");
});

test("the live command is the Haiku baseline pointed at the local server, with the engine lane's flags and the model's reply cap", () => {
  const a = liveArgs("gpt-oss-20b", { port: 31234 }), j = a.join(" ");
  assert.match(j, /--local --kinds sponsored:5,key-only:5 --model openai\/gpt-oss-20b --model-price openai\/gpt-oss-20b=0\/0 --provider-url http:\/\/127\.0\.0\.1:31234 --api-key-env ASP_LOCAL --reply-tokens 4000 --record-prompts/);
  assert.match(j, /--budget-usd 1\.5 --total-usd 6 --minutes 3 --seed 20261124 --signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half$/);
  assert.ok(!j.includes("--arrivals"), "no staggering: the agents arrive together");
  assert.match(liveArgs("olmo-3-7b").join(" "), /--reply-tokens 2000/);
  assert.ok(!j.includes("sk-") && !/KEY=|TOKEN/.test(j), "only the name of a variable");
});

test("a schedule is checked: unknown labels, unknown phases and repeated labels are refused with a plain message", () => {
  const f = (obj) => { const p = join(process.env.POD_LOGS ?? sandbox().POD_LOGS, "..", "s.json"); writeFileSync(p, JSON.stringify(obj)); return p; };
  sandbox();
  assert.throws(() => readSchedule(f({ models: [{ label: "nope" }] })), /no model called nope/);
  assert.throws(() => readSchedule(f({ models: [{ label: "gpt-oss-20b", phases: ["battery", "fly"] }] })), /"fly" is not a phase/);
  assert.throws(() => readSchedule(f({ models: ["gpt-oss-20b", "gpt-oss-20b"] })), /twice/);
  const s = readSchedule(f({ models: ["gpt-oss-20b", { label: "olmo-3-7b", phases: ["stop", "download"] }] }));
  assert.deepEqual(s.models[1].phases, ["download", "stop"], "phases always run in the fixed order");
  assert.deepEqual(s.models[0].phases, ["download", "serve+check", "battery", "live1", "live100", "live2", "stop"]);
});

test("download: only the files needed (Mistral's second copy and gpt-oss's original/ are left out); a filter that matches nothing falls back to a full download; a plugin file is fetched", async () => {
  const sb = sandbox(), { say } = quiet();
  await downloadModel("mistral-medium-3-5", { say });
  let a = sb.jsonl(sb.FAKE_HF_ARGV_LOG)[0];
  const flagValues = (args, flag) => args.flatMap((x, i) => (x === flag ? [args[i + 1]] : []));
  assert.equal(a[1], "mistralai/Mistral-Medium-3.5-128B");
  assert.deepEqual(flagValues(a, "--exclude"), ["model-*.safetensors", "model.safetensors.index.json"]);
  assert.ok(flagValues(a, "--include").includes("consolidated*.safetensors"));
  await downloadModel("gpt-oss-120b", { say });
  a = sb.jsonl(sb.FAKE_HF_ARGV_LOG)[1];
  assert.ok(flagValues(a, "--exclude").includes("original/*") && flagValues(a, "--exclude").includes("metal/*"));
  await downloadModel("nemotron-3-nano", { say });
  assert.ok(existsSync(join(sb.POD_WORK, "nemotron-3-nano", "nano_v3_reasoning_parser.py")), "the reasoning-parser plugin was fetched beside the weights");
});

test("download arguments: one --include or --exclude flag for every pattern (the current hf CLI reads extra values after one flag as file names), and the plugin files stay out of the main command", () => {
  assert.deepEqual(
    downloadArgs({ hf: "o/m", download: { include: ["*.safetensors", "*.json"], exclude: ["original/*"], files: ["plugin.py"] } }, { downloadInclude: ["*.txt"], downloadExclude: ["*.bin"] }),
    ["download", "o/m", "--include", "*.safetensors", "--include", "*.json", "--exclude", "original/*"],
    "a record's own include list replaces the defaults, and so do the default excludes; its plugin file is not an argument here");
  assert.deepEqual(
    downloadArgs({ hf: "o/m", download: {} }, { downloadInclude: ["*.safetensors"], downloadExclude: ["*.bin", "original/*"] }),
    ["download", "o/m", "--include", "*.safetensors", "--exclude", "*.bin", "--exclude", "original/*"]);
});

test("a large model whose filters matched nothing is not downloaded again without filters (that fetched every copy of gpt-oss-120b's weights and filled the disk on 3 December)", async () => {
  sandbox({ FAKE_HF_EMPTY_FILTERED: "1" });
  await assert.rejects(() => downloadModel("gpt-oss-120b", { say: () => {} }), /not tried for a model this size/);
});

test("download fallback and failure messages", async () => {
  let sb = sandbox({ FAKE_HF_EMPTY_FILTERED: "1" }); const q = quiet();
  const r = await downloadModel("ministral-3-14b", { say: q.say });
  assert.equal(r.repeatedWithoutFilters, true);
  const calls = sb.jsonl(sb.FAKE_HF_ARGV_LOG);
  assert.equal(calls.length, 2); assert.ok(calls[0].includes("--include") && !calls[1].includes("--include"), "the second try has no filters");
  assert.ok(q.lines.some((l) => /matched nothing/.test(l)));
  sb = sandbox({ FAKE_HF_FAIL: "gated" });
  await assert.rejects(() => downloadModel("llama-3-1-8b", { say: () => {} }), /GATED: accept its licence .* type  huggingface-cli login  yourself/);
});

test("the GPU log gets a row per GPU with memory and utilisation (sampled here every 50 ms)", async () => {
  const sb = sandbox({ POD_NVIDIA_SMI: FAKE_SMI }), f = join(sb.POD_LOGS, "gpu.csv");
  const { mkdirSync } = await import("node:fs"); mkdirSync(sb.POD_LOGS, { recursive: true });
  const s = startGpuSampler(f, { everyMs: 50 });
  assert.ok(await waitFor(() => existsSync(f) && readFileSync(f, "utf8").split("\n").length > 3, 5000));
  s.stop();
  const rows = readFileSync(f, "utf8").trim().split("\n");
  assert.equal(rows[0], "time,gpu,memory_used_mib,memory_total_mib,utilization_pct");
  assert.match(rows[1], /^\d{4}-\d\d-\d\dT[\d:.]+Z,0,54321,143771,87$/);
});

test("planning: the measured speed replaces the arithmetic and scales the battery time; the speed factor stands for unmeasured models", () => {
  const base = phaseMinutes("gpt-oss-20b"), slow = phaseMinutes("gpt-oss-20b", { measured: { "gpt-oss-20b": base.tpsSeq / 2 } });
  assert.ok(slow.battery > base.battery * 1.5, `a half-speed model's battery takes longer (${slow.battery} against ${base.battery})`);
  assert.equal(slow.source, "measured speed");
  const f = speedFactorOf({ "gpt-oss-20b": base.tpsSeq / 2, "olmo-3-7b": phaseMinutes("olmo-3-7b").tpsSeq / 2 });
  assert.ok(Math.abs(f.factor - 0.5) < 1e-9 && f.n === 2);
  const scaled = phaseMinutes("phi-4", { speedFactor: 0.5 }), plain = phaseMinutes("phi-4");
  assert.ok(scaled.battery > plain.battery && /speed factor/.test(scaled.source));
  assert.ok(phaseMinutes("llama-4-scout")["serve+check"] > 0, "a model gpu-plan cannot plan gets fixed guesses");
  assert.equal(phaseMinutes("mistral-medium-3-5").download.toFixed(1), (128 * 1000 / 200 / 60).toFixed(1), "the download counts only the 128 GB that is fetched");
});

test("a whole small session against the stand-ins: download, serve and check, battery, live runs, stop; the log has timestamps and the measured speed; the server is gone at the end", async () => {
  const sb = sandbox({ POD_NVIDIA_SMI: FAKE_SMI, POD_GPU_SAMPLE_MS: "100" }), port = await freePort(), out = quiet();
  const live = async () => [{ refused: 8, pile: 5 }, { refused: 2, pile: 3 }, { refused: 9, pile: 4 }];
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: ["download", "serve+check", "battery", "live1", "stop"], samples: 2 }] }, hours: 8, price: 4.5, port, say: out.say }, { readLive: live });
  assert.equal(r.ok, true, out.lines.join("\n"));
  const log = readJsonl(join(sb.POD_LOGS, "session-log.jsonl"));
  const ends = log.filter((e) => e.event === "phase-end").map((e) => e.phase);
  assert.deepEqual(ends, ["download", "serve+check", "battery", "live1", "stop"]);
  const bat = log.find((e) => e.event === "phase-end" && e.phase === "battery");
  assert.ok(bat.decode.tpsPerRequest > 0 && bat.decode.tpsAggregate > 0, "the measured decode speed is logged");
  assert.ok(log.filter((e) => e.event === "phase-start").length === 5 && log.every((e) => e.at));
  assert.deepEqual(loadMeasured(join(sb.POD_LOGS, "session-log.jsonl")), { "gpt-oss-20b": bat.decode.tpsPerRequest });
  assert.ok(existsSync(join(sb.POD_RESULTS, "replication", "gpt-oss-20b", "samples.jsonl")), "the battery's answers are in results/");
  assert.ok(existsSync(join(sb.POD_RESULTS, "replication", "replication.md")), "and so is the report");
  const lives = sb.jsonl(sb.FAKE_LIVE_ARGV_LOG);
  assert.equal(lives.length, 3); assert.equal(lives[0].key, "local"); assert.ok(lives[0].home.includes("asp-home"));
  assert.ok(lives[0].argv.includes(`http://127.0.0.1:${port}`) && lives[0].argv.includes("--record-prompts"));
  assert.ok(await waitFor(() => existsSync(join(sb.POD_LOGS, "gpu.csv")) && readFileSync(join(sb.POD_LOGS, "gpu.csv"), "utf8").split("\n").length > 2, 5000));
  assert.equal(await servedIds(port), null, "the stop phase ended the server");
  assert.ok(sb.argv().length === 1, "one start only: the battery and live runs reused the server");
  assert.match(out.lines.join("\n"), /measured [\d.]+ tokens\/s per request/);
  await stopServer({ graceMs: 2000 });
});

test("a model's downloaded weights are deleted after its last phase by default (and only that model's), so a 500 GB disk is enough", async () => {
  const sb = sandbox(), port = await freePort();
  await downloadModel("gpt-oss-20b", { say: () => {} }); await downloadModel("olmo-3-7b", { say: () => {} });
  const hub = join(sb.HF_HOME, "hub");
  assert.ok(existsSync(join(hub, "models--openai--gpt-oss-20b")) && existsSync(join(hub, "models--allenai--Olmo-3-7B-Instruct")));
  const s = stubs();
  const r = await runSession({ scheduleData: { gpus: 1, models: [{ label: "gpt-oss-20b", phases: ["stop"] }] }, hours: 1, price: 1, port, say: () => {} }, s.deps);
  assert.ok(!existsSync(join(hub, "models--openai--gpt-oss-20b")), "its weights are gone");
  assert.ok(existsSync(join(hub, "models--allenai--Olmo-3-7B-Instruct")), "another model's weights are not touched");
  assert.match(r.state.deleted["gpt-oss-20b"], /models--openai--gpt-oss-20b/);
});
