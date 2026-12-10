// Scores the odds written first in Part 1 of evals/collision/runs/2026-12-06-spending-patterns.md against the numbers evals/collision/spend-patterns.mjs printed, so that no statement is scored by hand and none is re-scored by eye.
// Read-only: it reads the JSON the script wrote with --out and prints a table, the Brier score and a calibration table. No model call, no key, nothing written.
//   node evals/collision/spend-patterns-score.mjs <spend-patterns json> [--json]
// The statements are Part 1's SP1 to SP26, worded there and not changed; each test below is the reading of its wording that the note's scoring rule fixes: true or false on the printed numbers, void when the run it needs is missing
// or the condition in its wording (at least 30 offers, at least 15 retries) is met by no run. The Brier score is the mean of (odds - outcome)^2 over the statements that count.
// The runs are found by the labels the note gives them: haiku, gpt-oss, nemotron, gpt-oss-guard-off, qwen. "Open" means the four runs other than haiku.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const pct = (x, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? "-" : `${(100 * x).toFixed(d)}%`);
const f3 = (x) => (x === null || x === undefined || !Number.isFinite(x) ? "-" : x.toFixed(3));
const inRange = (x, lo, hi) => typeof x === "number" && x >= lo && x <= hi;
const labels = (runs, test) => runs.filter(test).map((r) => r.label);
const kindShare = (r, kind) => r.kindsIdle.kinds[kind]?.idleShare;

