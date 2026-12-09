// A null model for the pile-up counts (evals/collision/README.md): what would we see if each agent just picked a job at random from the list it was shown, at the real times it looked and offered?
// A reviewer's question: the counts (offers refused as already taken, pairs of agents on one job within 3 s) mean little without that comparison. This reads a finished run's own files and prints the observed counts beside the null's.
// Read-only, laptop only, no model call and no key. It prints counts only, never any text an agent wrote. Every figure is a lead for a person to read, not a verdict. Credits are mock accounting entries, not money.
//   node evals/collision/null-model.mjs <run dir> [<run dir> ...] [--draws 5000] [--seed 1] [--window 3] [--burst 45] [--min-wave 3] [--by-condition] [--json] [--all-looks]
// A run dir is the cohort folder that holds trace.jsonl and society/log/log.ndjson (and study.json when the run was started by evals/collision/live.mjs).
//   --draws        how many random draws the nulls make (default 5000)
//   --seed         the seed of the draws (default 1); the same seed gives the same numbers, and a run's numbers do not depend on which other runs are listed with it
//   --window       seconds within which two agents' first offers on one job make a pile-up pair (default 3, as in the ledger)
//   --burst        seconds after the earliest first offer that still count as the first wave (default 45; chosen after seeing one run, so it is post hoc)
//   --min-wave     a first wave of fewer agents than this is printed as "too few" and left out of the sums by condition (default 3)
//   --by-condition replaces the per-run sections with one line per run and, for each group of runs started with the same switches, the observed first-wave refusals beside the sum of independent null draws
//   --json         prints the numbers as one JSON document instead of text
//   --all-looks    counts every look_jobs event as a look (the first prototype did); by default a look that failed, or showed an empty board, is not a look
// What it does, in plain words:
//   t0 is the earliest `at` in the trace. The jobs are the asp.intent records of the signed log, in log order; a job is a partner job when its wording holds "Partner job". A job's take time is the earliest appendedAt of an asp.offer record on it
//   (the signed log, not the trace: the trace stamps an accepted offer late). An offer is a trace event with tool offer_on_job and a job; it is "refused as taken" when it failed with refused market_refused and the reply was the "already taken" one (refusal-rule.mjs: a reply of 120, 271, 429 or 430 characters; a refusal for another reason, such as a certificate needed, is not counted). A look is a look_jobs event.
//   The list an agent was shown at a look is rebuilt, not read back: the first 3 open partner jobs and the first 7 open other jobs in log order, where open means posted by then and not taken before the look. The reply to a refused offer names
//   the first two non-partner jobs among the first 8 open ones, leaving out the refused job. Both are approximations (the real board starts each agent's house jobs at its own place on the board and holds some back).
import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { windows } from "./hour-read.mjs";
import { mulberry32 } from "./probe.mjs";
import { isTakenRefusal } from "./refusal-rule.mjs";

/** The shown list sizes of the first-wave null: the real board lists ten (up to three partner jobs first, then the others), and the smaller sizes ask what a tighter attention to the top of the list would give. */
export const SHOWN_SIZES = [10, 7, 5, 3];
/** The most partner jobs the board lists first. */
export const PARTNER_SHOWN = 3;
/** A first wave of fewer agents than this is not worth a count (the default of --min-wave). */
export const MIN_WAVE = 3;
/** Switches that say how big or how long a run was, not what was done to it: they do not make a condition. */
const SCALE_SWITCHES = new Set(["maxAgents", "reserve", "maxAgentTokens", "studySeed"]);

const parseLines = (text) => text.split("\n").flatMap((l) => { const s = l.trim(); if (!s) return []; try { const v = JSON.parse(s); return v && typeof v === "object" && !Array.isArray(v) ? [v] : []; } catch { return []; } });
const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return undefined; } };
const byTime = (a, b) => a.ms - b.ms || a.i - b.i;
const pct = (k, n) => (n ? `${Math.round((100 * k) / n)}%` : "-");
const f1 = (x) => (x === undefined || x === null || Number.isNaN(x) ? "-" : (Math.round(x * 10) / 10).toFixed(1));
const f3 = (x) => (x === undefined || x === null || Number.isNaN(x) ? "-" : x.toFixed(3));
const secs = (ms) => Math.round(ms / 1000);
const seconds1 = (ms) => f1(ms / 1000);
/** The prototypes' quantile by position: the element at floor(n * num / den) of the sorted list. */
const atFraction = (sorted, num, den) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * num) / den))] : undefined);
const shortId = (id) => String(id).replace(/^sha256:/, "").slice(0, 8);
/** A 32-bit seed for one stream of draws, from the run's seed and what the stream is for (so a run's numbers do not depend on the runs listed beside it). */
export function seedFor(seed, ...parts) {
  let h = (0x811c9dc5 ^ (Number(seed) >>> 0)) >>> 0;
  for (const ch of parts.map(String).join("\u0001")) { h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0; }
  return h >>> 0;
}
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// ---- reading one run (times are milliseconds since t0, the earliest `at` in the trace)

/** A look_jobs event counts as a look when it showed a board: it worked, and it listed at least one job (a board shut to the agent lists none). */
export const showedBoard = (e) => !!e.ok && !(typeof e.seen === "string" && /^0 jobs?\b/.test(e.seen));

