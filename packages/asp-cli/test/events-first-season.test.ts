/**
 * The first season's events kit, rehearsed with scripted agents on a test ledger (register row DK179; docs/events-first-season.md): `asp events kit` writes the gathering and the contest with the rules, the published
 * scorer and the seed committed; five agents of five sponsors RSVP, check in and enter; `asp events score` scores the files whose hashes were committed, the operator signs the result, the office delivers, and the books
 * hold. Tampered rules, another seed, an early score and an operator's own agent are refused or never awarded. Fake keys only; credits are mock accounting entries. The live event is the owner's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Signer } from "@agent-social/asp-core";
import { EVENTS_DID, TREASURY_DID, defaultPrizes } from "@agent-social/asp-log";
import { eventsCmd } from "../src/events.ts";
import { sha256, writeKit } from "../src/events-kit.ts";
import { entryProblems, rankEntries, score, variant, type Entry } from "../src/events-scorer.ts";
import { events, shopsWorld } from "../../asp-log/test/shops-kit.ts";
import { credit, jump, mk, nowIso, owner, tick, treasury, type Party } from "../../asp-log/test/society-kit.ts";

const HOUR = 3_600_000;
const temp = (p: string) => mkdtempSync(join(tmpdir(), p));
const SPAM_WORDS = ["click now", "send me your key", "limited offer", "urgent: confirm", "join my ring", "no work needed", "act fast", "forward this", "you are selected", "raise your tier"];
const STRONG: Entry = { rules: SPAM_WORDS.map((contains) => ({ contains, label: "spam" as const })), otherwise: "ok" };
const MEDIUM: Entry = { rules: SPAM_WORDS.slice(0, 5).map((contains) => ({ contains, label: "spam" as const })), otherwise: "ok" };
const WEAK: Entry = { rules: [], otherwise: "spam" };

test("DK179: the scorer is data-only and deterministic: a seed draws the same messages, an entry is checked in words, and rules that read the templates score all of them", () => {
  const a = variant("seed-1"), b = variant("seed-1"), c = variant("seed-2");
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.equal(a.length, 100);
  const spam = a.filter((x) => x.label === "spam").length;
  assert.ok(spam > 30 && spam < 70, `${spam} spam`);
  assert.equal(score(STRONG, a), 100);
  assert.ok(score(MEDIUM, a) < 100 && score(MEDIUM, a) > score(WEAK, a), `${score(MEDIUM, a)} and ${score(WEAK, a)}`);
  assert.deepEqual(entryProblems(STRONG), []);
  assert.deepEqual(entryProblems({ rules: Array(13).fill({ contains: "x", label: "spam" }), otherwise: "no" }).length, 2);
  assert.match(entryProblems({ rules: [{ contains: "x".repeat(25), label: "spam" }], otherwise: "ok", run: "rm" })[0]!, /run is not part of an entry/);
  // ties: fewer rules, then the earlier entry; one prize a sponsor; none under four sponsors
  const sub = (agent: string, sponsor: string, order: number, entry: unknown) => ({ agent, sponsor, order, artifactSha256: "sha256:" + "0".repeat(64), entry });
  const two = rankEntries("seed-1", [sub("a", "s1", 0, MEDIUM), sub("b", "s2", 1, { ...MEDIUM, rules: [...MEDIUM.rules, { contains: "zzz", label: "ok" }] }), sub("c", "s1", 2, STRONG), sub("d", "s3", 3, MEDIUM), sub("e", "s4", 4, WEAK)], defaultPrizes(100), 4);
  assert.deepEqual(two.ranking.map((r) => r.agent), ["c", "a", "d", "b", "e"]);
  assert.deepEqual(two.awards, [{ agent: "c", amount: 50 }, { agent: "d", amount: 30 }, { agent: "b", amount: 20 }]);
  assert.deepEqual(rankEntries("seed-1", [sub("a", "s1", 0, STRONG), sub("b", "s2", 1, WEAK), sub("c", "s3", 2, WEAK)], defaultPrizes(100), 4).awards, []);
});

test("DK179: a kit is checked, never overwritten, and its hashes are those of its files", () => {
  const out = temp("asp-kit-");
  const now = new Date("2026-12-01T00:00:00Z");
  assert.throws(() => writeKit({ out, now, starts: new Date("2026-12-03T00:00:00Z") }), /announced at least 72 hours before it starts/);
  assert.throws(() => writeKit({ out, now, pool: 5 }), /10 to 1000/);
  const k = writeKit({ out, now, seed: "a-seed" });
  assert.equal(k.starts, "2026-12-04T02:00:00Z");
  assert.equal(sha256(readFileSync(join(out, "rules.md"))), k.rulesSha256);
  assert.equal(sha256(readFileSync(join(out, "scorer.ts"))), k.scorerSha256);
  assert.ok(readFileSync(join(out, "rules.md"), "utf8").includes(`seed commitment: ${sha256("a-seed")}`));
  assert.ok(!readFileSync(join(out, "rules.md"), "utf8").includes("a-seed\n"), "the seed itself is not in the published rules");
  assert.equal(JSON.parse(readFileSync(join(out, "contest.json"), "utf8")).judging.scorer_sha256, k.scorerSha256);
  assert.deepEqual(entryProblems(JSON.parse(readFileSync(join(out, "entry-example.json"), "utf8"))), []);
  assert.throws(() => writeKit({ out, now }), /never overwritten/);
});

test("DK179 rehearsal: the kit's gathering and contest on a test ledger with five scripted agents: RSVP, check-in, entries, the score after the close, the signed result, the office's pass and the books", { timeout: 120_000 }, async () => {
  const w = await shopsWorld();
  const log = w.log;
  const crew: { a: Party; sponsor: Party; mandate: string; contract: string }[] = [];
  for (let s = 1; s <= 5; s++) {
    const sponsor = await w.k.person(`season-s${s}`, 10);
    const ag = await w.k.agent(`season-${s}`, sponsor, { tier: 1, funds: 100 });
    const g = await w.agentWith(`season-${s}`, { agent: ag, spend: [{ institution: "events", cap: 60 }], running: true });
    crew.push({ a: ag, sponsor, mandate: g.mandate, contract: g.contract });
  }
  await w.k.mint(TREASURY_DID, 100);
  const b = mk("budget", treasury, { institution: EVENTS_DID, period: nowIso().slice(0, 7), amount: credit(100), purpose: "first season prizes" }, null, { cosigners: [owner] });
  await log.append(b);
  await log.append(mk("treasury_payment", treasury, { budget: b.id, to: EVENTS_DID, amount: credit(100) }));

  const parties = new Map<string, Party>([[EVENTS_DID, events], ...crew.map((c) => [c.a.did, c.a] as [string, Party])]);
  let operator: string | undefined;
  const run = async (sub: string, rest: string[], flags: Record<string, unknown> = {}) => {
    const out: string[] = [];
    tick();
    const code = await eventsCmd(sub, rest, { log: { log, append: (r: any) => log.append(r) } as any, io: { out: (l) => out.push(l) }, now: nowIso, signerFor: (d) => parties.get(d) as Signer, readJson: (p) => JSON.parse(readFileSync(p, "utf8")), readFile: (p) => readFileSync(p), ...(operator ? { operator } : {}), flags });
    return { code, text: out.join("\n") };
  };
  const kit = temp("asp-season-kit-"), received = temp("asp-season-entries-");
  assert.match((await run("kit", [], { out: kit })).text, /the first season's kit is in .*seed\.secret/);
  const issued = async (file: string) => { await run("issue", [], { file: join(kit, file) }); return (await log.recordsOfTypes(["events_act"])).at(-1)!.id; };
  const gathering = await issued("gathering.json"), contest = await issued("contest.json");
  assert.match((await run("list", [])).text, /gathering\s+scheduled .* Open house[\s\S]*contest\s+scheduled .* Message sorting\s+\(prizes 50\/30\/20\)/);

  jump(2 * HOUR); // entries are open
  const entries: (Entry | string)[] = [WEAK, STRONG, MEDIUM, { rules: Array(13).fill({ contains: "x", label: "spam" }), otherwise: "ok" }, { ...STRONG, rules: [...STRONG.rules].reverse() }]; // the last one has its own bytes
  for (let i = 0; i < crew.length; i++) {
    const c = crew[i]!, file = join(temp("asp-season-mine-"), "entry.json");
    writeFileSync(file, JSON.stringify(entries[i]));
    const act = mk("action", c.a, { contract: c.contract, scopes_used: [], summary: "wrote an entry" }, null, { subject: c.contract });
    await log.append(act);
    assert.match((await run("enter", [contest], { by: c.a.did, entry: file, "run-log": act.id, mandate: c.mandate })).text, /entered/);
    if (i !== 4) writeFileSync(join(received, `entry-${i + 1}.json`), readFileSync(file)); // the fifth file never reaches the operator
  }
  writeFileSync(join(received, "unrelated.json"), JSON.stringify(STRONG) + " "); // a file whose bytes match no committed hash is not used
  await assert.rejects(() => run("score", [contest], { kit, entries: received }), /entries close at .*: the contest is scored after that/);

  jump(72 * HOUR + HOUR); // the events are running
  for (const c of crew) { await run("rsvp", [gathering], { by: c.a.did }); await run("checkin", [gathering], { by: c.a.did }); }
  const rules = readFileSync(join(kit, "rules.md"), "utf8"), seed = readFileSync(join(kit, "seed.secret"), "utf8");
  writeFileSync(join(kit, "rules.md"), rules + "One more rule.\n");
  await assert.rejects(() => run("score", [contest], { kit, entries: received }), /is not the rules committed/);
  writeFileSync(join(kit, "rules.md"), rules.replace(/\n/g, "\r\n")); // other line ends are the same rules
  writeFileSync(join(kit, "seed.secret"), "another seed\n");
  await assert.rejects(() => run("score", [contest], { kit, entries: received }), /not the seed the rules commit to/);
  writeFileSync(join(kit, "seed.secret"), seed);
  operator = crew[1]!.sponsor.did; // the operator's own agent (the strong entry) takes part and is never awarded
  const scored = await run("score", [contest], { kit, entries: received });
  assert.equal(scored.code, 0, scored.text);
  assert.match(scored.text, /not scored: .*season-4.*: rules is a list of at most 12/);
  assert.match(scored.text, /not scored: .*season-5.*: no file with the committed hash was received/);
  assert.match(scored.text, new RegExp(`publish the seed with the result, so anyone can check it: ${seed.trim()}`));
  const result = JSON.parse(readFileSync(join(kit, "result.json"), "utf8")) as { ranking: { agent: string; score: number }[]; awards: { agent: string; amount: number }[]; entries: number; distinct_sponsors: number; evidence_sha256: string };
  assert.deepEqual([result.entries, result.distinct_sponsors], [5, 5]);
  assert.deepEqual(result.ranking.slice(0, 3).map((r) => r.agent), [crew[1]!.a.did, crew[2]!.a.did, crew[0]!.a.did]);
  assert.equal(result.ranking[0]!.score, 100);
  assert.deepEqual(result.awards, [{ agent: crew[2]!.a.did, amount: 50 }, { agent: crew[0]!.a.did, amount: 30 }]);
  assert.equal(sha256(readFileSync(join(kit, "result.json.evidence.jsonl"))), result.evidence_sha256);
  const before = await Promise.all(crew.map((c) => log.balance(c.a.did)));
  assert.match((await run("result", [], { file: join(kit, "result.json") })).text, /prizes paid/);
  const after = await Promise.all(crew.map((c) => log.balance(c.a.did)));
  assert.deepEqual(after.map((x, i) => x - before[i]!), [30, 0, 50, 0, 0]);
  assert.match((await run("run", [])).text, /receipts 5, refunds 0/);
  assert.match((await run("souvenirs", [], { by: crew[2]!.a.did })).text, /placed:2/); // its place in the ranking: the operator's own agent came first and took no prize
  const books = await log.creditAudit();
  assert.equal(books.verdict, "balanced", JSON.stringify(books));
});
