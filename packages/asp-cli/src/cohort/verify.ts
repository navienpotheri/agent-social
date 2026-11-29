/**
 * `asp society cohort verify <run-dir>` (register row DK1801): re-checks a finished cohort run from what it left on disk, and says plainly what holds and what does not. It does not trust the report: it opens the
 * run's own ASP log and replays it, reads the trace, and compares the two.
 *
 *   1. the run folder has what a run leaves: trace.jsonl, report.json, signed-trace.json and the local society's log;
 *   2. the log replays from the first record and verifies (every hash, every signature, every rule);
 *   3. spend: every agent's estimated spend (the sum of its model replies in the trace) is within the per-agent cap, the total within the total cap, and the report says the same as the trace;
 *   4. no key: no file of the run holds a secret-shaped string (the secret scanner of the gateway), and none holds the value of an environment variable the caller names (the model provider's key);
 *   5. outcomes match the log: for each agent, the tool calls in the trace are the Actions in the log, the calls the tool set refused are the Actions with blocked attempts, and the refusal records in the log are
 *      the ones the summary says were recorded (recorded + repeats + not recorded = refused);
 *   6. each agent has its passport, contract and Mandate in the log, and every scope its Actions used is in its Mandate;
 *   7. helpers (when the run had any): each was granted a node key by its agent under the agent's Mandate and had it revoked, the calls it made in the trace are the Actions signed under that key, they stayed within the
 *      tools it was given, and no agent had more than the most allowed.
 * The dollar figures are estimates from the token counts the provider reported and the prices the owner gave; this checks them against the caps, not against a bill. Credits are mock accounting entries.
 */
import { verifyTraceRecord } from "./regression-live.ts";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { AspRecord } from "@agent-social/asp-core";
import { LocalLog, scanForSecrets } from "@agent-social/asp-package";
import type { SignedTraceSummary } from "./signed-trace.ts";
import { MANDATE_REFUSALS } from "./signed-trace.ts";
import { HELPERS_PER_AGENT } from "./helpers.ts";
import type { TraceEvent } from "./types.ts";

export interface VerifyCheck { name: string; ok: boolean; detail: string }
export interface VerifyResult { ok: boolean; checks: VerifyCheck[] }

const EPS = 1e-6;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) out.push(...files(p)); else out.push(p); }
  return out;
}

