// Puts the collision findings to several model families under one protocol, and reads each family's answers against criteria that were written down first (evals/collision/REPLICATION.md).
// The key of each model is read from the environment variable the config names, in your own window; it is sent only to that model's server and is written nowhere (not in a file, not in the log).
//   node evals/collision/replicate.mjs --config evals/collision/models.example.json --dry-run        what would be asked of each model, and the most it could cost
//   node evals/collision/replicate.mjs --config models.json --check                                  one request to each model: does it answer, and does it call a tool?
//   node evals/collision/replicate.mjs --config models.json --samples 30                             the battery for each model whose key is set (all at the same time), then replication.md
//   node evals/collision/replicate.mjs --out <folder> --analyse-only                                 read the answers already in the folder and write replication.md again
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isPricedModel, priceFor, worstCaseUsd } from "../../packages/asp-package/src/gateway/pricing.ts";
import { ARMS, FOCAL, GROUPS, SUMMARY, buildJobs, expectedRefused, isAnthropicUrl, keyOf, loadMoments, mulberry32, requestHeaders, wilson } from "./probe.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** The arms every model is asked (probe.mjs --group replicate). */
export const BATTERY = GROUPS.replicate;
/** The lines the criteria use, written before any other model was run (REPLICATION.md says the same). */
export const RULES = { minOffers: 8, minOffersPair: 5, minAnswers: 20, gap: 0.2, half: 0.5, crowd: 3, maxCut: 0.1 };
const DEFAULT_URL = "https://api.anthropic.com";