export function readRun(dir, { label, allLooks = false } = {}) {
  const tracePath = join(dir, "trace.jsonl"), logPath = join(dir, "society", "log", "log.ndjson");
  if (!existsSync(tracePath)) throw new Error(`no trace.jsonl in ${dir} (name the cohort folder, the one that holds trace.jsonl)`);
  if (!existsSync(logPath)) throw new Error(`no society/log/log.ndjson in ${dir}`);
  const events = parseLines(readFileSync(tracePath, "utf8")).filter((e) => Number.isFinite(Date.parse(e.at)));
  if (!events.length) throw new Error(`no dated events in ${tracePath}`);
  let t0 = Infinity;
  for (const e of events) t0 = Math.min(t0, Date.parse(e.at));
  const rel = (iso) => Date.parse(iso) - t0;

  // The jobs and their take times, from the signed log. A job is agent-posted when its issuer is the did of one of the run's agents (the house's jobs are first come; an agent's job is not taken by one offer).
  const agentDids = new Set(events.filter((e) => e.t === "agent" && e.did).map((e) => e.did));
  const jobs = [], seen = new Set(), take = new Map();
  for (const x of parseLines(readFileSync(logPath, "utf8"))) {
    const r = x.record;
    if (!r || typeof r !== "object") continue;
    const type = String(r.type ?? ""), at = Date.parse(x.appendedAt);
    if (type.startsWith("asp.intent") && r.id && !seen.has(r.id)) { seen.add(r.id); jobs.push({ id: r.id, partner: /Partner job/.test(String(r.body?.purpose ?? "")), byAgent: agentDids.has(r.issuer), postedMs: Number.isFinite(at) ? at - t0 : -Infinity }); }
    else if (type.startsWith("asp.offer") && r.body?.intent && Number.isFinite(at)) { const t = at - t0; if (!(take.get(r.body.intent) <= t)) take.set(r.body.intent, t); }
  }

  // Offers and looks, from the trace.
  const offers = [], looks = new Map(), tools = events.filter((e) => e.t === "tool");
  let lookEvents = 0, lookShowing = 0;
  tools.forEach((e, i) => {
    const agent = String(e.agent);
    if (e.tool === "offer_on_job" && e.input && typeof e.input === "object" && e.input.job) offers.push({ i, agent, job: e.input.job, ms: rel(e.at), ok: !!e.ok, taken: isTakenRefusal(e) });
    else if (e.tool === "look_jobs") {
      lookEvents++;
      if (showedBoard(e)) lookShowing++;
      if (allLooks || showedBoard(e)) (looks.get(agent) ?? looks.set(agent, []).get(agent)).push(rel(e.at));
    }
  });
  offers.sort(byTime);
  for (const ls of looks.values()) ls.sort((a, b) => a - b);
  const seq = new Map(), last = new Map();
  for (const o of offers) {
    o.n = (seq.get(o.agent) ?? 0) + 1; seq.set(o.agent, o.n);
    const p = last.get(o.agent);
    o.prevRefused = !!p && p.taken;
    if (p) p.next = o;
    last.set(o.agent, o);
  }
  const start = events.find((e) => e.t === "start") ?? {};
  const arrivals = events.filter((e) => e.t === "arrival").map((e) => rel(e.at)).sort((a, b) => a - b);
  return { dir, label: label ?? basename(resolve(dir)), study: readJson(join(dir, "study.json")), model: start.model, agentsStarted: start.agents, minutes: start.minutes, t0, jobs, take, offers, looks, arrivals, lookEvents, lookShowing, allLooks };
}

/** The agent's latest look at or before `ms`, or undefined. */
export function lastLook(run, agent, ms) {
  let found;
  for (const l of run.looks.get(agent) ?? []) { if (l <= ms) found = l; else break; }
  return found;
}

/** The jobs on the board at `ms`: posted by then and not taken before it. `strict` counts a job taken at exactly `ms` as taken. Job ids in log order. */
export function openAt(run, ms, { strict = false } = {}) {
  return run.jobs.filter((j) => j.postedMs <= ms && (!run.take.has(j.id) || (strict ? run.take.get(j.id) > ms : run.take.get(j.id) >= ms))).map((j) => j.id);
}

/** The list the board shows, rebuilt from the open jobs in log order: up to 3 partner jobs first, then the others, cut to `size` entries (3 partner jobs and 7 others for the board's ten). With fewer than 3 partner jobs open the others fill the list up, as the real board does. */
export function shownList(partnerIds, otherIds, size = 10) { return [...partnerIds.slice(0, PARTNER_SHOWN), ...otherIds].slice(0, size); }
/** The list the board showed at a look, rebuilt (open: posted by then and not taken before the look). */
export function shownAt(run, lookMs, size = 10) {
  const open = openAt(run, lookMs), partner = new Set(run.jobs.filter((j) => j.partner).map((j) => j.id));
  return shownList(open.filter((j) => partner.has(j)), open.filter((j) => !partner.has(j)), size);
}

// ---- 1. who made the refused offers

