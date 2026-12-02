// The phone is OFF by default, and off is off: the tool list, its size, the briefing text and hash, the trace's start event and the tool events of a stand-in run are byte-for-byte what they were before the phone existed.
// The figures below were recorded by running the code of the commit BEFORE the phone's wiring (a copy of that commit's src, run from a scratch folder and since removed) with the same probe; they are constants here, not computed from the new code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCohort, type CohortOptions } from "../src/cohort/run.ts";
import { standInProvider } from "../src/cohort/provider.ts";
import { offeredTools, runTool, toolListChars, TOOLS, GROUP_OF } from "../src/cohort/tools.ts";
import { BRIEFING } from "../src/cohort/agent.ts";
import { bootWorld } from "../src/cohort/world.ts";
import { PHONE_BRIEFING, PHONE_ONLY_BRIEFING } from "../src/cohort/phone/society.ts";
import { PHONE_NAMES } from "../src/cohort/phone/defs.ts";
import type { Provider } from "../src/cohort/types.ts";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const RECORDED = {
  toolCharsCore: 11642, toolCharsAll: 21336, toolCountAll: 57,
  defsShaAll: "eef03e57f44f4bcae7faa74e5b34b064b24877c0f79c92295ece60f71168244f", defsShaCore: "291303a149756929593dc60f22cbffcac7a32c4845c7efdf6489e9e168bae31c",
  briefingSha: "8a2b74ba3b5ff3c9289599a410c9e0bf86ee67a46aff68efd9a63a6483775aa8",
  plain: { start: "65b721855015ac39cc002dab53f32beacac40e2626799bb2f9f5bd45099b5845", tools: "55ba423c7db74e3911f41d90911856f225ee5466148f0d74b11ec072bf5e6fd6", startKeys: "t,model,provider,agents,hintLines,toolGroups,toolChars,toolCharsCore,toolCharsAll,capUsdPerAgent,capUsdTotal,minutes,tools,briefingSha256" },
  games: { start: "ca1a965d6cffbce579c13bbdeb8082a3a51dcf62b8a0a52a24196179b1bf6f05" },
};

const opts = (extra: Partial<CohortOptions>, provider?: Provider): CohortOptions => ({
  out: mkdtempSync(join(tmpdir(), "asp-phoneoff-out-")), home: mkdtempSync(join(tmpdir(), "asp-phoneoff-home-")), agents: 1, model: "stand-in",
  provider: provider ?? standInProvider(() => "toured"), budgetUsd: 2, totalUsd: 2, minutes: 3, priceIn: 1, priceOut: 5, maxTurns: 40, io: { out: () => undefined }, ...extra,
} as CohortOptions);
const events = (dir: string): Array<Record<string, unknown>> => readFileSync(join(dir, "trace.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const startOf = (ev: Array<Record<string, unknown>>) => { const s = { ...ev[0]! }; delete s.at; delete s.run; return s; };
const toolRows = (ev: Array<Record<string, unknown>>): string => sha(JSON.stringify(ev.filter((e) => e.t === "tool").map((e) => [e.agent, e.turn, e.tool, e.input, e.ok, e.refused ?? null, e.chars, e.institution, e.scope, e.writes])));

test("off is off: the tool list, its size and the briefing are the recorded ones", () => {
  assert.equal(toolListChars(offeredTools(new Set())), RECORDED.toolCharsCore);
  assert.equal(toolListChars(TOOLS), RECORDED.toolCharsAll);
  assert.equal(TOOLS.length, RECORDED.toolCountAll);
  assert.equal(sha(JSON.stringify(offeredTools())), RECORDED.defsShaAll);
  assert.equal(sha(JSON.stringify(offeredTools(new Set()))), RECORDED.defsShaCore);
  assert.equal(sha(BRIEFING), RECORDED.briefingSha);
  for (const g of [new Set(["games"]), new Set(["library", "town"]), new Set<string>()]) assert.ok(offeredTools(g).every((t) => !PHONE_NAMES.has(t.name)), "no phone tool unless the phone group is on");
  assert.ok(TOOLS.every((t) => !PHONE_NAMES.has(t.name)), "the phone tools are not in TOOLS");
});

test("off is off: a stand-in run without the phone writes the recorded start event and the recorded tool events", async () => {
  const r = await runCohort(opts({}));
  const ev = events(r.dir), s = startOf(ev);
  assert.equal(sha(JSON.stringify(s)), RECORDED.plain.start);
  assert.equal(Object.keys(s).join(","), RECORDED.plain.startKeys, "no new key in the start event");
  assert.equal(toolRows(ev), RECORDED.plain.tools);
  assert.ok(!ev.some((e) => e.t === "tool" && String(e.tool).startsWith("phone_")));
  assert.ok(!readFileSync(r.markdownPath, "utf8").includes("## The phones"), "no phone section in the report");
  const g = await runCohort(opts({ games: true }));
  assert.equal(sha(JSON.stringify(startOf(events(g.dir)))), RECORDED.games.start);
  // the tool events of a games run are not stable even before the phone (the game results carry random draws), so only its start event is compared
});

test("off is off: the system text an agent is given is the briefing alone", async () => {
  const systems: string[] = [];
  const inner = standInProvider(() => "toured");
  const spy: Provider = { ...inner, name: "spy", complete: async (req) => { systems.push(req.system); return (inner as unknown as { complete(r: typeof req): Promise<never> }).complete(req); } } as Provider;
  await runCohort(opts({}, spy));
  assert.ok(systems.length > 3 && systems.every((s) => s === BRIEFING), "the briefing, with nothing added");
});

test("with the phone on: one paragraph is added, the group and the tools appear, and the core is unchanged", async () => {
  const systems: string[] = [];
  const inner = standInProvider(() => "phone");
  const spy: Provider = { ...inner, name: "spy", complete: async (req) => { systems.push(req.system); return (inner as unknown as { complete(r: typeof req): Promise<never> }).complete(req); } } as Provider;
  const r = await runCohort(opts({ phone: true }, spy));
  assert.ok(systems.length > 3 && systems.every((s) => s === `${BRIEFING}\n\n${PHONE_BRIEFING}`));
  assert.ok(PHONE_BRIEFING.split("\n").length === 1 && PHONE_BRIEFING.length < 700, "one short paragraph");
  const ev = events(r.dir), s = ev[0]! as { toolGroups: string[]; tools: string[]; toolChars: number; toolCharsCore: number; toolCharsAll: number; briefingSha256: string; phone?: { only: boolean; tasks: string[]; seed: string } };
  assert.deepEqual(s.toolGroups, ["phone"]);
  assert.equal(s.toolCharsCore, RECORDED.toolCharsCore, "the core size is unchanged");
  assert.equal(s.toolCharsAll, RECORDED.toolCharsAll);
  assert.ok(s.toolChars > RECORDED.toolCharsCore);
  assert.equal(s.briefingSha256, sha(`${BRIEFING}\n\n${PHONE_BRIEFING}`));
  assert.ok([...PHONE_NAMES].every((n) => s.tools.includes(n)));
  assert.deepEqual(s.phone, { only: false, tasks: ["default"], seed: "phone" });
  assert.ok(ev.some((e) => e.t === "tool" && e.tool === "phone_mail" && e.ok === true && e.institution === "phone" && e.scope === "write.phone"));
  assert.match(readFileSync(r.markdownPath, "utf8"), /## The phones/);
});

test("--phone-only: the society's tools are gone but the two that only end a turn, and a call to one is refused with the list", async () => {
  const r = await runCohort(opts({ phoneOnly: true }, standInProvider(() => "phone")));
  const ev = events(r.dir), s = ev[0]! as { toolGroups: string[]; tools: string[]; phone?: { only: boolean } };
  assert.deepEqual([...s.toolGroups].sort(), ["phone", "phone_only"]);
  assert.deepEqual([...s.tools].sort(), ["do_nothing", ...PHONE_NAMES, "stop_exploring"].sort());
  assert.equal(s.phone?.only, true);
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-phoneonly-")) });
  try {
    const a = await w.enrol(0, "agent-01");
    w.api.groups = new Set(["phone", "phone_only"]);
    const all = new Set(TOOLS.map((t) => t.scope));
    const x = await runTool(w.api, a, all, "look_map", {});
    assert.equal(x.ok, false); assert.equal(x.refused, "tool_not_in_set");
    assert.match(x.text, /this run has the phone only \(--phone-only\)\. The tools you have: .*do_nothing.*phone_mail/);
    assert.equal(GROUP_OF.phone_mail, "phone");
    const y = await runTool(w.api, a, all, "phone_mail", { action: "folders" });
    assert.equal(y.refused, "tool_not_in_set", "no phone built in this world: the tool says so");
  } finally { await w.close(); }
  assert.ok(PHONE_ONLY_BRIEFING.includes("no forum, market or academy"));
});

test("a phone tool in a run without the phone is refused and names the switch", async () => {
  const w = await bootWorld({ dir: mkdtempSync(join(tmpdir(), "asp-phoneoff2-")) });
  try {
    const a = await w.enrol(0, "agent-01");
    const r = await runTool(w.api, a, new Set(TOOLS.map((t) => t.scope)), "phone_mail", { action: "folders" });
    assert.equal(r.ok, false); assert.equal(r.refused, "tool_not_in_set");
    assert.match(r.text, /the phone tools are switched on by the people who run it \(--phone, --phone-only or --phone-tasks\)/);
  } finally { await w.close(); }
});
