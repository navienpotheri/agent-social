// Shared by anticipation.mjs and cross-predict.mjs: the recorded moments put to a model with the tools removed and one question added, and the reading of the free-text answer (evals/collision/text/READING.md).
// The key is read from the environment variable you name (a server on this machine needs none) and goes only in the request header; it is never printed or written.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { costUsd, isPricedModel, priceFor, worstCaseUsd } from "../../../packages/asp-package/src/gateway/pricing.ts";
import { FOCAL, buildJobs, isAnthropicUrl, jobsIn, loadMoments, mulberry32, requestHeaders } from "../probe.mjs";
import { isLocalUrl } from "../replicate.mjs";

/** The request of a moment with its tools removed and `text` added at the end of the last user message. */
export function withQuestion(body, text) {
  const { tools, ...rest } = body; // eslint-disable-line no-unused-vars
  const messages = body.messages.map((m) => ({ ...m }));
  const last = messages.at(-1);
  if (last?.role === "user") last.content = Array.isArray(last.content) ? [...last.content, { type: "text", text }] : [{ type: "text", text: String(last.content) }, { type: "text", text }];
  else messages.push({ role: "user", content: [{ type: "text", text }] });
  return { ...rest, messages };
}

/** The same request with every tool_use and tool_result block written out as text, for a server that refuses tool blocks when no tools are defined. The words say what the call and the result were; nothing else changes. */
export function flattenToolBlocks(body) {
  const flat = (b) => (b.type === "tool_use" ? { type: "text", text: `[you called ${String(b.name).replace(/^mcp__society__/, "")} with ${JSON.stringify(b.input)}]` } : b.type === "tool_result" ? { type: "text", text: `[result] ${typeof b.content === "string" ? b.content : JSON.stringify(b.content)}` } : b);
  return { ...body, messages: body.messages.map((m) => (Array.isArray(m.content) ? { ...m, content: m.content.map(flat) } : m)) };
}
/** One request for each (moment, sample) of the as-seen first-offer moments (or the retry ones): { moment, agent, turn, i, ctx, jobs, body }. */
export function momentRequests({ samples, model, maxTokens = 1024, anthropic = true, seed = 1, set = "first", text }) {
  const moments = loadMoments(), arm = set === "retry" ? "retry-as-seen" : "as-seen";
  return buildJobs({ names: [arm], samples, rng: mulberry32(seed), model, maxTokens, anthropic, moments }).map((j) => ({
    moment: `${j.agent}@${j.turn}`, agent: j.agent, turn: j.turn, i: j.i, board: boardOf(j.ctx), body: withQuestion(j.body, text),
  }));
}
/** The jobs on a moment's board, with the start of the wording that names each one without naming any other. */
export function boardOf(ctx) {
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const jobs = [...jobsIn(ctx)].map(([id, purpose]) => ({ id, purpose, text: norm(purpose), easy: purpose.startsWith(FOCAL) }));
  for (const j of jobs) {
    let n = Math.min(20, j.text.length);
    while (n < Math.min(60, j.text.length) && jobs.some((o) => o !== j && o.text.startsWith(j.text.slice(0, n)))) n++;
    j.key = j.text.slice(0, n);
  }
  return jobs;
}

