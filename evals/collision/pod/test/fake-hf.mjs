// A STAND-IN for huggingface-cli, for the pod kit's tests only. `download <repo> [--include ...] [--exclude ...] [files] [--local-dir <dir>]` writes a one-byte weights file into $HF_HOME
// (or the named file into --local-dir). FAKE_HF_EMPTY_FILTERED=1: a download with --include writes nothing (the patterns "matched nothing"). FAKE_HF_FAIL=gated: fails the way a gated repo does.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv.slice(2), env = process.env;
if (env.FAKE_HF_ARGV_LOG) appendFileSync(env.FAKE_HF_ARGV_LOG, JSON.stringify(a) + "\n");
if (env.FAKE_HF_FAIL === "gated") { console.error("401 Client Error. Cannot access gated repo: access to model is restricted"); process.exit(1); }
const repo = a[1], ld = a.indexOf("--local-dir");
const files = []; let mode = ""; for (const x of a.slice(2)) { if (x.startsWith("--")) { mode = x; continue; } if (mode === "" ) files.push(x); }
if (ld >= 0) { const d = a[ld + 1]; mkdirSync(d, { recursive: true }); for (const f of files) writeFileSync(join(d, f), "# stand-in plugin\n"); process.exit(0); }
if (env.FAKE_HF_EMPTY_FILTERED === "1" && a.includes("--include")) { console.log("Fetching 0 files"); process.exit(0); }
const snap = join(env.HF_HOME, "hub", `models--${repo.replace("/", "--")}`, "snapshots", "rev1"); mkdirSync(snap, { recursive: true }); writeFileSync(join(snap, "model.safetensors"), "x");
console.log(snap);