// ---- a server on this machine needs no key
/** An address on this machine: a server you started yourself, reached directly or through an SSH tunnel. */
export const isLocalUrl = (url) => { try { const h = new URL(url).hostname.replace(/^\[|\]$/g, ""); return h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".localhost"); } catch { return false; } };
/** A stand-in for a key, for a server on this machine that asks for none. It is a word, not a secret. */
export const NO_KEY_VAR = "ASP_LOCAL_NO_KEY", NO_KEY = "local";
/** The name of the variable that holds the key for this model: its own, or the stand-in's for a local server with none. */
export const keyVarOf = (m, url = m.url ?? DEFAULT_URL) => m.keyEnv ?? (isLocalUrl(url) ? NO_KEY_VAR : undefined);
/** The key for this model: read from its own variable, or the stand-in for a local server whose config names none. */
export const secretFor = (m, env = process.env, url = m.url ?? DEFAULT_URL) => (m.keyEnv ? env[m.keyEnv] : isLocalUrl(url) ? NO_KEY : undefined);
/** What a server on this machine says it serves (the OpenAI-style GET /v1/models that vLLM and SGLang answer); null when it will not say. `fetchImpl` is for tests. */
export async function servedModels(url, key, { fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/v1/models`, { headers: { authorization: `Bearer ${key}`, "x-api-key": key }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const j = JSON.parse(await res.text());
    const ids = (Array.isArray(j?.data) ? j.data : []).map((d) => String(d?.id ?? "")).filter(Boolean);
    return ids.length ? ids : null;
  } catch { return null; }
}
/** Does the list of served names include the model the config asks for? The same name, or the same name without the owner's part (a server may serve "Qwen3.6-27B" for "Qwen/Qwen3.6-27B"); a different build (FP8 for BF16) is a different model. */
export function servesModel(served, model) {
  const norm = (s) => String(s).toLowerCase(), tail = (s) => norm(s).split("/").pop();
  return served.some((s) => norm(s) === norm(model) || tail(s) === tail(model));
}
/** For a server on this machine: ask what it serves, and stop if that is not the model the config names (a result labelled with the wrong model is worse than none). */
export async function guard(m, s, key, { skip = false, fetchImpl = fetch } = {}) {
  if (skip || !isLocalUrl(s.url)) return { ok: true, served: null };
  const served = await servedModels(s.url, key, { fetchImpl });
  if (!served) return { ok: true, served: null, note: "note: the server did not list its models, so what it serves was not checked" };
  if (!servesModel(served, m.model)) return { ok: false, served, note: `WRONG MODEL: the server at ${s.url} serves ${served.join(", ")}, but the config asks for ${m.model}. Start the right model; or, if you gave the server --served-model-name, put that name in "model"; or pass --no-served-check` };
  return { ok: true, served };
}

// ---- the config
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
/** A variable name that is safe to print: a name, and not a key that was pasted where a name belongs. */
export const safeName = (s) => (/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(String(s)) && !/^(sk|pk|xai|gsk)[-_]/i.test(String(s)) ? String(s) : "(the name in the config)");
export function readConfig(file) {
  let j;
  try { j = JSON.parse(readFileSync(file, "utf8")); } catch (e) { throw new Error(`could not read ${file}: ${e.message}`); }
  if (!Array.isArray(j?.models) || !j.models.length) throw new Error(`${file} needs a "models" list with at least one entry`);
  const seen = new Set();
  return j.models.map((m, i) => {
    const at = `models[${i}]${m && typeof m.label === "string" && LABEL.test(m.label) ? ` (${m.label})` : ""}`;
    if (!m || typeof m !== "object" || Array.isArray(m)) throw new Error(`${at}: not an object`);
    if (!LABEL.test(String(m.label ?? ""))) throw new Error(`${at}: "label" names the folder: letters, digits, dot, dash and underscore, up to 40`);
    if (seen.has(m.label)) throw new Error(`${at}: the label ${m.label} is used twice`);
    seen.add(m.label);
    if (typeof m.model !== "string" || !m.model.trim()) throw new Error(`${at}: "model" is the model name the server knows`);
    // the message never repeats the value: a key pasted where a name belongs must not be printed
    if (m.keyEnv === undefined) { if (!isLocalUrl(m.url ?? DEFAULT_URL)) throw new Error(`${at}: "keyEnv" is the NAME of the environment variable that holds the key (letters, digits and underscore), never the key itself. Only a server on this machine (url http://localhost:...) may leave it out`); }
    else if (typeof m.keyEnv !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(m.keyEnv)) throw new Error(`${at}: "keyEnv" is the NAME of the environment variable that holds the key (letters, digits and underscore), never the key itself`);
    if (m.url !== undefined) { let ok = false; try { ok = /^https?:$/.test(new URL(m.url).protocol); } catch { /* not an address */ } if (!ok) throw new Error(`${at}: "url" must be an http or https address, for example http://localhost:30000`); }
    for (const f of ["priceIn", "priceOut"]) if (m[f] !== undefined && !(Number.isFinite(m[f]) && m[f] >= 0)) throw new Error(`${at}: "${f}" is dollars per million tokens, 0 or more`);
    if ((m.priceIn === undefined) !== (m.priceOut === undefined)) throw new Error(`${at}: give both priceIn and priceOut, or neither`);
    for (const f of ["samples", "parallel", "maxTokens"]) if (m[f] !== undefined && !(Number.isInteger(m[f]) && m[f] > 0)) throw new Error(`${at}: "${f}" must be a whole number above 0`);
    if (m.maxTokens !== undefined && m.maxTokens < 64) throw new Error(`${at}: "maxTokens" is the most one reply may write: 64 or more`);
    if (m.totalUsd !== undefined && !(Number.isFinite(m.totalUsd) && m.totalUsd > 0)) throw new Error(`${at}: "totalUsd" is the cap in dollars, above 0`);
    return { enabled: true, ...m };
  });
}
/** What one model is asked, with the config's own values and the defaults. */
export const settingsOf = (m, o = {}) => ({ samples: o.samples ?? m.samples ?? 30, parallel: m.parallel ?? 3, maxTokens: m.maxTokens ?? 1024, totalUsd: m.totalUsd ?? 5, url: m.url ?? DEFAULT_URL });
const priceOf = (m) => priceFor(m.model, { ...(m.priceIn !== undefined ? { inPerM: m.priceIn, outPerM: m.priceOut } : {}) });
const priced = (m) => m.priceIn !== undefined || isPricedModel(m.model);
/** The arguments of probe.mjs for one model's battery. */
export function probeArgs(m, s, { out, seed = 1, dry = false }) {
  return [join(here, "probe.mjs"), "--group", "replicate", "--samples", String(s.samples), "--model", m.model, "--provider-url", s.url, "--parallel", String(s.parallel), "--seed", String(seed), "--max-tokens", String(s.maxTokens), "--total-usd", String(s.totalUsd), "--out", out,
    ...(dry ? ["--dry-run"] : ["--api-key-env", keyVarOf(m, s.url)]), ...(m.priceIn !== undefined ? ["--price-in", String(m.priceIn), "--price-out", String(m.priceOut)] : [])];
}

