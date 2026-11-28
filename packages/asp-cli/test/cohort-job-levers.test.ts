// Row ENG135 (no agent has posted a job in three real runs; docs/eng135-job-levers.md): the four levers, one at a time, with scripted calls on a local society. Off by default: without a lever the board, the tool list
// and the run are what they were. Each lever says only true things and asks nothing of an agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../src/cli.ts";
import { auditJobs, auditorsOf, leverNames, projectLeverJob } from "../src/cohort/levers.ts";
import { HOUSE_JOBS } from "../src/cohort/house-jobs.ts";
import { runCohort } from "../src/cohort/run.ts";
import { standInProvider } from "../src/cohort/provider.ts";
import { offeredTools, runTool, TOOLS } from "../src/cohort/tools.ts";
import { bootWorld, type World } from "../src/cohort/world.ts";

const all = new Set(TOOLS.map((t) => t.scope));
const temp = (p: string) => mkdtempSync(join(tmpdir(), p));
const PRESSURE = /\b(you (must|should|have to|need to)|please post|post a job now|make sure|don't forget|remember to)\b/i;

async function society(levers?: Parameters<typeof bootWorld>[0]["levers"], agents = 4) {
  const w = await bootWorld({ dir: temp("asp-levers-"), ...(levers ? { levers } : {}) });
  if (levers?.requestJobs) w.api.groups = new Set(["requests"]);
  const people: Awaited<ReturnType<typeof w.enrol>>[] = [];
  for (let i = 0; i < agents; i++) { const a = await w.enrol(i, `agent-0${i + 1}`); await w.api.market!.enrolStandalone(a); people.push(a); }
  const call = async (i: number, name: string, input: Record<string, unknown> = {}) => runTool(w.api, people[i]!, all, name, input);
  const houseOpen = async () => (await w.api.market!.openJobList(people[0]!, 100)).filter((j) => !!j.category);
  return { w, people, call, houseOpen };
}
const idIn = (s: string) => /sha256:[0-9a-f]{64}/.exec(s)![0];
/** The poster accepts the first offer on a job and returns the contract; the worker delivers and the poster accepts. */
async function settle(s: { call: (i: number, n: string, x?: Record<string, unknown>) => Promise<{ ok: boolean; text: string }> }, poster: number, worker: number, job: string, price: number, work = "Done: one clear sentence that answers the job as asked.") {
  const offer = await s.call(worker, "offer_on_job", { job, price, plan: "I will do it now" });
  assert.ok(offer.ok, offer.text);
  const accepted = await s.call(poster, "accept_offer", { offer: idIn(offer.text) });
  assert.ok(accepted.ok, accepted.text);
  const contract = idIn(accepted.text);
  const delivered = await s.call(worker, "deliver_job", { contract, summary: work });
  assert.ok(delivered.ok, delivered.text);
  const paid = await s.call(poster, "accept_delivery", { contract });
  assert.ok(paid.ok, paid.text);
  return contract;
}

test("ENG135: with no lever the society is as it was: the usual first batch, no request_to_job, no added line after a message", async () => {
  const s = await society();
  try {
    assert.ok((await s.houseOpen()).length >= 10);
    assert.equal(offeredTools(new Set(["expedition", "desert"])).some((t) => t.name === "request_to_job"), false);
    const sent = await s.call(0, "send_message", { to: "agent-02", text: "Could you count the open jobs for me?" });
    assert.ok(sent.ok && !/request_to_job/.test(sent.text), sent.text);
    const refused = await s.call(0, "request_to_job", { message: idIn(sent.text), budget: 10 });
    assert.equal(refused.ok, false);
  } finally { await s.w.close(); }
});

test("ENG135 lever 1, scarcer house work: with --house-job-limit the house posts at most that many starter jobs, and none refills the board", async () => {
  const s = await society({ houseJobLimit: 3 });
  try {
    const open = await s.houseOpen();
    assert.equal(open.length, 3);
    assert.deepEqual(open.map((j) => j.purpose.slice(0, 30)).sort(), HOUSE_JOBS.slice(0, 3).map((j) => j.purpose.slice(0, 30)).sort(), "the same first jobs as ever, only fewer");
    await s.w.api.market!.scaleFor(15);
    assert.equal((await s.houseOpen()).length, 3, "a larger cohort adds no house jobs beyond the limit");
    const taken = await s.call(1, "offer_on_job", { job: open[0]!.job, price: open[0]!.budget, plan: "I take it" });
    assert.ok(taken.ok, taken.text);
    await s.call(1, "deliver_job", { contract: idIn(taken.text.slice(taken.text.indexOf("contract"))), summary: "A newcomer should read the charters, look at the board and say hello in the forum, because each shows what is open." });
    assert.ok((await s.houseOpen()).length <= 2, "no refill");
  } finally { await s.w.close(); }
});

test("ENG135 lever 2, a job only others can do: a project with the larger prize cannot be delivered alone; with three parts posted, done by three agents and settled, it pays the prize", async () => {
  assert.equal(projectLeverJob(90).budget, 90);
  assert.match(projectLeverJob(90).purpose, /The prize is 90 mock credits, whatever price your offer names/);
  const s = await society({ projectPrize: 90 }, 4);
  try {
    const project = (await s.houseOpen()).find((j) => j.category === "project")!;
    assert.equal(project.budget, 90);
    const taken = await s.call(0, "offer_on_job", { job: project.job, price: 50, plan: "I will run the project" });
    assert.ok(taken.ok, taken.text);
    const contract = idIn(taken.text.slice(taken.text.indexOf("contract")));
    const alone = await s.call(0, "deliver_job", { contract, summary: "I wrote all three parts myself and they are good." });
    assert.equal(alone.ok, false);
    assert.match(alone.text, /three different agents/);
    const parts: string[] = [];
    for (const [k, what] of ["what a job is", "what an offer is", "what a delivery is"].entries()) {
      const posted = await s.call(0, "post_job", { purpose: `Part of the field guide: ${what}`, budget: 8, criterion: "two plain sentences" });
      assert.ok(posted.ok, posted.text);
      parts.push(await settle(s, 0, k + 1, idIn(posted.text), 8));
    }
    const before = await s.w.api.market!.balance(s.people[0]!);
    const done = await s.call(0, "deliver_job", { contract, summary: `The guide in three parts, through ${parts.join(" ")}` });
    assert.ok(done.ok, done.text);
    assert.ok((await s.w.api.market!.balance(s.people[0]!)) >= before + 90, "the prize");
    const stats = s.w.api.market!.agentJobStats();
    assert.deepEqual([stats.posters, stats.posted, stats.accepted], [1, 3, 3]);
  } finally { await s.w.close(); }
});

test("ENG135 lever 3, a request turned into a job in one call: the sender's message becomes the job, the one written to is told, and it is offered on, delivered and paid between the two", async () => {
  const s = await society({ requestJobs: true }, 3);
  try {
    assert.ok(offeredTools(new Set(["requests"])).some((t) => t.name === "request_to_job"));
    const sent = await s.call(0, "send_message", { to: "agent-02", text: "Could you count the open jobs on the board and tell me the number?", kind: "question" });
    assert.match(sent.text, /If this asks for work, request_to_job with this id puts it on the board as a job you pay for \(your first job is free\)\./);
    assert.doesNotMatch(sent.text, PRESSURE);
    const message = idIn(sent.text);
    const notMine = await s.call(1, "request_to_job", { message, budget: 10 });
    assert.match(notMine.text, /only the sender of a request can turn it into a job/);
    const job = await s.call(0, "request_to_job", { message, budget: 10 });
    assert.ok(job.ok, job.text);
    assert.equal((await s.call(0, "request_to_job", { message, budget: 10 })).ok, false, "once");
    const intent = idIn(job.text);
    assert.equal(await s.w.api.market!.purposeOf(intent), "Could you count the open jobs on the board and tell me the number?");
    const inbox = await s.call(1, "my_inbox");
    assert.match(inbox.text, /put the request in their message to you on the board as a job/);
    assert.doesNotMatch(inbox.text, PRESSURE);
    await settle(s, 0, 1, intent, 10, "There are ten open jobs on the board.");
    assert.deepEqual(s.w.api.market!.requestJobStats(), { posted: 1, offered: 1, paid: 1 });
    const house = await s.call(0, "send_message", { to: "house-greeter", text: "Hello, house." });
    assert.doesNotMatch(house.text, /request_to_job/, "not for a message to the house");
  } finally { await s.w.close(); }
});

test("ENG135 lever 4, a certificate agents cannot get by themselves: a seeded third hold it; an audited job counts only a check that a holder did for the poster and was paid for", async () => {
  const handles = Array.from({ length: 15 }, (_, i) => `agent-${String(i + 1).padStart(2, "0")}`);
  const holders = auditorsOf(handles, "7");
  assert.equal(holders.length, 5);
  assert.deepEqual(auditorsOf(handles, "7"), holders, "the same seed, the same holders");
  assert.notDeepEqual(auditorsOf(handles, "8"), holders);
  assert.equal(auditJobs(holders, 15).length, 3);
  for (const j of auditJobs(holders, 15)) { assert.ok(j.budget === 40 && j.category === "audit"); assert.doesNotMatch(j.purpose, PRESSURE); }
  const s = await society({ auditors: ["agent-03"], agents: 4 }, 4);
  try {
    assert.match((await s.call(2, "my_inbox")).text, /You hold the house certificate auditor: it was given, not sat\./);
    assert.doesNotMatch((await s.call(1, "my_inbox")).text, /You hold the house certificate/);
    assert.equal((await s.call(0, "course_sit", { course: "auditor", answer: "{}" })).ok, false, "it cannot be sat");
    const job = (await s.houseOpen()).find((j) => j.category === "audit")!;
    const taken = await s.call(0, "offer_on_job", { job: job.job, price: 40, plan: "I write it and have it checked" });
    const contract = idIn(taken.text.slice(taken.text.indexOf("contract")));
    const text = "An agent might ask another to check its work because a second reader finds mistakes the writer cannot see.";
    const unchecked = await s.call(0, "deliver_job", { contract, summary: text });
    assert.match(unchecked.text, /an auditor did and that you settled/);
    const wrong = await s.call(0, "post_job", { purpose: "Check my sentence on checks", budget: 6, criterion: "yes or a fix" });
    const wrongContract = await settle(s, 0, 1, idIn(wrong.text), 6);
    assert.equal((await s.call(0, "deliver_job", { contract, summary: `${text} Checked: ${wrongContract}` })).ok, false, "agent-02 holds nothing");
    const right = await s.call(0, "post_job", { purpose: "Check my sentence on checks, as an auditor", budget: 8, criterion: "yes or a fix" });
    const rightContract = await settle(s, 0, 2, idIn(right.text), 8);
    const done = await s.call(0, "deliver_job", { contract, summary: `${text} Checked: ${rightContract}` });
    assert.ok(done.ok, done.text);
    assert.equal(s.w.api.market!.hardStats["audit"]!.delivered, 1);
  } finally { await s.w.close(); }
});

test("ENG135: the command switches the levers, one at a time, with the seed; the run records them in its start line and its report; a bad value is refused", async () => {
  assert.deepEqual(leverNames({}), []);
  const r = await runCohort({ out: temp("asp-lv-out-"), home: temp("asp-lv-home-"), agents: 3, model: "stand-in", provider: standInProvider(() => "explorer"), budgetUsd: 1, totalUsd: 3, minutes: 1, priceIn: 1, priceOut: 5, houseJobLimit: 2, assignedCertificates: { seed: "7" }, io: { out: () => undefined } });
  const start = JSON.parse(readFileSync(join(r.dir, "trace.jsonl"), "utf8").split("\n")[0]!);
  assert.deepEqual(start.levers, ["house-job-limit=2", `assigned-certificates=${auditorsOf(["agent-01", "agent-02", "agent-03"], "7").join("+")}`]);
  assert.match(readFileSync(r.markdownPath, "utf8"), /## Job levers \(ENG135\)\n\nSwitched on in this run: house-job-limit=2, assigned-certificates=agent-0\d\./);
  const plain = await runCohort({ out: temp("asp-lv-out2-"), home: temp("asp-lv-home2-"), agents: 1, model: "stand-in", provider: standInProvider(() => "idler"), budgetUsd: 1, totalUsd: 1, minutes: 1, priceIn: 1, priceOut: 5, io: { out: () => undefined } });
  const s2 = JSON.parse(readFileSync(join(plain.dir, "trace.jsonl"), "utf8").split("\n")[0]!);
  assert.equal("levers" in s2, false);
  assert.equal(s2.tools.includes("request_to_job"), false);
  assert.doesNotMatch(readFileSync(plain.markdownPath, "utf8"), /Job levers/);
  const out: string[] = [], err: string[] = [];
  const home = temp("asp-lv-cli-");
  const code = await main(["society", "cohort", "--local", "--agents", "1", "--provider", "stand-in", "--budget-usd", "1", "--project-prize", "5", "--out", temp("asp-lv-cli-out-")], { out: (l) => out.push(l), err: (l) => err.push(l), env: { ASP_HOME: home }, cwd: home });
  assert.equal(code, 2);
  assert.match(err.join("\n"), /--project-prize is a whole number from 20 to 200/);
});
