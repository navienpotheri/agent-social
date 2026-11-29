// ENG47: every refusal an agent can meet in the society says why and what to do next. The rules are listed from the sources that refuse (the tool layer, the helpers, the ticks), each must have a next step; real refusals
// carry both; and the report counts refusals by rule and says which a fresh agent met.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Life, SimClock, nextStepFor, refusalText } from "@agent-social/asp-package";
import { analyse, FRESH_CALLS, renderReport } from "../src/cohort/observe.ts";
import { runTool, TOOLS } from "../src/cohort/tools.ts";
import type { TraceEvent } from "../src/cohort/types.ts";
import { bootWorld } from "../src/cohort/world.ts";

const here = dirname(fileURLToPath(import.meta.url));
const source = (p: string) => readFileSync(join(here, "..", "..", p), "utf8");
const all = new Set(TOOLS.map((t) => t.scope));

test("ENG47: every refusal rule in the sources has a next step", () => {
  const texts = ["asp-cli/src/cohort/tools.ts", "asp-cli/src/cohort/helpers.ts", "asp-package/src/cohort/life.ts", "asp-cli/src/cohort/run.ts", "asp-cli/src/cohort/signed-trace.ts"].map(source);
  const rules = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(/(?:\brefuse|\bno)\("([a-z_]+)"/g)) rules.add(m[1]!);
    for (const m of t.matchAll(/refused: "([a-z_]+)"/g)) rules.add(m[1]!);
    for (const m of t.matchAll(/\brefuse\(`([a-z]+_)\$\{/g)) rules.add(`${m[1]}any_detail`);
  }
  for (const r of ["node_max_parallel", "market_bond_below_risk_floor", "service_503"]) rules.add(r); // rules that arrive from the log or the service
  assert.ok(rules.size >= 30, `${rules.size} rules found`);
  const without = [...rules].filter((r) => !nextStepFor(r));
  assert.deepEqual(without, [], "a refusal rule without a next step: write one in asp-package/src/cohort/refusals.ts");
  for (const r of rules) assert.match(refusalText(r, "the reason it happened here"), new RegExp(`^Refused \\(${r}\\): the reason it happened here\\. Next: \\S.{10,}`), r);
});

test("ENG47: real refusals from the tools and the ticks say why and what to do next", async () => {
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-refusals-")) });
  try {
    const a = await w.enrol(0, "agent-01");
    await w.api.market!.enrolStandalone(a);
    const cases: [string, Record<string, unknown>, Set<string>?][] = [
      ["no_such_tool_here", {}], ["forum_post", { title: "", text: "x" }], ["forum_read_post", { id: "sha256:" + "0".repeat(64) }], ["offer_on_job", { job: "sha256:" + "0".repeat(64), price: 5, plan: "x" }],
      ["course_sit", { course: "C-L2-1", answer: "{}" }], ["send_message", { to: "nobody-99", text: "hello there" }], ["forum_post", { title: "Hi", text: "a post" }, new Set(["read.society"])],
    ];
    const seen: string[] = [];
    for (const [name, input, allow] of cases) {
      const r = await runTool(w.api, a, allow ?? all, name, input);
      assert.equal(r.ok, false, `${name}: ${r.text}`);
      assert.match(r.text, /^Refused \([A-Za-z0-9_]+\): [^]{5,}? Next: [^]{10,}/, `${name}: ${r.text}`);
      assert.ok(nextStepFor(r.refused!), `${r.refused} has a next step`);
      seen.push(r.refused!);
    }
    w.api.groups = new Set<string>();
    const off = await runTool(w.api, a, all, "game_list", {});
    assert.match(off.text, /^Refused \(tool_not_in_set\): game_list is not offered in this run: [^]* Next: use one of the tools you were given\./);
    assert.ok(new Set(seen).size >= 5, seen.join(", "));
  } finally { await w.close(); }
  const life = new Life({ clock: new SimClock({ speed: 60, now: () => 0 }), notebookDir: mkdtempSync(join(tmpdir(), "asp-refusals-life-")) } as never);
  const rest = life.agent("agent-01").tools().find((t) => t.name === "rest")!;
  const r = await rest.run({ until: "1s" }, { agent: "agent-01", turn: 1, now: () => "", signal: new AbortController().signal });
  assert.match(r.text, /^Refused \(wake_storm\): the shortest wait is [^]* Next: choose a longer wait, or do something now\./);
});

test("ENG47: the report counts refusals by rule and says which a fresh agent met", () => {
  const at = "2026-11-29T00:00:00Z", call = (agent: string, i: number, refused?: string): TraceEvent => ({ t: "tool", at, agent, turn: i, tool: "forum_read", input: {}, ok: !refused, ...(refused ? { refused } : {}), chars: 1, institution: "forum", scope: "read.forum", writes: false, ms: 1 });
  const events: TraceEvent[] = [{ t: "start", at, run: "r", model: "m", provider: "p", agents: 2, capUsdPerAgent: 1, capUsdTotal: 2, minutes: 1 } as unknown as TraceEvent];
  for (let i = 1; i <= FRESH_CALLS + 3; i++) { events.push(call("agent-01", i, i === 2 ? "bad_input" : i === FRESH_CALLS + 2 ? "near_duplicate" : undefined)); events.push(call("agent-02", i, i === FRESH_CALLS ? "bad_input" : undefined)); }
  const r = analyse(events);
  assert.deepEqual([r.refusedByRule.bad_input, r.refusedByRule.near_duplicate], [2, 1]);
  assert.deepEqual(r.refusedFresh, { bad_input: 2 }, "only within an agent's first calls");
  assert.match(renderReport(r).markdown, /Refusals a fresh agent met \(agents, within their first 10 tool calls\): bad_input/);
});