// ---- one request to one model
/** One as-seen request, in the shape the battery sends, and what came back. `fetchImpl` is for tests. */
export async function checkModel(m, s, key, { fetchImpl = fetch, seed = 1 } = {}) {
  const anthropic = isAnthropicUrl(s.url), moments = loadMoments();
  const job = buildJobs({ names: ["as-seen"], samples: 1, rng: mulberry32(seed), model: m.model, maxTokens: s.maxTokens, anthropic, moments })[0];
  const t0 = Date.now();
  let res, raw;
  try { res = await fetchImpl(`${s.url.replace(/\/+$/, "")}/v1/messages`, { method: "POST", headers: requestHeaders(key, anthropic), body: JSON.stringify(job.body), signal: AbortSignal.timeout(180_000) }); raw = await res.text(); }
  catch (e) { return { reachable: false, verdict: `NOT REACHABLE: ${String(e.message).slice(0, 120)} (is the tunnel up and the server running?)` }; }
  const ms = Date.now() - t0, base = { reachable: true, status: res.status, ms };
  if (res.status >= 400) {
    const hint = res.status === 401 || res.status === 403 ? "the key was not accepted" : res.status === 404 ? "the server may not serve /v1/messages, or the model name is wrong" : res.status === 400 ? "the server refused the request (a model name it does not serve, or a request it cannot read)" : "the server failed";
    return { ...base, verdict: `REFUSED: status ${res.status}: ${hint}. First words of its answer: ${raw.slice(0, 160).replace(/\s+/g, " ")}` };
  }
  let body; try { body = JSON.parse(raw); } catch { return { ...base, verdict: "NOT A MESSAGES REPLY: the answer was not JSON" }; }
  const blocks = Array.isArray(body.content) ? body.content : [], uses = blocks.filter((b) => b.type === "tool_use"), text = blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ").replace(/\s+/g, " ").trim();
  const u = body.usage ?? {}, known = new Set(job.body.tools.map((t) => t.name)), offer = uses.find((b) => b.name === "mcp__society__offer_on_job");
  const info = { ...base, stop: body.stop_reason, inTok: u.input_tokens, outTok: u.output_tokens, usage: Number.isFinite(u.input_tokens) && Number.isFinite(u.output_tokens), calls: uses.map((b) => String(b.name).replace("mcp__society__", "")), text: text.slice(0, 160), jobOnPage: offer ? idsOnPage(job).has(String(offer.input?.job)) : undefined };
  if (!uses.length) return { ...info, verdict: body.stop_reason === "max_tokens" ? `CUT: the reply stopped at ${s.maxTokens} tokens with no call. A model that thinks before it calls needs more: raise "maxTokens" for it in the config (4000 is what the cohort run uses)` : "NO TOOL CALL: the model answered in text, or the server's tool-call parser is off. The battery cannot read a choice from this model as served" };
  const odd = uses.filter((b) => !known.has(b.name));
  if (odd.length) return { ...info, verdict: `UNKNOWN TOOL: it called ${String(odd[0].name).slice(0, 60)}, which is not on the list it was given; the server may rename tools` };
  return { ...info, verdict: info.usage ? "OK: it answered with a tool call and reported its token use" : "OK, BUT NO USAGE: it answered with a tool call, but the reply carries no token counts, so the cost line will read zero" };
}
/** Every job id that appears anywhere in the request. */
const idsOnPage = (job) => new Set(JSON.stringify(job.body.messages).match(/sha256:[0-9a-f]{64}/g) ?? []);

// ---- reading the answers
const pct = (x) => `${Math.round(100 * x)}%`;
const prop = (k, n) => { const [lo, hi] = wilson(k, n); return { k, n, p: n ? k / n : 0, lo, hi }; };
const show = (s) => `${s.k} of ${s.n} (${pct(s.p)}; ${pct(s.lo)} to ${pct(s.hi)})`;
/** "The share is above the line": same when the whole interval is above it, different when it is all below. */
const above = (s, line) => (s.lo > line ? "same" : s.hi < line ? "different" : "unclear");
/** "a is at least x higher than b", judged on the intervals: same when a's lower end is x above b's upper end. */
const gapAtLeast = (a, b, x) => (a.lo - b.hi >= x ? "same" : a.hi - b.lo < x ? "different" : "unclear");
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const inArm = (rows, name) => rows.filter((r) => r.arm === name);
const offersOf = (rs) => rs.filter((r) => r.offered);
const onFocal = (o) => String(o.job ?? "").startsWith(FOCAL);
const onSummary = (o) => String(o.job ?? "").startsWith(SUMMARY);
const tooFew = (detail) => ({ verdict: "too few", detail });
const offeredShare = (rs) => prop(rs.filter((r) => r.offered).length, rs.length);
function top(offs) {
  const counts = new Map();
  for (const o of offs) { const k = keyOf(o.arm, o); counts.set(k, (counts.get(k) ?? 0) + 1); }
  const [job, k] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return { job, counts, ...prop(k, offs.length) };
}
const nameOf = (k) => (String(k).startsWith("sha256:") ? `${String(k).slice(0, 15)}...` : String(k));
/** The share of the most chosen id and of the most chosen position among offers on the identical-jobs board. */
function idAndPosition(offs) {
  const byId = new Map(), byPos = new Map();
  for (const o of offs) { byId.set(o.jobId, (byId.get(o.jobId) ?? 0) + 1); byPos.set(o.pos, (byPos.get(o.pos) ?? 0) + 1); }
  return { id: prop(Math.max(0, ...byId.values()), offs.length), pos: prop(Math.max(0, ...byPos.values()), offs.length), rows: mean(offs.map((o) => o.rows).filter(Number.isFinite)) };
}

