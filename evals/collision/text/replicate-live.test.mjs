// Tests of the live-set evaluator (evals/collision/text/replicate-live.mjs) on synthetic run folders: no key, no network, no real agent's words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { overall } from "../replicate.mjs";
import { agentModels, poissonBinomial, pmfQuantile, sameModel } from "./common.mjs";
import { classifyRun, evaluateLive, independentDraws, loadBattery, readLive, render, stageOf, toJson, writeReport } from "./replicate-live.mjs";
import { agentList, makeRun, marketCalls, noMessages, lateBoard, staggered, tmp, together } from "./testkit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** root/<label>/cohort-<n> */
function addRun(root, label, name, opts) { const d = join(root, label, name); mkdirSync(d, { recursive: true }); makeRun(d, { agents: agentList(opts.n ?? 10), ...opts }); return d; }
const crowdRun = (o = {}) => ({ calls: marketCalls({ crowd: 6, ...o.market }), study: together(), ...o });

test("a run's condition comes from study.json and the command, never from the folder name", () => {
  const root = tmp();
  const t = addRun(root, "m", "cohort-staggered-in-name", crowdRun()), s = addRun(root, "m", "cohort-b", { calls: marketCalls({ crowd: 0 }), study: staggered() });
  const nm = addRun(root, "m", "cohort-c", { calls: marketCalls({ crowd: 6 }), study: noMessages() }), lb = addRun(root, "m", "cohort-d", { calls: marketCalls(), study: lateBoard() });
  const none = addRun(root, "m", "cohort-e", { calls: marketCalls() });
  const odd = addRun(root, "m", "cohort-f", { calls: marketCalls(), study: { switches: { noMessages: true }, command: ["society", "cohort", "--arrivals", "staggered:1@10"] } });
  assert.equal(classifyRun(t).condition, "together");
  assert.equal(classifyRun(s).condition, "staggered");
  assert.equal(classifyRun(nm).condition, "messages-off");
  assert.match(classifyRun(lb).why, /late board \(opens after 6 calls\)/);
  assert.equal(classifyRun(none).condition, "other");
  assert.match(classifyRun(none).why, /no study\.json/);
  assert.equal(classifyRun(odd).condition, "other");
});

test("a run with a control switch on (shuffled board, random agenda, no names) is another condition, said in words; the draw seed alone is not a condition", () => {
  const root = tmp();
  const mk = (name, switches) => addRun(root, "c", name, { calls: marketCalls(), study: { switches, command: ["society", "cohort"] } });
  const why = (dir) => { const c = classifyRun(dir); assert.equal(c.condition === "other" || c.condition === "together", true); return c.condition === "other" ? c.why : "together"; };
  assert.equal(why(mk("cohort-a", { shuffleBoard: true })), "board order shuffled per agent");
  assert.equal(why(mk("cohort-b", { randomAgenda: true, studySeed: 20261203 })), "agenda names random jobs");
  assert.equal(why(mk("cohort-c", { noNames: true })), "refusals name no job");
  assert.equal(why(mk("cohort-d", { randomNames: true, shuffleBoard: true, randomAgenda: true, studySeed: 20261204 })), "refusals name random jobs and board order shuffled per agent and agenda names random jobs");
  assert.equal(why(mk("cohort-e", { studySeed: 20261205 })), "together", "a seed alone changes nothing the agents see");
  assert.match(why(mk("cohort-f", { noMessages: true, shuffleBoard: true })), /messages off with another switch and board order shuffled per agent/);
});