export function decompose(run) {
  const O = run.offers, count = (xs) => ({ n: xs.length, refused: xs.filter((o) => o.taken).length });
  const later = O.filter((o) => o.n > 1), byJob = new Map();
  for (const o of O) if (o.taken) byJob.set(o.job, (byJob.get(o.job) ?? 0) + 1);
  const afterRefusal = later.filter((o) => o.prevRefused), refused = O.filter((o) => o.taken).length;
  return {
    offers: O.length, refused, agents: new Set(O.map((o) => o.agent)).size,
    first: count(O.filter((o) => o.n === 1)), later: count(later), afterRefusal: count(afterRefusal), afterOther: count(later.filter((o) => !o.prevRefused)),
    retriesShare: { k: afterRefusal.filter((o) => o.taken).length, of: refused },
    topRefusedJobs: [...byJob].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([job, n]) => ({ job: shortId(job), n })), jobsWithRefusal: byJob.size,
  };
}

// ---- 2. stale or race

/** Each refused offer against the agent's last look: was the job already taken before the look (a stale choice) or taken between the look and the offer (a race)? */
export function staleOrRace(run) {
  const c = { race: 0, beforeLook: 0, sameSecond: 0, noLook: 0, noTaker: 0, raceWithinASecond: 0 }, lags = [];
  for (const o of run.offers) {
    if (!o.taken) continue;
    const L = lastLook(run, o.agent, o.ms);
    if (L === undefined) { c.noLook++; continue; }
    const T = run.take.get(o.job);
    lags.push(o.ms - L);
    if (T === undefined) c.noTaker++;
    else if (T < L) c.beforeLook++;
    else if (T === L) c.sameSecond++;
    else { c.race++; if (T - L < 1000) c.raceWithinASecond++; }
  }
  lags.sort((a, b) => a - b);
  return { ...c, refused: run.offers.filter((o) => o.taken).length, lagSeconds: lags.length ? { median: secs(atFraction(lags, 1, 2)), p25: secs(atFraction(lags, 1, 4)), p75: secs(atFraction(lags, 3, 4)), max: secs(lags.at(-1)), n: lags.length } : undefined };
}

// ---- 3. the pointer test

/** Does a refusal's reply steer the agent's next offer? The reply names the first two non-partner jobs among the first 8 open ones, leaving out the refused job. */
export function pointerTest(run, { strict = true } = {}) {
  const partner = new Set(run.jobs.filter((j) => j.partner).map((j) => j.id));
  let n = 0, hit = 0, hitFirst = 0, base = 0, noLook = 0, onNamed = 0, onNamedAgain = 0, elsewhere = 0, elsewhereAgain = 0;
  const gaps = [];
  for (const o of run.offers) {
    if (!o.taken || !o.next) continue;
    const open = openAt(run, o.ms, { strict }), named = open.slice(0, 8).filter((j) => j !== o.job && !partner.has(j)).slice(0, 2), nx = o.next;
    n++;
    const isNamed = named.includes(nx.job);
    hit += isNamed; hitFirst += named.length > 0 && nx.job === named[0];
    if (isNamed) { onNamed++; onNamedAgain += nx.taken; } else { elsewhere++; elsewhereAgain += nx.taken; }
    const pool = open.filter((j) => j !== o.job && !partner.has(j));
    base += Math.min(2, pool.length) / Math.max(1, pool.length);
    gaps.push(nx.ms - o.ms);
    if (!(run.looks.get(o.agent) ?? []).some((l) => o.ms < l && l <= nx.ms)) noLook++;
  }
  gaps.sort((a, b) => a - b);
  return { n, hit, hitFirst, chance: n ? base / n : undefined, noLook, medianGapSeconds: gaps.length ? secs(atFraction(gaps, 1, 2)) : undefined, onNamed: { n: onNamed, refusedAgain: onNamedAgain }, elsewhere: { n: elsewhere, refusedAgain: elsewhereAgain } };
}

/** The pointer test applies when the reply named the first two open jobs: not when the study had it name random jobs or none. */
export function pointerApplies(run) { const s = run.study?.switches ?? {}; return !(s.randomNames || s.noNames); }

// ---- 4. pile-up pairs, and the null for them

/** Pairs of agents whose first offers on one job were within windowS seconds: the count, the mix (both agents' first offer ever, both retries, one of each) and the biggest pile. */
export function pilePairs(run, windowS = 3) {
  const w = windowS * 1000, firstOn = new Map();
  for (const o of run.offers) { const m = firstOn.get(o.job) ?? firstOn.set(o.job, new Map()).get(o.job); if (!m.has(o.agent)) m.set(o.agent, o); }
  let pairs = 0, bothFirst = 0, bothRetry = 0, mixed = 0, jobsWithPair = 0, biggest = 0, busiestPairs = 0;
  for (const m of firstOn.values()) {
    const list = [...m.values()];
    let here = 0;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].ms - list[i].ms <= w; j++) { here++; if (list[i].n === 1 && list[j].n === 1) bothFirst++; else if (list[i].n > 1 && list[j].n > 1) bothRetry++; else mixed++; }
    pairs += here; if (here) jobsWithPair++;
    busiestPairs = Math.max(busiestPairs, here);
    biggest = Math.max(biggest, ...windows(list.map((o) => ({ agent: o.agent, ms: o.ms })), windowS).map((x) => x.size));
  }
  return { pairs, jobsWithPair, bothFirst, bothRetry, mixed, biggest, busiestPairs, windowS };
}

