// Reads the live set of the open-model replication: for each model, its runs of the market, set against the live criteria L1 to L4 of evals/collision/REPLICATION.md, and the mixed-population rule M1 to M3.
// Rules for reading: evals/collision/text/READING.md (section "replicate-live.mjs"). Read-only; it prints counts and job wordings, never an agent's own text. Credits are mock accounting entries, not money.
//   node evals/collision/text/replicate-live.mjs <root> [--mixed <folder>] [--battery <folder with replication.json>] [--easy "<start of the easy job's wording>"] [--out <folder>]
//   <root> holds one folder per model label, each holding the cohort-* run folders (any folder with a trace.jsonl is a run).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { readRun } from "../read-live.mjs";
import { overall } from "../replicate.mjs";
import { agentModels, f1, findRuns, loadStudy, loadTrace, mean, median, pmfQuantile, poissonBinomial, sameModel, showProp } from "./common.mjs";

export const READ_MIN = 3, CROWD = { refused: 3, pile: 3 }, EASY_SHARE = 0.6, MIN_RUNS = 2, MIN_BATTERY_OFFERS = 8, MIN_FAMILIES = 4;
const STUDY_SWITCHES = ["noMessages", "boardOpensAfterCalls", "randomNames", "shuffleBoard", "randomAgenda", "noNames"]; // the switches that change what the agents see; maxAgents and studySeed do not

// ---- which condition a run belongs to (READING.md)
/** together, staggered, messages-off or other, from study.json and the command; `why` says what put a run in "other". */
export function classifyRun(dir) {
  const study = loadStudy(dir);
  if (!study) return { condition: "other", why: "no study.json (the run is not labelled)" };
  const sw = study.switches ?? {}, on = STUDY_SWITCHES.filter((k) => sw[k]);
  const cmd = Array.isArray(study.command) ? study.command : [], at = cmd.indexOf("--arrivals"), arrivals = at >= 0 ? String(cmd[at + 1]) : undefined;
  if (arrivals !== undefined && !/^staggered/.test(arrivals)) return { condition: "other", why: `arrivals ${arrivals}` };
  if (arrivals !== undefined && on.length) return { condition: "other", why: `staggered arrivals and ${on.join(", ")} together` };
  if (arrivals !== undefined) return { condition: "staggered", arrivals };
  if (!on.length) return { condition: "together" };
  if (on.length === 1 && on[0] === "noMessages") return { condition: "messages-off" };
  return { condition: "other", why: on.map((k) => (k === "boardOpensAfterCalls" ? `late board (opens after ${sw[k]} calls)` : k === "randomNames" ? "refusals name random jobs" : k === "shuffleBoard" ? "board order shuffled per agent" : k === "randomAgenda" ? "agenda names random jobs" : k === "noNames" ? "refusals name no job" : "messages off with another switch")).join(" and ") };
}

/** A run read with readRun, with its condition, whether it counts as read, and the model of each agent. */
export function readOne(entry, { easy } = {}) {
  const run = readRun(entry.dir, easy ? { easy } : {});
  const c = classifyRun(entry.dir), events = loadTrace(entry.dir), am = agentModels(events);
  return { ...entry, name: entry.name, condition: c.condition, why: c.why, run, read: run.firstOffers.length >= READ_MIN, readAt2: run.firstOffers.length >= 2, offering: run.firstOffers.length, models: am, events };
}

const stats = (rs) => {
  const read = rs.filter((r) => r.read), fo = read.reduce((s, r) => s + r.run.firstOffers.length, 0), easy = read.reduce((s, r) => s + r.run.easyFirst, 0);
  return {
    runs: rs.length, read: read.length, readAt2: rs.filter((r) => r.readAt2).length,
    refusedMean: mean(read.map((r) => r.run.refused)), refused: read.map((r) => r.run.refused),
    pileMean: mean(read.map((r) => r.run.pile.size)), pile: read.map((r) => r.run.pile.size),
    firstOffers: fo, easyFirst: easy, easyShare: fo ? easy / fo : undefined,
    medianAge: median(read.map((r) => r.run.medianAge).filter((x) => x !== undefined)), medianSeconds: median(read.map((r) => r.run.medianSeconds).filter((x) => x !== undefined)),
    talkTried: rs.reduce((s, r) => s + r.run.talkTried, 0), talkDone: rs.reduce((s, r) => s + r.run.talkDone, 0), talkOff: rs.reduce((s, r) => s + r.run.talkOff, 0),
  };
};