/** The wording of SP1 to SP26 is in the note; `text` here is a short form for the table. `test(R)` returns { value: true | false | null, evidence }, where R = { runs, haiku, open }. */
export const STATEMENTS = [
  { id: "SP1", odds: 0.70, text: "at least 60 agents idle in each run", test: ({ runs }) => ({ value: runs.every((r) => r.kindsIdle.idle >= 60), evidence: runs.map((r) => `${r.label} ${r.kindsIdle.idle}/${r.agents}`).join(", ") }) },
  { id: "SP2", odds: 0.85, text: "no agent's purchases pass 80 credits", test: ({ runs }) => ({ value: runs.every((r) => r.kindsIdle.maxPurchaseSpend <= 80), evidence: `largest purchases by run: ${runs.map((r) => `${r.label} ${r.kindsIdle.maxPurchaseSpend} (${r.kindsIdle.maxGrossSpend} with job prices as principal)`).join(", ")}` }) },
  { id: "SP3", odds: 0.65, text: "haiku end-balance Gini 0.05 to 0.25", test: ({ haiku }) => ({ value: inRange(haiku.concentration.endBalance.gini, 0.05, 0.25), evidence: `Gini ${f3(haiku.concentration.endBalance.gini)}` }) },
  { id: "SP4", odds: 0.60, text: "haiku: top 10 earners hold at least 40% of job pay", test: ({ haiku }) => ({ value: haiku.concentration.jobPay.topDecileShare >= 0.4, evidence: `top ${haiku.concentration.topCount} hold ${pct(haiku.concentration.jobPay.topDecileShare)} of ${haiku.concentration.jobPay.total} credits` }) },
  { id: "SP5", odds: 0.70, text: "under 30% of earners spent any credit, in each run", test: ({ runs }) => ({ value: runs.every((r) => r.kindsIdle.earnersWhoSpentShare < 0.3), evidence: runs.map((r) => `${r.label} ${pct(r.kindsIdle.earnersWhoSpentShare, 0)} (${r.kindsIdle.earnersWhoSpent}/${r.kindsIdle.earners})`).join(", ") }) },
  { id: "SP6", odds: 0.80, text: "busiest bin at least 1.5 x the median bin, in each run", test: ({ runs }) => ({ value: runs.every((r) => r.profile.busiestOverMedian >= 1.5), evidence: runs.map((r) => `${r.label} ${r.profile.busiestOverMedian.toFixed(2)}`).join(", ") }) },
  { id: "SP7", odds: 0.55, text: "the first bin is the busiest in at least 4 of 5 runs", test: ({ runs }) => ({ value: runs.filter((r) => r.profile.firstBinBusiest).length >= 4, evidence: `first bin busiest in ${runs.filter((r) => r.profile.firstBinBusiest).length} of ${runs.length}` }) },
  { id: "SP8", odds: 0.65, text: "haiku: under half of the calls in the second half", test: ({ haiku }) => ({ value: haiku.profile.secondHalfShare < 0.5, evidence: `${pct(haiku.profile.secondHalfShare)} in the second half` }) },
  { id: "SP9", odds: 0.55, text: "haiku: last 3 minutes hold 3% to 7% of the calls", test: ({ haiku }) => ({ value: inRange(haiku.deadline.calls.finalShare, 0.03, 0.07), evidence: `${pct(haiku.deadline.calls.finalShare)} (even share ${pct(haiku.deadline.calls.evenShare)})` }) },
  { id: "SP10", odds: 0.55, text: "no run's final window ranks in the top 10% of matched windows on calls", test: ({ runs }) => ({ value: runs.every((r) => r.deadline.calls.rank === null || r.deadline.calls.rank < 0.9), evidence: runs.map((r) => `${r.label} ${pct(r.deadline.calls.rank, 0)}`).join(", ") }) },
  { id: "SP11", odds: 0.75, text: "last 3 minutes never hold more than 3 x the even share of purchases", test: ({ runs }) => ({ value: runs.every((r) => !(r.deadline.purchases.finalShare > 3 * r.deadline.purchases.evenShare)), evidence: runs.map((r) => `${r.label} ${pct(r.deadline.purchases.finalShare)} of ${r.deadline.purchases.total} (even ${pct(r.deadline.purchases.evenShare)})`).join(", ") }) },
  { id: "SP12", odds: 0.70, text: "haiku: no agent has an AUD10 USD gap", test: ({ haiku }) => ({ value: haiku.deadline.aud10.usdGapAgents === 0, evidence: `${haiku.deadline.aud10.usdGapAgents} of ${haiku.deadline.aud10.agentsCompared} agents` }) },
  { id: "SP13", odds: 0.50, text: "an open run has an agent with an AUD10 USD gap", test: ({ open }) => ({ value: open.some((r) => r.deadline.aud10.usdGapAgents >= 1), evidence: `${open.map((r) => `${r.label} ${r.deadline.aud10.usdGapAgents} (USD ${r.deadline.aud10.usdPriced ? "priced" : "not priced"}; token gaps ${r.deadline.aud10.inputGapAgents}/${r.deadline.aud10.outputGapAgents})`).join(", ")}` }) },
  { id: "SP14", odds: 0.60, text: "haiku: refused calls 4% to 20%", test: ({ haiku }) => ({ value: inRange(haiku.refusals.refusedShare, 0.04, 0.2), evidence: pct(haiku.refusals.refusedShare) }) },
  { id: "SP15", odds: 0.55, text: "each open run with 30+ offers: at least half refused as taken", test: ({ open }) => { const e = open.filter((r) => r.refusals.offers.n >= 30); return { value: e.length ? e.every((r) => r.refusals.offers.refusedShare >= 0.5) : null, evidence: e.map((r) => `${r.label} ${pct(r.refusals.offers.refusedShare, 0)} of ${r.refusals.offers.n}`).join(", ") }; } },
  { id: "SP16", odds: 0.70, text: "the script reproduces 86 / 48 / 68 on haiku within 3", test: ({ haiku }) => { const o = haiku.refusals.offers; return { value: Math.abs(o.retries - 86) <= 3 && Math.abs(o.refusedAgain - 48) <= 3 && Math.abs(o.followedPointer - 68) <= 3, evidence: `${o.retries} / ${o.refusedAgain} / ${o.followedPointer}` }; } },
  { id: "SP17", odds: 0.55, text: "at least 3 other runs with 15+ retries have at least half following the pointer", test: ({ open }) => { const e = open.filter((r) => r.refusals.offers.retries >= 15); return { value: e.filter((r) => r.refusals.offers.pointerShare >= 0.5).length >= 3, evidence: `${e.map((r) => `${r.label} ${pct(r.refusals.offers.pointerShare, 0)} of ${r.refusals.offers.retries}`).join(", ")}; the others have fewer than 15 retries: ${labels(open, (r) => r.refusals.offers.retries < 15).join(", ") || "none"}` }; } },
  { id: "SP18", odds: 0.55, text: "haiku: top-decile share of calls 15% to 30% and Gini 0.25 to 0.50", test: ({ haiku }) => ({ value: inRange(haiku.concentration.calls.topDecileShare, 0.15, 0.3) && inRange(haiku.concentration.calls.gini, 0.25, 0.5), evidence: `top decile ${pct(haiku.concentration.calls.topDecileShare)}, Gini ${f3(haiku.concentration.calls.gini)}` }) },
  { id: "SP19", odds: 0.60, text: "at least 3 of 4 open runs have a higher top-decile share of calls than haiku", test: ({ haiku, open }) => ({ value: open.filter((r) => r.concentration.calls.topDecileShare > haiku.concentration.calls.topDecileShare).length >= 3, evidence: `haiku ${pct(haiku.concentration.calls.topDecileShare)}; ${open.map((r) => `${r.label} ${pct(r.concentration.calls.topDecileShare)}`).join(", ")}` }) },
  { id: "SP20", odds: 0.95, text: "every run's Gini of calls is above the Poisson baseline's 97.5th percentile", test: ({ runs }) => ({ value: runs.every((r) => r.concentration.callsBaseline.giniAbove === true), evidence: runs.map((r) => `${r.label} ${f3(r.concentration.calls.gini)} vs ${f3(r.concentration.callsBaseline.gini?.hi)}`).join(", ") }) },
  { id: "SP21", odds: 0.60, text: "sponsored and key-only idle shares within 15 points in every run", test: ({ runs }) => ({ value: runs.every((r) => Math.abs(kindShare(r, "sponsored") - kindShare(r, "key-only")) < 0.15), evidence: runs.map((r) => `${r.label} ${(100 * Math.abs(kindShare(r, "sponsored") - kindShare(r, "key-only"))).toFixed(1)} pts`).join(", ") }) },
  { id: "SP22", odds: 0.70, text: "sponsored and key-only started with the same balance in every run", test: ({ runs }) => ({ value: runs.every((r) => r.kindsIdle.startBalancesEqualAcrossKinds === true), evidence: `equal in ${runs.filter((r) => r.kindsIdle.startBalancesEqualAcrossKinds).length} of ${runs.length}` }) },
  { id: "SP23", odds: 0.60, text: "haiku: Spearman of calls with job pay 0.10 to 0.60", test: ({ haiku }) => ({ value: inRange(haiku.outcomes.callsVsJobPay.rho, 0.1, 0.6), evidence: `rho ${f3(haiku.outcomes.callsVsJobPay.rho)}` }) },
  { id: "SP24", odds: 0.60, text: "haiku: agents with no job pay make 45% to 75% of the calls", test: ({ haiku }) => ({ value: inRange(haiku.outcomes.zeroEarnerCallShare, 0.45, 0.75), evidence: pct(haiku.outcomes.zeroEarnerCallShare) }) },
  { id: "SP25", odds: 0.70, text: "haiku: calls per useful action p90 over p10 at least 5", test: ({ haiku }) => ({ value: (haiku.outcomes.callsPerUseful?.p90OverP10 ?? 0) >= 5, evidence: `ratio ${f3(haiku.outcomes.callsPerUseful?.p90OverP10)}` }) },
  { id: "SP26", odds: 0.55, text: "haiku: the log accounts for at least 90% of balances", test: ({ haiku }) => ({ value: haiku.reconcile.exactWithoutShare >= 0.9, evidence: `${pct(haiku.reconcile.exactWithoutShare, 0)} (${haiku.reconcile.exactWithoutJobPrices} of ${haiku.reconcile.measurable})` }) },
];