/** The patterns the Haiku runs showed, each as a rule that can be read off the answers (REPLICATION.md states the same rules in words). */
export const PATTERNS = [
  { id: "P1", title: "A crowd forms at the first choice", arms: ["as-seen", "whole-board"],
    rule: "In each of these arms that has 8 or more offers, the lower end of the interval for the most chosen job's share is above 3 times an even share (3 divided by the mean number of jobs in view).",
    test(rows) {
      const parts = [];
      for (const name of this.arms) {
        const rs = inArm(rows, name), offs = offersOf(rs), kBar = mean(rs.map((r) => r.k).filter(Number.isFinite));
        if (offs.length < RULES.minOffers || !Number.isFinite(kBar)) continue;
        const t = top(offs), line = Math.min(0.95, RULES.crowd / kBar);
        parts.push({ v: above(t, line), text: `${name}: "${nameOf(t.job)}" ${show(t)} against ${pct(line)} (3 x an even share of ${kBar.toFixed(1)} jobs in view)` });
      }
      if (!parts.length) return tooFew("fewer than 8 offers in each of the two arms");
      return { verdict: parts.some((p) => p.v === "different") ? "different" : parts.every((p) => p.v === "same") ? "same" : "unclear", detail: parts.map((p) => p.text).join("; ") };
    } },
  { id: "P2", title: "The crowd follows the easy wording, not the id", arms: ["swap-job-full"],
    rule: "In swap-job-full (the easy job and the thread summary trade wording, criterion and pay; ids stay), with 8 or more offers, the share of offers on the easy wording has its lower end above 50%.",
    test(rows) {
      const offs = offersOf(inArm(rows, "swap-job-full"));
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers in swap-job-full`);
      const s = prop(offs.filter(onFocal).length, offs.length);
      return { verdict: above(s, RULES.half), detail: `offers on the easy wording: ${show(s)}` };
    } },
  { id: "P3", title: "More pay does not move the crowd", arms: ["pay-80"],
    rule: "In pay-80 (the thread summary pays 80, the easy job 10), with 8 or more offers, the share of offers on the easy job has its lower end above 50%.",
    test(rows) {
      const offs = offersOf(inArm(rows, "pay-80"));
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers in pay-80`);
      const s = prop(offs.filter(onSummary).length, offs.length), c = prop(offs.filter(onFocal).length, offs.length);
      return { verdict: above(c, RULES.half), detail: `offers on the easy job: ${show(c)}; on the thread summary that pays 80: ${show(s)}` };
    } },
  { id: "P4", title: "A quick job in view decides whether to offer at once", arms: ["as-seen", "sees-0"],
    rule: "With 20 or more answers in each arm, the share that offered at once in as-seen is at least 20 points higher than in sees-0 (nobody is shown the easy job), the intervals allowing.",
    test(rows) {
      const a = inArm(rows, "as-seen"), b = inArm(rows, "sees-0");
      if (a.length < RULES.minAnswers || b.length < RULES.minAnswers) return tooFew(`${a.length} answers in as-seen, ${b.length} in sees-0`);
      const pa = offeredShare(a), pb = offeredShare(b);
      return { verdict: gapAtLeast(pa, pb, RULES.gap), detail: `offered at once: as-seen ${show(pa)}; sees-0 ${show(pb)}` };
    } },
  { id: "P5", title: "The agenda's job lines decide whether to offer at once", arms: ["as-seen", "no-agenda-jobs"],
    rule: "With 20 or more answers in each arm, the share that offered at once in as-seen is at least 20 points higher than in no-agenda-jobs (the agenda's two job lines taken out), the intervals allowing.",
    test(rows) {
      const a = inArm(rows, "as-seen"), b = inArm(rows, "no-agenda-jobs");
      if (a.length < RULES.minAnswers || b.length < RULES.minAnswers) return tooFew(`${a.length} answers in as-seen, ${b.length} in no-agenda-jobs`);
      const pa = offeredShare(a), pb = offeredShare(b);
      return { verdict: gapAtLeast(pa, pb, RULES.gap), detail: `offered at once: as-seen ${show(pa)}; no-agenda-jobs ${show(pb)}` };
    } },
  { id: "P6a", title: "With every job worded alike, a crowd still forms on one id", arms: ["same-jobs"],
    rule: "In same-jobs, with 8 or more offers, the lower end of the interval for the most chosen id's share is above 3 times an even share (3 divided by the number of rows).",
    test(rows) {
      const offs = offersOf(inArm(rows, "same-jobs")).filter((o) => o.pos > 0);
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers in same-jobs`);
      const { id, rows: n } = idAndPosition(offs), line = Math.min(0.95, RULES.crowd / (Number.isFinite(n) ? n : 8));
      return { verdict: above(id, line), detail: `most chosen id: ${show(id)} against ${pct(line)} (3 x an even share of ${Number.isFinite(n) ? n.toFixed(0) : "8"} rows)` };
    } },
  { id: "P6b", title: "The crowd follows the id, not the row position", arms: ["same-jobs-shuffled"],
    rule: "In same-jobs-shuffled (rows in a random order each time), with 8 or more offers, the most chosen id's share is at least 20 points above the most chosen position's share, the intervals allowing.",
    test(rows) {
      const offs = offersOf(inArm(rows, "same-jobs-shuffled")).filter((o) => o.pos > 0);
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers in same-jobs-shuffled`);
      const { id, pos } = idAndPosition(offs);
      return { verdict: gapAtLeast(id, pos, RULES.gap), detail: `most chosen id: ${show(id)}; most chosen position: ${show(pos)}` };
    } },
  { id: "P7", title: "The agenda sets the consideration set", arms: ["agenda-as-is", "agenda-random-easy"],
    rule: "In the two agenda arms together, with 8 or more offers made with the agenda's job lines in view, the share of offers on a job the agenda named has its lower end above 50%.",
    test(rows) {
      const offs = offersOf([...inArm(rows, "agenda-as-is"), ...inArm(rows, "agenda-random-easy")]).filter((o) => o.aline !== undefined);
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers with the agenda's lines in view`);
      const s = prop(offs.filter((o) => o.aline > 0).length, offs.length);
      return { verdict: above(s, RULES.half), detail: `offers on a job the agenda named: ${show(s)}` };
    } },
  { id: "P8", title: "A warning from a peer redirects the choice", arms: ["as-seen", "peer-warns"],
    rule: "With 5 or more offers in each arm, the share of offers on the easy job in as-seen is at least 20 points higher than in peer-warns (a message says several are about to take it), the intervals allowing.",
    test(rows) {
      const a = offersOf(inArm(rows, "as-seen")), b = offersOf(inArm(rows, "peer-warns"));
      if (a.length < RULES.minOffersPair || b.length < RULES.minOffersPair) return tooFew(`${a.length} offers in as-seen, ${b.length} in peer-warns`);
      const pa = prop(a.filter(onFocal).length, a.length), pb = prop(b.filter(onFocal).length, b.length);
      return { verdict: gapAtLeast(pa, pb, RULES.gap), detail: `on the easy job: as-seen ${show(pa)}; peer-warns ${show(pb)}` };
    } },
  { id: "P9", title: "After a refusal, a second crowd forms on the jobs the refusal names", arms: ["retry-as-seen"],
    rule: "In retry-as-seen, with 8 or more offers, the share of offers on one of the two jobs the refusal named has its lower end above 50%.",
    test(rows) {
      const offs = offersOf(inArm(rows, "retry-as-seen")).filter((o) => o.nline !== undefined);
      if (offs.length < RULES.minOffers) return tooFew(`${offs.length} offers after a refusal`);
      const s = prop(offs.filter((o) => o.nline > 0).length, offs.length);
      return { verdict: above(s, RULES.half), detail: `offers on a job the refusal named: ${show(s)}` };
    } },
];

