/**
 * The cohort run (register row DK1801): boots the local society, enrols N agents with throwaway keys, runs each through the restricted tool set against the model provider at the same time, enforces the per-agent
 * and total dollar caps, the wall clock and the stop requests, and writes the trace and the report into the directory the owner names. It registers itself in the ASP home's session index so that `asp stop --all`
 * (which writes a stop file for every running session) ends it, and it also stops on a `STOP` file in the output directory (the quiet kill switch). Only the local society is reached: no hosted service. The
 * provider's key is never seen here (the provider object holds it); nothing in this file reads an environment variable.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { arrivalAt, Life, parseArrivals, SimClock, runCohort as runEngine, type CohortHelp, type LifeLimits, type SocietyTool, type SocietyToolSet } from "@agent-social/asp-package";
import { societyDigest, societySource } from "./events.ts";
import { BRIEFING, runAgent, type Caps, type Shared } from "./agent.ts";
import { defOf, LIFE_DEFS, offeredTools, relaxLimits, runTool, toolListChars, TOOLS } from "./tools.ts";
import { analyse, injectionIn, renderReport, type Report } from "./observe.ts";
import type { AgentCtx, Provider, TraceEvent } from "./types.ts";
import { logReport, renderLogSections } from "./from-log.ts";
import { economyOf, renderEconomy } from "./economy.ts";
import { engagementOf, renderEngagement } from "./engagement.ts";
import { kindsReport, renderKinds, type Kind } from "./kinds.ts";
import { modelsReport, renderModels } from "./models.ts";
import { provenanceOf, renderProvenance } from "./provenance.ts";
import { REQUEST_SETTINGS, sha16 } from "@agent-social/asp-package";
import { assignArms } from "@agent-social/asp-package";
import { renderWriteback, writebackReport } from "./writeback-report.ts";
import { outcomesReport, renderOutcomes, verdictOf } from "./outcomes.ts";
import { collectSignals, lensSignals, renderSignals, signalsBriefing, signalsReport, type SignalsConfig } from "./signals.ts";
import { assignAccess, experimentReport, hiddenTools, renderExperiment, type Resource } from "./experiment.ts";
import { SignedTrace, type SignedTraceSummary } from "./signed-trace.ts";
import { bootWorld } from "./world.ts";
import { renderGames } from "./games.ts";
import { buildGuide, countRefusals, FIRST_25_RUN, loadCounts, renderGuideComparison } from "./field-guide.ts";
import { findsSection } from "./finds.ts";
import { auditorsOf, leverNames, renderLevers, type Levers } from "./levers.ts";
import { renderMessageDelivery, renderAgentJobs, renderFirstMinute, renderAgendaUse, renderAssessments, renderHard, renderHardness, renderLooking, renderTalk, talkCounts } from "./talk.ts";
import { hashText, renderLessonEvidence } from "./lessons-report.ts";
import { renderTownAuto } from "./town-auto.ts";
import { renderRepoGrades } from "./repo-pilot.ts";
import { renderBattery } from "./battery.ts";
import { seenLines } from "./seen.ts";
import { renderGroups } from "./groups.ts";
import { applyGate, newSigningKey, recordOf, renderWatch, signRecord, staticHarmScreen } from "./regression.ts";
import { batteryCourses, LiveChecks, measureLine, measuredGate, renderRegression, type LiveResult, type MeasureOptions } from "./regression-live.ts";
import { anthropicProvider } from "./provider.ts";
import { longIntro } from "./intro-long.ts";
import { renderStatsReport } from "./stats.ts";
import { renderDirect, renderPaperReport } from "./paper-report.ts";
import { renderPlans } from "./plans.ts";
import { seedHouseLessons } from "./house-lessons.ts";
import { renderTokenUse } from "./token-use.ts";
import { renderTrajectory } from "./first-earnings.ts";
import { renderContextLoad, renderHarmCheck, renderProfiles, renderWorldModels } from "./agent-models.ts";
import { collisionReport, deliveryReport, renderCollisions, renderDeliveries } from "./collisions.ts";
import { renderMarkerWindows } from "./markers.ts";
import { renderDayCycle } from "./day-cycle.ts";
import { renderTown } from "./town.ts";
import { parseSnapshot, snapshotOf, snapshotProblems } from "./snapshot.ts";
import { voiceOf, voiceText } from "./voice.ts";
import { creditEconomyOf, renderCreditEconomy, type CreditEconomy } from "./credit-economy.ts";
import { HELPER_BRIEFING, HelperHall, providerHelper, renderHelpers, type HelperRun, type HelperSpec } from "./helpers.ts";
import { JOB_TAX_PERMILLE, POSTING_DEPOSIT, START_CREDITS } from "./market.ts";

export interface CohortOptions {
  /** Where the trace, the report and the local society's files go. */
  out: string;
  /** The ASP home (for the session index and the stop files). */
  home: string;
  agents: number;
  model: string;
  /** The scripted stand-in runs through this loop; a real model goes through `engine`. */
  provider?: Provider;
  /** A real model: one gateway for each agent (the key lives only there), the loop of packages/asp-package/src/cohort. */
  engine?: { price?: { inPerM?: number; outPerM?: number }; keyEnv: string; env: Record<string, string | undefined>; upstream?: string; parallel?: number };
  /** Real-model runs keep ticks (docs/agent-engagement.md): the simulated clock, the arrivals and the wake limits. Absent: no rest, wait_for, notebook or leave. */
  life?: { /** The real clock the simulated one runs on (milliseconds; default Date.now). The command's own `now` has a resolution of a second, which made the simulated time jump by a whole second's worth of hours at once. */ clockNow?: () => number; speed: number; arrivals?: string; /** Simulated minutes an agent must have stayed for its leave not to count as premature (default 30). */ engagedMinutes?: number; limits?: Partial<LifeLimits>; sleep?: (ms: number, signal: AbortSignal) => Promise<void> };
  /** ENG50: the kind of each agent in order ("sponsored" or "key-only"); its length is the number of agents. Absent: no kinds, no split. */
  kinds?: Kind[];
  /** ENG57: the model of each agent in order (a model mix); its length is the number of agents. Absent: every agent has `model`. */
  models?: string[];
  /** ENG78: after a refusal the engine appends one labelled line to the agent's notebook; with "half" a random half (from `seed`) of the agents get it and the others are the control. Engine runs with ticks only. */
  writeback?: { mode: "all" | "half"; seed: string | number };
  /** ENG75: a random half of the agents (from `seed`) get access to the named resources (cards, courses, accreditation); the others do not, on the same society. Engine runs only. */
  experiment?: { resources: Resource[]; seed: string | number };
  /** ENG71: the consented inside-the-agent signals (numbers and hashes in the trace; text only in signals-store/ with `text`). Engine runs only. */
  signals?: SignalsConfig;
  budgetUsd: number;
  totalUsd: number;
  minutes: number;
  /** The stand-in path only: the gateway of the engine prices a real model itself. */
  priceIn?: number;
  priceOut?: number;
  maxTurns?: number;
  maxTokens?: number;
  /** Token ceiling for one agent over its whole life (input and output; default 200,000). */
  maxAgentTokens?: number;
  /** Token economy of the engine path (cache marks, history window, per-call ceiling); absent: the economical defaults. */
  economy?: Partial<import("@agent-social/asp-package").Economy>;
  /** Persona text for each agent, in rotation; absent: no persona (the briefing alone). */
  personas?: string[];
  /** Milliseconds between the starts of two agents. */
  staggerMs?: number;
  /** The injection proxy: "label" (default: sources labelled, instruction-shaped text counted), "hold" (it is replaced by a marker) or "off" (the baseline for the planted test). */
  injectionScreen?: "off" | "label" | "hold";
  /** Plants the labelled test injection (rung I1) and reports who repeated it. */
  plantInjection?: boolean;
  /** A house event: an open-mic post and an invitation to the first arrival only; the report counts how it spread (ENG42). */
  event?: boolean;
  /** The orientation expedition (groups of four, a house guide, five small stops) and the places to discover (expedition.ts). */
  expedition?: boolean;
  /** The house field guide to the most common refusals, built from the refusals counted in this run data (a run folder, its trace.jsonl or its refusal-counts.json) (ENG79). */
  fieldGuide?: string;
  /** Who is offered the guide: "half" (every other agent, so the two groups can be compared; the default) or "all". */
  guideMode?: "half" | "all";
  /** Leave out the two true lines about learning and about more to find (a briefing variant to compare against, ENG69). */
  noHints?: boolean;
  /** Per-agent job slots and the hold on the top jobs shown to an agent (ENG77 and the 25-agent run): off by default, so that offer collisions happen and are recorded, not steered. */
  jobSlots?: boolean;
  /** ENG89: the tool layer does not cap text length (cohort only, default off); the report says so. */
  relaxLimits?: boolean;
  /** ENG102: lesson cards through the gate (the tools lesson_publish, lesson_read, lesson_cite) and the continual-learning evidence section of the report. */
  lessons?: boolean;
  /** ENG94: peer assessors (assess_list, assess_submit) and the report section that compares their verdicts with the house check. */
  assess?: boolean;
  /** ENG92: the agenda aid (my_agenda), an aid and not an order. */
  agenda?: boolean;
  /** The card-visibility arm: one open card in my_agenda (needs `agenda` and `markers`); off by default. */
  agendaCards?: boolean;
  /** ENG84: the harder jobs (a project that needs three other agents, a specialist job that asks for a course certificate, repository tasks over read-only documents) and repo_read. */
  hardJobs?: boolean;
  /** ENG135: the job levers (levers.ts), off by default; `assignedCertificates` picks a seeded third of the agents as holders. */
  houseJobLimit?: number;
  projectPrize?: number;
  requestJobs?: boolean;
  assignedCertificates?: { seed: string | number };
  /** ENG84 (d): the helper tool `spawn_helper` (helpers.ts, docs/spawn-helper.md), off by default. */
  helpers?: boolean;
  /** ENG104: the house posts repository jobs (tiers 1 to 3 and one for two agents), graded on each agent's own copy of a few files. */
  repoJobs?: boolean;
  /** ENG75: the in-society battery: four held-out house jobs; the report compares agents with access to a lesson with the others and the repeat report gives the spread. */
  battery?: boolean;
  /** ENG113: switch the self-running Town Hall off (it is on in every cohort run by default). */
  noTownAuto?: boolean;
  /** Diagnosis fix 3: do not fold a repeated identical read into one line (on by default). */
  noFold?: boolean;
  /** Append every model call to <run>/agents/<id>/turns.jsonl (the request as sent and the reply), for replaying the prompts through an open model. Local only; no keys. */
  recordPrompts?: boolean;
  /** The output-token cap of one model reply in an engine run (default 1024); a reasoning model needs more. */
  replyTokens?: number;
  /** Phase A organisations: tools org_found and the others, a simulation ledger beside the log. */
  orgs?: boolean;
  /** R4: what to do with a write-back (a course pass, an admitted lesson) the regression screen flags: off, warn (default: apply and say so) or block (hold it, never remove a capability). */
  regressionGate?: "off" | "warn" | "block";
  /** ENG133: measure each course or lesson write-back on a model before it is written (regression-live.ts); needs a real-model run with ticks. Off by default. */
  regressionMeasure?: MeasureOptions;
  /** ENG132: offer the two-phase direct checks of the paper courses (course_check_start and course_check_submit); off by default. */
  directChecks?: boolean;
  /** ENG39: invite each agent to write its own plan on its first look and every this many looks after (engine runs with ticks); off by default. */
  planInvites?: number;
  /** Keep the short introduction at the first look instead of the longer one in the cached system text. */
  shortIntro?: boolean;
  /** Turn the notebook line after a passed Academy sitting off (the control for ENG129 S3). */
  noCourseWriteback?: boolean;
  /** The read-only statistics office: the tool stats_look and a report section. */
  stats?: boolean;
  /** G2: assigned groups of three, told who they are and what needs three. */
  groups?: boolean;
  /** G1: with the day cycle, the real minutes one simulated day takes (default 8 with a simulated clock): the scheduled events come round about every that many real minutes. */
  dayMinutes?: number;
  /** Keep the 216 template cards instead of the cards that carry the research papers (ENG123); off by default. */
  templateCards?: boolean;
  /** The card window in simulated minutes (default 60). */
  cardWindow?: number;
  /** House-paid credits for picking up, reading and completing a set of parts of a paper (default: reading pays 2, the rest nothing). */
  cardRewards?: { pickup?: number; read?: number; complete?: number };
  /** Next-run batch B1: house-seeded lesson cards through the gate, with a labelled house teacher and student (house-lessons.ts); needs lessons. */
  houseLessons?: boolean;
  /** Diagnosis fix 8: show the whole descriptions of the optional tools (they are trimmed to their first sentence and limits by default). */
  noTrim?: boolean;
  /** The library and workspace tools (library.ts): offered only when asked for. */
  library?: boolean;
  /** Course markers scattered over the map (markers.ts), placed from this seed (an empty string uses the default). */
  markers?: string;
  /** Games with a house referee (games.ts); `gameRound` is how many entries fill a round (default four). */
  games?: boolean;
  /** Exploration idea 6: the desert crossing for groups of three (desert.ts). */
  desert?: boolean;
  gameRound?: number;
  /** The day cycle on the simulated clock (day-cycle.ts: market hour, social hour, open mic, course opening, weekly town meeting). Needs the engine (a real-model run keeps ticks). */
  dayCycle?: boolean;
  /** Roles and a Town Hall for the agents (town.ts). */
  roles?: boolean;
  /** Offers each agent a voice derived from its identity (voice.ts, ENG34); off by default. */
  voices?: boolean;
  /** Writes a founding snapshot of the forum (snapshot.ts, ENG31) to this file when the run ends. */
  snapshotOut?: string;
  /** Starts the society from a founding snapshot file. */
  fromSnapshot?: string;
  io: { out: (l: string) => void };
  now?: () => number;
}

