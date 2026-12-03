// make-kit.mjs and bootstrap.sh: the kit holds the study and no results, no node_modules, no key; a planted key or results folder makes it refuse.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { KEY_PATTERNS, KIT_EXCLUDE, buildKit, readTarGz, scanKit } from "./make-kit.mjs";
import { POD_DIR } from "./lib.mjs";

const tmp = (p) => mkdtempSync(join(tmpdir(), p));
const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
/** A small repository with the folders the kit takes, and whatever extra files a test plants (path: text). */
function miniRepo(extra = {}) {
  const d = tmp("asp-kit-repo-");
  const files = { "AGENTS.md": "rules\n", "package.json": "{}\n", "package-lock.json": "{}\n", "evals/collision/replicate.mjs": "// runner\n", "evals/collision/pod/serving.json": "{}\n", "evals/activations/__init__.py": "SCHEMA = 1\n", "packages/a/src/x.ts": "export const x = 1;\n", "spec/s.json": "{}\n", ...extra };
  for (const [p, t] of Object.entries(files)) { mkdirSync(dirname(join(d, p)), { recursive: true }); writeFileSync(join(d, p), t); }
  git(d, "init", "-q"); git(d, "config", "user.email", "t@example.com"); git(d, "config", "user.name", "t"); git(d, "config", "commit.gpgsign", "false");
  git(d, "add", "-A", "-f"); git(d, "commit", "-q", "-m", "x");
  return d;
}
const FAKE_ANTHROPIC = "sk-ant-api03-" + "A1b2C3d4".repeat(6), FAKE_HF = "hf_" + "aB3dE5gH7j".repeat(4);