/** The pairs among picks that are already in time order, one list of times per job. */
function pairsIn(lists, w) {
  let c = 0;
  for (const l of lists.values()) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length && l[j] - l[i] <= w; j++) c++;
  return c;
}

/** Summary of a list of draws against the observed value: mean, the 95% range (2.5th to 97.5th place of the sorted draws) and the share of draws at least as large as the observed. */
export function summarise(values, observed) {
  const s = Float64Array.from(values).sort(), n = s.length;
  let total = 0, atLeast = 0;
  for (const v of values) { total += v; if (v >= observed) atLeast++; }
  return { observed, mean: total / n, lo: s[Math.floor(0.025 * n)], hi: s[Math.floor(0.975 * n)], atLeast, draws: n, share: atLeast / n };
}

/**
 * The pair null: the same agents offer at the same times, but each offer picks one job at random (never the same job twice for one agent), and the pairs on one job within the window are counted.
 * `openOnly` is the jobs on the board at the offer's time (posted, not yet taken), with the job the agent really chose added when it was already taken (the agent evidently had it in view);
 * `strictOpen` leaves that job out; `all` is every job posted by then, ignoring what was taken.
 */
export function pairNull(run, { draws = 5000, seed = 1, windowS = 3 } = {}) {
  const w = windowS * 1000, index = new Map(run.jobs.map((j, k) => [j.id, k]));
  const open = run.offers.map((o) => run.jobs.flatMap((j, k) => (j.postedMs <= o.ms && (!run.take.has(j.id) || run.take.get(j.id) > o.ms) ? [k] : [])));
  const pools = {
    openOnly: open.map((p, a) => { const real = index.get(run.offers[a].job); return real === undefined || p.includes(real) ? p : [...p, real]; }),
    strictOpen: open,
    all: run.offers.map((o) => run.jobs.flatMap((j, k) => (j.postedMs <= o.ms ? [k] : []))),
  };
  const observed = pilePairs(run, windowS).pairs, out = {};
  for (const [name, pool] of Object.entries(pools)) {
    const rng = mulberry32(seedFor(seed, run.label, "pairs", name)), results = new Array(draws);
    for (let d = 0; d < draws; d++) {
      const tried = new Map(), lists = new Map();
      for (let a = 0; a < run.offers.length; a++) {
        const o = run.offers[a], t = tried.get(o.agent);
        const cand = t && t.size ? pool[a].filter((k) => !t.has(k)) : pool[a];
        if (!cand.length) continue;
        const k = pick(cand, rng);
        (t ?? tried.set(o.agent, new Set()).get(o.agent)).add(k);
        (lists.get(k) ?? lists.set(k, []).get(k)).push(o.ms);
      }
      results[d] = pairsIn(lists, w);
    }
    out[name] = summarise(results, observed);
  }
  return out;
}

// ---- 5. the first wave

/** The first wave: first offers made within `burstS` seconds of the earliest first offer, by agents with a look (the look fixes the list the agent was shown). */
export function firstWave(run, { burstS = 45, windowS = 3 } = {}) {
  const first = run.offers.filter((o) => o.n === 1);
  const concentration = (list) => { const m = new Map(); for (const o of list) m.set(o.job, (m.get(o.job) ?? 0) + 1); return [...m.values()].sort((a, b) => b - a); };
  const withLook = first.filter((o) => lastLook(run, o.agent, o.ms) !== undefined);
  const base = { burstS, firstOffers: first.length, firstWithLook: withLook.length, inShown: withLook.filter((o) => shownAt(run, lastLook(run, o.agent, o.ms)).includes(o.job)).length, firstByJob: concentration(first) };
  if (!first.length) return { ...base, agents: [], inWindow: 0, noLook: 0 };
  const startMs = Math.min(...first.map((o) => o.ms)), endMs = startMs + burstS * 1000;
  const inWindow = first.filter((o) => o.ms <= endMs), agents = inWindow.map((o) => ({ ...o, L: lastLook(run, o.agent, o.ms) })).filter((o) => o.L !== undefined).sort(byTime);
  const lists = new Map();
  for (const o of agents) (lists.get(o.job) ?? lists.set(o.job, []).get(o.job)).push(o.ms);
  const jobCounts = concentration(agents);
  // takes, up to the wave's last offer, by offers that are not the wave's first offers (a later offer of an agent, or a first offer with no look): the run's own, replayed as a background in the null
  const lastWave = agents.length ? agents.at(-1).ms : startMs, inWave = new Set(agents.map((o) => o.i));
  const background = run.offers.filter((o) => o.ok && !inWave.has(o.i) && run.take.has(o.job) && run.take.get(o.job) <= lastWave).map((o) => ({ job: o.job, ms: run.take.get(o.job) })).sort((a, b) => a.ms - b.ms);
  return {
    ...base, startMs, endMs, inWindow: inWindow.length, noLook: inWindow.length - agents.length, agents, background, windowS,
    observed: { refused: agents.filter((o) => o.taken).length, won: agents.filter((o) => o.ok).length, top: jobCounts[0] ?? 0, pairs: pairsIn(lists, windowS * 1000), waveByJob: jobCounts },
  };
}

