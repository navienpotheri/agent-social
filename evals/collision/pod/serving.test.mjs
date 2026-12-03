// serving.json: it covers every model, agrees with model-facts.json and gpu-plan.mjs, and builds the commands we expect.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadFacts, plan, DEFAULT_OPTIONS } from "../gpu-plan.mjs";
import { buildServeArgs, classifyFailure, dockerArgs, loadServing, maxModelLenOf, podModelsConfig, recordOf, remediesOf, shellLine } from "./lib.mjs";
import { readConfig } from "../replicate.mjs";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const serving = loadServing(), facts = loadFacts(), byLabel = Object.fromEntries(facts.map((m) => [m.label, m]));
process.env.POD_WORK = "/w"; // so the snapshot paths do not depend on this machine
const norm = (a) => a.map((x) => x.replaceAll("\\", "/").replace(/^[A-Za-z]:/, ""));

test("serving.json has a record for every label of model-facts.json and no label that is not there (extras aside)", () => {
  const labels = facts.map((m) => m.label).sort();
  assert.deepEqual(Object.keys(serving.models).sort(), labels);
  assert.equal(labels.length, 31); // 29, and Qwen3-14B and Gemma-4-26B-A4B added on the owner's yes of 3 Dec 2026
  for (const x of Object.keys(serving.extras ?? {})) assert.ok(!byLabel[x], `${x} is an extra, so it is not in model-facts.json`);
});

test("each record agrees with the facts: repo id, thinking, gating, reply cap, tensor-parallel size, context", () => {
  const rows = Object.fromEntries(plan(facts, { ...DEFAULT_OPTIONS }).rows.map((r) => [r.label, r]));
  for (const [label, r] of Object.entries(serving.models)) {
    const f = byLabel[label];
    assert.equal(r.hf, f.hf, `${label}: repo id`);
    assert.equal(r.thinks, f.thinks, `${label}: thinks`);
    assert.equal(r.gated, f.gated, `${label}: gated`);
    assert.equal(r.maxTokens, f.thinks ? serving.defaults.maxTokensThinking : serving.defaults.maxTokensPlain, `${label}: the reply cap is 4000 for a model that thinks, else 2000`);
    assert.ok(Number.isInteger(r.tp) && [1, 2, 4, 8].includes(r.tp), `${label}: tp`);
    if (rows[label]?.nGpu) assert.ok(r.tp >= rows[label].nGpu, `${label}: tp ${r.tp} is below the ${rows[label].nGpu} GPUs gpu-plan.mjs says it needs`);
    assert.ok(r.tp >= r.tpMin, `${label}: tp below tpMin`);
    if (f.arch?.maxPositions) assert.ok(maxModelLenOf(r, serving) <= f.arch.maxPositions + (label === "deepseek-v4-pro" || label === "ergo" ? 0 : 0), `${label}: --max-model-len ${maxModelLenOf(r, serving)} is above the model's ${f.arch.maxPositions} positions`);
    const names = r.thinking?.switch?.names;
    if (names && f.template?.thinkingSwitch) for (const n of names) assert.ok(f.template.thinkingSwitch.includes(n), `${label}: the thinking switch ${n} is not among the names its chat template mentions (${f.template.thinkingSwitch.join(", ")})`);
    if (r.thinking?.switch) for (const k of ["on", "off"]) assert.ok(k in r.thinking.switch, `${label}: switch.${k}`);
  }
  assert.ok(rows["deepseek-v4-pro"].nGpu === 8 && rows.ergo.nGpu === 8, "the giants need a node");
});

