// Runs `asp society cohort` with the pile-up study's switches on, for the live experiments (evals/collision/README.md). It is the same command with the same flags: the study's switches are read from this command line
// and taken out, and everything else is handed on unchanged. Every run it makes, with a switch or without, gets a small study.json beside its trace saying which switches were on, so that runs can be grouped later.
//   --no-messages            nothing an agent writes reaches another agent: direct messages, forum posts, comments and votes, lesson cards, library entries and posted jobs are refused with a reason
//   --board-opens-after <n>  the job board is shut to each agent for its first n tool calls and opens from its call n+1 (the agent's age when it first sees the jobs)
//   --random-names           a refused offer is told two jobs drawn at random for that agent, in the same words, instead of the first two open jobs (the same two for every refused agent); --study-seed <n> repeats the draw
//   --shuffle-board          look_jobs shows the ten rows it would have shown (the same jobs, the same count of the rest) in a random order drawn for each call, instead of the same order for every agent; --study-seed <n> repeats the draws
//   --random-agenda          the agenda's two job lines (my_agenda) and the first invitation's job line name open jobs drawn at random for that call, in the same words, instead of the first ones in release order (the same for every agent); --study-seed <n> repeats the draws
//   --no-names               an offer refused as taken is told that another job on the board is free and that look_jobs shows it, and is told no job; not together with --random-names
//   --max-agents <n>        lets the run have up to n agents (the cohort command stops at 50 otherwise)
//   --reserve <n>            n extra agents are enrolled at the start and started one at a time, each the moment a running agent ends (for any reason), so that the cohort size stays running: the one-hour runs
//   --max-agent-tokens <n>   each agent's allowance of tokens, input and output together (200,000 unless set); the one-hour runs raise it so that no agent ends on it (the cohort command's own --max-turns raises the turn cap)
//   --interleave-models      with --models (a mix), the agents get the models in turn instead of in blocks, so that no model is tied to one kind of agent or one place in the start order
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
    else if (a === "--shuffle-board") hooks.shuffleBoard = true;
    else if (a === "--random-agenda") hooks.randomAgenda = true;
    else if (a === "--no-names") hooks.noNames = true;
    else if (a === "--interleave-models") hooks.interleaveModels = true;
    else if (a === "--max-agents" || a.startsWith("--max-agents=") || a === "--study-seed" || a.startsWith("--study-seed=")) {
      const name = a.startsWith("--max-agents") ? "--max-agents" : "--study-seed";
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i], n = Number(raw);
      // the draw seed takes any 31-bit whole number (the controls use 20261201 and up); the agent cap stays at 1000
      const top = name === "--study-seed" ? 2147483647 : 1000;
      if (!/^\d+$/.test(String(raw)) || n < 1 || n > top) throw new Error(`${name} is a whole number from 1 to ${top}`);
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
  if (hooks.noNames && hooks.randomNames) throw new Error("--no-names and --random-names cannot be used together: --no-names tells a refused agent no other job, --random-names tells it two jobs drawn at random. Use one of them.");
  return { hooks, rest };
}

/** The words that say which switches are on. */
export function describeSwitches(hooks) {
  const on = [];
  if (hooks.noMessages) on.push("messages off (nothing an agent writes reaches another agent)");
  if (hooks.boardOpensAfterCalls) on.push(`the job board opens to each agent after its first ${hooks.boardOpensAfterCalls} tool calls`);
  if (hooks.randomNames) on.push(`a refused offer is told two jobs drawn at random for that agent (draw seed ${hooks.studySeed ?? 1})`);
  if (hooks.shuffleBoard) on.push(`the ten jobs on the board are shown in a random order for each look (draw seed ${hooks.studySeed ?? 1})`);
  if (hooks.randomAgenda) on.push(`the agenda and the first invitation name open jobs drawn at random for each agent each time, not the first in the list (draw seed ${hooks.studySeed ?? 1})`);
  if (hooks.noNames) on.push("a refused offer is told that another job is free and that look_jobs shows it, and is told no job");
  if (hooks.maxAgents) on.push(`up to ${hooks.maxAgents} agents allowed`);
  if (hooks.maxAgentTokens) on.push(`each agent may use up to ${hooks.maxAgentTokens} tokens`);
  if (hooks.reserve) on.push(`${hooks.reserve} reserve agents start one at a time as running agents end`);
  if (hooks.interleaveModels) on.push("the models of the mix take turns, agent by agent, instead of coming in blocks");
  return on.length ? on.join("; ") : "none (the cohort command as it is)";
}

/** Runs the cohort command with the switches in `argv` on, restores them afterwards, and returns the command's exit code. */
export async function runLive(argv, io) {
  const { hooks, rest } = parseStudyArgs(argv);
  const before = { noMessages: studyHooks.noMessages, boardOpensAfterCalls: studyHooks.boardOpensAfterCalls, maxAgents: studyHooks.maxAgents, randomNames: studyHooks.randomNames, shuffleBoard: studyHooks.shuffleBoard, randomAgenda: studyHooks.randomAgenda, noNames: studyHooks.noNames, maxAgentTokens: studyHooks.maxAgentTokens, reserve: studyHooks.reserve, interleaveModels: studyHooks.interleaveModels };
  for (const k of Object.keys(before)) delete studyHooks[k];
  const { randomNames, shuffleBoard, randomAgenda, studySeed, ...engine } = hooks;
  Object.assign(studyHooks, engine);
  // each switch that draws has a generator of its own from the same seed, so that its draws are the same whether or not another is on
  if (randomNames) studyHooks.randomNames = { rng: mulberry32(studySeed ?? 1) };
  if (shuffleBoard) studyHooks.shuffleBoard = { rng: mulberry32(studySeed ?? 1) };
  if (randomAgenda) studyHooks.randomAgenda = { rng: mulberry32(studySeed ?? 1) };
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
