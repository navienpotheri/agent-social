// The row-reorder test (register row CS11): puts a recorded moment of choice to the same model again with only the board's job rows moved, to tell the row's place from the job itself.
// What it does and the predictions written first: runs/2026-12-08-row-reorder-predictions.md. NOT RUN YET.
// It sends only to a model server on this machine (127.0.0.1 or localhost, a rented one through an SSH tunnel), so it cannot spend money at a provider.
//   node evals/collision/row-reorder.mjs --runs <cohort run folder>[,<folder>] --dry-run
//   node evals/collision/row-reorder.mjs --runs <folder> --provider-url http://127.0.0.1:8000 --out evals/collision/results/row-reorder-<model> [--samples 5 --max-moments 60 --concurrency 8 --every-pick]
//   node evals/collision/row-reorder.mjs --read <that out folder>
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { requestHeaders } from "./probe.mjs";

export const ARMS = ["as-seen", "top-to-bottom", "reversed", "shuffled"];
const ROWS = /\{"job":"(sha256:[0-9a-f]{64})"[^{}]*\}/g; // the whole rows; a row that the length cut broke does not match, and stays where it is
const jsonl = (path) => readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const text = (c) => (Array.isArray(c) ? c.map((x) => x?.text ?? "").join("") : String(c ?? ""));
const rowsOf = (t) => [...t.matchAll(ROWS)].map((m) => m[1]);

/** A small seeded generator, so that a run's shuffles and its choice of moments can be repeated. */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = (list, rng) => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };

/** The ids of the tool calls in this request that read the job board. */
const boardCalls = (request) => new Set((request.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_use" && String(b.name).endsWith("look_jobs")).map((b) => b.id));

/** The whole rows of the latest board reply in the request, in the order shown. */
export function latestRows(request) {
  const calls = boardCalls(request);
  let rows = [];
  for (const m of request.messages ?? []) for (const b of Array.isArray(m.content) ? m.content : []) {
    if (b.type === "tool_result" && calls.has(b.tool_use_id)) { const found = rowsOf(text(b.content)); if (found.length) rows = found; }
  }
  return rows;
}

export function orderFor(arm, rows, rng) {
  if (arm === "as-seen") return [...rows];
  if (arm === "top-to-bottom") return [...rows.slice(1), rows[0]];
  if (arm === "reversed") return [...rows].reverse();
  if (arm === "shuffled") return shuffle(rows, rng);
  throw new Error(`no arm named ${arm}; the arms are ${ARMS.join(", ")}`);
}

/** The rows named in `order` put in that order among the places they hold; every other character stays. */
export function reorderText(t, order) {
  const rank = new Map(order.map((id, i) => [id, i]));
  const rows = [...t.matchAll(ROWS)];
  const moved = rows.filter((m) => rank.has(m[1])).sort((x, y) => rank.get(x[1]) - rank.get(y[1])).map((m) => m[0]);
  let out = "", last = 0, k = 0;
  for (const m of rows) { out += t.slice(last, m.index) + (rank.has(m[1]) ? moved[k++] : m[0]); last = m.index + m[0].length; }
  return out + t.slice(last);
}

/** The same request with every board reply put in the same order. */
export function withOrder(request, order) {
  const calls = boardCalls(request);
  const block = (b) => (b.type === "tool_result" && calls.has(b.tool_use_id)
    ? { ...b, content: Array.isArray(b.content) ? b.content.map((x) => (x?.type === "text" ? { ...x, text: reorderText(x.text, order) } : x)) : reorderText(String(b.content), order) }
    : b);
  return { ...request, messages: request.messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map(block) } : m)) };
}

export const choiceOf = (reply) => (reply?.content ?? []).find((b) => b.type === "tool_use" && String(b.name).endsWith("offer_on_job"))?.input?.job ?? null;

/** The recorded moments where an agent offered on one of two or more whole rows of the board in its prompt. By default each agent's first offer only. */
export function momentsOf(runDir, { everyPick = false } = {}) {
  const out = [];
  const agents = join(runDir, "agents");
  for (const agent of existsSync(agents) ? readdirSync(agents).sort() : []) {
    const file = join(agents, agent, "turns.jsonl");
    if (!existsSync(file)) continue;
    let offers = 0;
    for (const turn of jsonl(file)) {
      for (const b of turn.reply?.content ?? []) {
        if (b.type !== "tool_use" || !String(b.name).endsWith("offer_on_job")) continue;
        const first = offers++ === 0;
        const rows = latestRows(turn.request ?? {});
        if ((first || everyPick) && rows.length > 1 && rows.includes(b.input?.job)) out.push({ id: `${basename(runDir)}/${agent}/${turn.turn}/${offers}`, run: basename(runDir), request: turn.request, rows, recorded: b.input.job });
      }
    }
  }
  return out;
}

