// Tests for the GPU dry run and the facts reader: the arithmetic is checked against sums worked by hand, and the real facts file must plan without a gap.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVE_B, GPUS, kvBytes, loadFacts, minGpus, plan, render, servedGB, unplannable, weightsReadGB } from "./gpu-plan.mjs";
import { CATALOGUE, archFacts, samplingFacts, templateFacts } from "./fetch-model-facts.mjs";

const llama = { label: "llama-like", storedGB: 16.06, paramsTotal: 8.03e9, paramsByDtype: { BF16: 8.03e9 }, arch: { layers: 32, kvHeads: 8, headDim: 128 } };

test("weights held on the GPU: 16 bits count 2 bytes, packed four-bit values half a byte, FP8 one byte; FP8 serving halves a 16-bit model", () => {
  assert.ok(Math.abs(servedGB(llama) - 16.06) < 0.01);
  assert.ok(Math.abs(servedGB(llama, { fp8: true }) - 8.53) < 0.01);
  assert.ok(Math.abs(servedGB({ storedGB: 99, paramsTotal: 21e9, paramsByDtype: { U8: 20e9, BF16: 1e9 } }) - 12) < 1e-9, "20 billion packed four-bit values are 10 GB, a billion 16-bit ones 2 GB");
  assert.ok(Math.abs(servedGB({ storedGB: 99, paramsTotal: 3e9, paramsByDtype: { F32: 3e9 } }) - 6) < 1e-9, "a model stored in 32 bits is served in 16");
});

test("KV cache: all layers full, sliding layers stop at their window, latent attention and hybrids count only their attention layers", () => {
  assert.equal(kvBytes(llama, 1000, 2), 32 * 1000 * 2 * 8 * 128 * 2);
  const oss = { label: "gpt-oss-20b", arch: { layers: 24, kvHeads: 8, headDim: 64, slidingWindow: 128, layerTypes: { sliding_attention: 12, full_attention: 12 } } };
  assert.equal(kvBytes(oss, 14000, 2), 12 * 14000 * 2048 + 12 * 128 * 2048);
  assert.equal(kvBytes({ label: "kimi-linear-48b", arch: { layers: 27 } }, 1000, 2), 7 * 1000 * 576 * 2, "7 latent-attention layers of 27");
  assert.equal(kvBytes({ label: "nemotron-3-nano", arch: { layers: 52, kvHeads: 2, headDim: 128, hybridPattern: "MEM*EM*E" } }, 1000, 2), 2 * 1000 * 2 * 2 * 128 * 2, "only the starred layers hold keys and values");
  assert.ok(kvBytes({ label: "deepseek-v4-pro", arch: {} }, 10000, 1) <= 10000 * 4096);
});

test("a mixture model reads only the experts that are picked: one request reads the shared part plus k/E of the experts, many requests read nearly all", () => {
  const moe = { arch: { experts: 32, expertsPerToken: 4 } };
  assert.ok(Math.abs(weightsReadGB(moe, 100, 1) - 100 * (0.1 + 0.9 * 0.125)) < 1e-9);
  assert.ok(weightsReadGB(moe, 100, 64) > 99);
  assert.equal(weightsReadGB({ arch: {} }, 100, 8), 100, "a dense model reads everything");
});

test("the smallest number of GPUs: 60 GB fits one 80 GB card with room for the workspace, 140 GB needs four, and a model too big for eight says so", () => {
  const o = { seqs: 1, ctx: 1000, kvB: 2 };
  const m = (gb) => ({ label: "x", storedGB: gb, arch: { layers: 1, kvHeads: 1, headDim: 1 } });
  assert.equal(minGpus(m(60), GPUS.h100, o).n, 1);
  assert.equal(minGpus(m(60), GPUS.h200, o).n, 1);
  assert.equal(minGpus(m(140), GPUS.h100, o).n, 4);
  assert.equal(minGpus(m(100), GPUS.h200, o).n, 1);
  assert.equal(minGpus(m(2000), GPUS.h200, o).n, undefined);
});

test("a model whose numbers are missing is not planned, and says why", () => {
  assert.match(unplannable({ label: "a", error: "model info: 404" }), /could not be read/);
  assert.match(unplannable({ label: "a", arch: undefined }), /not public/);
  assert.match(unplannable({ label: "no-such", arch: { layers: 1, kvHeads: 1 } }), /active parameters/);
});

test("the facts that were read plan without a gap: every catalogued model has facts or a stated reason, the plan renders, and times are positive", () => {
  const facts = loadFacts();
  assert.equal(facts.length, CATALOGUE.length);
  for (const m of facts) assert.ok(!m.error, `${m.label}: ${m.error}`);
  const o = { gpu: "h200", hours: 8, seqs: 8, ctx: 14000, thinkTokens: 1500, netMBps: 200, floorMs: 12, bwEff: 0.55 };
  const p = plan(facts, o);
  assert.ok(p.rows.length >= 25, "almost every model plans");
  for (const r of p.rows) { for (const [k, v] of Object.entries(r.t)) assert.ok(Number.isFinite(v) && v >= 0, `${r.label} ${k} = ${v}`); assert.ok(r.needGB > r.servedGB, r.label); }
  for (const s of p.skipped) assert.match(s.why, /gated|not public/);
  const text = render(p, o);
  assert.match(text, /GPU plan: dry run, arithmetic only/);
  assert.match(text, /One H200 141GB: minutes per model/);
  for (const l of Object.keys(ACTIVE_B)) assert.ok(CATALOGUE.some((c) => c.label === l), `${l} is in the active-parameter table but not in the catalogue`);
});

test("the giants need more than one card, and the dense 27B and the 20B mixture fit one H200", () => {
  const by = Object.fromEntries(loadFacts().map((m) => [m.label, m]));
  const o = { seqs: 8, ctx: 14000, kvB: 2 };
  assert.equal(minGpus(by["gpt-oss-20b"], GPUS.h200, o).n, 1);
  assert.equal(minGpus(by["qwen3-8-27b"], GPUS.h200, o).n, 1);
  assert.equal(minGpus(by["deepseek-v4-pro"], GPUS.h200, { ...o, kvB: 1 }).n, 8);
  assert.equal(minGpus(by["deepseek-v4-pro"], GPUS.h100, { ...o, kvB: 1 }).n, undefined, "893 GB does not fit eight 80 GB cards once the workspace is counted");
});

test("the facts reader: a multimodal wrapper keeps the language model's numbers in text_config; sampling defaults and the template's switches are read, not guessed", () => {
  const a = archFacts({ model_type: "wrap", text_config: { model_type: "txt", num_hidden_layers: 4, hidden_size: 64, num_attention_heads: 8, num_key_value_heads: 2, layer_types: ["full_attention", "sliding_attention", "sliding_attention", "full_attention"], sliding_window: 16 } });
  assert.equal(a.layers, 4); assert.equal(a.headDim, 8); assert.deepEqual(a.layerTypes, { full_attention: 2, sliding_attention: 2 }); assert.equal(a.slidingWindow, 16);
  assert.deepEqual(samplingFacts({ temperature: 0.6, top_p: 0.95, bos_token_id: 1 }), { temperature: 0.6, top_p: 0.95 });
  assert.equal(samplingFacts(undefined), undefined);
  const tmpl = "{% if tools %}{{ tools }}{% endif %}{% if enable_thinking %}";
  assert.deepEqual(templateFacts(tmpl), { chars: tmpl.length, mentionsTools: true, thinkingSwitch: ["enable_thinking", "thinking"] });
  assert.equal(templateFacts("hello").mentionsTools, false);
  assert.equal(templateFacts(undefined), undefined);
});
