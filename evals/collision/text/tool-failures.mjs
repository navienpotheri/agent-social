// A validity check for every model: can it call the tools at all? Share of answers or turns with no parseable tool call, an unknown tool name, malformed arguments, a reply cut at the cap, or an empty reply
// (evals/collision/text/READING.md, section "tool-failures.mjs"). A model that "crowds less" because it cannot call tools must be visible.
//   node evals/collision/text/tool-failures.mjs <root> [--out <folder>]     <root> holds battery folders (<label>/samples.jsonl) and/or live runs (<label>/.../cohort-*)
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadMoments } from "../probe.mjs";
import { f1, group, readJsonl, showProp, tools } from "./common.mjs";
import { NOT_MONEY, cli } from "./runset.mjs";

export const MAX_SHARE = 0.1;
const bare = (n) => String(n ?? "").replace(/^mcp__society__/, "");
export const KINDS = [["noCall", "no parseable tool call"], ["unknownTool", "an unknown tool name"], ["malformed", "malformed arguments"], ["cut", "a reply cut at the cap"], ["empty", "an empty reply"]];
const empty = () => ({ n: 0, noCall: 0, unknownTool: 0, malformed: 0, cut: 0, empty: 0 });

/** The battery's saved answers of one model. A call's arguments are not saved, so "malformed" here is an offer that named a job id that was not on the page. */
export function fromSamples(rows, known = new Set(loadMoments().tools.map((t) => bare(t.name)))) {
  const c = empty();
  for (const r of rows) {
    c.n++;
    const calls = r.calls ?? (r.offered ? ["offer_on_job"] : []);
    if (!calls.length) c.noCall++;
    if (calls.some((n) => !known.has(bare(n)))) c.unknownTool++;
    if (r.offered && r.job === "a job id that was not shown") c.malformed++;
    if (r.stop === "max_tokens" || r.stop === "length") c.cut++;
    if (!calls.length && !r.said && !(r.outTok > 0 && r.stop === "max_tokens")) c.empty++;
  }
  return c;
}
/** One saved turn: { request, reply } in the Messages API's shapes. */
export function judgeTurn(turn, fallbackKnown) {
  const reply = turn.reply ?? {}, blocks = Array.isArray(reply.content) ? reply.content : [], uses = blocks.filter((b) => b.type === "tool_use"), text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  const specs = new Map((turn.request?.tools ?? []).map((t) => [bare(t.name), t.input_schema ?? t.parameters])), known = specs.size ? new Set(specs.keys()) : fallbackKnown;
  const r = { noCall: !uses.length, unknownTool: !!known && uses.some((b) => !known.has(bare(b.name))), cut: reply.stop_reason === "max_tokens" || reply.stop_reason === "length", empty: !uses.length && !text };
  r.malformed = uses.some((b) => { if (b.input === null || typeof b.input !== "object" || Array.isArray(b.input)) return true; const req = specs.get(bare(b.name))?.required ?? []; return req.some((k) => b.input[k] === undefined); });
  return r;
}
export function fromTurns(turns, fallbackKnown) { const c = empty(); for (const t of turns) { const j = judgeTurn(t, fallbackKnown); c.n++; for (const [k] of KINDS) if (j[k]) c[k]++; } return c; }
/** A live run without saved turns: a model turn with no tool call after it is "no parseable call" (a guess); a call refused as bad_input is "malformed". */
export function fromTrace(events) {
  const c = empty(), called = new Set(tools(events).map((e) => `${e.agent}|${e.turn}`));
  for (const e of events) if (e.t === "model") { c.n++; if (!called.has(`${e.agent}|${e.turn}`)) c.noCall++; }
  for (const e of tools(events)) if (e.refused === "bad_input") c.malformed++;
  return c;
}
const add = (a, b) => { for (const k of Object.keys(a)) a[k] += b[k] ?? 0; return a; };
const flagged = (c) => KINDS.filter(([k]) => c.n && c[k] / c.n > MAX_SHARE).map(([, name]) => name);

/** For one root: { label -> { battery, turns, trace } } counts. */
export function read(runs, root) {
  const out = new Map(), get = (l) => out.get(l) ?? out.set(l, { battery: null, turns: null, trace: null, traceRuns: 0 }).get(l);
  if (existsSync(root)) for (const name of readdirSync(root).sort()) { const f = join(root, name, "samples.jsonl"); if (existsSync(f) && !name.includes(".old-")) get(name).battery = fromSamples(readJsonl(f)); }
  const known = new Set(loadMoments().tools.map((t) => bare(t.name)));
  for (const [label, rs] of group(runs, (r) => r.label)) {
    const g = get(label);
    for (const r of rs) {
      const agentsDir = join(r.dir, "agents"), saved = existsSync(agentsDir) ? readdirSync(agentsDir).map((a) => join(agentsDir, a, "turns.jsonl")).filter(existsSync) : [];
      const start = r.events.find((e) => e.t === "start"), kn = start?.tools ? new Set(start.tools.map(bare)) : known;
      if (saved.length) g.turns = add(g.turns ?? empty(), fromTurns(saved.flatMap((f) => readJsonl(f)), kn));
      else { g.trace = add(g.trace ?? empty(), fromTrace(r.events)); g.traceRuns++; }
    }
  }
  return out;
}
const cell = (c, k) => (c ? showProp(c[k], c.n) : "-");
export function build(runs, root) {
  const data = read(runs, root), L = ["# Can the models call the tools?", "", NOT_MONEY + " How this is read and what it cannot show: evals/collision/text/READING.md (section tool-failures.mjs). A model is flagged for care when more than 10% of its answers fall in one of these.", ""], json = {};
  if (!data.size) L.push("No battery folder and no run was found.", "");
  for (const [label, g] of data) {
    json[label] = g;
    L.push(`## ${label}`, "");
    for (const [src, c, what] of [["battery", g.battery, "the battery's saved answers"], ["turns", g.turns, "recorded turns of live runs (turns.jsonl)"], ["trace", g.trace, `the trace of ${g.traceRuns} live run(s) (no saved turns: a turn with no tool call after it is a guess at "no parseable call")`]]) {
      if (!c) continue;
      const f = flagged(c);
      L.push(`**${what}**: ${c.n} answers or turns.${f.length ? ` **READ WITH CARE: more than 10% show ${f.join("; ")}. A low pile-up from this model may be a fact about the harness, not about its choices.**` : ""}`, "", "| Failure | Share |", "|---|---|", ...KINDS.filter(([k]) => src !== "trace" || k === "noCall" || k === "malformed").map(([k, name]) => `| ${name} | ${cell(c, k)} |`), "");
    }
  }
  L.push("## What this cannot show", "", "- A call that is well formed and wrong (the wrong job) is not a failure here.", "- The battery's saved answers do not keep the arguments, so \"malformed\" there means an offer that named a job id not on the page; the turns and the trace say more.", "- For a trace without turns.jsonl a turn with no tool call may be a choice to rest or to write text. The share is an upper bound on what the model could not parse.", "- Overlaps: an answer cut at the cap also has no parseable call and may be empty; each column counts it.", "");
  return { md: L.join("\n") + "\n", json };
}
await cli(import.meta.url, "tool-failures", build);