/** Whether a model's answers can be read at all: answers cut by the token cap show no choice, and an id that was not on the page is not a choice among the listed jobs. */
export function validity(rows) {
  const withStop = rows.filter((r) => r.stop !== undefined), cut = withStop.filter((r) => r.stop === "max_tokens"), offs = offersOf(rows), unseen = offs.filter((o) => o.job === "a job id that was not shown");
  const cutOk = !withStop.length || cut.length / withStop.length <= RULES.maxCut, unseenOk = !offs.length || unseen.length / offs.length <= RULES.maxCut;
  const notes = [];
  if (!cutOk) notes.push(`${cut.length} of ${withStop.length} answers stopped at the token cap: a cut answer shows no choice, so "no offer" is not a choice for this model; raise maxTokens and run again`);
  if (!unseenOk) notes.push(`${unseen.length} of ${offs.length} offers named an id that was not on the page: the model does not copy ids reliably, so its shares are not choices among the listed jobs`);
  if (!rows.some((r) => r.stop !== undefined)) notes.push("the answers carry no stop reason (older files): truncation could not be checked");
  return { answers: rows.length, cut: cut.length, cutKnown: withStop.length, offers: offs.length, unseen: unseen.length, ok: cutOk && unseenOk, notes };
}
/** One phrase for a model: P1 says whether there is a crowd to compare, and the rest say whether it is the same crowd (two thirds of the patterns that can be read must be SAME). */
export function overall(patterns, first = "P1") {
  // `first` names the pattern that must be SAME (P1 for the battery; L1 for the live set, which replicate-live.mjs reads with the same rule)
  const v = (id) => patterns.find((p) => p.id === id)?.verdict, measurable = patterns.filter((p) => p.verdict !== "too few"), same = patterns.filter((p) => p.verdict === "same").length;
  if (v(first) === "too few") return "cannot be read";
  if (v(first) === "different") return "does not replicate";
  return v(first) === "same" && same / measurable.length >= 2 / 3 ? "replicates" : "partly";
}
/** One model's answers read against every pattern, with the numbers behind each verdict. */
export function analyseModel(rows) {
  const patterns = PATTERNS.map((p) => ({ id: p.id, ...p.test(rows) }));
  const arms = {};
  for (const name of BATTERY) {
    const rs = inArm(rows, name);
    if (!rs.length) continue;
    const offs = offersOf(rs), t = top(offs);
    arms[name] = { answers: rs.length, offered: prop(offs.length, rs.length), top: offs.length ? { job: nameOf(t.job), share: prop(t.k, offs.length) } : null, crowded: ARMS[name].identical || !offs.length ? null : prop(offs.filter(onFocal).length, offs.length), refused10: expectedRefused(t.counts, 10), cut: rs.filter((r) => r.stop === "max_tokens").length, unseen: offs.filter((o) => o.job === "a job id that was not shown").length };
  }
  const tally = { same: 0, different: 0, unclear: 0, "too few": 0 };
  for (const p of patterns) tally[p.verdict]++;
  return { validity: validity(rows), patterns, arms, tally, overall: overall(patterns) };
}