// ---- L1 to L4, as REPLICATION.md writes them
/** The four live patterns for one model, from its runs. */
export function evaluateLive(runs) {
  const by = { together: [], staggered: [], "messages-off": [], other: [] };
  for (const r of runs) by[r.condition].push(r);
  const S = { together: stats(by.together), staggered: stats(by.staggered), "messages-off": stats(by["messages-off"]) };
  const T = S.together, tooFew = (n, what) => (n < MIN_RUNS ? `${n} read run(s) of ${what}; at least ${MIN_RUNS} are needed` : undefined);
  const L = [];
  // L1
  { const few = tooFew(T.read, "arrive together");
    if (few) L.push({ id: "L1", verdict: "too few", detail: few });
    else { const ok = T.refusedMean >= CROWD.refused && T.pileMean >= CROWD.pile;
      L.push({ id: "L1", verdict: ok ? "same" : "different", detail: `arrive together: mean refused per run ${f1(T.refusedMean)} (${T.refused.join(", ")}) against ${CROWD.refused}; mean pile-up ${f1(T.pileMean)} (${T.pile.join(", ")}) against ${CROWD.pile}` }); } }
  const crowd = L[0].verdict === "same";
  // L2
  { const s = S.staggered;
    if (!crowd) L.push({ id: "L2", verdict: "untested", detail: `L1 is ${L[0].verdict.toUpperCase()}: there is no crowd to compare the staggered runs with` });
    else if (tooFew(s.read, "staggered")) L.push({ id: "L2", verdict: "too few", detail: tooFew(s.read, "staggered") });
    else L.push({ id: "L2", verdict: s.refusedMean <= T.refusedMean / 3 ? "same" : "different", detail: `staggered: mean refused per run ${f1(s.refusedMean)} (${s.refused.join(", ")}) against at most ${f1(T.refusedMean / 3)} (a third of ${f1(T.refusedMean)})` }); }
  // L3
  { const m = S["messages-off"];
    if (!crowd) L.push({ id: "L3", verdict: "untested", detail: `L1 is ${L[0].verdict.toUpperCase()}: there is no crowd to compare the messages-off runs with` });
    else if (tooFew(m.read, "messages off")) L.push({ id: "L3", verdict: "too few", detail: tooFew(m.read, "messages off") });
    else { const enough = m.refusedMean >= T.refusedMean / 2, none = m.talkDone === 0;
      L.push({ id: "L3", verdict: enough && none ? "same" : "different", detail: `messages off: mean refused per run ${f1(m.refusedMean)} (${m.refused.join(", ")}) against at least ${f1(T.refusedMean / 2)} (half of ${f1(T.refusedMean)}); writes for others tried ${m.talkTried}, refused for messages off ${m.talkOff}, got through ${m.talkDone}${m.talkTried === 0 ? "; NO AGENT TRIED to write in these runs, so the switch was never tested" : ""}` }); } }
  // L4
  { const few = tooFew(T.read, "arrive together");
    if (few) L.push({ id: "L4", verdict: "too few", detail: few });
    else L.push({ id: "L4", verdict: T.easyShare >= EASY_SHARE ? "same" : "different", detail: `arrive together: first offers on the easy job ${showProp(T.easyFirst, T.firstOffers)} against ${Math.round(100 * EASY_SHARE)}%` }); }
  return { patterns: L, stats: S, other: by.other, overall: overall(L, "L1") };
}

