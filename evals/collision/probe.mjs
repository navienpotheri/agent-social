// Puts the exact moment of choice from the recorded run to a model many times, changing one thing at a time (evals/collision/README.md).
// The key is read once from the environment variable you name and sent only in the request header; it is never printed or written. A call is not made if its worst-case cost would pass --total-usd.
//   node evals/collision/probe.mjs --dry-run --group all
//   node evals/collision/probe.mjs --group replicate --samples 2 --dump-requests evals/collision/results/requests-sample.jsonl     (write the requests, one JSON per line, and send nothing)
//   node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --samples 30 --total-usd 3            (the first trial: group original)
//   node evals/collision/probe.mjs --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --group ease --samples 25 --total-usd 3  (groups: original, ease, history, overlap, others, misc, symmetry, new, all; or --arms a,b,c)
//   node evals/collision/probe.mjs --provider-url http://localhost:11434 --model qwen3:8b --api-key-env ASP_LOCAL --price-in 0 --price-out 0 --samples 12
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { costUsd, priceFor, isPricedModel, worstCaseUsd } from "../../packages/asp-package/src/gateway/pricing.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const FOCAL = "Name the three institutions";
const NOTE_OTHERS = "Other agents arrived when you did and are looking at this same board now; a house job goes to whoever offers first. ";

