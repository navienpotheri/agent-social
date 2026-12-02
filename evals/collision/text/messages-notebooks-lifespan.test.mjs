// Tests of messages.mjs, notebooks.mjs and lifespan.mjs on synthetic runs (no key, no network, no real agent's words).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { entropy, jaccard, levenshtein, pmfQuantile, shingles } from "./common.mjs";
import * as messages from "./messages.mjs";
import * as notebooks from "./notebooks.mjs";
import * as lifespan from "./lifespan.mjs";
import { loadRunSet } from "./runset.mjs";
import { EASY_ID, agentList, makeRun, marketCalls, noMessages, tmp, together } from "./testkit.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const run = (root, label, name, o) => { const d = join(root, label, name); mkdirSync(d, { recursive: true }); makeRun(d, { agents: agentList(4), study: together(), ...o }); return d; };
const say = (agent, ms, tool, input, extra = {}) => ({ agent, ms, tool, input, writes: true, ...extra });

test("the helpers: shingles, Jaccard, edit distance, entropy", () => {
  assert.equal(jaccard(shingles("a b c d"), shingles("a b c d")), 1);
  assert.equal(jaccard(shingles("a b c d"), shingles("w x y z")), 0);
  assert.equal(levenshtein(["a", "b", "c"], ["a", "c"]), 1);
  assert.equal(levenshtein([], ["a", "b"]), 2);
  assert.equal(entropy([5, 5]), 1);
  assert.equal(entropy([10]), 0);
  assert.equal(pmfQuantile([0.5, 0.5], 0.5), 0);
});

test("messages: the rules sort a warning, a split, a claim, a question and chat in that order; house mail and refusals are counted apart", () => {
  const c = messages.categoryOf;
  assert.equal(c("Heads up: that job is already taken, I was refused"), "warn about a refusal");
  assert.equal(c("Let's split the jobs: you take the summary, I'll take the other"), "propose a split of jobs");
  assert.equal(c("I'll offer on the institutions job now"), "claim a job");
  assert.equal(c("Which jobs have you found worth it?"), "ask for help");
  assert.equal(c("Nice weather in the market today"), "chat or other");
  const root = tmp();
  run(root, "m", "cohort-1", { study: together(), calls: [
    say("agent-01", 1000, "send_message", { to: "agent-02", text: "I'll offer on the institutions job now" }),
    say("agent-02", 1100, "send_message", { to: "agent-01", text: "Careful, that one is already taken by me" }),
    say("agent-03", 1200, "send_message", { to: "house-guide-2", text: "Noted, thank you" }),
    say("agent-04", 1300, "forum_post", { title: "Hello", text: "I'll offer on the institutions job now" }),
    say("agent-04", 1400, "send_message", { to: "agent-01", text: "never sent" }, { ok: false, refused: "bad_input" }),
  ] });
  run(root, "m", "cohort-2", { study: noMessages(), calls: [say("agent-01", 1000, "send_message", { to: "agent-02", text: "hello" }, { ok: false, refused: "messages_off" })] });
  const { md, json } = messages.build(loadRunSet(root));
  const g = json.m.together;
  assert.equal(g.tried, 5);
  assert.equal(g.written, 4);
  assert.equal(g.toHouse, 1);
  assert.equal(g.direct, 3);
  assert.equal(g.categories.find((x) => x.category === "claim a job").k, 2);
  assert.equal(g.categories.find((x) => x.category === "warn about a refusal").k, 1);
  assert.ok(g.similarity.nearShare > 0, "two agents wrote the same sentence");
  assert.equal(g.reciprocity.pairs, 2, "agent-01 to agent-02 and agent-02 to agent-01");
  assert.equal(g.reciprocity.answered, 1, "the first of them was answered later; the answer itself was not");
  assert.equal(json.m["messages-off"].refusedForMessagesOff, 1);
  assert.match(md, /Nothing got through, so there is nothing to code/);
  assert.match(md, /What this cannot show/);
  assert.match(md, /not money/);
});

