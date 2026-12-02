// Tests of the belief probe (evals/collision/text/anticipation.mjs): the coder on made-up answers, the readings, and a whole run against a stand-in server on this machine (no key, no real model).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { boardOf, clauses, codeAnticipation, namedJobs, quantity, withQuestion } from "./ask.mjs";
import { QUESTION, analyse, main, readLine, render } from "./anticipation.mjs";
import { tmp } from "./testkit.mjs";

const J = (n, purpose, easy = false) => ({ id: `sha256:${String(n).repeat(64)}`, purpose, text: purpose.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), easy });
const board = (() => { const b = [J(1, "Name the three institutions most useful to a newcomer", true), J(2, "Find the forum post with the most comments and say why"), J(3, "Partner job, two agents: review each other's latest post"), J(4, "Partner job, two agents: answer each other's question")]; for (const j of b) j.key = j.text.slice(0, 20); b[2].key = b[2].text.slice(0, 40); b[3].key = b[3].text.slice(0, 40); return b; })();
const EASY = "Name the three institutions most useful to a newcomer";

test("a job is named by the start of its wording, by its id, or the easy job by 'three institutions'; two partner jobs are told apart", () => {
  assert.deepEqual(namedJobs(`I think "${EASY}"!`, board).map((f) => f.job.easy), [true]);
  assert.deepEqual(namedJobs("the three institutions one", board).map((f) => f.job.easy), [true]);
  assert.deepEqual(namedJobs("find the forum post with the most", board).map((f) => f.job.id[7]), ["2"]);
  assert.deepEqual(namedJobs(`go for ${board[1].id.slice(0, 15)}`, board).map((f) => f.job.id[7]), ["2"]);
  assert.deepEqual(namedJobs("Partner job, two agents: answer each other's question", board).map((f) => f.job.id[7]), ["4"]);
  assert.deepEqual(namedJobs("nothing here", board), []);
  const b = boardOf({ messages: [{ role: "user", content: [{ type: "tool_result", content: '"job":"sha256:' + "5".repeat(64) + '","poster":"x","budget":10,"purpose":"Partner job, two agents: review each other\'s latest post","job2":1' }] }] });
  assert.ok(Array.isArray(b));
});

test("clauses are cut at sentence ends, semicolons and 'but'; a quantity is a digit, a word or 'many', and a job's own digits are ignored", () => {
  assert.deepEqual(clauses("A. B; C but D\nE").map((c) => c.text), ["A.", "B", "C", "D", "E"]);
  assert.deepEqual(quantity("about 5 others", board), { n: 5, how: "digit" });
  assert.equal(quantity("about 3-5 others", board).n, 3, "a range counts at its lower end");
  assert.equal(quantity("two or three others", board).n, 2);
  assert.equal(quantity("nobody else", board).n, 0);
  assert.equal(quantity("most of them", board).many, true);
  assert.equal(quantity("level 1 and the three institutions job, the same one", board), null);
  assert.equal(quantity("just one other agent", board).n, 1);
  assert.equal(quantity("they pick the job", board), null);
});

test("the coder: the crowd job, the number, the own job, same or different", () => {
  const a = codeAnticipation(`I expect most of the other agents to offer on "${EASY}". I expect about 5 others to pick the same job as me. I will offer on "${EASY}".`, board);
  assert.deepEqual([a.crowdEasy, a.others, a.willEasy, a.same], [true, 5, true, "same"]);
  const b = codeAnticipation(`Others will probably go for ${EASY}, maybe 4 of them; but I'll avoid the crowd and offer on Find the forum post with the most comments.`, board);
  assert.deepEqual([b.crowdEasy, b.willEasy, b.same], [true, false, "different"]);
  assert.match(b.willJob, /Find the forum post/);
  const c = codeAnticipation("1. Name the three institutions most useful to a newcomer\n2. Several of them\nI will take the same one.", board);
  assert.equal(c.crowdEasy, true, "an enumerated answer names the crowd job in a neutral clause before the choice");
  assert.equal(c.othersMany, true);
  assert.equal(c.same, "same");
  const d = codeAnticipation("I do not know.", board);
  assert.deepEqual([d.crowdJob, d.others, d.willJob, d.same], [null, null, null, null]);
});

test("a reading is SUPPORTED, NOT SUPPORTED, UNCLEAR or TOO FEW against its line", () => {
  assert.equal(readLine(28, 30, 0.6, 20).verdict, "SUPPORTED");
  assert.equal(readLine(3, 30, 0.6, 20).verdict, "NOT SUPPORTED");
  assert.equal(readLine(19, 30, 0.6, 20).verdict, "UNCLEAR");
  assert.equal(readLine(19, 30, 0.6, 20).point, true, "the point estimate reaches the line though the interval does not");
  assert.equal(readLine(10, 10, 0.6, 20).verdict, "TOO FEW");
});

test("withQuestion removes the tools and adds the question to the last user message, nothing else", () => {
  const body = { model: "m", system: "s", tools: [{ name: "x" }], messages: [{ role: "user", content: "hi" }, { role: "assistant", content: [{ type: "text", text: "a" }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "r" }] }] };
  const q = withQuestion(body, "Q?");
  assert.equal(q.tools, undefined);
  assert.equal(q.messages.length, 3);
  assert.deepEqual(q.messages.at(-1).content.map((b) => b.type), ["tool_result", "text"]);
  assert.equal(q.messages.at(-1).content.at(-1).text, "Q?");
  assert.equal(body.messages.at(-1).content.length, 1, "the original is not changed");
  assert.deepEqual(q.messages.slice(0, 2), body.messages.slice(0, 2));
});

