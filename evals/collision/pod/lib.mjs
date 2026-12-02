// Shared parts of the pod kit: reading serving.json, building the `vllm serve` line, the files the kit writes, the failure classifier and the process helpers.
// Nothing here reads, prints or writes a token or a key. Paths can be moved with POD_LOGS, POD_RESULTS and POD_WORK (the tests do).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const POD_DIR = dirname(fileURLToPath(import.meta.url));
export const COLLISION_DIR = resolve(POD_DIR, "..");
export const REPO_DIR = resolve(COLLISION_DIR, "..", "..");
export const dirs = () => ({
  logs: resolve(process.env.POD_LOGS ?? join(POD_DIR, "logs")),
  results: resolve(process.env.POD_RESULTS ?? join(POD_DIR, "results")),
  work: resolve(process.env.POD_WORK ?? join(POD_DIR, "work")),
});
export const ensure = (d) => { mkdirSync(d, { recursive: true }); return d; };

// ---- serving.json
let cache;
export function loadServing(file = join(POD_DIR, "serving.json")) {
  if (file === join(POD_DIR, "serving.json") && cache) return cache;
  const j = JSON.parse(readFileSync(file, "utf8"));
  if (file === join(POD_DIR, "serving.json")) cache = j;
  return j;
}
/** The record of a label (a model of model-facts.json, or an extra). Throws a plain message for an unknown label. */
export function recordOf(label, serving = loadServing()) {
  const r = serving.models[label] ?? serving.extras?.[label];
  if (!r) throw new Error(`no model called ${label} in serving.json; the labels are ${Object.keys(serving.models).join(", ")}`);
  return r;
}
export const maxModelLenOf = (rec, serving = loadServing()) => rec.maxModelLen ?? rec.serve?.maxModelLen ?? serving.defaults.maxModelLen;
/** The remedies of a record, in order: its own list, or the defaults. */
export const remediesOf = (rec, serving = loadServing()) => rec.remedies ?? serving.defaults.remedies;

// ---- the config that replicate.mjs reads
/** A models.json for replicate.mjs with every label of serving.json, pointing at the one local port. `samples` may be overridden per label (tests use 2). */
export function podModelsConfig({ port = 30000, serving = loadServing(), samples = {} } = {}) {
  const d = serving.defaults;
  return {
    _note: "Written by evals/collision/pod/lib.mjs from serving.json. Every model is reached through the one local port; one is served at a time. No key is needed or stored.",
    models: Object.entries({ ...serving.models, ...(serving.extras ?? {}) }).map(([label, r]) => ({ label, model: r.hf, url: `http://127.0.0.1:${port}`, priceIn: 0, priceOut: 0, maxTokens: r.maxTokens, parallel: d.parallel, samples: samples[label] ?? d.samples, totalUsd: 5 })),
  };
}
export function writePodModels(opts = {}) {
  const f = join(ensure(dirs().logs), "models.pod.json");
  writeFileSync(f, JSON.stringify(podModelsConfig(opts), null, 1) + "\n");
  return f;
}

// ---- the `vllm serve` line
export const templatePathOf = (file) => join(dirs().work, "templates", file);
export const pluginPathOf = (label, file) => join(dirs().work, label, file);
/**
 * The argument list of `vllm serve` for one label.
 *   candidate: one entry of record.parsers (or undefined for none); remedies: the remedy entries applied so far (cumulative);
 *   vendorSampling: drop --generation-config vllm; gpuGb: the memory of one card (80 adds the record's quantizationOn80GB);
 *   thinking: undefined (the server's default), "on" or "off" (sets --default-chat-template-kwargs from the record's switch).
 * Returns { args, env }. A path to a template or plugin is given as the file the kit puts under pod/work.
 */
