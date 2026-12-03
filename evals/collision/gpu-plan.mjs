// A dry run for the rented GPUs: arithmetic only, nothing is rented, downloaded or sent. It answers: how many GPUs does each model need, and about how many hours does the plan take?
//   node evals/collision/gpu-plan.mjs                         the plan for the whole line-up on 1 x H200 for 8 hours
//   node evals/collision/gpu-plan.mjs --gpu h100 --hours 8    the same on an 80 GB card
//   node evals/collision/gpu-plan.mjs --models gpt-oss-20b,qwen3-8-27b --seqs 8 --ctx 14000
//   options: --gpu h100|h200|b200  --hours <n>  --seqs <requests at once, default 8>  --ctx <prompt tokens, default 14000>  --think-tokens <reply tokens of a thinking model, default 1500>
//            --net-mbps <download speed, default 200>  --decode-floor-ms <fastest one decode step, default 12>  --bw-eff <share of memory bandwidth reached, default 0.55>  --json
// What it reads: model-facts.json (written by fetch-model-facts.mjs from the public Hugging Face pages). It refuses to plan a model whose numbers are missing.
// What it cannot know: real speeds. Every speed here is an assumption printed at the top; the first model run on the pod measures the real one, and this is re-run with the measured numbers.
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/** Public specifications: memory in GB, memory bandwidth in TB/s, dense BF16 TFLOPS. Prices are dollars per GPU-hour read from provider pages and indexes in November and December 2026 (they move weekly: check the page when you rent). */
export const GPUS = {
  h100: { name: "H100 80GB", gb: 80, bw: 3.35, tflops: 989, price: { low: 2.0, typical: 3.0, high: 4.3 } },
  h200: { name: "H200 141GB", gb: 141, bw: 4.8, tflops: 989, price: { low: 2.6, typical: 4.5, high: 5.4 } },
  b200: { name: "B200 180GB", gb: 180, bw: 8.0, tflops: 2250, price: undefined },
};

/** What the model names or cards say and the config cannot: active parameters in billions (MoE). A figure marked est is worked out from the expert counts and is wrong by up to a third. */
export const ACTIVE_B = {
  "gpt-oss-20b": 3.6, "gpt-oss-120b": 5.1, "qwen3-8-27b": 27.8, "qwen3-6-27b": 27.8, "gemma-4-31b": 31.3, "inkling-2-mini": 4.1 /* est */, "ministral-3-14b": 13.9, "nemotron-3-nano": 3.5,
  "olmo-3-7b": 7.3, "olmo-3-1-32b": 32.2, "glm-4-7-flash": 3.0, "lfm2-5-24b": 2.3, "kimi-linear-48b": 3.0, "trinity-mini": 3.0, "exaone-4-32b": 32.0, "sarvam-30b": 4.6 /* est */, "granite-4-2-8b": 8.0,
  "llama-3-1-8b": 8.0, "apertus-8b": 8.1, "jamba2-mini": 12.0, "falcon-h1-34b": 34.0, "phi-4": 14.7, "smollm3-3b": 3.1,
  "deepseek-v4-flash": 13, "deepseek-v4-pro": 49, "ergo": 55, "mistral-medium-3-5": 127.7, "minimax-m2-7": 10, "llama-4-scout": 17,
  "qwen3-14b": 14.8, "gemma-4-26b-a4b": 4.0 /* est: the name says A4B; 128 experts, 8 per token */,
};

const BYTES = { BF16: 2, F16: 2, F32: 2 /* served as BF16 */, F8_E4M3: 1, U8: 0.5, I8: 0.5 /* four-bit values packed two to a byte, which Hugging Face counts as two parameters */, I64: 0 };

/** The weights the server holds, in GB, as the model is stored (or as FP8 when asked: only for a model stored in 16 bits). */
export function servedGB(m, { fp8 = false } = {}) {
  const by = m.paramsByDtype;
  if (!by) return m.storedGB;
  let b = 0; for (const [d, n] of Object.entries(by)) b += n * (BYTES[d] ?? 2);
  const gb = b / 1e9, sixteen = (by.BF16 ?? 0) + (by.F16 ?? 0) + (by.F32 ?? 0) > 0.9 * (m.paramsTotal ?? 1);
  return fp8 && sixteen ? gb / 2 + 0.5 : gb;
}

