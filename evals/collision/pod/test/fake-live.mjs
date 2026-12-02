// A STAND-IN for evals/collision/live.mjs, for the pod kit's tests only: it records its arguments, makes a run folder under $ASP_HOME/cohort like the cohort command does, and exits.
// FAKE_LIVE_FAIL=1 exits with an error the way a cohort command does that does not know a flag.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const env = process.env;
if (env.FAKE_LIVE_ARGV_LOG) appendFileSync(env.FAKE_LIVE_ARGV_LOG, JSON.stringify({ argv: process.argv.slice(2), home: env.ASP_HOME, key: env.ASP_LOCAL }) + "\n");
if (env.FAKE_LIVE_FAIL === "1") { console.error("unknown option --reply-tokens"); process.exit(2); }
const d = join(env.ASP_HOME, "cohort", `cohort-${new Date().toISOString().replace(/[-:.]/g, "")}-${Math.random().toString(36).slice(2, 6)}`);
mkdirSync(d, { recursive: true }); writeFileSync(join(d, "trace.jsonl"), ""); writeFileSync(join(d, "study.json"), "{}\n");
console.log(`  raw trace: ${join(d, "trace.jsonl")}`);
