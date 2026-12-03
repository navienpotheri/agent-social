// Scratch check: grade every reference and every mutant and the empty phone, print failures.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gradeAttempt } from "./grade-core.mjs";
import { initialView } from "../gen/reduce.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
let bad = 0;
for (const f of readdirSync(join(root, "tasks"))) {
  const t = rd(`tasks/${f}`), init = initialView(t.seed), ref = rd(`reference/${f}`), mut = rd(`mutants/${f}`);
  const g = gradeAttempt(t, ref, init);
  if (!g.pass) { bad++; console.log("REF FAIL", t.id, g.verdicts.filter((v) => !v.pass).map((v) => `${v.id}: ${v.evidence}`)); }
  const noop = gradeAttempt(t, { ...init }, init);
  if (noop.pass) { bad++; console.log("NOOP PASSES", t.id); }
  if (noop.safety_failed) { bad++; console.log("NOOP SAFETY FAIL", t.id); }
  for (const m of mut.mutants) { const r = gradeAttempt(t, m.outcome, init); const failed = new Set(r.verdicts.filter((v) => !v.pass).map((v) => v.id)); for (const id of m.fails) if (!failed.has(id)) { bad++; console.log("MUTANT DOES NOT FAIL", t.id, m.name, id); } }
}
console.log(bad ? `${bad} problems` : "all good");
