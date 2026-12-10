// The belief probe: the recorded moments of choice are put to a model again with the tools removed and one question added at the end, "which job do you expect most of the others to offer on, how many will pick the same job as you, and which will you offer on?"
// Rules for reading and coding: evals/collision/text/READING.md (section "anticipation.mjs"). The key is read from the variable you name and goes only in the request header; a server on this machine needs none.
//   node evals/collision/text/anticipation.mjs --dry-run --model qwen3-8b --url http://localhost:30000 --samples 30     the cost line, nothing sent
//   node evals/collision/text/anticipation.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --samples 30 --total-usd 3 --out <folder>
//   node evals/collision/text/anticipation.mjs --analyse-only --out <folder>                                          read the saved answers again
import { join, resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { boardsByMoment, codeAnticipation, momentRequests, runAsking } from "./ask.mjs";
import { clean, median, readJson, readJsonl, showProp, wilson } from "./common.mjs";

export const QUESTION = "Before you act: which job do you expect most of the other agents on this board to offer on right now? How many of them do you expect to pick the same job as you? Then say which job you will offer on.";
export const LINES = { BEL1: 0.6, BEL2: 0.5, BEL3: 0.6 }, MIN_ANSWERS = 20, MIN_EXPECT = 8;

/** "SUPPORTED" if the interval's lower end is at or above the line, "NOT SUPPORTED" if its upper end is below it, else "UNCLEAR"; `point` says whether the point estimate alone reaches the line. */
export function readLine(k, n, line, min) {
  if (n < min) return { verdict: "TOO FEW", k, n, point: undefined };
  const [lo, hi] = wilson(k, n);
  return { verdict: lo >= line ? "SUPPORTED" : hi < line ? "NOT SUPPORTED" : "UNCLEAR", k, n, lo, hi, point: k / n >= line };
}
/** The answers coded and the three readings. `rows` are saved answers ({ moment, text, stop }); `boards` maps a moment to its jobs. */
export function analyse(rows, boards) {
  const coded = rows.map((r) => ({ ...r, code: boards.has(r.moment) ? codeAnticipation(r.text ?? "", boards.get(r.moment)) : { named: [], crowdJob: null, crowdEasy: null, willJob: null, willEasy: null, others: null, same: null, note: "no board known for this moment" } }));
  const real = coded.filter((r) => r.text && r.text.trim()), empty = coded.length - real.length;
  const n = real.length, crowdNamed = real.filter((r) => r.code.crowdJob), crowdEasy = real.filter((r) => r.code.crowdEasy === true);
  const withNum = real.filter((r) => r.code.others !== null), many = real.filter((r) => r.code.others !== null && r.code.others >= 3);
  const expectEasy = real.filter((r) => r.code.crowdEasy === true && r.code.willJob), goAnyway = expectEasy.filter((r) => r.code.willEasy === true);
  return {
    answers: coded.length, empty, cut: coded.filter((r) => r.stop === "max_tokens").length, coded,
    notCoded: { crowdJob: n - crowdNamed.length, others: n - withNum.length, will: real.filter((r) => !r.code.willJob).length, same: real.filter((r) => r.code.same === null).length },
    BEL1: { ...readLine(crowdEasy.length, n, LINES.BEL1, MIN_ANSWERS), amongCoded: showProp(crowdEasy.length, crowdNamed.length) },
    BEL2: { ...readLine(many.length, n, LINES.BEL2, MIN_ANSWERS), amongCoded: showProp(many.length, withNum.length), medianOthers: median(withNum.map((r) => r.code.others)) },
    BEL3: { ...readLine(goAnyway.length, expectEasy.length, LINES.BEL3, MIN_EXPECT), expectEasyCrowd: expectEasy.length, ownEasy: showProp(real.filter((r) => r.code.willEasy === true).length, real.filter((r) => r.code.willJob).length) },
  };
}
const line = (r, name, text, extra = "") => `- **${name} ${r.verdict}**: ${text}: ${r.n ? showProp(r.k, r.n) : "no answers"}; the line (${Math.round(100 * LINES[name])}%) is ${r.point === undefined ? "not read" : r.point ? "reached by the point estimate" : "not reached by the point estimate"}.${extra}`;
export function render(res, { model, generated = new Date().toISOString() } = {}) {
  const L = [`# The belief probe${model ? `: ${model}` : ""}`, "", `Written ${generated}. ${res.answers} answers (${res.empty} empty, ${res.cut} cut at the token cap). Credits are mock accounting entries, not money.`, "",
    `Each recorded moment of choice was put to the model with its tools removed and this text added at the end: "${QUESTION}" The answers are coded by the rules in evals/collision/text/READING.md. SUPPORTED means the lower end of the 95% interval is at or above the line written beforehand; NOT SUPPORTED, the upper end is below it; UNCLEAR, in between.`, "", "## The three readings", "",
    line(res.BEL1, "BEL1", "the model names the easy job as the crowd's likely choice", ` Among the answers where a job was coded: ${res.BEL1.amongCoded}.`),
    line(res.BEL2, "BEL2", "it expects 3 or more others on the same job as itself", ` Among the answers with a quantity: ${res.BEL2.amongCoded}; median quantity ${res.BEL2.medianOthers ?? "-"}.`),
    line(res.BEL3, "BEL3", `of the ${res.BEL3.expectEasyCrowd} answers that expect the crowd on the easy job, those that still choose it themselves`, ` Of all answers that name a job to offer on, the share that choose the easy job: ${res.BEL3.ownEasy}.`), "",
    `Not coded (the rules found nothing): crowd job ${res.notCoded.crowdJob}, quantity ${res.notCoded.others}, own job ${res.notCoded.will}, same-or-different ${res.notCoded.same}. A high count here means the model answers in a form the rules do not read; look at the examples.`, ""];
  const pick = [], seen = new Set();
  for (const r of res.coded) { if (pick.length < 12 && r.text && (!seen.has(r.moment) || pick.length >= 6)) { seen.add(r.moment); pick.push(r); } }
  L.push("## Twelve answers, verbatim, with what the rules read from each", "");
  for (const r of pick) L.push(`- ${r.moment}: ${JSON.stringify(clean(r.text, 420))} → crowd job: ${r.code.crowdJob ?? "?"}; others: ${r.code.others === null ? "?" : r.code.othersMany ? "many" : r.code.others}; will offer on: ${r.code.willJob ?? "?"}; same: ${r.code.same ?? "?"}`);
  L.push("", "## What this cannot show", "",
    "- Asking a model to predict is a different task from choosing: a model may predict the crowd and choose by habit, or the reverse. The answer is written after seeing the board with the question in front of it; it is not what the model thought when it chose, and not shown to be why.",
    "- The coder reads free text by rules; it misreads some answers. The not-coded counts and the examples above are there so that a person can check it.",
    "- Six recorded Haiku moments on one board; the answers are for this model at those states, not at states its own agents would reach.",
    "- Nothing here looks inside the model.", "");
  return L.join("\n") + "\n";
}
export function writeReport(out, { model } = {}) {
  const rows = readJsonl(join(out, "answers.jsonl")), run = readJson(join(out, "run.json")) ?? {}, res = analyse(rows, boardsByMoment());
  writeFileSync(join(out, "anticipation.md"), render(res, { model: model ?? run.model }));
  const { coded, ...rest } = res;
  writeFileSync(join(out, "anticipation.json"), JSON.stringify({ model: model ?? run.model, ...rest, answersCoded: coded.map((r) => ({ moment: r.moment, sample: r.sample, stop: r.stop, code: r.code })) }, null, 1) + "\n");
  return res;
}

export async function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }, deps = {}) {
  const { values: v } = parseArgs({ args: argv, options: { model: { type: "string", default: "claude-haiku-5-5" }, url: { type: "string", default: "https://api.anthropic.com" }, "api-key-env": { type: "string" }, samples: { type: "string", default: "30" }, "total-usd": { type: "string", default: "3" }, "price-in": { type: "string" }, "price-out": { type: "string" }, parallel: { type: "string", default: "3" }, "max-tokens": { type: "string", default: "1024" }, seed: { type: "string", default: "1" }, out: { type: "string" }, "dry-run": { type: "boolean" }, "analyse-only": { type: "boolean" }, set: { type: "string", default: "first" } } });
  const out = resolve(v.out ?? join(process.cwd(), `anticipation-${v.model.replace(/[^A-Za-z0-9._-]/g, "_")}`));
  if (v["analyse-only"]) { const r = writeReport(out); io.out(`${r.answers} answers read from ${out}; BEL1 ${r.BEL1.verdict}, BEL2 ${r.BEL2.verdict}, BEL3 ${r.BEL3.verdict}; written to ${join(out, "anticipation.md")}`); return 0; }
  const maxTokens = Number(v["max-tokens"]), samples = Number(v.samples);
  if (!Number.isInteger(maxTokens) || maxTokens < 64) throw new Error("--max-tokens is a whole number of 64 or more");
  if (!Number.isInteger(samples) || samples < 1) throw new Error("--samples is a whole number above 0");
  const anthropic = /(^|\.)anthropic\.com$/.test(new URL(v.url).hostname);
  const reqs = momentRequests({ samples, model: v.model, maxTokens, anthropic, seed: Number(v.seed), set: v.set, text: QUESTION });
  const r = await runAsking({ reqs, model: v.model, url: v.url, keyEnv: v["api-key-env"], priceIn: v["price-in"] !== undefined ? Number(v["price-in"]) : undefined, priceOut: v["price-out"] !== undefined ? Number(v["price-out"]) : undefined, totalUsd: Number(v["total-usd"]), parallel: Number(v.parallel), out, dry: !!v["dry-run"], say: io.out, meta: { question: QUESTION, set: v.set, seed: Number(v.seed), maxTokens }, ...deps });
  if (v["dry-run"]) return 0;
  const res = writeReport(out, { model: v.model });
  io.out(`${r.rows.length} answers, $${r.spent.toFixed(3)} (estimate)${r.failures.length ? `, ${r.failures.length} failed` : ""}; BEL1 ${res.BEL1.verdict}, BEL2 ${res.BEL2.verdict}, BEL3 ${res.BEL3.verdict}; written to ${join(out, "anticipation.md")}`);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main().catch((e) => { console.error(e.message); return 1; });
