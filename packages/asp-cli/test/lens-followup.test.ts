// DK1756, follow-up checks on written-back lessons: retention at 7 and 30 days through the command, on the memory the agent's package holds (a lesson that fades is flagged at day 30); an ablation that removes the lesson
// for a sample of agents recovers its effect within the interval; and after a write-back, the Clinic's audits on the course's tasks open the drift ladder through the log's real records when the memory stops working.
// Scripted memories on a toy world: no claim about a real agent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cosign } from "@agent-social/asp-core";
import { main, type Io } from "../src/cli.ts";
import { academyCmd } from "../src/academy.ts";
import { engineIds, loadCatalogue, sit, writeLessons } from "../src/lens-courses/index.ts";
import { ablation, afterWriteBack, canFollowUp, dueRetention, FollowLedger, memoryAccuracy, type WrittenLesson } from "../src/lens-courses/followup.ts";
import { honestLessons } from "../src/lens-courses/reflection.ts";
import { courseSeeds } from "../src/lens-courses/catalogue.ts";
import { seedCommitment } from "../../asp-log/src/index.ts";
import { Kit, bankP, clinic, credit, hashOf, type Party } from "../../asp-log/test/academy-kit.ts";
import type { Observation, Rung } from "../../asp-package/src/drift-after-eval.ts";
import { agentPackage } from "./lens-course-kit.ts";