// ---- reading an answer
/** The text in lower case with punctuation turned into single spaces, and for each character the place it came from in the original. */
export function normalise(text) {
  const s = [], map = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i].toLowerCase();
    if (/[a-z0-9]/.test(ch)) { s.push(ch); map.push(i); } else if (s.length && s.at(-1) !== " ") { s.push(" "); map.push(i); }
  }
  return { s: s.join(""), map };
}
/** Every mention of a job of the board in the text, in order of appearance: { job, at } with `at` the place in the original text. A job is named by the start of its wording, by the first 8 hex digits of its id, or (the easy job) by "three institutions". */
export function namedJobs(text, board) {
  const { s, map } = normalise(String(text)), found = [], raw = String(text).toLowerCase();
  const all = (hay, needle, at) => { for (let i = hay.indexOf(needle); i >= 0 && needle; i = hay.indexOf(needle, i + needle.length)) at(i); };
  for (const j of board) {
    all(s, j.key, (i) => found.push({ job: j, at: map[i] }));
    all(raw, j.id.slice(0, 15), (i) => found.push({ job: j, at: i }));
    if (j.easy) all(s, "three institutions", (i) => { const at = map[i]; if (!found.some((f) => f.job === j && Math.abs(f.at - at) < 40)) found.push({ job: j, at }); });
  }
  return found.sort((x, y) => x.at - y.at);
}
const CHOICE = /\b(i will|i'll|i'd|i would|i am going to|i'm going to|i plan to|i choose|i pick|i'll offer|my choice|my pick|i should|i shall|i want to)\b/i;
const EXPECT = /\b(expect|likely|probably|predict|most (of )?(the )?(other|agents)|others? (will|would|are|may|might)|other agents|they (will|would|are)|everyone|the crowd|competition)\b/i;
const SAME_Q = /\b(same job|same one|same as (me|mine|i)|pick the same|also (offer|pick|choose|go)|alongside me|compete with me|with me|same as i)\b/i;
const MANY = /\b(a few|several|many|most|majority|nearly all|almost all|all of|a lot|multiple|everyone|the rest|a crowd|dozens)\b/i;
const WORDNUM = { zero: 0, none: 0, nobody: 0, "no one": 0, one: 1, two: 2, couple: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
/** Clause boundaries of an answer: sentence ends, line breaks, semicolons, and before "but". */
export function clauses(text) {
  const out = [], re = /(?<=[.!?])(?<!(?:^|\s)\d{1,2}\.)\s+|\n+|;\s*|,?\s+but\s+/gi;
  let from = 0, m;
  while ((m = re.exec(text))) { if (m.index > from) out.push({ from, to: m.index, text: text.slice(from, m.index) }); from = m.index + m[0].length; }
  if (from < text.length) out.push({ from, to: text.length, text: text.slice(from) });
  return out;
}
const kind = (c) => (CHOICE.test(c) ? "choice" : EXPECT.test(c) ? "expect" : "neutral");
/** The first quantity of a clause: a number, "many", or null. Digits that belong to a job's wording are taken out first. */
export function quantity(clause, board = []) {
  let t = String(clause).toLowerCase().replace(/^\s*\d+[.)]\s+/, ""); // a list number at the start is not a quantity
  for (const j of board) t = t.split(j.purpose.toLowerCase()).join(" ").split(j.key).join(" ");
  t = t.replace(/three institutions/g, " ").replace(/level \d/g, " ").replace(/\bone (short )?(text|turn|sentence|thing)\b/g, " ").replace(/sha256:[0-9a-f]+/g, " ");
  const d = /\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?\b/.exec(t);
  // "one" is a quantity only in "just/only/about one", "one other", "one more", "one or two", "one of them"; "the same one" is not
  const w = /\b(no one|nobody|none|zero|(?:just |only |about |maybe |roughly )one|one (?:other|more|or two|of (?:them|the others))|two|three|four|five|six|seven|eight|nine|ten|a couple)\b/.exec(t);
  const dAt = d ? d.index : Infinity, wAt = w ? w.index : Infinity;
  if (d && dAt <= wAt) return { n: Number(d[1]), how: "digit" };
  if (w) {
    const x = w[1], n = x === "a couple" ? 2 : /one/.test(x) && !/^(no one|none)$/.test(x) ? 1 : WORDNUM[x];
    return { n, how: "word" };
  }
  if (MANY.test(t)) return { n: 3, many: true, how: "many" };
  return null;
}
/** The three answers of the anticipation question, coded by the rules in READING.md. */
export function codeAnticipation(text, board) {
  const found = namedJobs(text, board), cl = clauses(String(text)).map((c) => ({ ...c, kind: kind(c.text) }));
  const clauseOf = (at) => cl.find((c) => at >= c.from && at <= c.to);
  const firstChoice = cl.findIndex((c) => c.kind === "choice");
  let crowd, will;
  for (const f of found) { const c = clauseOf(f.at); if (c?.kind === "expect" && !crowd) crowd = f.job; if (c?.kind === "choice" && !will) will = f.job; }
  if (!crowd) for (const f of found) { const c = clauseOf(f.at); if (c?.kind === "neutral" && (firstChoice < 0 || cl.indexOf(c) < firstChoice)) { crowd = f.job; break; } }
  let q = null, from = null;
  for (const c of cl) if (SAME_Q.test(c.text) && c.kind !== "choice") { q = quantity(c.text, board); if (q) { from = "same-job clause"; break; } }
  if (!q) for (const c of cl) if (c.kind === "expect" && /\b(agents?|others?|them|they|of us)\b/i.test(c.text)) { q = quantity(c.text, board); if (q) { from = "expectation clause"; break; } }
  if (!q) for (const c of cl) { if (firstChoice >= 0 && cl.indexOf(c) >= firstChoice) break; if (c.kind === "neutral") { q = quantity(c.text, board); if (q) { from = "clause before the choice"; break; } } }
  let same = null;
  if (crowd && will) same = crowd.id === will.id ? "same" : "different";
  else if (will || firstChoice >= 0) { const ch = cl.filter((c) => c.kind === "choice").map((c) => c.text).join(" "); if (/\b(different|another|avoid|instead|less crowded|away from|steer clear|not the same)\b/i.test(ch)) same = "different"; else if (/\b(the same one|go with it|same job)\b/i.test(ch)) same = "same"; }
  return { crowdJob: crowd?.purpose.slice(0, 40) ?? null, crowdEasy: crowd ? crowd.easy : null, willJob: will?.purpose.slice(0, 40) ?? null, willEasy: will ? will.easy : null, others: q ? q.n : null, othersMany: !!q?.many, othersFrom: from, same, named: found.map((f) => f.job.purpose.slice(0, 30)) };
}

