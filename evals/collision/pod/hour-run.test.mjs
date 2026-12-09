// The one-hour launcher's pure parts: the arguments it hands to live.mjs, and the reader that counts a trace as it grows. (The run itself needs a GPU; it is read from the run's own log.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hourArgs, newProgress, progressLine, readProgress, runDirIn } from "./hour-run.mjs";

const flag = (args, name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };

test("the hour's arguments are the 100-agent ladder's plus the switches that keep every agent alive and replace the ones that end", () => {
  const a = hourArgs("gpt-oss-20b", { out: "/x/out" });
  assert.equal(flag(a, "--minutes"), "60");
  assert.equal(flag(a, "--max-agents"), "100");
  assert.equal(flag(a, "--kinds"), "sponsored:50,key-only:50");
  assert.equal(flag(a, "--reserve"), "150");
  assert.equal(flag(a, "--max-agent-tokens"), "5000000");
  assert.equal(flag(a, "--max-turns"), "5000");
  assert.equal(flag(a, "--out"), "/x/out");
  assert.ok(a.includes("--local") && a.includes("--record-prompts"), "a local society, prompts recorded");
  assert.ok(!a.includes("--random-names"), "the baseline, not the random-names arm");
  const b = hourArgs("gpt-oss-20b", { agents: 40, minutes: 30, reserve: 10, maxTurns: 99, maxAgentTokens: 12345 });
  assert.deepEqual([flag(b, "--minutes"), flag(b, "--reserve"), flag(b, "--max-turns"), flag(b, "--max-agent-tokens"), b.includes("--max-agents")], ["30", "10", "99", "12345", false], "no --max-agents at 50 agents or fewer");
  assert.ok(!b.includes("--out"), "no --out unless asked");
});

test("the progress reader counts a trace as it grows, reads only whole lines, and counts each agent once", () => {
  const dir = mkdtempSync(join(tmpdir(), "asp-hour-")), file = join(dir, "trace.jsonl");
  const ev = (o) => JSON.stringify(o) + "\n";
  writeFileSync(file, ev({ t: "arrival", agent: "a1" }) + ev({ t: "arrival", agent: "a2" }) + ev({ t: "model", agent: "a1", usd: 0.5 }) + ev({ t: "model", agent: "a2", usd: 0.25 })
    + ev({ t: "tool", agent: "a1", tool: "offer_on_job", ok: true }) + ev({ t: "tool", agent: "a2", tool: "offer_on_job", ok: false, refused: "market_refused", chars: 430 }) + ev({ t: "tool", agent: "a2", tool: "look_jobs", ok: true })
    + ev({ t: "end", agent: "a1", reason: "left" }));
  const st = newProgress();
  assert.deepEqual(progressLine(readProgress(file, st)), { agentsSeen: 2, ended: 1, running: 1, endReasons: { left: 1 }, modelCalls: 2, toolCalls: 3, offers: 2, refusedTaken: 1, estimatedUsd: 0.75 });
  appendFileSync(file, '{"t":"end","agent":"a2","reas'); // a line still being written is not read yet
  assert.equal(progressLine(readProgress(file, st)).ended, 1);
  appendFileSync(file, 'on":"stopped: the run\'s 60 minutes are up"}\n' + ev({ t: "arrival", agent: "a3" }));
  const p = progressLine(readProgress(file, st));
  assert.deepEqual([p.ended, p.running, p.agentsSeen], [2, 1, 3]);
  assert.equal(p.endReasons["stopped: the run's 60 minutes are up"], 1);
  assert.deepEqual(progressLine(readProgress(join(dir, "missing.jsonl"), newProgress())).agentsSeen, 0, "a trace that is not there yet counts nothing");
});

test("the newest cohort folder is the one that is read", () => {
  const out = mkdtempSync(join(tmpdir(), "asp-hour-out-"));
  assert.equal(runDirIn(out), undefined);
  mkdirSync(join(out, "cohort-20261203T145147Z")); mkdirSync(join(out, "cohort-20261203T160000Z")); mkdirSync(join(out, "other"));
  assert.equal(runDirIn(out), join(out, "cohort-20261203T160000Z"));
});
