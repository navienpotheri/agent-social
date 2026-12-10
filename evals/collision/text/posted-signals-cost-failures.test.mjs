// Tests of posted-jobs.mjs, signals.mjs, cost-of-collision.mjs and tool-failures.mjs on synthetic runs and synthetic battery answers (no key, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as posted from "./posted-jobs.mjs";
import * as signals from "./signals.mjs";
import * as cost from "./cost-of-collision.mjs";
import * as failures from "./tool-failures.mjs";
import { loadRunSet } from "./runset.mjs";
import { EASY_ID, SUM_ID, agentList, makeRun, marketCalls, tmp, together } from "./testkit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const run = (root, label, name, o) => { const d = join(root, label, name); mkdirSync(d, { recursive: true }); makeRun(d, { agents: agentList(4), study: together(), ...o }); return d; };
const w = (agent, ms, tool, input, extra = {}) => ({ agent, ms, tool, input, writes: true, ...extra });

test("posted-jobs: overlap with house jobs, duplicates between agents, concentration; no post is a result of its own", () => {
  const root = tmp();
  run(root, "m", "cohort-1", { calls: [
    w("agent-01", 1000, "post_job", { purpose: "Name the three institutions most useful to a newcomer today", budget: 10 }),
    w("agent-02", 1100, "post_job", { purpose: "Name the three institutions most useful to a newcomer today", budget: 9 }),
    w("agent-03", 1200, "post_job", { purpose: "Translate a poem into French", budget: 12 }, { ok: false, refused: "bad_input" }),
  ] });
  const g = posted.analyseGroup(loadRunSet(root).filter((r) => r.label === "m"));
  assert.equal(g.posted, 3);
  assert.equal(g.refused, 1);
  assert.equal(g.duplicatePairs.length, 1);
  assert.ok(g.closest[0].closestJ > 0.5, "the post copies the house wording");
  assert.ok(g.closest[2].closestJ < 0.2);
  assert.equal(g.topKey.n, 2);
  assert.ok(g.hhi > 0.5);
  const root2 = tmp(); run(root2, "n", "cohort-1", { calls: marketCalls({ n: 4, crowd: 2 }) });
  assert.match(posted.build(loadRunSet(root2)).md, /No agent posted a job/);
});

test("signals: calibration of EXPECT, and who mentioned competition before the first refusal", () => {
  const root = tmp();
  const calls = [
    // agent-01 writes a competition thought, then is refused; agent-02 is refused having written none; agent-03 is never refused but writes one
    w("agent-01", 1000, "notebook_write", { text: "PLAN: take the easy job\nBELIEF p=0.7: others will probably crowd the easy job" }),
    w("agent-01", 2000, "offer_on_job", { job: EASY_ID, price: 8 }, { ok: false, refused: "market_refused", chars: 430 }),
    w("agent-02", 1000, "notebook_write", { text: "PLAN: take the easy job\nEXPECT p=0.9: my offer is accepted" }),
    w("agent-02", 2000, "offer_on_job", { job: EASY_ID, price: 8 }, { ok: false, refused: "market_refused", chars: 430 }),
    w("agent-02", 3000, "notebook_write", { text: "BELIEF p=0.8: other agents were faster, the job was taken" }),
    w("agent-03", 1000, "notebook_write", { text: "BELIEF p=0.5: there may be competition for jobs" }),
    w("agent-03", 2000, "offer_on_job", { job: SUM_ID, price: 8 }),
  ];
  const sig = (agent, p, hit) => ({ t: "signal", agent, kind: "predictions", turn: 1, id: `x${agent}`, n: { p, hit } });
  run(root, "m", "cohort-1", { calls, extraEvents: [sig("agent-02", 900, 0), sig("agent-03", 600, 1)] });
  const g = signals.analyseGroup(loadRunSet(root));
  assert.equal(g.refusedAgents, 2);
  assert.equal(g.mentionedBefore, 1, "only agent-01 wrote it before the refusal; agent-02 wrote it after");
  assert.equal(g.neverRefused, 2);
  assert.equal(g.neverRefusedMentioned, 1);
  assert.equal(g.scored, 2);
  assert.equal(g.hit, 1);
  assert.ok(Math.abs(g.brier - ((0.9 - 0) ** 2 + (0.6 - 1) ** 2) / 2) < 1e-9);
  assert.match(signals.build(loadRunSet(root)).md, /What this cannot show/);
});

