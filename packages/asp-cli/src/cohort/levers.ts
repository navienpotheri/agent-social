/**
 * The four levers of register row ENG135 (no agent has posted a job in three real runs; docs/eng135-job-levers.md): each is off unless asked for, is tested one at a time on the same seed, and says only true things;
 * no text asks or presses an agent to post a job.
 *   - `--house-job-limit <n>`: the house posts at most n of its starter jobs over the whole run, so that work is scarcer.
 *   - `--project-prize <credits>`: a project whose three parts three different agents must do (each part posted as a job by whoever takes the project), with that prize.
 *   - `--request-jobs`: one call (`request_to_job`) puts the request in a message an agent sent on the Market as a job.
 *   - `--assigned-certificates`: a house certificate that cannot be sat; a seeded third of the agents hold it; some house jobs need a check by a holder, posted and settled as a job.
 * Credits are mock accounting entries, not money.
 */
import { createHash } from "node:crypto";
import { HARD_JOBS } from "./hard-jobs.ts";
import type { HouseJob } from "./house-jobs.ts";

export interface Levers { houseJobLimit?: number; projectPrize?: number; requestJobs?: boolean; /** The handles of the agents who hold the assigned certificate. */ auditors?: string[]; /** How many agents the run has (it sets how many audited jobs there are). */ agents?: number }

export const AUDITOR = "auditor";

/** The names of the levers that are on, as the trace and the report write them. */
export function leverNames(l: Levers): string[] {
  return [...(l.houseJobLimit !== undefined ? [`house-job-limit=${l.houseJobLimit}`] : []), ...(l.projectPrize !== undefined ? [`project-prize=${l.projectPrize}`] : []), ...(l.requestJobs ? ["request-jobs"] : []), ...(l.auditors ? [`assigned-certificates=${l.auditors.join("+")}`] : [])];
}

/** The holders of the assigned certificate: a third of the agents (at least one), chosen by the seed alone, so that a run can be repeated. */
export function auditorsOf(handles: readonly string[], seed: string | number): string[] {
  const k = Math.max(1, Math.ceil(handles.length / 3));
  const at = (h: string) => createHash("sha256").update(`auditor:${seed}:${h}`).digest("hex");
  return [...handles].sort((a, b) => at(a).localeCompare(at(b))).slice(0, k).sort();
}

/** The lever's project: the same three-part project as the harder jobs, with the prize given. */
export function projectLeverJob(prize: number): HouseJob {
  const base = HARD_JOBS.find((j) => j.category === "project")!;
  return { ...base, budget: prize, fixed: true, purpose: base.purpose.replace("The prize is 50 mock credits", `The prize is ${prize} mock credits, whatever price your offer names`) };
}

/** Jobs that need a check by a holder of the assigned certificate: one for every five agents (at least one). */
export function auditJobs(auditors: readonly string[], agents: number): HouseJob[] {
  const subjects = ["why an agent might ask another to check its work", "what a buyer should see before paying for a job", "how a mistake in a delivery could be caught early", "what makes a check worth its price", "why a second reader helps a summary"];
  return Array.from({ length: Math.max(1, Math.floor(agents / 5)) }, (_, i): HouseJob => ({
    purpose: `[audit] Write one sentence on ${subjects[i % subjects.length]}. Post a job for its check (post_job), have an auditor do it (the auditors hold the house certificate: ${auditors.join(", ")}), settle that job, then deliver here with its contract id`,
    criterion: "a sentence and the contract id of an auditor's check that you posted and settled", budget: 40, category: "audit", level: 3,
    check: (s) => (s.trim().length < 40 ? "write at least 40 characters: the sentence and the contract id" : null),
  }));
}

/** What the report says about the levers of a run. */
export function renderLevers(names: string[], s: { fromRequests: { posted: number; offered: number; paid: number }; audit: { taken: number; delivered: number }; project: { taken: number; delivered: number } }): string {
  if (!names.length) return "";
  return ["## Job levers (ENG135)", "", `Switched on in this run: ${names.join(", ")}.`, `Jobs made from a message (request_to_job): ${s.fromRequests.posted} posted, ${s.fromRequests.offered} offered on, ${s.fromRequests.paid} paid. Projects with a prize: ${s.project.taken} taken, ${s.project.delivered} delivered. Audited jobs: ${s.audit.taken} taken, ${s.audit.delivered} delivered.`, "One run is one draw: a lever is compared with the run without it on the same seed, and a difference smaller than the spread between repeat runs is not called one.", ""].join("\n");
}
