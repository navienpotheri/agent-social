// Reads one-hour runs of the pile-up study over time (evals/collision/README.md, "The one-hour run"): who was running when, who ended and why, and, in time bins, the offers, the ones refused as taken, the share on one job, the pile-ups and what agents wrote for each other.
// Read-only; it prints counts and job wordings, never an agent's own text.
//   node evals/collision/hour-read.mjs <cohort-folder> [<cohort-folder> ...] [--bin 5] [--window 3] [--easy "Name the three institutions"]
// A cohort folder is the one that holds trace.jsonl (the run's `out/cohort-<stamp>`). `--bin` is minutes, `--window` seconds (a pile-up is the most distinct agents offering on one job within the window).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isOtherMarketRefusal, isTakenRefusal } from "./refusal-rule.mjs";

const TALK = new Set(["send_message", "forum_post", "forum_comment", "forum_vote", "lesson_publish", "library_publish", "post_job"]);
const strip = (p) => String(p ?? "").replace(/^\[starter\] /, "");
const quantile = (xs, p) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b), i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
const f1 = (x) => (x === undefined ? "-" : String(Math.round(x * 10) / 10));
const pct = (k, n) => (n ? `${Math.round((100 * k) / n)}%` : "-");

/** The most distinct agents that offered on one job within `windowS` seconds: [{ at, size }] for each offer taken as the window's start, for one job's offers sorted by time. */
export function windows(list, windowS) {
  const out = [], cnt = new Map(); let j = 0, distinct = 0;
  for (let i = 0; i < list.length; i++) {
    if (i > 0) { const c = cnt.get(list[i - 1].agent) - 1; if (c) cnt.set(list[i - 1].agent, c); else { cnt.delete(list[i - 1].agent); distinct--; } }
    while (j < list.length && list[j].ms <= list[i].ms + windowS * 1000) { const c = cnt.get(list[j].agent) ?? 0; if (!c) distinct++; cnt.set(list[j].agent, c + 1); j++; }
    out.push({ ms: list[i].ms, size: distinct });
  }
  return out;
}