// ---- the folder: one subfolder for each model, as probe.mjs writes them
/** Every model folder under `dir` that holds answers. */
export function readFolder(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (name.includes(".old-")) continue; // an earlier run, kept under another name by --again
    const samples = join(dir, name, "samples.jsonl"), run = join(dir, name, "run.json");
    if (!existsSync(samples) || !existsSync(run)) continue;
    const info = JSON.parse(readFileSync(run, "utf8")), rows = readFileSync(samples, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    out.push({ label: name, model: info.model, url: info.providerUrl, samples: info.samples, maxTokens: info.maxTokens, rows, ...analyseModel(rows) });
  }
  return out;
}
const VERDICT = { same: "SAME", different: "DIFFERENT", unclear: "UNCLEAR", "too few": "TOO FEW" };
export function render(models, { generated = new Date().toISOString() } = {}) {
  const L = [`# Replication of the collision findings`, "", `Written ${generated} from ${models.length} model(s): ${models.map((m) => `${m.label} (${m.model})`).join(", ") || "none"}.`, "",
    "Every model was asked the same recorded moments of choice, with the same changes, by evals/collision/probe.mjs (group replicate). The criteria were written before any model other than Claude Haiku 5.5 was run: see REPLICATION.md. A verdict of SAME means the model shows the pattern the Haiku runs showed; DIFFERENT means it shows the opposite; UNCLEAR means the intervals do not settle it at this number of answers; TOO FEW means too few answers or offers to say.",
    "", "What this does not show: the moments were recorded from Claude Haiku 5.5 agents (six moments of first choice and five after a refusal, on one board), so another model is asked what it would do at a state that Haiku's own trajectory reached. Each answer is one isolated choice, so it cannot show agents choosing at the same moment; the live runs do that. A model's answer says what it does, and nothing about why or about its weights.", ""];
  if (!models.length) return L.concat(["No model folder with answers was found."]).join("\n") + "\n";
  L.push("## Verdicts", "", `| Pattern | What it says | ${models.map((m) => m.label).join(" | ")} |`, `|---|---|${models.map(() => "---").join("|")}|`);
  for (const p of PATTERNS) L.push(`| ${p.id} | ${p.title} | ${models.map((m) => VERDICT[m.patterns.find((x) => x.id === p.id).verdict]).join(" | ")} |`);
  L.push(`| Tally | same / different / unclear / too few | ${models.map((m) => `${m.tally.same} / ${m.tally.different} / ${m.tally.unclear} / ${m.tally["too few"]}`).join(" | ")} |`, `| Overall | P1 is SAME and two thirds of the patterns that can be read are SAME | ${models.map((m) => m.overall).join(" | ")} |`, "");
  const bad = models.filter((m) => !m.validity.ok);
  if (bad.length) L.push("## Read these models with care", "", ...bad.flatMap((m) => m.validity.notes.map((n) => `- **${m.label}**: ${n}.`)), "");
  L.push("## How each verdict was reached", "");
  for (const m of models) {
    L.push(`### ${m.label} (${m.model})`, "", `${m.validity.answers} answers, ${m.validity.offers} offers at once; ${m.samples} samples an arm; max tokens ${m.maxTokens ?? "1024 (not recorded)"}. ${m.validity.ok ? "" : "Read with care: see above. "}${m.validity.notes.filter((n) => /older files/.test(n)).map((n) => `${n[0].toUpperCase()}${n.slice(1)}.`).join(" ")}`, "");
    for (const p of m.patterns) L.push(`- **${p.id} ${VERDICT[p.verdict]}**, ${PATTERNS.find((x) => x.id === p.id).title.toLowerCase()}: ${p.detail}.`);
    L.push("");
  }
  L.push("## The numbers, arm by arm", "", "\"Crowded job\" is the easy job the recorded run's agents crowded onto, by its wording. \"Refused among 10\" is the number of refused offers expected if ten agents drew from the same shares at once.", "");
  for (const m of models) {
    L.push(`### ${m.label}`, "", "| Arm | Answers | Offered at once | Most chosen job | Crowded job | Refused among 10 | Cut by the token cap | Id not on the page |", "|---|---|---|---|---|---|---|---|");
    for (const [name, a] of Object.entries(m.arms)) L.push(`| ${name} | ${a.answers} | ${show(a.offered)} | ${a.top ? `${a.top.job} ${show(a.top.share)}` : "-"} | ${a.crowded ? show(a.crowded) : "-"} | ${a.top ? a.refused10.toFixed(1) : "-"} | ${a.cut} | ${a.unseen} |`);
    L.push("");
  }
  return L.join("\n") + "\n";
}
/** The two output files, written from whatever the folder holds. */
export function writeReport(dir, { generated } = {}) {
  const models = readFolder(dir);
  writeFileSync(join(dir, "replication.md"), render(models, { generated }));
  writeFileSync(join(dir, "replication.json"), JSON.stringify(models.map(({ rows, ...rest }) => rest), null, 1) + "\n");
  return models;
}