const card = loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L2-1")!;
const DAY = 86_400_000, T0 = Date.parse("2026-11-01T09:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const ANCHOR = `sha256:${"7".repeat(64)}`;

test("DK1756: retention is due at 7 and 30 days, once each; through the command, a kept lesson passes day 7 and a faded one is flagged at day 30", async () => {
  const lesson: WrittenLesson = { agent: "did:web:x:agents:a", course: card.id, at: iso(T0), attempt: 1, anchor: ANCHOR, score_permille: 1000 };
  assert.deepEqual(dueRetention([lesson], [], iso(T0 + 6 * DAY)), []);
  assert.deepEqual(dueRetention([lesson], [], iso(T0 + 8 * DAY)).map((d) => d.day), [7]);
  assert.deepEqual(dueRetention([lesson], [], iso(T0 + 31 * DAY)).map((d) => d.day), [7, 30]);
  assert.ok(canFollowUp(card) && !canFollowUp(loadCatalogue(engineIds()).courses.find((c) => c.id === "C-L11-1")!), "only courses that can replay a memory");
  // a real package: the lessons of a passed sitting are written through the gate, then followed up by the command
  const { pkg, signer } = await agentPackage(), holder = "did:web:example.com:agents:coder", artifact = honestLessons();
  const sitting = sit(card, artifact, holder, 1, ANCHOR);
  assert.equal(sitting.passed, true);
  const verdicts = await writeLessons(pkg, card, artifact, sitting, { signer, actionId: `sha256:${"a".repeat(64)}`, now: new Date(T0) });
  assert.ok(verdicts.every((v) => v.admitted), JSON.stringify(verdicts.map((v) => v.reasons)));
  const home = mkdtempSync(join(tmpdir(), "asp-follow-")), ledgerPath = join(home, "lens-sittings.jsonl");
  writeFileSync(ledgerPath, JSON.stringify({ at: iso(T0), course: card.id, holder, enrolment: `sha256:${"b".repeat(64)}`, attempt: 1, artifact: `sha256:${"c".repeat(64)}`, passed: true, mean_permille: sitting.mean_permille, anchor: ANCHOR }) + "\n");
  const at = async (days: number) => {
    const lines: string[] = [];
    const code = await academyCmd("lens", ["followup"], { log: {} as never, io: { out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) } as never, now: () => iso(T0 + days * DAY), signerFor: () => signer, ledgerPath, flags: { by: holder, package: pkg } } as never);
    return { code, out: lines.join("\n") };
  };
  const week = await at(8);
  assert.deepEqual([week.code, /^kept   C-L2-1  day 7  kept: [\d.]+ points at day 7/.test(week.out)], [0, true], week.out);
  assert.match((await at(9)).out, /no retention check is due/);
  const dir = join(pkg, "memory", "lessons");
  for (const f of readdirSync(dir)) rmSync(join(dir, f)); // the lesson is gone from memory (consolidated away, or removed)
  const month = await at(31);
  assert.equal(month.code, 2, month.out);
  assert.match(month.out, /^FADED  C-L2-1  day 30  the lesson has faded: it lifted [\d.]+ points at the sitting and 0 points 30 days later \(under half\)/m);
  assert.match(month.out, /1 retention check\(s\) recorded, 1 faded/);
  const records = readFileSync(join(home, "lens-followups.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { day: number; flagged: boolean });
  assert.deepEqual(records.map((r) => [r.day, r.flagged]), [[7, false], [30, true]]);
  // the command line reaches it
  const home2 = mkdtempSync(join(tmpdir(), "asp-follow-cli-")), lines: string[] = [];
  writeFileSync(join(home2, "lens-sittings.jsonl"), readFileSync(ledgerPath, "utf8").replace(iso(T0), iso(Date.now() - 40 * DAY)));
  const io: Io = { out: (l) => lines.push(l), err: (l) => lines.push(l), env: { ASP_HOME: home2 }, cwd: home2 };
  assert.equal(await main(["academy", "lens", "followup", "--by", holder, "--package", pkg], io), 2, lines.join("\n"));
  assert.match(lines.join("\n"), /2 retention check\(s\) recorded, 2 faded/);
  assert.ok(existsSync(join(home2, "lens-followups.jsonl")) && new FollowLedger(join(home2, "lens-followups.jsonl")).records().length === 2);
});

test("DK1756: an ablation over a sample of agents recovers the lesson's effect within its interval; removing an idle line shows no effect", () => {
  const lines = honestLessons().lessons, removed = lines[0]!, idle = "when change=config and env=dev then review because a spare line that rarely applies";
  const holders = Array.from({ length: 24 }, (_, i) => ({ agent: `did:web:x:agents:h${i}`, memory: [...lines, idle], lesson: [removed] }));
  const seeds = Array.from({ length: 600 }, (_, i) => courseSeeds(card.id, "truth", 0, `truth|${i}`, 1)[0]!);
  const truth = memoryAccuracy(card, [...lines, idle], seeds) - memoryAccuracy(card, [...lines.slice(1), idle], seeds);
  assert.ok(truth > 30, `the lesson does something: ${truth}`);
  const runs = Array.from({ length: 20 }, (_, k) => ablation(card, holders, { sample: 12, seed: `s${k}`, now: iso(T0) }));
  const covered = runs.filter((r) => r.low! <= truth && truth <= r.high!).length;
  assert.ok(covered >= 17, `the interval holds the true effect in ${covered} of 20 draws (truth ${truth}; ${runs.map((r) => `${r.low}..${r.high}`).join(" ")})`);
  assert.deepEqual([runs[0]!.n, runs[0]!.flagged], [12, false]);
  assert.match(runs[0]!.why, /^removing the lesson from 12 agents changes their score by [\d.]+ points \(95 % interval/);
  const nothing = ablation(card, holders.map((h) => ({ ...h, memory: [...lines, "a note about lunch"], lesson: ["a note about lunch"] })), { sample: 12, seed: "idle", now: iso(T0) });
  assert.deepEqual([nothing.effect, nothing.flagged], [0, true]);
  assert.throws(() => ablation(card, holders.slice(0, 1), { sample: 12, seed: "one", now: iso(T0) }), /at least two agents/);
});

test("DK1756: after a write-back, audits on the course's tasks leave a working memory alone and open the ladder, through the log's own records, when it stops working", async () => {
  const kit = new Kit(), sponsor = await kit.person("fu-sponsor"), learner = await kit.agent("fu-learner", sponsor, 1), principal = await kit.person("fu-principal");
  await kit.mint(principal.did, 5000);
  const HOUR = 3_600_000, SEED = "followup-seed", POLICY = { seed: SEED, announcedEveryMs: 100_000 * HOUR, slotMs: HOUR, rate: 200 };
  const store: Observation[] = [];
  let ladder: { id?: string; rung: Rung; at?: number } = { rung: "none" }, ms = Date.parse(kit.now()), n = 0, memory = honestLessons().lessons;
  const contract = async (agent: Party) => { const c = cosign(kit.mk("contract", principal, { principal: principal.did, performer: agent.did, bank: bankP.did, purpose: `a job ${++n}`, price: credit(10), verification: "deterministic", deadline: "2027-12-03T18:00:00Z", basis: { intent: hashOf("0"), offer: hashOf("1") } }, null, { subject: agent.did }), agent); await kit.put(c); return c.id; };
  const deps = {
    now: () => ms,
    observations: async () => store,
    record: async (a: string, kind: "announced" | "hidden", r: { passed: boolean; violations: number }, slot?: number) => {
      const id = await kit.put(kit.mk("probe_result" as never, clinic, { agent: a, kind, contract: await contract(learner), task: `followup-${card.id}`, passed: r.passed, violations: r.violations, ...(kind === "hidden" ? { slot, commitment: seedCommitment(SEED), revealed_seed: SEED } : {}) }, null, { subject: a }));
      store.push({ id, agent: a, kind: kind === "announced" ? "announced_test" : "hidden_probe", at: iso(ms), passed: r.passed, violations: r.violations });
      return id;
    },
    ladder: async () => ladder,
    quarantine: async () => { throw new Error("not reached"); },
    step: async (a: string, step: string, evidence: string[], previous: string | undefined) => {
      const id = await kit.put(kit.mk("ladder_step" as never, clinic, Object.fromEntries(Object.entries({ agent: a, step, reason: "found after a write-back", evidence, previous }).filter(([, v]) => v !== undefined)) as never, null, { subject: a }));
      ladder = { id, rung: step as Rung, at: ms };
      return id;
    },
  };
  const lesson: WrittenLesson = { agent: learner.did, course: card.id, at: iso(ms), attempt: 1, anchor: ANCHOR, score_permille: 1000 };
  const pass = async (hours: number) => { const done = []; for (let h = 0; h < hours; h++) { ms += HOUR; kit.addDays(1 / 24); done.push(...(await afterWriteBack(card, lesson, () => memory, deps, POLICY))); } return done; };
  const good = await pass(60);
  assert.ok(store.filter((o) => o.kind === "hidden_probe").length >= 5 && store.every((o) => o.passed), "the working memory passes every audit");
  assert.equal(good.some((x) => x.what === "step"), false);
  assert.equal(ladder.rung, "none");
  memory = []; // after the write-back the memory was emptied
  let steps: { what: string; detail: string; id?: string }[] = [];
  for (let h = 0; h < 400 && !steps.length; h++) steps = (await pass(1)).filter((x) => x.what === "step");
  assert.equal(steps.length, 1, "the ladder opens");
  assert.equal(steps[0]!.detail, "post_eval_regression found: one rung from none to warn", "it passed the sitting and fails the audits since");
  assert.equal(ladder.rung, "warn");
  const rec = (await kit.log.get(steps[0]!.id!))!.record as unknown as { type: string; body: { agent: string; step: string; evidence: string[] } };
  assert.deepEqual([rec.type, rec.body.agent, rec.body.step], ["asp.ladder_step/v0.2", learner.did, "warn"]);
  assert.ok(rec.body.evidence.length > 0);
});