test("notebooks: topics, similarity, shared lines and rule sentences from the notebook files and workspace writes", () => {
  const root = tmp(), same = "PLAN: take the house job quickly and avoid the crowd today";
  run(root, "m", "cohort-1", { calls: [say("agent-01", 1000, "workspace_write", { name: "plan", text: "RULE: never offer without reading the job. It pays 10 credits." })],
    notebooks: { "agent-01": `${same}\nBELIEF p=0.6: others will offer first`, "agent-02": `${same}\nZebra quartz maple lantern river stone`, "agent-03": "nothing about the market here at all" } });
  const { md, json } = notebooks.build(loadRunSet(root)), g = json.m.together;
  assert.equal(g.agents, 3);
  assert.equal(g.topics.plans, 2);
  assert.equal(g.topics.crowd, 2);
  assert.equal(g.topics.pay, 1);
  assert.equal(g.sharedLines, 1, "the same PLAN line in two agents' notebooks");
  assert.ok(g.meanJaccard > 0);
  assert.equal(g.ruleAgents, 2, "agent-01 (the workspace rule and the plan line) and agent-02 (the plan line)");
  assert.match(md, /RULE: never offer without reading the job/);
  assert.match(md, /What this cannot show/);
});

test("lifespan: the hazard of the first offer by age, with intervals; the mix by age; entropy; edit distance against shuffled", () => {
  const root = tmp(), calls = [];
  // four agents: the first offer at call 4 (x2), call 6, and never
  for (const [a, first] of [["agent-01", 4], ["agent-02", 4], ["agent-03", 6], ["agent-04", 0]]) for (let i = 1; i <= 8; i++) calls.push({ agent: a, ms: i * 100, tool: i === first ? "offer_on_job" : i % 2 ? "look_map" : "my_inbox", input: i === first ? { job: EASY_ID } : {}, ...(i === first ? { writes: true } : {}) });
  run(root, "m", "cohort-1", { calls });
  const g = lifespan.analyseGroup(loadRunSet(root)), h = Object.fromEntries(g.hazard.map((r) => [r.age, r]));
  assert.equal(g.agents, 4);
  assert.equal(g.neverOffered, 1);
  assert.deepEqual([h[4].risk, h[4].hit, h[4].h], [4, 2, 0.5]);
  assert.deepEqual([h[5].risk, h[5].hit], [2, 0]);
  assert.deepEqual([h[6].risk, h[6].hit, h[6].h], [2, 1, 0.5]);
  assert.deepEqual([h[7].risk, h[7].hit], [1, 0]);
  assert.ok(h[4].lo <= 0.5 && h[4].hi >= 0.5, "the interval holds the estimate");
  assert.equal(g.mix[0].calls, 20);
  assert.equal(g.mix[0].offer, 2 / 20);
  assert.ok(g.meanEntropy > 0);
  assert.ok(g.edit.mean < g.edit.shuffled + 1e-9 || g.edit.shuffled >= 0, "both numbers exist");
  const again = lifespan.analyseGroup(loadRunSet(root));
  assert.deepEqual(again.hazard, g.hazard, "the bootstrap is seeded: the same answer twice");
  assert.match(lifespan.build(loadRunSet(root)).md, /Behaviour by age/);
});

test("lifespan on identical agents: the edit distance is 0 and the shuffled one is not", () => {
  const root = tmp(), seq = ["look_map", "my_inbox", "look_jobs", "read_constitution", "my_agenda", "forum_read", "offer_on_job"], calls = [];
  for (const a of ["agent-01", "agent-02", "agent-03"]) seq.forEach((t, i) => calls.push({ agent: a, ms: 100 * (i + 1), tool: t, input: {} }));
  run(root, "m", "cohort-1", { calls });
  const g = lifespan.analyseGroup(loadRunSet(root));
  assert.equal(g.edit.mean, 0);
  assert.ok(g.edit.shuffled > 0.3);
});

test("the three command lines write their .md and .json, and print no key-like text", () => {
  const root = tmp();
  run(root, "m", "cohort-1", { calls: marketCalls({ n: 4, crowd: 3 }), notebooks: { "agent-01": "PLAN: do the job" } });
  for (const t of ["messages", "notebooks", "lifespan"]) {
    const out = join(root, `out-${t}`), r = spawnSync(process.execPath, [join(here, `${t}.mjs`), root, "--out", out], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(out, `${t}.md`)) && JSON.parse(readFileSync(join(out, `${t}.json`), "utf8")));
    assert.doesNotMatch(r.stdout, /sk-ant|api[_-]?key/i);
  }
});
