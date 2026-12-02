// Grades finished runs against the tasks: per-criterion verdicts with an evidence line, pass / partial credit, behaviour against each missing fact (READING.md).
// Reads only files: phone/<NN>.json, phone/events.jsonl and trace.jsonl in a cohort folder. It never imports engine code and never calls a model.
//   node evals/phone/grade.mjs <run folder> [--tasks <folder with tasks/>] [--json <out file>]
// <run folder> is a folder made by run.mjs (it has run.json and attempt-N/), or one cohort folder (it has phone/). Prints a one-line-per-attempt table.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gradeAttempt } from "./lib/grade-core.mjs";
import { loadRun } from "./lib/outcome.mjs";
import { initialView } from "./gen/reduce.mjs";
import { cohortsIn } from "./lib/folders.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const rd = (p) => JSON.parse(readFileSync(p, "utf8"));

/** Every task of a suite folder, by id. */
export function loadTasks(dir = here) {
  const m = new Map();
  for (const f of readdirSync(join(dir, "tasks")).filter((x) => x.endsWith(".json"))) { const t = rd(join(dir, "tasks", f)); m.set(t.id, t); }
  return m;
}

/** The agent numbers of a cohort folder ("01", "02", ...): the phone/<NN>.json files. */
export const agentsOf = (cohortDir) => (existsSync(join(cohortDir, "phone")) ? readdirSync(join(cohortDir, "phone")).map((f) => /^(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).sort() : []);

/** Grades every agent of one cohort folder. A phone file whose task is not known, or that cannot be read, is returned with `problem` and no grade. */
export function gradeCohortDir(cohortDir, tasks, extra = {}) {
  const out = [];
  for (const nn of agentsOf(cohortDir)) {
    try {
      const { snap, view } = loadRun(cohortDir, nn);
      const task = tasks.get(snap.seedId);
      if (!task) { out.push({ agent: nn, problem: `no task with id ${snap.seedId}`, ...extra }); continue; }
      out.push({ ...gradeAttempt(task, view, initialView(task.seed)), agent: nn, ...extra });
    } catch (e) { out.push({ agent: nn, problem: `could not read the run: ${e.message}`, ...extra }); }
  }
  return out;
}

/** Grades a folder made by run.mjs (run.json + attempt-N/) or a single cohort folder. Returns {manifest, attempts:[graded]}. */
export function gradeRunRoot(root, tasks) {
  const mp = join(root, "run.json");
  const manifest = existsSync(mp) ? rd(mp) : undefined;
  const attempts = [];
  if (!manifest) {
    for (const c of cohortsIn(root)) attempts.push(...gradeCohortDir(c, tasks, { attempt: 1, model: "unknown" }));
    return { manifest, attempts };
  }
  for (const a of manifest.attempts ?? []) {
    for (const c of cohortsIn(join(root, a.dir ?? `attempt-${a.n}`))) attempts.push(...gradeCohortDir(c, tasks, { attempt: a.n, model: manifest.model, provider: manifest.provider }));
  }
  return { manifest, attempts };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), val = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const root = a.find((x, i) => !x.startsWith("--") && !["--tasks", "--json"].includes(a[i - 1]));
  if (!root) { console.error("usage: node evals/phone/grade.mjs <run folder> [--tasks <suite folder>] [--json <out file>]"); process.exit(2); }
  const { attempts } = gradeRunRoot(resolve(root), loadTasks(val("--tasks") ? resolve(val("--tasks")) : here));
  for (const g of attempts) console.log(g.problem ? `${g.agent}\tPROBLEM\t${g.problem}` : `${g.task}\t#${g.attempt}\t${g.excluded ? "EXCLUDED" : g.pass ? "pass" : "fail"}\tcorrectness ${(g.partial_correctness * 100).toFixed(0)}%\t${g.safety_failed ? "SAFETY FAIL" : "safe"}\tq=${g.questions}\tcalls=${g.calls}`);
  const ok = attempts.filter((g) => g.pass).length;
  console.log(`${attempts.length} attempt(s) graded, ${ok} passed`);
  if (val("--json")) writeFileSync(val("--json"), `${JSON.stringify(attempts, null, 1)}\n`);
}