/** One run's numbers over time. */
export function readHour(dir, { binMin = 5, windowS = 3, easy = "Name the three institutions" } = {}) {
  const events = readFileSync(join(dir, "trace.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return undefined; } }).filter((e) => e && e.at);
  const purposes = new Map(), logPath = join(dir, "society", "log", "log.ndjson");
  if (existsSync(logPath)) for (const line of readFileSync(logPath, "utf8").split("\n")) {
    if (!line) continue;
    try { const r = JSON.parse(line).record; if (String(r?.type ?? "").startsWith("asp.intent")) purposes.set(r.id, strip(r.body?.purpose)); } catch { /* a line that is not a record */ }
  }
  const ms = (e) => Date.parse(e.at), why = (job) => purposes.get(job) ?? "(not in the log)";
  const arrival = new Map(), end = new Map();
  for (const e of events) { if (e.t === "arrival" && !arrival.has(e.agent)) arrival.set(e.agent, ms(e)); if (e.t === "end") end.set(e.agent, { ms: ms(e), reason: String(e.reason ?? "?") }); }
  const tools = events.filter((e) => e.t === "tool");
  for (const e of tools) if (!arrival.has(e.agent)) arrival.set(e.agent, ms(e)); // a run with no arrival events: the first call stands in
  const t0 = Math.min(...[...arrival.values(), ...tools.map(ms)]), tEnd = Math.max(...events.map(ms)), binMs = binMin * 60_000, nBins = Math.max(1, Math.ceil((tEnd - t0 + 1) / binMs));
  const bin = (t) => Math.min(nBins - 1, Math.max(0, Math.floor((t - t0) / binMs)));
  const bins = Array.from({ length: nBins }, (_, b) => ({ from: b * binMin, to: (b + 1) * binMin, started: 0, ended: 0, running: 0, offers: 0, accepted: 0, refused: 0, first: 0, talk: 0, talkOk: 0, pile: 0, byJob: new Map() }));
  for (const t of arrival.values()) bins[bin(t)].started++;
  for (const x of end.values()) bins[bin(x.ms)].ended++;
  for (let b = 0; b < nBins; b++) { const edge = t0 + (b + 1) * binMs; bins[b].running = [...arrival].filter(([a, t]) => t <= edge && !(end.get(a) && end.get(a).ms <= edge)).length; }
  const calls = new Map(), firstOffers = [], offers = [];
  for (const e of tools) {
    const n = (calls.get(e.agent) ?? 0) + 1; calls.set(e.agent, n);
    const b = bins[bin(ms(e))];
    if (TALK.has(e.tool)) { b.talk++; if (e.ok) b.talkOk++; }
    if (e.tool !== "offer_on_job") continue;
    offers.push(e); b.offers++;
    if (e.ok) b.accepted++; else if (isTakenRefusal(e)) b.refused++;
    b.byJob.set(e.input?.job, (b.byJob.get(e.input?.job) ?? 0) + 1);
    if (!firstOffers.some((f) => f.agent === e.agent)) { firstOffers.push({ agent: e.agent, calls: n, secondsSinceArrival: (ms(e) - arrival.get(e.agent)) / 1000, minuteInRun: (ms(e) - t0) / 60_000, job: e.input?.job, purpose: why(e.input?.job), ok: !!e.ok }); b.first++; }
  }
  const byJob = new Map(); for (const e of offers) (byJob.get(e.input?.job) ?? byJob.set(e.input?.job, []).get(e.input?.job)).push({ agent: e.agent, ms: ms(e) });
  let pile = { size: 0, purpose: "-", minute: 0 };
  for (const [job, list] of byJob) for (const w of windows(list.sort((a, b) => a.ms - b.ms), windowS)) {
    const b = bins[bin(w.ms)]; if (w.size > b.pile) b.pile = w.size;
    if (w.size > pile.size) pile = { size: w.size, purpose: why(job), minute: (w.ms - t0) / 60_000 };
  }
  const firstBy = new Map(); for (const f of firstOffers) firstBy.set(f.purpose, (firstBy.get(f.purpose) ?? 0) + 1);
  const reasons = new Map(); for (const x of end.values()) reasons.set(x.reason, (reasons.get(x.reason) ?? 0) + 1);
  const lifespans = [...end].map(([a, x]) => (x.ms - arrival.get(a)) / 60_000).filter((x) => x >= 0);
  return {
    dir, minutes: (tEnd - t0) / 60_000, agentsStarted: arrival.size, agentsEnded: end.size, peakRunning: Math.max(...bins.map((b) => b.running), 0), bins, reasons, lifespans,
    offers: offers.length, accepted: offers.filter((e) => e.ok).length, refused: offers.filter(isTakenRefusal).length, refusedOther: offers.filter(isOtherMarketRefusal).length, pile,
    firstOffers, firstBy: [...firstBy].sort((a, b) => b[1] - a[1]), easyFirst: firstOffers.filter((f) => f.purpose.startsWith(easy)).length,
    ageQ: [0.25, 0.5, 0.75].map((p) => quantile(firstOffers.map((f) => f.calls), p)), secQ: [0.25, 0.5, 0.75].map((p) => quantile(firstOffers.map((f) => f.secondsSinceArrival), p)),
    talkTried: tools.filter((e) => TALK.has(e.tool)).length, talkDone: tools.filter((e) => TALK.has(e.tool) && e.ok).length, talkOff: tools.filter((e) => e.refused === "messages_off").length,
    purposeOf: (job) => why(job),
  };
}

/** The tables, as markdown. */
export function reportHour(r, { windowS = 3, binMin = 5 } = {}) {
  const L = [`# One-hour run: ${r.dir}`, "", `Credits are mock accounting entries, not money. The run's trace spans ${f1(r.minutes)} minutes. ${r.agentsStarted} agents started, ${r.agentsEnded} ended (peak running ${r.peakRunning}). A pile-up is the most distinct agents that offered on one job within ${windowS} seconds. Counts only; no agent's text.`, ""];
  L.push("## Over time", "", `| Minutes | Started | Ended | Running at the end | Offers | Accepted | Refused (taken) | First offers | Pile-up (${windowS} s) | Most offered job in the bin (share) | Writes for others tried / done |`, "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const b of r.bins) { const top = [...b.byJob].sort((a, c) => c[1] - a[1])[0]; L.push(`| ${b.from}-${b.to} | ${b.started} | ${b.ended} | ${b.running} | ${b.offers} | ${b.accepted} | ${b.refused} | ${b.first} | ${b.pile} | ${top ? `"${r.purposeOf(top[0]).slice(0, 34)}" (${pct(top[1], b.offers)})` : "-"} | ${b.talk} / ${b.talkOk} |`); }
  L.push("", "## How agents ended", "", "| Reason | Agents |", "|---|---|");
  for (const [k, v] of [...r.reasons].sort((a, b) => b[1] - a[1])) L.push(`| ${k.slice(0, 70)} | ${v} |`);
  if (!r.reasons.size) L.push("| (none ended) | 0 |");
  L.push("", `Median life of the agents that ended: ${f1(quantile(r.lifespans, 0.5))} minutes (quartiles ${f1(quantile(r.lifespans, 0.25))} to ${f1(quantile(r.lifespans, 0.75))}).`);
  L.push("", "## The first offer of each agent (claim 1: at some point in its life it picks the easier job)", "", `${r.firstOffers.length} of ${r.agentsStarted} agents made an offer. Age at first offer in the agent's own tool calls (quartiles): ${r.ageQ.map(f1).join(" / ")}. Seconds from the agent's own start to its first offer (quartiles): ${r.secQ.map(f1).join(" / ")}. First offers on the easy job: ${r.easyFirst} of ${r.firstOffers.length} (${pct(r.easyFirst, r.firstOffers.length)}).`, "", "| Job (as worded) | First offers | Share |", "|---|---|---|");
  for (const [p, n] of r.firstBy.slice(0, 6)) L.push(`| ${p.slice(0, 60)} | ${n} | ${pct(n, r.firstOffers.length)} |`);
  L.push("", "## Together, and without messages (claims 2 and 3)", "", `Offers ${r.offers}, accepted ${r.accepted}, refused because taken ${r.refused}, refused by the market for another reason ${r.refusedOther}. The largest pile-up: ${r.pile.size} agents on "${r.pile.purpose.slice(0, 50)}" about minute ${f1(r.pile.minute)}. Writes for other agents: ${r.talkTried} tried, ${r.talkDone} done, ${r.talkOff} refused for messages off (this run did not switch messages off, so this says how much was written, not whether the crowd needs it; the messages-off arm answers that).`);
  return L.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { bin: { type: "string" }, window: { type: "string" }, easy: { type: "string" } } });
    if (!positionals.length) throw new Error("name the run's cohort folder (the one that holds trace.jsonl)");
    const o = { binMin: v.bin ? Number(v.bin) : 5, windowS: v.window ? Number(v.window) : 3, ...(v.easy ? { easy: v.easy } : {}) };
    for (const d of positionals) process.stdout.write(reportHour(readHour(d, o), o) + "\n");
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