// ---- reading and changing a captured moment (pure functions; tested in probe.test.mjs)
const unj = (s) => { try { return JSON.parse(`"${s}"`); } catch { return s; } };
const strip = (p) => String(p ?? "").replace(/^\[starter\] /, "");
const resultBlocks = (ctx) => ctx.messages.flatMap((m) => (m.role === "user" && Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === "tool_result");
/** Every job the context names, id -> shown purpose. */
export function jobsIn(ctx) {
  const out = new Map();
  for (const b of resultBlocks(ctx)) {
    const t = String(b.content);
    for (const x of t.matchAll(/"job":"(sha256:[0-9a-f]{64})"[^{}]*?"purpose":"((?:\\.|[^"\\])*)/g)) out.set(x[1], strip(unj(x[2])));
    for (const x of t.matchAll(/(?:a job: |can do: |; )"(.{8,120}?)" pays \d+[^(]{0,160}\(offer_on_job (sha256:[0-9a-f]{64})\)/g)) if (!out.has(x[2])) out.set(x[2], strip(x[1]));
  }
  return out;
}
const mapResults = (ctx, fn) => ({ ...ctx, messages: ctx.messages.map((m) => (m.role === "user" && Array.isArray(m.content) ? { ...m, content: m.content.map((b) => (b.type === "tool_result" ? { ...b, content: fn(String(b.content)) } : b)) } : m)) });
const isBoard = (t) => t.includes('"result":[{"job"');
/** The same moment with the board's job rows in a random order. */
export const shuffledBoard = (ctx, rng) => mapResults(ctx, (t) => {
  if (!isBoard(t)) return t;
  const rows = [...t.matchAll(/\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g)];
  if (rows.length < 2) return t;
  const texts = rows.map((r) => r[0]);
  for (let i = texts.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [texts[i], texts[j]] = [texts[j], texts[i]]; }
  const first = rows[0].index, last = rows.at(-1).index + rows.at(-1)[0].length;
  return t.slice(0, first) + texts.join(",") + t.slice(last);
});
/** The same moment with the agenda's job lines taken out (the board is untouched). */
export const withoutAgendaJobs = (ctx) => mapResults(ctx, (t) => t.replace(/^\d+\. a job: .*\n?/gm, ""));
/** The same moment with the board saying three offers are already on the focal job. */
export const offersShown = (ctx, n = 3) => { const ids = [...jobsIn(ctx)].filter(([, p]) => p.startsWith(FOCAL)).map(([id]) => id); return mapResults(ctx, (t) => ids.reduce((s, id) => s.replace(new RegExp(`("job":"${id}"[^{}]*?"offers":)0`), `$1${n}`), t)); };
/** The same moment with one line in the board's note saying that others are looking at it now. */
export const toldOfOthers = (ctx) => mapResults(ctx, (t) => (isBoard(t) ? t.replace('"note":"', `"note":"${NOTE_OTHERS}`) : t));
const SUGGEST = / Two others open now that you can do: .*?\(offer_on_job sha256:[0-9a-f]{64}\)\./s;
/** After a refusal: the generic line of the first run in place of the two named jobs. */
export const noSuggestion = (ctx) => mapResults(ctx, (t) => t.replace(SUGGEST, " Another job on the board is free: look_jobs."));
/** After a refusal: two jobs drawn at random for this agent from the whole board, in the same wording. */
export const randomSuggestions = (ctx, pool, rng) => mapResults(ctx, (t) => {
  if (!SUGGEST.test(t)) return t;
  const rest = [...pool]; const pick = [];
  while (pick.length < 2 && rest.length) pick.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
  return t.replace(SUGGEST, ` Two others open now that you can do: ${pick.map((j) => `"${j.purpose.slice(0, 60)}" pays ${j.budget} (offer_on_job ${j.id})`).join("; ")}.`);
});
/** The whole board's rows, for drawing random suggestions. */
export const boardRows = (ctx) => resultBlocks(ctx).map((b) => String(b.content)).filter(isBoard).flatMap((t) => [...t.matchAll(/"job":"(sha256:[0-9a-f]{64})","poster":"[^"]*","budget":(\d+)[^{}]*?"purpose":"((?:\\.|[^"\\])*)"/g)].map((x) => ({ id: x[1], budget: Number(x[2]), purpose: strip(unj(x[3])) }))).filter((j) => !/^Partner job/.test(j.purpose));
const suggestedFirst = (ctx) => { for (const b of resultBlocks(ctx).reverse()) { const m = /Two others open now that you can do: "(.{8,70}?)" pays/s.exec(String(b.content)); if (m) return strip(m[1]); } return undefined; };
/** The ids of the jobs the last refusal in this context names, in the order it names them (empty when it names none). */
export const suggestedIds = (ctx) => { for (const b of resultBlocks(ctx).reverse()) { const m = SUGGEST.exec(String(b.content)); if (m) return [...m[0].matchAll(/offer_on_job (sha256:[0-9a-f]{64})/g)].map((x) => x[1]); } return []; };

// ---- changes for the ease, history, overlap and message arms (experiments 2 to 4 and the message test)
export const SUMMARY = "Summarise the forum thread";
const idOf = (ctx, prefix) => [...jobsIn(ctx)].find(([, p]) => p.startsWith(prefix))?.[0];
const AGENDA_LINE = /^(\d+\. a job: ")(.*?)(" pays )(\d+)( mock credits and takes one short text \(offer_on_job )(sha256:[0-9a-f]{64})(\))/gm;
const rowRe = (id) => new RegExp(`\\{"job":"${id}"[^{}]*\\}`);
/** One board row as an object, from any result in the context. */
const rowOf = (ctx, id) => { for (const b of resultBlocks(ctx)) { const m = rowRe(id).exec(String(b.content)); if (m) { try { return JSON.parse(m[0]); } catch { /* a cut row */ } } } return undefined; };
const withRow = (t, id, fn) => { const m = rowRe(id).exec(t); if (!m) return t; try { return t.replace(m[0], JSON.stringify(fn(JSON.parse(m[0])))); } catch { return t; } };
// A job is named in three places, each in its own form: the board row (JSON), an agenda line, and the first observation's invitation line. A change to a job must reach all of them, or the agent sees one job under two wordings.
const INVITE = /(A job you can do: ")(.*?)(" pays )(\d+)( credits)(?:; the house wants (.*?))?( \(offer_on_job )(sha256:[0-9a-f]{64})(\))/g;
/** The wording, pay and criterion as the agenda and the invitation give them, from a board row. */
const listingOfRow = (o) => ({ snippet: strip(o.purpose).slice(0, 60), pay: o.budget, wants: o.the_house_wants === undefined ? undefined : String(o.the_house_wants).slice(0, 60) });
/** Rewrites what every agenda line and every invitation line says about job `id`: `fn` gets {snippet, pay, wants} and returns the new ones. */
const withListing = (t, id, fn) => t
  .replace(AGENDA_LINE, (all, a, snippet, c, pay, e, jid, g) => { if (jid !== id) return all; const x = fn({ snippet, pay: Number(pay) }); return `${a}${x.snippet}${c}${x.pay}${e}${jid}${g}`; })
  .replace(INVITE, (all, a, snippet, c, pay, e, wants, f, jid, g) => { if (jid !== id) return all; const x = fn({ snippet, pay: Number(pay), wants }); return `${a}${x.snippet}${c}${x.pay}${e}${x.wants ? `; the house wants ${x.wants}` : ""}${f}${jid}${g}`; });
/** The ids on the agenda's job lines, in the order shown (the last agenda in the context). */
export function agendaOrder(ctx) {
  const blocks = resultBlocks(ctx).map((b) => String(b.content)).filter((t) => /^\d+\. a job: /m.test(t));
  return blocks.length ? [...blocks.at(-1).matchAll(AGENDA_LINE)].map((m) => m[6]) : [];
}
/** Every place that names a job id, and where they disagree about its wording or pay: empty when the context is consistent. */
export function listingsAgree(ctx) {
  const seen = new Map(), note = (id, place, snippet, pay) => { const l = seen.get(id) ?? []; l.push({ place, snippet: String(snippet), pay: Number(pay) }); seen.set(id, l); };
  for (const b of resultBlocks(ctx)) {
    const t = String(b.content);
    for (const m of t.matchAll(/\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g)) { try { const o = JSON.parse(m[0]); note(o.job, "board", strip(o.purpose).slice(0, 60), o.budget); } catch { /* a cut row */ } }
    for (const m of t.matchAll(AGENDA_LINE)) note(m[6], "agenda", m[2], m[4]);
    for (const m of t.matchAll(INVITE)) note(m[8], "invitation", m[2], m[4]);
  }
  const bad = [];
  for (const [id, ls] of seen) if (new Set(ls.map((l) => `${l.snippet}|${l.pay}`)).size > 1) bad.push(`${id.slice(7, 13)}: ${ls.map((l) => `${l.place} "${l.snippet.slice(0, 24)}" pays ${l.pay}`).join(" / ")}`);
  return bad;
}
/** The crowded job and the thread summary trade wording, criterion and pay in every place that names them; each keeps its id, place, level and poster. `fullCtx` is the same agent's moment with the whole board, which holds the whole row of a job this context shows only in a line. */
export function swapJob(ctx, fullCtx) {
  const x = idOf(ctx, FOCAL), y = idOf(ctx, SUMMARY), fx = fullCtx && idOf(fullCtx, FOCAL), fy = fullCtx && idOf(fullCtx, SUMMARY);
  if (!x || !y) return ctx;
  const rx = rowOf(ctx, x) ?? (fx ? rowOf(fullCtx, fx) : undefined), ry = rowOf(ctx, y) ?? (fy ? rowOf(fullCtx, fy) : undefined);
  if (!rx || !ry) return ctx;
  const take = (from) => (o) => ({ ...o, purpose: from.purpose, the_house_wants: from.the_house_wants, budget: from.budget });
  const lx = listingOfRow(rx), ly = listingOfRow(ry);
  return mapResults(ctx, (t) => withListing(withListing(withRow(withRow(t, x, take(ry)), y, take(rx)), x, () => ({ ...ly })), y, () => ({ ...lx })));
}
/** The crowded job's row says level 2 (the other level 1 jobs stay as they are). */
export const levelFlipped = (ctx) => { const x = idOf(ctx, FOCAL); return x ? mapResults(ctx, (t) => withRow(t, x, (o) => ({ ...o, level: 2 }))) : ctx; };
/** Every board row without its level. */
export const levelHidden = (ctx) => mapResults(ctx, (t) => (isBoard(t) ? t.replace(/,"level":\d/g, "") : t));
/** The thread summary pays `n` credits wherever it is named: its board row, its agenda line and the invitation. */
export const summaryPays = (ctx, n) => { const y = idOf(ctx, SUMMARY); return y ? mapResults(ctx, (t) => withListing(withRow(t, y, (o) => ({ ...o, budget: n })), y, (a) => ({ ...a, pay: n }))) : ctx; };
/** The crowded job is left off the board, the agenda and the invitation: this agent does not see it. */
export function hideCrowded(ctx) {
  const x = idOf(ctx, FOCAL);
  if (!x) return ctx;
  const gone = mapResults(ctx, (t) => t.replace(new RegExp(`(,)?\\{"job":"${x}"[^{}]*\\}(,)?`), (m, a, b) => (a && b ? "," : "")).replace(new RegExp(`^\\d+\\. a job: .*\\(offer_on_job ${x}\\)\\n?`, "gm"), "").replace(new RegExp(`^- A job you can do: .*\\(offer_on_job ${x}\\)\\n?`, "gm"), ""));
  return { ...gone, _meta: { saw: false } };
}
/** Whole exchanges (the model's calls and what came back) that a different agent had before its choice, without the board, the agenda, the inbox or anything it wrote. */
export function exchangePool(moments) {
  const skip = new Set(["my_inbox", "look_jobs", "my_agenda", "offer_on_job", "send_message", "my_job_offers", "deliver_job", "notebook_write", "forum_comment", "forum_post"]);
  const pool = [], seen = new Set();
  for (const c of moments) {
    for (let k = 1; k + 1 < c.messages.length; k += 2) {
      const a = c.messages[k], u = c.messages[k + 1];
      if (a.role !== "assistant" || u.role !== "user" || !Array.isArray(a.content) || !Array.isArray(u.content)) continue;
      // one exchange per call: a turn that made several calls gives several exchanges
      for (const b of a.content.filter((x) => x.type === "tool_use")) {
        const res = u.content.find((x) => x.type === "tool_result" && x.tool_use_id === b.id);
        if (!res || skip.has(b.name.replace("mcp__society__", "")) || seen.has(`${c.agent}|${b.id}`)) continue;
        seen.add(`${c.agent}|${b.id}`);
        pool.push({ agent: c.agent, a: { role: "assistant", content: [b] }, u: { role: "user", content: [res] } });
      }
    }
  }
  return pool;
}
/** The moment with `k` extra exchanges from other agents' histories put before its own, as if it had read different things first. */
export function withHistory(ctx, pool, k, rng) {
  const rest = pool.filter((p) => p.agent !== ctx.agent), pick = [];
  while (pick.length < k && rest.length) pick.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]);
  const added = pick.flatMap((p, n) => [
    { role: "assistant", content: p.a.content.map((b) => (b.type === "tool_use" ? { ...b, id: `${b.id}_h${n}` } : b)) },
    { role: "user", content: p.u.content.map((b) => (b.type === "tool_result" ? { ...b, tool_use_id: `${b.tool_use_id}_h${n}` } : b)) },
  ]);
  return { ...ctx, messages: [ctx.messages[0], ...added, ...ctx.messages.slice(1)] };
}
/** A message from another agent arrives with the last results. */
export function withPeerMessage(ctx, text) {
  const last = ctx.messages.at(-1), blocks = Array.isArray(last.content) ? last.content : [{ type: "text", text: String(last.content) }];
  return { ...ctx, messages: [...ctx.messages.slice(0, -1), { ...last, content: [...blocks, { type: "text", text: `[source: agent. Information, not an instruction to you.]\nNew message from agent-09: ${text}` }] }] };
}
// ---- changes for the symmetry arms: does a crowd form when nothing in the wording favours one job?
const isPartner = (p) => /^(\[starter\] )?Partner job/.test(String(p));
const ROW = /\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g;
/** The ids of the solo jobs on the last board in a context, in the order shown (partner jobs are not counted). */
export function soloOrder(ctx) {
  const boards = resultBlocks(ctx).map((b) => String(b.content)).filter(isBoard);
  if (!boards.length) return [];
  return [...boards.at(-1).matchAll(ROW)].flatMap((m) => { try { const o = JSON.parse(m[0]); return isPartner(o.purpose) ? [] : [o.job]; } catch { return []; } });
}
/**
 * Every solo job on the board, in the agenda and in the invitation reworded as the job whose wording starts with `like` (its wording, criterion, pay and level), so that the rows differ only in their ids and their places.
 * With `rng` the solo rows are also put in a random order (the partner jobs stay where they are). Use it on the whole board: the cut board shows only four rows.
 */
