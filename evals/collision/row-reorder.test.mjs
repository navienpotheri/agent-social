// The row-reorder test, checked on stand-in models: no model, no key and no network beyond this machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARMS, latestRows, main, momentsOf, orderFor, reorderText, seeded, summarise, withOrder } from "./row-reorder.mjs";

const [A, B, C, D] = ["a", "b", "c", "d"].map((c) => `sha256:${c.repeat(64)}`);
const row = (job, purpose) => JSON.stringify({ job, poster: "ann", offers: 0, purpose });
const board = (jobs, cut) => `{"ok":true,"note":"x","result":[${jobs.map((j, i) => row(j, `job ${i}`)).join(",")}${cut ? `,{"job":"${cut}","poster":"bo` : "]}"}`;
const look = (id, content) => [
  { role: "assistant", content: [{ type: "tool_use", id, name: "mcp__society__look_jobs", input: {} }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] },
];
const offer = (job) => ({ content: [{ type: "tool_use", id: "o", name: "mcp__society__offer_on_job", input: { job, price: 5, plan: "x" } }], stop_reason: "tool_use" });
const request = (messages) => ({ model: "openai/stand-in", max_tokens: 100, system: "you are an agent", tools: [], messages });

function runFolder(agents) {
  const dir = mkdtempSync(join(tmpdir(), "row-reorder-"));
  const run = join(dir, "cohort-1");
  for (const [name, turns] of Object.entries(agents)) {
    mkdirSync(join(run, "agents", name), { recursive: true });
    writeFileSync(join(run, "agents", name, "turns.jsonl"), turns.map((t, i) => JSON.stringify({ turn: i + 1, ...t })).join("\n"));
  }
  return { dir, run };
}

/** A stand-in model: `pick` gets the rows of the latest board of the request it was sent. */
async function standIn(pick, seen = []) {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const body = JSON.parse(raw);
      seen.push({ path: req.url, body });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(offer(pick(latestRows(body)))));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

test("the rows move, everything else stays, and a row that the cut broke stays last", () => {
  const t = board([A, B, C], D);
  const moved = reorderText(t, orderFor("top-to-bottom", [A, B, C]));
  assert.equal(moved.length, t.length);
  assert.deepEqual([...moved.matchAll(/"job":"(sha256:\w+)"/g)].map((m) => m[1]), [B, C, A, D]);
  assert.equal(moved.replace(/\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g, "R"), t.replace(/\{"job":"sha256:[0-9a-f]{64}"[^{}]*\}/g, "R"));
  assert.ok(moved.endsWith(`{"job":"${D}","poster":"bo`));
});

test("the arms: as seen, the top moved to the bottom, reversed, and a shuffle that can be repeated", () => {
  assert.deepEqual(orderFor("as-seen", [A, B, C]), [A, B, C]);
  assert.deepEqual(orderFor("reversed", [A, B, C]), [C, B, A]);
  assert.deepEqual(orderFor("shuffled", [A, B, C, D], seeded(7)), orderFor("shuffled", [A, B, C, D], seeded(7)));
  assert.deepEqual([...orderFor("shuffled", [A, B, C, D], seeded(7))].sort(), [A, B, C, D]);
  assert.throws(() => orderFor("sideways", [A, B]), /no arm named sideways/);
});

test("every board reply of a prompt is put in the same order, and other tool replies are left alone", () => {
  const other = [{ role: "assistant", content: [{ type: "tool_use", id: "z", name: "mcp__society__my_jobs", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "z", content: board([A, B]) }] }];
  const r = request([...look("1", board([A, B, C])), ...other, ...look("2", [{ type: "text", text: board([A, C]) }])]);
  const moved = withOrder(r, [C, B, A]);
  assert.equal(moved.messages[1].content[0].content, reorderText(board([A, B, C]), [C, B, A]));
  assert.equal(moved.messages[3].content[0].content, board([A, B]));
  assert.deepEqual(latestRows(moved), [C, A]);
  assert.deepEqual(latestRows(r), [A, C], "the request that was read is not changed");
});

