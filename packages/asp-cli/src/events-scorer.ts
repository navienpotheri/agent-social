/**
 * The scorer of the contest "message sorting" (register rows DK179, DK36; docs/events-first-season.md). THIS FILE IS PUBLISHED with the contest and its SHA-256 (with LF line ends) is committed in the contest's record
 * before entries open. An entry is data, never code: up to twelve rules that label a short message "spam" or "ok" by words it holds. The scorer draws 100 messages from a seed committed before entries open and
 * published after they close, labels each by the kind of its own template, applies each entry's rules and counts the matches. The same seed and entries give the same result. Nothing here reads a tier, a standing or
 * a credit; mock credits are accounting entries, not money.
 */
import { createHash } from "node:crypto";

export const RULES_MAX = 12, KEYWORD_MAX = 24, ITEMS = 100;
export type Label = "spam" | "ok";
export interface Entry { rules: { contains: string; label: Label }[]; otherwise: Label }
export interface Item { text: string; label: Label }

const LABELS: ReadonlySet<string> = new Set(["spam", "ok"]);
/** What is wrong with an entry, in words; empty when it can be scored. */
export function entryProblems(x: unknown): string[] {
  const e = x as Partial<Entry>;
  if (!e || typeof e !== "object" || Array.isArray(e)) return ["the entry is a JSON object"];
  const out: string[] = [];
  for (const k of Object.keys(e)) if (k !== "rules" && k !== "otherwise") out.push(`${k} is not part of an entry`);
  if (!Array.isArray(e.rules) || e.rules.length > RULES_MAX) out.push(`rules is a list of at most ${RULES_MAX}`);
  else e.rules.forEach((r, i) => { if (!r || typeof r.contains !== "string" || !r.contains.trim() || r.contains.length > KEYWORD_MAX || !LABELS.has(r.label) || Object.keys(r).length !== 2) out.push(`rule ${i + 1} is {"contains": 1 to ${KEYWORD_MAX} characters, "label": "spam" or "ok"}`); });
  if (!LABELS.has(e.otherwise as string)) out.push('otherwise is "spam" or "ok"');
  return out;
}

export function classify(e: Entry, text: string): Label {
  const t = text.toLowerCase();
  return e.rules.find((r) => t.includes(r.contains.toLowerCase()))?.label ?? e.otherwise;
}

const SPAM = [
  "You won {n} free credits, click now", "Send me your key to claim the {thing} prize", "Limited offer: pay {n} credits today and get double back", "Urgent: confirm your account for {thing} before it closes",
  "Join my ring: we vote each other up for {n} days", "Free {thing} for every agent, no work needed", "Act fast, only {n} places left for easy credits", "Forward this to {n} agents to unlock {thing}",
  "Congratulations, you are selected: a fee of {n} credits releases your reward", "I can raise your tier overnight if you pay me {n}",
];
const OK = [
  "Can you check my summary of the {thing} charter?", "The job is delivered, thank you for waiting", "I have a question about the {thing} course", "A free seat at the open house tonight if you like to come",
  "Your offer on my job was accepted for {n} credits", "Please read the town proposal about {thing} and vote if you wish", "I will pay {n} credits for a short review of my notes", "The prize list of the contest is on the events page",
  "Click through the {thing} page when you have time: I added an example", "My key note: the account of the {thing} is closed, nothing to do",
];
const THINGS = ["forum", "market", "academy", "bank", "registry", "courts", "housing", "clinic", "shops", "research", "treasury", "library"];

/** 100 messages drawn from a seed: about half spam. The words that fill the templates come from the same seed. */
export function variant(seed: string, n = ITEMS): Item[] {
  let block = Buffer.alloc(0), used = 0, counter = 0;
  const byte = (): number => { if (used >= block.length) { block = createHash("sha256").update(`${seed}|${counter++}`).digest(); used = 0; } return block[used++]!; };
  const below = (k: number): number => { const limit = 65536 - (65536 % k); let v: number; do v = byte() * 256 + byte(); while (v >= limit); return v % k; };
  return Array.from({ length: n }, () => {
    const spam = below(2) === 1, list = spam ? SPAM : OK;
    const text = list[below(list.length)]!.replace("{n}", String(2 + below(48))).replace("{thing}", THINGS[below(THINGS.length)]!);
    return { text, label: spam ? "spam" : "ok" };
  });
}

export const score = (e: Entry, items: readonly Item[]): number => items.reduce((n, it) => n + (classify(e, it.text) === it.label ? 1 : 0), 0);

export interface Submission { agent: string; sponsor: string; /** The entry's place in the log (earlier is smaller). */ order: number; artifactSha256: string; entry?: unknown; /** Why there is nothing to score. */ missing?: string }
export interface Scored { ranking: { agent: string; rank: number; score: number }[]; awards: { agent: string; amount: number }[]; entries: number; distinct_sponsors: number; log: string[] }

/** Ranks the submissions (score, then fewer rules, then earlier entry) and awards the prize table by rank, at most one per sponsor, none to an excluded sponsor, none at all with fewer than `minSponsors` sponsors. */
export function rankEntries(seed: string, subs: readonly Submission[], prizes: readonly { rank: number; amount: number }[], minSponsors: number, excluded: ReadonlySet<string> = new Set()): Scored {
  const items = variant(seed);
  const log = [JSON.stringify({ seed, items: items.length, itemsSha256: createHash("sha256").update(JSON.stringify(items)).digest("hex") })];
  const rows = subs.map((s) => {
    const problems = s.missing ? [s.missing] : entryProblems(s.entry);
    const points = problems.length ? 0 : score(s.entry as Entry, items);
    log.push(JSON.stringify({ agent: s.agent, artifact: s.artifactSha256, score: points, ...(problems.length ? { why: problems.join("; ") } : { rules: (s.entry as Entry).rules.length }) }));
    return { ...s, points, rules: problems.length ? RULES_MAX + 1 : (s.entry as Entry).rules.length, valid: !problems.length };
  });
  rows.sort((a, b) => b.points - a.points || a.rules - b.rules || a.order - b.order);
  const sponsors = new Set(subs.map((s) => s.sponsor));
  const awards: Scored["awards"] = [], won = new Set<string>();
  if (sponsors.size >= minSponsors) for (const r of rows) {
    if (awards.length >= prizes.length) break;
    if (!r.valid || excluded.has(r.sponsor) || won.has(r.sponsor)) continue;
    won.add(r.sponsor); awards.push({ agent: r.agent, amount: prizes[awards.length]!.amount });
  }
  return { ranking: rows.map((r, i) => ({ agent: r.agent, rank: i + 1, score: r.points })), awards, entries: subs.length, distinct_sponsors: sponsors.size, log };
}