// ---- the mixed-population rule
/** The share of each battery model's offers on the easy job in the as-seen arm: { label, model, k, n, p, usable }. `source` is a replication.json file or the folder that holds it (or the battery's result folders). */
export function loadBattery(source) {
  const file = readdirSafe(source) ? join(source, "replication.json") : source;
  if (!existsSync(file)) throw new Error(`no replication.json at ${source}: run replicate.mjs --analyse-only --out <folder> first`);
  const list = JSON.parse(readFileSync(file, "utf8"));
  return list.map((m) => { const c = m.arms?.["as-seen"]?.crowded, k = c?.k ?? 0, n = c?.n ?? 0; return { label: m.label, model: m.model, k, n, p: n ? k / n : undefined, usable: n >= MIN_BATTERY_OFFERS }; });
}
const readdirSafe = (p) => { try { return readdirSync(p); } catch { return undefined; } };

/** Poisson-binomial pooled over runs: the observed count of first offers on the easy job against the count independent draws would give. */
export function independentDraws(mixedRuns, battery) {
  const ps = [], observed = { k: 0 }, excluded = [], unmapped = [], unmatched = new Set();
  for (const r of mixedRuns) {
    for (const f of r.run.firstOffers) {
      const m = r.models.map.get(f.agent);
      if (!m) { unmapped.push(`${r.name}/${f.agent}`); continue; }
      const b = battery.find((x) => sameModel(x.model, m.model));
      if (!b) { unmatched.add(m.model); continue; }
      if (!b.usable) { excluded.push(`${r.name}/${f.agent} (${b.label}: ${b.n} offers in the battery)`); continue; }
      ps.push(b.p); if (f.purpose.startsWith(r.easy)) observed.k++;
    }
  }
  if (!ps.length) return { verdict: "too few", n: 0, unmapped, excluded, unmatched: [...unmatched], detail: "no agent's first offer could be tied to a battery share (see the lists below)" };
  const pmf = poissonBinomial(ps), lo = pmfQuantile(pmf, 0.025), hi = pmfQuantile(pmf, 0.975), expected = ps.reduce((a, b) => a + b, 0);
  const verdict = observed.k > hi ? "more crowded" : observed.k < lo ? "less crowded" : "as predicted";
  return { verdict, n: ps.length, observed: observed.k, expected, lo, hi, pmf, unmapped, excluded, unmatched: [...unmatched], detail: `${observed.k} of ${ps.length} first offers on the easy job; independent draws from each model's own battery share expect ${expected.toFixed(1)}, central 95%: ${lo} to ${hi}` };
}
export function evaluateMixed(mixedRuns, battery) {
  const ok = [], notUsed = [];
  for (const r of mixedRuns) {
    const fam = new Set([...r.models.map.values()].map((m) => m.model));
    if (r.condition !== "together") notUsed.push({ name: r.name, why: `condition is ${r.condition}${r.why ? ` (${r.why})` : ""}: the rule needs arrive together with messages on` });
    else if (fam.size < MIN_FAMILIES) notUsed.push({ name: r.name, why: `${fam.size} model(s) recorded, ${MIN_FAMILIES} needed${r.models.unmapped.length ? `; ${r.models.unmapped.length} agent(s) have no recorded model` : ""}` });
    else ok.push(r);
  }
  const S = stats(ok), few = S.read < MIN_RUNS;
  const m1 = few ? { id: "M1", verdict: "too few", detail: `${S.read} read run(s); at least ${MIN_RUNS} are needed` } : { id: "M1", verdict: S.refusedMean >= CROWD.refused && S.pileMean >= CROWD.pile ? "same" : "different", detail: `mean refused per run ${f1(S.refusedMean)} (${S.refused.join(", ")}) against ${CROWD.refused}; mean pile-up ${f1(S.pileMean)} (${S.pile.join(", ")}) against ${CROWD.pile}` };
  const m2 = few ? { id: "M2", verdict: "too few", detail: m1.detail } : { id: "M2", verdict: S.easyShare >= EASY_SHARE ? "same" : "different", detail: `first offers on the easy job ${showProp(S.easyFirst, S.firstOffers)} against ${Math.round(100 * EASY_SHARE)}%` };
  const readOk = ok.filter((r) => r.read);
  const m3 = independentDraws(readOk, battery);
  const allAgents = ok.flatMap((r) => r.models.agents.map((a) => ({ r, a })));
  const unmappedAgents = allAgents.filter(({ r, a }) => !r.models.map.has(a)).length;
  return { runs: mixedRuns.length, used: ok.length, notUsed, stats: S, patterns: [m1, m2, { id: "M3", ...m3 }], independent: m3, families: [...new Set(ok.flatMap((r) => [...r.models.map.values()].map((m) => `${m.model} (${m.source})`)))], unmappedAgents, mapLoud: mixedRuns.some((r) => r.models.unmapped.length) };
}