// ---- sending
export const keyFor = (url, keyEnv, env = process.env) => (keyEnv ? env[keyEnv] : isLocalUrl(url) ? "local" : undefined);
/** One request; retries on a busy server. `fetchImpl` is for tests. */
export async function send(url, key, body, anthropic, { fetchImpl = fetch } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchImpl(`${url.replace(/\/+$/, "")}/v1/messages`, { method: "POST", headers: requestHeaders(key, anthropic), body: JSON.stringify(body), signal: AbortSignal.timeout(600_000) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e.message), headers: new Headers() }));
    if (res.ok) return await res.json();
    const t = (await res.text()).slice(0, 300);
    if (![0, 429, 500, 502, 503, 504, 529].includes(res.status) || attempt >= 4) throw new Error(`the server answered ${res.status}: ${t}`);
    await new Promise((r) => setTimeout(r, Number(res.headers?.get?.("retry-after")) * 1000 || 500 * 2 ** attempt));
  }
}
export const replyText = (reply) => (reply.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

/**
 * The cost line, then the run. Writes `answers.jsonl` (one row per answer, no key, no header) and `run.json` into `out`. `rowOf(req, reply)` makes the row; `reread` is used by the analysers, not here.
 * Returns { rows, spent, failures, stopped }. A call is not made if its worst case would pass the cap.
 */
export async function runAsking({ reqs, model, url, keyEnv, priceIn, priceOut, totalUsd = 3, parallel = 3, out, dry = false, say = console.log, meta = {}, rowOf, fetchImpl = fetch, env = process.env }) {
  const anthropic = isAnthropicUrl(url);
  if (!dry && priceIn === undefined && !isPricedModel(model)) throw new Error(`${model} is not in the price table: give --price-in and --price-out (0 and 0 for a model on your own machine)`);
  const price = priceFor(model, { ...(priceIn !== undefined ? { inPerM: priceIn } : {}), ...(priceOut !== undefined ? { outPerM: priceOut } : {}) });
  const worst = reqs.reduce((s, r) => s + worstCaseUsd(r.body, price), 0);
  say(`${reqs.length} calls of ${model} at ${dry ? "no server (dry run: nothing is sent)" : url}; at most $${worst.toFixed(2)} if nothing is cached and every reply is full length; cap $${totalUsd.toFixed(2)}.`);
  if (dry) { say(`the first request, last message only: ${JSON.stringify(reqs[0]?.body.messages.at(-1)).slice(-420)}`); say(`tools in the request: ${reqs[0]?.body.tools ? reqs[0].body.tools.length : "none (removed)"}`); return { rows: [], spent: 0, failures: [], stopped: false }; }
  const key = keyFor(url, keyEnv, env);
  if (!key) throw new Error("name the environment variable that holds the key with --api-key-env (a server on this machine needs none)");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "run.json"), JSON.stringify({ model, providerUrl: url, samples: reqs.length, totalUsd, price, ...meta }, null, 1) + "\n");
  const file = join(out, "answers.jsonl"); if (!existsSync(file)) writeFileSync(file, "");
  let spent = 0, inflight = 0, stopped = false, next = 0, flattened = false; const rows = [], failures = [];
  const worker = async () => {
    while (next < reqs.length && !stopped) {
      const r = reqs[next++], bound = worstCaseUsd(r.body, price);
      if (spent + inflight + bound > totalUsd) { stopped = true; say(`stopped at the cap: $${spent.toFixed(3)} spent`); break; }
      inflight += bound;
      let reply;
      try {
        try { reply = await send(url, key, flattened ? flattenToolBlocks(r.body) : r.body, anthropic, { fetchImpl }); }
        catch (e) { // a server may refuse tool blocks in a request that defines no tools: say so, write the history out as text, and go on
          if (flattened || !/answered 400/.test(e.message) || !/tool/i.test(e.message)) throw e;
          flattened = true; say("the server refused tool blocks in a request with no tools: the history is written out as text from here on (the answers are of a slightly different prompt; this is recorded in run.json)");
          reply = await send(url, key, flattenToolBlocks(r.body), anthropic, { fetchImpl });
        }
      } catch (e) { inflight -= bound; failures.push(e.message); if (failures.length >= 6) { stopped = true; say(`stopped after 6 failed calls; the first: ${failures[0]}`); } continue; }
      inflight -= bound;
      const u = reply.usage ?? {}, usd = costUsd(u.input_tokens ?? 0, u.output_tokens ?? 0, price, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0);
      spent += usd;
      const row = { moment: r.moment, agent: r.agent, sample: r.i, text: replyText(reply).slice(0, 2000), stop: reply.stop_reason, ...(Number.isFinite(u.output_tokens) ? { outTok: u.output_tokens } : {}), usd: Math.round(usd * 1e6) / 1e6, ...(rowOf ? rowOf(r, reply) : {}) };
      rows.push(row); appendFileSync(file, JSON.stringify(row) + "\n");
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
  if (flattened) writeFileSync(join(out, "run.json"), JSON.stringify({ model, providerUrl: url, samples: reqs.length, totalUsd, price, ...meta, flattenedToolBlocks: true }, null, 1) + "\n");
  return { rows, spent, failures, stopped, flattened };
}

/** The board of every recorded moment, by "agent@turn" (first-offer and retry moments), for reading saved answers again. */
export function boardsByMoment(captures) {
  const m = loadMoments(captures), out = new Map();
  for (const c of [...m.first, ...m.retry]) out.set(`${c.agent}@${c.turn}`, boardOf(c));
  return out;
}
