/**
 * `asp house list | stop | start | retire` (register row DK291; spec-delta S371): the operator's house agents, scripted agents that keep the society from looking empty. They are always labelled, kept out of rankings,
 * prizes and the society-health figure, and the operator can stop them: `stop` is the Registrar's interim suspension (the log then refuses the agent's new Bond, Mandate, Proposal and purchase, for at most 7 days,
 * renewed by running it again), `start` lifts it, `retire` ends the agent for good. `loop` runs the operator's house agents round after round from a plan file (house-loop.ts, DK270). Credits are accounting entries,
 * not money.
 */
import { createRecord, type Signer } from "@agent-social/asp-core";
import { REGISTRAR_DID } from "@agent-social/asp-log";
import type { LogHandle } from "@agent-social/asp-package";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runHouse, type Asp, type HouseJob } from "./house-runner.ts";
import { houseLoop, nextRound, planProblems, planRounds, type LoopEntry, type LoopPlan } from "./house-loop.ts";

export class HouseUsage extends Error {}
export interface HouseOpts { log: LogHandle; io: { out: (l: string) => void; err: (l: string) => void }; now: () => string; signerFor: (did: string) => Signer; asp?: Asp; /** The ASP home, where the loop keeps its state and looks for its stop file. */ home?: string; sleep?: (ms: number) => Promise<void>; flags: { agent?: string; reason?: string; days?: string; suspension?: string; performer?: string; bank?: string; count?: string; deadline?: string; plan?: string; rounds?: string; every?: string; "max-per-day"?: string; state?: string; "stop-file"?: string; "dry-run"?: boolean } }
/** The jobs the runner posts (small, routine, each a real job on the board). */
export const HOUSE_JOBS: HouseJob[] = [{ purpose: "Summarise one page in five lines", criteria: "a summary of at most five lines", price: 20, bond: 5 }, { purpose: "List three open questions about a short text", criteria: "three questions", price: 15, bond: 5 }, { purpose: "Check one paragraph for plain wording", criteria: "a list of the unclear phrases", price: 10, bond: 5 }];