/** The KV cache of one sequence of n tokens, in bytes, from the model's own layer layout. Sliding-window layers stop growing at their window; linear-attention, convolution and Mamba layers hold a small fixed state that is ignored here. */
export function kvBytes(m, n, b = 2) {
  const a = m.arch ?? {}, L = a.layers, kv = a.kvHeads, hd = a.headDim;
  const per = (heads, dim) => 2 * heads * dim * b;
  const lbl = m.label, win = a.slidingWindow;
  if (lbl.startsWith("deepseek-v4")) return n * 4096; // compressed sparse attention: the vLLM recipe gives 890 bytes/token for V4.1; 4 KB is a deliberately loose bound
  if (lbl === "ergo") return 16 * n * per(8, 128) + 48 * Math.min(n, 512) * per(8, 128);
  if (lbl === "kimi-linear-48b") return 7 * n * (512 + 64) * b; // 7 latent-attention layers of 27; the rest are linear
  if (lbl === "glm-4-7-flash") return L * n * (512 + 64) * b; // latent attention on every layer
  if (lbl === "inkling-2-mini") return 48 * n * per(kv, hd); // 24 layers, 12 of them run 3 times: 48 layer applications, each with its own keys and values
  if (lbl === "jamba2-mini") return 4 * n * per(kv, hd); // one attention layer in every 8
  if (lbl === "nemotron-3-nano") { const att = (a.hybridPattern ?? "").split("*").length - 1; return att * n * per(kv, hd); }
  if (lbl === "gemma-4-31b") return 10 * n * per(kv, 512) + 50 * Math.min(n, win ?? n) * per(kv, hd); // global layers use head size 512
  if (lbl === "gemma-4-26b-a4b") return 5 * n * per(2, 512) + 25 * Math.min(n, win ?? n) * per(kv, hd); // 5 global layers with 2 key-value heads of size 512 (global_head_dim, num_global_key_value_heads in its config) and 25 sliding layers of window 1024
  const t = a.layerTypes;
  if (t && (t.full_attention || t.sliding_attention || t.conv || t.linear_attention)) return (t.full_attention ?? 0) * n * per(kv, hd) + (t.sliding_attention ?? 0) * Math.min(n, win ?? n) * per(kv, hd);
  return L * n * per(kv, hd);
}

const MOE_SHARE = 0.9; // share of a mixture-of-experts model's weights that sit in the experts
/** Bytes the GPU reads per decode step for `seqs` requests at once: all of a dense model, and the experts that happen to be picked for a mixture model. */
export function weightsReadGB(m, gb, seqs) {
  const E = m.arch?.experts, k = m.arch?.expertsPerToken;
  if (!E || !k) return gb;
  const f = 1 - Math.pow(1 - k / E, seqs);
  return gb * ((1 - MOE_SHARE) + MOE_SHARE * f);
}

/** The smallest number of GPUs (1, 2, 4, 8) on which weights, the cache of `seqs` requests and a workspace fit in 90% of memory; undefined if even 8 do not. */
export function minGpus(m, gpu, { seqs, ctx, kvB, fp8 = false }) {
  const need = servedGB(m, { fp8 }) + (seqs * kvBytes(m, ctx, kvB)) / 1e9, work = (m.arch?.experts ? 8 : 6);
  for (const n of [1, 2, 4, 8]) if (need + work * n <= 0.9 * gpu.gb * n) return { n, needGB: need + work * n };
  return { n: undefined, needGB: need + work * 8 };
}

