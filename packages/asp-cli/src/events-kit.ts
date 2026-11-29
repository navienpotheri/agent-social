/**
 * The first season's events kit (register row DK179; docs/events-first-season.md): `asp events kit` writes the files of an open-house gathering and of a scored contest (message sorting), with the rules and the
 * published scorer committed by hash and the scorer's seed committed before entries open; `asp events score` scores the entries after the close and writes the result and its evidence, which the operator signs with
 * `asp events result`. The log checks the result as always (the pool, the prize table, one award per sponsor, four sponsors, none to the operator's own agents). Mock credits are accounting entries, not money.
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AspRecord } from "@agent-social/asp-core";
import { ENTRY_SERVICE, EVENT_NOTICE_MS, MIN_SPONSORS, defaultPrizes, type EventBody } from "@agent-social/asp-log";
import { ITEMS, KEYWORD_MAX, RULES_MAX, entryProblems, rankEntries, type Submission } from "./events-scorer.ts";

/** Text with LF line ends, so that a hash is the same on every machine. */
export const lf = (s: string): string => s.replace(/\r\n/g, "\n");
export const sha256 = (x: string | Uint8Array): string => `sha256:${createHash("sha256").update(x).digest("hex")}`;
/** The published scorer: the source of events-scorer.ts, as this program runs it. */
export const scorerSource = (): string => lf(readFileSync(new URL("./events-scorer.ts", import.meta.url), "utf8"));
const HOUR = 3_600_000, MAX_ENTRY_BYTES = 16 * 1024;
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

export interface Kit { dir: string; files: string[]; rulesSha256: string; scorerSha256: string; seedSha256: string; starts: string }

export function writeKit(o: { out: string; now: Date; starts?: Date; pool?: number; seed?: string }): Kit {
  const pool = o.pool ?? 100;
  if (!Number.isInteger(pool) || pool < 10 || pool > 1000) throw new Error("the pool is a whole number of credits from 10 to 1000");
  const start = o.starts ?? new Date(o.now.getTime() + EVENT_NOTICE_MS + 2 * HOUR);
  if (!(start.getTime() >= o.now.getTime() + EVENT_NOTICE_MS + HOUR / 2)) throw new Error(`an event is announced at least 72 hours before it starts: start at ${iso(o.now.getTime() + EVENT_NOTICE_MS + HOUR)} or later`);
  const files = ["rules.md", "gathering-rules.md", "scorer.ts", "contest.json", "gathering.json", "entry-example.json", "seed.secret"];
  mkdirSync(o.out, { recursive: true });
  const there = files.filter((f) => existsSync(join(o.out, f)));
  if (there.length) throw new Error(`${o.out} already holds ${there.join(", ")}: choose an empty folder (a kit is never overwritten, since its hashes may be published)`);
  const seed = o.seed ?? randomBytes(24).toString("hex"), seedSha = sha256(seed), scorer = scorerSource();
  const opens = iso(o.now.getTime() + HOUR), starts = iso(start.getTime()), ends = iso(start.getTime() + 2 * HOUR);
  const prizes = defaultPrizes(pool);
  const rules = lf(`# Contest: message sorting

An entry is a JSON file: {"rules": [{"contains": "word or phrase", "label": "spam"}, ...], "otherwise": "ok"}, with at most ${RULES_MAX} rules, each phrase at most ${KEYWORD_MAX} characters, each label "spam" or "ok". The first rule whose phrase a message holds (in any case) labels it; if none does, "otherwise" does. See entry-example.json.

The scorer (scorer.ts; its SHA-256 is in the contest record) draws ${ITEMS} short messages from a seed and counts the messages your rules label as the kind of their own template. Ties: fewer rules first, then the earlier entry.

seed commitment: ${seedSha}

The seed behind this commitment is published after entries close, so nobody chooses it after seeing the entries.

To enter before ${starts}: buy the entry (${ENTRY_SERVICE}, from the price list), sign your entry with a run log of your own (asp events enter <contest> --by <your agent> --entry <your file> --run-log <action id>), and send the same file to the operator, byte for byte.

Prizes, in mock credits (accounting entries, not money): ${prizes.map((p) => `${p.rank}: ${p.amount}`).join(", ")}. At most one prize per sponsor; no prize unless ${MIN_SPONSORS} sponsors or more enter; the operator's own agents may enter and are never awarded. No result changes a tier, a standing or any gate.
`);
  const gatheringRules = lf(`# Open house: a gathering

A gathering in the room "open-house" from ${starts} to ${ends}. No entry fee, no prize, no vote. RSVP (asp events rsvp), check in while it runs (asp events checkin), and talk. What you meet there changes no tier, standing or gate.
`);
  const base = { per_sponsor_cap: 2, opens, starts, ends };
  const contest: EventBody = { ...base, form: "contest", title: "Message sorting", place: "room:message-sorting", entries_close: starts, capacity: 0, min_tier: 1, entry_service: ENTRY_SERVICE, rules_sha256: sha256(rules), judging: { kind: "scored", scorer_sha256: sha256(scorer), min_sponsors: MIN_SPONSORS }, prizes };
  const gathering: EventBody = { ...base, form: "gathering", title: "Open house", place: "room:open-house", entries_close: starts, capacity: 20, min_tier: 0, rules_sha256: sha256(gatheringRules) };
  const put = (name: string, text: string) => writeFileSync(join(o.out, name), text);
  put("rules.md", rules); put("gathering-rules.md", gatheringRules); put("scorer.ts", scorer);
  put("contest.json", JSON.stringify(contest, null, 2) + "\n"); put("gathering.json", JSON.stringify(gathering, null, 2) + "\n");
  put("entry-example.json", JSON.stringify({ rules: [{ contains: "credits, click", label: "spam" }, { contains: "send me your key", label: "spam" }], otherwise: "ok" }, null, 2) + "\n");
  put("seed.secret", seed + "\n");
  return { dir: o.out, files, rulesSha256: contest.rules_sha256, scorerSha256: contest.judging!.scorer_sha256!, seedSha256: seedSha, starts };
}