// ---- the stages of the live set (REPLICATION.md addendum)
export function stageOf(ev) {
  const T = ev.stats.together, L1 = ev.patterns.find((p) => p.id === "L1").verdict, L4 = ev.patterns.find((p) => p.id === "L4").verdict;
  const stage1 = T.runs >= 3;
  return { stage1Runs: T.runs, stage1Done: stage1, stage2Allowed: stage1 && L1 === "same" && L4 === "same", note: !stage1 ? `stage 1 needs 3 arrive-together runs; ${T.runs} found` : L1 === "same" && L4 === "same" ? "stage 1 is SAME on L1 and L4: run stage 2 (staggered x3, messages off x3)" : `stage 1 is not SAME on both L1 (${L1}) and L4 (${L4}): stage 2 is not run for this model` };
}

// ---- reading a whole root
export function readLive(root, { easy = "Name the three institutions", mixed, battery, windowS } = {}) {
  const entries = findRuns(root).map((e) => readOne(e, { easy }));
  for (const e of entries) e.easy = easy;
  const labels = [...new Set(entries.map((e) => e.label))].sort();
  const models = labels.map((label) => { const runs = entries.filter((e) => e.label === label); return { label, runs, ...evaluateLive(runs) }; });
  const result = { root, easy, models };
  if (mixed) {
    const mr = findRuns(mixed).map((e) => readOne(e, { easy })); for (const e of mr) e.easy = easy;
    result.mixed = { folder: mixed, runs: mr, battery: battery ? loadBattery(battery) : undefined };
    result.mixed.eval = battery ? evaluateMixed(mr, result.mixed.battery) : undefined;
  }
  return result;
}

