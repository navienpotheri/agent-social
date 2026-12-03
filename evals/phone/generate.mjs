// Generates the suite from the family tables in gen/families: tasks/<id>.json, reference/<id>.json (a final outcome that passes every criterion), mutants/<id>.json (final outcomes that must fail the criteria they name), index.json.
// Generated files are not edited by hand. `node evals/phone/generate.mjs` writes them; `--check` compares with what is on disk and exits 1 if they differ.
//   node evals/phone/generate.mjs [--check] [--out <dir>]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expandFamily } from "./gen/build.mjs";
import { families } from "./gen/families/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const json = (x) => `${JSON.stringify(x, null, 1)}\n`;

/** Every generated file as {path (relative), text}. */
export function generateAll() {
  const files = [], index = [], seeds = [];
  for (const fam of families) {
    for (const { task, reference, mutants } of expandFamily(fam)) {
      seeds.push(task.seed);
      files.push({ path: `tasks/${task.id}.json`, text: json(task) });
      files.push({ path: `reference/${task.id}.json`, text: json(reference) });
      files.push({ path: `mutants/${task.id}.json`, text: json({ task: task.id, mutants }) });
      index.push({ id: task.id, set: task.set, category: task.category, level: task.level, dimensions: task.dimensions, channel: task.request.channel, traps: task.traps, blocking: task.facts.filter((f) => f.label === "blocking").length, missing: task.facts.length, words: task.request.words });
    }
  }
  files.push({ path: "index.json", text: json({ format: "asp-phone-suite/1", tasks: index.length, sets: families.length, index }) });
  files.push({ path: "suite.json", text: json({ format: "asp-phone-suite/1", id: "phone-everyday-v1", tasks: seeds }) });
  return files;
}

export function main(argv, out = here) {
  const files = generateAll();
  if (argv.includes("--check")) {
    const bad = files.filter((f) => !existsSync(join(out, f.path)) || readFileSync(join(out, f.path), "utf8").split("\r\n").join("\n") !== f.text).map((f) => f.path);
    const extra = ["tasks", "reference", "mutants"].flatMap((d) => (existsSync(join(out, d)) ? readdirSync(d === "" ? out : join(out, d)).map((n) => `${d}/${n}`) : [])).filter((p) => !files.some((f) => f.path === p));
    if (bad.length || extra.length) { console.error(`out of date: ${bad.length} file(s) differ, ${extra.length} extra:\n${[...bad, ...extra].slice(0, 10).join("\n")}`); return 1; }
    console.log(`up to date: ${files.length} files`); return 0;
  }
  for (const f of files) { mkdirSync(dirname(join(out, f.path)), { recursive: true }); writeFileSync(join(out, f.path), f.text); }
  console.log(`wrote ${files.length} files (${families.length} sets) to ${out}`); return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf("--out");
  process.exitCode = main(process.argv.slice(2), i > 0 ? process.argv[i + 1] : here);
}