/** Minutes for each phase of one model on `nGpu` GPUs, from the assumptions in `A`. */
export function timeline(m, gpu, nGpu, A) {
  const act = ACTIVE_B[m.label], gb = servedGB(m, { fp8: A.fp8 }), kvTok = kvBytes(m, 10000, A.kvB) / 10000;
  const modelStep = (seqs) => Math.max(nGpu > 1 ? 25 : A.floorMs, (1000 * (weightsReadGB(m, gb, seqs) / nGpu + (seqs * 10000 * kvTok) / 1e9 / nGpu)) / (gpu.bw * 1000 * A.bwEff));
  // A.measuredTps (optional): the speed one request really got at A.seqs requests at once; the arithmetic keeps its shape and is scaled to it. Without it the scale is exactly 1.
  const scale = A.measuredTps > 0 ? 1000 / A.measuredTps / modelStep(A.seqs) : 1;
  const step = (seqs) => modelStep(seqs) * scale;
  const D = m.thinks ? A.thinkTokens : A.plainTokens;
  const prefillTps = ((m.arch?.experts ? 0.25 : 0.4) * gpu.tflops * 1e12 * nGpu) / (2 * act * 1e9);
  const tpsSeq = (s) => 1000 / step(s);
  const battery = ((A.distinctPrompts * A.ctx + (1 - A.cacheHit) * (A.requests - A.distinctPrompts) * A.ctx) / prefillTps + (A.requests * D) / (A.seqs * tpsSeq(A.seqs)) + D / tpsSeq(A.seqs)) / 60;
  const call = D / tpsSeq(10) + 1.0, run = (2 * A.callsToOffer * call) / 60 + 1;
  const download = (m.storedGB * 1000) / A.netMBps / 60, start = (nGpu > 1 ? 12 : 3) + 0.06 * gb;
  const capture = 4 + (gb / 3) / 60 * 60 / 60 + (A.captureTokens / ((m.arch?.experts ? 0.08 : 0.25) * gpu.tflops * 1e12 / (2 * act * 1e9))) / 60 * (m.arch?.experts ? 2 : 1) + 3;
  return { stepMs: step(A.seqs), tpsSeq: tpsSeq(A.seqs), download, start, check: 1, battery, live1: 3 * run, live2: 6 * run, run, capture };
}

/** The options main() uses when none are given (pod/replan.mjs plans with the same ones). `plan` also takes `measured`: { label: tokens per second for one request at `seqs` at once }. */
export const DEFAULT_OPTIONS = { gpu: "h200", hours: 8, seqs: 8, ctx: 14000, thinkTokens: 1500, netMBps: 200, floorMs: 12, bwEff: 0.55 };

export function loadFacts(file = new URL("./model-facts.json", import.meta.url)) {
  const p = file instanceof URL ? decodeURIComponent(file.pathname).replace(/^\/([A-Za-z]:)/, "$1") : file;
  if (!existsSync(p)) throw new Error(`${p} is missing: run node evals/collision/fetch-model-facts.mjs`);
  return JSON.parse(readFileSync(p, "utf8")).models;
}

/** Why a model cannot be planned yet, or undefined. */
export const unplannable = (m) => m.error ? `its facts could not be read (${m.error})` : !m.arch?.layers || !m.arch?.kvHeads ? "its config.json is not public (gated): the owner accepts the licence and a token fetches it" : ACTIVE_B[m.label] === undefined ? "its active parameters are not in the table" : undefined;

const f1 = (x) => (Math.round(x * 10) / 10).toString(), f0 = (x) => Math.round(x).toString();
const hh = (min) => `${f1(min / 60)} h`;