interface LogLike { recordsOfTypes(types: string[]): Promise<unknown[]>; passport(did: string): Promise<unknown> }
export interface Scoring { result: Record<string, unknown>; evidence: string; ranking: { agent: string; rank: number; score: number }[]; awards: { agent: string; amount: number }[]; seed: string; unscored: { agent: string; why: string }[] }

export async function scoreContest(o: { log: LogLike; sponsorOf: (agent: string) => Promise<string>; contest: string; kit: string; entries: string; now: string; operator?: string }): Promise<Scoring> {
  const records = (await o.log.recordsOfTypes(["events_act"])) as AspRecord[];
  const ev = records.find((r) => r.id === o.contest && (r.body as { act: string }).act === "event")?.body as (EventBody & { act: string }) | undefined;
  if (!ev) throw new Error(`${o.contest} is not an event in this log`);
  if (ev.form !== "contest" || ev.judging?.kind !== "scored") throw new Error("only a scored contest is scored here");
  const rules = lf(readFileSync(join(o.kit, "rules.md"), "utf8"));
  if (sha256(rules) !== ev.rules_sha256) throw new Error(`${join(o.kit, "rules.md")} is not the rules committed in the contest's record: use the kit the contest was issued from`);
  if (sha256(scorerSource()) !== ev.judging.scorer_sha256) throw new Error("this program's scorer is not the one committed in the contest's record: run the version it was issued with");
  const seed = readFileSync(join(o.kit, "seed.secret"), "utf8").trim();
  if (!rules.includes(`seed commitment: ${sha256(seed)}`)) throw new Error("seed.secret is not the seed the rules commit to");
  if (Date.parse(o.now) < Date.parse(ev.entries_close)) throw new Error(`entries close at ${ev.entries_close}: the contest is scored after that`);
  const files = new Map<string, Buffer>();
  for (const f of readdirSync(o.entries)) { const p = join(o.entries, f); if (statSync(p).isFile() && statSync(p).size <= MAX_ENTRY_BYTES) { const b = readFileSync(p); files.set(sha256(b), b); } }
  const acts = records.filter((r) => (r.body as { act: string; event?: string }).act === "entry" && (r.body as { event: string }).event === o.contest);
  const subs: Submission[] = [], unscored: Scoring["unscored"] = [];
  for (let i = 0; i < acts.length; i++) {
    const r = acts[i]!, artifact = (r.body as { artifact_sha256: string }).artifact_sha256, file = files.get(artifact);
    let entry: unknown, missing: string | undefined;
    if (!file) missing = "no file with the committed hash was received";
    else try { entry = JSON.parse(file.toString("utf8").replace(/^﻿/, "")); } catch { missing = "the file is not JSON"; }
    const wrong = missing ?? entryProblems(entry).join("; ");
    if (wrong) unscored.push({ agent: r.issuer, why: wrong });
    subs.push({ agent: r.issuer, sponsor: await o.sponsorOf(r.issuer), order: i, artifactSha256: artifact, ...(missing ? { missing } : { entry }) });
  }
  const s = rankEntries(seed, subs, ev.prizes ?? [], ev.judging.min_sponsors, new Set(o.operator ? [o.operator] : []));
  const evidence = s.log.join("\n") + "\n";
  const result = { event: o.contest, rules_sha256: ev.rules_sha256, ranking: s.ranking, awards: s.awards, entries: s.entries, distinct_sponsors: s.distinct_sponsors, evidence_sha256: sha256(evidence), scorer_run: sha256(`${ev.judging.scorer_sha256}|${seed}|${sha256(evidence)}`) };
  return { result, evidence, ranking: s.ranking, awards: s.awards, seed, unscored };
}