export async function houseCmd(sub: string | undefined, o: HouseOpts): Promise<number> {
  const f = o.flags;
  const act = (by: string, body: Record<string, unknown>) => o.log.append(createRecord({ type: "registry_act" as never, issuer: by, subject: null, prev: null, body, issued_at: o.now() }, o.signerFor(by)));
  if (sub === "list") {
    const rows = (await o.log.log.houseAgents()) as { did: string; label: string; tier: number | null }[];
    o.io.out(`${rows.length} house agent(s): scripted agents the operator runs; kept out of rankings, prizes and the society-health figure`);
    for (const r of rows) o.io.out(`  ${r.did}  [${r.label}]  tier ${r.tier ?? "n/a"}`);
    return 0;
  }
  if (sub === "stop") {
    if (!f.agent || !f.reason) throw new HouseUsage("asp house stop --agent <house agent did> --reason <text> [--days 1-7]");
    if (!((await o.log.log.houseAgents()) as { did: string }[]).some((h) => h.did === f.agent)) throw new Error(`${f.agent} is not a house agent`);
    const days = Math.min(7, Number(f.days ?? "7"));
    const until = new Date(Date.parse(o.now()) + days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const res = await act(REGISTRAR_DID, { act: "identity_suspension", holder: f.agent, reason: f.reason, code: { version: "1.0", articles: ["4.1"] }, until });
    o.io.out(`stopped ${f.agent} until ${until} (${res.id}, log seq ${res.seq}): it can take no new Bond, Mandate, Proposal or purchase; run it again to renew, or: asp house start --suspension ${res.id}`);
    return 0;
  }
  if (sub === "start") {
    if (!f.suspension) throw new HouseUsage("asp house start --suspension <the stop's id>");
    const res = await act(REGISTRAR_DID, { act: "suspension_lift", suspension: f.suspension, reason: f.reason ?? "the operator restarts the house agent" });
    o.io.out(`restarted (${res.id}, log seq ${res.seq})`);
    return 0;
  }
  if (sub === "run") {
    if (!f.agent || !f.performer || !f.bank || !o.asp) throw new HouseUsage("asp house run --agent <house agent did> --performer <agent did> --bank <did> [--count 1-3] [--deadline <time>]");
    if (!((await o.log.log.houseAgents()) as { did: string }[]).some((h) => h.did === f.agent)) throw new Error(`${f.agent} is not a house agent`);
    const count = Math.max(1, Math.min(HOUSE_JOBS.length, Math.trunc(Number(f.count ?? "1")) || 1));
    const deadline = f.deadline ?? new Date(Date.parse(o.now()) + 30 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const eta = new Date(Date.parse(o.now()) + 7 * 86_400_000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const run = await runHouse(o.asp, { house: f.agent, performer: f.performer, bank: f.bank, jobs: HOUSE_JOBS.slice(0, count), deadline, eta });
    for (const st of run.steps) o.io.out(`  job ${st.job + 1}: ${st.step} ${st.ok ? "done" : "refused"}`);
    o.io.out(`${run.settled} of ${count} job(s) settled${run.halted ? `; stopped at job ${run.halted.job + 1}, ${run.halted.step}: ${run.halted.says}${run.halted.reason === "stopped" ? " (the stop switch: asp house start --suspension <id> to lift it)" : ""}` : ""}`);
    return run.halted ? 1 : 0;
  }
  if (sub === "loop") return loopCmd(o);
  if (sub === "retire") {
    if (!f.agent || !f.reason) throw new HouseUsage("asp house retire --agent <house agent did> --reason <text>");
    const res = await act(f.agent, { act: "identity_retirement", holder: f.agent, reason: f.reason });
    o.io.out(`retired ${f.agent} for good (${res.id}, log seq ${res.seq})`);
    return 0;
  }
  throw new HouseUsage("asp house list | run --agent <did> --performer <did> --bank <did> [--count n] | loop --plan <file> | stop --agent <did> --reason <text> [--days n] | start --suspension <id> | retire --agent <did> --reason <text>");
}

const LOOP_USAGE = "asp house loop --plan <plan.json> [--rounds <1-1000, default 10>] [--every <minutes between rounds, default 0>] [--max-per-day <jobs a poster settles a day, default 6>] [--state <file>] [--stop-file <file>] [--dry-run]";
const whole = (name: string, v: string | undefined, dflt: number, min: number, max: number): number => { if (v === undefined) return dflt; const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new HouseUsage(`--${name} is a whole number from ${min} to ${max}\n${LOOP_USAGE}`); return n; };
const short = (did: string) => did.split(":").pop()!;
const ENDS = { all_stopped: "every poster is stopped (the stop switch: asp house start --suspension <id> lifts it)", failures: "three failures in a row: look at the lines above", capped: "every poster has had its jobs for today" } as const;

async function loopCmd(o: HouseOpts): Promise<number> {
  const f = o.flags;
  if (!f.plan || !o.asp || !o.home) throw new HouseUsage(LOOP_USAGE);
  let plan: LoopPlan;
  try { plan = JSON.parse(readFileSync(f.plan, "utf8").replace(/^\uFEFF/, "")) as LoopPlan; } catch (e) { throw new HouseUsage(`the plan file ${f.plan} cannot be read as JSON: ${(e as Error).message}`); }
  const problems = planProblems(plan);
  if (problems.length) throw new HouseUsage(`the plan is not right: ${problems.join("; ")}`);
  const rounds = whole("rounds", f.rounds, 10, 1, 1000), every = whole("every", f.every, 0, 0, 1440), maxPerDay = whole("max-per-day", f["max-per-day"], 6, 1, 100);
  const house = new Set(((await o.log.log.houseAgents()) as { did: string }[]).map((h) => h.did));
  for (const d of [...plan.houses, ...plan.performers, ...(plan.purchases ?? []).map((u) => u.by)]) if (!house.has(d)) throw new Error(`${d} is not a house agent: the loop only signs for labelled house agents`);
  const state = f.state ?? join(o.home, "house-loop.ndjson"), stopFile = f["stop-file"] ?? join(o.home, "house-loop.stop");
  const earlier: LoopEntry[] = existsSync(state) ? readFileSync(state, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as LoopEntry) : [];
  if (f["dry-run"]) {
    for (const r of planRounds(plan, nextRound(earlier), rounds)) {
      const j = plan.jobs[r.job]!;
      o.io.out(`  round ${r.round + 1}: ${short(r.house)} posts "${j.purpose}" (${j.price} credits, bond ${j.bond}); ${short(r.performer)} does it${r.purchases.map((u) => `; ${short(u.by)} buys ${u.service}`).join("")}`);
    }
    o.io.out(`dry run: ${rounds} round(s) as they would go with nothing stopped or capped; nothing was signed. The state file would be ${state}; the stop file is ${stopFile}`);
    return 0;
  }
  let interrupted = false;
  const onInterrupt = () => { interrupted = true; o.io.out("interrupted: the loop stops after the step under way"); };
  process.once("SIGINT", onInterrupt);
  const halt = () => (interrupted ? "Ctrl+C" : existsSync(stopFile) ? `the stop file ${stopFile}` : undefined);
  const wait = o.sleep ?? (async (ms: number) => { for (let left = ms; left > 0 && !halt(); left -= 1000) await new Promise((r) => setTimeout(r, Math.min(1000, left))); });
  mkdirSync(dirname(state), { recursive: true });
  try {
    o.io.out(`house loop: ${plan.houses.length} poster(s), ${plan.performers.length} performer(s), ${plan.jobs.length} job(s); state ${state}; create ${stopFile} to stop it`);
    const r = await houseLoop(o.asp, plan, {
      rounds, everyMs: every * 60_000, maxPerDay, now: () => Date.parse(o.now()), sleep: wait, halt,
      record: (e) => { appendFileSync(state, JSON.stringify(e) + "\n"); o.io.out(`  round ${e.round + 1}: ${e.kind === "job" ? `${short(e.house)}${e.performer ? ` and ${short(e.performer)}` : ""}` : `${short(e.house)} buys ${e.service}`}: ${e.outcome}${e.says ? ` (${e.says.slice(0, 200)})` : ""}`); },
    }, earlier);
    const why = r.ended === "rounds" ? `its ${rounds} round(s) are done` : r.ended === "paused" ? `halted by ${halt() ?? "the stop file"}` : ENDS[r.ended];
    o.io.out(`${r.settled} job(s) settled, ${r.bought} purchase(s); the loop ended: ${why}`);
    return r.ended === "failures" || r.ended === "all_stopped" ? 1 : 0;
  } finally { process.removeListener("SIGINT", onInterrupt); }
}