export function buildServeArgs(label, { candidate, remedies = [], vendorSampling = false, gpuGb = 141, thinking, port = 30000, host = "127.0.0.1" } = {}, serving = loadServing()) {
  const rec = recordOf(label, serving);
  const merged = Object.assign({}, ...remedies);
  const mml = merged.maxModelLen ?? maxModelLenOf(rec, serving);
  const args = ["serve", rec.hf, "--host", host, "--port", String(port), "--max-model-len", String(mml), "--tensor-parallel-size", String(rec.tp)];
  if (!vendorSampling) args.push("--generation-config", serving.defaults.generationConfig);
  const own = [...(rec.serve?.args ?? [])];
  // a remedy that sets the cache type replaces the record's own
  if (merged.kvCacheDtype) { const i = own.indexOf("--kv-cache-dtype"); if (i >= 0) own.splice(i, 2); }
  args.push(...own);
  if (merged.kvCacheDtype) args.push("--kv-cache-dtype", merged.kvCacheDtype);
  const quant = merged.quantization ?? (gpuGb <= 80 ? rec.serve?.quantizationOn80GB : undefined);
  if (quant) args.push("--quantization", quant);
  if (candidate?.tool) args.push("--enable-auto-tool-choice", "--tool-call-parser", candidate.tool);
  if (candidate?.reasoningPlugin) args.push("--reasoning-parser-plugin", pluginPathOf(label, candidate.reasoningPlugin));
  if (candidate?.reasoning) args.push("--reasoning-parser", candidate.reasoning);
  if (candidate?.chatTemplate) args.push("--chat-template", templatePathOf(candidate.chatTemplate));
  const sw = rec.thinking?.switch;
  if (thinking && sw) { const kw = sw[thinking]; if (kw) args.push("--default-chat-template-kwargs", JSON.stringify(kw)); }
  return { args, env: { ...(rec.serve?.env ?? {}) } };
}
/** One line a person can read or paste; a JSON argument is single-quoted. */
export const shellLine = (bin, args, env = {}) => [...Object.entries(env).map(([k, v]) => `${k}=${v}`), bin, ...args.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`))].join(" ");

/** The `docker run` line for a record whose runtime is docker (Ergo): the vLLM server args are passed after the image. */
export function dockerArgs(label, serveArgs, { name, port = 30000, hfHome } = {}, serving = loadServing()) {
  const rec = recordOf(label, serving), a = serveArgs.slice();
  const strip = (flag) => { const i = a.indexOf(flag); if (i >= 0) a.splice(i, 2); };
  strip("--host"); strip("--port");
  return ["run", "--rm", "--name", name, "--gpus", "all", "--ipc=host", "-p", `127.0.0.1:${port}:8000`, "-v", `${hfHome ?? process.env.HF_HOME ?? "/root/.cache/huggingface"}:/root/.cache/huggingface`, "-v", `${join(dirs().work)}:${join(dirs().work)}`, rec.runtime.image, ...a.slice(1), "--host", "0.0.0.0", "--port", "8000"];
}

// ---- failures
/** What a server's log says went wrong: "parser" (a parser name the server does not know), "oom" (memory), or "load" (anything else). */
export function classifyFailure(text) {
  const t = String(text);
  if (/invalid (tool[- _]?call |reasoning )?parser|unknown (tool[- _]?call |reasoning )?parser|--(tool-call|reasoning)-parser[^\n]{0,80}invalid choice|(tool|reasoning)[ _-]?(call )?parser[^\n]{0,60}(not registered|not found|not supported|is not a valid)/i.test(t)) return "parser";
  if (/out of memory|OutOfMemoryError|CUDA error: out of memory|No available memory for the cache blocks|larger than the available KV cache|estimated maximum model length is|Insufficient GPU memory|cache blocks.*(too small|insufficient)/i.test(t)) return "oom";
  return "load";
}
export const FAILURE_WORDS = {
  parser: "the server does not know the parser name it was given",
  oom: "OUT OF MEMORY: the model, or its cache for this context length, does not fit",
  load: "LOAD FAILURE: the server stopped or never became ready for a reason that is not memory",
};
export const tailOf = (file, n = 25) => { try { return readFileSync(file, "utf8").split("\n").filter((l) => l.trim()).slice(-n).join("\n"); } catch { return "(no log)"; } };

// ---- small helpers
export const nowIso = () => new Date().toISOString();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function appendLog(file, obj) { ensure(dirname(file)); appendFileSync(file, JSON.stringify({ at: nowIso(), ...obj }) + "\n"); }
export const readJsonl = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
export const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fallback; } };
/** GET a URL on this machine; returns { ok, status, body } and never throws. */
export async function get(url, ms = 5000) {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); return { ok: r.ok, status: r.status, body: await r.text() }; } catch (e) { return { ok: false, status: 0, body: String(e.message) }; }
}
/** The names a local server says it serves. */
export async function servedIds(port, host = "127.0.0.1") {
  const r = await get(`http://${host}:${port}/v1/models`);
  if (!r.ok) return null;
  try { return (JSON.parse(r.body).data ?? []).map((d) => String(d.id)); } catch { return null; }
}
