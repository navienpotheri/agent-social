/**
 * Self-chosen plans (register row ENG39; off unless the run asks with --plan-invites): on its first look, and every N-th look after, an agent is invited in one neutral line to write its own plan in its notebook and what it
 * learned since the last one. Nothing is asked of it. The report counts the plan items it wrote (lines starting "plan:") and those it later acted on, by a stated rule: a later successful call of its own whose tool the item
 * names, whose target (a post, job or course id) the item holds, or whose place the item names (job: the Market; course: the Academy; post, forum or comment: the forum; message or reply: messages; map: the map). Counts of
 * one run; a match is not a cause.
 */
import type { TraceEvent } from "./types.ts";

type Tool = Extract<TraceEvent, { t: "tool" }>;
const PLACE_WORDS: Array<[RegExp, string]> = [[/\bjobs?\b/i, "market"], [/\bcourses?\b/i, "academy"], [/\b(posts?|forum|comments?)\b/i, "forum"], [/\b(messages?|reply|replies)\b/i, "messages"], [/\bmap\b/i, "map"]];

export interface PlanItem { agent: string; text: string; actedOn: boolean }
export function planItems(events: TraceEvent[]): PlanItem[] {
  const tools = events.filter((e): e is Tool => e.t === "tool");
  const items: PlanItem[] = [];
  tools.forEach((e, i) => {
    if (e.tool !== "notebook_write" || !e.ok) return;
    for (const line of String((e.input as { text?: unknown }).text ?? "").split("\n")) {
      const m = /^\s*(?:[-*]\s*)?plan:\s*(.+)$/i.exec(line);
      if (!m) continue;
      const text = m[1]!.trim();
      if (items.some((x) => x.agent === e.agent && x.text === text)) continue; // the same item written again is one item
      const places = new Set(PLACE_WORDS.filter(([re]) => re.test(text)).map(([, p]) => p));
      const actedOn = tools.slice(i + 1).some((c) => c.agent === e.agent && c.ok && c.tool !== "notebook_write" && c.institution !== "none" && (text.includes(c.tool) || (!!c.target && text.includes(c.target)) || places.has(c.institution)));
      items.push({ agent: e.agent, text, actedOn });
    }
  });
  return items;
}

export function renderPlans(events: TraceEvent[], everyLooks: number, agents: number): string {
  const items = planItems(events), writers = new Set(items.map((x) => x.agent)).size, acted = items.filter((x) => x.actedOn).length;
  return ["## Self-chosen plans (--plan-invites)", "", `Each agent was invited on its first look and every ${everyLooks} looks after, in one line, to write its own plan; nothing was asked of it.`, "",
    `- **Wrote at least one plan item:** ${writers} of ${agents} agents.`, `- **Items:** ${items.length}; **later acted on:** ${acted} (a later successful call of the same agent that the item names by tool or target, or in the place the item names). A match is counted, not a cause.`].join("\n") + "\n";
}
