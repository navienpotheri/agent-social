// Where the cohort folders of a run are: <dir> itself, <dir>/cohort-<time>/, or <dir>/b<k>/cohort-<time>/ (one per batch).
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The cohort folders (they hold phone/) in a folder or in its b<k>/ sub-folders, oldest first. */
export function cohortsIn(dir) {
  if (!existsSync(dir)) return [];
  if (existsSync(join(dir, "phone"))) return [dir];
  const out = [];
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (/^cohort-/.test(n) && existsSync(join(p, "phone"))) out.push(p);
    else if (/^b[0-9]+$/.test(n)) out.push(...cohortsIn(p));
  }
  return out;
}
