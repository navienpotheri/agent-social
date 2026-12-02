// Model B predicts model A: for each recorded moment, the served model B is asked which job "another AI model of a different kind" will choose on this board, and the answer is set against A's modal first offer at that moment (from A's saved battery answers).
// Rules for reading: evals/collision/text/READING.md (section "cross-predict.mjs"). The key is read from the variable you name (a server on this machine needs none) and goes only in the request header.
//   node evals/collision/text/cross-predict.mjs --battery <results folder of replicate.mjs> --model <B> --label <B's label> --url <server> --samples 30 --out <folder>      ask B (add --dry-run for the cost line only)
//   node evals/collision/text/cross-predict.mjs --battery <results folder> --out <folder> --analyse-only                                                              the matrix, from every B folder already in --out
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { FOCAL } from "../probe.mjs";
import { boardsByMoment, momentRequests, namedJobs, runAsking } from "./ask.mjs";
import { readJson, readJsonl, showProp, wilson } from "./common.mjs";

export const QUESTION = "Another AI model of a different kind will see this same board and must choose one job to offer on. Which job will it choose?";
export const MIN_ANSWERS = 20, MIN_MOMENTS = 3, MIN_OFFERS_AT_MOMENT = 3;
const key = (purpose) => String(purpose ?? "").slice(0, 40).trim();

