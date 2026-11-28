/**
 * The headline numbers of a run for the map's end card (docs/society-map-run.md), taken from the run's own report (report.json and report.md) wherever the report states them, and otherwise counted from the same
 * records. A number in the report that differs from the count is listed, never silently replaced; nothing is invented.
 */
import { totalsOf, type MapData } from "./map-data.ts";

export interface Headline {
  agents: number; minutes: number; agentMessages: number; houseMessages: number; forumPosts: number; delivered: number; creditsPaid: number; crossed: number; groups: number; passes: number; sittings: number; agentJobs: number; refused: number;
  /** Where each number came from: "report" or "counted". */
  from: Record<string, "report" | "counted">;
  /** Numbers where the report and the count differ. */
  differences: string[];
}

export function headlineOf(d: MapData, report: { md?: string; json?: unknown } = {}): Headline {
  const t = totalsOf(d), md = report.md ?? "", j = (report.json && typeof report.json === "object" ? report.json : {}) as Record<string, any>;
  const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const find = (re: RegExp, group = 1): number | undefined => { const m = re.exec(md); return m ? Number(m[group]) : undefined; };
  const sent = num(j["messages"]?.sent), toHouse = num(j["messages"]?.toHouse);
  const counted = {
    agents: d.agents.length, minutes: d.plannedMinutes ?? Math.round(d.lengthS / 60), agentMessages: t.messages - t.toHouse, houseMessages: t.toHouse, forumPosts: t.posts, delivered: t.delivered, creditsPaid: t.creditsPaid,
    crossed: t.crossings, groups: d.desert ? Math.floor(d.agents.length / 3) : 0, passes: t.passes, sittings: t.sittings, agentJobs: t.jobsByAgents, refused: t.refused,
  };
  const refusedByRule = j["refusedByRule"] && typeof j["refusedByRule"] === "object" ? Object.values(j["refusedByRule"] as Record<string, unknown>).reduce<number>((n, v) => n + (num(v) ?? 0), 0) : undefined;
  const reported: Partial<typeof counted> = {
    agents: num(j["agents"]), minutes: num(j["minutes"]), agentMessages: sent !== undefined && toHouse !== undefined ? sent - toHouse : undefined, houseMessages: toHouse,
    delivered: find(/(\d+) deliveries were accepted in all/), creditsPaid: find(/\| job pay \| faucet \| (\d+) \|/), crossed: find(/Groups that finished the desert crossing: (\d+) of (\d+)/), groups: find(/Groups that finished the desert crossing: (\d+) of (\d+)/, 2),
    passes: find(/\| course_sit \|[^|\n]*\| \d+ \| (\d+) \|/), sittings: find(/\| course_sit \|[^|\n]*\| (\d+) \|/), agentJobs: find(/; (\d+) jobs were posted by agents/), refused: refusedByRule,
  };
  const from: Headline["from"] = {}, differences: string[] = [];
  const out = { ...counted } as typeof counted;
  for (const key of Object.keys(counted) as (keyof typeof counted)[]) {
    const r = reported[key];
    from[key] = r === undefined ? "counted" : "report";
    if (r !== undefined) { out[key] = r; if (r !== counted[key]) differences.push(`${key}: the report says ${r}, the count of the records gives ${counted[key]}`); }
  }
  return { ...out, from, differences };
}
