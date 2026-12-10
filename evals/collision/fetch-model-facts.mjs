// Reads the public facts about each open model from Hugging Face and writes evals/collision/model-facts.json, which gpu-plan.mjs reads.
// Nothing but a model's public name is sent; no key, no token, no account. A gated repository still shows its facts here; downloading its weights needs the owner's own acceptance and token, typed by the owner.
//   node evals/collision/fetch-model-facts.mjs [--out evals/collision/model-facts.json] [--only label,label] [--list]
// What it keeps for each model: size on disk of the top-level weight files and their precisions, the architecture numbers that decide memory (from config.json),
// the sampling defaults the server will apply (generation_config.json), and whether the chat template mentions tools and a thinking switch.
// What it does NOT do: guess. A number it cannot read is left out and said so; the planner then refuses to plan that model until someone fills it in.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

/** The line-up. tier 1: one GPU of 80 to 141 GB. tier 2: a node of 8 GPUs. Every id was read from the Hugging Face listing on 2 December 2026; a wrong id shows as a 404 below. */
export const CATALOGUE = [
  // tier 1: the owner's named families first
  { label: "gpt-oss-20b", hf: "openai/gpt-oss-20b", builder: "OpenAI", country: "US", tier: 1, thinks: true },
  { label: "qwen3-8-27b", hf: "Qwen/Qwen3.8-27B", builder: "Alibaba (Qwen)", country: "CN", tier: 1, thinks: true },
  { label: "qwen3-6-27b", hf: "Qwen/Qwen3.6-27B", builder: "Alibaba (Qwen)", country: "CN", tier: 1, thinks: true },
  { label: "gemma-4-31b", hf: "google/gemma-4-31B-it", builder: "Google", country: "US", tier: 1, thinks: true },
  { label: "inkling-2-mini", hf: "thinkingmachines/Inkling-2-Mini", builder: "Thinking Machines", country: "US", tier: 1, thinks: true },
  // tier 1: the rest of the spread, by builder, country and architecture
  { label: "ministral-3-14b", hf: "mistralai/Ministral-3-14B-Instruct-2512", builder: "Mistral", country: "FR", tier: 1, thinks: false },
  { label: "nemotron-3-nano", hf: "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16", builder: "NVIDIA", country: "US", tier: 1, thinks: true },
  { label: "olmo-3-7b", hf: "allenai/Olmo-3-7B-Instruct", builder: "Ai2", country: "US", tier: 1, thinks: false },
  { label: "olmo-3-1-32b", hf: "allenai/Olmo-3.1-32B-Instruct", builder: "Ai2", country: "US", tier: 1, thinks: false },
  { label: "glm-4-7-flash", hf: "zai-org/GLM-4.7-Flash", builder: "Zhipu (Z.ai)", country: "CN", tier: 1, thinks: true },
  // added on the owner's yes of 3 December 2026 (the most downloaded model on the site, and the popular MoE sibling of the Gemma 4 in the order); Hugging Face downloads over 30 days: 13.2M and 4.0M
  { label: "qwen3-14b", hf: "Qwen/Qwen3-14B", builder: "Alibaba (Qwen)", country: "CN", tier: 1, thinks: true },
  { label: "gemma-4-26b-a4b", hf: "google/gemma-4-26B-A4B-it", builder: "Google", country: "US", tier: 1, thinks: true },
  { label: "lfm2-5-24b", hf: "LiquidAI/LFM2.5-24B-A2B", builder: "Liquid AI", country: "US", tier: 1, thinks: false },
  { label: "kimi-linear-48b", hf: "moonshotai/Kimi-Linear-48B-A3B-Instruct", builder: "Moonshot", country: "CN", tier: 1, thinks: false },
  { label: "trinity-mini", hf: "arcee-ai/Trinity-Mini", builder: "Arcee", country: "US", tier: 1, thinks: false },
  { label: "exaone-4-32b", hf: "LGAI-EXAONE/EXAONE-4.0.1-32B", builder: "LG AI Research", country: "KR", tier: 1, thinks: true },
  { label: "sarvam-30b", hf: "sarvamai/sarvam-30b", builder: "Sarvam", country: "IN", tier: 1, thinks: true },
  { label: "granite-4-2-8b", hf: "ibm-granite/granite-4.2-8b", builder: "IBM", country: "US", tier: 1, thinks: false },
  // gated: the config is not public until the owner accepts the licence, so the numbers are Meta's published ones (32 layers, 8 key-value heads of size 128) and are checked on the pod after the download
  { label: "llama-3-1-8b", hf: "meta-llama/Llama-3.1-8B-Instruct", builder: "Meta", country: "US", tier: 1, thinks: false, manualArch: { modelType: "llama", layers: 32, hidden: 4096, heads: 32, kvHeads: 8, headDim: 128, maxPositions: 131072 } },
  { label: "apertus-8b", hf: "swiss-ai/Apertus-8B-Instruct-2509", builder: "Swiss AI (ETH, EPFL)", country: "CH", tier: 1, thinks: false },
  { label: "jamba2-mini", hf: "ai21labs/AI21-Jamba2-Mini", builder: "AI21", country: "IL", tier: 1, thinks: false },
  { label: "falcon-h1-34b", hf: "tiiuae/Falcon-H1-34B-Instruct", builder: "TII", country: "AE", tier: 1, thinks: false },
  { label: "phi-4", hf: "microsoft/phi-4", builder: "Microsoft", country: "US", tier: 1, thinks: false },
  { label: "smollm3-3b", hf: "HuggingFaceTB/SmolLM3-3B", builder: "Hugging Face", country: "FR/US", tier: 1, thinks: true },
  // tier 2: a node of 8 GPUs
  { label: "deepseek-v4-flash", hf: "deepseek-ai/DeepSeek-V4-Flash-0731", builder: "DeepSeek", country: "CN", tier: 2, thinks: true },
  { label: "deepseek-v4-pro", hf: "deepseek-ai/DeepSeek-V4-Pro-0813", builder: "DeepSeek", country: "CN", tier: 2, thinks: true },
  { label: "ergo", hf: "Amazon-FMR/Ergo", builder: "Amazon", country: "US", tier: 2, thinks: true },
  { label: "gpt-oss-120b", hf: "openai/gpt-oss-120b", builder: "OpenAI", country: "US", tier: 2, thinks: true },
  { label: "mistral-medium-3-5", hf: "mistralai/Mistral-Medium-3.5-128B", builder: "Mistral", country: "FR", tier: 2, thinks: false },
  { label: "minimax-m2-7", hf: "MiniMaxAI/MiniMax-M2.7", builder: "MiniMax", country: "CN", tier: 2, thinks: true },
  { label: "llama-4-scout", hf: "meta-llama/Llama-4-Scout-17B-16E-Instruct", builder: "Meta", country: "US", tier: 2, thinks: false },
];