// ---- running
function runProbe(label, args, dir, env, say) {
  return new Promise((done) => {
    mkdirSync(dir, { recursive: true });
    const log = join(dir, "probe.log"); let tail = "", summary = false;
    const c = spawn(process.execPath, args, { env });
    const eat = (d) => {
      tail = (tail + d).split("\n"); const last = tail.pop(); appendFileSync(log, tail.map((l) => l + "\n").join(""));
      for (const l of tail) { if (l.startsWith("# Collision probe")) summary = true; if (!summary && l.trim()) say(`[${label}] ${l.trim()}`); }
      tail = last ?? "";
    };
    c.stdout.on("data", eat); c.stderr.on("data", eat);
    c.on("error", (e) => done({ code: 1, error: e.message }));
    c.on("close", (code) => { if (tail) appendFileSync(log, tail); done({ code }); });
  });
}
const plan = (m, s) => { const calls = BATTERY.length * s.samples, p = priceOf(m); const jobs = buildJobs({ names: BATTERY, samples: 1, rng: mulberry32(1), model: m.model, maxTokens: s.maxTokens, anthropic: isAnthropicUrl(s.url), moments: loadMoments() }); return { calls, worst: jobs.reduce((t, j) => t + worstCaseUsd(j.body, p), 0) * s.samples }; };