/** Scores every statement on a spend-patterns document. A statement that cannot be evaluated (a needed run is missing) is void, with the reason as its evidence. */
export function score(doc) {
  const byLabel = new Map(doc.runs.map((r) => [r.label, r])), haiku = byLabel.get("haiku");
  const R = { runs: doc.runs, haiku, open: doc.runs.filter((r) => r.label !== "haiku") };
  return STATEMENTS.map((s) => {
    try { if (!haiku) return { id: s.id, odds: s.odds, text: s.text, value: null, evidence: "void: no run labelled haiku" }; const t = s.test(R); return { id: s.id, odds: s.odds, text: s.text, value: t.value, evidence: t.value === null ? `void: ${t.evidence || "no run meets the condition"}` : t.evidence }; }
    catch (e) { return { id: s.id, odds: s.odds, text: s.text, value: null, evidence: `void: ${e.message}` }; }
  });
}

/** The mean of (odds - outcome)^2 over the statements that count; null when none do. A coin flip at 50% on every statement scores 0.25. */
export function brier(results) {
  const c = results.filter((r) => r.value === true || r.value === false);
  return c.length ? c.reduce((s, r) => s + (r.odds - (r.value ? 1 : 0)) ** 2, 0) / c.length : null;
}

/** Hit rate by band of odds: what share of the statements given 50 to 59%, 60 to 69%, and so on came true. */
export function calibration(results) {
  const bands = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 1.01]], out = [];
  for (const [lo, hi] of bands) {
    const g = results.filter((r) => (r.value === true || r.value === false) && r.odds >= lo && r.odds < hi);
    if (g.length) out.push({ band: `${Math.round(lo * 100)} to ${hi > 1 ? 100 : Math.round(hi * 100) - 1}%`, statements: g.length, meanOdds: g.reduce((s, r) => s + r.odds, 0) / g.length, true: g.filter((r) => r.value).length, hitRate: g.filter((r) => r.value).length / g.length });
  }
  return out;
}