const HF = "https://huggingface.co";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, { tries = 4, ms = 45000 } = {}) {
  let last = "";
  for (let i = 0; i < tries; i++) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
    try { const r = await fetch(url, { signal: ac.signal }); const body = await r.text(); if (r.status === 404 || r.status === 401 || r.status === 403) return { status: r.status, body }; if (r.ok) return { status: r.status, body }; last = `status ${r.status}`; }
    catch (e) { last = String(e?.cause?.code ?? e?.message ?? e).slice(0, 80); }
    finally { clearTimeout(t); }
    await sleep(1500 * (i + 1));
  }
  return { status: 0, body: "", error: last };
}
const json = (s) => { try { return JSON.parse(s); } catch { return undefined; } };

/** The numbers that decide memory, from a model's config.json (a multimodal wrapper keeps the language model's numbers in text_config). */
export function archFacts(cfg) {
  const t = cfg?.text_config ?? cfg?.llm_config ?? cfg ?? {};
  const pick = (...ks) => { for (const k of ks) if (t[k] !== undefined && t[k] !== null) return t[k]; return undefined; };
  const heads = pick("num_attention_heads", "n_head", "num_heads"), hidden = pick("hidden_size", "d_model", "n_embd");
  const lt = Array.isArray(t.layer_types) ? t.layer_types : undefined;
  const count = {}; if (lt) for (const x of lt) count[x] = (count[x] ?? 0) + 1;
  const pattern = t.hybrid_override_pattern ?? t.layers_block_type ?? undefined;
  return {
    modelType: cfg?.model_type, textModelType: t.model_type, architectures: cfg?.architectures,
    layers: pick("num_hidden_layers", "n_layer", "num_layers"), hidden, heads, kvHeads: pick("num_key_value_heads", "num_kv_heads", "n_head_kv", "multi_query_group_num"),
    headDim: pick("head_dim", "kv_channels") ?? (heads && hidden ? hidden / heads : undefined),
    layerTypes: lt ? count : undefined, hybridPattern: typeof pattern === "string" ? pattern : Array.isArray(pattern) ? pattern.join(",").slice(0, 300) : undefined,
    slidingWindow: pick("sliding_window", "window_size", "attention_window_size"), maxPositions: pick("max_position_embeddings", "max_seq_len", "seq_length"),
    experts: pick("num_local_experts", "num_experts", "n_routed_experts", "moe_num_experts"), expertsPerToken: pick("num_experts_per_tok", "moe_top_k", "top_k"), sharedExperts: pick("n_shared_experts", "num_shared_experts"),
    kvLoraRank: pick("kv_lora_rank"), ropeHeadDim: pick("qk_rope_head_dim"), vocab: pick("vocab_size"), dtype: cfg?.torch_dtype ?? cfg?.dtype ?? t.torch_dtype ?? t.dtype,
    quant: cfg?.quantization_config ? { method: cfg.quantization_config.quant_method, bits: cfg.quantization_config.bits ?? cfg.quantization_config.weight_bits } : undefined,
    looped: t.num_loops ?? t.loop_count ?? t.n_loops ?? undefined,
  };
}