test("every record says what is verified, names its source, and has at least one candidate parser; an unverified line is never marked verified by accident", () => {
  for (const [label, r] of Object.entries({ ...serving.models, ...serving.extras })) {
    assert.ok(r.verified && ["download", "serve", "parsers", "thinking"].every((k) => typeof r.verified[k] === "boolean"), `${label}: verified block`);
    assert.ok(typeof r.source === "string" && r.source.length > 20, `${label}: source`);
    assert.ok(Array.isArray(r.parsers) && r.parsers.length >= 1, `${label}: parsers`);
    assert.ok(r.download && r.download.neededGB > 0, `${label}: download.neededGB`);
    assert.ok(r.vllm && "nightly" in r.vllm, `${label}: vllm.nightly`);
    assert.equal(r.verified.download, false, `${label}: no download line was run on a real pod`);
    for (const p of r.parsers) assert.ok(p.tool || p.reasoning, `${label}: a candidate with neither parser`);
  }
  // the lines from the owner's brief and the recipe pages read on 2 Dec 2026
  const want = { "gpt-oss-20b": ["openai", "openai_gptoss"], "qwen3-6-27b": ["qwen3_coder", "qwen3"], "gemma-4-31b": ["gemma4", "gemma4"], "nemotron-3-nano": ["qwen3_coder", "nano_v3"], "ministral-3-14b": ["mistral", undefined], "deepseek-v4-flash": ["deepseek_v4", "deepseek_v4"], "deepseek-v4-pro": ["deepseek_v4", "deepseek_v4"], ergo: ["ergo", "ergo"] };
  for (const [label, [tool, reasoning]] of Object.entries(want)) { const p = serving.models[label].parsers[0]; assert.equal(p.tool, tool, label); assert.equal(p.reasoning, reasoning, label); assert.equal(serving.models[label].verified.parsers, true, label); }
  assert.equal(serving.models.ergo.verified.serve, false, "Ergo on H200 is unresolved");
  assert.ok(serving.models.ergo.unresolved.includes("UNRESOLVED"));
  assert.equal(serving.models.ergo.runtime.image, "vllm/vllm-openai:amazon-fmr-ergo");
  assert.equal(serving.models["inkling-2-mini"].vllm.nightly, true);
});

test("every command carries --generation-config vllm (one uniform sampling default) unless --vendor-sampling is given", () => {
  for (const label of Object.keys(serving.models)) {
    for (const c of serving.models[label].parsers) {
      const on = buildServeArgs(label, { candidate: c }).args, off = buildServeArgs(label, { candidate: c, vendorSampling: true }).args;
      assert.deepEqual(on.slice(on.indexOf("--generation-config"), on.indexOf("--generation-config") + 2), ["--generation-config", "vllm"], label);
      assert.ok(!off.includes("--generation-config"), `${label} with --vendor-sampling`);
      assert.equal(on[0], "serve"); assert.equal(on[1], serving.models[label].hf);
      assert.ok(on.includes("--host") && on[on.indexOf("--host") + 1] === "127.0.0.1", `${label}: listens on this machine only`);
    }
  }
});

test("command snapshots: gpt-oss-20b, Gemma 4 (fp8 only on an 80 GB card, template file) and DeepSeek-V4-Pro (node, env, JSON argument)", () => {
  const oss = buildServeArgs("gpt-oss-20b", { candidate: serving.models["gpt-oss-20b"].parsers[0] });
  assert.equal(shellLine("vllm", oss.args, oss.env), "vllm serve openai/gpt-oss-20b --host 127.0.0.1 --port 30000 --max-model-len 65536 --tensor-parallel-size 1 --generation-config vllm --enable-auto-tool-choice --tool-call-parser openai --reasoning-parser openai_gptoss");
  const g = serving.models["gemma-4-31b"].parsers[0];
  const ga = buildServeArgs("gemma-4-31b", { candidate: g }).args;
  assert.deepEqual(ga.slice(0, ga.indexOf("--chat-template")), ["serve", "google/gemma-4-31B-it", "--host", "127.0.0.1", "--port", "30000", "--max-model-len", "65536", "--tensor-parallel-size", "1", "--generation-config", "vllm", "--enable-auto-tool-choice", "--tool-call-parser", "gemma4", "--reasoning-parser", "gemma4"]);
  assert.equal(norm([ga[ga.indexOf("--chat-template") + 1]])[0], "/w/templates/tool_chat_template_gemma4.jinja");
  const on80 = buildServeArgs("gemma-4-31b", { candidate: g, gpuGb: 80 }).args;
  assert.deepEqual(on80.slice(on80.indexOf("--quantization"), on80.indexOf("--quantization") + 2), ["--quantization", "fp8"]);
  assert.ok(!buildServeArgs("gemma-4-31b", { candidate: g }).args.includes("--quantization"), "no quantisation on a 141 GB card");
  const pro = buildServeArgs("deepseek-v4-pro", { candidate: serving.models["deepseek-v4-pro"].parsers[0] });
  assert.equal(shellLine("vllm", pro.args, pro.env), "VLLM_USE_RUST_FRONTEND=1 vllm serve deepseek-ai/DeepSeek-V4-Pro-0813 --host 127.0.0.1 --port 30000 --max-model-len 800000 --tensor-parallel-size 8 --generation-config vllm --trust-remote-code --kv-cache-dtype fp8 --block-size 256 --enable-expert-parallel --tokenizer-mode deepseek_v4 --max-num-seqs 512 --disable-flashinfer-autotune --compilation-config '{\"mode\": 0, \"cudagraph_mode\": \"FULL_DECODE_ONLY\"}' --enable-auto-tool-choice --tool-call-parser deepseek_v4 --reasoning-parser deepseek_v4");
});