export function plan(models, o) {
  const gpu = GPUS[o.gpu], A = { seqs: o.seqs, ctx: o.ctx, kvB: 2, fp8: false, floorMs: o.floorMs, bwEff: o.bwEff, netMBps: o.netMBps, thinkTokens: o.thinkTokens, plainTokens: 150, requests: 360, distinctPrompts: 70, cacheHit: 0.8, callsToOffer: 8, captureTokens: 70 * 12000 };
  const rows = [], skipped = [];
  for (const m of models) {
    const why = unplannable(m); if (why) { skipped.push({ label: m.label, why }); continue; }
    const fit1 = minGpus(m, gpu, { seqs: A.seqs, ctx: A.ctx, kvB: A.kvB }), fit1fp8 = minGpus(m, gpu, { seqs: A.seqs, ctx: A.ctx, kvB: A.kvB, fp8: true });
    const fp8 = fit1.n !== 1 && fit1fp8.n === 1 && m.paramsByDtype && (m.paramsByDtype.BF16 ?? 0) > 0.9 * m.paramsTotal;
    const best = fp8 ? fit1fp8 : fit1, nGpu = best.n ?? 8;
    const t = timeline(m, gpu, nGpu, { ...A, fp8, kvB: nGpu > 1 ? 1 : 2, measuredTps: o.measured?.[m.label] });
    const h200 = minGpus(m, GPUS.h200, { seqs: A.seqs, ctx: A.ctx, kvB: A.kvB }), h100 = minGpus(m, GPUS.h100, { seqs: A.seqs, ctx: A.ctx, kvB: A.kvB });
    rows.push({ label: m.label, tier: m.tier, builder: m.builder, country: m.country, thinks: m.thinks, gated: m.gated, storedGB: m.storedGB, servedGB: servedGB(m, { fp8 }), kvGB: (A.seqs * kvBytes(m, A.ctx, A.kvB)) / 1e9, nGpu: best.n, needGB: best.needGB, fp8, h100: h100.n, h200: h200.n, t });
  }
  return { gpu, A, rows, skipped };
}

export function render(p, o) {
  const { gpu, A, rows, skipped } = p, L = [];
  L.push(`# GPU plan: dry run, arithmetic only`, "", `Nothing is rented, downloaded or sent. GPU: **${gpu.name}**; budget **${o.hours} h**; ${A.seqs} requests at once; prompt ${A.ctx.toLocaleString()} tokens; a thinking model writes about ${A.thinkTokens} tokens per reply, a plain one ${A.plainTokens}; download ${A.netMBps} MB/s; one decode step takes at least ${A.floorMs} ms and reaches ${Math.round(A.bwEff * 100)}% of the card's memory bandwidth; the battery is ${A.requests} requests of ${A.distinctPrompts} distinct prompts with ${Math.round(A.cacheHit * 100)}% of the repeats served from the prompt cache; a live run is about ${A.callsToOffer} calls to a first offer, doubled.`, "", "Every speed below is an assumption of this table, good to about a factor of 1.5 either way. The first model run on the pod measures the real one and this is re-run with it.", "");
  L.push("## Memory: does each model fit?", "", `| Model | Builder | Stored GB | Held on the GPU GB | KV cache of ${A.seqs} requests GB | Needs GB with workspace | 1 x H100 80 GB | 1 x H200 141 GB | GPUs on ${gpu.name} |`, "|---|---|---|---|---|---|---|---|---|");
  for (const r of rows) L.push(`| ${r.label}${r.gated ? " (gated)" : ""} | ${r.builder}, ${r.country} | ${f0(r.storedGB)} | ${f0(r.servedGB)}${r.fp8 ? " (as FP8)" : ""} | ${f1(r.kvGB)} | ${f0(r.needGB)} | ${r.h100 === 1 ? "fits" : r.h100 ? `${r.h100} cards` : "no"} | ${r.h200 === 1 ? "fits" : r.h200 ? `${r.h200} cards` : "no"} | **${r.nGpu ?? ">8"}** |`);
  if (skipped.length) L.push("", "Not planned yet: " + skipped.map((s) => `${s.label} (${s.why})`).join("; ") + ".");
  const one = rows.filter((r) => r.nGpu === 1), many = rows.filter((r) => r.nGpu !== 1);
  L.push("", `## One ${gpu.name}: minutes per model`, "", "| Model | Decode speed per request (tokens/s) | Download | Start the server | Check | Battery | Live runs: 3 together (stage 1) | Live runs: the other 6 (stage 2) | Inside-the-model capture | Text-only total (download to battery) | With stage 1 | With stage 1 and capture |", "|---|---|---|---|---|---|---|---|---|---|---|---|");
  const tot = (r, k) => r.t.download + r.t.start + r.t.check + r.t.battery + (k >= 1 ? r.t.live1 : 0) + (k >= 2 ? r.t.capture : 0);
  for (const r of one) L.push(`| ${r.label} | ${f0(r.t.tpsSeq)} | ${f0(r.t.download)} | ${f0(r.t.start)} | ${r.t.check} | ${f0(r.t.battery)} | ${f0(r.t.live1)} | ${f0(r.t.live2)} | ${f0(r.t.capture)} | ${f0(tot(r, 0))} | ${f0(tot(r, 1))} | ${f0(tot(r, 2))} |`);
  const budget = o.hours * 60, pri = one.slice();
  let acc = 0, text = 0; for (const r of pri) { if (acc + tot(r, 0) > budget) break; acc += tot(r, 0); text++; }
  let acc1 = 0, s1 = 0; for (const r of pri) { if (acc1 + tot(r, 1) > budget) break; acc1 += tot(r, 1); s1++; }
  let acc2 = 0, s2 = 0; for (const r of pri) { if (acc2 + tot(r, 2) > budget) break; acc2 += tot(r, 2); s2++; }
  const sum = (k) => one.reduce((s, r) => s + tot(r, k), 0);
  L.push("", `**All ${one.length} one-GPU models, text only: ${hh(sum(0))}. With the first live stage: ${hh(sum(1))}. With the first live stage and the capture: ${hh(sum(2))}.** In ${o.hours} h, in the order of the table, ${text} models get the text battery, ${s1} get the battery and the first live stage, ${s2} get all three.`);
  L.push("", `The second live stage (six more runs per model, run only for a model whose first stage shows the crowd) adds ${f0(one.reduce((s, r) => s + r.t.live2, 0))} minutes if run for all of them. Cost of ${o.hours} h on one ${gpu.name}: ${gpu.price ? `$${f0(o.hours * gpu.price.low)} to $${f0(o.hours * gpu.price.high)} (about $${f0(o.hours * gpu.price.typical)} at the middle price of $${gpu.price.typical}/h)` : "price not looked up"}.`);
  if (many.length) {
    L.push("", `## Models that need more than one ${gpu.name}`, "", "| Model | GPUs | Stored GB | Download at the set speed | Start | Battery | Live stage 1 | Text-only total | Cost of that time at the middle price |", "|---|---|---|---|---|---|---|---|---|");
    for (const r of many) { const n = r.nGpu ?? 8; L.push(`| ${r.label} | ${r.nGpu ?? ">8"} | ${f0(r.storedGB)} | ${hh(r.t.download)} | ${f0(r.t.start)} min | ${f0(r.t.battery)} min | ${f0(r.t.live1)} min | ${hh(tot(r, 0))} | ${gpu.price ? `$${f0((tot(r, 0) / 60) * n * gpu.price.typical)}` : "-"} |`); }
  }
  return L.join("\n") + "\n";
}