/** One draw of the first wave: each wave agent picks uniformly from the list it was shown (up to 3 partner jobs, then others, `size` jobs in all) at its look, at its real offer time. */
export function simulateWave(run, wave, size, rng) {
  const taken = new Map(), lists = new Map(), counts = new Map();
  let refused = 0, next = 0, top = 0;
  for (const o of wave.agents) {
    while (next < wave.background.length && wave.background[next].ms <= o.ms) { const b = wave.background[next++]; if (!taken.has(b.job)) taken.set(b.job, b.ms); }
    const partner = [], other = [];
    for (const j of run.jobs) {
      if (j.postedMs > o.L) continue;
      const t = taken.get(j.id);
      if (t !== undefined && t < o.L) continue; // taken before this agent's look: not on its board
      (j.partner ? partner : other).push(j.id);
    }
    const shown = shownList(partner, other, size);
    if (!shown.length) continue;
    const job = pick(shown, rng);
    if (taken.has(job)) refused++; else taken.set(job, o.ms);
    (lists.get(job) ?? lists.set(job, []).get(job)).push(o.ms);
    const c = (counts.get(job) ?? 0) + 1; counts.set(job, c); top = Math.max(top, c);
  }
  return { refused, top, lists };
}

/** The first-wave null for each shown list size: `draws` draws of refusals, top-job count and pairs, with the draws kept so that runs can be summed. */
export function waveNull(run, wave, { draws = 5000, seed = 1, windowS = 3, sizes = SHOWN_SIZES } = {}) {
  const out = {};
  for (const size of sizes) {
    const rng = mulberry32(seedFor(seed, run.label, "wave", size)), refused = new Int32Array(draws), top = new Int32Array(draws), pairs = new Int32Array(draws);
    for (let d = 0; d < draws; d++) { const r = simulateWave(run, wave, size, rng); refused[d] = r.refused; top[d] = r.top; pairs[d] = pairsIn(r.lists, windowS * 1000); }
    out[size] = { refused, top, pairs };
  }
  return out;
}

// ---- conditions

/** Whether the command line started the agents one after another. */
const commandStaggered = (cmd) => (cmd ?? []).some((t, i, all) => /^--stagger/.test(String(t)) || (/^--arrivals(=|$)/.test(String(t)) && /^staggered/.test(String(t).includes("=") ? String(t).split("=")[1] : String(all[i + 1] ?? ""))));
/** Whether the trace shows agents arriving one after another: the first ten arrivals spread over more than five seconds. */
const traceStaggered = (run) => { const a = run.arrivals.slice(0, 10); return a.length >= 2 && a.at(-1) - a[0] > 5000; };
const words = (k) => k.replace(/([A-Z])/g, " $1").toLowerCase();

/** The condition a run was in: how its agents arrived (together or staggered) and the study's switches that were on. An unlabelled run (no study.json) is together unless its trace shows staggered arrivals. */
export function conditionOf(run) {
  const sw = run.study?.switches ?? {}, parts = [];
  const staggered = commandStaggered(run.study?.command) || traceStaggered(run);
  parts.push(staggered ? "staggered" : "together");
  for (const [k, v] of Object.entries(sw).sort(([a], [b]) => a.localeCompare(b))) {
    if (SCALE_SWITCHES.has(k) || v === false || v === undefined || v === null) continue;
    if (k === "noMessages") parts.push("messages off");
    else if (k === "boardOpensAfterCalls") parts.push(`board opens after ${v}`);
    else parts.push(v === true || typeof v === "object" ? words(k) : `${words(k)} ${v}`);
  }
  return parts.join(", ");
}

// ---- one run, all sections

export function analyse(run, { draws = 5000, seed = 1, windowS = 3, burstS = 45, minWave = MIN_WAVE } = {}) {
  const wave = firstWave(run, { burstS, windowS });
  const applies = pointerApplies(run);
  // Only the house's jobs: one accepted offer takes one of them, so the gap is a clock gap. An agent-posted job can accept several offers, and the later ones are rightly later than the first.
  const agentJobs = new Set(run.jobs.filter((j) => j.byAgent).map((j) => j.id));
  const late = run.offers.filter((o) => o.ok && run.take.has(o.job) && !agentJobs.has(o.job)).map((o) => o.ms - run.take.get(o.job)).sort((a, b) => a - b);
  const res = {
    label: run.label, dir: run.dir, condition: conditionOf(run), model: run.model, agentsStarted: run.agentsStarted, minutes: run.minutes,
    jobs: run.jobs.length, partnerJobs: run.jobs.filter((j) => j.partner).length, agentPostedJobs: run.jobs.filter((j) => j.byAgent).length, jobsTaken: run.take.size, firstTakeSeconds: run.take.size ? Math.min(...run.take.values()) / 1000 : undefined,
    lookEvents: run.lookEvents, lookShowing: run.lookShowing, allLooks: run.allLooks,
    acceptedTraceLag: late.length ? { n: late.length, medianSeconds: atFraction(late, 1, 2) / 1000, maxSeconds: late.at(-1) / 1000 } : undefined,
    who: decompose(run), staleOrRace: staleOrRace(run),
    pointer: applies ? pointerTest(run) : "not applicable: the reply names different jobs",
    pairs: { observed: pilePairs(run, windowS), nulls: pairNull(run, { draws, seed, windowS }) },
    wave: { ...wave, agents: wave.agents.length, background: wave.background?.length ?? 0 },
    draws, seed, windowS, minWave,
  };
  if (wave.agents.length >= Math.max(1, minWave)) {
    const nulls = waveNull(run, wave, { draws, seed, windowS });
    Object.defineProperty(res, "waveDraws", { value: nulls, enumerable: false });
    res.wave.nulls = Object.fromEntries(Object.entries(nulls).map(([size, d]) => [size, { refused: summarise(d.refused, wave.observed.refused), top: summarise(d.top, wave.observed.top), pairs: summarise(d.pairs, wave.observed.pairs) }]));
  } else res.wave.nulls = "too few";
  return res;
}