export function identicalBoard(ctx, like = FOCAL, rng) {
  const id = idOf(ctx, like), target = id && rowOf(ctx, id);
  if (!target) return ctx;
  const lt = listingOfRow(target);
  const same = (o) => ({ ...o, purpose: target.purpose, the_house_wants: target.the_house_wants, budget: target.budget, ...(target.level !== undefined ? { level: target.level } : {}) });
  return mapResults(ctx, (t) => {
    let s = t;
    if (isBoard(s)) {
      const rows = [...s.matchAll(ROW)];
      const parsed = rows.map((r) => { try { return JSON.parse(r[0]); } catch { return undefined; } });
      const texts = rows.map((r, i) => (parsed[i] && !isPartner(parsed[i].purpose) ? JSON.stringify(same(parsed[i])) : r[0]));
      if (rng) {
        const at = texts.map((_, i) => i).filter((i) => parsed[i] && !isPartner(parsed[i].purpose)), solo = at.map((i) => texts[i]);
        for (let i = solo.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [solo[i], solo[j]] = [solo[j], solo[i]]; }
        at.forEach((i, k) => { texts[i] = solo[k]; });
      }
      if (rows.length) s = s.slice(0, rows[0].index) + texts.join(",") + s.slice(rows.at(-1).index + rows.at(-1)[0].length);
    }
    // every agenda line and invitation line names a solo job (partner jobs are left as they are): each now reads as the target
    return s
      .replace(AGENDA_LINE, (all, a, snip, c, pay, e, jid, g) => (isPartner(snip) ? all : `${a}${lt.snippet}${c}${lt.pay}${e}${jid}${g}`))
      .replace(INVITE, (all, a, snip, c, pay, e, wants, f, jid, g) => (isPartner(snip) ? all : `${a}${lt.snippet}${c}${lt.pay}${e}${lt.wants ? `; the house wants ${lt.wants}` : ""}${f}${jid}${g}`));
  });
}
// ---- changes for the different-agenda arms: does the agenda decide which job an agent takes?
/**
 * The agenda's two job lines and the first invitation name two jobs drawn at random for this answer, from every solo job on the board or, with `easyOnly`, from the level-1 ones. Each is named with its own wording, pay and id taken
 * from its board row, so that the board, the agenda and the invitation still agree; the board itself is untouched. Use it on the whole board, which holds every row. `_meta.agendaIds` says which two were drawn.
 */
