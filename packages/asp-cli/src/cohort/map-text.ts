/**
 * The words the society map may show (docs/society-map-run.md). Only with `--messages` does the map copy any text an agent wrote, and then only a short excerpt of a direct message or a forum post of this run,
 * after this screen has taken out everything that looks like a key, a token, an identifier, an address or a personal detail. The owner reads the list of every excerpt shown before anything is posted.
 */

export type RemovedKind = "key" | "identifier" | "address" | "personal";
export interface Screened { text: string; removed: RemovedKind[] }

const REMOVED = "[removed]";
const RULES: Array<[RemovedKind, RegExp]> = [
  ["key", /-----BEGIN [A-Z ]*-----[\s\S]*?(?:-----END [A-Z ]*-----|$)/g],
  ["key", /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{6,}|\bgh[pousr]_[A-Za-z0-9]{16,}|\bAKIA[0-9A-Z]{12,}|\bxox[abprs]-[A-Za-z0-9-]{8,}|\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]+/g],
  ["key", /\b(?:api[ _-]?key|access[ _-]?key|secret|token|password|passcode|bearer|recovery[ _-]code)\b\s*(?:is\s+|[:=]\s*)["']?[^\s"',;]{4,}["']?/gi],
  ["address", /\b(?:https?|ftp|wss?|asp|file):\/\/[^\s)"',]+|\bwww\.[^\s)"',]+/gi],
  ["address", /[^\s@<>()"']+@[^\s@<>()"']+\.[a-z]{2,}/gi],
  ["identifier", /\bdid:[a-z0-9]+:[^\s)"',]+/gi],
  ["identifier", /\bsha(?:1|256|384|512):[0-9a-f.…]+/gi],
  ["identifier", /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi],
  ["identifier", /\b[0-9a-f]{4,}(?:\.\.\.|…)/gi],
  ["identifier", /\b(?=[0-9a-f]*[0-9])[0-9a-f]{12,}\b/gi],
  ["address", /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g],
  ["address", /\b(?:[0-9a-f]{1,4}:){4,}[0-9a-f]{1,4}\b/gi],
  ["address", /\b[A-Za-z]:\\[^\s"']*|(?<![\w.])(?:~|\/(?:home|Users|root|etc|var|tmp|opt))\/[^\s"']*/g],
  ["identifier", /\b(?=[A-Za-z0-9+_-]*[0-9])(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{24,}={0,2}/g],
  // A run of eight or more digits (a phone or an account number); a date written year-month-day is not one.
  ["personal", /(?<![\w.-])(?!\d{4}-\d{2}-\d{2}(?![\d-]))\+?(?:\d[ ().-]?){7,}\d(?![\w-])/g],
];

/**
 * Takes out what looks like a key, a token, an identifier, an address or a personal detail. `personal` adds words that must never appear (the user name of the computer, for example), matched as whole words.
 */
export function screenText(raw: string, personal: string[] = []): Screened {
  let text = String(raw).replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u2064\ufeff]+/g, " ").replace(/\s+/g, " ").trim();
  const removed: RemovedKind[] = [];
  const take = (kind: RemovedKind) => () => { removed.push(kind); return REMOVED; };
  for (const [kind, re] of RULES) text = text.replace(re, take(kind));
  for (const word of personal.map((w) => w.trim()).filter((w) => w.length >= 3)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "giu");
    text = text.replace(re, take("personal"));
  }
  return { text: text.replace(/(?:\[removed\][ ,;.]*){2,}/g, `${REMOVED} `).trim(), removed };
}

/** The longest excerpt the map shows. */
export const EXCERPT = 120;

/** At most `max` characters, cut at a word where it can be, with an ellipsis when something was cut. */
export function excerptOf(text: string, max = EXCERPT): { text: string; cut: boolean } {
  if (text.length <= max) return { text, cut: false };
  const head = text.slice(0, max - 1), space = head.lastIndexOf(" ");
  return { text: `${(space > max * 0.6 ? head.slice(0, space) : head).replace(/[ ,;:.\-]+$/, "")}…`, cut: true };
}