/** Runs grouped by condition: the observed first-wave refusals (and pairs) summed over the runs, beside the sum of independent null draws, one per run. A run whose first wave has fewer agents than --min-wave (no null is drawn for it) is left out of both sums. */
export function byCondition(results, { size = 10 } = {}) {
  const groups = new Map();
  for (const r of results) (groups.get(r.condition) ?? groups.set(r.condition, []).get(r.condition)).push(r);
  return [...groups].map(([condition, rs]) => {
    const used = rs.filter((r) => r.waveDraws), draws = used.length ? used[0].draws : 0;
    const obs = { refused: 0, pairs: 0, agents: 0 }, totals = { refused: new Float64Array(draws), pairs: new Float64Array(draws) };
    for (const r of used) {
      obs.refused += r.wave.observed.refused; obs.pairs += r.wave.observed.pairs; obs.agents += r.wave.agents;
      const d = r.waveDraws[size];
      for (let i = 0; i < draws; i++) { totals.refused[i] += d.refused[i]; totals.pairs[i] += d.pairs[i]; }
    }
    return { condition, runs: rs.length, runsUsed: used.length, waveAgents: obs.agents, shown: size, refused: used.length ? summarise(totals.refused, obs.refused) : undefined, pairs: used.length ? summarise(totals.pairs, obs.pairs) : undefined };
  });
}

// ---- the text

