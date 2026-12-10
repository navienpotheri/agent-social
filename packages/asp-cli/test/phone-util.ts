// Helpers shared by the phone tests (not a test itself).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentCtx } from "../src/cohort/types.ts";
import { PhoneHall, type HallOptions } from "../src/cohort/phone/hall.ts";
import { runPhoneTool, type PhoneRunCtx, type PhoneToolResult } from "../src/cohort/phone/run.ts";
import type { Guard } from "../src/cohort/injection.ts";
import type { PhoneSeed } from "../src/cohort/phone/types.ts";

export const ALLOW: ReadonlySet<string> = new Set(["read.phone", "write.phone"]);
export const agentCtx = (n: number): AgentCtx => ({ n, id: `a${n + 1}`, did: `did:key:zTestAgent${n + 1}`, kid: `kid${n + 1}`, seed: new Uint8Array(32).fill(n + 1), handle: `agent-${String(n + 1).padStart(2, "0")}` });
export const tmp = (): string => mkdtempSync(join(tmpdir(), "asp-phone-t-"));

export interface Rig { hall: PhoneHall; agents: AgentCtx[]; dir: string; rc: PhoneRunCtx; call(i: number, tool: string, input: Record<string, unknown>, allow?: ReadonlySet<string>): Promise<PhoneToolResult>; json(i: number, tool: string, input: Record<string, unknown>): Promise<Record<string, any>> }
/** A hall with `n` agents on the seed(s), and a way to call the tools as agent i. */
export function rig(seed: PhoneSeed | PhoneSeed[], n = 1, o: Partial<HallOptions> & { guard?: Guard; dir?: string } = {}): Rig {
  const dir = o.dir ?? tmp();
  const agents = Array.from({ length: n }, (_, i) => agentCtx(i));
  const hall = new PhoneHall({ dir, runSeed: "test-run", seeds: Array.isArray(seed) ? seed : [seed], ...o });
  hall.addAgents(agents);
  const rc: PhoneRunCtx = { hall, ...(o.link ? { link: o.link } : {}), ...(o.guard ? { guard: o.guard } : {}) };
  const call = (i: number, tool: string, input: Record<string, unknown>, allow: ReadonlySet<string> = ALLOW) => runPhoneTool(rc, agents[i]!, allow, tool, input);
  const json = async (i: number, tool: string, input: Record<string, unknown>) => {
    const r = await call(i, tool, input);
    if (!r.ok) throw new Error(`${tool} ${JSON.stringify(input)} was refused: ${r.text}`);
    const a = r.text.indexOf("{"), b = r.text.lastIndexOf("}");
    return JSON.parse(r.text.slice(a, b + 1)) as Record<string, any>;
  };
  return { hall, agents, dir, rc, call, json };
}