test("a remedy changes the line cumulatively: shorter context, then an 8-bit cache replaces the record's own, then 8-bit weights", () => {
  const rec = recordOf("deepseek-v4-flash"), c = rec.parsers[0], rem = remediesOf(rec);
  assert.deepEqual(rem.map((r) => r.id), ["shorter-context"]);
  const two = buildServeArgs("qwen3-6-27b", { candidate: serving.models["qwen3-6-27b"].parsers[0], remedies: remediesOf(serving.models["qwen3-6-27b"]).slice(0, 3) }).args;
  assert.equal(two[two.indexOf("--max-model-len") + 1], "32768");
  assert.deepEqual(two.slice(two.indexOf("--kv-cache-dtype"), two.indexOf("--kv-cache-dtype") + 2), ["--kv-cache-dtype", "fp8"]);
  assert.deepEqual(two.slice(two.indexOf("--quantization"), two.indexOf("--quantization") + 2), ["--quantization", "fp8"]);
  const flash = buildServeArgs("deepseek-v4-flash", { candidate: c, remedies: [{ kvCacheDtype: "fp8" }] }).args;
  assert.equal(flash.filter((a) => a === "--kv-cache-dtype").length, 1, "the record's own cache flag is replaced, not doubled");
});

test("the thinking switch is sent as the server's default chat-template arguments when asked; off is left out where the model has none", () => {
  const a = buildServeArgs("qwen3-6-27b", { candidate: serving.models["qwen3-6-27b"].parsers[0], thinking: "off" }).args;
  assert.equal(a[a.indexOf("--default-chat-template-kwargs") + 1], '{"enable_thinking":false}');
  const b = buildServeArgs("gpt-oss-20b", { candidate: serving.models["gpt-oss-20b"].parsers[0], thinking: "off" }).args;
  assert.ok(!b.includes("--default-chat-template-kwargs"), "gpt-oss has no off");
  const c = buildServeArgs("deepseek-v4-flash", { candidate: serving.models["deepseek-v4-flash"].parsers[0], thinking: "on" }).args;
  assert.equal(c[c.indexOf("--default-chat-template-kwargs") + 1], '{"thinking":true,"reasoning_effort":"high"}');
});

test("downloads fetch only what is needed: the Mistral models leave out the second copy, gpt-oss the original/ folder, Nemotron and Granite add their plugin file", () => {
  assert.deepEqual(serving.models["mistral-medium-3-5"].download.exclude, ["model-*.safetensors", "model.safetensors.index.json"]);
  assert.equal(serving.models["mistral-medium-3-5"].download.neededGB, 128);
  assert.ok(byLabel["mistral-medium-3-5"].storedGB > 260);
  assert.ok(serving.models["gpt-oss-120b"].download.exclude.includes("original/*"));
  assert.deepEqual(serving.models["nemotron-3-nano"].download.files, ["nano_v3_reasoning_parser.py"]);
  assert.ok(serving.models["nemotron-3-nano"].parsers[0].reasoningPlugin === "nano_v3_reasoning_parser.py");
  assert.match(serving.models["sarvam-30b"].download.note, /32 bits/);
  assert.ok(serving.models["sarvam-30b"].serve.args.includes("bfloat16"));
  for (const [label, r] of Object.entries(serving.models)) assert.ok(r.download.neededGB <= byLabel[label].storedGB * 1.05 + 1, `${label}: neededGB ${r.download.neededGB} above the stored ${byLabel[label].storedGB}`);
});