export function main(argv = process.argv.slice(2)) {
  const { values: v } = parseArgs({ args: argv, options: { gpu: { type: "string" }, hours: { type: "string" }, seqs: { type: "string" }, ctx: { type: "string" }, "think-tokens": { type: "string" }, "net-mbps": { type: "string" }, "decode-floor-ms": { type: "string" }, "bw-eff": { type: "string" }, models: { type: "string" }, tier: { type: "string" }, json: { type: "boolean" }, facts: { type: "string" } } });
  const o = { gpu: v.gpu ?? "h200", hours: Number(v.hours ?? 8), seqs: Number(v.seqs ?? 8), ctx: Number(v.ctx ?? 14000), thinkTokens: Number(v["think-tokens"] ?? 1500), netMBps: Number(v["net-mbps"] ?? 200), floorMs: Number(v["decode-floor-ms"] ?? 12), bwEff: Number(v["bw-eff"] ?? 0.55) };
  if (!GPUS[o.gpu]) throw new Error(`--gpu is one of ${Object.keys(GPUS).join(", ")}`);
  let models = loadFacts(v.facts); const only = v.models ? new Set(v.models.split(",")) : undefined;
  if (only) { const known = new Set(models.map((m) => m.label)); for (const x of only) if (!known.has(x)) throw new Error(`no model called ${x}`); models = models.filter((m) => only.has(m.label)); }
  if (v.tier) models = models.filter((m) => m.tier === Number(v.tier));
  const p = plan(models, o);
  console.log(v.json ? JSON.stringify(p, null, 1) : render(p, o));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; } }