/** What the server applies for sampling when nothing is set (vLLM reads the model's generation_config.json unless told not to). */
export const samplingFacts = (g) => g ? Object.fromEntries(["temperature", "top_p", "top_k", "min_p", "repetition_penalty", "do_sample", "max_new_tokens"].filter((k) => g[k] !== undefined).map((k) => [k, g[k]])) : undefined;

/** Does the chat template mention tools, and a thinking switch? A template with no word 'tools' will not render a tool list. */
export function templateFacts(text) {
  if (!text) return undefined;
  const s = typeof text === "string" ? text : Array.isArray(text) ? text.map((x) => x?.template ?? "").join("\n") : JSON.stringify(text);
  return { chars: s.length, mentionsTools: /\btools?\b/.test(s), thinkingSwitch: ["enable_thinking", "thinking", "reasoning_effort"].filter((w) => s.includes(w)) };
}

export async function factsFor(m) {
  const info = await get(`${HF}/api/models/${m.hf}?blobs=true`);
  if (info.status !== 200) return { ...m, error: `model info: ${info.status || info.error}` };
  const j = json(info.body) ?? {};
  const files = j.siblings ?? [];
  const top = files.filter((f) => !f.rfilename.includes("/"));
  const weights = top.filter((f) => /\.safetensors$/.test(f.rfilename)), other = top.filter((f) => /\.(bin|pt|gguf)$/.test(f.rfilename));
  const useWeights = weights.length ? weights : other;
  const [cfgR, genR] = await Promise.all([get(`${HF}/${m.hf}/raw/main/config.json`), get(`${HF}/${m.hf}/raw/main/generation_config.json`)]);
  const hasJinja = top.some((f) => f.rfilename === "chat_template.jinja");
  const tmplR = hasJinja ? await get(`${HF}/${m.hf}/raw/main/chat_template.jinja`) : await get(`${HF}/${m.hf}/raw/main/tokenizer_config.json`);
  const tmpl = hasJinja ? tmplR.body : json(tmplR.body)?.chat_template;
  const cfg = cfgR.status === 200 ? json(cfgR.body) : undefined;
  const gen = genR.status === 200 ? json(genR.body) : undefined;
  return {
    ...m, gated: j.gated || false, license: j.cardData?.license ?? j.tags?.find((t) => t.startsWith("license:"))?.slice(8), created: j.createdAt, lastModified: j.lastModified, pipeline: j.pipeline_tag,
    storedGB: Math.round(useWeights.reduce((s, f) => s + (f.size ?? 0), 0) / 1e7) / 100, weightFiles: useWeights.length,
    paramsTotal: j.safetensors?.total, paramsByDtype: j.safetensors?.parameters,
    arch: cfg ? archFacts(cfg) : m.manualArch ? { ...m.manualArch, source: "published by the builder, not read from config.json (gated)" } : undefined, sampling: samplingFacts(gen), template: templateFacts(tmpl),
    sources: [`${HF}/api/models/${m.hf}`, cfgR.status === 200 ? `${HF}/${m.hf}/raw/main/config.json` : `config.json: status ${cfgR.status || cfgR.error}`],
    missing: [cfg ? undefined : "config.json", gen ? undefined : "generation_config.json (the server then uses its own defaults)", tmpl ? undefined : "chat template"].filter(Boolean),
  };
}

async function pool(items, n, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } })); return out; }

export async function main(argv = process.argv.slice(2)) {
  const { values: v } = parseArgs({ args: argv, options: { out: { type: "string" }, only: { type: "string" }, list: { type: "boolean" } } });
  const only = v.only ? new Set(v.only.split(",")) : undefined;
  const items = CATALOGUE.filter((m) => !only || only.has(m.label));
  if (v.list) { for (const m of items) console.log(`tier ${m.tier}  ${m.label.padEnd(20)} ${m.hf}  (${m.builder}, ${m.country})`); return; }
  const out = resolve(v.out ?? new URL("./model-facts.json", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const rows = await pool(items, 4, factsFor);
  for (const r of rows) console.log(r.error ? `${r.label.padEnd(20)} FAILED ${r.error}` : `${r.label.padEnd(20)} ${String(r.storedGB).padStart(7)} GB  layers ${r.arch?.layers ?? "?"}  kv ${r.arch?.kvHeads ?? "?"}x${r.arch?.headDim ?? "?"}  ${r.gated ? "GATED " : ""}${r.missing?.length ? "missing: " + r.missing.join(", ") : ""}`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ read: new Date().toISOString(), note: "Read from the public Hugging Face pages. storedGB is the top-level weight files as stored (several precisions mixed for some models). Regenerate with fetch-model-facts.mjs.", models: rows }, null, 1) + "\n");
  console.log(`wrote ${rows.length} model(s) to ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