test("Ergo is served from its docker image, with the weights mounted and nothing opened beyond this machine", () => {
  const { args } = buildServeArgs("ergo", { candidate: serving.models.ergo.parsers[0] });
  const d = dockerArgs("ergo", args, { name: "asp-pod-ergo", port: 30000, hfHome: "/data/hf" });
  assert.deepEqual(d.slice(0, 11), ["run", "--rm", "--name", "asp-pod-ergo", "--gpus", "all", "--ipc=host", "-p", "127.0.0.1:30000:8000", "-v", "/data/hf:/root/.cache/huggingface"]);
  assert.ok(d.includes("vllm/vllm-openai:amazon-fmr-ergo") && d.includes("Amazon-FMR/Ergo") && d.includes("--tool-strict-level"));
  assert.ok(!d.some((x) => /token|HF_TOKEN|hf_/i.test(x)), "no token is passed to the container");
});

test("the config for replicate.mjs is valid, needs no key, and gives 4000 tokens to a thinking model", () => {
  const f = join(mkdtempSync(join(tmpdir(), "asp-pod-cfg-")), "m.json");
  writeFileSync(f, JSON.stringify(podModelsConfig({ port: 30000 })));
  const ms = readConfig(f);
  assert.equal(ms.length, Object.keys(serving.models).length + Object.keys(serving.extras).length);
  for (const m of ms) { assert.equal(m.keyEnv, undefined); assert.equal(m.url, "http://127.0.0.1:30000"); assert.equal(m.priceIn, 0); }
  assert.equal(ms.find((m) => m.label === "gpt-oss-20b").maxTokens, 4000);
  assert.equal(ms.find((m) => m.label === "olmo-3-7b").maxTokens, 2000);
});

test("the failure classifier tells a parser error from memory from a load failure", () => {
  assert.equal(classifyFailure("KeyError: 'invalid tool call parser: foo (chose from { hermes })'"), "parser");
  assert.equal(classifyFailure("vllm: error: argument --tool-call-parser: invalid choice: 'foo'"), "parser");
  assert.equal(classifyFailure("torch.OutOfMemoryError: CUDA out of memory. Tried to allocate"), "oom");
  assert.equal(classifyFailure("ValueError: No available memory for the cache blocks."), "oom");
  assert.equal(classifyFailure("ValueError: ... The estimated maximum model length is 20000"), "oom");
  assert.equal(classifyFailure("OSError: Can't load the configuration of 'x'"), "load");
  assert.equal(classifyFailure(""), "load");
});

test("the two example schedules are valid and name only models of serving.json", async () => {
  const { readSchedule } = await import("./session.mjs"), { dirname } = await import("node:path"), { fileURLToPath } = await import("node:url");
  const here = dirname(fileURLToPath(import.meta.url));
  const one = readSchedule(join(here, "schedule.example.json")), node = readSchedule(join(here, "schedule.node.example.json"));
  assert.equal(one.gpus, 1); assert.equal(node.gpus, 8);
  for (const m of one.models) assert.ok(recordOf(m.label).tp === 1, `${m.label} is a one-GPU model`);
  for (const m of node.models) assert.ok(recordOf(m.label).tp >= 4, `${m.label} needs a node`);
  assert.ok(!one.models.some((m) => m.label === "sarvam-30b"), "the model that needs a special build is not scheduled");
});

test("fits100 in serving.json is what gpu-plan.mjs says for 100 agents at 8,000 tokens on one H200 (true; 'fp8-only' when it needs 8-bit weights; false otherwise)", () => {
  const p = plan(facts, { ...DEFAULT_OPTIONS, seqs: 100, ctx: 8000 }), all = { ...serving.models, ...serving.extras };
  for (const r of p.rows) assert.equal(all[r.label].fits100, r.nGpu === 1 ? (r.fp8 ? "fp8-only" : true) : false, r.label);
  for (const [label, rec] of Object.entries(all)) assert.ok([true, false, "fp8-only"].includes(rec.fits100), `${label} has a fits100`);
  assert.ok(Object.entries(all).filter(([, r]) => r.fits100 === true).length >= 12);
});