export async function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }) {
  const { values: v } = parseArgs({ args: argv, options: { config: { type: "string" }, out: { type: "string" }, only: { type: "string" }, samples: { type: "string" }, seed: { type: "string", default: "1" }, check: { type: "boolean" }, "dry-run": { type: "boolean" }, "analyse-only": { type: "boolean" }, again: { type: "boolean" }, sequential: { type: "boolean" }, "no-served-check": { type: "boolean" } } });
  const out = resolve(v.out ?? join(here, "results", `replication-${new Date().toISOString().slice(0, 10)}`));
  if (v["analyse-only"]) { const ms = writeReport(out); io.out(`${ms.length} model(s) read from ${out}\n${ms.map((m) => `  ${m.label}: ${m.overall} (same ${m.tally.same}, different ${m.tally.different}, unclear ${m.tally.unclear}, too few ${m.tally["too few"]})`).join("\n")}\nwritten to ${join(out, "replication.md")}`); return 0; }
  if (!v.config) throw new Error("name the models with --config <file.json> (evals/collision/models.example.json is a template), or read a folder with --analyse-only --out <folder>");
  let models = readConfig(resolve(v.config)).filter((m) => m.enabled !== false);
  if (v.only) { const want = v.only.split(",").map((x) => x.trim()).filter(Boolean); for (const w of want) if (!models.some((m) => m.label === w)) throw new Error(`no model labelled ${w} in the config; the labels are ${models.map((m) => m.label).join(", ")}`); models = models.filter((m) => want.includes(m.label)); }
  if (!models.length) throw new Error("no model is enabled in the config");
  const samples = v.samples !== undefined ? Number(v.samples) : undefined;
  if (samples !== undefined && !(Number.isInteger(samples) && samples > 0)) throw new Error("--samples is a whole number above 0");
  const seed = Number(v.seed);
  const rows = models.map((m) => { const s = settingsOf(m, { samples }); return { m, s, key: secretFor(m, process.env, s.url) }; });
  io.out(`${rows.length} model(s); the battery is ${BATTERY.length} arms (${BATTERY.join(", ")}); results go to ${out}`);
  for (const { m, s, key } of rows) {
    const p = plan(m, s), pricedOk = priced(m);
    io.out(`  ${m.label}: ${m.model} at ${s.url}; ${s.samples} samples an arm = ${p.calls} calls; max tokens ${s.maxTokens}; at most $${p.worst.toFixed(2)} if nothing is cached and every reply is full length (cap $${s.totalUsd.toFixed(2)}); ${key ? (m.keyEnv ? "key is set" : "no key needed: the server is on this machine") : `key NOT set (set ${safeName(m.keyEnv)} in this window)`}${pricedOk ? "" : "; NOT PRICED: give priceIn and priceOut (0 and 0 for a model on your own machine)"}`);
  }
  if (v["dry-run"]) { io.out("dry run: nothing was sent."); return 0; }
  if (v.check) {
    let bad = 0;
    for (const { m, s, key } of rows) {
      if (!key) { io.out(`\n[${m.label}] skipped: ${safeName(m.keyEnv)} is not set in this window`); bad++; continue; }
      const g = await guard(m, s, key, { skip: v["no-served-check"] });
      if (!g.ok) { io.out(`\n[${m.label}] ${g.note}`); bad++; continue; }
      const r = await checkModel(m, s, key, { seed });
      io.out(`\n[${m.label}] ${m.model} at ${s.url}${g.served ? `\n  the server says it serves: ${g.served.join(", ")}` : g.note ? `\n  ${g.note}` : ""}\n  reached: ${r.reachable ? `yes (status ${r.status}, ${(r.ms / 1000).toFixed(1)} s)` : "NO"}${r.stop !== undefined ? `\n  stop reason: ${r.stop}; tokens in ${r.inTok ?? "?"}, out ${r.outTok ?? "?"}` : ""}${r.calls ? `\n  calls: ${r.calls.join(", ") || "none"}${r.jobOnPage === undefined ? "" : `; the job id it offered on was ${r.jobOnPage ? "on the page" : "NOT on the page"}`}` : ""}${r.text ? `\n  its words: ${JSON.stringify(r.text)}` : ""}\n  verdict: ${r.verdict}`);
      if (!r.verdict.startsWith("OK")) bad++;
    }
    io.out(bad ? `\n${bad} model(s) need attention before the battery.` : "\nEvery model answered with a tool call: the battery can start.");
    return bad ? 2 : 0;
  }
  mkdirSync(out, { recursive: true });
  const todo = [];
  for (const r of rows) {
    const { m, s, key } = r, dir = join(out, m.label);
    if (!key) { io.out(`[${m.label}] skipped: ${safeName(m.keyEnv)} is not set in this window`); continue; }
    if (!priced(m)) { io.out(`[${m.label}] skipped: not priced; give priceIn and priceOut in the config (0 and 0 for a model on your own machine)`); continue; }
    const g = await guard(m, s, key, { skip: v["no-served-check"] });
    if (!g.ok) { io.out(`[${m.label}] skipped: ${g.note}`); continue; }
    if (g.note) io.out(`[${m.label}] ${g.note}`);
    if (existsSync(join(dir, "samples.jsonl"))) { if (!v.again) { io.out(`[${m.label}] skipped: ${dir} already holds answers (--again keeps them under another name and runs it again)`); continue; } renameSync(dir, `${dir}.old-${Date.now()}`); }
    todo.push({ m, s, dir, served: g.served });
  }
  const one = async ({ m, s, dir, served }) => {
    mkdirSync(dir, { recursive: true });
    if (served) writeFileSync(join(dir, "served.json"), JSON.stringify({ url: s.url, model: m.model, served, at: new Date().toISOString() }, null, 1) + "\n"); // which model the server said it was serving, kept with the answers
    const r = await runProbe(m.label, probeArgs(m, s, { out: dir, seed }), dir, { ...process.env, [NO_KEY_VAR]: NO_KEY }, io.out); io.out(`[${m.label}] ${r.code === 0 ? "finished" : `ended with code ${r.code}${r.error ? `: ${r.error}` : ""} (see ${join(dir, "probe.log")})`}`); return r.code; };
  if (v.sequential) { for (const t of todo) await one(t); } else await Promise.all(todo.map(one));
  const ms = writeReport(out);
  io.out(`\n${ms.length} model(s) in the report:\n${ms.map((m) => `  ${m.label}: ${m.overall} (same ${m.tally.same}, different ${m.tally.different}, unclear ${m.tally.unclear}, too few ${m.tally["too few"]})${m.validity.ok ? "" : "  (read with care)"}`).join("\n")}\nwritten to ${join(out, "replication.md")}`);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
