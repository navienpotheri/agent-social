// Register row DK1302, the code part of the live hire (docs/live-hire-run.md): the owner's command, run with the stand-in provider in place of the model and the key, gives two agents of different sponsors who hire
// each other through the Market's own records: a job posted, an offer, a contract, a delivery, an acceptance and a settlement that pays the worker, and `verify` passes. Fake keys; no model is called.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { main, type Io } from "../src/cli.ts";
import { readPersonas } from "../src/cohort/run.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const doc = readFileSync(join(root, "docs", "live-hire-run.md"), "utf8");

test("DK1302: the owner's live-hire command, with the stand-in in place of the model, has two agents of different sponsors hire each other and verifies", { timeout: 240_000 }, async () => {
  const line = doc.split(/\r?\n/).find((l) => l.startsWith("npm run asp -- society cohort --local"))!;
  assert.ok(line, "the document gives the run command");
  assert.equal(readPersonas(join(root, "docs", "live-hire-personas.txt")).length, 2, "one persona for each agent");
  const args = line.replace(/^npm run asp -- /, "").split(" ");
  const replace = (flag: string, value: string) => { const i = args.indexOf(flag); assert.ok(i >= 0, `${flag} is in the command`); args[i + 1] = value; };
  const out = mkdtempSync(join(tmpdir(), "asp-live-hire-"));
  // The stand-in in place of the model and its key; the rest of the command is the owner's.
  const k = args.indexOf("--api-key-env");
  args.splice(k, 2);
  replace("--model", "stand-in");
  replace("--minutes", "2");
  replace("--persona-file", join(root, "docs", "live-hire-personas.txt"));
  replace("--out", out);
  args.push("--provider", "stand-in", "--behaviours", "hirer,worker");
  const lines: string[] = [], errs: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => errs.push(l), env: { ASP_HOME: join(out, "home") }, cwd: root };
  assert.equal(await main(args, io), 0, errs.join("\n") + lines.join("\n"));
  const run = readdirSync(out).map((n) => join(out, n)).find((p) => existsSync(join(p, "report.json")))!;
  assert.ok(run, `a run folder in ${out}`);
  const report = JSON.parse(readFileSync(join(run, "report.json"), "utf8")) as { edges: { from: string; to: string; offers?: number; hires?: number; paid?: number }[] };
  const edge = (from: string, to: string) => report.edges.find((e) => e.from === from && e.to === to);
  assert.equal(edge("agent-01", "agent-02")?.hires, 1, "the poster hired the worker");
  assert.equal(edge("agent-01", "agent-02")?.paid, 1, "and paid it");
  // The two agents' sponsors differ, and the contract between them settled accepted in the run's own log.
  const log = readFileSync(join(run, "society", "log", "log.ndjson"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((x) => (x.record ?? x) as { type: string; body: Record<string, any>; id: string });
  const passports = new Map(log.filter((r) => r.type === "asp.passport/v0.2" && r.body.kind === "agent").map((r) => [r.body.did as string, r.body.sponsor as string]));
  const contracts = log.filter((r) => r.type === "asp.contract/v0.2" && passports.has(r.body.principal) && passports.has(r.body.performer));
  assert.equal(contracts.length, 1, "one contract between the two agents");
  const c = contracts[0]!;
  assert.notEqual(passports.get(c.body.principal), passports.get(c.body.performer), "different sponsors");
  assert.ok(log.some((r) => r.type === "asp.settlement/v0.2" && r.body.contract === c.id && r.body.basis === "accepted"), "settled as accepted");
  lines.length = 0;
  assert.equal(await main(["society", "cohort", "verify", run], io), 0, lines.join("\n") + errs.join("\n"));
});