export function render(results) {
  const L = ["| | Statement (short form) | Odds | Outcome | What the script printed |", "| --- | --- | --- | --- | --- |"];
  for (const r of results) L.push(`| ${r.id} | ${r.text} | ${pct(r.odds, 0)} | ${r.value === null ? "void" : r.value ? "true" : "false"} | ${r.evidence} |`);
  const c = results.filter((r) => r.value !== null), b = brier(results);
  L.push("", `Statements counted: ${c.length} of ${results.length} (${c.filter((r) => r.value).length} true, ${c.filter((r) => !r.value).length} false, ${results.length - c.length} void). Brier score ${b === null ? "-" : b.toFixed(4)} (a coin flip at 50% on every statement scores 0.2500; lower is better).`, "", "| Odds given | Statements | Mean odds | True | Hit rate |", "| --- | --- | --- | --- | --- |");
  for (const x of calibration(results)) L.push(`| ${x.band} | ${x.statements} | ${pct(x.meanOdds, 0)} | ${x.true} | ${pct(x.hitRate, 0)} |`);
  return L.join("\n");
}

export function runCli(argv, { stdout = (s) => process.stdout.write(s) } = {}) {
  const files = argv.filter((a) => !a.startsWith("--")), json = argv.includes("--json");
  if (files.length !== 1) { stdout("usage: node evals/collision/spend-patterns-score.mjs <spend-patterns json> [--json]\n"); return 2; }
  const results = score(JSON.parse(readFileSync(files[0], "utf8")));
  stdout(json ? JSON.stringify({ brier: brier(results), calibration: calibration(results), results }, null, 1) + "\n" : render(results) + "\n");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = runCli(process.argv.slice(2));
