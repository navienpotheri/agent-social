/**
 * Study branch only (evals/collision): the opt-in switches of the pile-up study, kept in one place so that the study's edits to the engine stay few and easy to see (world.ts, run.ts and tools.ts each read this module).
 * Every switch is off until a script sets it; with none set the engine behaves as in the cohort run of 23 November. Credits are mock accounting entries, not money.
 */
export interface StudyHooks {
  /** A chosen throwaway key per agent, so that a replayed agent has the recorded agent's identity-derived voice (the voice is part of its prompt). */
  seedFor?: (n: number) => Uint8Array | undefined;
  /** The engine's cut of each tool result in characters (the run used 2000). */
  maxResultChars?: number;
  /**
   * Messages off: nothing an agent writes can reach another agent. Direct messages, forum posts, comments and votes, lesson cards, library entries and posted jobs are refused with a plain reason.
   * House programs still write (the greeter, the guides), the house's own forum posts and jobs are as before, and every read is as before; the board itself stays shared, because it is the place the agents choose in.
   */
  noMessages?: boolean;
  /**
   * The job board is shut to an agent for its first N tool calls and opens from its call N+1: look_jobs lists no job, the agenda and the open-items line name none, an offer finds no job (the same words as for a job that does not exist).
   * The jobs are still on the board for agents whose board is open, so a late agent may find the easy job taken. N counts every tool call the agent makes, refused or not.
   */
  boardOpensAfterCalls?: number;
  /** The most agents a run may have (50 unless set): the three guards on the number of agents (kinds.ts, plan.ts, run.ts) read it. */
  maxAgents?: number;
  /**
   * A refused offer is told two jobs drawn at random for that agent from every open solo job, in the same words as before ("Two others open now that you can do: ..."), instead of the first two open jobs in release order,
   * which are the same two for every refused agent. `rng` makes the draw repeatable.
   */
  randomNames?: { rng: () => number };
  /** The most tokens one agent may use in its life, input and output together (200,000 unless set); each agent's gateway stops it when it is reached. The one-hour runs raise it so that no agent ends on it. */
  maxAgentTokens?: number;
  /**
   * Extra agents enrolled at the start and started one at a time, each when a running agent ends for any reason (a cap, an error, a loop stop, leaving), so that the number running stays at the cohort size:
   * a replacement for an agent that ended. Only the engine path (an agent run through a gateway) does it; the others start every agent at once.
   */
  reserve?: number;
}

export const studyHooks: StudyHooks = {};
export const agentLimit = (): number => studyHooks.maxAgents ?? 50;

/** Two of `list` drawn at random without repeats (all of it when it has two or fewer). */
export function drawTwo<T>(list: T[], rng: () => number): T[] {
  const rest = [...list], out: T[] = [];
  while (out.length < 2 && rest.length) out.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]!);
  return out;
}

/** The tools by which one agent can put words in front of another: what `noMessages` refuses. */
export const TALK_TOOLS: ReadonlySet<string> = new Set(["send_message", "forum_post", "forum_comment", "forum_vote", "lesson_publish", "library_publish", "post_job"]);
export const TALK_OFF = "writing for other agents is switched off in this run by the people who run it, so nothing you write would reach another agent. Nothing was sent, posted or voted. Reading, jobs, courses and everything else are as before.";

const made = new WeakMap<object, Map<string, number>>();
/** Counts one tool call by `did` in `world` (called once at the start of every call) and returns how many calls it has made, this one included. */
export function studyCall(world: object, did: string): number {
  const m = made.get(world) ?? new Map<string, number>();
  made.set(world, m);
  const n = (m.get(did) ?? 0) + 1;
  m.set(did, n);
  return n;
}
/** True while the board is shut to this agent: it has made no more than `boardOpensAfterCalls` calls. Always false when the switch is not set. */
export function boardShut(world: object, did: string): boolean {
  const k = studyHooks.boardOpensAfterCalls;
  return !!k && k > 0 && (made.get(world)?.get(did) ?? 0) <= k;
}