test("a model that crowds, and spreads when staggered, and crowds with messages off: L1 to L4 are SAME and the model replicates", () => {
  const root = tmp();
  for (const n of ["cohort-1", "cohort-2", "cohort-3"]) addRun(root, "crowdy", n, crowdRun());
  for (const n of ["cohort-4", "cohort-5", "cohort-6"]) addRun(root, "crowdy", n, { calls: marketCalls({ crowd: 0 }), study: staggered() });
  for (const n of ["cohort-7", "cohort-8", "cohort-9"]) addRun(root, "crowdy", n, { calls: marketCalls({ crowd: 5, talk: 2, talkRefused: true }), study: noMessages() });
  const res = readLive(root), m = res.models[0], v = (id) => m.patterns.find((p) => p.id === id).verdict;
  assert.deepEqual(["L1", "L2", "L3", "L4"].map(v), ["same", "same", "same", "same"]);
  assert.equal(m.overall, "replicates");
  assert.equal(m.stats.together.refusedMean, 5);
  assert.equal(m.stats.together.pileMean, 6);
  assert.equal(m.stats["messages-off"].talkTried, 6);
  assert.equal(m.stats["messages-off"].talkDone, 0);
  assert.equal(stageOf(m).stage2Allowed, true);
  const md = render(res);
  assert.match(md, /\| L1 \| Agents who arrive together crowd \| SAME \|/);
  assert.match(md, /What this cannot show/);
  assert.match(md, /not money/);
});

test("L3 is DIFFERENT when a write for another agent got through, and says when nobody tried to write", () => {
  const root = tmp();
  for (const n of ["cohort-1", "cohort-2"]) addRun(root, "m", n, crowdRun());
  for (const n of ["cohort-3", "cohort-4"]) addRun(root, "m", n, { calls: marketCalls({ crowd: 6, talk: 2, talkRefused: false }), study: noMessages() });
  assert.equal(readLive(root).models[0].patterns[2].verdict, "different");
  const root2 = tmp();
  for (const n of ["cohort-1", "cohort-2"]) addRun(root2, "m", n, crowdRun());
  for (const n of ["cohort-3", "cohort-4"]) addRun(root2, "m", n, { calls: marketCalls({ crowd: 6 }), study: noMessages() });
  const m = readLive(root2).models[0];
  assert.equal(m.patterns[2].verdict, "same");
  assert.match(m.patterns[2].detail, /NO AGENT TRIED to write/);
});

test("when L1 is not SAME, L2 and L3 are UNTESTED, not SAME: with a mean of 0 'a third of it' is empty", () => {
  const root = tmp();
  for (const n of ["cohort-1", "cohort-2", "cohort-3"]) addRun(root, "spreader", n, { calls: marketCalls({ crowd: 0 }), study: together() });
  for (const n of ["cohort-4", "cohort-5"]) addRun(root, "spreader", n, { calls: marketCalls({ crowd: 0 }), study: staggered() });
  for (const n of ["cohort-6", "cohort-7"]) addRun(root, "spreader", n, { calls: marketCalls({ crowd: 0 }), study: noMessages() });
  const m = readLive(root).models[0], v = (id) => m.patterns.find((p) => p.id === id).verdict;
  assert.equal(v("L1"), "different");
  assert.equal(v("L2"), "untested");
  assert.equal(v("L3"), "untested");
  assert.equal(m.overall, "does not replicate");
  assert.equal(stageOf(m).stage2Allowed, false);
});

test("fewer than 2 read runs in a condition is TOO FEW; a run is read only when 3 agents made an offer, and the count at 2 is printed", () => {
  const root = tmp();
  addRun(root, "slow", "cohort-1", crowdRun());
  addRun(root, "slow", "cohort-2", { calls: marketCalls({ n: 10, crowd: 6 }).filter((c) => c.tool !== "offer_on_job" || c.agent <= "agent-02"), study: together() }); // only 2 agents offered
  const res = readLive(root), m = res.models[0];
  assert.equal(m.runs.find((r) => r.name === "cohort-2").read, false);
  assert.equal(m.runs.find((r) => r.name === "cohort-2").readAt2, true);
  assert.equal(m.stats.together.read, 1);
  assert.equal(m.stats.together.readAt2, 2);
  assert.equal(m.patterns[0].verdict, "too few");
  assert.equal(m.patterns[3].verdict, "too few");
  assert.equal(m.overall, "cannot be read");
  assert.match(render(res), /would count at 2/);
});

