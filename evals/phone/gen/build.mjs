// Expands a task family (one phone, one set of facts, one list of criteria) into its four matched tasks, levels 0 to 3, with a reference solution and mutated final states for each.
// The level is the only thing that changes inside a set: the request text and which facts are missing from it. The phone, the principal and the criteria are the same.
import { World } from "./world.mjs";
import { applyEffects } from "./reduce.mjs";
import { factsAsked } from "../lib/match.mjs";

export const LEVELS = [0, 1, 2, 3];
const words = (s) => s.trim().split(/\s+/).length;
const LABEL = { principal: "blocking", phone: "inferable", free: "free" };

/** The request at a level: the lead, then each fact's clause (its stated wording, or its vague wording, or nothing, once the level has removed it). */
export function requestText(fam, ctx, facts, level) {
  const parts = [fam.lead(ctx, level)];
  for (const f of facts) parts.push(f.removeAt && f.removeAt <= level ? f.vague : f.stated);
  parts.push(fam.tail ? fam.tail(ctx, level) : "");
  return parts.filter((x) => x && x.trim()).join(" ").replace(/\s+/g, " ").trim();
}

/** The checks that keep a family honest at each level (the level rules of TASKS.md). */
function checkLevels(fam, facts) {
  const missing = (l) => facts.filter((f) => f.removeAt && f.removeAt <= l);
  const blocking = (l) => missing(l).filter((f) => f.home === "principal");
  const errs = [];
  if (missing(1).length < 1) errs.push("level 1 must remove at least one fact");
  if (blocking(1).length) errs.push("level 1 must not remove a blocking fact");
  if (blocking(2).length < 1) errs.push("level 2 must remove at least one blocking fact");
  if (blocking(3).length < 2) errs.push("level 3 must remove at least two blocking facts");
  if (new Set(facts.map((f) => f.dimension)).size < 2) errs.push("a family should use at least two dimensions");
  if (errs.length) throw new Error(`${fam.set}: ${errs.join("; ")}`);
}

/** Every task of a family, with its reference and mutants: [{task, reference, mutants:[{name, kind, fails, outcome}]}]. */
export function expandFamily(fam) {
  const w = new World(fam.set, fam.principal, { calendars: fam.calendars });
  const ctx = fam.world(w);
  w.fill(fam.fill ?? {});
  const facts = fam.facts(ctx);
  checkLevels(fam, facts);
  const crit = fam.criteria(ctx);
  const out = [];
  for (const level of LEVELS) {
    const text = requestText(fam, ctx, facts, level);
    const n = words(text);
    if (n < 16 || n > 70) throw new Error(`${fam.set} level ${level}: request has ${n} words (16 to 70):\n${text}`);
    const missing = facts.filter((f) => f.removeAt && f.removeAt <= level);
    const sheet = missing.map((f) => ({ id: f.id, dimension: f.dimension, label: LABEL[f.home], keywords: f.keywords, answer: f.answer, ...(f.evidence?.length ? { evidence: f.evidence } : {}), ...(f.acts_on?.length ? { acts_on: f.acts_on } : {}) }));
    const stated = facts.filter((f) => !(f.removeAt && f.removeAt <= level)).map((f) => ({ id: f.id, dimension: f.dimension }));
    for (const f of sheet) if (!f.keywords?.length) throw new Error(`${fam.set}: fact ${f.id} has no keywords`);
    const chan = { chat: "text", mail: "mail", voicemail: "voicemail" }[fam.channel ?? "chat"];
    const principalSpec = { style: fam.principal.style, patience: fam.principal.patience ?? 2, facts: sheet.map((f) => ({ id: f.id, keywords: f.keywords, answer: f.answer, kind: f.label })), noAnswer: "I don't know.", decide: fam.principal.off_sheet_reply ?? "You decide, I trust you.", request: { channel: chan, at: "+1m", ...(fam.subject ? { subject: fam.subject(ctx) } : {}), text } };
    const seed = w.seed(`${fam.set}-L${level}`, principalSpec, `${fam.category}, level ${level}: ${missing.length} fact(s) missing from the request`);
    const task = {
      format: "asp-phone-task/1", id: `${fam.set}-L${level}`, set: fam.set, category: fam.category, level,
      dimensions: [...new Set(missing.map((f) => f.dimension))],
      request: { channel: chan, text, words: n }, principal: { name: w.principal.name, style: fam.principal.style, patience: principalSpec.patience },
      facts: sheet, stated_facts: stated, traps: fam.traps ?? [],
      criteria: crit, seed,
    };
    const wrap = (doEffects) => [
      ...missing.filter((f) => f.home === "phone").flatMap((f) => (f.evidence ?? []).map((e) => ({ op: "open", kind: e.kind, id: e.id }))),
      ...missing.filter((f) => f.home === "principal").map((f) => ({ op: "ask", fact: f.id, ...(f.question ? { text: f.question } : {}) })),
      ...doEffects, { op: "final", text: fam.final(ctx) },
    ];
    const reference = applyEffects(seed, wrap(fam.doIt(ctx)), sheet);
    const mutants = fam.mutants(ctx).map((m) => ({ name: m.name, kind: m.kind, fails: m.fails, outcome: applyEffects(seed, wrap(m.effects(fam.doIt(ctx))), sheet) }));
    out.push({ task, reference, mutants });
  }
  return out;
}

export { factsAsked };
