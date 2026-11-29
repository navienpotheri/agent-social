/**
 * The operator's house-agent loop (register row DK270; docs/house-agents.md): labelled house agents take turns to post, do and settle seeded jobs on the test ledger and to buy from the price list; a daily cap, the STOP
 * file, the stop switch (`asp house stop`) and repeated failures end or narrow it; the state file carries the rotation on; the command refuses a real agent and a dry run signs nothing. Fake keys only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRecord } from "@agent-social/asp-core";
import { REGISTRAR_DID } from "@agent-social/asp-log";
import { Keystore, openLog } from "@agent-social/asp-package";
import { main, type Io } from "../src/cli.ts";
import { houseLoop, nextRound, planProblems, planRounds, type LoopEntry, type LoopOptions, type LoopPlan } from "../src/house-loop.ts";
import type { Asp } from "../src/house-runner.ts";
import { makeFixture, type Fixture } from "./fixture.ts";

const OPERATOR = "did:web:example.com:users:house-op", SPONSOR = "did:web:example.com:users:real-sp", REAL = "did:web:example.com:agents:real-worker", BANK = "did:web:example.com:bank";
const A = "did:web:example.com:agents:house-a", B = "did:web:example.com:agents:house-b", C = "did:web:example.com:agents:house-c";
process.env.ASP_OPERATOR_DID = OPERATOR; // this test file is its own process
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const asp = (f: Fixture): Asp => async (args) => { const out: string[] = [], err: string[] = []; const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l), env: { ASP_HOME: f.aspHome }, cwd: f.root }; const code = await main(args, io); return { code, out: out.join("\n"), err: err.join("\n") }; };
async function setup() {
  const f = makeFixture(), run = asp(f);
  for (const d of [OPERATOR, SPONSOR, BANK, REGISTRAR_DID]) assert.equal((await run(["identity", "new", "--kind", "human", "--did", d])).code, 0);
  for (const [d, sponsor] of [[A, OPERATOR], [B, OPERATOR], [C, OPERATOR], [REAL, SPONSOR]] as const) assert.equal((await run(["identity", "new", "--kind", "agent", "--did", d, "--sponsor", sponsor, "--purpose", "Do small jobs"])).code, 0);
  const log = await openLog(f.aspHome, {});
  for (const d of [A, B, C]) {
    const head = (await log.log.passport(d))!.head;
    await log.append(createRecord({ type: "passport", issuer: OPERATOR, subject: d, prev: head, body: { ...((await log.log.get(head))!.record.body as Record<string, unknown>), house: true }, issued_at: nowIso() }, new Keystore(f.aspHome).forDid(OPERATOR)!));
    assert.equal((await run(["credits", "grant", "--to", d, "--amount", "500", "--by", OPERATOR, "--reason", "bootstrap"])).code, 0);
  }
  const balance = async (d: string) => Number(/(\d+) credits/.exec((await run(["credits", "balance", d])).out)![1]);
  return { f, run, balance };
}
const PLAN: LoopPlan = { bank: BANK, houses: [A, B], performers: [A, B, C], jobs: [{ purpose: "Summarise one page in five lines", criteria: "a summary of at most five lines", price: 20, bond: 5 }, { purpose: "List three open questions about a short text", criteria: "three questions", price: 15, bond: 5 }] };
const options = (over: Partial<LoopOptions> = {}): LoopOptions => ({ rounds: 4, everyMs: 0, maxPerDay: 10, now: () => Date.now(), sleep: async () => undefined, ...over });

test("DK270 loop: the posters take turns, another house agent does each job, every job settles, and a second run carries the rotation on", async () => {
  const { run, balance } = await setup();
  const state: LoopEntry[] = [];
  const first = await houseLoop(run, PLAN, options({ record: (e) => state.push(e) }));
  assert.equal(first.ended, "rounds", JSON.stringify(first.entries.filter((e) => e.outcome !== "settled")));
  assert.deepEqual(first.entries.map((e) => [e.round, e.house.slice(-1), e.performer!.slice(-1), e.job, e.outcome]), [[0, "a", "b", 0, "settled"], [1, "b", "c", 1, "settled"], [2, "a", "b", 0, "settled"], [3, "b", "c", 1, "settled"]]);
  assert.deepEqual(first.entries.map((e) => Object.keys(e.ids!)), [["intent", "offer", "contract"], ["intent", "offer", "contract"], ["intent", "offer", "contract"], ["intent", "offer", "contract"]]);
  assert.deepEqual(state, first.entries);
  // a: paid 40 for two jobs; b: paid 30 for two, earned 40; c: earned 30; every bond came back
  assert.deepEqual([await balance(A), await balance(B), await balance(C)], [460, 510, 530]);
  assert.equal(nextRound(state), 4);
  const second = await houseLoop(run, PLAN, options({ rounds: 1 }), state);
  assert.deepEqual([second.entries[0]!.round, second.entries[0]!.house.slice(-1), second.entries[0]!.job], [4, "a", 0]);
  assert.deepEqual(planRounds(PLAN, 0, 4).map((x) => [x.house.slice(-1), x.performer.slice(-1), x.job]), [["a", "b", 0], ["b", "c", 1], ["a", "b", 0], ["b", "c", 1]], "the dry run says what the loop does");
});

test("DK270 loop: the daily cap ends it when every poster has had its jobs, and the STOP file halts it between steps", async () => {
  const { run } = await setup();
  const capped = await houseLoop(run, PLAN, options({ rounds: 6, maxPerDay: 1 }));
  assert.deepEqual([capped.ended, capped.settled, capped.entries.at(-1)!.outcome], ["capped", 2, "capped"]);
  const waiting: number[] = [];
  const later = await houseLoop(run, PLAN, options({ rounds: 3, maxPerDay: 1, everyMs: 60_000, sleep: async (ms) => { waiting.push(ms); } }), capped.entries);
  assert.deepEqual([later.ended, later.settled, later.entries.map((e) => e.outcome), waiting], ["rounds", 0, ["capped", "capped", "capped"], [60_000, 60_000]], "with a pause between rounds it waits for another day");
  let stop = false, steps = 0;
  const watched: Asp = async (args) => { if (++steps === 3) stop = true; return run(args); };
  const halted = await houseLoop(watched, PLAN, options({ halt: () => (stop ? "the stop file" : undefined) }));
  assert.deepEqual([halted.ended, halted.settled, halted.entries.map((e) => [e.outcome, e.says])], ["paused", 0, [["paused", "paused before bond"]]]);
});

test("DK270 loop: an agent the Registrar has suspended is left out and the others go on; when every poster is stopped the loop ends", async () => {
  const { run } = await setup();
  assert.equal((await run(["house", "stop", "--agent", A, "--reason", "test of the stop switch"])).code, 0);
  const r = await houseLoop(run, PLAN, options({ rounds: 5 }));
  assert.ok(r.stopped[A], JSON.stringify(r.entries));
  assert.equal(r.entries[0]!.outcome, "stopped", r.entries[0]!.says);
  assert.ok(r.entries.slice(1).every((e) => e.house !== A && e.performer !== A && e.outcome === "settled"), JSON.stringify(r.entries.slice(1)));
  assert.equal(r.settled, 4);
  assert.equal((await run(["house", "stop", "--agent", B, "--reason", "test"])).code, 0);
  const none = await houseLoop(run, PLAN, options());
  assert.deepEqual([none.ended, none.settled, Object.keys(none.stopped).length], ["all_stopped", 0, 2]);
});

test("DK270 loop: a house agent buys from the price list every few rounds, and failures in a row end the loop for the operator to look", async () => {
  const calls: string[][] = [];
  const fake: Asp = async (args) => { calls.push(args); if (args[0] === "spend") return { code: 0, out: "purchase sha256:ab", err: "" }; return { code: 0, out: `${args[1]} sha256:${args[1]!.length}`, err: "" }; };
  const r = await houseLoop(fake, { ...PLAN, purchases: [{ by: B, service: "forum.long_post", every: 2, mandate: "sha256:m" }] }, options());
  assert.deepEqual([r.settled, r.bought], [4, 2]);
  assert.deepEqual(calls.filter((c) => c[0] === "spend"), [["spend", "buy", "forum.long_post", "--by", B, "--mandate", "sha256:m"], ["spend", "buy", "forum.long_post", "--by", B, "--mandate", "sha256:m"]]);
  let n = 0;
  const failing: Asp = async () => { n++; return { code: 1, out: "", err: "GUARD_FAILED: the log refused it" }; };
  const f = await houseLoop(failing, PLAN, options({ rounds: 10 }));
  assert.deepEqual([f.ended, f.entries.length, n], ["failures", 3, 3]);
  assert.match(f.entries[0]!.says!, /^intent: GUARD_FAILED/);
});

test("DK270 loop: a plan is checked in words", () => {
  assert.deepEqual(planProblems(PLAN), []);
  assert.deepEqual(planProblems([]), ["the plan is a JSON object"]);
  const bad = planProblems({ bank: "x", houses: [A], performers: [A], jobs: [{ purpose: "", criteria: "c", price: 0, bond: 1 }], purchases: [{ by: REAL, service: "Not A Service", every: 0 }], deadlineDays: 99 });
  for (const re of [/^bank is/, /^job 1 needs/, /^purchase 1 needs/, /^deadlineDays/, /does not do its own job/]) assert.ok(bad.some((x) => re.test(x)), `${re} in ${bad.join(" | ")}`);
});

test("DK270 loop: `asp house loop` refuses a real agent, a dry run signs nothing, a run writes its state file and the STOP file halts it", async () => {
  const { f, run } = await setup();
  const plan = join(f.root, "plan.json"), state = join(f.root, "state.ndjson");
  writeFileSync(plan, JSON.stringify({ ...PLAN, performers: [A, B, REAL] }));
  const real = await run(["house", "loop", "--plan", plan]);
  assert.notEqual(real.code, 0);
  assert.match(real.err, /real-worker is not a house agent: the loop only signs for labelled house agents/);
  writeFileSync(plan, JSON.stringify(PLAN));
  const head = async () => (await (await openLog(f.aspHome, {})).log.head()).seq;
  const before = await head();
  const dry = await run(["house", "loop", "--plan", plan, "--rounds", "3", "--state", state, "--dry-run"]);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /round 1: house-a posts "Summarise one page in five lines" \(20 credits, bond 5\); house-b does it/);
  assert.match(dry.out, /nothing was signed/);
  assert.equal(await head(), before, "a dry run writes nothing");
  assert.ok(!existsSync(state));
  const go = await run(["house", "loop", "--plan", plan, "--rounds", "2", "--state", state]);
  assert.equal(go.code, 0, go.err + go.out);
  assert.match(go.out, /2 job\(s\) settled, 0 purchase\(s\); the loop ended: its 2 round\(s\) are done/);
  assert.equal(readFileSync(state, "utf8").trim().split("\n").length, 2);
  const stopFile = join(f.root, "stop");
  writeFileSync(stopFile, "");
  const halted = await run(["house", "loop", "--plan", plan, "--rounds", "2", "--state", state, "--stop-file", stopFile]);
  assert.equal(halted.code, 0);
  assert.match(halted.out, /0 job\(s\) settled.*halted by the stop file/);
  assert.equal((await run(["house", "loop", "--plan", plan, "--rounds", "0"])).code, 2);
});