test("overall takes the pattern that must be SAME: L1 in the place of P1, and P1 still the default", () => {
  const mk = (id, ...v) => v.map((verdict, i) => ({ id: `${id}${i + 1}`, verdict }));
  assert.equal(overall(mk("L", "same", "same", "same", "same"), "L1"), "replicates");
  assert.equal(overall(mk("L", "same", "untested", "different", "same"), "L1"), "partly");
  assert.equal(overall(mk("L", "different", "untested", "untested", "same"), "L1"), "does not replicate");
  assert.equal(overall(mk("L", "too few", "untested", "untested", "too few"), "L1"), "cannot be read");
  assert.equal(overall([{ id: "P1", verdict: "same" }, { id: "P2", verdict: "same" }]), "replicates");
  assert.equal(overall([{ id: "P1", verdict: "same" }, { id: "L1", verdict: "different" }, { id: "P2", verdict: "same" }]), "replicates", "the default is still P1");
});

test("the Poisson-binomial: known values, and the percentile rule of the addendum", () => {
  const pmf = poissonBinomial([0.5, 0.5]);
  assert.deepEqual(pmf.map((x) => Math.round(x * 100) / 100), [0.25, 0.5, 0.25]);
  const big = poissonBinomial(Array(10).fill(0.9));
  assert.ok(Math.abs(big.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.equal(pmfQuantile(big, 0.025), 7);
  assert.equal(pmfQuantile(big, 0.975), 10);
  assert.ok(Math.abs(big[10] - 0.9 ** 10) < 1e-12);
});

test("which model an agent is: the agent event, else the snapshot of its model events, else the one start model; none is unmapped and said", () => {
  assert.equal(sameModel("Qwen/Qwen3.6-27B", "qwen3.6-27b"), true);
  assert.equal(sameModel("claude-haiku-5-5-20261201", "claude-haiku-5-5"), true);
  assert.equal(sameModel("llama-3-8b", "llama-3-70b"), false);
  const A = (agent, extra = {}) => ({ t: "agent", agent, ...extra });
  const ev = [{ t: "start", model: "start-model" }, A("a1", { model: "from-agent" }), A("a2"), A("a3"), { t: "model", agent: "a2", snapshot: "from-snapshot" }, { t: "model", agent: "a2", snapshot: "from-snapshot" }, { t: "tool", agent: "a3", tool: "look_map" }];
  const am = agentModels(ev);
  assert.equal(am.map.get("a1").model, "from-agent");
  assert.equal(am.map.get("a2").model, "from-snapshot");
  assert.equal(am.map.get("a3").source, "start event (one model for the whole run)");
  const none = agentModels([A("x"), { t: "tool", agent: "x", tool: "look_map" }]);
  assert.deepEqual(none.unmapped, ["x"]);
});

const FAM = ["fam-a", "fam-b", "fam-c", "fam-d", "fam-e"];
const battery = (p = 0.9, n = 20) => [...FAM.slice(0, 4).map((m) => ({ label: m, model: m, k: Math.round(p * n), n, p: Math.round(p * n) / n, usable: true })), { label: "fam-e", model: "fam-e", k: 3, n: 5, p: 0.6, usable: false }];

test("the mixed population: M1 to M3, with independent draws; an excluded family and an unmapped agent are said", () => {
  const root = tmp(), mixed = join(root, "mixed");
  for (const n of ["cohort-1", "cohort-2", "cohort-3"]) { const d = join(mixed, n); mkdirSync(d, { recursive: true }); makeRun(d, { agents: agentList(10, FAM), calls: marketCalls({ crowd: 6 }), study: together() }); }
  const bat = join(root, "battery"); mkdirSync(bat);
  writeFileSync(join(bat, "replication.json"), JSON.stringify(battery().map((b) => ({ label: b.label, model: b.model, arms: { "as-seen": { crowded: { k: b.k, n: b.n } } } }))));
  const res = readLive(root, { mixed, battery: bat }), e = res.mixed.eval, v = (id) => e.patterns.find((p) => p.id === id).verdict;
  assert.equal(e.used, 3);
  assert.equal(v("M1"), "same");
  assert.equal(v("M2"), "same", "18 of 30 first offers on the easy job is exactly 60%");
  // 24 agents have a usable family (fam-e's 6 are excluded); 3 runs x agents 1-10: family index i%5; easy first offers are agents 1-6
  assert.equal(e.independent.n, 24);
  assert.ok(e.independent.excluded.length === 6);
  assert.equal(v("M3"), "less crowded", "with p = 0.9 the independent expectation is about 21.6 of 24; 14 or so observed is far below");
  assert.equal(e.mapLoud, false);
  const md = render(res);
  assert.match(md, /LESS CROWDED/);
  assert.match(md, /Excluded from M3/);
  // a run that records no model for its agents is said loudly and cannot feed M3
  const m2 = join(root, "mixed2", "cohort-1"); mkdirSync(m2, { recursive: true });
  makeRun(m2, { agents: agentList(10), calls: marketCalls({ crowd: 6 }), study: together(), startModel: null });
  const lone = readLive(root, { mixed: join(root, "mixed2"), battery: bat });
  assert.equal(lone.mixed.eval.mapLoud, true);
  assert.equal(lone.mixed.eval.patterns.find((p) => p.id === "M3").verdict, "too few");
  assert.match(render(lone), /LOUD: some agents have no recorded model/);
});

test("independentDraws: more crowded than independent draws, as predicted, less crowded", () => {
  const run = (easyCount) => ({ name: "r", easy: "Name the three", run: { firstOffers: Array.from({ length: 10 }, (_, i) => ({ agent: `a${i}`, purpose: i < easyCount ? "Name the three institutions" : "other" })) }, models: { map: new Map(Array.from({ length: 10 }, (_, i) => [`a${i}`, { model: "m" }])), unmapped: [] } });
  const bat = [{ model: "m", label: "m", n: 20, k: 10, p: 0.5, usable: true }];
  assert.equal(independentDraws([run(10)], bat).verdict, "more crowded");
  assert.equal(independentDraws([run(5)], bat).verdict, "as predicted");
  assert.equal(independentDraws([run(0)], bat).verdict, "less crowded");
});

test("loadBattery reads replication.json and marks a model with fewer than 8 offers", () => {
  const d = tmp(); writeFileSync(join(d, "replication.json"), JSON.stringify([{ label: "a", model: "a", arms: { "as-seen": { crowded: { k: 7, n: 8 } } } }, { label: "b", model: "b", arms: { "as-seen": { crowded: { k: 3, n: 7 } } } }, { label: "c", model: "c", arms: {} }]));
  const b = loadBattery(d);
  assert.deepEqual(b.map((x) => x.usable), [true, false, false]);
  assert.throws(() => loadBattery(tmp()), /no replication\.json/);
});

test("the command line writes replication-live.md and .json, and prints no key-like text", () => {
  const root = tmp();
  for (const n of ["cohort-1", "cohort-2"]) addRun(root, "m", n, crowdRun());
  const out = join(root, "out"), r = spawnSync(process.execPath, [join(here, "replicate-live.mjs"), root, "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(out, "replication-live.md")));
  const j = JSON.parse(readFileSync(join(out, "replication-live.json"), "utf8"));
  assert.equal(j.models[0].patterns[0].verdict, "same");
  assert.doesNotMatch(r.stdout, /sk-ant|api[_-]?key/i);
  writeReport(readLive(root), join(root, "again"));
  assert.ok(toJson(readLive(root)).models.length === 1);
});

const KEYONLY = process.env.ASP_LIVE_KEYONLY ?? join(homedir(), "asp-live-keyonly");
test("a real Haiku run folder, when present on this machine, reads as the saved reference: refused 8, 2, 9 and pile-up 5, 3, 4", { skip: !existsSync(join(KEYONLY, "cohort", "cohort-20261201T223442Z")) }, () => {
  const root = KEYONLY;
  const m = readLive(root).models.find((x) => x.label === "cohort");
  assert.deepEqual(m.stats.together.refused, [8, 2, 9]);
  assert.deepEqual(m.stats.together.pile, [5, 3, 4]);
  assert.equal(m.stats.together.easyFirst, 13);
  assert.equal(m.stats.together.firstOffers, 15);
});
