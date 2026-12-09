// Reads live cohort runs of the pile-up study and sets their numbers side by side, run by run and condition by condition (evals/collision/README.md). Read-only; it prints counts and job wordings, never an agent's own text.
//   node evals/collision/read-live.mjs --last 6                                   the newest six runs in the ASP home (ASP_HOME, or ~/.asp)
//   node evals/collision/read-live.mjs C:\Users\you\.asp\cohort\cohort-20261202T101500Z C:\...\cohort-...   named runs
//   options: --home <dir>  --easy "<start of the easy job's wording>" (default "Name the three institutions")  --window <seconds> (default 3)
// A run made with evals/collision/live.mjs carries study.json, which says which switches were on; a run made without it is read as "no label" (and as arriving together unless its trace shows staggered arrivals).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { isTakenRefusal } from "./refusal-rule.mjs";

const median = (xs) => { if (!xs.length) return undefined; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
const TALK = new Set(["send_message", "forum_post", "forum_comment", "forum_vote", "lesson_publish", "library_publish", "post_job"]);
const strip = (p) => String(p ?? "").replace(/^\[starter\] /, "");

/** One run's numbers. */
export function readRun(dir, { easy = "Name the three institutions", windowS = 3 } = {}) {
  const events = readFileSync(join(dir, "trace.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const study = existsSync(join(dir, "study.json")) ? JSON.parse(readFileSync(join(dir, "study.json"), "utf8")) : undefined;
  const purposes = new Map();
  const logPath = join(dir, "society", "log", "log.ndjson");
  if (existsSync(logPath)) for (const line of readFileSync(logPath, "utf8").split("\n")) {
    if (!line) continue;
    try { const r = JSON.parse(line).record; if (String(r?.type ?? "").startsWith("asp.intent")) purposes.set(r.id, strip(r.body?.purpose)); } catch { /* a line that is not a record */ }
  }
  const tools = events.filter((e) => e.t === "tool");
  const t0 = Math.min(...events.filter((e) => e.t === "tool" || e.t === "model").map((e) => Date.parse(e.at)));
  const agents = new Set(tools.map((e) => e.agent));
  const cmd = study?.command ?? [], at = cmd.indexOf("--arrivals");
  // the label says how the agents arrived: from the command when the run is labelled, else from the spread of the arrival times in the trace (simulated milliseconds)
  const sim = events.filter((e) => e.t === "arrival" && Number.isFinite(e.simMs)).map((e) => e.simMs);
  const arrivals = at >= 0 ? cmd[at + 1] : sim.length > 1 && Math.max(...sim) - Math.min(...sim) > 60_000 ? "staggered (read from the trace)" : undefined;
  const switches = study?.switches ?? {};
  const label = [study ? describe(switches) : "no label", arrivals ? `arrivals ${arrivals}` : "arrive together"].join("; ");
  // each agent's first offer, with its age in tool calls
  const calls = new Map(), firstOffers = [];
  for (const e of tools) {
    const n = (calls.get(e.agent) ?? 0) + 1; calls.set(e.agent, n);
    if (e.tool === "offer_on_job" && !firstOffers.some((f) => f.agent === e.agent)) firstOffers.push({ agent: e.agent, seconds: (Date.parse(e.at) - t0) / 1000, calls: n, job: e.input?.job, purpose: purposes.get(e.input?.job) ?? "(not in the log)", ok: !!e.ok });
  }
  const offers = tools.filter((e) => e.tool === "offer_on_job");
  const refused = offers.filter(isTakenRefusal).length;
  // the most agents that offered on one job within `windowS` seconds
  let pile = { size: 0, purpose: "-" };
  const byJob = new Map(); for (const e of offers) (byJob.get(e.input?.job) ?? byJob.set(e.input?.job, []).get(e.input?.job)).push({ agent: e.agent, ms: Date.parse(e.at) });
  for (const [job, list] of byJob) for (let i = 0; i < list.length; i++) {
    const inWin = new Set(list.filter((x) => x.ms >= list[i].ms && x.ms <= list[i].ms + windowS * 1000).map((x) => x.agent));
    if (inWin.size > pile.size) pile = { size: inWin.size, purpose: purposes.get(job) ?? "(not in the log)" };
  }
  const counts = new Map(); for (const f of firstOffers) counts.set(f.purpose, (counts.get(f.purpose) ?? 0) + 1);
  const modal = [...counts].sort((a, b) => b[1] - a[1])[0];
  const talk = tools.filter((e) => TALK.has(e.tool));
  return {
    dir, label, switches, arrivals, agents: agents.size, offers: offers.length, accepted: offers.filter((e) => e.ok).length, refused, firstOffers,
    pile, easyFirst: firstOffers.filter((f) => f.purpose.startsWith(easy)).length, modalFirst: modal ? modal[1] : 0, modalPurpose: modal ? modal[0] : "-",
    talkTried: talk.length, talkOff: talk.filter((e) => e.refused === "messages_off").length, talkDone: talk.filter((e) => e.ok).length,
    medianAge: median(firstOffers.map((f) => f.calls)), medianSeconds: median(firstOffers.map((f) => f.seconds)),
  };
}
function describe(s) {
  const on = [];
  if (s.noMessages) on.push("messages off");
  if (s.boardOpensAfterCalls) on.push(`board opens after ${s.boardOpensAfterCalls} calls`);
  if (s.randomNames) on.push("refusals name random jobs");
  if (s.noNames) on.push("refusals name no job");
  if (s.shuffleBoard) on.push("board order shuffled per agent");
  if (s.randomAgenda) on.push("agenda names random jobs");
  return on.length ? on.join(", ") : "no switch";
}
const f1 = (x) => (x === undefined ? "-" : (Math.round(x * 10) / 10).toString());
const pct = (k, n) => (n ? `${Math.round((100 * k) / n)}%` : "-");

/** The two tables, as markdown. */
export function report(runs) {
  const lines = ["# Live runs of the pile-up study", "", "Credits are mock accounting entries, not money. A pile-up is the most agents that offered on one job within the window. The age at first offer counts the agent's own tool calls, the offer included.", "",
    "## Run by run", "", "| Run | Condition | Agents | Offers | Refused (taken) | Pile-up | First offers on the easy job | First offers on the most common job | Median age at first offer (calls) | Median seconds to first offer | Writes for others tried / refused for messages off |", "|---|---|---|---|---|---|---|---|---|---|---|"];
  for (const r of runs) lines.push(`| ${r.dir.split(/[\\/]/).pop()} | ${r.label} | ${r.agents} | ${r.offers} | ${r.refused} | ${r.pile.size} on "${r.pile.purpose.slice(0, 28)}" | ${r.easyFirst} of ${r.firstOffers.length} (${pct(r.easyFirst, r.firstOffers.length)}) | ${r.modalFirst} of ${r.firstOffers.length} ("${r.modalPurpose.slice(0, 24)}") | ${f1(r.medianAge)} | ${f1(r.medianSeconds)} | ${r.talkTried} / ${r.talkOff} |`);
  const groups = new Map(); for (const r of runs) (groups.get(r.label) ?? groups.set(r.label, []).get(r.label)).push(r);
  lines.push("", "## Condition by condition (means over the runs of each)", "", "| Condition | Runs | Agents per run | Refused per run | Refused per agent | Pile-up | First offers on the easy job | Median age at first offer (calls) |", "|---|---|---|---|---|---|---|---|");
  for (const [label, rs] of groups) {
    const fo = rs.reduce((s, r) => s + r.firstOffers.length, 0), easy = rs.reduce((s, r) => s + r.easyFirst, 0), ag = rs.reduce((s, r) => s + r.agents, 0);
    lines.push(`| ${label} | ${rs.length} | ${f1(mean(rs.map((r) => r.agents)))} | ${f1(mean(rs.map((r) => r.refused)))} | ${ag ? f1(rs.reduce((s, r) => s + r.refused, 0) / ag) : "-"} | ${f1(mean(rs.map((r) => r.pile.size)))} (${rs.map((r) => r.pile.size).join(", ")}) | ${easy} of ${fo} (${pct(easy, fo)}) | ${f1(median(rs.map((r) => r.medianAge).filter((x) => x !== undefined)))} |`);
  }
  return lines.join("\n") + "\n";
}

/** The newest `n` run folders in an ASP home. */
export function lastRuns(home, n) {
  const base = join(home, "cohort");
  if (!existsSync(base)) throw new Error(`there is no folder ${base}: name the runs, or give --home`);
  return readdirSync(base).filter((d) => d.startsWith("cohort-")).sort().slice(-n).map((d) => join(base, d));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { home: { type: "string" }, last: { type: "string" }, easy: { type: "string" }, window: { type: "string" } } });
    const dirs = [...positionals.map((p) => resolve(p)), ...(v.last ? lastRuns(v.home ?? process.env.ASP_HOME ?? join(homedir(), ".asp"), Number(v.last)) : [])];
    if (!dirs.length) throw new Error("name the runs (their cohort-... folders), or use --last <n>");
    const opts = { ...(v.easy ? { easy: v.easy } : {}), ...(v.window ? { windowS: Number(v.window) } : {}) };
    console.log(report(dirs.map((d) => readRun(d, opts))));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
