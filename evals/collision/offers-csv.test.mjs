// The two per-offer files in evals/collision/data/ (register row CS10). They are the public per-offer data: the raw run folders are not in
// the repository, so these tests tie the files to the figures the notes quote, to the one counting rule, and to the note that describes them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { TAKEN_CHARS } from "./refusal-rule.mjs";

const file = (name) => readFileSync(new URL(`./data/${name}`, import.meta.url), "utf8");
const table = (name) => {
  const text = file(name);
  assert.ok(text.endsWith("\n") && !text.includes("\r"), `${name}: LF line ends, one final newline`);
  const [head, ...body] = text.slice(0, -1).split("\n");
  const cols = head.split(",");
  return { cols, rows: body.map((line) => { const v = line.split(","); assert.equal(v.length, cols.length, `${name}: ${line}`); return Object.fromEntries(cols.map((c, i) => [c, v[i]])); }) };
};
const count = (rows, key) => rows.reduce((m, r) => ((m[r[key]] = (m[r[key]] ?? 0) + 1), m), {});
const sha = (name) => createHash("sha256").update(readFileSync(new URL(`./data/${name}`, import.meta.url))).digest("hex");

const OUTCOMES = ["accepted", "refused_as_taken", "other"];
const CONDITIONS = ["together", "staggered", "messages off", "board opens after 12 calls", "board opens after 6 calls"];

test("the Haiku hour file: 143 offers, 86 refused as taken (60%), 47 accepted, 10 other, from 34 agents on 48 jobs", () => {
  const { cols, rows } = table("haiku-hour-offers.csv");
  assert.deepEqual(cols, ["timestamp_utc", "seconds_from_start", "agent_id", "job_id", "outcome"]);
  assert.equal(rows.length, 143);
  assert.deepEqual(count(rows, "outcome"), { refused_as_taken: 86, accepted: 47, other: 10 });
  assert.equal(Math.round((100 * 86) / 143), 60);
  assert.equal(new Set(rows.map((r) => r.agent_id)).size, 34);
  assert.equal(new Set(rows.map((r) => r.job_id)).size, 48);
  assert.ok(rows.every((r, i) => i === 0 || r.timestamp_utc >= rows[i - 1].timestamp_utc), "in time order");
});

test("the ten-agent file: 120 offers in 15 runs; refused as taken per run is the README table: 8, 2, 9 together; 0, 0, 0 staggered; 7, 11, 3 messages off; 0, 0, 0 and 1, 1, 1 for the late boards", () => {
  const { cols, rows } = table("ten-agent-offers.csv");
  assert.deepEqual(cols, ["run_id", "condition", "timestamp_utc", "seconds_from_start", "agent_id", "job_id", "outcome"]);
  assert.equal(rows.length, 120);
  const runs = [...new Set(rows.map((r) => r.run_id))];
  assert.equal(runs.length, 15);
  const byCondition = Object.fromEntries(CONDITIONS.map((c) => [c, []]));
  for (const run of runs) {
    const mine = rows.filter((r) => r.run_id === run);
    assert.equal(new Set(mine.map((r) => r.condition)).size, 1, `${run}: one condition`);
    byCondition[mine[0].condition].push({ offers: mine.length, refused: mine.filter((r) => r.outcome === "refused_as_taken").length });
  }
  assert.deepEqual(Object.keys(byCondition).map((c) => byCondition[c].length), [3, 3, 3, 3, 3], "three runs of each condition");
  assert.deepEqual(byCondition["together"].map((r) => r.refused), [8, 2, 9]);
  assert.deepEqual(byCondition["staggered"].map((r) => r.refused), [0, 0, 0]);
  assert.deepEqual(byCondition["messages off"].map((r) => r.refused), [7, 11, 3]);
  assert.deepEqual(byCondition["board opens after 12 calls"].map((r) => r.refused), [0, 0, 0]);
  assert.deepEqual(byCondition["board opens after 6 calls"].map((r) => r.refused), [1, 1, 1]);
  assert.deepEqual(byCondition["together"].map((r) => r.offers), [17, 6, 17]);
  assert.deepEqual(byCondition["messages off"].map((r) => r.offers), [18, 25, 8]);
  assert.deepEqual(count(rows, "outcome"), { accepted: 75, refused_as_taken: 43, other: 2 });
});

test("every field has the shape of what it should hold, so a file cannot carry a path, an address, a key or a message", () => {
  for (const name of ["haiku-hour-offers.csv", "ten-agent-offers.csv"]) {
    for (const r of table(name).rows) {
      assert.match(r.timestamp_utc, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      assert.match(r.seconds_from_start, /^\d{1,5}$/);
      assert.match(r.agent_id, /^agent-\d{1,3}$/);
      assert.match(r.job_id, /^[0-9a-f]{12}$/);
      assert.ok(OUTCOMES.includes(r.outcome), r.outcome);
      if ("run_id" in r) { assert.match(r.run_id, /^\d{8}T\d{6}Z$/); assert.ok(CONDITIONS.includes(r.condition), r.condition); }
    }
  }
});

test("the script that builds the files counts \"already taken\" by the same four reply lengths as the readers", () => {
  const script = readFileSync(new URL("./data/build-offers-csv.py", import.meta.url), "utf8");
  const m = /^TAKEN = \{([0-9, ]+)\}/m.exec(script);
  assert.ok(m, "TAKEN is defined in the script");
  assert.deepEqual(m[1].split(",").map((s) => Number(s.trim())).sort((a, b) => a - b), [...TAKEN_CHARS].sort((a, b) => a - b));
});

test("the note beside the files gives each file's SHA-256 and row count, so a changed file is a changed note", () => {
  const note = file("README.md");
  for (const [name, rows] of [["haiku-hour-offers.csv", 143], ["ten-agent-offers.csv", 120]]) {
    assert.ok(note.includes(sha(name)), `${name}: its SHA-256 is in README.md`);
    assert.ok(note.includes(`${rows} rows`), `${name}: ${rows} rows is in README.md`);
  }
});
