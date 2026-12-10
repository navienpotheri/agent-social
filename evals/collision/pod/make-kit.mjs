// Builds pod-kit.tar.gz: the part of this repository the rented GPU needs, from TRACKED files only (`git archive` of one commit).
//   node evals/collision/pod/make-kit.mjs [--out pod-kit.tar.gz] [--ref HEAD]
// It leaves out every results folder, node_modules, the recorded Haiku runs, the test files, and anything that looks like a key; then it READS the finished archive and refuses to keep it if it finds a key-like string
// or a forbidden path (it names the file and the kind of match, never the text). It prints the size and the scp line you run yourself.
// The kit is built from a commit, not from your working folder: commit first, or the pod gets the old files (it warns when the folders have uncommitted changes).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseArgs } from "node:util";
import { REPO_DIR } from "./lib.mjs";

/** What the pod needs: the study, the cohort engine and what it imports, the activation-capture tool (the session's capture phase runs `python -m evals.activations.capture` from the kit's root), the lockfile and the rules for agents. */
export const KIT_PATHS = ["AGENTS.md", "package.json", "package-lock.json", "evals/collision", "evals/activations", "packages", "spec"];
/** What is left out of those folders. */
export const KIT_EXCLUDE = ["evals/collision/runs", "evals/collision/results", "evals/collision/pod/logs", "evals/collision/pod/results", "evals/collision/pod/work", "packages/asp-cli/test", "packages/asp-core/test", "packages/asp-log/test", "packages/asp-package/test", "evals/collision/pod/test", "*.test.mjs", "*.test.ts", "node_modules", "*.tar.gz", ".env", "*.pem", "*.key"];
const FORBIDDEN_PATH = [/(^|\/)results\//, /(^|\/)node_modules\//, /(^|\/)\.env($|\.)/, /\.(pem|key|p12|pfx)$/, /(^|\/)pod\/(logs|work)\//, /\.tar\.gz$/];
/** Strings that look like a key or a token. A match is reported by file and kind only. */
export const KEY_PATTERNS = [
  ["Anthropic key", /sk-ant-[A-Za-z0-9_-]{10,}/], ["OpenAI-style key", /\bsk-[A-Za-z0-9]{20,}/], ["Hugging Face token", /\bhf_[A-Za-z0-9]{30,}/], ["AWS key id", /\bAKIA[0-9A-Z]{16}\b/],
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/], ["xAI key", /\bxai-[A-Za-z0-9]{20,}/], ["Groq key", /\bgsk_[A-Za-z0-9]{20,}/], ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["JSON web token", /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/], ["assigned secret", /\b(api[_-]?key|secret|token|password)\b["']?\s*[:=]\s*["'][A-Za-z0-9_\-+/]{24,}["']/i],
];

/** The entries of a .tar.gz: [{ name, size, data }]. Reads ustar headers, pax and GNU long names. */
export function readTarGz(buf) {
  const tar = gunzipSync(buf), out = [];
  let off = 0, longName, pax = {};
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, n) => { const s = h.subarray(a, a + n); const z = s.indexOf(0); return s.subarray(0, z < 0 ? n : z).toString("utf8"); };
    const size = parseInt(str(124, 12).trim() || "0", 8), type = String.fromCharCode(h[156] || 48), prefix = str(345, 155);
    let name = str(0, 100); if (prefix) name = `${prefix}/${name}`;
    const data = tar.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") { for (const m of data.toString("utf8").matchAll(/(\d+) ([^=]+)=([^\n]*)\n/g)) pax[m[2]] = m[3]; continue; }
    if (type === "g") continue;
    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/s, ""); continue; }
    if (pax.path) name = pax.path; if (longName) name = longName; pax = {}; longName = undefined;
    if (type === "0" || type === "\0") out.push({ name, size, data });
  }
  return out;
}
/** Reads a kit and returns what is wrong with it: forbidden paths and key-like strings (kind and file only). */
export function scanKit(buf) {
  const files = readTarGz(buf), bad = [];
  for (const f of files) {
    for (const re of FORBIDDEN_PATH) if (re.test(f.name)) bad.push({ file: f.name, kind: `forbidden path (${re})` });
    if (f.data.includes(0)) continue; // a binary file
    const text = f.data.toString("utf8");
    for (const [kind, re] of KEY_PATTERNS) if (re.test(text)) bad.push({ file: f.name, kind });
  }
  return { files: files.map((f) => f.name), bad };
}

export function buildKit({ out, ref = "HEAD", repo = REPO_DIR, say = () => {} } = {}) {
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  const sha = git("rev-parse", ref), dirty = git("status", "--porcelain", "--", ...KIT_PATHS).split("\n").filter(Boolean);
  if (dirty.length) say(`WARNING: ${dirty.length} uncommitted change(s) in the kit's folders are NOT in the kit (it is built from ${sha.slice(0, 10)}): ${dirty.slice(0, 5).map((l) => l.trim()).join("; ")}${dirty.length > 5 ? "; ..." : ""}`);
  const tmp = mkdtempSync(join(tmpdir(), "asp-kit-")), shaFile = join(tmp, "KIT-SHA.txt");
  writeFileSync(shaFile, sha + "\n");
  const spec = [...KIT_PATHS, ...KIT_EXCLUDE.map((e) => `:(exclude)${e}`)];
  try {
    execFileSync("git", ["-C", repo, "archive", "--format=tar.gz", "-o", out, `--add-file=${shaFile}`, ref, "--", ...spec], { stdio: ["ignore", "inherit", "inherit"] });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  const buf = readFileSync(out), scan = scanKit(buf);
  if (scan.bad.length) { rmSync(out, { force: true }); return { ok: false, bad: scan.bad, sha }; }
  return { ok: true, sha, size: statSync(out).size, sha256: createHash("sha256").update(buf).digest("hex"), files: scan.files.length, dirty: dirty.length };
}

export function main(argv = process.argv.slice(2), io = { out: (l) => console.log(l) }) {
  const { values: v } = parseArgs({ args: argv, options: { out: { type: "string" }, ref: { type: "string" } } });
  const out = resolve(v.out ?? "pod-kit.tar.gz");
  const r = buildKit({ out, ref: v.ref ?? "HEAD", say: io.out });
  if (!r.ok) { io.out(`REFUSED: the kit was NOT kept. ${r.bad.length} problem(s):\n${r.bad.map((b) => `  ${b.file}: ${b.kind}`).join("\n")}`); return 1; }
  io.out(`built ${out}: ${(r.size / 1e6).toFixed(1)} MB, ${r.files} files, from commit ${r.sha.slice(0, 10)}; sha256 ${r.sha256.slice(0, 16)}...`);
  io.out(`no results folder, no node_modules, no key-like string (the archive was read back and scanned).`);
  io.out(`\nCopy it to the pod yourself (use the user, host and port your provider shows; add -P <port> if the port is not 22):\n\n  scp ${v.out ?? "pod-kit.tar.gz"} evals/collision/pod/bootstrap.sh <user>@<host>:~/\n\nThen on the pod:  bash ~/bootstrap.sh --kit ~/pod-kit.tar.gz`);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { try { process.exitCode = main(); } catch (e) { console.error(e.message); process.exitCode = 1; } }