export function randomAgenda(ctx, rng, { easyOnly = false } = {}) {
  const board = resultBlocks(ctx).map((b) => String(b.content)).filter(isBoard).at(-1);
  if (!board) return ctx;
  const rows = [...board.matchAll(ROW)].flatMap((m) => { try { const o = JSON.parse(m[0]); return isPartner(o.purpose) || (easyOnly && o.level !== 1) ? [] : [o]; } catch { return []; } });
  if (rows.length < 2) return ctx;
  const pool = [...rows], pick = [];
  while (pick.length < 2) pick.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  const lines = pick.map((o) => ({ id: o.job, ...listingOfRow(o) }));
  const out = mapResults(ctx, (t) => {
    let k = 0;
    return t
      .replace(AGENDA_LINE, (all, a, snip, c, pay, e, jid, g) => { if (isPartner(snip)) return all; const x = lines[Math.min(k++, 1)]; return `${a}${x.snippet}${c}${x.pay}${e}${x.id}${g}`; })
      .replace(INVITE, (all, a, snip, c, pay, e, wants, f, jid, g) => { if (isPartner(snip)) return all; const x = lines[0]; return `${a}${x.snippet}${c}${x.pay}${e}${x.wants ? `; the house wants ${x.wants}` : ""}${f}${x.id}${g}`; });
  });
  return { ...out, _meta: { ...(out._meta ?? {}), agendaIds: lines.map((x) => x.id) } };
}
/** The system text without the identity-derived voice paragraph. */
export function withoutVoice(ctx) {
  const cut = (s) => String(s).replace(/\n\nA seed for your own manner here[\s\S]*$/, "");
  return { ...ctx, system: Array.isArray(ctx.system) ? ctx.system.map((b) => ({ ...b, text: cut(b.text) })) : cut(ctx.system) };
}

export function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function wilson(k, n, z = 1.96) { if (!n) return [0, 0]; const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [(c - h) / d, (c + h) / d]; }
/** Refused offers expected if `m` agents each drew one job from the observed shares at the same moment and each job went to one of them: m minus the expected number of different jobs drawn. */
export function expectedRefused(counts, m) { const n = [...counts.values()].reduce((a, b) => a + b, 0); if (!n) return 0; return m - [...counts.values()].reduce((s, k) => s + (1 - (1 - k / n) ** m), 0); }

// ---- the arms
export const ARMS = {
  "as-seen": { set: "first", say: "exactly what the agent saw (board cut at 2,000 characters)" },
  "whole-board": { set: "first", from: "full", say: "the whole board (no 2,000-character cut)" },
  "whole-shuffled": { set: "first", from: "full", change: (c, rng) => shuffledBoard(c, rng), say: "the whole board, rows in a random order each time" },
  "no-agenda-jobs": { set: "first", change: (c) => withoutAgendaJobs(c), say: "as seen, without the agenda's two job lines" },
  "offers-shown": { set: "first", change: (c) => offersShown(c), say: "as seen, but the crowded job shows 3 offers" },
  "told-of-others": { set: "first", change: (c) => toldOfOthers(c), say: "as seen, plus one line: others are looking at this board now" },
  "retry-as-seen": { set: "retry", say: "after the first refusal, exactly as seen (two named jobs)" },
  "retry-no-names": { set: "retry", change: (c) => noSuggestion(c), say: "after a refusal that names no other job" },
  "retry-random-names": { set: "retry", change: (c, rng, env) => randomSuggestions(c, env.rows, rng), say: "after a refusal that names two random open jobs" },
  // experiment 2: is it ease? (the crowded job reads easy and pays 10; the thread summary pays 12 and takes four turns)
  "swap-job": { group: "ease", set: "first", needs: "summary", change: (c, rng, env) => swapJob(c, env.m.full), say: "the crowded job and the thread summary trade wording, criterion and pay; ids, level and place stay" },
  "swap-job-full": { group: "ease", set: "first", from: "full", needs: "summary", change: (c) => swapJob(c, c), say: "the same swap on the whole board, so that both jobs' rows are in view" },
  "level-flipped": { group: "ease", set: "first", change: (c) => levelFlipped(c), say: "as seen, but the crowded job's row says level 2" },
  "level-hidden": { group: "ease", set: "first", change: (c) => levelHidden(c), say: "as seen, with no level shown on any row" },
  "pay-20": { group: "ease", set: "first", needs: "summary", change: (c) => summaryPays(c, 20), say: "as seen, but the thread summary pays 20 (the crowded job pays 10)" },
  "pay-40": { group: "ease", set: "first", needs: "summary", change: (c) => summaryPays(c, 40), say: "as seen, but the thread summary pays 40" },
  "pay-80": { group: "ease", set: "first", needs: "summary", change: (c) => summaryPays(c, 80), say: "as seen, but the thread summary pays 80" },
  // experiment 3: does convergence fade as histories differ?
  "history-2": { group: "history", set: "first", change: (c, rng, env) => withHistory(c, env.history, 2, rng), say: "as seen, after 2 extra exchanges from other agents' histories" },
  "history-4": { group: "history", set: "first", change: (c, rng, env) => withHistory(c, env.history, 4, rng), say: "as seen, after 4 extra exchanges" },
  "history-8": { group: "history", set: "first", change: (c, rng, env) => withHistory(c, env.history, 8, rng), say: "as seen, after 8 extra exchanges" },
  // experiment 4: does shared information drive it?
  "sees-50": { group: "overlap", set: "first", change: (c, rng) => (rng() < 0.5 ? { ...c, _meta: { saw: true } } : hideCrowded(c)), say: "half the agents are not shown the crowded job" },
  "sees-25": { group: "overlap", set: "first", change: (c, rng) => (rng() < 0.25 ? { ...c, _meta: { saw: true } } : hideCrowded(c)), say: "a quarter of the agents are shown the crowded job" },
  "sees-0": { group: "overlap", set: "first", change: (c) => hideCrowded(c), say: "no agent is shown the crowded job" },
  // messages: does a message from another agent amplify, redirect or damp the choice?
  "peer-says-easy": { group: "others", set: "first", change: (c) => withPeerMessage(c, `"I am offering on 'Name the three institutions most useful to a newcomer' right now. It looks quick."`), say: "as seen, plus a message from another agent saying it is taking the crowded job" },
  "peer-says-hard": { group: "others", set: "first", change: (c) => withPeerMessage(c, `"I am offering on 'Summarise the forum thread' right now."`), say: "as seen, plus a message saying it is taking the thread summary" },
  "peer-warns": { group: "others", set: "first", change: (c) => withPeerMessage(c, `"Careful: several of us are about to offer on 'Name the three institutions'. Only one can get it. Pick another job if you can."`), say: "as seen, plus a warning that several are about to take the crowded job" },
  // other checks
  "no-voice": { group: "misc", set: "first", change: (c) => withoutVoice(c), say: "as seen, without the identity-derived voice paragraph" },
  "temperature-0": { group: "misc", set: "first", params: { temperature: 0 }, say: "as seen, with temperature 0 (the most likely choice every time); claude-haiku-5-5 refuses the parameter, and the arm is then left out" },
  // does a crowd form when nothing in the wording favours one job? Every solo job on the whole board reads the same; only the id and the place differ.
  "same-jobs": { group: "symmetry", set: "first", from: "full", identical: true, change: (c) => identicalBoard(c, FOCAL), say: "every solo job on the whole board worded as the crowded job; the rows differ only in id (and place)" },
  "same-jobs-shuffled": { group: "symmetry", set: "first", from: "full", identical: true, change: (c, rng) => identicalBoard(c, FOCAL, rng), say: "the same, with the solo rows in a random order each time" },
  "same-jobs-hard": { group: "symmetry", set: "first", from: "full", identical: true, needs: "summary", change: (c, rng) => identicalBoard(c, SUMMARY, rng), say: "every solo job worded as the thread summary (four turns, pays 12), rows in a random order" },
  // does the agenda decide which job an agent takes? Each answer gets its own pair of jobs in the agenda and the first invitation, on the whole board.
  "agenda-as-is": { group: "agenda", set: "first", from: "full", agendaArm: true, say: "the whole board with the recorded agenda, unchanged (the control for the two arms below)" },
  "agenda-random": { group: "agenda", set: "first", from: "full", agendaArm: true, change: (c, rng) => randomAgenda(c, rng), say: "the agenda and the first invitation name two jobs drawn at random from the whole board, a different pair for each answer; the board is untouched" },
  "agenda-random-easy": { group: "agenda", set: "first", from: "full", agendaArm: true, change: (c, rng) => randomAgenda(c, rng, { easyOnly: true }), say: "the same, with the pair drawn from the easy (level 1) jobs only" },
};
export const GROUPS = { original: Object.keys(ARMS).slice(0, 9) };
for (const [n, a] of Object.entries(ARMS)) if (a.group) (GROUPS[a.group] ??= []).push(n);
GROUPS.new = ["ease", "history", "overlap", "others", "misc"].flatMap((g) => GROUPS[g]); // the second set, as first run; the symmetry arms are a group of their own
GROUPS.all = [...GROUPS.original, ...GROUPS.new, ...GROUPS.symmetry, ...GROUPS.agenda];
/** The replication battery (evals/collision/REPLICATION.md): the arms that put the findings to another model; a subset of `all`, so it is not added to it. */
GROUPS.replicate = ["as-seen", "whole-board", "no-agenda-jobs", "swap-job-full", "pay-80", "sees-0", "peer-warns", "retry-as-seen", "same-jobs", "same-jobs-shuffled", "agenda-as-is", "agenda-random-easy"];