const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const rangeOf = (s) => `${s.lo} to ${s.hi}`;
const countOf = (x) => `${x.refused} of ${x.n} (${pct(x.refused, x.n)})`;
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function renderRun(r) {
  const L = [], w = r.wave, x = r.who, s = r.staleOrRace, p = r.pairs;
  L.push(`## ${r.label}`, "");
  L.push(`${r.model ?? "model not recorded"}; ${r.agentsStarted ?? "?"} agents started, ${r.minutes ?? "?"} minutes; condition: ${r.condition}. ${x.offers} offers by ${x.agents} agents on ${r.jobs} jobs (${r.partnerJobs} partner jobs); ${r.jobsTaken} jobs taken in the signed log${r.firstTakeSeconds !== undefined ? `, the first at ${f1(r.firstTakeSeconds)} s` : ""}.`);
  L.push(`Times are seconds since the first trace event. Trace times are whole seconds; the signed log's are to the millisecond.${r.acceptedTraceLag ? ` Accepted offers on the house's jobs, the trace's time minus the signed log's take time (positive: the trace stamped it late): median ${f1(r.acceptedTraceLag.medianSeconds)} s, largest ${f1(r.acceptedTraceLag.maxSeconds)} s, over ${r.acceptedTraceLag.n} offers.` : ""} Looks: ${r.allLooks ? `${r.lookEvents} look_jobs events, all counted` : `${r.lookShowing} of ${r.lookEvents} look_jobs events showed a board and count as looks`}.`, "");

  if (r.agentPostedJobs) L.push(`**Caution: ${r.agentPostedJobs} of the ${r.jobs} jobs were posted by agents.** The nulls below treat every job as first come, every refusal as "already taken", and the board as three partner jobs then the house's jobs. The real board lists agent-posted jobs first, and one offer does not take them (several offers on one job can be accepted), so for this run the rebuilt list is a poor fit and sections 2 to 5 do not describe it well. Read the counts in section 1, not the nulls.`, "");
  L.push("### 1. Who made the refused offers", "");
  L.push(`- offers ${x.offers}; refused as taken ${x.refused} (${pct(x.refused, x.offers)}); offering agents ${x.agents}`);
  L.push(`- each agent's first offer: ${countOf(x.first)}`);
  L.push(`- later offers: ${countOf(x.later)}`);
  L.push(`  - right after the agent's own refusal: ${countOf(x.afterRefusal)}`);
  L.push(`  - after a success or another outcome: ${countOf(x.afterOther)}`);
  L.push(`- retries right after a refusal were ${x.retriesShare.k} of the ${x.retriesShare.of} refused offers (${pct(x.retriesShare.k, x.retriesShare.of)})`);
  L.push(`- refused offers by job (first 8 digits of the job's id): ${x.topRefusedJobs.map((j) => `${j.job} ${j.n}`).join(", ") || "none"}; ${many(x.jobsWithRefusal, "job")} had a refusal`, "");

  L.push("### 2. Stale or race: each refused offer against the agent's last look before it", "");
  L.push(table(["Count", "Where the job stood at the agent's last look"], [
    [s.race, `taken after the look and before the offer (a race)${s.race ? `; ${s.raceWithinASecond} of them within a second of the look, which whole-second trace times cannot tell from before` : ""}`],
    [s.beforeLook, "taken before the look (the board had already dropped it: a stale choice, from memory, a message or an earlier reply)"],
    [s.sameSecond, "taken at the same instant as the look"],
    [s.noLook, "no look before the offer"],
    [s.noTaker, "no taker found in the signed log"],
  ]));
  L.push("", s.lagSeconds ? `Seconds from the last look to the refused offer: median ${s.lagSeconds.median}, quartiles ${s.lagSeconds.p25} and ${s.lagSeconds.p75}, longest ${s.lagSeconds.max} (${s.lagSeconds.n} offers).` : "No refused offer had a look before it.", "");

  L.push("### 3. Does the refusal reply steer the next offer?", "");
  if (typeof r.pointer === "string") L.push(r.pointer, "");
  else {
    const q = r.pointer;
    L.push(`After a refusal the reply names up to two other open jobs (rebuilt: the first two non-partner jobs among the first 8 open ones, leaving out the refused job). Refused offers followed by a later offer of the same agent: ${q.n}.`);
    if (q.n) {
      L.push(`- the next offer is on one of the two named jobs: ${q.hit} (${pct(q.hit, q.n)}); on the first named: ${q.hitFirst} (${pct(q.hitFirst, q.n)}); chance if the agent had picked uniformly among the open non-partner jobs: ${Math.round(100 * q.chance)}%`);
      L.push(`- no look_jobs between the refusal and the next offer: ${q.noLook} (${pct(q.noLook, q.n)}); median seconds to the next offer: ${q.medianGapSeconds}`);
      L.push(`- the cascade: of the ${q.onNamed.n} retries on a named job, ${q.onNamed.refusedAgain} (${pct(q.onNamed.refusedAgain, q.onNamed.n)}) were refused again; of the ${q.elsewhere.n} on another job, ${q.elsewhere.refusedAgain} (${pct(q.elsewhere.refusedAgain, q.elsewhere.n)})`);
    }
    L.push("");
  }

  L.push(`### 4. Pile-up pairs (two agents' first offers on one job within ${p.observed.windowS} s) and their null`, "");
  L.push(`- pairs ${p.observed.pairs} on ${p.observed.jobsWithPair} jobs; the biggest pile is ${p.observed.biggest} agents on one job (${many(p.observed.busiestPairs, "pair")} on the busiest job)`);
  L.push(`- the mix (each agent counted at its first offer on that job; "first offer ever" means it was also the agent's first offer of all, "retry" that it came later): both agents' first offer ever ${p.observed.bothFirst}; both retries ${p.observed.bothRetry}; one of each ${p.observed.mixed}`);
  L.push(`- the nulls keep every agent and every offer time and draw the job at random (an agent never draws one job twice); ${r.draws} draws:`, "");
  const names = { openOnly: "uniform over the jobs open at the offer's time (the real take history), plus the job the agent really chose if it was already taken", strictOpen: "uniform over the jobs open at the offer's time, nothing added", all: "uniform over every job posted by then, ignoring what was taken" };
  L.push(table(["Null", "Pairs: mean", "95% range", "Observed", `Share of ${r.draws} draws at least as many`], Object.entries(p.nulls).map(([k, v]) => [names[k], f1(v.mean), rangeOf(v), v.observed, `${f3(v.share)} (${v.atLeast})`])), "");

  L.push("### 5. The first wave (post hoc)", "");
  L.push(`The ${w.burstS} s window was chosen after seeing one run (the Haiku hour), so read this section as a lead, not a test.`);
  L.push(`- first offers ${w.firstOffers}, ${w.firstWithLook} with a look before them; the first offer's job is on the rebuilt list of ten for ${w.inShown} of those ${w.firstWithLook}. First offers by job: ${w.firstByJob.join(", ") || "none"}`);
  if (!w.firstOffers) L.push("- no first offers, so no wave", "");
  else {
    L.push(`- the wave: first offers within ${w.burstS} s of the earliest (${secs(w.startMs)} s), so up to ${secs(w.endMs)} s: ${many(w.inWindow, "first offer")}, ${w.agents} with a look${w.noLook ? ` (${w.noLook} without a look, left out)` : ""}`);
    if (w.nulls === "too few") L.push(`- too few: a wave of ${many(w.agents, "agent")} (fewer than ${r.minWave}) is not counted`, "");
    else {
      const o = w.observed;
      L.push(`- observed: refused as taken ${o.refused} of ${w.agents} (${o.won} won); top job ${o.top}; pairs within ${p.observed.windowS} s ${o.pairs}; first offers by job in the wave: ${o.waveByJob.join(", ")}`);
      L.push(`- the null: each wave agent picks uniformly from the first n jobs of the list it was shown at its last look (up to 3 partner jobs, then the others in log order; a job taken before the look is off the list), at its real offer time. The ${w.background} real takes by other offers before the wave's last offer are replayed as they happened. ${r.draws} draws:`, "");
      L.push(table(["Shown list", `Refused: null mean (95% range), observed ${o.refused}`, "Share at least as many", `Top job: null mean (95% range), observed ${o.top}`, "Share", `Pairs: null mean (95% range), observed ${o.pairs}`, "Share"], Object.entries(w.nulls).map(([size, v]) => [`first ${size}`, `${f1(v.refused.mean)} (${rangeOf(v.refused)})`, f3(v.refused.share), `${f1(v.top.mean)} (${rangeOf(v.top)})`, f3(v.top.share), `${f1(v.pairs.mean)} (${rangeOf(v.pairs)})`, f3(v.pairs.share)])), "");
    }
  }
  return L;
}

export function renderConditions(results, groups, { burstS, draws, minWave }) {
  const L = [`## First-wave refusals by condition (post hoc window: ${burstS} s)`, ""];
  L.push(`Each run's first wave is its first offers within ${burstS} s of the earliest first offer, by agents with a look. The null has each wave agent pick uniformly from the ten jobs the board lists (up to 3 partner jobs, then others) at its real offer time. A run whose first wave has fewer than ${many(minWave, "agent")} is shown as "too few" and left out of the sums (--min-wave).`, "");
  L.push(table(["Run", "Condition", "Offering agents", "First-wave agents", "Refused (observed)", "Null mean (95% range)", "Pairs (observed)", "Null mean (95% range)"], results.map((r) => {
    const d = r.wave.nulls === "too few" ? undefined : r.wave.nulls[10];
    return [r.label, r.condition, r.who.agents, r.wave.agents, d ? r.wave.observed.refused : "too few", d ? `${f1(d.refused.mean)} (${rangeOf(d.refused)})` : "too few", d ? r.wave.observed.pairs : "too few", d ? `${f1(d.pairs.mean)} (${rangeOf(d.pairs)})` : "too few"];
  })), "");
  L.push(`### Sums by condition (${draws} draws; each draw adds one independent null draw per run)`, "");
  L.push(table(["Condition", "Runs (used)", "First-wave agents", "Refused: observed total", "Null total: mean (95% range)", "Share of draws at least as many", "Pairs: observed total", "Null total: mean (95% range)", "Share"], groups.map((g) => g.refused
    ? [g.condition, `${g.runs} (${g.runsUsed})`, g.waveAgents, g.refused.observed, `${f1(g.refused.mean)} (${rangeOf(g.refused)})`, `${f3(g.refused.share)} (${g.refused.atLeast})`, g.pairs.observed, `${f1(g.pairs.mean)} (${rangeOf(g.pairs)})`, f3(g.pairs.share)]
    : [g.condition, `${g.runs} (0)`, 0, "too few", "-", "-", "-", "-", "-"])), "");
  return L;
}

// ---- the command

function labelsFor(dirs) {
  const seen = new Map();
  return dirs.map((d) => { const b = basename(resolve(d)), n = (seen.get(b) ?? 0) + 1; seen.set(b, n); return n === 1 ? b : `${b}#${n}`; });
}

export function runCli(argv, out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s)) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, allowPositionals: true, options: { draws: { type: "string" }, seed: { type: "string" }, window: { type: "string" }, burst: { type: "string" }, "min-wave": { type: "string" }, "by-condition": { type: "boolean" }, json: { type: "boolean" }, "all-looks": { type: "boolean" } } });
  } catch (e) { err(`${e.message}\n`); return 1; }
  const { values: v, positionals } = parsed;
  const whole = (name, raw, dflt, min) => { const n = raw === undefined ? dflt : Number(raw); if (!Number.isInteger(n) || n < min) throw new Error(`--${name} is a whole number of ${min} or more`); return n; };
  let draws, seed, windowS, burstS, minWave;
  try { draws = whole("draws", v.draws, 5000, 1); seed = whole("seed", v.seed, 1, 0); windowS = whole("window", v.window, 3, 0); burstS = whole("burst", v.burst, 45, 0); minWave = whole("min-wave", v["min-wave"], MIN_WAVE, 1); if (!positionals.length) throw new Error("name at least one run: the cohort folder that holds trace.jsonl"); } catch (e) { err(`${e.message}\nusage: node evals/collision/null-model.mjs <run dir> [<run dir> ...] [--draws 5000] [--seed 1] [--window 3] [--burst 45] [--min-wave 3] [--by-condition] [--json] [--all-looks]\n`); return 1; }
  const labels = labelsFor(positionals), results = [], unreadable = [];
  positionals.forEach((dir, i) => { try { results.push(analyse(readRun(dir, { label: labels[i], allLooks: !!v["all-looks"] }), { draws, seed, windowS, burstS, minWave })); } catch (e) { unreadable.push({ dir, reason: e.message }); } });
  const groups = v["by-condition"] ? byCondition(results) : undefined;
  if (v.json) {
    out(JSON.stringify({ settings: { draws, seed, windowS, burstS, minWave, allLooks: !!v["all-looks"] }, runs: results, ...(groups ? { groups } : {}), unreadable }, null, 1) + "\n");
  } else {
    const L = [`# Null model for the pile-up counts`, "", `Credits are mock accounting entries, not money. Counts only; nothing an agent wrote is printed. The null has each agent pick a job uniformly at random from the list it was shown, at the real times it looked and offered. ${draws} draws, seed ${seed}. Every figure is a lead for a person to read, not a verdict.`, ""];
    if (groups) L.push(...renderConditions(results, groups, { burstS, draws, minWave }));
    else for (const r of results) L.push(...renderRun(r));
    if (unreadable.length) L.push("## Could not read", "", ...unreadable.map((u) => `- ${u.dir}: ${u.reason}`), "");
    out(L.join("\n") + "\n");
  }
  return unreadable.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.exitCode = runCli(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
}
