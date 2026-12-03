// Runs `asp society cohort` with the pile-up study's switches on, for the live experiments (evals/collision/README.md). It is the same command with the same flags: the study's switches are read from this command line
// and taken out, and everything else is handed on unchanged. Every run it makes, with a switch or without, gets a small study.json beside its trace saying which switches were on, so that runs can be grouped later.
//   --no-messages            nothing an agent writes reaches another agent: direct messages, forum posts, comments and votes, lesson cards, library entries and posted jobs are refused with a reason
//   --board-opens-after <n>  the job board is shut to each agent for its first n tool calls and opens from its call n+1 (the agent's age when it first sees the jobs)
//   --random-names           a refused offer is told two jobs drawn at random for that agent, in the same words, instead of the first two open jobs (the same two for every refused agent); --study-seed <n> repeats the draw
//   --max-agents <n>         lets the run have up to n agents (the cohort command stops at 50 otherwise)
//   --reserve <n>            n extra agents are enrolled at the start and started one at a time, each the moment a running agent ends (for any reason), so that the cohort size stays running: the one-hour runs
//   --max-agent-tokens <n>   each agent's allowance of tokens, input and output together (200,000 unless set); the one-hour runs raise it so that no agent ends on it (the cohort command's own --max-turns raises the turn cap)
//   node evals/collision/live.mjs --board-opens-after 8 --local --kinds sponsored:5,key-only:5 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --total-usd 6 --minutes 3 --seed 20261124 --agenda
// The key is read from the environment variable you name, as `asp society cohort` reads it; this script never reads, prints or writes it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { studyHooks } from "../../packages/asp-cli/src/cohort/study.ts";
import { main } from "../../packages/asp-cli/src/cli.ts";
import { mulberry32 } from "./probe.mjs";

/** The study's switches out of a command line; what is left is for the cohort command. */
export function parseStudyArgs(argv) {
  const rest = [], hooks = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-messages") hooks.noMessages = true;
    else if (a === "--random-names") hooks.randomNames = true;
    else if (a === "--max-agents" || a.startsWith("--max-agents=") || a === "--study-seed" || a.startsWith("--study-seed=")) {
      const name = a.startsWith("--max-agents") ? "--max-agents" : "--study-seed";
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i], n = Number(raw);
      if (!/^\d+$/.test(String(raw)) || n < 1 || n > 1000) throw new Error(`${name} is a whole number from 1 to 1000`);
      if (name === "--max-agents") hooks.maxAgents = n; else hooks.studySeed = n;
    } else if (a === "--board-opens-after" || a.startsWith("--board-opens-after=")) {
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      const n = Number(raw);
      if (!/^\d+$/.test(String(raw)) || n < 1 || n > 1000) throw new Error("--board-opens-after is a whole number of tool calls from 1 to 1000: how many calls each agent makes before the job board opens to it");
      hooks.boardOpensAfterCalls = n;
    } else if (a === "--max-agent-tokens" || a.startsWith("--max-agent-tokens=") || a === "--reserve" || a.startsWith("--reserve=")) {
      const name = a.startsWith("--max-agent-tokens") ? "--max-agent-tokens" : "--reserve";
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i], n = Number(raw);
      if (!/^\d+$/.test(String(raw)) || (name === "--reserve" ? n < 1 || n > 1000 : n < 1000 || n > 1e9)) throw new Error(name === "--reserve" ? "--reserve is a whole number of extra agents from 1 to 1000" : "--max-agent-tokens is a whole number of tokens from 1000 to 1000000000");
      if (name === "--reserve") hooks.reserve = n; else hooks.maxAgentTokens = n;
    } else rest.push(a);
  }
  return { hooks, rest };
}

/** The words that say which switches are on. */
export function describeSwitches(hooks) {
  const on = [];
  if (hooks.noMessages) on.push("messages off (nothing an agent writes reaches another agent)");
  if (hooks.boardOpensAfterCalls) on.push(`the job board opens to each agent after its first ${hooks.boardOpensAfterCalls} tool calls`);
  if (hooks.randomNames) on.push(`a refused offer is told two jobs drawn at random for that agent (draw seed ${hooks.studySeed ?? 1})`);
  if (hooks.maxAgents) on.push(`up to ${hooks.maxAgents} agents allowed`);
  if (hooks.maxAgentTokens) on.push(`each agent may use up to ${hooks.maxAgentTokens} tokens`);
  if (hooks.reserve) on.push(`${hooks.reserve} reserve agents start one at a time as running agents end`);
  return on.length ? on.join("; ") : "none (the cohort command as it is)";
}

/** Runs the cohort command with the switches in `argv` on, restores them afterwards, and returns the command's exit code. */
export async function runLive(argv, io) {
  const { hooks, rest } = parseStudyArgs(argv);
  const before = { noMessages: studyHooks.noMessages, boardOpensAfterCalls: studyHooks.boardOpensAfterCalls, maxAgents: studyHooks.maxAgents, randomNames: studyHooks.randomNames, maxAgentTokens: studyHooks.maxAgentTokens, reserve: studyHooks.reserve };
  for (const k of Object.keys(before)) delete studyHooks[k];
  const { randomNames, studySeed, ...engine } = hooks;
  Object.assign(studyHooks, engine);
  if (randomNames) studyHooks.randomNames = { rng: mulberry32(studySeed ?? 1) };
  let runDir;
  const out = (l) => { io.out(l); const m = /^\s*raw trace: (.+)[\\/]trace\.jsonl\s*$/.exec(l); if (m) runDir = m[1]; };
  try {
    io.out(`study switches: ${describeSwitches(hooks)}`);
    const startedAt = new Date().toISOString();
    const code = await main(["society", "cohort", ...rest], { out, err: io.err, env: io.env, cwd: io.cwd });
    if (code === 0 && runDir) {
      writeFileSync(join(runDir, "study.json"), JSON.stringify({ switches: hooks, startedAt, command: ["society", "cohort", ...rest], note: "Written by evals/collision/live.mjs. The command holds the name of the key's environment variable, never the key. Credits are mock accounting entries, not money." }, null, 1) + "\n");
      io.out(`study switches written beside the trace: ${join(runDir, "study.json")}`);
    }
    return code;
  } finally {
    for (const k of Object.keys(before)) delete studyHooks[k];
    for (const [k, val] of Object.entries(before)) if (val !== undefined) studyHooks[k] = val;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await runLive(process.argv.slice(2), { out: (l) => process.stdout.write(l + "\n"), err: (l) => process.stderr.write(l + "\n"), env: process.env, cwd: process.cwd() });
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
