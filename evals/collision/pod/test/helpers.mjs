// Helpers for the pod kit's tests: a temporary pod folder, a free port, the stand-in vllm, and a bystander process that no kit command may touch.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const here = dirname(fileURLToPath(import.meta.url));
export const FAKE_VLLM = join(here, "fake-vllm.mjs");

/** Points the kit at a fresh temporary folder and the stand-in vllm. Returns the folders and an `argv()` that reads what the stand-in was started with. */
export function sandbox(extraEnv = {}) {
  const root = mkdtempSync(join(tmpdir(), "asp-pod-test-"));
  const e = { POD_LOGS: join(root, "logs"), POD_RESULTS: join(root, "results"), POD_WORK: join(root, "work"), POD_VLLM_BIN: FAKE_VLLM, FAKE_VLLM_ARGV_LOG: join(root, "argv.jsonl"), POD_NVIDIA_SMI: "none", ...extraEnv };
  for (const k of ["FAKE_VLLM_BAD_PARSERS", "FAKE_VLLM_UNKNOWN_PARSERS", "FAKE_VLLM_EXIT_EARLY", "FAKE_VLLM_OOM_UNLESS", "FAKE_VLLM_START_DELAY_MS", "FAKE_VLLM_REPLY_MS"]) delete process.env[k];
  Object.assign(process.env, e);
  return { root, ...e, argv: () => (existsSync(e.FAKE_VLLM_ARGV_LOG) ? readFileSync(e.FAKE_VLLM_ARGV_LOG, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []) };
}
export function freePort() {
  return new Promise((ok, no) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); s.on("error", no); });
}
/** A process that is not the kit's: it just sleeps. The tests check it is alive after every kit command. */
export function bystander() {
  const c = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
  return { pid: c.pid, alive: () => { try { process.kill(c.pid, 0); return true; } catch { return false; } }, end: () => { try { c.kill(); } catch { /* gone */ } } };
}
export const waitFor = async (fn, ms = 10_000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };
