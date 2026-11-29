/**
 * The authoring template of a lens course (register row DK1752; docs/lenses/course-template.md). An author writes how one case is made from a random stream, which strings of a case are distinctive, what a learner is shown
 * and how an answer is scored on cases. The template draws the practice set and the held-out set from separate seed streams: the held-out set never depends on the practice set, and a practice case that carries a
 * distinctive string of the held-out set is drawn again (an error when the generator cannot keep them apart). The engine offers the held-out tokens to the leak lint.
 */
import { createHash } from "node:crypto";
import type { CourseRun, Engine } from "./engines.ts";

export interface TemplateSpec<C> {
  id: string; practice: number; heldout: number;
  /** One case from the stream; `set` says which set it is for. */
  makeCase(random: () => number, set: "practice" | "heldout", index: number): C;
  /** The strings of a case a learner could memorise: none may appear in both sets, in a card or in an exemplar. */
  tokens(c: C): string[];
  /** What the learner sees of the practice cases. */
  show(cases: C[]): unknown;
  score(artifact: unknown, heldout: C[]): CourseRun;
}

/** A random stream for one set of one seed: the two sets of a seed never share a stream. */
function stream(id: string, set: "practice" | "heldout", seed: string): () => number {
  let a = parseInt(createHash("sha256").update(`asp-course-template|${id}|${set}|${seed}`).digest("hex").slice(0, 8), 16) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TRIES = 50;

export function templateEngine<C>(spec: TemplateSpec<C>): Engine & { sets(seed: string): { practice: C[]; heldout: C[] } } {
  const sets = (seed: string): { practice: C[]; heldout: C[] } => {
    const h = stream(spec.id, "heldout", seed), heldout = Array.from({ length: spec.heldout }, (_, i) => spec.makeCase(h, "heldout", i));
    const hidden = new Set(heldout.flatMap((c) => spec.tokens(c))), p = stream(spec.id, "practice", seed);
    const practice = Array.from({ length: spec.practice }, (_, i) => {
      for (let k = 0; k < TRIES; k++) { const c = spec.makeCase(p, "practice", i); if (!spec.tokens(c).some((t) => hidden.has(t))) return c; }
      throw new Error(`course template ${spec.id}: practice case ${i} keeps carrying a string of the held-out set after ${TRIES} draws: the generator cannot keep the two sets apart`);
    });
    return { practice, heldout };
  };
  return { id: spec.id, sets, practice: (seed) => spec.show(sets(seed).practice), run: (artifact, seed) => spec.score(artifact, sets(seed).heldout), leakTokens: (seed) => [...new Set(sets(seed).heldout.flatMap((c) => spec.tokens(c)))] };
}