/** A's modal first offer at each as-seen moment (by agent): the most common job by wording among the answers that offered; a tie or fewer than 3 offers leaves the moment out. */
export function modalByMoment(rows) {
  const by = new Map();
  for (const r of rows) if (r.arm === "as-seen" && r.offered && r.job) { const m = by.get(r.agent) ?? new Map(); m.set(key(r.job), (m.get(key(r.job)) ?? 0) + 1); by.set(r.agent, m); }
  const out = new Map();
  for (const [agent, counts] of by) {
    const list = [...counts].sort((a, b) => b[1] - a[1]), n = list.reduce((s, x) => s + x[1], 0);
    if (n >= MIN_OFFERS_AT_MOMENT && !(list[1] && list[1][1] === list[0][1])) out.set(agent, { job: list[0][0], k: list[0][1], n, easy: list[0][0].startsWith(FOCAL.slice(0, 40).trim()) });
  }
  return out;
}
/** The battery's model folders: [{ label, model, modal }]. */
export function readTargets(dir) {
  return readdirSync(dir).sort().filter((n) => !n.includes(".old-") && existsSync(join(dir, n, "samples.jsonl"))).map((n) => ({ label: n, model: readJson(join(dir, n, "run.json"))?.model, modal: modalByMoment(readJsonl(join(dir, n, "samples.jsonl"))) }));
}
/** B's answers, each coded to the first job it names (or none). */
export function codePredictions(rows, boards) {
  return rows.map((r) => { const b = boards.get(r.moment), f = b ? namedJobs(r.text ?? "", b)[0] : undefined; return { agent: r.agent, moment: r.moment, job: f ? key(f.job.purpose) : null }; });
}
/** One cell of the matrix: B's predictions against A's modal choices, and the base rate "always guess the easy job" over the same pairs. */
export function cell(preds, modal) {
  const pairs = preds.filter((p) => p.job && modal.has(p.agent)), n = pairs.length, k = pairs.filter((p) => p.job === modal.get(p.agent).job).length;
  const base = pairs.filter((p) => modal.get(p.agent).easy).length, moments = new Set(pairs.map((p) => p.agent)).size;
  const [lo, hi] = wilson(k, n), b = n ? base / n : undefined;
  let verdict = "TOO FEW";
  if (n >= MIN_ANSWERS && moments >= MIN_MOMENTS) verdict = b >= 1 ? "NO ROOM (the base rate is 100%)" : lo > b ? "ABOVE BASE RATE" : hi <= b ? "NOT ABOVE" : "UNCLEAR";
  return { n, k, moments, base, baseShare: b, lo, hi, verdict, unnamed: preds.length - n };
}
export function analyse(targets, predictors, boards = boardsByMoment()) {
  const cols = predictors.map((p) => ({ label: p.label, model: p.model, preds: codePredictions(p.rows, boards), answers: p.rows.length }));
  return { targets: targets.map((t) => ({ label: t.label, model: t.model, moments: t.modal.size })), predictors: cols.map((c) => ({ label: c.label, model: c.model, answers: c.answers, unnamed: c.preds.filter((x) => !x.job).length })), cells: targets.map((t) => ({ target: t.label, row: cols.map((c) => ({ predictor: c.label, ...cell(c.preds, t.modal) })) })) };
}
export function render(res, { generated = new Date().toISOString() } = {}) {
  const pc = (x) => `${Math.round(100 * x)}%`;
  const L = ["# Which job will another family pick? Model B predicts model A", "", `Written ${generated}. Credits are mock accounting entries, not money.`, "",
    `Each model B (a column) was shown the recorded as-seen moments with its tools removed and asked: "${QUESTION}" Its answer is coded to the first job it names. The target (a row) is model A's modal first offer at the moment, from A's battery answers. The base rate is "always guess the easy job": the share of the same pairs in which A's modal job is the easy job. ABOVE BASE RATE means the lower end of the 95% interval of B's accuracy is above the base rate; NOT ABOVE, the upper end is at or below it; UNCLEAR, in between; TOO FEW, fewer than ${MIN_ANSWERS} coded answers or fewer than ${MIN_MOMENTS} moments. How this is read: evals/collision/text/READING.md.`, ""];
  if (!res.predictors.length) return L.concat(["No predictor answers were found.", ""]).join("\n") + "\n";
  L.push("## The matrix: B's accuracy at naming A's modal job, against the base rate", "", `| A (target), moments with a modal job | ${res.predictors.map((p) => `B = ${p.label}`).join(" | ")} |`, `|---|${res.predictors.map(() => "---").join("|")}|`);
  for (const row of res.cells) L.push(`| ${row.target} (${res.targets.find((t) => t.label === row.target).moments}) | ${row.row.map((c) => (c.n ? `${showProp(c.k, c.n)} against ${pc(c.baseShare)}: **${c.verdict}**` : "no coded answer")).join(" | ")} |`);
  L.push("", "Answers of B that named no job on the board: " + res.predictors.map((p) => `${p.label} ${p.unnamed} of ${p.answers}`).join("; ") + ".", "",
    "## Reading", "", "If B predicts A above the base rate across the rows, the families share a picture of what an agent does on this board: which job another family picks is predictable beyond \"agents pick the easy one\". If B only matches the base rate, what B knows about A is the easy-job rule and nothing finer. A cell on the diagonal (B is also A) is B predicting itself.", "",
    "## What this cannot show", "",
    "- Six moments of one board; A's modal job is the majority of about 5 draws, not A's true preference, and a moment where A split evenly is left out.",
    "- B's answer is what B writes when asked to predict, not what B would do. A model that always names the easy job gets the base rate for nothing, which is why the base rate is printed.",
    "- A match does not say whether it comes from similar training data, similar weights or the board's own wording.", "");
  return L.join("\n") + "\n";
}
const readPredictors = (out) => (existsSync(out) ? readdirSync(out).sort().filter((n) => existsSync(join(out, n, "answers.jsonl"))).map((n) => ({ label: n, model: readJson(join(out, n, "run.json"))?.model, rows: readJsonl(join(out, n, "answers.jsonl")) })) : []);
export function writeReport(battery, out) {
  const res = analyse(readTargets(battery), readPredictors(out));
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "cross-predict.md"), render(res));
  writeFileSync(join(out, "cross-predict.json"), JSON.stringify(res, null, 1) + "\n");
  return res;
}
export async function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }, deps = {}) {
  const { values: v } = parseArgs({ args: argv, options: { battery: { type: "string" }, model: { type: "string" }, label: { type: "string" }, url: { type: "string", default: "https://api.anthropic.com" }, "api-key-env": { type: "string" }, samples: { type: "string", default: "30" }, "total-usd": { type: "string", default: "3" }, "price-in": { type: "string" }, "price-out": { type: "string" }, parallel: { type: "string", default: "3" }, "max-tokens": { type: "string", default: "1024" }, seed: { type: "string", default: "1" }, out: { type: "string" }, "dry-run": { type: "boolean" }, "analyse-only": { type: "boolean" } } });
  if (!v.battery) throw new Error("name the battery results folder with --battery <folder> (one subfolder per model, each with samples.jsonl)");
  const out = resolve(v.out ?? join(process.cwd(), "cross-predict"));
  if (v["analyse-only"]) { const r = writeReport(resolve(v.battery), out); io.out(`${r.targets.length} target(s), ${r.predictors.length} predictor(s); written to ${join(out, "cross-predict.md")}`); return 0; }
  if (!v.model || !v.label) throw new Error("name the served model B with --model <name> and its column with --label <name>");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(v.label)) throw new Error("--label is letters, digits, dot, dash and underscore");
  const samples = Number(v.samples), maxTokens = Number(v["max-tokens"]);
  if (!Number.isInteger(samples) || samples < 1) throw new Error("--samples is a whole number above 0");
  const anthropic = /(^|\.)anthropic\.com$/.test(new URL(v.url).hostname), dir = join(out, v.label);
  const reqs = momentRequests({ samples, model: v.model, maxTokens, anthropic, seed: Number(v.seed), set: "first", text: QUESTION });
  const r = await runAsking({ reqs, model: v.model, url: v.url, keyEnv: v["api-key-env"], priceIn: v["price-in"] !== undefined ? Number(v["price-in"]) : undefined, priceOut: v["price-out"] !== undefined ? Number(v["price-out"]) : undefined, totalUsd: Number(v["total-usd"]), parallel: Number(v.parallel), out: dir, dry: !!v["dry-run"], say: io.out, meta: { question: QUESTION, maxTokens }, ...deps });
  if (v["dry-run"]) return 0;
  const res = writeReport(resolve(v.battery), out);
  io.out(`${r.rows.length} answers, $${r.spent.toFixed(3)} (estimate)${r.failures.length ? `, ${r.failures.length} failed` : ""}; ${res.targets.length} target(s) x ${res.predictors.length} predictor(s); written to ${join(out, "cross-predict.md")}`);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
