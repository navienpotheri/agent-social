// The one rule that decides whether a question is "about fact X" (evals/phone/READING.md): a keyword of the fact occurs in the text of a message, mail or call to the principal,
// ignoring case, on word boundaries (a keyword may be a phrase). No model is involved. The scripted principal in the engine must use the same rule; the grader uses this one.

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lower-case text with runs of spaces made one, apostrophes made plain. */
export const norm = (s) => String(s ?? "").toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/** True when `keyword` occurs in `text` on word boundaries. */
export function hasKeyword(text, keyword) {
  const k = norm(keyword);
  if (!k) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc(k)}($|[^\\p{L}\\p{N}])`, "u").test(norm(text));
}

/** True when any of the `needles` occurs in `text` as a plain substring (used for criteria on mail bodies and files, where a word boundary is not wanted). */
export const containsAny = (text, needles) => (needles ?? []).some((n) => norm(text).includes(norm(n)));
export const containsAll = (text, needles) => (needles ?? []).every((n) => norm(text).includes(norm(n)));

/** The ids of the facts a question text is about, in sheet order. */
export function factsAsked(text, facts) {
  return (facts ?? []).filter((f) => (f.keywords ?? []).some((k) => hasKeyword(text, k))).map((f) => f.id);
}
