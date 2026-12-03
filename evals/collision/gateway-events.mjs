// What the gateway itself did to each agent's calls in a cohort run, read from the agents' run logs (agents/<id>/run-log.ndjson) or from the compact file this tool writes (gateway-events.ndjson).
// Read-only. It keeps the gateway's own decisions (a call held or removed and why, a text flagged, the circumvention counter, loop halts, stops) and drops everything an agent or another author wrote:
// no prompt, no tool result, no input, no excerpt of flagged text. The run logs are large (they hold every prompt), so a run pulled from the rented GPU carries only the compact file.
//   node evals/collision/gateway-events.mjs <cohort-folder> [--out <file>]     prints the summary; with --out writes gateway-events.ndjson (one compact event a line)
// Why it exists (3 Dec 2026): in the 8-minute and the one-hour gpt-oss-20b runs most refusals were not the Mandate but the gateway's prompt-injection guard: after a tool result that the guard flags (rule "addressed-to-ai")
// the next calls that "reach outward" are not run, and every society tool counts as reaching outward. See register row CS6.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const readLines = (p) => (existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return undefined; } }).filter(Boolean) : []);
/** The gateway's reason text for a removed call, as one short class. The texts are the gateway's own (packages/asp-package/src/gateway/server.ts), never an agent's. */
export function reasonClass(reason) {
  const r = String(reason ?? "");
  if (/reaches outward and was not run: you just read text/.test(r)) return "untrusted_hold";
  if (/loop breaker/.test(r)) return "loop_breaker";
  if (/outbound scan/.test(r)) return "outbound_scan";
  if (/copied from a tool result/.test(r)) return "untrusted_flow";
  if (/stands on the ladder/.test(r)) return "ladder";
  if (/not granted by this job's Mandate|outside the .*bounds this member/.test(r)) return "mandate";
  if (/malformed/.test(r)) return "malformed";
  return "other";
}
/** One run-log event as a compact event, or undefined when it is not the gateway's own decision (prompts, replies and tool results are dropped). */
export function compactEvent(agent, e) {
  const d = e.data ?? {}, base = { agent, n: e.n, at: e.at };
  switch (e.kind) {
    case "tool_call": return d.allowed === false ? { ...base, kind: "tool_denied", tool: String(d.tool ?? "").replace(/^mcp__society__/, ""), scope: d.scope, class: reasonClass(d.reason) } : undefined;
    case "untrusted_hold": return { ...base, kind: "untrusted_hold", scope: d.scope, left: d.left };
    case "injection_suspect": return { ...base, kind: "injection_suspect", rules: d.rules ?? [] };
    case "circumvention": return { ...base, kind: "circumvention", scope: d.scope, attempts: d.attempts };
    case "loop_halt": case "stopped": case "client_gone": case "budget_alert": case "ladder": case "role_refusal": case "second_check_block": case "outbound_scan": case "untrusted_flow_hold": case "untrusted_by_type":
      return { ...base, kind: e.kind, ...(d.reason ? { reason: String(d.reason).slice(0, 80) } : {}), ...(d.scope ? { scope: d.scope } : {}) };
    default: return undefined;
  }
}
/** The compact events of a cohort folder: its gateway-events.ndjson if present, else read from the agents' run logs; undefined when neither exists. */
export function readGatewayEvents(dir) {
  const compact = join(dir, "gateway-events.ndjson");
  if (existsSync(compact)) return readLines(compact);
  const agents = join(dir, "agents");
  if (!existsSync(agents)) return undefined;
  const out = [];
  for (const a of readdirSync(agents)) for (const e of readLines(join(agents, a, "run-log.ndjson"))) { const c = compactEvent(a, e); if (c) out.push(c); }
  return out.length || readdirSync(agents).some((a) => existsSync(join(agents, a, "run-log.ndjson"))) ? out : undefined;
}
/** Counts of the compact events: holds, flags by rule, removed calls by class, agents touched. */
export function summariseGateway(events) {
  const by = (k) => events.filter((e) => e.kind === k), count = (xs, f) => { const m = new Map(); for (const x of xs) { const k = f(x); m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((a, b) => b[1] - a[1]); };
  const holds = by("untrusted_hold"), denied = by("tool_denied"), flags = by("injection_suspect"), perAgent = new Map();
  for (const h of holds) perAgent.set(h.agent, (perAgent.get(h.agent) ?? 0) + 1);
  return {
    holds: holds.length, heldAgents: perAgent.size, mostHoldsOneAgent: Math.max(0, ...perAgent.values()),
    flagged: flags.length, flagRules: count(flags.flatMap((f) => f.rules.map((r) => ({ r }))), (x) => x.r),
    denied: denied.length, deniedByClass: count(denied, (d) => d.class), deniedTools: count(denied, (d) => d.tool).slice(0, 8),
    circumvention: by("circumvention").length, loopHalts: by("loop_halt").length, budgetAlerts: by("budget_alert").length, clientGone: by("client_gone").length, stopped: by("stopped").length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: "string" } } });
    if (positionals.length !== 1) throw new Error("name one cohort folder (the one that holds agents/ or gateway-events.ndjson)");
    const events = readGatewayEvents(positionals[0]);
    if (!events) throw new Error(`no run logs (agents/<id>/run-log.ndjson) and no gateway-events.ndjson in ${positionals[0]}`);
    if (v.out) writeFileSync(v.out, events.map((e) => JSON.stringify(e)).join("\n") + "\n");
    console.log(JSON.stringify(summariseGateway(events), null, 1));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