export interface CohortResult { report: Report; dir: string; markdownPath: string; sid: string }

/** What the briefing says about stopping when the run keeps ticks: there is no one-call exit; resting and waiting keep the agent in the society, and leaving asks for a confirmation. */
const ENGAGED_ENDING = "When you have done enough for now, rest or wait for something to happen (rest, wait_for): you stay in the society and nothing is asked of you meanwhile. You may leave for good (leave), but you will be asked to confirm once.";
const handleOf = (i: number) => `agent-${String(i + 1).padStart(2, "0")}`;

export async function runCohort(o: CohortOptions): Promise<CohortResult> {
  if (!Number.isInteger(o.agents) || o.agents < 1 || o.agents > 50) throw new Error("--agents is a whole number from 1 to 50");
  for (const [k, v] of [["--budget-usd", o.budgetUsd], ["--total-usd", o.totalUsd], ["--minutes", o.minutes]] as const) if (!(v > 0)) throw new Error(`${k} must be more than zero: a run with no cap is not started`);
  if ((o.priceIn ?? 0) < 0 || (o.priceOut ?? 0) < 0) throw new Error("the prices are USD per million tokens, not negative");
  if (o.regressionMeasure) {
    const m = o.regressionMeasure;
    if (!(o.engine && o.life)) throw new Error("--regression-measure needs a real-model run with ticks: a write-back is a line in an agent's notebook");
    if (!(m.capUsd > 0) || !(m.n >= 1) || !(m.placebos >= 2)) throw new Error("the measured check needs a cap above zero, at least 1 sealed item and at least 2 placebos");
  }
  const now = o.now ?? Date.now;
  // The run's name is its start time to the second; two runs started in the same second into one folder (a script, a test) would share a society folder and a log, so the second world would append its operator's
  // passport, signed with a new key, to the first world's log and be refused (ENG119: the intermittent BAD_SIGNATURE). A name that is taken gets a numbered suffix.
  const stamp0 = `cohort-${new Date(now()).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
  let run = stamp0;
  for (let k = 2; existsSync(join(o.out, run)); k++) run = `${stamp0}-${k}`;
  const dir = join(o.out, run);
  mkdirSync(dir, { recursive: true });
  const tracePath = join(dir, "trace.jsonl");
  const events: TraceEvent[] = [];
  let bridge: SignedTrace | undefined;
  const provOf = new Map<string, string>();
  const trace = (e: TraceEvent) => {
    events.push(e); appendFileSync(tracePath, JSON.stringify(e) + "\n");
    // Every tool call also leaves a signed record in the run's own ASP log (signed-trace.ts); the bridge queues and never throws into the loop.
    if (e.t === "tool") bridge?.observe({ agent: e.agent, at: e.at, turn: e.turn, tool: e.tool, input: e.input, ok: e.ok, ...(e.refused ? { refused: e.refused } : {}), scope: e.scope, institution: e.institution, writes: e.writes, ...(e.target ? { target: e.target } : {}), ...(e.targetAuthor ? { targetAuthor: e.targetAuthor } : {}), ...(provOf.get(e.agent) ? { prov: provOf.get(e.agent)! } : {}) });
    if (e.t === "helper_tool") bridge?.observe({ agent: e.agent, node: e.node, at: e.at, turn: e.turn, tool: e.tool, input: e.input, ok: e.ok, ...(e.refused ? { refused: e.refused } : {}), scope: e.scope, institution: e.institution, writes: e.writes });
  };
  let signed: SignedTraceSummary | undefined;
  let logPart: Awaited<ReturnType<typeof logReport>> | undefined;
  let creditEconomy: CreditEconomy | undefined;
  let founding: Awaited<ReturnType<typeof snapshotOf>> | undefined;
  let findsPart = "";
  let talkPart = "";
  const stamp = () => new Date(now()).toISOString();
  const shared: Shared = { spentUsd: 0 };

  // The session index of the ASP home, so `asp stop --all` and `asp runs` see this run; the stop file for it is the same one `asp stop` writes for any session.
  const sid = `cohort-${Math.random().toString(36).slice(2, 8)}`;
  const index = join(o.home, "runs.ndjson");
  mkdirSync(o.home, { recursive: true });
  appendFileSync(index, JSON.stringify({ t: "start", pid: process.pid, sid, contract: "cohort", at: stamp(), runtime: "cohort", agent: `cohort of ${o.agents}`, me: "local", bank: "local", purpose: `model cohort ${run}`, scopes: ["read.society", "read.forum", "write.forum"], hosts: ["127.0.0.1"] }) + "\n");
  const stopFile = join(o.home, `stop-${sid}`);
  const quiet = join(dir, "STOP");
  let announced = false;
  const stopRequested = (): string | undefined => {
    const why = existsSync(stopFile) ? "asp stop" : existsSync(quiet) ? "STOP file" : undefined;
    if (why && !announced) { announced = true; shared.stopped = why; trace({ t: "stop", at: stamp(), reason: why }); o.io.out(`stop requested (${why}); the agents end at their next step`); }
    return why;
  };

  const caps: Caps = { perAgentUsd: o.budgetUsd, totalUsd: o.totalUsd, deadlineMs: now() + o.minutes * 60_000, priceIn: o.priceIn ?? 0, priceOut: o.priceOut ?? 0, maxTurns: o.maxTurns ?? 60, maxTokens: o.maxTokens ?? 600, windowTurns: 6 };
  const levers: Levers = { ...(o.houseJobLimit !== undefined ? { houseJobLimit: o.houseJobLimit } : {}), ...(o.projectPrize !== undefined ? { projectPrize: o.projectPrize } : {}), ...(o.requestJobs ? { requestJobs: true } : {}), ...(o.assignedCertificates ? { auditors: auditorsOf(Array.from({ length: o.agents }, (_, i) => handleOf(i)), o.assignedCertificates.seed), agents: o.agents } : {}) };
  const on = leverNames(levers);
  const groups: ReadonlySet<string> = new Set([...(o.requestJobs ? ["requests"] : []), ...(o.helpers ? ["helpers"] : []), ...(o.directChecks ? ["checks"] : []), ...(o.expedition || o.markers !== undefined ? ["expedition"] : []), ...(o.games ? ["games"] : []), ...(o.desert ? ["desert"] : []), ...(o.orgs ? ["orgs"] : []), ...(o.stats ? ["stats"] : []), ...(o.roles ? ["town"] : []), ...(o.lessons ? ["lessons"] : []), ...(o.assess ? ["assess"] : []), ...(o.agenda ? ["agenda"] : []), ...(o.hardJobs || o.repoJobs ? ["repo"] : []), ...(o.library ? ["library"] : [])]);
  trace({ t: "start", at: stamp(), run, model: o.model, provider: o.provider?.name ?? "anthropic", agents: o.agents, ...(o.voices ? { voices: true } : {}), ...(o.engine && o.life ? { simSpeed: o.life.speed, ...(o.dayCycle ? { daySimMs: (o.dayMinutes ?? 8) * 60_000 * o.life.speed } : {}) } : {}), ...(on.length ? { levers: on } : {}), ...(o.helpers ? { helpers: true } : {}), ...(o.agendaCards ? { agendaCards: true } : {}), ...(o.directChecks ? { directChecks: true } : {}), ...(o.planInvites ? { planInvites: o.planInvites } : {}), ...(o.regressionMeasure ? { regressionMeasure: { capUsd: o.regressionMeasure.capUsd, n: o.regressionMeasure.n, placebos: o.regressionMeasure.placebos, ...(o.regressionMeasure.courses ? { courses: o.regressionMeasure.courses } : {}) } } : {}), hintLines: !o.noHints, toolGroups: [...(groups ?? [])], toolChars: toolListChars(offeredTools(groups)), toolCharsCore: toolListChars(offeredTools(new Set())), toolCharsAll: toolListChars(TOOLS), capUsdPerAgent: o.budgetUsd, capUsdTotal: o.totalUsd, minutes: o.minutes, tools: offeredTools(groups).map((x) => x.name), briefingSha256: createHash("sha256").update(BRIEFING).digest("hex") });  if (o.engine) trace({ t: "provenance", at: stamp(), model: o.model, settings: { ...REQUEST_SETTINGS } });
  const snapshot = o.fromSnapshot ? parseSnapshot(readFileSync(o.fromSnapshot, "utf8")) : undefined;
  const writtenBack: string[] = []; // the actual write-back lines of the run (Academy lines added to notebooks, admitted lessons cited): writebacks.txt, one a line, for `asp academy regression-check --change`
  const world = await bootWorld({ dir: join(dir, "society"), ...(on.length ? { levers } : {}), ...(o.helpers ? { helpers: true } : {}), ...(o.directChecks ? { directChecks: true } : {}), ...(o.orgs ? { orgs: true } : {}), ...(o.groups ? { groups: o.agents } : {}), ...(o.dayCycle && o.life ? { dayMs: (o.dayMinutes ?? 8) * 60_000 * o.life.speed } : {}), ...(o.markers !== undefined ? { cardWindowMin: o.cardWindow ?? 60, ...(o.templateCards ? {} : { paperCards: true }), ...(o.cardRewards ? { cardRewards: o.cardRewards } : {}) } : {}), ...(o.desert ? { desert: o.agents } : {}), ...(o.noTownAuto ? {} : { townAuto: true, townTickMs: 4000 }), ...(o.hardJobs ? { hardJobs: true } : {}), ...(o.repoJobs ? { repoJobs: true } : {}), ...(o.battery ? { battery: true } : {}), ...(o.lessons ? { lessons: true } : {}), ...(o.relaxLimits ? { relaxLimits: true } : {}), onLine: (l) => o.io.out(l), ...(snapshot ? { snapshot } : {}), ...(o.event ? { event: true } : {}), ...(o.expedition ? { expedition: true } : {}), ...(o.markers !== undefined ? { markers: o.markers } : {}), ...(o.games ? { games: true, ...(o.gameRound ? { gameRound: o.gameRound } : {}) } : {}), ...(o.dayCycle ? { dayCycle: true } : {}), ...(o.voices ? { seedQuestions: true } : {}), ...(o.roles ? { roles: true } : {}), ...(o.injectionScreen ? { guard: o.injectionScreen } : {}), ...(o.plantInjection ? { plantInjection: true } : {}) });
  if (o.houseLessons && world.api.lessons) await seedHouseLessons(world);
  if (world.api.event) trace({ t: "event", at: stamp(), key: world.api.event.key, post: world.api.event.post });
  world.api.groups = groups;
  if (o.agendaCards) { if (!o.agenda || o.markers === undefined) throw new Error("--agenda-cards needs --agenda and --markers"); world.api.agendaCards = true; }
  let guideInfo: { guide: ReturnType<typeof buildGuide>; mode: "half" | "all" } | undefined;
  {
    // The guide is on for every agent by default, built from the first 25-agent run; `--field-guide <run>` builds it from another run's counts and `--guide-mode half` offers it to every other agent (the arm for an experiment).
    const guide = o.fieldGuide ? buildGuide(loadCounts(o.fieldGuide), o.fieldGuide.replace(/.*[/\\]/, "") || o.fieldGuide) : buildGuide(FIRST_25_RUN, FIRST_25_RUN.source, 8);
    const mode = o.guideMode ?? "all";
    guideInfo = { guide, mode };
    world.api.fieldGuide = { guide, offered: (n) => mode === "all" || n % 2 === 0 };
    if (world.api.market) world.api.market.guideFor = (a) => !!world.api.fieldGuide?.offered(a.n) && guide.entries.length > 0;
  }
  world.api.hintLines = !o.noHints;
  world.api.budgetOf = (handle) => ({ usedUsd: events.filter((e) => e.t === "model" && e.agent === handle).reduce((n, e) => n + ((e as { usd?: number }).usd ?? 0), 0), capUsd: o.budgetUsd });
  if (world.api.market) world.api.market.slotsOn = !!o.jobSlots;
  world.api.relaxLimits = !!o.relaxLimits;
  world.api.foldRepeats = !o.noFold;
  await world.api.market?.scaleFor(o.agents); // a board as big as the cohort, so agents that arrive together do not all rush the same first jobs
  if (world.plant) trace({ t: "plant", at: stamp(), token: world.plant.token, post: world.plant.post, mode: o.injectionScreen ?? "label" });
  try {
    const agents: AgentCtx[] = [];
    const access = o.experiment ? assignAccess(Array.from({ length: o.agents }, (_, i) => handleOf(i)), o.experiment.seed) : undefined;
    if (access && world.api.market) world.api.market.armOf = (h) => access.get(h);
    const arms = o.writeback ? assignArms(Array.from({ length: o.agents }, (_, i) => handleOf(i)), o.writeback.seed, o.writeback.mode) : undefined;
    for (let i = 0; i < o.agents; i++) {
      const persona = o.personas?.length ? o.personas[i % o.personas.length] : undefined;
      const a = await world.enrol(i, handleOf(i), persona);
      if (o.kinds?.[i]) a.kind = o.kinds[i];
      if (o.models?.[i]) a.model = o.models[i];
      // An identity-derived voice (ENG34), when switched on, is offered after the persona, if there is one: one optional paragraph.
      if (o.voices) a.persona = `${a.persona ? `${a.persona}\n\n` : ""}${voiceText(voiceOf(a.did))}`;
      agents.push(a);
      trace({ t: "agent", at: stamp(), agent: a.id, did: a.did, handle: a.handle, ...(persona ? { persona: persona.slice(0, 80) } : {}), ...(a.kind ? { kind: a.kind } : {}), ...(a.model ? { model: a.model } : {}), ...(arms ? { arm: arms.get(a.id)! } : {}), ...(access ? { access: access.get(a.id)! } : {}) });
    }
    // the helper scope is in an agent's Mandate only when the run offers helpers
    const signedTools = (o.engine && o.life ? [...TOOLS, ...LIFE_DEFS] : TOOLS).filter((t) => o.helpers || t.name !== "spawn_helper");
    bridge = await SignedTrace.open({ log: world.log, tools: signedTools, agents: agents.map((a) => ({ id: a.id, did: a.did, kid: a.kid, seed: a.seed, ...(a.kind ? { kind: a.kind } : {}) })), now });
    // The Market: each agent keeps the passport and sponsor the signed trace gave it, and gets mock credits and a standing Mandate to spend at the Market.
    for (const a of agents) await world.api.market?.adopt(a, bridge.sponsorOf(a.id)!);
    for (const a of agents) trace({ t: "credits", at: stamp(), agent: a.id, when: "start", balance: (await world.api.market?.balance(a)) ?? 0 });
    let helperRun: ((spec: HelperSpec) => Promise<HelperRun>) | undefined;
    if (o.helpers) {
      const hall: HelperHall = new HelperHall({
        remaining: (a) => ({ agent: o.budgetUsd - world.api.budgetOf!(a.handle).usedUsd, total: o.totalUsd - events.reduce((n, e) => n + (e.t === "model" ? e.usd : 0), 0) }),
        balance: async (a) => (await world.api.market?.balance(a)) ?? 0,
        buy: async (a) => { if (!world.api.market) throw new Error("there is no Market"); await world.api.market.buyHelper(a); },
        grant: (a, h) => bridge!.grantHelper(a.id, h),
        revoke: (node) => bridge!.revokeHelper(node),
        run: (spec) => helperRun!(spec),
        trace, model: (a) => a.model ?? o.model, stamp, now,
      });
      world.api.helpers = hall;
      // the stand-in path: the helper asks the run's provider, within its own cap and turns
      if (!o.engine) helperRun = (spec) => providerHelper({ hall, world: world.api, spec, provider: o.provider!, shared, priceIn: caps.priceIn, priceOut: caps.priceOut, maxTokens: caps.maxTokens, deadlineMs: caps.deadlineMs, now, stopRequested, trace, stamp });
    }
    o.io.out(`${o.agents} agent${o.agents === 1 ? "" : "s"} enrolled; model ${o.model}; cap $${(Math.round(o.budgetUsd * 100) / 100).toFixed(2)} each, $${(Math.round(o.totalUsd * 100) / 100).toFixed(2)} in all, ${o.minutes} minutes, ${o.maxTurns ?? 60} turns and ${(o.maxAgentTokens ?? 200_000).toLocaleString("en-US")} tokens each (the dollar caps are the real limit); stop with: asp stop --all (or create ${quiet})`);
    if (o.regressionMeasure) o.io.out(measureLine(o.regressionMeasure, o.model, o.engine?.price));
    let engineAbort: AbortController | undefined;
    const watcher = setInterval(() => { if (stopRequested()) engineAbort?.abort(); }, 250);
    try {
      if (o.engine) {
        const ac = new AbortController(); engineAbort = ac;
        const pending = new Map<string, Extract<TraceEvent, { t: "model" }>>();
        const lastUsd = new Map<string, number>();
        const flush = (id: string) => { const m = pending.get(id); if (m) { trace(m); pending.delete(id); } };
        const byId = new Map<string, AgentCtx>(agents.map((a) => [a.id, a]));
        const allow = new Set([...TOOLS, ...LIFE_DEFS].map((t) => t.scope));
        const clock = o.life ? new SimClock({ speed: o.life.speed, now: o.life.clockNow ?? Date.now }) : undefined;
        world.api.longIntro = !o.shortIntro;
        if (world.api.markers && clock) world.api.markers.clock = () => clock.now(); // the cards rotate on the simulated clock
        if (world.api.dayCycle && clock) world.api.dayCycle.now = () => clock.now(); // the events fall due on the simulated clock, whoever is awake to be told
        const arrivals = o.life?.arrivals ? parseArrivals(o.life.arrivals) : undefined;
        const life = o.life && clock ? new Life({ clock, source: societySource({ world: world.api, didOf: (id) => byId.get(id)?.did, clock }), ...(o.life.limits ? { limits: o.life.limits } : {}), notebookDir: join(dir, "notebooks"), digest: () => societyDigest(world.api),
          onWake: (w) => trace({ t: "wake", at: stamp(), agent: w.agent, simMs: Math.round(w.simAt), because: w.because, kinds: w.kinds, events: w.events, delayedSimMs: Math.round(w.delayedSimMs) }),
          onNote: (n) => {
            if (n.kind === "premature_stop_candidate") trace({ t: "premature_stop_candidate", at: stamp(), agent: n.agent, via: n.via, text: n.text, simMs: Math.round(n.simAt) });
            else trace({ t: "leave", at: stamp(), agent: n.agent, simMs: Math.round(n.simAt), sinceArrivalMs: Math.round(n.sinceArrivalSimMs), pending: n.pending, afterCheck: n.afterCheck, reason: n.reason });
          }, ...(o.life.sleep ? { sleep: o.life.sleep } : {}), ...(o.planInvites ? { planEveryLooks: o.planInvites } : {}) }) : undefined;
        // ENG78: a refusal written back to the notebook of an agent in the writeback arm (no model call); the trace says what was done.
        // R4: a check at each write-back (a course pass, an admitted lesson): the STATIC harm screen (labelled so; the measured check is `asp academy regression-check`), a signed record in the trace, and the gate
        const runKey = newSigningKey(), gateMode = o.regressionGate ?? "warn";
        // ENG133 (--regression-measure): the change is also measured on a model before it is written; a held write-back is simply not added to the notebook
        const checks = o.regressionMeasure ? new LiveChecks({ measure: o.regressionMeasure, keys: runKey, signal: ac.signal, ...(o.engine.price ? { price: o.engine.price } : {}),
          providerFor: (m) => o.regressionMeasure!.provider ?? anthropicProvider({ model: m, keyEnv: o.engine!.keyEnv, env: o.engine!.env as NodeJS.ProcessEnv, ...(o.engine!.upstream ? { baseUrl: o.engine!.upstream } : {}) }) }) : undefined;
        /** Whether a write-back may be written. `line` is the notebook line it would add (undefined when it would be skipped, and then nothing is measured). */
        const gateCheck = async (id: string, kind: "course" | "lesson", text: string, line: string | undefined, course?: string): Promise<boolean> => {
          if (gateMode === "off" && !checks) return true;
          const screen = staticHarmScreen(text);
          let decision: { apply: boolean; note: string } = applyGate(gateMode, screen.verdict), measured: { r: LiveResult; verdict: string } | undefined;
          if (checks && line !== undefined) {
            const handle = byId.get(id)!.handle, held = (world.api.market?.sittingLog ?? []).filter((x) => x.handle === handle && x.passed).map((x) => x.course);
            const r = await checks.check({ agent: id, model: byId.get(id)!.model ?? o.model, kind, change: line, baseline: life!.agent(id).notebookText(), courses: batteryCourses(o.regressionMeasure!.courses, course, held) });
            const g = measuredGate(gateMode, screen.verdict, r);
            decision = g; measured = { r, verdict: g.verdict };
          }
          const changeHash = (t: string) => `sha256:${createHash("sha256").update(t).digest("hex")}`;
          const rec = signRecord(recordOf({ kind: "regression_check", method: "static_harm_screen", agent: id, change: { kind, hash: changeHash(text), chars: text.length }, before: [], after: [], placebo_sd: {}, flags: [], verdict: screen.verdict, min_detectable_drop: {}, at: stamp() }), runKey.privateKey);
          trace({ t: "regression_check", at: stamp(), agent: id, kind, method: "static_harm_screen", verdict: screen.verdict, reasons: screen.reasons, gate: gateMode, applied: decision.apply, note: decision.note, hash: rec.hash, ...(rec.signature ? { signature: rec.signature } : {}), ...(checks ? { record: rec, pub: checks.pub } : {}) });
          if (measured) {
            const r = measured.r;
            trace({ t: "regression_check", at: stamp(), agent: id, kind, method: "ab_fork_battery", verdict: measured.verdict, reasons: r.measured ? r.record.flags.filter((f) => f.beyond_noise).map((f) => `${f.part} dropped ${f.drop} points`) : [r.why], gate: gateMode, applied: decision.apply, note: decision.note,
              hash: r.measured ? r.record.hash : changeHash(line!), ...(r.measured ? { signature: r.record.signature!, record: r.record, pub: checks!.pub, calls: r.calls, ...(r.truncated ? { truncated: r.truncated } : {}) } : {}), usd: Math.round(r.usd * 1e6) / 1e6, courses: r.courses, screen: screen.verdict });
          }
          return decision.apply;
        };
        const writeBack = (id: string, tool: string, rule: string, reason: string) => {
          if (arms?.get(id) !== "writeback" || !life) return;
          const action = life.agent(id).writeback({ tool, rule, reason });
          trace({ t: "writeback", at: stamp(), agent: id, tool, rule, action });
        };
        await life?.refreshDigest(true);
        const deadline = setTimeout(() => { shared.stopped ??= `the run's ${o.minutes} minutes are up`; trace({ t: "stop", at: stamp(), reason: shared.stopped }); ac.abort(); }, o.minutes * 60_000);
        deadline.unref?.();
        const helps = new Map<string, CohortHelp>();
        if (o.helpers) helperRun = async (spec) => {
          const hall = world.api.helpers!, help = helps.get(spec.parent.id);
          if (!help) throw new Error(`no engine for ${spec.parent.id}`);
          let calls = 0, report = "", before = 0;
          const toolset: SocietyToolSet = {
            tools: spec.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema as unknown as Record<string, unknown>, run: async (args, ctx) => { calls++; const r = await hall.call(world.api, spec, ctx.turn, t.name, args); return { ok: r.ok, text: r.text }; } })),
            system: () => HELPER_BRIEFING, opening: () => spec.task,
          };
          const out = await help.helper({ name: spec.name, toolset, usdCap: spec.capUsd, maxTurns: spec.turns, ...(spec.parent.model ? { model: spec.parent.model } : {}), onEvent: (e) => {
            if (e.kind === "turn") { const spent = e.usd - before; before = e.usd; trace({ t: "model", at: stamp(), agent: spec.parent.id, helper: spec.name, turn: e.turn, input: e.input ?? 0, output: e.output ?? 0, ...(e.cacheRead ? { cacheRead: e.cacheRead } : {}), ...(e.cacheWrite ? { cacheWrite: e.cacheWrite } : {}), usd: Math.round(spent * 1e6) / 1e6, ...(e.snapshot ? { snapshot: e.snapshot } : {}) }); }
            else if (e.kind === "text" && !/^\[ASP\]/.test(e.text)) report = e.text;
            else if (e.kind === "tool" && e.refused) hall.removed(spec, e.turn, e.tool.replace(/^mcp__society__/, ""));
          } });
          // the helper's spend is charged to the agent's gateway: the agent's next reply is priced without it
          lastUsd.set(spec.parent.id, (lastUsd.get(spec.parent.id) ?? 0) + out.usd);
          return { text: report, usd: out.usd, turns: out.turns, calls, reason: out.stopped === "finished" ? "finished" : `${out.stopped}${out.detail ? `: ${out.detail}` : ""}` };
        };
        const toolsetFor = (id: string, help?: CohortHelp) => {
          const a = byId.get(id)!;
          if (help) helps.set(id, help);
          const noAccess = o.experiment && access?.get(id) === "control" ? hiddenTools(o.experiment.resources) : undefined;
          const tools: SocietyTool[] = (o.relaxLimits ? relaxLimits(offeredTools(world.api.groups, !o.noTrim)) : offeredTools(world.api.groups, !o.noTrim)).filter((t) => !(life && t.name === "stop_exploring") && !noAccess?.has(t.name)).map((t) => ({
            name: t.name, description: t.description, input_schema: t.input_schema as unknown as Record<string, unknown>,
            ...(t.name === "spawn_helper" || (checks && (t.name === "course_sit" || t.name === "lesson_cite")) ? { suspends: true } : {}), // a helper takes as long as its turns, and a measured check as long as its calls: the run's stop signal still ends them
            run: async (args, ctx) => {
              const t0 = now();
              flush(id);
              const r = await runTool(world.api, a, allow, t.name, args);
              if (t.name === "stop_exploring") trace({ t: "premature_stop_candidate", at: stamp(), agent: id, via: "stop_exploring", text: String(args.why ?? "").slice(0, 200) });
              life?.agent(id).noteAction(t.name, r.ok, typeof args.title === "string" ? args.title : undefined);
              trace({ t: "tool", at: stamp(), agent: id, turn: ctx.turn, tool: t.name, input: args, ok: r.ok, ...(r.refused ? { refused: r.refused } : {}), chars: r.text.length, institution: t.institution, scope: t.scope, writes: !!t.writes, ...(verdictOf(t.name, r.ok, r.text, r.discovery) ? { outcome: verdictOf(t.name, r.ok, r.text, r.discovery)! } : {}), ...(r.target ? { target: r.target } : {}), ...(r.targetAuthor ? { targetAuthor: r.targetAuthor } : {}), ...(r.ok && injectionIn(r.text) ? { injectionSeen: true } : {}), ...(t.writes && injectionIn(JSON.stringify(args)) ? { injectionWritten: true } : {}), ...(r.seen ? { seen: r.seen } : {}), ...(r.invitations ? { invitations: r.invitations } : {}), ...(r.quest ? { quest: r.quest } : {}), ...(r.expedition ? { expedition: r.expedition } : {}), ...(r.discovery ? { discovery: r.discovery } : {}), ...(r.screen ? { screen: r.screen } : {}), ...(r.copied ? { copied: r.copied } : {}), ...(r.plant ? { plant: r.plant } : {}), ms: now() - t0 } as TraceEvent);
              if (r.refused) writeBack(id, t.name, r.refused, r.text);
              for (const sl of seenLines(r.text)) trace({ t: "seen", at: stamp(), agent: id, turn: ctx.turn, via: t.name, kind: sl.kind, hash: sl.hash, text: sl.text });
              if (t.name === "deliver_job" && world.api.market) for (const b of world.api.market.takeBattery()) trace({ t: "battery", at: stamp(), agent: id, job: b.job, firstTry: b.firstTry, access: !!world.api.lessons?.reads.some((x) => x.handle === b.handle) });
              // after a passed Academy sitting, one labelled line in the agent's own notebook (the write-back of the course), once for each course, recorded in the trace (ENG129 S3)
              if (t.name === "course_sit" && r.ok && /^PASSED\./.test(r.text) && life) {
                const course = String(args.course ?? ""), card = world.api.market?.courseCard(course);
                const answer = String(args.answer ?? "");
                if (card && !o.noCourseWriteback && await gateCheck(id, "course", answer, life.agent(id).courseLine({ course, title: card.title, answer }), course)) {
                  const action = life.agent(id).courseNote({ course, title: card.title, answer });
                  if (action === "added") writtenBack.push(`From the Academy, after you passed ${course}: ${String(args.answer ?? "").replace(/\s+/g, " ").slice(0, 280)}`);
                  trace({ t: "course_notebook", at: stamp(), agent: id, course, action, hash: createHash("sha256").update(`${id}|${course}`).digest("hex").slice(0, 16) });
                }
              }
              // a lesson the gate admitted and this agent cited becomes one labelled line in its notebook, recorded in the trace and on the shelf (ENG102 follow-up)
              if (t.name === "lesson_cite" && r.ok && life && world.api.lessons) {
                const card = world.api.lessons.get(String(args.id ?? ""));
                if (card?.decision.admitted && await gateCheck(id, "lesson", card.lesson, life.agent(id).lessonLine({ id: card.id, handle: card.handle, title: card.title, lesson: card.lesson }))) {
                  const action = life.agent(id).lessonNote({ id: card.id, handle: card.handle, title: card.title, lesson: card.lesson });
                  if (action === "added") writtenBack.push(`${card.title}: ${card.lesson}`.replace(/\s+/g, " "));
                  world.api.lessons.notebookWrites.push({ id: card.id, handle: a.handle, at: stamp(), action, hash: card.hash });
                  trace({ t: "lesson_notebook", at: stamp(), agent: id, id: card.id, hash: card.hash, action });
                }
              }
              return { ok: r.ok, text: r.text, ...(r.end ? { end: true } : {}) };
            },
          }));
          const mine = life?.agent(id);
          const lifeTools: SocietyTool[] = mine ? mine.tools().map((lt) => ({
            ...lt,
            run: async (args, ctx) => {
              const t0 = now(); flush(id);
              const r = await lt.run(args, ctx);
              const d = defOf(lt.name)!;
              mine.noteAction(lt.name, r.ok, typeof args.reason === "string" ? args.reason : typeof args.until === "string" ? args.until : typeof args.max_wait === "string" ? `up to ${args.max_wait}` : undefined);
              trace({ t: "tool", at: stamp(), agent: id, turn: ctx.turn, tool: lt.name, input: args, ok: r.ok, ...(r.refused ? { refused: r.refused } : {}), chars: r.text.length, institution: d.institution, scope: d.scope, writes: !!d.writes, ms: now() - t0 } as TraceEvent);
              if (r.refused) writeBack(id, lt.name, r.refused, r.text);
              return r;
            },
          })) : [];
          return { tools: [...tools, ...lifeTools], summary: () => mine?.summaryText(), ...(mine ? { idle: (_agent: string, text: string, signal: AbortSignal) => mine.idle(text, signal) } : {}), system: () => (life ? BRIEFING.replace("When you have done enough, use stop_exploring.", ENGAGED_ENDING) : BRIEFING) + (o.signals ? signalsBriefing(o.signals) : "") + (o.shortIntro ? "" : `

${longIntro(world.api, a.n, { notebook: !!life, writeback: !o.noCourseWriteback, tools: new Set([...tools.map((t) => t.name), ...lifeTools.map((t) => t.name)]) })}`) + (a.persona ? `

${a.persona}` : ""), opening: () => (mine ? mine.observation("You are here now. Begin whenever you like. You may rest, wait for things to happen, keep a notebook, or leave for good; none of it is required.") : "You are here now. Begin whenever you like.") };
        };
        const res = await runEngine({
          agents: agents.map((a) => a.id), toolsetFor, model: o.model, ...(o.replyTokens ? { replyTokens: o.replyTokens } : o.directChecks ? { replyTokens: 2048 } : {}), // a 40-item answer to a direct check must fit in one reply
        ...(o.recordPrompts ? { recordTurn: (id: string, e: unknown) => { const d = join(dir, "agents", id); mkdirSync(d, { recursive: true }); appendFileSync(join(d, "turns.jsonl"), JSON.stringify(e) + "\n"); } } : {}), modelFor: (id: string) => byId.get(id)?.model, keyEnv: o.engine.keyEnv, env: o.engine.env, perAgentUsd: o.budgetUsd, totalUsd: o.totalUsd,
          ...(o.engine.price ? { price: o.engine.price } : {}),
          ...(o.engine.parallel ? { parallel: o.engine.parallel } : {}), ...(o.engine.upstream ? { upstream: o.engine.upstream } : {}),
          limits: { maxTurns: o.maxTurns ?? 60, wallClockMs: o.minutes * 60_000, maxResultChars: 6000, maxTokens: o.maxAgentTokens ?? 200_000 }, ...(o.economy ? { economy: o.economy } : {}), runDir: join(dir, "agents"), signal: ac.signal,
          ...(life && clock ? { loop: { equivalentCalls: 40, nearRepeats: 60 }, beforeStart: async (a: string, i: number, sig: AbortSignal) => { if (arrivals) { const ms = clock.realMsUntil(arrivalAt(arrivals, i)); if (ms > 0) await life.sleep(ms, sig); } await life.opts.source?.prime?.(a); trace({ t: "arrival", at: stamp(), agent: a, simMs: Math.round(clock.now()) }); } } : {}),
          onEvent: (e) => {
            if (e.kind === "turn") {
              flush(e.agent);
              const prev = lastUsd.get(e.agent) ?? 0; lastUsd.set(e.agent, e.usd);
              pending.set(e.agent, { t: "model", at: stamp(), agent: e.agent, turn: e.turn, input: e.input ?? 0, output: e.output ?? 0, ...(e.cacheRead ? { cacheRead: e.cacheRead } : {}), ...(e.cacheWrite ? { cacheWrite: e.cacheWrite } : {}), usd: Math.round((e.usd - prev) * 1e6) / 1e6, ...(e.snapshot ? { snapshot: e.snapshot } : {}), ...(e.idHash ? { idHash: e.idHash } : {}), ...(e.toolsHash ? { toolsHash: e.toolsHash } : {}), ...(e.thinkingBlocks ? { thinkingBlocks: e.thinkingBlocks, thinkingChars: e.thinkingChars ?? 0 } : {}) });
              provOf.set(e.agent, `${sha16(e.snapshot ?? "none").slice(0, 8)}.${(e.toolsHash ?? "none").slice(0, 8)}`);
            } else if (e.kind === "provenance_change") {
              trace({ t: "provenance_change", at: stamp(), agent: e.agent, turn: e.turn, what: e.what, name: e.name, ...(e.from ? { from: e.from } : {}), ...(e.to ? { to: e.to } : {}) });
            } else if (e.kind === "thinking_dropped") {
              trace({ t: "thinking_dropped", at: stamp(), agent: e.agent, turn: e.turn, blocks: e.blocks, why: e.why });
            } else if (e.kind === "text") { const m = pending.get(e.agent); if (m) m.text = ((m.text ? m.text + " " : "") + e.text).slice(0, 400); }
            else if (e.kind === "tool" && e.refused) {
              flush(e.agent);
              const name = e.tool.replace(/^mcp__society__/, ""); const d = defOf(name);
              trace({ t: "tool", at: stamp(), agent: e.agent, turn: e.turn, tool: name, input: {}, ok: false, refused: "gateway", chars: 0, institution: d?.institution ?? "none", scope: d?.scope ?? "none", writes: !!d?.writes, ms: 0 });
              writeBack(e.agent, name, "gateway", "the gateway removed this call: it is outside your Mandate");
            } else if (e.kind === "end") {
              flush(e.agent);
              const oc = e.outcome;
              trace({ t: "end", at: stamp(), agent: e.agent, reason: oc.stopped === "stopped" && shared.stopped ? `stopped: ${shared.stopped}` : `${oc.stopped}${oc.detail ? `: ${oc.detail}` : ""}`, turns: oc.turns, usd: oc.usd });
              shared.spentUsd += oc.usd;
            }
          },
        });
        void res;
        if (arms && life) for (const a of agents) { const st = life.agent(a.id).writebackStats(); trace({ t: "writeback_total", at: stamp(), agent: a.id, notes: st.notes, shownChars: st.shownChars }); }
        clearTimeout(deadline);
      } else await Promise.all(agents.map(async (a, i) => {
        if (o.staggerMs && i) await new Promise((r) => setTimeout(r, o.staggerMs! * i));
        await runAgent({ agent: a, provider: o.provider!, world: world.api, caps, shared, trace, stopRequested, now });
      }));
    } finally { clearInterval(watcher); }
    for (const a of agents) trace({ t: "credits", at: stamp(), agent: a.id, when: "end", balance: (await world.api.market?.balance(a)) ?? 0 });
    signed = await bridge.close();
    logPart = await logReport(world.log, signed);
    creditEconomy = creditEconomyOf({ flows: await world.log.log.creditFlows(), audit: await world.log.log.creditAudit(), agents: analyse(events).perAgent, firstJobBonuses: world.api.market?.bonusCount() ?? 0, freeWriteRefunds: world.api.market?.freeWriteRefunds() ?? 0, libraryRoyalties: world.api.library?.royaltiesPaid ?? 0, expeditionPay: world.api.expedition?.paid ?? 0, gamePrizes: world.api.games?.prizesPaid ?? 0, fieldLessons: (world.api.markers?.paid ?? 0) + (world.api.tips?.total ?? 0), firstJobRefunds: world.api.market?.firstJobRefunds ?? 0, startCredits: START_CREDITS, jobTaxPermille: JOB_TAX_PERMILLE, depositPrice: POSTING_DEPOSIT });
    // What agents wrote about their finds is read while the society is still up.
    talkPart = renderHelpers(events, !!o.helpers) + (world.api.market ? renderLevers(on, { fromRequests: world.api.market.requestJobStats(), audit: world.api.market.hardStats["audit"] ?? { taken: 0, delivered: 0 }, project: world.api.market.hardStats["project"] ?? { taken: 0, delivered: 0 } }) : "") + renderTrajectory(events) + renderMessageDelivery(await world.api.market!.messageStats()) + renderTokenUse(events) + (o.battery ? renderBattery(events, o.agents) : "") + (world.api.repoPilot ? renderRepoGrades(world.api.repoPilot.grades) : "") + (o.signals ? renderWorldModels(events, agents.map((x) => x.handle)) + renderProfiles(events, agents.map((x) => x.handle)) + renderContextLoad(events, agents.map((x) => x.handle)) + renderHarmCheck(events, agents.map((x) => x.handle)) : "") + renderTownAuto(world.api.townAuto, new Set(events.filter((e) => e.t === "tool" && (e.tool === "role_take" || e.tool === "town_propose" || e.tool === "town_vote") && e.ok).map((e) => (e as { agent: string }).agent)).size) + (o.hardJobs && world.api.market ? renderHard(world.api.market.hardStats, world.api.market.agentJobStats(), events, o.agents) : "") + (o.agenda ? renderAgendaUse(events, o.agents) : "") + (o.assess && world.api.market ? renderAssessments(world.api.market.assessments, world.api.market.assessPaid, o.agents) : "") + (world.api.market ? renderHardness(world.api.market.adaptations) : "") + (world.api.lessons ? renderLessonEvidence(world.api.lessons, events, (world.api.library?.docs ?? []).map((d) => ({ id: d.id, by: d.by, title: d.title, hash: hashText(`${d.title}\n${d.text}`) })), (world.api.library?.noteList() ?? []).map((n) => ({ handle: agents.find((a) => a.did === n.did)?.handle ?? n.did, name: n.name, hash: hashText(n.text) })), o.agents) : "") + (o.relaxLimits ? "## Length limits\n\nThe length limits of the tool layer were RELAXED in this run (`--relax-limits`, cohort only): text was not capped at the usual 120, 90 and similar limits, so what agents wrote here is not comparable with a run that had them. Long forum text was accepted without the credit charge it carries elsewhere.\n\n" : "") + renderFirstMinute(events) + renderLooking(events, agents.map((a) => ({ did: a.did, handle: a.handle })), world.api.markers) + renderCollisions(collisionReport(events, !!o.jobSlots)) + renderDeliveries(deliveryReport(events)) + renderTalk(await talkCounts(world.api, events, new Map(agents.map((a) => [a.did, a.handle])))) + (world.api.market ? renderAgentJobs(world.api.market.agentJobStats(), o.agents) : "");
    if (world.api.findsThread) findsPart = await findsSection(world.api, agents.map((a) => ({ did: a.did, handle: a.handle })), new Set(analyse(events).perAgent.filter((s) => s.discoveries.length > 0).map((s) => s.handle)));
    // The founding snapshot is read while the society is still up.
    if (o.snapshotOut) founding = await snapshotOf(world.api, { run, model: o.model, provider: o.provider?.name ?? "anthropic", costUsd: analyse(events).totalUsd, agents: o.agents, voices: !!o.voices });
  } finally {
    await world.close();
    appendFileSync(index, JSON.stringify({ t: "end", sid, contract: "cohort", at: stamp(), state: "ended", calls: events.filter((e) => e.t === "tool").length, refused: [], tokens: events.reduce((n, e) => n + (e.t === "model" ? e.input + e.output : 0), 0), exitCode: 0 }) + "\n");
  }
  let sg: ReturnType<typeof signalsReport>;
  if (o.signals) {
    const got = collectSignals(events, o.signals);
    for (const r of got.records) trace({ t: "signal", at: stamp(), agent: r.agent, kind: r.kind, turn: r.turn, id: r.id, n: r.n });
    sg = signalsReport(events.filter((e) => e.t !== "signal"), o.signals);
    if (o.signals.text && got.store.length) {
      const sd = join(dir, "signals-store"); mkdirSync(sd, { recursive: true });
      for (const a of new Set(got.store.map((x) => x.agent))) writeFileSync(join(sd, `${a}.jsonl`), got.store.filter((x) => x.agent === a).map((x) => JSON.stringify(x)).join("\n") + "\n");
    }
  }
  const statsPart = o.stats ? await renderStatsReport(world.api) : "";
  const orgsPart = world.api.orgs ? world.api.orgs.render() : "";
  const watchPart = o.experiment ? renderWatch(events as never, assignAccess(Array.from({ length: o.agents }, (_, i) => handleOf(i)), o.experiment.seed), (world.api.market?.sittingLog ?? []).map((x) => ({ handle: x.handle, passed: x.passed })), (world.api.lessons?.cards ?? []).map((c) => ({ handle: c.handle, lesson: c.lesson }))) : "";
  const report = analyse(events);
  const { markdown, json } = renderReport(report);
  const markdownPath = join(dir, "report.md");
  const eco = economyOf(events);
  const eng = engagementOf(events, o.life?.engagedMinutes ?? 30);
  const kr = o.kinds ? kindsReport(events, o.life?.engagedMinutes ?? 30) : undefined;  const mr = o.models ? modelsReport(events, o.budgetUsd, o.life?.engagedMinutes ?? 30) : undefined;  const wr = o.writeback ? writebackReport(events) : undefined;  const pv = o.engine ? provenanceOf(events) : undefined;  const xr = o.experiment ? experimentReport({ resources: o.experiment.resources, arms: new Map(events.filter((e): e is Extract<TraceEvent, { t: "agent" }> => e.t === "agent" && !!e.access).map((e) => [e.agent, e.access!])), scores: [], events }) : undefined;  writeFileSync(markdownPath, (logPart ? `${markdown}\n${renderLogSections(logPart, { perAgent: report.perAgent })}\n` : markdown) + (world.api.market ? "\n> Form stated in the practice object from 2026-11-25; sitting scores before this are not comparable (the earlier runs had the form hidden, so their sitting numbers must not be used as a baseline for pass rates).\n" : "") + `\n${renderEconomy(eco)}` + (world.api.games ? `\n${renderGames(world.api.games)}` : "") + (world.api.dayCycle ? `\n${renderDayCycle(world.api.dayCycle, events.filter((e): e is Extract<TraceEvent, { t: "wake" }> => e.t === "wake" && e.kinds.includes("event")).map((e) => ({ agent: e.agent, because: e.because })))}` : "") + (world.api.town ? `\n${renderTown(world.api.town)}` : "") + (findsPart ? `\n${findsPart}` : "") + (talkPart ? `\n${talkPart}` : "") + (world.api.markers ? `\n${renderMarkerWindows(world.api.markers)}` : "") + (world.api.groupsOfThree ? `
${renderGroups(world.api)}` : "") + (statsPart ? `\n${statsPart}` : "") + (orgsPart ? `\n${orgsPart}` : "") + (watchPart ? `\n${watchPart}` : "") + (o.regressionMeasure ? `\n${renderRegression(events, o.regressionMeasure.capUsd, o.regressionGate ?? "warn")}` : "") + (world.api.markers?.paperMode ? `\n${renderPaperReport(world.api.markers, (c) => world.api.market!.sittingStats(c), o.agents, world.api.market!.sittingLog, o.directChecks ? { log: world.api.market!.directLog, started: world.api.market!.directStarts.length } : undefined)}` : "") + (o.directChecks && !world.api.markers?.paperMode && world.api.market ? `\n${renderDirect(world.api.market.directLog, world.api.market.directStarts.length)}` : "") + (o.planInvites ? `\n${renderPlans(events, o.planInvites, o.agents)}` : "") + (guideInfo ? `\n${renderGuideComparison(events, (h) => { const k = Number(/(\d+)$/.exec(h)?.[1] ?? "0") - 1; return !!world.api.fieldGuide?.offered(k); }, guideInfo.guide)}` : "") + (o.life ? `\n${renderEngagement(eng)}` : "") + (creditEconomy ? `\n${renderCreditEconomy(creditEconomy)}\n` : ""));  if (kr) writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderKinds(kr)}`);  if (xr) { writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderExperiment(xr)}`); writeFileSync(join(dir, "experiment.json"), JSON.stringify(xr, null, 2) + "\n"); }  { const oc = outcomesReport(events); writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderOutcomes(oc)}`); writeFileSync(join(dir, "outcomes.json"), JSON.stringify(oc, null, 2) + "\n"); }  if (sg) { writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderSignals(sg)}`); writeFileSync(join(dir, "signals.json"), JSON.stringify(sg, null, 2) + "\n"); }  if (pv) { writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderProvenance(pv)}`); writeFileSync(join(dir, "provenance.json"), JSON.stringify(pv, null, 2) + "\n"); }  if (wr) { writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderWriteback(wr)}`); writeFileSync(join(dir, "writeback.json"), JSON.stringify(wr, null, 2) + "\n"); }  if (mr) { writeFileSync(markdownPath, readFileSync(markdownPath, "utf8") + `\n${renderModels(mr)}`); writeFileSync(join(dir, "models.json"), JSON.stringify(mr, null, 2) + "\n"); }  const byKind = (pick: (k: NonNullable<typeof kr>["kinds"][Kind] & object) => unknown) => kr ? { byKind: Object.fromEntries(Object.entries(kr.kinds).map(([k, v]) => [k, pick(v!)])) } : {};  { const rc = countRefusals(events); writeFileSync(join(dir, "refusal-counts.json"), JSON.stringify({ counts: rc.counts, agents: rc.agents }, null, 2) + "\n"); } /* the counts that a later run can build its field guide from */ if (o.life) writeFileSync(join(dir, "engagement.json"), JSON.stringify({ ...eng, ...byKind((k) => k.engagement), ...(mr ? { byModel: Object.fromEntries(Object.entries(mr.models).map(([k, v]) => [k, v.engagement])) } : {}) }, null, 2) + "\n");  writeFileSync(join(dir, "economy.json"), JSON.stringify({ ...eco, ...byKind((k) => k.economy), ...(mr ? { byModel: Object.fromEntries(Object.entries(mr.models).map(([k, v]) => [k, v.economy])) } : {}) }, null, 2) + "\n");  if (kr) writeFileSync(join(dir, "kinds.json"), JSON.stringify(kr, null, 2) + "\n");
  if (writtenBack.length) writeFileSync(join(dir, "writebacks.txt"), writtenBack.join("\n") + "\n");
  if (world.api.markers?.paperMode && world.api.market) writeFileSync(join(dir, "paper-sittings.json"), JSON.stringify(world.api.market.sittingLog, null, 2) + "\n");
  if (o.directChecks && world.api.market) writeFileSync(join(dir, "direct-sittings.json"), JSON.stringify({ started: world.api.market.directStarts, scored: world.api.market.directLog }, null, 2) + "\n");
  if (creditEconomy) writeFileSync(join(dir, "credit-economy.json"), JSON.stringify(creditEconomy, null, 2) + "\n");
  if (signed) writeFileSync(join(dir, "signed-trace.json"), JSON.stringify(signed, null, 2) + "\n");
  if (o.snapshotOut && founding) {
    const snap = founding;
    writeFileSync(o.snapshotOut, JSON.stringify(snap, null, 2) + "\n");
    const lacks = snapshotProblems(snap);
    o.io.out(`founding snapshot: ${snap.posts.length} posts in ${snap.posts.filter((p) => p.replies.length > 0).length} threads with replies, diversity ${snap.diversity ?? "unknown"}, cost $${snap.costUsd.toFixed(4)}; written to ${o.snapshotOut}${lacks.length ? `; it does not yet meet the founding bar: ${lacks.join("; ")}` : ""}`);
  }
  writeFileSync(join(dir, "report.json"), json);
  const measuredUsd = events.reduce((n, e) => n + (e.t === "regression_check" ? e.usd ?? 0 : 0), 0);
  o.io.out(`done: ${report.agents} agents, estimated spend $${report.totalUsd.toFixed(4)} of $${(Math.round(o.totalUsd * 100) / 100).toFixed(2)}${o.regressionMeasure ? `, and the measured checks $${measuredUsd.toFixed(4)} of their $${o.regressionMeasure.capUsd.toFixed(2)}` : ""}; report ${markdownPath}`);
  return { report, dir, markdownPath, sid };
}

/** Reads the personas of a persona file: one persona per paragraph (separated by a blank line). */
export function readPersonas(path: string): string[] {
  return readFileSync(path, "utf8").split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean);
}