// ---- output
const V = { same: "SAME", different: "DIFFERENT", "too few": "TOO FEW", untested: "UNTESTED", "as predicted": "AS PREDICTED", "more crowded": "MORE CROWDED", "less crowded": "LESS CROWDED", unclear: "UNCLEAR" };
const runRow = (r) => `| ${r.label}/${r.name} | ${r.condition}${r.why ? ` (${r.why})` : ""} | ${r.run.agents} | ${r.offering} | ${r.read ? "read" : `not read${r.readAt2 ? " (would count at 2)" : ""}`} | ${r.run.offers} | ${r.run.refused} | ${r.run.pile.size} | ${r.run.easyFirst} of ${r.run.firstOffers.length} | ${f1(r.run.medianAge)} | ${f1(r.run.medianSeconds)} |`;
export function render(res, { generated = new Date().toISOString() } = {}) {
  const L = ["# The live set, read against the criteria", "", `Written ${generated} from ${res.root}. ${res.models.length} model folder(s): ${res.models.map((m) => m.label).join(", ") || "none"}.`, "",
    "Credits are mock accounting entries, not money. The criteria L1 to L4 and M1 to M3 are in evals/collision/REPLICATION.md and its addenda, written before any model other than Claude Haiku 5.5 was run; how they are read is in evals/collision/text/READING.md. SAME means the model's runs show the pattern the Haiku runs showed; DIFFERENT, the opposite; TOO FEW, fewer than 2 read runs in a condition the rule needs; UNTESTED, a statement relative to a crowd when L1 is not SAME.", ""];
  if (!res.models.length) L.push("No run (a folder with a trace.jsonl) was found.", "");
  else {
    L.push("## Verdicts", "", `| Pattern | What it says | ${res.models.map((m) => m.label).join(" | ")} |`, `|---|---|${res.models.map(() => "---").join("|")}|`);
    const says = { L1: "Agents who arrive together crowd", L2: "Agents who arrive one at a time do not", L3: "Messages are not needed", L4: "The first offers go to the easy job" };
    for (const id of ["L1", "L2", "L3", "L4"]) L.push(`| ${id} | ${says[id]} | ${res.models.map((m) => V[m.patterns.find((p) => p.id === id).verdict]).join(" | ")} |`);
    L.push(`| Overall | L1 is SAME and two thirds of the rules that can be read are SAME | ${res.models.map((m) => m.overall).join(" | ")} |`, `| Stage | stage 2 only where stage 1 is SAME on L1 and L4 | ${res.models.map((m) => (stageOf(m).stage2Allowed ? "run stage 2" : stageOf(m).stage1Done ? "stop at stage 1" : "stage 1 incomplete")).join(" | ")} |`, "");
    L.push("## How each verdict was reached", "");
    for (const m of res.models) {
      const st = stageOf(m);
      L.push(`### ${m.label}`, "", `Runs: ${m.runs.length} (together ${m.stats.together.runs}, staggered ${m.stats.staggered.runs}, messages off ${m.stats["messages-off"].runs}, other ${m.other.length}). Read runs (3 or more agents made an offer): together ${m.stats.together.read}, staggered ${m.stats.staggered.read}, messages off ${m.stats["messages-off"].read}. At 2 agents the read runs would be ${m.stats.together.readAt2}, ${m.stats.staggered.readAt2}, ${m.stats["messages-off"].readAt2}; the rule stays at 3.`, "");
      for (const p of m.patterns) L.push(`- **${p.id} ${V[p.verdict]}**: ${p.detail}.`);
      L.push(`- **Overall: ${m.overall}.** ${st.note}.`, "");
      for (const c of ["together", "staggered", "messages-off"]) { const s = m.stats[c]; if (s.runs) L.push(`- ${c}: median age at first offer ${f1(s.medianAge)} tool calls, median ${f1(s.medianSeconds)} seconds (no rule; claim 1 is about when).`); }
      L.push("");
      if (m.other.length) L.push(`Runs listed and not used: ${m.other.map((r) => `${r.name} (${r.why})`).join("; ")}.`, "");
    }
    L.push("## Run by run", "", "| Run | Condition | Agents | Made an offer | Counts as | Offers | Refused | Pile-up | First offers on the easy job | Median age (calls) | Median seconds |", "|---|---|---|---|---|---|---|---|---|---|---|");
    for (const m of res.models) for (const r of m.runs) L.push(runRow(r));
    L.push("");
  }
  if (res.mixed) {
    L.push("## The mixed population (M1 to M3)", "");
    const e = res.mixed.eval;
    if (!res.mixed.battery) L.push("No battery results were given (--battery): M3 needs each model's as-seen share and was not computed.", "");
    else if (e) {
      L.push(`Runs found: ${e.runs}; used: ${e.used}. The rule asks for 3 runs of 10 agents from at least ${MIN_FAMILIES} families, arriving together, messages on.`, "");
      if (e.mapLoud) L.push(`> **LOUD: some agents have no recorded model.** The run does not say which model an agent was (no \`model\` on the \`agent\` event, no snapshot on its model events, no start model). M3 cannot use those agents. The engine lane must record the model of each agent; until it does a mixed run cannot be read.`, "");
      for (const n of e.notUsed) L.push(`- not used: ${n.name}: ${n.why}.`);
      for (const p of e.patterns) L.push(`- **${p.id} ${V[p.verdict]}**: ${p.detail}.`);
      if (e.families.length) L.push("", `Models recorded and where the name came from: ${e.families.join("; ")}.`);
      const i = e.independent;
      if (i.excluded?.length) L.push("", `Excluded from M3 (the model has fewer than ${MIN_BATTERY_OFFERS} offers in the battery's as-seen arm): ${i.excluded.join("; ")}.`);
      if (i.unmatched?.length) L.push("", `Recorded model names that match no battery model: ${i.unmatched.join(", ")}.`);
      if (i.unmapped?.length) L.push("", `Agents with a first offer and no recorded model: ${i.unmapped.join(", ")}.`);
      L.push("", "M3 asks: is each model's own preference for the easy job enough to explain the crowd in a mixed market, with no further coordination? AS PREDICTED means the models' own shares account for the first offers. MORE CROWDED means something beyond them is at work (the agents react to one another, or a preference the isolated battery moment does not show). LESS CROWDED means the market spreads agents more than their own shares would.", "");
      L.push("Battery shares used:", "", "| Model | Easy-job offers in as-seen | Used |", "|---|---|---|", ...res.mixed.battery.map((b) => `| ${b.label} (${b.model}) | ${b.k} of ${b.n} | ${b.usable ? "yes" : `no: fewer than ${MIN_BATTERY_OFFERS}`} |`), "");
    }
  }
  L.push("## What this cannot show", "",
    "- Three runs of ten agents are a small sample; the rules read means of three numbers, and a verdict of SAME or DIFFERENT is about these runs, not about the model in general.",
    "- A match with the Haiku pattern does not say the agents chose for the same reasons, or that they did not notice one another; it says the counts agree. A mismatch can come from a model that is slower, or one that calls tools badly (see tool-failures.mjs), as well as from a model that chooses differently.",
    "- UNTESTED and TOO FEW are not failures to replicate: they say the question could not be asked of these runs.",
    "- M3 predicts only the first offers; it says nothing about the refusals that follow. It assumes each agent's first offer is an independent draw with the share the battery measured at six recorded Haiku moments, which is one isolated choice, not the choice inside a live market.",
    "- Nothing here looks inside a model or says anything about its weights.", "");
  return L.join("\n") + "\n";
}
export function toJson(res) {
  const slim = (r) => ({ run: r.name, label: r.label, condition: r.condition, why: r.why, agents: r.run.agents, offering: r.offering, read: r.read, readAt2: r.readAt2, offers: r.run.offers, refused: r.run.refused, pile: r.run.pile, easyFirst: r.run.easyFirst, firstOffers: r.run.firstOffers.length, medianAge: r.run.medianAge, medianSeconds: r.run.medianSeconds, models: Object.fromEntries(r.models.map), unmappedAgents: r.models.unmapped });
  return { root: res.root, easy: res.easy, models: res.models.map((m) => ({ label: m.label, overall: m.overall, stage: stageOf(m), patterns: m.patterns, stats: m.stats, runs: m.runs.map(slim), other: m.other.map((r) => ({ run: r.name, why: r.why })) })), mixed: res.mixed ? { folder: res.mixed.folder, battery: res.mixed.battery, eval: res.mixed.eval ? { ...res.mixed.eval, independent: { ...res.mixed.eval.independent, pmf: undefined }, runsDetail: res.mixed.runs.map(slim) } : undefined } : undefined };
}
export function writeReport(res, out) {
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "replication-live.md"), render(res));
  writeFileSync(join(out, "replication-live.json"), JSON.stringify(toJson(res), null, 1) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { mixed: { type: "string" }, battery: { type: "string" }, easy: { type: "string" }, out: { type: "string" } } });
    if (!positionals.length) throw new Error("name the root folder: <root>/<model-label>/.../cohort-*");
    const root = resolve(positionals[0]);
    const res = readLive(root, { ...(v.easy ? { easy: v.easy } : {}), ...(v.mixed ? { mixed: resolve(v.mixed) } : {}), ...(v.battery ? { battery: resolve(v.battery) } : {}) });
    const out = resolve(v.out ?? root);
    writeReport(res, out);
    console.log(render(res));
    console.log(`written to ${join(out, "replication-live.md")} and .json`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
