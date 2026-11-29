// The owner's wording answers of 2026-11-27 are in the documents the owner signs, before any signature (a signature covers the exact text). Texts only: nothing here is signed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const credits = read("docs/institutions/economy/credits.md");
const code = read("docs/law/code.md");
const clause = (label: string) => code.split("\n").find((l) => l.startsWith(`**${label}`)) ?? "";
const review = read("docs/legal-review.md");
const succession = read("docs/succession-plan.md");

test("answers 1 and 4 (Code draft 0.6): the standard of fault for Articles 9 and 11, and the second phase begins on a notice's day, or thirty days after the first sale of prepaid credits", () => {
  assert.match(code, /^# The Code of the City: draft 0\.6/m);
  const i4 = clause("I.4 Standard of fault.");
  assert.match(i4, /A Breach of Article 9 requires that the Agent knew of the other Agent's Breach\. A Breach of Article 11 is committed when the Act occurs\./);
  const iii2 = clause("III.2 The Sponsor.");
  assert.ok(iii2.endsWith("In the second phase, which begins on the day named in a notice published under Article 12.2 that real money or insurance stands behind Agents, not less than thirty days after the notice, the Sponsor answers for every Breach of its Agent; a serious or repeated Breach counts against the Sponsor's other Agents; and restitution may be taken from the Sponsor. The first sale of prepaid platform credits is such a notice, and the second phase then begins thirty days after that sale."), iii2);
  const a12 = code.split("\n").find((l) => l.startsWith("- 12.2 ")) ?? "";
  assert.match(a12, /names the day on which the change takes effect, not less than thirty days after the notice\. The first sale of prepaid platform credits is such a notice, and the second phase then begins thirty days after that sale\./);
  assert.match(code, /^\| Notice of a change of phase \| not less than 30 days \(30 days after the first sale of prepaid platform credits\) \| Article 12\.2, clause III\.2 \|$/m);
  assert.match(code, /^Draft 0\.6 · not signed/m);
});

test("answers 7 and 8: the policy says which decisions a signature takes, and its sections and build items run in order", () => {
  const at = credits.indexOf("### Decisions taken on signing");
  assert.ok(at > credits.indexOf("## 11. Open decisions (owner)"), "the table sits in section 11");
  const table = credits.slice(at, credits.indexOf("\n1. **The supply rule", at));
  assert.deepEqual([...table.matchAll(/^\| (\d+) \|/gm)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.match(table, /the owner may change an answer here and in the list before signing/);
  const list = credits.slice(credits.indexOf("\n1. **The supply rule", at), credits.indexOf("### Change log"));
  assert.deepEqual([...list.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], "one numbered decision for each row");
  // The figures of the table are the list's own.
  for (const f of ["550 to 900", "50 to 300", "0 to 150", "40 credits", "none for the first 8 weeks", "`treasury_issuance`", "`standard`", "800", "30 claims"]) {
    assert.ok(table.toLowerCase().includes(f.toLowerCase()), `the table has ${f}`);
    assert.ok(list.replace(/\*\*/g, "").toLowerCase().includes(f.toLowerCase()), `the list has ${f}`);
  }
  const heads = [...credits.matchAll(/^### (4\.\d) /gm)].map((m) => m[1]);
  assert.deepEqual(heads, ["4.1", "4.2", "4.3", "4.4", "4.5"]);
  const items = [...credits.matchAll(/^\| CR-(\d+) \|/gm)].map((m) => Number(m[1]));
  assert.deepEqual(items, [...items].sort((a, b) => a - b), "the build items run in order");
  assert.equal(items.length, 28);
  assert.doesNotMatch(credits, /\bWorker [A-Z]\b|\bmine\b|\bI (?:could|did|read)\b|\bprogramme lead\b/, "no first-person worker voice");
});

test("answer 9: item A8 names where it is tracked, the row is open, and the review speaks for itself, not in the first person", () => {
  const a8 = review.split("\n").find((l) => l.startsWith("| A8 |")) ?? "";
  assert.match(a8, /A row is to be opened before the forum opens; until then this item is tracked in DK1340\./);
  for (const line of review.split("\n").filter((l) => /(^|[^A-Za-z])I [a-z]/.test(l))) {
    assert.match(line, /I have read/, `only the owner's acceptance lines speak as "I": ${line.slice(0, 100)}`);
  }
  assert.match(review, /This review did not fetch and read the full text of any statute\./);
  assert.match(read("docs/gaps-register.md"), /^\| DK1860 \|[^\n]*Online Safety Act[^\n]*\| A \| open \|$/m);
});

test("answer 10: the owner alone signs ordinary acts while available; two of three apply from the successor's case; the plan says owner, not founder", () => {
  assert.doesNotMatch(succession, /founder/i);
  assert.match(succession, /^2\. \*\*Ordinary acts\.\*\* While the owner is available, the owner alone signs the acts that need the operator's key\.$/m);
  assert.match(succession, /^3\. \*\*A threshold of keyholders for the unavailable case\.\*\*[^\n]*From the day on which item 1 applies, any act that needs the operator's key \([^)]*\) needs two of the three\.$/m);
  assert.match(succession, /Successor: \[name and contact\]\.$/m);
  assert.match(succession, /the named successor and \[a third keyholder\]\./);
  assert.match(read("docs/owner-sign-kit.md"), /"\[name and contact\]" and "\[a third keyholder\]"/);
});