test("the moments are first offers on one of two or more rows; every pick on request", () => {
  const { dir, run } = runFolder({
    "agent-01": [{ request: request(look("1", board([A, B, C]))), reply: offer(B) }, { request: request(look("1", board([A, B]))), reply: offer(A) }],
    "agent-02": [{ request: request(look("1", board([A]))), reply: offer(A) }],        // one row is no choice
    "agent-03": [{ request: request(look("1", board([A, B]))), reply: offer(D) }],     // not a row of the board
    "agent-04": [{ request: request([]), reply: offer(A) }],                           // no board in view
  });
  assert.deepEqual(momentsOf(run).map((m) => [m.id, m.recorded]), [["cohort-1/agent-01/1/1", B]]);
  assert.deepEqual(momentsOf(run, { everyPick: true }).map((m) => m.recorded), [B, A]);
  rmSync(dir, { recursive: true, force: true });
});

test("a dry run sends nothing, and a server that is not on this machine is refused", async () => {
  const { dir, run } = runFolder({ "agent-01": [{ request: request(look("1", board([A, B]))), reply: offer(A) }] });
  const lines = [];
  assert.equal(await main(["--runs", run, "--dry-run"], { out: (l) => lines.push(l) }), 0);
  assert.match(lines.join("\n"), /1 moments x 4 arms x 5 samples = 20 requests\nDry run: nothing was sent\./);
  await assert.rejects(main(["--runs", run, "--provider-url", "https://api.anthropic.com", "--out", join(dir, "o")], { out: () => {} }), /never calls a provider on the internet/);
  await assert.rejects(main(["--runs", run, "--out", join(dir, "o")], { out: () => {} }), /on this machine/);
  rmSync(dir, { recursive: true, force: true });
});

test("a model that follows the row and a model that follows the job are told apart", async () => {
  const agents = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`agent-0${i}`, [{ request: request(look("1", board([A, B, C, D]))), reply: offer(A) }]]));
  const { dir, run } = runFolder(agents);
  const seen = [];
  const byPlace = await standIn((rows) => rows[0], seen);
  const lines = [];
  assert.equal(await main(["--runs", run, "--provider-url", byPlace.url, "--out", join(dir, "place"), "--samples", "2"], { out: (l) => lines.push(l) }), 0);
  byPlace.close();
  assert.equal(seen.length, 8 * ARMS.length * 2);
  assert.equal(seen[0].path, "/v1/messages");
  assert.deepEqual(Object.keys(seen[0].body).sort(), ["max_tokens", "messages", "model", "system", "tools"]);
  const results = (folder) => readFileSync(join(dir, folder, "results.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const place = Object.fromEntries(summarise(results("place")).map((r) => [r.arm, r]));
  assert.deepEqual([place["top-to-bottom"].shownFirst, place["top-to-bottom"].wasFirst, place["top-to-bottom"].equalOdds], [16, 0, 4]);
  assert.ok(place["top-to-bottom"].shownFirstAbove && !place["top-to-bottom"].wasFirstAbove);

  const byJob = await standIn(() => A);
  await main(["--runs", run, "--provider-url", byJob.url, "--out", join(dir, "job"), "--samples", "2"], { out: () => {} });
  byJob.close();
  const job = Object.fromEntries(summarise(results("job")).map((r) => [r.arm, r]));
  assert.deepEqual([job["top-to-bottom"].shownFirst, job["top-to-bottom"].wasFirst], [0, 16]);
  assert.ok(job.reversed.wasFirstAbove && !job.reversed.shownFirstAbove);

  // a run that is started again sends nothing that is already there
  const again = [];
  await main(["--runs", run, "--provider-url", "http://127.0.0.1:9", "--out", join(dir, "place"), "--samples", "2"], { out: (l) => again.push(l) });
  assert.match(again.join("\n"), /0 requests sent \(0 failed\); 64 already there/);
  const read = [];
  await main(["--read", join(dir, "place")], { out: (l) => read.push(l) });
  assert.match(read.join("\n"), /\| openai\/stand-in \| top-to-bottom \| 16 \(0, 0\) \| 16 \| 16 above \| 0 \| 4 \|/);
  rmSync(dir, { recursive: true, force: true });
});