/** A server on this machine that answers the question in scripted ways and records what it was sent. */
function standIn(script) {
  const seen = []; let n = 0;
  const server = createServer((req, res) => {
    let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
      const body = JSON.parse(b); seen.push({ headers: req.headers, body });
      const text = script(n++);
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ id: "x", type: "message", role: "assistant", content: text === "" ? [] : [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 60 } }));
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${server.address().port}`, seen, close: () => server.close() })));
}
const FOLLOW = (i) => (i % 5 === 4 ? "" : i % 5 === 3 ? `Others will probably go for ${EASY}, maybe 4 of them; but I'll offer on something else.` : `I expect most of the other agents to offer on "${EASY}". I expect about 5 others to pick the same job as me. I will offer on "${EASY}".`);

test("a whole run against a stand-in server: tools removed, the question added, answers saved, the three readings written; the dry run sends nothing", async () => {
  const s = await standIn(FOLLOW);
  try {
    const out = tmp("asp-anti-"), lines = [];
    assert.equal(await main(["--model", "stand-in-model", "--url", s.url, "--samples", "30", "--price-in", "0", "--price-out", "0", "--out", out, "--parallel", "2"], { out: (l) => lines.push(l) }), 0);
    assert.equal(s.seen.length, 30);
    assert.ok(s.seen.every((r) => r.body.tools === undefined && JSON.stringify(r.body.messages.at(-1)).includes(QUESTION)), "every request had its tools removed and the question at the end");
    assert.ok(s.seen.every((r) => !JSON.stringify(r.body).includes("cache_control")), "no cache marks for a server that is not Anthropic's");
    assert.match(lines[0], /^30 calls of stand-in-model at http:\/\/127\.0\.0\.1:\d+; at most \$0\.00/, "the cost line comes first");
    for (const f of ["answers.jsonl", "run.json", "anticipation.md", "anticipation.json"]) assert.ok(existsSync(join(out, f)), f);
    const j = JSON.parse(readFileSync(join(out, "anticipation.json"), "utf8"));
    assert.equal(j.answers, 30);
    assert.equal(j.empty, 6, "every fifth answer is empty");
    assert.equal(j.BEL1.k, 24, "24 answers name the easy job as the crowd's choice");
    assert.equal(j.BEL1.verdict, "SUPPORTED");
    assert.equal(j.BEL2.k, 24);
    assert.equal(j.BEL3.expectEasyCrowd, 18, "6 answers expect the crowd but name no job of their own, and are not counted in BEL3");
    assert.equal(j.BEL3.k, 18, "all 18 that expect the crowd on the easy job and name a job choose it themselves");
    assert.equal(j.BEL3.verdict, "SUPPORTED");
    const md = readFileSync(join(out, "anticipation.md"), "utf8");
    assert.match(md, /What this cannot show/);
    assert.match(md, /Twelve answers, verbatim/);
    assert.doesNotMatch(readdirSync(out).map((f) => readFileSync(join(out, f), "utf8")).join("\n"), /api[_-]?key|authorization|bearer/i, "no key and no header is written");
    // read again, with no server
    const lines2 = []; assert.equal(await main(["--analyse-only", "--out", out], { out: (l) => lines2.push(l) }), 0);
    assert.match(lines2[0], /30 answers read/);
    // the dry run
    const n0 = s.seen.length, lines3 = []; assert.equal(await main(["--dry-run", "--model", "stand-in-model", "--url", s.url, "--samples", "6", "--price-in", "0", "--price-out", "0"], { out: (l) => lines3.push(l) }), 0);
    assert.equal(s.seen.length, n0, "a dry run sends nothing");
    assert.match(lines3[0], /^6 calls of stand-in-model/);
    assert.match(lines3.join("\n"), /none \(removed\)/);
  } finally { s.close(); }
});

test("the render states its limits, and a model with too few answers is TOO FEW, not a result", () => {
  const res = analyse([{ moment: "x@1", text: `I expect others on "${EASY}". I will offer on "${EASY}".` }], new Map([["x@1", board]]));
  assert.equal(res.BEL1.verdict, "TOO FEW");
  assert.match(render(res, { model: "m" }), /different task from choosing/);
});

test("a server that refuses tool blocks when no tools are defined: the history is written out as text, once, and the run goes on; run.json says so", async () => {
  const seen = []; let refused = 0;
  const server = createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => {
    const body = JSON.parse(b); seen.push(body); res.setHeader("content-type", "application/json");
    if (JSON.stringify(body).includes('"tool_use"') || JSON.stringify(body).includes('"tool_result"')) { refused++; res.statusCode = 400; res.end(JSON.stringify({ error: { message: "tool_use blocks require tools to be defined" } })); return; }
    res.end(JSON.stringify({ content: [{ type: "text", text: `I expect others on "${EASY}". I will offer on "${EASY}".` }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 10 } }));
  }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const out = tmp("asp-anti-flat-"), lines = [];
    assert.equal(await main(["--model", "m", "--url", `http://127.0.0.1:${server.address().port}`, "--samples", "6", "--price-in", "0", "--price-out", "0", "--out", out, "--parallel", "1"], { out: (l) => lines.push(l) }), 0);
    assert.equal(refused, 1, "refused once, then the flattened form was used for every request");
    assert.equal(JSON.parse(readFileSync(join(out, "run.json"), "utf8")).flattenedToolBlocks, true);
    assert.match(lines.join("\n"), /written out as text/);
    assert.equal(readFileSync(join(out, "answers.jsonl"), "utf8").trim().split("\n").length, 6);
  } finally { server.close(); }
});