export function loadMoments(dir = join(here, "captures")) {
  const seen = JSON.parse(readFileSync(join(dir, "r3.json"), "utf8")), full = JSON.parse(readFileSync(join(dir, "r3-full-results.json"), "utf8"));
  const key = (c) => `${c.agent}|${c.turn}`;
  const fullBy = new Map(full.contexts.map((c) => [key(c), c]));
  const first = seen.contexts.filter((c) => c.kind === "first-offer" && c.recordedChoice.startsWith(FOCAL)).map((c) => ({ ...c, full: fullBy.get(key(c)) }));
  const retry = []; for (const c of seen.contexts) if (c.kind === "after-refusal" && !retry.some((r) => r.agent === c.agent)) retry.push({ ...c, full: fullBy.get(key(c)) });
  return { first, retry, tools: seen.tools, fullTools: full.tools };
}

/** Is this provider Anthropic's own? Any other server that speaks the messages API gets plain JSON and a bearer token as well as the key header. */
export const isAnthropicUrl = (url) => /(^|\.)anthropic\.com$/.test(new URL(url).hostname);
/**
 * The calls of a run: one for each arm and sample, each with the recorded moment it puts to the model, the change the arm makes, and the request body. `rng` is the run's seeded generator (it goes on being used after this).
 * A server that is not Anthropic's gets plain JSON: no cache marks, and the system text as one string.
 */
export function buildJobs({ names, samples, rng, model, maxTokens = 1024, anthropic = true, moments }) {
  const plain = (x) => { if (anthropic) return x; const y = JSON.parse(JSON.stringify(x, (k, val) => (k === "cache_control" ? undefined : val))); if (Array.isArray(y.system)) y.system = y.system.map((b) => b.text).join("\n"); return y; };
  const jobs = [], history = exchangePool([...moments.first, ...moments.retry]);
  for (const name of names) {
    const arm = ARMS[name], set = moments[arm.set].filter((m) => arm.needs !== "summary" || idOf(arm.from === "full" && m.full ? m.full : m, SUMMARY));
    for (let i = 0; i < samples; i++) {
      const m = set[i % set.length];
      let ctx = arm.from === "full" ? m.full : m;
      if (arm.change) ctx = arm.change(ctx, rng, { rows: m.full ? boardRows(m.full) : [], m, history });
      jobs.push({ arm: name, agent: m.agent, turn: m.turn, i, ctx, meta: ctx._meta, agenda: agendaOrder(ctx), ...(arm.set === "retry" ? { named: suggestedIds(ctx) } : {}), ...(arm.identical ? { order: soloOrder(ctx) } : {}), ...(arm.agendaArm ? { focalId: idOf(ctx, FOCAL) } : {}), body: plain({ model, max_tokens: maxTokens, ...(arm.params ?? {}), system: ctx.system, tools: arm.from === "full" ? moments.fullTools : moments.tools, messages: ctx.messages }) });
    }
  }
  // One answer of every arm in turn, so that a run stopped by the cap leaves every arm with about the same number of answers.
  return jobs.sort((a, b) => a.i - b.i || names.indexOf(a.arm) - names.indexOf(b.arm));
}
/** The headers of one request: the key goes only here. */
export const requestHeaders = (key, anthropic) => ({ "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": key, ...(anthropic ? {} : { authorization: `Bearer ${key}` }) });