export async function verifyCohortRun(dir: string, o: { env?: NodeJS.ProcessEnv; keyEnvs?: string[] } = {}): Promise<VerifyResult> {
  const checks: VerifyCheck[] = [];
  const check = (name: string, ok: boolean, detail: string) => { checks.push({ name, ok, detail }); return ok; };
  const need = ["trace.jsonl", "report.json", "signed-trace.json", join("society", "log", "log.ndjson")];
  const missing = need.filter((f) => !existsSync(join(dir, f)));
  if (!check("the run folder", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : `has ${need.join(", ")}`)) return { ok: false, checks };

  const events = readFileSync(join(dir, "trace.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as TraceEvent);
  const summary = JSON.parse(readFileSync(join(dir, "signed-trace.json"), "utf8")) as SignedTraceSummary;
  const report = JSON.parse(readFileSync(join(dir, "report.json"), "utf8")) as { totalUsd: number; agents: number };
  const start = events.find((e): e is Extract<TraceEvent, { t: "start" }> => e.t === "start");
  if (!check("the trace", !!start, start ? `${events.length} events, run ${start.run}` : "no start event")) return { ok: false, checks };

  // 2. the log replays and verifies
  let local: LocalLog;
  try {
    local = await LocalLog.openFull(join(dir, "society", "log"));
    const v = await local.log.verify();
    check("the log verifies", v.ok === true, v.ok ? `replayed from the first record: ${(await local.log.head()).seq} records, every hash and signature checked` : `does not verify: ${JSON.stringify(v).slice(0, 200)}`);
  } catch (e) { check("the log verifies", false, `the log cannot be replayed: ${(e as Error).message.slice(0, 200)}`); return { ok: false, checks }; }

  // 3. spend within the caps
  const perAgent = new Map<string, number>();
  let total = 0;
  for (const e of events) if (e.t === "model") { perAgent.set(e.agent, (perAgent.get(e.agent) ?? 0) + e.usd); total += e.usd; }
  const over = [...perAgent.entries()].filter(([, usd]) => usd > start!.capUsdPerAgent + EPS);
  check("each agent within its cap", over.length === 0, over.length ? `over ${start!.capUsdPerAgent}: ${over.map(([a, u]) => `${a} $${u.toFixed(4)}`).join(", ")}` : `${perAgent.size} agent(s), the most $${Math.max(0, ...perAgent.values()).toFixed(4)} of $${start!.capUsdPerAgent} (estimated)`);
  check("the whole run within its cap", total <= start!.capUsdTotal + EPS, `$${total.toFixed(4)} of $${start!.capUsdTotal} (estimated)`);
  check("the report says what the trace says", Math.abs(report.totalUsd - total) < 1e-4, `report $${report.totalUsd.toFixed(4)}, trace $${total.toFixed(4)}`);

  // 3b. a measured run (--regression-measure): every record verifies with the run's one key and says what its event says, and the checks stayed within their cap (ENG133)
  const measured = events.filter((e): e is Extract<TraceEvent, { t: "regression_check" }> => e.t === "regression_check" && e.method === "ab_fork_battery");
  if (measured.length || start!.regressionMeasure) {
    const records = measured.filter((e) => e.record), bad = records.filter((e) => !verifyTraceRecord(e)).map((e) => `${e.agent}: a record does not verify or differs from its event`);
    const keys = new Set(records.map((e) => e.pub)), spent = measured.reduce((n, e) => n + (e.usd ?? 0), 0), cap = start!.regressionMeasure?.capUsd ?? 0;
    if (keys.size > 1) bad.push(`${keys.size} different keys signed the records`);
    if (measured.some((e) => !e.record && e.gate === "block" && e.applied)) bad.push("a write-back that could not be measured was applied under block");
    if (spent > cap + EPS) bad.push(`$${spent.toFixed(4)} spent over the checks' cap of $${cap}`);
    check("measured regression checks", bad.length === 0, bad.length ? bad.slice(0, 5).join("; ") : `${records.length} signed record(s) verify, ${measured.length - records.length} not measured, $${spent.toFixed(4)} of $${cap} (estimated)`);
  }

  // 4. no key in any file
  const found: string[] = [];
  for (const f of scanForSecrets(dir)) found.push(`${f.file}:${f.line} (${f.kind})`);
  const values = (o.keyEnvs ?? []).map((n) => (o.env ?? process.env)[n]).filter((x): x is string => !!x && x.length >= 8);
  if (values.length) for (const f of files(dir)) { const text = readFileSync(f, "utf8"); if (values.some((x) => text.includes(x))) found.push(`${f} (the value of a named key variable)`); }
  check("no key in any file", found.length === 0, found.length ? `found: ${found.slice(0, 5).join("; ")}` : `${files(dir).length} files scanned${values.length ? `, and for the ${values.length} named key value(s)` : ""}`);

  // 5. outcomes match the log
  const byDid = new Map(summary.agents.map((a) => [a.did, a]));
  // Only the Actions that are tool calls (signed by the run, assurance runtime_observed): the Academy also writes an Action under the agent's identity for each sitting ("sat C-L2-1 attempt 1: passed"),
  // which is not a tool call and was counted as one (the 15-agent dry run of 2026-11-25 failed this check for an agent that sat a course).
  const observed = ((await local.log.recordsOfTypes(["action"])) as AspRecord[]).filter((r) => byDid.has(r.issuer) && (r.body as { assurance?: string }).assurance === "runtime_observed");
  const actions = observed.filter((r) => !r.actor || r.actor === r.issuer), helperActions = observed.filter((r) => !!r.actor && r.actor !== r.issuer); // a helper's Actions are signed under its node key
  const refusals = ((await local.log.recordsOfTypes(["gateway_refusal"])) as AspRecord[]).filter((r) => byDid.has(r.issuer));
  const trouble: string[] = [];
  for (const a of summary.agents) {
    const calls = events.filter((e): e is Extract<TraceEvent, { t: "tool" }> => e.t === "tool" && e.agent === a.agent);
    const refused = calls.filter((c) => !c.ok && c.refused && MANDATE_REFUSALS.has(c.refused)).length;
    const mine = actions.filter((r) => r.issuer === a.did);
    const blocked = mine.filter((r) => ((r.body as { blocked_attempts?: unknown[] }).blocked_attempts ?? []).length > 0).length;
    const recs = refusals.filter((r) => r.issuer === a.did).length;
    if (mine.length !== calls.length) trouble.push(`${a.agent}: ${calls.length} calls in the trace, ${mine.length} Actions in the log`);
    if (blocked !== refused) trouble.push(`${a.agent}: ${refused} refused by the tool set in the trace, ${blocked} Actions with blocked attempts`);
    if (recs !== a.refusals.recorded) trouble.push(`${a.agent}: ${recs} refusal records in the log, the summary says ${a.refusals.recorded}`);
    if (a.refusals.recorded + a.refusals.duplicates + a.refusals.overflow + a.refusals.failed !== refused) trouble.push(`${a.agent}: refusal accounting ${a.refusals.recorded}+${a.refusals.duplicates}+${a.refusals.overflow}+${a.refusals.failed} is not ${refused}`);
  }
  if (summary.errors.length) trouble.push(`the signed trace noted ${summary.errors.length} error(s): ${summary.errors[0]}`);
  check("outcomes match the log", trouble.length === 0, trouble.length ? trouble.slice(0, 6).join("; ") : `${summary.agents.length} agent(s): every tool call is a signed Action, every tool-set refusal a blocked Action and a refusal record (or counted as a repeat)`);

  // 6. identities, Mandates and scopes
  const passports = new Set(((await local.log.recordsOfTypes(["passport"])) as AspRecord[]).map((r) => (r.body as { did: string }).did));
  const bad: string[] = [];
  for (const a of summary.agents) {
    if (!passports.has(a.did)) bad.push(`${a.agent}: no passport`);
    const m = await local.log.get(a.mandate);
    const mb = m?.record.body as { scopes?: string[]; contract?: string } | undefined;
    if (!mb || mb.contract !== a.contract) bad.push(`${a.agent}: its Mandate is not on its contract`);
    for (const r of observed.filter((x) => x.issuer === a.did)) for (const s of (r.body as { scopes_used: string[] }).scopes_used) if (!mb?.scopes?.includes(s)) { bad.push(`${a.agent}: used ${s}, which its Mandate does not grant`); break; }
  }
  check("identities, Mandates and scopes", bad.length === 0, bad.length ? bad.slice(0, 5).join("; ") : `each agent has a passport, a contract and a Mandate, and every scope its Actions used is one the Mandate grants`);
  // 7. helpers: lineage, calls, tools and revocation
  const spawned = events.filter((e): e is Extract<TraceEvent, { t: "helper_spawn" }> => e.t === "helper_spawn");
  const claimed = summary.agents.flatMap((a) => (a.helpers ?? []).map((h) => ({ a, h })));
  if (spawned.length || claimed.length || helperActions.length) {
    const nodes = ((await local.log.recordsOfTypes(["node"])) as AspRecord[]).filter((r) => byDid.has(r.issuer));
    const wrong: string[] = [];
    for (const e of spawned) if (!claimed.some((c) => c.h.node === e.node)) wrong.push(`${e.helper}: started in the trace, not in the signed trace`);
    for (const { a, h } of claimed) {
      const grant = nodes.find((r) => r.id === h.grant), body = grant?.body as { node?: string; mandate?: string; purpose?: string } | undefined;
      const tools = /^helper: tools ([a-z_,]+); /.exec(body?.purpose ?? "")?.[1]?.split(",") ?? [];
      if (!grant || grant.issuer !== a.did || body?.node !== h.node || !h.node.startsWith(`${a.did}#`) || body.mandate !== a.mandate) wrong.push(`${a.agent}: no grant of ${h.node.split("#")[1]} by the agent under its Mandate`);
      else if (JSON.stringify(tools) !== JSON.stringify(h.tools)) wrong.push(`${a.agent}: ${h.node.split("#")[1]} was granted ${tools.join(",") || "no tools"}, the signed trace says ${h.tools.join(",")}`);
      if (!nodes.some((r) => r.prev === h.grant && Date.parse((r.body as { expires: string }).expires) <= Date.parse(r.issued_at))) wrong.push(`${a.agent}: ${h.node.split("#")[1]} was not revoked`);
      const calls = events.filter((e): e is Extract<TraceEvent, { t: "helper_tool" }> => e.t === "helper_tool" && e.node === h.node);
      const signed = helperActions.filter((r) => r.actor === h.node);
      if (signed.length !== calls.length) wrong.push(`${a.agent}: ${h.node.split("#")[1]} made ${calls.length} calls in the trace, ${signed.length} Actions in the log`);
      const outside = calls.filter((c) => c.ok && !h.tools.includes(c.tool));
      if (outside.length) wrong.push(`${a.agent}: ${h.node.split("#")[1]} used ${outside[0]!.tool}, which it was not given`);
      const blocked = signed.filter((r) => ((r.body as { blocked_attempts?: unknown[] }).blocked_attempts ?? []).length > 0).length, refused = calls.filter((c) => !c.ok && c.refused && MANDATE_REFUSALS.has(c.refused)).length;
      if (blocked !== refused) wrong.push(`${a.agent}: ${refused} helper calls refused by the tool set, ${blocked} Actions with blocked attempts`);
    }
    const stray = helperActions.filter((r) => !claimed.some((c) => c.h.node === r.actor));
    if (stray.length) wrong.push(`${stray.length} Action(s) under a node key the signed trace does not know`);
    for (const a of summary.agents) if ((a.helpers?.length ?? 0) > HELPERS_PER_AGENT) wrong.push(`${a.agent}: ${a.helpers!.length} helpers, more than ${HELPERS_PER_AGENT}`);
    check("helpers", wrong.length === 0, wrong.length ? wrong.slice(0, 5).join("; ") : `${claimed.length} helper(s): each granted by its agent under its Mandate and revoked, its calls the Actions signed under its key, within its tools`);
  }
  return { ok: checks.every((c) => c.ok), checks };
}

export async function verifyCmd(dir: string | undefined, o: { io: { out: (l: string) => void }; env?: NodeJS.ProcessEnv; keyEnvs?: string[] }): Promise<number> {
  if (!dir) { o.io.out("asp society cohort verify <run-dir> [--api-key-env <VAR>]"); return 2; }
  const r = await verifyCohortRun(dir, { ...(o.env ? { env: o.env } : {}), ...(o.keyEnvs ? { keyEnvs: o.keyEnvs } : {}) });
  for (const c of r.checks) o.io.out(`${c.ok ? "PASS" : "FAIL"}  ${c.name}: ${c.detail}`);
  o.io.out(r.ok ? "the run verifies: the log, the spend, the files and the outcomes agree" : "the run does NOT verify: see the FAIL lines");
  return r.ok ? 0 : 1;
}