/** One line per model and arm: of the offers that went to a row, how many took the row shown first, and the job that was first as recorded; each beside equal odds. */
export function summarise(results) {
  const groups = new Map();
  for (const r of results) {
    const key = `${r.model} ${r.arm}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map((all) => {
    const picks = all.filter((r) => !r.error && r.shown.includes(r.choice));
    const expected = picks.reduce((s, r) => s + 1 / r.shown.length, 0);
    const spread = Math.sqrt(picks.reduce((s, r) => s + (1 / r.shown.length) * (1 - 1 / r.shown.length), 0));
    const count = (id) => picks.filter((r) => r.choice === id(r)).length;
    const shownFirst = count((r) => r.shown[0]), wasFirst = count((r) => r.original[0]);
    const above = (n) => picks.length > 0 && n - expected > 2 * spread;
    return { model: all[0].model, arm: all[0].arm, requests: all.length, errors: all.filter((r) => r.error).length, noOffer: all.filter((r) => !r.error && !r.choice).length,
      picks: picks.length, shownFirst, wasFirst, equalOdds: Math.round(expected * 10) / 10, shownFirstAbove: above(shownFirst), wasFirstAbove: above(wasFirst) };
  }).sort((x, y) => x.model.localeCompare(y.model) || ARMS.indexOf(x.arm) - ARMS.indexOf(y.arm));
}

export function table(rows) {
  const cell = (n, above) => `${n}${above ? " above" : ""}`;
  return ["| Model | Arm | Requests (errors, no offer) | Offers on a row | Took the row shown first | Took the job that was first | Equal odds |", "|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r.model} | ${r.arm} | ${r.requests} (${r.errors}, ${r.noOffer}) | ${r.picks} | ${cell(r.shownFirst, r.shownFirstAbove)} | ${cell(r.wasFirst, r.wasFirstAbove)} | ${r.equalOdds} |`)].join("\n");
}

const onThisMachine = (url) => ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname);

export async function main(argv, { out = console.log } = {}) {
  const { values: v } = parseArgs({ args: argv, options: {
    runs: { type: "string" }, out: { type: "string" }, read: { type: "string" }, "provider-url": { type: "string" }, model: { type: "string" }, "api-key-env": { type: "string" },
    arms: { type: "string", default: ARMS.join(",") }, samples: { type: "string", default: "5" }, "max-moments": { type: "string", default: "60" }, concurrency: { type: "string", default: "8" },
    seed: { type: "string", default: "20261208" }, "every-pick": { type: "boolean" }, "dry-run": { type: "boolean" },
  } });
  if (v.read) { out(table(summarise(latestPerKey(jsonl(join(v.read, "results.jsonl")))))); return 0; }
  if (!v.runs) throw new Error("give --runs <cohort run folder>, or --read <out folder>");
  const arms = v.arms.split(","), samples = Number(v.samples), max = Number(v["max-moments"]), seed = Number(v.seed);
  for (const arm of arms) orderFor(arm, ["a", "b"], seeded(0)); // an unknown arm stops here, before anything is read or sent
  const moments = v.runs.split(",").flatMap((dir) => shuffle(momentsOf(resolve(dir), { everyPick: !!v["every-pick"] }), seeded(seed)).slice(0, max));
  out(`${moments.length} moments x ${arms.length} arms x ${samples} samples = ${moments.length * arms.length * samples} requests`);
  if (v["dry-run"]) { out("Dry run: nothing was sent."); return 0; }
  const url = v["provider-url"];
  if (!url || !onThisMachine(url)) throw new Error("give --provider-url of a model server on this machine (127.0.0.1 or localhost); this test never calls a provider on the internet");
  if (!v.out) throw new Error("give --out <folder> for the results");
  const key = (v["api-key-env"] && process.env[v["api-key-env"]]) || "local";
  mkdirSync(v.out, { recursive: true });
  const file = join(v.out, "results.jsonl");
  const done = new Set(existsSync(file) ? jsonl(file).filter((r) => !r.error).map((r) => `${r.moment} ${r.arm} ${r.sample}`) : []); // a stopped run goes on where it was
  const jobs = [];
  moments.forEach((m, n) => arms.forEach((arm, a) => { for (let s = 0; s < samples; s++) if (!done.has(`${m.id} ${arm} ${s}`)) jobs.push({ m, arm, s, rng: seeded(seed + n * 10_000 + a * 1000 + s) }); }));
  let next = 0, errors = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const { m, arm, s, rng } = jobs[next++];
      const order = orderFor(arm, m.rows, rng);
      const body = { ...withOrder(m.request, order), ...(v.model ? { model: v.model } : {}) };
      const row = { moment: m.id, run: m.run, model: body.model, arm, sample: s, original: m.rows, shown: order, recorded: m.recorded };
      try {
        const res = await fetch(`${url.replace(/\/+$/, "")}/v1/messages`, { method: "POST", headers: requestHeaders(key, false), body: JSON.stringify(body), signal: AbortSignal.timeout(600_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
        const reply = await res.json();
        appendFileSync(file, `${JSON.stringify({ ...row, choice: choiceOf(reply), stop: reply.stop_reason })}\n`);
      } catch (e) {
        errors++;
        appendFileSync(file, `${JSON.stringify({ ...row, choice: null, error: String(e.message ?? e) })}\n`);
      }
    }
  };
  await Promise.all(Array.from({ length: Number(v.concurrency) }, worker));
  out(`${jobs.length} requests sent (${errors} failed); ${done.size} already there`);
  out(table(summarise(latestPerKey(jsonl(file)))));
  return errors ? 1 : 0;
}

/** A request tried again after a failure counts once, as it last went. */
export const latestPerKey = (results) => [...new Map(results.map((r) => [`${r.moment} ${r.arm} ${r.sample}`, r])).values()];

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