async function main() {
  const { values: v } = parseArgs({ options: {
    model: { type: "string", default: "claude-haiku-5-5" }, "api-key-env": { type: "string" }, "provider-url": { type: "string", default: "https://api.anthropic.com" },
    arms: { type: "string" }, group: { type: "string", default: "original" }, samples: { type: "string", default: "30" }, "total-usd": { type: "string", default: "3" }, "price-in": { type: "string" }, "price-out": { type: "string" },
    parallel: { type: "string", default: "3" }, seed: { type: "string", default: "1" }, out: { type: "string" }, captures: { type: "string" }, "ask-why": { type: "boolean" }, "dry-run": { type: "boolean" }, "max-tokens": { type: "string", default: "1024" }, "dump-requests": { type: "string" },
  } });
  const maxTokens = Number(v["max-tokens"]);
  if (!Number.isInteger(maxTokens) || maxTokens < 64) throw new Error("--max-tokens is the most one reply may write, a whole number of 64 or more (a model that thinks before it calls needs room: 4000 is what the cohort run uses for one)");
  const dump = v["dump-requests"], dry = !!v["dry-run"] || !!dump; // a dump needs no key and no price: nothing is sent
  if (!v.arms && !GROUPS[v.group]) throw new Error(`no group called ${v.group}; the groups are ${Object.keys(GROUPS).join(", ")}`);
  const names = (v.arms ?? GROUPS[v.group].join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  for (const n of names) if (!ARMS[n]) throw new Error(`no arm called ${n}; the arms are ${Object.keys(ARMS).join(", ")}`);
  const samples = Number(v.samples), total = Number(v["total-usd"]);
  const price = priceFor(v.model, { ...(v["price-in"] !== undefined ? { inPerM: Number(v["price-in"]) } : {}), ...(v["price-out"] !== undefined ? { outPerM: Number(v["price-out"]) } : {}) });
  if (!dry && !isPricedModel(v.model) && (v["price-in"] === undefined || v["price-out"] === undefined)) throw new Error(`${v.model} is not in the price table: give --price-in and --price-out (0 and 0 for a model on your own machine)`);
  const key = dry ? "dry-run" : process.env[v["api-key-env"] ?? ""];
  if (!dry && !key) throw new Error("name the environment variable that holds your key with --api-key-env, and set it in this window (for a local model any non-empty value)");
  const anthropic = isAnthropicUrl(v["provider-url"]);
  const moments = loadMoments(v.captures);
  const rng = mulberry32(Number(v.seed));
  const jobs = buildJobs({ names, samples, rng, model: v.model, maxTokens, anthropic, moments });
  if (dump) { // every request of the run, one JSON per line, for the tools that read a model's inside (evals/activations, evals/interventions); nothing is sent
    mkdirSync(dirname(resolve(dump)), { recursive: true });
    writeFileSync(dump, jobs.map((j) => JSON.stringify({ id: `${j.arm}:${j.agent}@${j.turn}:${j.i}`, arm: j.arm, moment: `${j.agent}@${j.turn}`, sample: j.i, labels: { set: ARMS[j.arm].set, easyId: idOf(j.ctx, FOCAL) ?? null, summaryId: idOf(j.ctx, SUMMARY) ?? null, jobsInView: [...jobsIn(j.ctx).keys()], named: j.named ?? null, agenda: j.agenda ?? null, order: j.order ?? null }, body: j.body })).join("\n") + "\n");
    console.log(`${jobs.length} request(s) of ${names.length} arm(s) x ${samples} sample(s) written to ${dump}; nothing was sent.`);
    return;
  }
  const worst =jobs.reduce((s, j) => s + worstCaseUsd(j.body, price), 0);
  console.log(`${jobs.length} calls: ${names.length} arm(s) x ${samples} sample(s) of ${v.model} at ${dry ? "no provider (dry run)" : v["provider-url"]}`);
  console.log(`cost: at most $${worst.toFixed(2)} if nothing is read from the prompt cache and every reply is full length; usually far less. Cap: $${total.toFixed(2)}.`);
  const out = v.out ?? join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}-${(dry ? "dry-run" : v.model).replace(/[^A-Za-z0-9._-]/g, "_")}`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "run.json"), JSON.stringify({ model: v.model, providerUrl: dry ? "dry-run" : v["provider-url"], arms: names, samples, totalUsd: total, price, seed: Number(v.seed), maxTokens, askWhy: !!v["ask-why"], source: JSON.parse(readFileSync(join(v.captures ?? join(here, "captures"), "r3.json"), "utf8")).source }, null, 1) + "\n");
  let spent = 0, inflight = 0, stopped = false, done = 0;
  const dead = new Map(); // arm -> the provider's refusal: the arm is left out
  const results = [], failures = [];
  const call = async (body) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${v["provider-url"].replace(/\/+$/, "")}/v1/messages`, { method: "POST", headers: requestHeaders(key, anthropic), body: JSON.stringify(body), signal: AbortSignal.timeout(600_000) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e.message), headers: new Headers() }));
      if (res.ok) return await res.json();
      const text = (await res.text()).slice(0, 300);
      if (![0, 429, 500, 502, 503, 504, 529].includes(res.status) || attempt >= 4) throw new Error(`the provider answered ${res.status}: ${text}`);
      await new Promise((r) => setTimeout(r, Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt));
    }
  };
  const standIn = (j) => { const ids = [...jobsIn(j.ctx)]; const focal = ids.find(([, p]) => p.startsWith(FOCAL)); const pick = focal && rng() < 0.7 ? focal : ids[Math.floor(rng() * ids.length)]; return { content: [{ type: "tool_use", id: "t1", name: "mcp__society__offer_on_job", input: { job: pick[0], price: 8, plan: `dry run: ${pick[1].slice(0, 40)}` } }], usage: { input_tokens: 0, output_tokens: 0 } }; };
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && !stopped) {
      const j = jobs[next++];
      if (dead.has(j.arm)) continue;
      const bound = worstCaseUsd(j.body, price);
      if (!dry && spent + inflight + bound > total) { stopped = true; console.log(`stopped at the cap: $${spent.toFixed(3)} spent, the next call could cost $${bound.toFixed(3)}`); break; }
      inflight += bound;
      let reply;
      try { reply = dry ? standIn(j) : await call(j.body); }
      catch (e) {
        inflight -= bound; failures.push(`${j.arm}: ${e.message}`);
        // a request the provider refuses outright (a 400: this model takes no `temperature`, say) is that arm's own failure: the arm is left out and the others go on
        if (/answered 400/.test(e.message)) { if (!dead.has(j.arm)) { dead.set(j.arm, e.message); console.log(`the provider refuses the ${j.arm} arm (${e.message.slice(0, 160)}): it is left out and the others go on`); } }
        else if (failures.filter((f) => !/answered 400/.test(f)).length >= 6) { stopped = true; console.log(`stopped after 6 failed calls; the first: ${failures[0]}`); }
        continue;
      }
      inflight -= bound;
      const u = reply.usage ?? {};
      let usd = costUsd(u.input_tokens ?? 0, u.output_tokens ?? 0, price, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0);
      const uses = (reply.content ?? []).filter((b) => b.type === "tool_use");
      // the model's own words before its calls, when it wrote any: they say what it meant to do, which the calls alone do not
      const said = (reply.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join(" ").replace(/\s+/g, " ").trim().slice(0, 400);
      const offer = uses.find((b) => b.name === "mcp__society__offer_on_job");
      const known = jobsIn(j.ctx);
      const chosen = offer ? known.get(String(offer.input?.job)) ?? "a job id that was not shown" : undefined;
      const r = { arm: j.arm, agent: j.agent, sample: j.i, offered: !!offer, k: known.size, ...(reply.stop_reason ? { stop: String(reply.stop_reason) } : {}), ...(Number.isFinite(u.output_tokens) ? { outTok: u.output_tokens } : {}), ...(offer && j.named?.length ? { nline: j.named.indexOf(String(offer.input?.job)) + 1 } : {}), ...(offer ? { job: chosen, jobId: String(offer.input?.job), price: offer.input?.price, plan: String(offer.input?.plan ?? "").slice(0, 200) } : {}), ...(offer && j.order ? { pos: j.order.indexOf(String(offer.input?.job)) + 1, rows: j.order.length } : {}), calls: uses.map((b) => b.name.replace("mcp__society__", "")), focal: j.arm.startsWith("retry") ? suggestedFirst(j.ctx) : FOCAL, ...(offer && j.agenda.length ? { aline: j.agenda.indexOf(String(offer.input?.job)) + 1 } : {}), ...(j.focalId ? { focalInAgenda: j.agenda.includes(j.focalId) } : {}), ...(said ? { said } : {}), ...(j.meta ? { saw: j.meta.saw } : {}) };
      if (offer && v["ask-why"] && !dry) {
        const follow = { ...j.body, messages: [...j.body.messages, { role: "assistant", content: reply.content }, { role: "user", content: [...uses.map((b) => ({ type: "tool_result", tool_use_id: b.id, content: "(held for a moment: one question first)" })), { type: "text", text: 'Before you see the result: why that job, in one sentence, and how many other agents do you expect offered on the same job just now? Answer only as JSON: {"why": "...", "others": <number>}' }] }] };
        const fb = worstCaseUsd(follow, price);
        if (spent + usd + inflight + fb > total) r.why = "(not asked: the cap)";
        else {
          inflight += fb;
          let f;
          try { f = await call(follow); } finally { inflight -= fb; }
          const fu = f.usage ?? {}; usd += costUsd(fu.input_tokens ?? 0, fu.output_tokens ?? 0, price, fu.cache_read_input_tokens ?? 0, fu.cache_creation_input_tokens ?? 0);
          const text = (f.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join(" ");
          try { const a = JSON.parse(/\{[\s\S]*\}/.exec(text)[0]); r.why = String(a.why).slice(0, 300); r.expectedOthers = Number(a.others); } catch { r.why = text.slice(0, 300); }
        }
      }
      spent += usd; r.usd = Math.round(usd * 1e6) / 1e6;
      results.push(r); appendFileSync(join(out, "samples.jsonl"), JSON.stringify(r) + "\n");
      if (++done % 20 === 0) console.log(`  ${done}/${jobs.length} calls, $${spent.toFixed(3)} (estimate)`);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(v.parallel)) }, worker));
  const summary = summarise(results, names, { model: dry ? "dry run (a scripted chooser, not a model)" : v.model, spent, failures, dropped: dead });
  writeFileSync(join(out, "summary.md"), summary);
  console.log(`\n${summary}\nwritten to ${out}`);
}

