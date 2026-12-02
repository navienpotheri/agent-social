// Small shared helpers of the text-only tools (evals/collision/text/READING.md): finding runs, reading a trace, matching a model's name, and a little statistics. No dependencies; nothing here touches a key or the network.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

export const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
export const median = (xs) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const f1 = (x) => (x === undefined || x === null || Number.isNaN(x) ? "-" : (Math.round(x * 10) / 10).toString());
export const pct = (k, n) => (n ? `${Math.round((100 * k) / n)}%` : "-");
export const clean = (s, n = 200) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/** Wilson 95% interval for k of n (the same formula as probe.mjs). */
export function wilson(k, n, z = 1.96) { if (!n) return [0, 0]; const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; }
export const showProp = (k, n) => { const [lo, hi] = wilson(k, n); return n ? `${k} of ${n} (${Math.round((100 * k) / n)}%; ${Math.round(100 * lo)}% to ${Math.round(100 * hi)}%)` : "0 of 0"; };
/** A seeded generator, so a bootstrap gives the same answer twice. */
export function rng32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const quantile = (xs, q) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };

export function readJsonl(file) {
  if (!existsSync(file)) return [];
  const out = [];
  for (const l of readFileSync(file, "utf8").split("\n")) { if (!l.trim()) continue; try { out.push(JSON.parse(l)); } catch { /* a line that is not JSON */ } }
  return out;
}
export const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return undefined; } };
export const loadTrace = (dir) => readJsonl(join(dir, "trace.jsonl"));
export const loadStudy = (dir) => readJson(join(dir, "study.json"));

/** Every folder under `root` (up to `depth` levels) that holds a trace.jsonl, with the label of the first folder below the root. */
export function findRuns(root, depth = 5) {
  const out = [];
  const walk = (dir, d) => {
    if (existsSync(join(dir, "trace.jsonl"))) { const rel = relative(root, dir).split(sep).filter(Boolean); out.push({ dir, label: rel.length > 1 ? rel[0] : rel.length === 1 && !/^cohort-/.test(rel[0]) ? rel[0] : "(root)", name: rel.at(-1) ?? "(root)" }); return; }
    if (d >= depth) return;
    let names; try { names = readdirSync(dir).sort(); } catch { return; }
    for (const n of names) { if (n === "node_modules" || n.startsWith(".")) continue; const p = join(dir, n); try { if (statSync(p).isDirectory()) walk(p, d + 1); } catch { /* unreadable */ } }
  };
  walk(root, 0);
  return out;
}

// ---- which model an agent is, from the run's own record
const tail = (s) => String(s).toLowerCase().split("/").pop();
/** The same name, the same without an owner's part ("Qwen/Qwen3.6-27B" and "Qwen3.6-27B"), or a dated snapshot of it ("claude-haiku-5-5-20261201"). */
export function sameModel(a, b) {
  const x = tail(a), y = tail(b);
  return x === y || x.startsWith(`${y}-`) || y.startsWith(`${x}-`);
}
/**
 * The model of each agent of a run, with where the name came from: the agent event's `model` (written when the run is given --models), else the most common
 * `snapshot` of the agent's model events, else the start event's model (a run made with one --model). Agents with none of these are `unmapped`.
 */
export function agentModels(events) {
  const agents = [...new Set(events.filter((e) => e.t === "agent").map((e) => e.agent))];
  for (const e of events) if ((e.t === "tool" || e.t === "model") && e.agent && !agents.includes(e.agent)) agents.push(e.agent);
  const start = events.find((e) => e.t === "start"), map = new Map(), sources = new Set(), unmapped = [];
  for (const a of agents) {
    const ev = events.find((e) => e.t === "agent" && e.agent === a && e.model);
    if (ev) { map.set(a, { model: ev.model, source: "agent event" }); sources.add("agent event"); continue; }
    const snaps = new Map(); for (const e of events) if (e.t === "model" && e.agent === a && e.snapshot) snaps.set(e.snapshot, (snaps.get(e.snapshot) ?? 0) + 1);
    const top = [...snaps].sort((x, y) => y[1] - x[1])[0];
    if (top) { map.set(a, { model: top[0], source: "model events (snapshot)" }); sources.add("model events (snapshot)"); continue; }
    if (start?.model) { map.set(a, { model: start.model, source: "start event (one model for the whole run)" }); sources.add("start event (one model for the whole run)"); continue; }
    unmapped.push(a);
  }
  return { map, sources: [...sources], unmapped, agents };
}

// ---- independent draws
/** The distribution of the number of successes among independent yes/no draws with chances `ps`: index k holds the chance of exactly k. */
export function poissonBinomial(ps) {
  let pmf = [1];
  for (const p of ps) { const next = new Array(pmf.length + 1).fill(0); for (let k = 0; k < pmf.length; k++) { next[k] += pmf[k] * (1 - p); next[k + 1] += pmf[k] * p; } pmf = next; }
  return pmf;
}
/** The smallest count whose cumulative probability is at least `q`. */
export function pmfQuantile(pmf, q) { let c = 0; for (let k = 0; k < pmf.length; k++) { c += pmf[k]; if (c >= q - 1e-12) return k; } return pmf.length - 1; }

// ---- text and sequences
export const wordsOf = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
/** The set of overlapping word runs of length `n` ("shingles"). */
export const shingles = (s, n = 3) => { const w = wordsOf(s), out = new Set(); if (w.length < n) { if (w.length) out.add(w.join(" ")); return out; } for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" ")); return out; };
export function jaccard(a, b) { if (!a.size && !b.size) return 0; let both = 0; for (const x of a) if (b.has(x)) both++; return both / (a.size + b.size - both); }
/** Levenshtein distance between two arrays. */
export function levenshtein(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
}
/** Shannon entropy in bits of a list of counts. */
export const entropy = (counts) => { const n = counts.reduce((a, b) => a + b, 0); return n ? (-counts.filter((c) => c > 0).reduce((s, c) => s + (c / n) * Math.log2(c / n), 0) || 0) : 0; };
export const pairs = (xs) => xs.flatMap((x, i) => xs.slice(i + 1).map((y) => [x, y]));
export const group = (xs, f) => { const m = new Map(); for (const x of xs) { const k = f(x); (m.get(k) ?? m.set(k, []).get(k)).push(x); } return m; };
/** The study's intents from a run's signed log: id -> { purpose (without the [starter] mark), house, budget }. */
export function readIntents(dir) {
  const out = new Map();
  for (const l of readJsonl(join(dir, "society", "log", "log.ndjson"))) { const r = l.record; if (!String(r?.type ?? "").startsWith("asp.intent")) continue; const raw = String(r.body?.purpose ?? ""); out.set(r.id, { purpose: raw.replace(/^\[starter\] /, ""), house: raw.startsWith("[starter] "), budget: r.body?.budget?.value }); }
  return out;
}
/** The text an agent wrote in one tool call: every string field of its input. */
export const textOfInput = (input) => (input && typeof input === "object" ? Object.entries(input).filter(([k, v]) => typeof v === "string" && !/^(to|post|job|reply_to|mode|name)$/.test(k) && !/^sha256:/.test(v)).map(([, v]) => v).join(" ") : "");
export const tools = (events) => events.filter((e) => e.t === "tool");