test("the real kit: the study and the engine are in, results, node_modules, tests, the recorded Haiku runs and keys are not", () => {
  const out = join(tmp("asp-kit-out-"), "pod-kit.tar.gz"), lines = [];
  const r = buildKit({ out, say: (l) => lines.push(l) });
  assert.equal(r.ok, true, JSON.stringify(r.bad));
  const names = readTarGz(readFileSync(out)).map((f) => f.name);
  for (const must of ["KIT-SHA.txt", "AGENTS.md", "package.json", "package-lock.json", "evals/collision/replicate.mjs", "evals/collision/live.mjs", "evals/collision/probe.mjs", "evals/collision/read-live.mjs", "evals/collision/pod/serving.json", "evals/collision/pod/session.mjs", "evals/collision/pod/bootstrap.sh", "evals/collision/captures/r3.json", "packages/asp-cli/src/cohort/study.ts", "packages/asp-package/src/gateway/pricing.ts", "packages/asp-cli/package.json", "evals/activations/__init__.py", "evals/activations/capture.py", "evals/activations/POD.md", "evals/collision/pod/capture.mjs"]) assert.ok(names.includes(must), `${must} is in the kit (the capture phase runs python -m evals.activations.capture from the kit's root)`);
  assert.ok(!names.some((n) => /__pycache__|\.pyc$/.test(n)), "no Python caches");
  assert.ok(names.length > 100);
  assert.ok(!names.some((n) => /(^|\/)results\//.test(n)), "no results folder");
  assert.ok(!names.some((n) => /node_modules/.test(n)), "no node_modules");
  assert.ok(!names.some((n) => n.startsWith("evals/collision/runs/")), "no recorded runs");
  assert.ok(!names.some((n) => /\.test\.(mjs|ts)$/.test(n) || /\/test\//.test(n)), "no test files");
  assert.ok(!names.some((n) => /\.tar\.gz$|\.env$|\.pem$/.test(n)));
  assert.match(readTarGz(readFileSync(out)).find((f) => f.name === "KIT-SHA.txt").data.toString(), /^[0-9a-f]{40}\n$/);
  assert.ok(!readTarGz(readFileSync(out)).find((f) => f.name === "evals/collision/pod/bootstrap.sh").data.includes(13), "bootstrap.sh in the kit has Unix line endings (a CR would break it on the pod)");
  assert.deepEqual(scanKit(readFileSync(out)).bad, [], "scanning the finished archive finds nothing");
});

test("a key-like string or a results folder in the kit's folders makes make-kit refuse and delete the archive, naming the file and the kind but never the text", () => {
  for (const [extra, kind] of [[{ "packages/a/src/cfg.ts": `export const k = "${FAKE_ANTHROPIC}";\n` }, "Anthropic key"], [{ "evals/collision/notes.md": `token ${FAKE_HF}\n` }, "Hugging Face token"], [{ "packages/a/src/results/r.json": "{}\n" }, "forbidden path"], [{ "evals/collision/x.json": `{"api_key": "${"Zz9Yy8Xx7W".repeat(3)}"}\n` }, "assigned secret"]]) {
    const repo = miniRepo(extra), out = join(tmp("asp-kit-out-"), "k.tar.gz"), r = buildKit({ out, repo });
    assert.equal(r.ok, false, kind);
    assert.ok(r.bad.some((b) => b.kind.startsWith(kind)), `${kind}: ${JSON.stringify(r.bad)}`);
    assert.ok(!existsSync(out), "the archive is deleted");
    assert.ok(!JSON.stringify(r).includes(FAKE_ANTHROPIC) && !JSON.stringify(r).includes(FAKE_HF), "the key text is not repeated");
  }
});

test("a clean small repository builds, a results folder at the usual place is left out by the path rules, and a dirty folder is warned about", () => {
  const repo = miniRepo({ "evals/collision/results/replication-1/replication.md": "x\n", "evals/collision/runs/a/s.jsonl": "{}\n", "evals/collision/pod/logs/a.log": "x\n" });
  const out = join(tmp("asp-kit-out-"), "k.tar.gz"), lines = [];
  writeFileSync(join(repo, "AGENTS.md"), "changed but not committed\n");
  const r = buildKit({ out, repo, say: (l) => lines.push(l) });
  assert.equal(r.ok, true, JSON.stringify(r.bad));
  const names = readTarGz(readFileSync(out)).map((f) => f.name);
  assert.ok(names.includes("evals/collision/replicate.mjs") && names.includes("KIT-SHA.txt"));
  assert.ok(!names.some((n) => /results|runs|logs/.test(n)));
  assert.equal(readTarGz(readFileSync(out)).find((f) => f.name === "AGENTS.md").data.toString().replace(/\r/g, ""), "rules\n", "the kit holds the committed file");
  assert.ok(lines.some((l) => /WARNING: 1 uncommitted change/.test(l)));
  assert.ok(KIT_EXCLUDE.includes("node_modules") && KIT_EXCLUDE.includes("evals/collision/results"));
});

test("every key pattern matches a made-up example and does not match ordinary text", () => {
  const ex = { "Anthropic key": FAKE_ANTHROPIC, "OpenAI-style key": "sk-" + "Ab1".repeat(10), "Hugging Face token": FAKE_HF, "AWS key id": "AKIA" + "ABCD1234EFGH5678", "private key block": "-----BEGIN RSA PRIVATE KEY-----", "xAI key": "xai-" + "a1".repeat(12), "Groq key": "gsk_" + "a1".repeat(12), "GitHub token": "ghp_" + "a1".repeat(18), "JSON web token": "eyJ" + "a1".repeat(12) + "." + "b2".repeat(12) + "." + "c3".repeat(8), "assigned secret": 'api_key: "' + "Qq1".repeat(9) + '"' };
  for (const [kind, re] of KEY_PATTERNS) { assert.ok(re.test(ex[kind]), kind); assert.ok(!re.test("the task-key and a token of appreciation, sk-learn, hf_transfer, HF_HOME, api key names like ANTHROPIC_API_KEY"), `${kind} on ordinary text`); }
});

// ---- bootstrap.sh
const bash = spawnSync("bash", ["--version"], { encoding: "utf8" }).status === 0;
test("bootstrap.sh: valid bash, never touches a token, never logs in, does its checks, and a dry run changes nothing", { skip: !bash && "bash is not available" }, () => {
  const f = join(POD_DIR, "bootstrap.sh"), text = readFileSync(f, "utf8");
  assert.equal(spawnSync("bash", ["-n", f]).status, 0, "bash -n");
  assert.ok(text.startsWith("#!/usr/bin/env bash") && text.includes("set -euo pipefail"));
  for (const bad of [/HF_TOKEN/, /\bhf_[A-Za-z0-9]{20}/, /(echo|printf|cat)[^\n]*(TOKEN|SECRET|API_KEY)/i, /huggingface-cli login(?!  yourself)[^\n]*\n(?![^\n]*#)/]) {
    for (const line of text.split("\n")) if (bad.test(line) && !/^\s*#/.test(line) && !/never|Nothing here asked|yourself|type/.test(line)) assert.fail(`bootstrap.sh line matches ${bad}: ${line.slice(0, 80)}`);
  }
  assert.match(text, /nvidia-smi/); assert.match(text, /HF_HOME/); assert.match(text, /PIP_CACHE_DIR/); assert.match(text, /hf_transfer|HF_HUB_ENABLE_HF_TRANSFER/); assert.match(text, /22\.18|a>22/); assert.match(text, /--nightly/); assert.match(text, /session\.json/);
  for (const k of ["vllm", "torch", "cuda", "driver", "node", "kitSha"]) assert.match(text, new RegExp(`"${k}"`), `session.json has ${k}`);
  const disk = tmp("asp-bs-"), r = spawnSync("bash", [f, "--dry-run", "--disk", disk.replaceAll("\\", "/"), "--kit", join(disk, "none.tar.gz").replaceAll("\\", "/")], { encoding: "utf8", env: { ...process.env, POD_SKIP_GPU_CHECK: "1" } });
  assert.match(r.stdout, /== 1\. the GPU/); assert.match(r.stdout, /dry run/);
  assert.ok(!existsSync(join(disk, "asp-pod")), "a dry run creates nothing");
  const noGpu = spawnSync("bash", [f, "--dry-run", "--disk", disk.replaceAll("\\", "/")], { encoding: "utf8", env: { ...process.env, PATH: dirname(process.execPath) + (process.platform === "win32" ? ";" : ":") + "/usr/bin:/bin" } });
  if (!/nvidia-smi/.test(noGpu.stdout + noGpu.stderr)) return; // a machine that has nvidia-smi on that PATH
  assert.notEqual(noGpu.status, 0); assert.match(noGpu.stderr, /nvidia-smi is not on this machine/);
  rmSync(disk, { recursive: true, force: true });
});