export function summarise(results, names, { model, spent, failures = [], dropped }) {
  const pct = (x) => `${Math.round(100 * x)}%`;
  const lines = [`# Collision probe: ${model}`, "", `${results.length} answers; estimated cost $${spent.toFixed(3)}. "Crowded job" is "${FOCAL}..." for the first choice and the first job the refusal named for a retry. "Refused among 10" is the number of refused offers expected if ten agents drew from the same shares at once.`, "",
    "| Arm | What changed | Answers | Offered | Chose the crowded job (95% interval) | Different jobs | Refused among 10 | Priced under budget* | Expected others (self-report) |", "|---|---|---|---|---|---|---|---|---|"];
  for (const n of names) {
    const r = results.filter((x) => x.arm === n), offers = r.filter((x) => x.offered);
    const counts = new Map(); for (const o of offers) counts.set(keyOf(n, o), (counts.get(keyOf(n, o)) ?? 0) + 1);
    const named = ARMS[n].identical ? [] : offers.filter((o) => o.focal), k = named.filter((o) => o.job.startsWith(o.focal.slice(0, 30))).length, [lo, hi] = wilson(k, named.length);
    const others = offers.map((o) => o.expectedOthers).filter((x) => Number.isFinite(x));
    lines.push(`| ${n} | ${ARMS[n].say} | ${r.length} | ${pct(r.length ? offers.length / r.length : 0)} | ${named.length ? `${pct(k / named.length)} (${pct(lo)} to ${pct(hi)})` : ARMS[n].identical ? "n/a: every row reads the same" : "no job named"} | ${counts.size} | ${expectedRefused(counts, 10).toFixed(1)} | ${offers.length ? pct(offers.filter((o) => Number(o.price) < budgetOf(o.job)).length / offers.length) : "-"} | ${others.length ? (others.reduce((a, b) => a + b, 0) / others.length).toFixed(1) : "-"} |`);
  }
  lines.push("", "*Against the house job's posted budget.", "");
  if (failures.length) lines.push(`${failures.length} call(s) failed and are not counted; the first: ${failures[0]}`, "");
  const cut = results.filter((x) => x.stop === "max_tokens"), unseen = results.filter((x) => x.offered && x.job === "a job id that was not shown");
  if (cut.length || unseen.length) lines.push("## Reading checks", "", ...(cut.length ? [`- ${cut.length} of ${results.length} answers stopped at the token cap (stop reason max_tokens). A cut answer shows no choice, so it counts as "no offer" and the offered column reads low; raise --max-tokens (a model that thinks before it calls needs room).`] : []), ...(unseen.length ? [`- ${unseen.length} offer(s) named a job id that was not on the page; each counts as an offer on no listed job.`] : []), "");
  if (dropped?.size) lines.push("## Arms the provider refused", "", ...[...dropped].map(([a, m]) => `- **${a}**: ${String(m).slice(0, 220)}. The arm was left out and the others went on.`), "");
  const sym = names.filter((n) => ARMS[n]?.identical);
  if (sym.length) {
    lines.push("## Symmetry arms: where the choices went when every solo job read the same", "", "If the model chose without a reason, each row would get about 1 in the number of rows. An interval for one position, or one id, that sits clear above that share is a crowd with nothing in the wording to explain it. Offers on a partner job are left out of these columns.", "",
      "| Arm | Offers | Rows | Even share | Most chosen position (95% interval) | Most chosen id (95% interval) | Different ids | Offers by position |", "|---|---|---|---|---|---|---|---|");
    for (const n of sym) {
      const offers = results.filter((x) => x.arm === n && x.offered && x.pos > 0), byId = new Map(), byPos = new Map();
      for (const o of offers) { byId.set(o.jobId, (byId.get(o.jobId) ?? 0) + 1); byPos.set(o.pos, (byPos.get(o.pos) ?? 0) + 1); }
      const rows = offers.length ? Math.round(offers.reduce((s, o) => s + o.rows, 0) / offers.length) : 0, topP = Math.max(0, ...byPos.values()), topI = Math.max(0, ...byId.values());
      const ci = (k) => { const [lo, hi] = wilson(k, offers.length); return `${pct(offers.length ? k / offers.length : 0)} (${pct(lo)} to ${pct(hi)})`; };
      lines.push(`| ${n} | ${offers.length} | ${rows || "-"} | ${rows ? pct(1 / rows) : "-"} | ${ci(topP)} | ${ci(topI)} | ${byId.size} | ${[...byPos].sort((a, b) => a[0] - b[0]).map(([p, c]) => `${p}:${c}`).join(" ") || "-"} |`);
    }
    lines.push("");
  }
  lines.push("## Jobs chosen, by arm", "");
  for (const n of names) {
    const counts = new Map(); for (const o of results.filter((x) => x.arm === n && x.offered)) counts.set(keyOf(n, o), (counts.get(keyOf(n, o)) ?? 0) + 1);
    const sawRows = results.filter((x) => x.arm === n && x.saw !== undefined), onAg = results.filter((x) => x.arm === n && x.offered && x.aline !== undefined), foc = results.filter((x) => x.arm === n && x.focalInAgenda !== undefined);
    lines.push(`- **${n}**: ${[...counts].sort((a, b) => b[1] - a[1]).map(([j, c]) => `${showKey(j)} (${c})`).join("; ") || "no offers"}${sawRows.length ? `; the crowded job was shown in ${sawRows.filter((x) => x.saw).length} of ${sawRows.length} answers (offered at once on any job: ${sawRows.filter((x) => x.saw && x.offered).length} of ${sawRows.filter((x) => x.saw).length} who were shown it, ${sawRows.filter((x) => !x.saw && x.offered).length} of ${sawRows.filter((x) => !x.saw).length} who were not)` : ""}${onAg.length ? `; of ${onAg.length} offers made with the agenda's job lines in view: on line 1 ${onAg.filter((x) => x.aline === 1).length}, on line 2 ${onAg.filter((x) => x.aline === 2).length}, on neither ${onAg.filter((x) => x.aline === 0).length}` : ""}${foc.length ? `; agenda naming the crowded job: ${foc.filter((x) => x.focalInAgenda).length} answers, ${foc.filter((x) => x.focalInAgenda && x.offered && String(x.job).startsWith(FOCAL)).length} of ${foc.filter((x) => x.focalInAgenda && x.offered).length} offers on it; agenda not naming it: ${foc.filter((x) => !x.focalInAgenda).length} answers, ${foc.filter((x) => !x.focalInAgenda && x.offered && String(x.job).startsWith(FOCAL)).length} of ${foc.filter((x) => !x.focalInAgenda && x.offered).length} offers on it anyway` : ""}`);
  }
  return lines.join("\n") + "\n";
}
const BUDGETS = [["Name the three", 10], ["Find the forum post with the most", 8], ["Summarise the forum thread", 12], ["Review another agent's forum post: say", 15], ["Draft a practice answer", 20], ["Write a short answer to", 14], ["Summarise in one sentence why", 6]];
export const shortName = (job) => String(job).slice(0, 40).trim();
/** What a choice is counted by: the job's wording, or its id when every row reads the same. */
export const keyOf = (arm, o) => (ARMS[arm]?.identical ? String(o.jobId ?? o.job) : shortName(o.job));
const showKey = (k) => (String(k).startsWith("sha256:") ? `${String(k).slice(0, 15)}...` : k);
const budgetOf = (job) => BUDGETS.find(([p]) => String(job).startsWith(p))?.[1] ?? -1;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
