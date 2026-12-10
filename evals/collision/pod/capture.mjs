// The capture phase of the pod session: after a model's live runs, its server is stopped and the prompts its agents really saw (the `--record-prompts` files,
// <run>/agents/<id>/turns.jsonl of a cohort run) are replayed through the same weights loaded in plain Python, with evals/activations/capture.py. That stores the model's internal state
// at the moment it decided and the exact probability of each possible choice (see evals/activations/POD.md; the options per family are those of evals/activations/pod_run.sh).
// UNTESTED ON A REAL GPU, like the tool itself. Nothing here reads or writes a key or token. These are pure helpers: session.mjs runs the commands.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Prompts replayed per model unless the schedule's entry says "capturePrompts": about 10 minutes of capture on a 20B model (a guess; the first real capture measures it). */
export const CAPTURE_PROMPTS = 150;

/** Which set of capture options a serving label needs (POD.md section 5). Anything not named here is a plain decoder; a dense Qwen 27B takes the plain set (the router file is only for the MoE variant). */
export function captureFamily(label) {
  if (/^gpt-oss/.test(label)) return "gpt-oss";
  if (/^nemotron/.test(label)) return "nemotron";
  if (/^inkling/.test(label)) return "inkling";
  return "decoder";
}

const FAMILIES = {
  decoder: { layers: "every:4", kinds: "resid_post,attn_out,mlp_out,attn_pattern", extras: [] },
  "gpt-oss": { layers: "every:2", kinds: "resid_post,attn_out,mlp_out,attn_pattern,router", extras: ["--attn-implementation", "eager", "--max-tokens", "8000"] },
  nemotron: { layers: "every:4", kinds: "resid_post,mixer_out,attn_pattern,router", extras: [] },
  inkling: { layers: "every:4", kinds: "resid_post,router", extras: ["--trust-remote-code"] },
};

/**
 * The arguments after `python` for one capture call. `smoke` is the 3-prompt check of POD.md step 4 (few layers, one kind, the exact-choice check against the model's own forward pass);
 * the full call replays `maxPrompts` prompts, saves the last prompt token and the decision (both are the final token in this tool), and can be restarted with the same command (`--resume`).
 */
export function captureArgs(label, { model, requests, out, maxPrompts = CAPTURE_PROMPTS, smoke = false }) {
  const f = FAMILIES[captureFamily(label)];
  const base = ["-m", "evals.activations.capture", "--model", model, "--requests", requests, "--out", out, "--model-dtype", "bfloat16"];
  if (smoke) return [...base, "--max-prompts", "3", "--layers", "every:8", "--kinds", "resid_post", "--choices", "on", "--verify-choices", "3", ...f.extras];
  return [...base, "--max-prompts", String(maxPrompts), "--layers", f.layers, "--kinds", f.kinds, "--positions", "last,decision", "--dtype", "float16", "--choices", "auto", "--resume", "--drop-partials", ...f.extras];
}

/** The first 10-agent run of a label (results/live/<label>/asp-home/cohort/cohort-...) that holds recorded prompts, or undefined. */
export function requestFolder(resultsDir, label) {
  const base = join(resultsDir, "live", label, "asp-home", "cohort");
  if (!existsSync(base)) return undefined;
  for (const run of readdirSync(base).filter((d) => d.startsWith("cohort-")).sort()) {
    const agents = join(base, run, "agents");
    if (existsSync(agents) && readdirSync(agents).some((id) => existsSync(join(agents, id, "turns.jsonl")))) return join(base, run);
  }
  return undefined;
}

/** The largest `verify_max_abs_logprob_diff` in a smoke test's choices.jsonl text (POD.md step 4: under about 0.25 in bf16), or undefined when no line carries one. */
export function maxVerifyDiff(text) {
  let max;
  for (const line of String(text).split("\n")) {
    if (!line.trim()) continue;
    let j; try { j = JSON.parse(line); } catch { continue; }
    const v = j?.verify_max_abs_logprob_diff;
    if (typeof v === "number" && Number.isFinite(v) && (max === undefined || v > max)) max = v;
  }
  return max;
}
export const VERIFY_WARN = 0.25;

/** The rows of `nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits` as [{ used, total }] in MiB; lines that are not two numbers are ignored. */
export function parseGpuMemory(text) {
  const rows = [];
  for (const line of String(text).split("\n")) {
    const [used, total] = line.split(",").map((x) => Number(x.trim()));
    if (line.includes(",") && Number.isFinite(used) && Number.isFinite(total) && total > 0) rows.push({ used, total });
  }
  return rows;
}

/**
 * Waits until every GPU is nearly empty: a vLLM server that was just stopped gives its memory back a few seconds later, and the capture tool needs it. `read()` gives [{ used, total }] in MiB, or undefined when
 * nvidia-smi cannot be read (then there is nothing to wait for). It never throws and never fails the phase: a card that stays full gives `freed: false` and the caller prints the warning.
 */
export async function waitForGpuFree({ read, sleep, now = Date.now, timeoutS = 90, pollS = 3, emptyMiB = 2048, fraction = 0.03 }) {
  const t0 = now(), waited = () => (now() - t0) / 1000;
  for (;;) {
    let rows; try { rows = await read(); } catch { rows = undefined; }
    if (!rows?.length) return { freed: true, unknown: true, waitedS: waited() };
    const usedMiB = Math.max(...rows.map((r) => r.used));
    if (rows.every((r) => r.used <= Math.max(emptyMiB, fraction * r.total))) return { freed: true, usedMiB, waitedS: waited() };
    if (waited() >= timeoutS) return { freed: false, usedMiB, waitedS: waited() };
    await sleep(pollS * 1000);
  }
}