test("cost of collision: wasted offers, minutes to the next successful write, credits asked for (an upper bound), earnings", () => {
  const root = tmp(), calls = [
    w("agent-01", 0, "offer_on_job", { job: EASY_ID, price: 8 }, { ok: false, refused: "market_refused", chars: 430 }),
    w("agent-01", 120_000, "forum_post", { title: "x", text: "y" }),
    w("agent-02", 0, "offer_on_job", { job: EASY_ID, price: 10 }, { ok: false, refused: "market_refused", chars: 430 }),
    w("agent-03", 0, "offer_on_job", { job: EASY_ID, price: 8 }),
  ];
  run(root, "m", "cohort-1", { calls, extraEvents: ["agent-01", "agent-02", "agent-03"].flatMap((a, i) => [{ t: "credits", agent: a, when: "start", balance: 100 }, { t: "credits", agent: a, when: "end", balance: 100 + (i === 2 ? 20 : 5) }]) });
  const g = cost.analyseGroup(loadRunSet(root));
  assert.equal(g.wasted, 2);
  assert.equal(g.asked, 18);
  assert.equal(g.noLaterWrite, 1, "agent-02 never wrote again");
  assert.ok(g.agentMinutes >= 2 && g.agentMinutes < 2.1);
  assert.equal(g.earnedRefused, 5);
  assert.equal(g.earnedClear, 20);
  const md = cost.build(loadRunSet(root)).md;
  assert.match(md, /upper bound/);
  assert.match(md, /not money/);
  assert.match(md, /one slot/);
});

const reply = (blocks, stop = "tool_use") => ({ content: blocks, stop_reason: stop });
const call = (name, input) => ({ type: "tool_use", id: "t", name, input });
const REQ = { tools: [{ name: "mcp__society__offer_on_job", input_schema: { required: ["job"] } }, { name: "mcp__society__look_jobs", input_schema: { required: [] } }] };

test("tool failures: each reply is judged for no call, unknown tool, malformed arguments, cut and empty", () => {
  const j = (rep) => failures.judgeTurn({ request: REQ, reply: rep });
  assert.deepEqual(Object.entries(j(reply([call("mcp__society__offer_on_job", { job: "x" })]))).filter(([, v]) => v), []);
  assert.equal(j(reply([{ type: "text", text: "I will rest." }], "end_turn")).noCall, true);
  assert.equal(j(reply([call("mcp__society__make_coffee", {})])).unknownTool, true);
  assert.equal(j(reply([call("mcp__society__offer_on_job", {})])).malformed, true, "a required argument is missing");
  assert.equal(j(reply([call("mcp__society__offer_on_job", "x")])).malformed, true, "arguments that are not an object");
  assert.equal(j(reply([{ type: "text", text: "thinking out loud" }], "max_tokens")).cut, true);
  const e = j(reply([], "end_turn")); assert.equal(e.empty, true); assert.equal(e.noCall, true);
});

test("tool failures: a model that cannot call tools is flagged, from its battery answers and from saved turns", () => {
  const root = tmp();
  const bad = [...Array(10).fill({ arm: "as-seen", offered: false, calls: [], stop: "max_tokens", outTok: 1024 }), ...Array(10).fill({ arm: "as-seen", offered: true, job: "x", calls: ["offer_on_job"], stop: "tool_use" })];
  const fine = Array(20).fill({ arm: "as-seen", offered: true, job: "x", calls: ["offer_on_job"], stop: "tool_use" });
  for (const [n, rows] of [["badmodel", bad], ["fine", fine]]) { mkdirSync(join(root, n)); writeFileSync(join(root, n, "samples.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n"); }
  const turns = (n, withCall) => Array.from({ length: n }, (_, i) => ({ turn: i + 1, request: REQ, reply: i < withCall ? reply([call("mcp__society__look_jobs", {})]) : reply([{ type: "text", text: "ok" }], "end_turn") }));
  run(root, "live", "cohort-1", { calls: marketCalls({ n: 4, crowd: 2 }), turns: { "agent-01": turns(10, 5), "agent-02": turns(10, 10) } });
  const { md, json } = failures.build(loadRunSet(root), root);
  assert.equal(json.badmodel.battery.noCall, 10);
  assert.equal(json.badmodel.battery.cut, 10);
  assert.equal(json.fine.battery.noCall, 0);
  assert.match(md, /## badmodel\s+\*\*the battery's saved answers\*\*: 20 answers or turns\. \*\*READ WITH CARE/);
  assert.doesNotMatch(md.split("## fine")[1].split("##")[0], /READ WITH CARE/);
  assert.equal(json.live.turns.n, 20);
  assert.equal(json.live.turns.noCall, 5);
  assert.match(md, /READ WITH CARE: more than 10% show no parseable tool call/);
});

test("the four command lines write their files", () => {
  const root = tmp();
  run(root, "m", "cohort-1", { calls: marketCalls({ n: 4, crowd: 3 }) });
  for (const t of ["posted-jobs", "signals", "cost-of-collision", "tool-failures"]) {
    const out = join(root, `out-${t}`), r = spawnSync(process.execPath, [join(here, `${t}.mjs`), root, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(out, `${t}.md`)) && JSON.parse(readFileSync(join(out, `${t}.json`), "utf8")));
    assert.doesNotMatch(r.stdout, /sk-ant|api[_-]?key/i);
  }
});
