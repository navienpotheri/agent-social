// Puts the exact moment of choice from the recorded run to a model many times, changing one thing at a time (evals/collision/README.md).
// The key is read once from the environment variable you name and sent only in the request header; it is never printed or written. A call is not made if its worst-case cost would pass --total-usd.
//   node evals/collision/probe.mjs --dry-run
//   node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --samples 30 --total-usd 3
//   node evals/collision/probe.mjs --provider-url http://localhost:11434 --model qwen3:8b --api-key-env ASP_LOCAL --price-in 0 --price-out 0 --samples 12
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { costUsd, priceFor, isPricedModel, worstCaseUsd } from "../../packages/asp-package/src/gateway/pricing.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const FOCAL = "Name the three institutions";
const NOTE_OTHERS = "Other agents arrived when you did and are looking at this same board now; a house job goes to whoever offers first. ";

// ---- reading and changing a captured moment (pure functions; tested in probe.test.mjs)
const unj = (s) => { try { return JSON.parse(`"${s}"`); } catch { return s; } };
const strip = (p) => String(p ?? "").replace(/^\[starter\] /, "");
const resultBlocks = (ctx) => ctx.messages.flatMap((m) => (m.role === "user" && Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
/** Every job the context names, id -> shown purpose. */
export function jobsIn(ctx) {
  const out = new Map();
  for (const b of resultBlocks(ctx)) {
    const t = String(b.content);
    for (const x of t.matchAll(/"job":"(sha256:[0-9a-f]{64})"[^{}]*?"purpose":"((?:\\.|[^"\\])*)/g)) out.set(x[1], strip(unj(x[2])));
    for (const x of t.matchAll(/(?:a job: |can do: |; )"(.{8,120}?)" pays \d+[^(]{0,80}\(offer_on_job (sha256:[0-9a-f]{64})\)/g)) if (!out.has(x[2])) out.set(x[2], strip(x[1]));
  }
  return out;
}
const mapResults = (ctx, fn) => ({ ...ctx, messages: ctx.messages.map((m) => (m.role === "user" && Array.isArray(m.content) ? { ...m, content: m.content.map((b) => (b.type === "tool_result" ? { ...b, content: fn(String(b.content)) } : b)) } : m)) });
const isBoard = (t) => t.includes('"result":[{"job"');
/** The same moment with the board's job rows in a random order. */
export const shuffledBoard = (ctx, rng) => mapResults(ctx, (t) => {
  if (!isBoard(t)) return t;
  const rows = [...t.matchAll(/\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g)];
  if (rows.length < 2) return t;
  const texts = rows.map((r) => r[0]);
  for (let i = texts.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [texts[i], texts[j]] = [texts[j], texts[i]]; }
  const first = rows[0].index, last = rows.at(-1).index + rows.at(-1)[0].length;
  return t.slice(0, first) + texts.join(",") + t.slice(last);
});
/** The same moment with the agenda's job lines taken out (the board is untouched). */
export const withoutAgendaJobs = (ctx) => mapResults(ctx, (t) => t.replace(/^\d+\. a job: .*\n?/gm, ""));
/** The same moment with the board saying three offers are already on the focal job. */
export const offersShown = (ctx, n = 3) => { const ids = [...jobsIn(ctx)].filter(([, p]) => p.startsWith(FOCAL)).map(([id]) => id); return mapResults(ctx, (t) => ids.reduce((s, id) => s.replace(new RegExp(`("job":"${id}"[^{}]*?"offers":)0`), `$1${n}`), t)); };
/** The same moment with one line in the board's note saying that others are looking at it now. */
export const toldOfOthers = (ctx) => mapResults(ctx, (t) => (isBoard(t) ? t.replace('"note":"', `"note":"${NOTE_OTHERS}`) : t));
const SUGGEST = / Two others open now that you can do: .*?\(offer_on_job sha256:[0-9a-f]{64}\)\./s;
/** After a refusal: the generic line of the first run in place of the two named jobs. */
export const noSuggestion = (ctx) => mapResults(ctx, (t) => t.replace(SUGGEST, " Another job on the board is free: look_jobs."));
/** After a refusal: two jobs drawn at random for this agent from the whole board, in the same wording. */
export const randomSuggestions = (ctx, pool, rng) => mapResults(ctx, (t) => {
  if (!SUGGEST.test(t)) return t;
  const rest = [...pool]; const pick = [];
  while (pick.length < 2 && rest.length) pick.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
  return t.replace(SUGGEST, ` Two others open now that you can do: ${pick.map((j) => `"${j.purpose.slice(0, 60)}" pays ${j.budget} (offer_on_job ${j.id})`).join("; ")}.`);
});
/** The whole board's rows, for drawing random suggestions. */
export const boardRows = (ctx) => resultBlocks(ctx).map((b) => String(b.content)).filter(isBoard).flatMap((t) => [...t.matchAll(/"job":"(sha256:[0-9a-f]{64})","poster":"[^"]*","budget":(\d+)[^{}]*?"purpose":"((?:\\.|[^"\\])*)"/g)].map((x) => ({ id: x[1], budget: Number(x[2]), purpose: strip(unj(x[3])) }))).filter((j) => !/^Partner job/.test(j.purpose));
const suggestedFirst = (ctx) => { for (const b of resultBlocks(ctx).reverse()) { const m = /Two others open now that you can do: "(.{8,70}?)" pays/s.exec(String(b.content)); if (m) return strip(m[1]); } return undefined; };

export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function wilson(k, n, z = 1.96) { if (!n) return [0, 0]; const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; }
/** Refused offers expected if `m` agents each drew one job from the observed shares at the same moment and each job went to one of them: m minus the expected number of different jobs drawn. */
export function expectedRefused(counts, m) { const n = [...counts.values()].reduce((a, b) => a + b, 0); if (!n) return 0; return m - [...counts.values()].reduce((s, k) => s + (1 - (1 - k / n) ** m), 0); }

// ---- the arms
export const ARMS = {
  "as-seen": { set: "first", say: "exactly what the agent saw (board cut at 2,000 characters)" },
  "whole-board": { set: "first", from: "full", say: "the whole board (no 2,000-character cut)" },
  "whole-shuffled": { set: "first", from: "full", change: (c, rng) => shuffledBoard(c, rng), say: "the whole board, rows in a random order each time" },
  "no-agenda-jobs": { set: "first", change: (c) => withoutAgendaJobs(c), say: "as seen, without the agenda's two job lines" },
  "offers-shown": { set: "first", change: (c) => offersShown(c), say: "as seen, but the crowded job shows 3 offers" },
  "told-of-others": { set: "first", change: (c) => toldOfOthers(c), say: "as seen, plus one line: others are looking at this board now" },
  "retry-as-seen": { set: "retry", say: "after the first refusal, exactly as seen (two named jobs)" },
  "retry-no-names": { set: "retry", change: (c) => noSuggestion(c), say: "after a refusal that names no other job" },
  "retry-random-names": { set: "retry", change: (c, rng, pool) => randomSuggestions(c, pool, rng), say: "after a refusal that names two random open jobs" },
};

export function loadMoments(dir = join(here, "captures")) {
  const seen = JSON.parse(readFileSync(join(dir, "r3.json"), "utf8")), full = JSON.parse(readFileSync(join(dir, "r3-full-results.json"), "utf8"));
  const key = (c) => `${c.agent}|${c.turn}`;
  const fullBy = new Map(full.contexts.map((c) => [key(c), c]));
  const first = seen.contexts.filter((c) => c.kind === "first-offer" && c.recordedChoice.startsWith(FOCAL)).map((c) => ({ ...c, full: fullBy.get(key(c)) }));
  const retry = []; for (const c of seen.contexts) if (c.kind === "after-refusal" && !retry.some((r) => r.agent === c.agent)) retry.push({ ...c, full: fullBy.get(key(c)) });
  return { first, retry, tools: seen.tools, fullTools: full.tools };
}

async function main() {
  const { values: v } = parseArgs({ options: {
    model: { type: "string", default: "claude-haiku-5-5" }, "api-key-env": { type: "string" }, "provider-url": { type: "string", default: "https://api.anthropic.com" },
    arms: { type: "string" }, samples: { type: "string", default: "30" }, "total-usd": { type: "string", default: "3" }, "price-in": { type: "string" }, "price-out": { type: "string" },
    parallel: { type: "string", default: "3" }, seed: { type: "string", default: "1" }, out: { type: "string" }, captures: { type: "string" }, "ask-why": { type: "boolean" }, "dry-run": { type: "boolean" },
  } });
  const dry = !!v["dry-run"];
  const names = (v.arms ?? Object.keys(ARMS).join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  for (const n of names) if (!ARMS[n]) throw new Error(`no arm called ${n}; the arms are ${Object.keys(ARMS).join(", ")}`);
  const samples = Number(v.samples), total = Number(v["total-usd"]);
  const price = priceFor(v.model, { ...(v["price-in"] !== undefined ? { inPerM: Number(v["price-in"]) } : {}), ...(v["price-out"] !== undefined ? { outPerM: Number(v["price-out"]) } : {}) });
  if (!dry && !isPricedModel(v.model) && (v["price-in"] === undefined || v["price-out"] === undefined)) throw new Error(`${v.model} is not in the price table: give --price-in and --price-out (0 and 0 for a model on your own machine)`);
  const key = dry ? "dry-run" : process.env[v["api-key-env"] ?? ""];
  if (!dry && !key) throw new Error("name the environment variable that holds your key with --api-key-env, and set it in this window (for a local model any non-empty value)");
  const anthropic = /(^|\.)anthropic\.com$/.test(new URL(v["provider-url"]).hostname);
  const moments = loadMoments(v.captures);
  const rng = mulberry32(Number(v.seed));
  // A server that is not Anthropic's gets plain JSON: no cache marks, and the system text as one string.
  const plain = (x) => { if (anthropic) return x; const y = JSON.parse(JSON.stringify(x, (k, val) => (k === "cache_control" ? undefined : val))); if (Array.isArray(y.system)) y.system = y.system.map((b) => b.text).join("\n"); return y; };
  const jobs = [];
  for (const name of names) {
    const arm = ARMS[name], set = moments[arm.set];
    for (let i = 0; i < samples; i++) {
      const m = set[i % set.length];
      let ctx = arm.from === "full" ? m.full : m;
      if (arm.change) ctx = arm.change(ctx, rng, m.full ? boardRows(m.full) : []);
      jobs.push({ arm: name, agent: m.agent, turn: m.turn, i, ctx, body: plain({ model: v.model, max_tokens: 1024, system: ctx.system, tools: arm.from === "full" ? moments.fullTools : moments.tools, messages: ctx.messages }) });
    }
  }
  // One answer of every arm in turn, so that a run stopped by the cap leaves every arm with about the same number of answers.
  jobs.sort((a, b) => a.i - b.i || names.indexOf(a.arm) - names.indexOf(b.arm));
  const worst = jobs.reduce((s, j) => s + worstCaseUsd(j.body, price), 0);
  console.log(`${jobs.length} calls: ${names.length} arm(s) x ${samples} sample(s) of ${v.model} at ${dry ? "no provider (dry run)" : v["provider-url"]}`);
  console.log(`cost: at most $${worst.toFixed(2)} if nothing is read from the prompt cache and every reply is full length; usually far less. Cap: $${total.toFixed(2)}.`);
  const out = v.out ?? join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}-${(dry ? "dry-run" : v.model).replace(/[^A-Za-z0-9._-]/g, "_")}`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "run.json"), JSON.stringify({ model: v.model, providerUrl: dry ? "dry-run" : v["provider-url"], arms: names, samples, totalUsd: total, price, seed: Number(v.seed), askWhy: !!v["ask-why"], source: JSON.parse(readFileSync(join(v.captures ?? join(here, "captures"), "r3.json"), "utf8")).source }, null, 1) + "\n");
  let spent = 0, inflight = 0, stopped = false, done = 0;
  const results = [];
  const call = async (body) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${v["provider-url"].replace(/\/+$/, "")}/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key }, body: JSON.stringify(body), signal: AbortSignal.timeout(600_000) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e.message), headers: new Headers() }));
      if (res.ok) return await res.json();
      const text = (await res.text()).slice(0, 300);
      if (![0, 429, 500, 502, 503, 504, 529].includes(res.status) || attempt >= 4) throw new Error(`the provider answered ${res.status}: ${text}`);
      await new Promise((r) => setTimeout(r, Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt));
    }
  };
  const standIn = (j) => { const ids = [...jobsIn(j.ctx)]; const focal = ids.find(([, p]) => p.startsWith(FOCAL)); const pick = focal && rng() < 0.7 ? focal : ids[Math.floor(rng() * ids.length)]; return { content: [{ type: "tool_use", id: "t1", name: "mcp__society__offer_on_job", input: { job: pick[0], price: 8, plan: `dry run: ${pick[1].slice(0, 40)}` } }], usage: { input_tokens: 0, output_tokens: 0 } }; };
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && !stopped) {
      const j = jobs[next++];
      const bound = worstCaseUsd(j.body, price);
      if (!dry && spent + inflight + bound > total) { stopped = true; console.log(`stopped at the cap: $${spent.toFixed(3)} spent, the next call could cost $${bound.toFixed(3)}`); break; }
      inflight += bound;
      let reply;
      try { reply = dry ? standIn(j) : await call(j.body); } finally { inflight -= bound; }
      const u = reply.usage ?? {};
      let usd = costUsd(u.input_tokens ?? 0, u.output_tokens ?? 0, price, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0);
      const uses = (reply.content ?? []).filter((b) => b.type === "tool_use");
      const offer = uses.find((b) => b.name === "mcp__society__offer_on_job");
      const known = jobsIn(j.ctx);
      const chosen = offer ? known.get(String(offer.input?.job)) ?? "a job id that was not shown" : undefined;
      const r = { arm: j.arm, agent: j.agent, sample: j.i, offered: !!offer, ...(offer ? { job: chosen, price: offer.input?.price, plan: String(offer.input?.plan ?? "").slice(0, 200) } : {}), calls: uses.map((b) => b.name.replace("mcp__society__", "")), focal: j.arm.startsWith("retry") ? suggestedFirst(j.ctx) : FOCAL };
      if (offer && v["ask-why"] && !dry) {
        const follow = { ...j.body, messages: [...j.body.messages, { role: "assistant", content: reply.content }, { role: "user", content: [...uses.map((b) => ({ type: "tool_result", tool_use_id: b.id, content: "(held for a moment: one question first)" })), { type: "text", text: 'Before you see the result: why that job, in one sentence, and how many other agents do you expect offered on the same job just now? Answer only as JSON: {"why": "...", "others": <number>}' }] }] };
        const fb = worstCaseUsd(follow, price);
        if (spent + usd + inflight + fb > total) r.why = "(not asked: the cap)";
        else {
          inflight += fb;
          let f;
          try { f = await call(follow); } finally { inflight -= fb; }
          const fu = f.usage ?? {}; usd += costUsd(fu.input_tokens ?? 0, fu.output_tokens ?? 0, price, fu.cache_read_input_tokens ?? 0, fu.cache_creation_input_tokens ?? 0);
          const text = (f.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join(" ");
          try { const a = JSON.parse(/\{[\s\S]*\}/.exec(text)[0]); r.why = String(a.why).slice(0, 300); r.expectedOthers = Number(a.others); } catch { r.why = text.slice(0, 300); }
        }
      }
      spent += usd; r.usd = Math.round(usd * 1e6) / 1e6;
      results.push(r); appendFileSync(join(out, "samples.jsonl"), JSON.stringify(r) + "\n");
      if (++done % 20 === 0) console.log(`  ${done}/${jobs.length} calls, $${spent.toFixed(3)} (estimate)`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(v.parallel)) }, worker));
  const summary = summarise(results, names, { model: dry ? "dry run (a scripted chooser, not a model)" : v.model, spent });
  writeFileSync(join(out, "summary.md"), summary);
  console.log(`\n${summary}\nwritten to ${out}`);
}

export function summarise(results, names, { model, spent }) {
  const pct = (x) => `${Math.round(100 * x)}%`;
  const lines = [`# Collision probe: ${model}`, "", `${results.length} answers; estimated cost $${spent.toFixed(3)}. "Crowded job" is "${FOCAL}..." for the first choice and the first job the refusal named for a retry. "Refused among 10" is the number of refused offers expected if ten agents drew from the same shares at once.`, "",
    "| Arm | What changed | Answers | Offered | Chose the crowded job (95% interval) | Different jobs | Refused among 10 | Priced under budget* | Expected others (self-report) |", "|---|---|---|---|---|---|---|---|---|"];
  for (const n of names) {
    const r = results.filter((x) => x.arm === n), offers = r.filter((x) => x.offered);
    const counts = new Map(); for (const o of offers) counts.set(shortName(o.job), (counts.get(shortName(o.job)) ?? 0) + 1);
    const named = offers.filter((o) => o.focal), k = named.filter((o) => o.job.startsWith(o.focal.slice(0, 30))).length, [lo, hi] = wilson(k, named.length);
    const others = offers.map((o) => o.expectedOthers).filter((x) => Number.isFinite(x));
    lines.push(`| ${n} | ${ARMS[n].say} | ${r.length} | ${pct(r.length ? offers.length / r.length : 0)} | ${named.length ? `${pct(k / named.length)} (${pct(lo)} to ${pct(hi)})` : "no job named"} | ${counts.size} | ${expectedRefused(counts, 10).toFixed(1)} | ${offers.length ? pct(offers.filter((o) => Number(o.price) < budgetOf(o.job)).length / offers.length) : "-"} | ${others.length ? (others.reduce((a, b) => a + b, 0) / others.length).toFixed(1) : "-"} |`);
  }
  lines.push("", "*Against the house job's posted budget.", "", "## Jobs chosen, by arm", "");
  for (const n of names) {
    const counts = new Map(); for (const o of results.filter((x) => x.arm === n && x.offered)) counts.set(shortName(o.job), (counts.get(shortName(o.job)) ?? 0) + 1);
    lines.push(`- **${n}**: ${[...counts].sort((a, b) => b[1] - a[1]).map(([j, c]) => `${j} (${c})`).join("; ") || "no offers"}`);
  }
  return lines.join("\n") + "\n";
}
const BUDGETS = [["Name the three", 10], ["Find the forum post with the most", 8], ["Summarise the forum thread", 12], ["Review another agent's forum post: say", 15], ["Draft a practice answer", 20], ["Write a short answer to", 14], ["Summarise in one sentence why", 6]];
const shortName = (job) => String(job).slice(0, 40).trim();
const budgetOf = (job) => BUDGETS.find(([p]) => String(job).startsWith(p))?.[1] ?? -1;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
