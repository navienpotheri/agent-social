/**
 * `asp society cohort` (register row DK1801; docs/society-models-run.md): the owner's own command for letting real model agents loose in a local copy of the society. It checks the flags, says what it is about to do
 * and the worst it can cost, reads the provider's key from the NAMED environment variable (never from a flag, never written anywhere), and runs the cohort (run.ts). It never reaches a hosted service.
 */
import { join } from "node:path";
import { isPricedModel, parseArrivals } from "@agent-social/asp-package";
import { BEHAVIOURS, standInProvider } from "./provider.ts";
import { MEASURE_DEFAULTS } from "./regression-live.ts";
import { engineIds, loadCatalogue } from "../lens-courses/index.ts";
import { parseKinds, type Kind } from "./kinds.ts";
import { parseSignals } from "./signals.ts";
import { parseResources, type Resource } from "./experiment.ts";
import { parseModels } from "./models.ts";
import { plan, renderPlan } from "./plan.ts";
import { readPersonas, runCohort } from "./run.ts";
import type { Provider } from "./types.ts";

export class CohortUsage extends Error {}

/** A sum of money for a printed line, to the cent (so that 3 x 0.40 reads $1.20 and not $1.2000000000000002). */
export const usd = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

export interface CohortFlags {
  agents?: string; model?: string; provider?: string; "api-key-env"?: string; "budget-usd"?: string; "total-usd"?: string; minutes?: string; "price-in"?: string; "price-out"?: string;
  out?: string; behaviours?: string; "persona-file"?: string; "provider-url"?: string; "max-turns"?: string; "token-cap"?: string; local?: boolean; "sim-speed"?: string; arrivals?: string; "no-life"?: boolean; "engaged-minutes"?: string; kinds?: string; models?: string; writeback?: string; seed?: string; signals?: string; "signals-text"?: boolean; experiment?: string; access?: string; "injection-screen"?: string; "plant-injection"?: boolean; voices?: boolean; "no-voices"?: boolean; orientation?: boolean; "field-guide"?: string; "guide-mode"?: string; "no-hints"?: boolean; "job-slots"?: boolean; "relax-limits"?: boolean; lessons?: boolean; assess?: boolean; agenda?: boolean; "hard-jobs"?: boolean; "repo-jobs"?: boolean; battery?: boolean; "no-town-auto"?: boolean; "no-fold"?: boolean; "no-trim"?: boolean; library?: boolean; markers?: boolean; games?: boolean; desert?: boolean; "record-prompts"?: boolean; "reply-tokens"?: string; orgs?: boolean; "regression-gate"?: string; "short-intro"?: boolean; stats?: boolean; groups?: boolean; "day-minutes"?: string; "template-cards"?: boolean; "card-window"?: string; "card-rewards"?: string; "house-lessons"?: boolean; "day-cycle"?: boolean; roles?: boolean; "house-event"?: boolean; "snapshot-out"?: string; "from-snapshot"?: string; "house-job-limit"?: string; "project-prize"?: string; "request-jobs"?: boolean; "assigned-certificates"?: boolean; helpers?: boolean; "agenda-cards"?: boolean; "direct-checks"?: boolean; "plan-invites"?: string; "regression-measure"?: boolean; "regression-usd"?: string; "regression-n"?: string; "regression-placebos"?: string; "regression-courses"?: string;
}

const USAGE = "asp society cohort --local --agents <n> --model <name> --api-key-env <VAR> --budget-usd <cap per agent> [--price-in <usd per million input tokens> --price-out <usd per million output tokens>: only for a model not in the price table] [--total-usd <cap>] [--minutes <n>] [--out <dir>] [--persona-file <file>] [--max-turns <n, default 400>] [--token-cap <fresh input+output tokens per agent, default 600000>] [--sim-speed <simulated seconds per real second, default 60>] [--arrivals staggered:<n>@<simulated minutes>] [--signals [plans,memory,rules,modes,predictions,beliefs,worldmodel] [--signals-text]] [--experiment access [--access cards,courses,accreditation]] [--writeback[=half] [--seed <n>]] [--kinds sponsored:<n>,key-only:<m>] [--models <model>:<n>,<model>:<n>] [--engaged-minutes <n, default 30>] [--no-life]   (offline dry run: --provider stand-in [--behaviours explorer,looper,...])";
const num = (name: string, v: string | undefined, dflt?: number): number => {
  if (v === undefined) { if (dflt === undefined) throw new CohortUsage(`${name} is needed: ${USAGE}`); return dflt; }
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new CohortUsage(`${name} is a number above zero`);
  return n;
};

export async function cohortCmd(o: { home: string; flags: CohortFlags; io: { out: (l: string) => void; err: (l: string) => void; env: NodeJS.ProcessEnv }; now?: () => number }): Promise<number> {
  const f = o.flags;
  if (!f.local) throw new CohortUsage("a cohort runs only on a local society on this machine: add --local (there is no hosted run)");
  // ENG50: --kinds sponsored:10,key-only:5 sets the agents (and the kind of each); --agents, if given too, must agree.
  let kinds: Kind[] | undefined;
  if (f.kinds) { try { kinds = parseKinds(f.kinds); } catch (e) { throw new CohortUsage((e as Error).message); } if (f.agents !== undefined && Number(f.agents) !== kinds.length) throw new CohortUsage(`--agents ${f.agents} and --kinds ${f.kinds} disagree (the kinds make ${kinds.length} agents): give one of them`); }
  // ENG57: --models claude-haiku-5-5:10,<other>:5 gives each agent one model; the counts must make the same agents as --kinds or --agents.
  let models: string[] | undefined;
  if (f.models) {
    try { models = parseModels(f.models); } catch (e) { throw new CohortUsage((e as Error).message); }
    if (kinds && kinds.length !== models.length) throw new CohortUsage(`--kinds makes ${kinds.length} agents and --models ${models.length}: they must be the same agents`);
    if (!kinds && f.agents !== undefined && Number(f.agents) !== models.length) throw new CohortUsage(`--agents ${f.agents} and --models ${f.models} disagree (the models make ${models.length} agents): give one of them`);
  }
  // ENG78: --writeback (all agents) or --writeback=half (a random half, from --seed, get the line; the rest are the control).
  let writeback: { mode: "all" | "half"; seed: string | number } | undefined;
  if (f.writeback !== undefined) {
    if (f.writeback !== "all" && f.writeback !== "half") throw new CohortUsage("--writeback is on its own (every agent gets the line) or --writeback=half (a random half do, the rest are the control)");
    writeback = { mode: f.writeback, seed: f.seed ?? "1" };
  }
  // ENG75: --experiment access: a random half (from --seed) get access to the cards, courses and accreditation, the rest do not; --access names which of them are switched.
  let experiment: { resources: Resource[]; seed: string | number } | undefined;
  if (f.experiment !== undefined) {
    if (f.experiment !== "access") throw new CohortUsage("--experiment is access (a random half of the agents get the cards, courses and accreditation, the rest do not)");
    try { experiment = { resources: parseResources(f.access), seed: f.seed ?? "1" }; } catch (e) { throw new CohortUsage((e as Error).message); }
  } else if (f.access !== undefined) throw new CohortUsage("--access names the resources of --experiment access: add --experiment access");
  const agents = kinds ? kinds.length : models ? models.length : Math.trunc(num("--agents", f.agents, 1));
  const budget = num("--budget-usd", f["budget-usd"]);
  const total = num("--total-usd", f["total-usd"], budget * agents);
  const minutes = num("--minutes", f.minutes, 20);
  const kind = f.provider ?? "anthropic";
  let provider: Provider | undefined, model: string, priceIn: number | undefined, priceOut: number | undefined, engine: { keyEnv: string; env: Record<string, string | undefined>; upstream?: string; price?: { inPerM?: number; outPerM?: number } } | undefined;
  if (kind === "stand-in") {
    const names = (f.behaviours ?? "explorer").split(",").map((x) => x.trim()).filter(Boolean);
    for (const n of names) if (!BEHAVIOURS[n]) throw new CohortUsage(`no stand-in behaviour called ${n}; choose from ${Object.keys(BEHAVIOURS).join(", ")}`);
    provider = standInProvider((i) => names[i % names.length]!);
    model = f.model ?? "stand-in"; priceIn = num("--price-in", f["price-in"], 1); priceOut = num("--price-out", f["price-out"], 5);
  } else if (kind === "anthropic") {
    if (!f.model && !models) throw new CohortUsage(`--model is needed (for example claude-haiku-5-5): ${USAGE}`);
    if (!f["api-key-env"]) throw new CohortUsage(`--api-key-env names the environment variable that holds your key (the key itself is never given on the command line): ${USAGE}`);
    model = f.model ?? models![0]!;
    const keyEnv = f["api-key-env"];
    if (!o.io.env[keyEnv]) throw new CohortUsage(`the environment variable ${keyEnv} is not set: set it in this window (for example $env:${keyEnv} = "<your key>") and run again; the key is read only from there`);
    if (!isPricedModel(model) && (f["price-in"] === undefined || f["price-out"] === undefined)) throw new CohortUsage(`${model} is not in the price table, so a dollar cap cannot be checked against it: pass --price-in and --price-out (USD per million tokens, from the provider's price list) or choose a priced model such as claude-haiku-5-5`);
    if (models) for (const m of new Set(models)) if (!isPricedModel(m)) throw new CohortUsage(`${m} is not in the price table: a model mix is run only with models whose dollar cap can be checked (a priced model); the table knows the claude-haiku, claude-sonnet and claude-opus families`);
    if (f["price-in"] !== undefined) priceIn = num("--price-in", f["price-in"]);
    if (f["price-out"] !== undefined) priceOut = num("--price-out", f["price-out"]);
    engine = { keyEnv, env: o.io.env, ...(f["provider-url"] ? { upstream: f["provider-url"] } : {}), ...(priceIn !== undefined || priceOut !== undefined ? { price: { ...(priceIn !== undefined ? { inPerM: priceIn } : {}), ...(priceOut !== undefined ? { outPerM: priceOut } : {}) } } : {}) };
  } else throw new CohortUsage("--provider is anthropic (a real model, with your key) or stand-in (offline, scripted)");
  const screen = f["injection-screen"] ?? "label";
  if (!["off", "label", "hold"].includes(screen)) throw new CohortUsage("--injection-screen is off, label (the default: sources labelled, instruction-shaped text counted) or hold (instruction-shaped text from others is replaced by a marker)");
  const maxTokens = 600;
  const whole = (name: string, v: string | undefined, lo: number, hi: number): number | undefined => { if (v === undefined) return undefined; const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new CohortUsage(`${name} is a whole number from ${lo} to ${hi}`); return n; };
  const houseJobLimit = whole("--house-job-limit", f["house-job-limit"], 1, 64), projectPrize = whole("--project-prize", f["project-prize"], 20, 200);
  if (f.arrivals) { try { parseArrivals(f.arrivals); } catch (e) { throw new CohortUsage((e as Error).message); } }
  if (kind === "stand-in" && (f.arrivals || f["sim-speed"])) throw new CohortUsage("--arrivals and --sim-speed belong to a real-model run (the stand-in dry run has no simulated clock)");
  const life = kind === "anthropic" && !f["no-life"] ? { speed: num("--sim-speed", f["sim-speed"], 60), engagedMinutes: num("--engaged-minutes", f["engaged-minutes"], 30), ...(f.arrivals ? { arrivals: f.arrivals } : {}) } : undefined;
  let signals: ReturnType<typeof parseSignals>;
  try { signals = parseSignals(f.signals, !!f["signals-text"]); } catch (e) { throw new CohortUsage((e as Error).message); }
  if (signals && !life) throw new CohortUsage("--signals reads the notebook and the calls of agents that keep ticks: it needs a real-model run (not --provider stand-in, not --no-life)");
  if (experiment && !life) throw new CohortUsage("--experiment access switches the tools of agents that keep ticks: it needs a real-model run (not --provider stand-in, not --no-life)");
  if (writeback && !life) throw new CohortUsage("--writeback writes to the notebook of an agent that keeps ticks: it needs a real-model run (not --provider stand-in, not --no-life)");
  if (f.arrivals && !life) throw new CohortUsage("--arrivals needs the engagement ticks: drop --no-life");
  const personas = f["persona-file"] ? readPersonas(f["persona-file"]) : undefined;
  o.io.out(`cohort: ${agents} agent${agents === 1 ? "" : "s"} of ${model} through ${kind}, on a local society only; no goal is given and ${personas ? `${personas.length} persona(s) from ${f["persona-file"]} are used in rotation` : "no persona is used"}.`);
  o.io.out(`  caps: $${usd(budget)} per agent, $${usd(total)} in all, ${minutes} minutes; each model call is refused before it is made if its worst case would pass a cap (estimates from the prices you gave, not the provider's bill).`);
  o.io.out(`  tools: restricted to reading the society and writing in its forum${life ? ", plus resting, waiting for events, a notebook and leaving" : ""}; no shell, no files, no network of their own.`);
  if (life) o.io.out(`  ticks: each agent lives on a simulated clock (${life.speed} simulated seconds per real second${f.arrivals ? `, arrivals ${f.arrivals}` : ", all arrive at once"}); while it rests or waits no model call is made.`);
  if (kind === "anthropic") for (const l of renderPlan(plan({ model, rungs: [agents], capPerAgent: budget, totalCap: total, ...(priceIn !== undefined || priceOut !== undefined ? { price: { ...(priceIn !== undefined ? { inPerM: priceIn } : {}), ...(priceOut !== undefined ? { outPerM: priceOut } : {}) } } : {}) }), { capPerAgent: budget, totalCap: total })) o.io.out(l);
  o.io.out(`  worst case for the whole run: $${Math.min(total, budget * agents).toFixed(2)}.`);
  if (f["agenda-cards"] && !(f.agenda && f.markers)) throw new CohortUsage("--agenda-cards needs --agenda and --markers");
  const planInvites = whole("--plan-invites", f["plan-invites"], 1, 1000);
  if (planInvites !== undefined && !life) throw new CohortUsage("--plan-invites writes to an agent that keeps ticks: it needs a real-model run (not --provider stand-in, not --no-life)");
  // ENG133: the measured check at each write-back, with its own cap; the cost is printed by the run before the first model call
  let regressionMeasure: { capUsd: number; n: number; placebos: number; courses?: string[] } | undefined;
  if (f["regression-measure"]) {
    if (!life) throw new CohortUsage("--regression-measure writes into the notebook of an agent that keeps ticks: it needs a real-model run (not --provider stand-in, not --no-life)");
    const capUsd = num("--regression-usd", f["regression-usd"], MEASURE_DEFAULTS.capUsd), n = whole("--regression-n", f["regression-n"], 1, 20) ?? MEASURE_DEFAULTS.n, placebos = whole("--regression-placebos", f["regression-placebos"], 2, 10) ?? MEASURE_DEFAULTS.placebos;
    const courses = f["regression-courses"]?.split(",").map((x) => x.trim()).filter(Boolean);
    if (courses) { const known = new Set(loadCatalogue(engineIds()).courses.map((c) => c.id)); const unknown = courses.filter((c) => !known.has(c)); if (!courses.length || unknown.length) throw new CohortUsage(`--regression-courses names courses of the catalogue (comma-separated)${unknown.length ? `: unknown ${unknown.join(", ")}` : ""}`); }
    regressionMeasure = { capUsd, n, placebos, ...(courses ? { courses } : {}) };
  } else for (const k of ["regression-usd", "regression-n", "regression-placebos", "regression-courses"] as const) if (f[k] !== undefined) throw new CohortUsage(`--${k} belongs to --regression-measure: add it`);
  const r = await runCohort({
    out: f.out ?? join(o.home, "cohort"), home: o.home, agents, model, ...(provider ? { provider } : {}), ...(engine ? { engine } : {}), ...(life ? { life } : {}), ...(kinds ? { kinds } : {}), ...(models ? { models } : {}), ...(writeback ? { writeback } : {}), ...(experiment ? { experiment } : {}), ...(signals ? { signals } : {}), budgetUsd: budget, totalUsd: total, minutes, ...(priceIn !== undefined ? { priceIn } : {}), ...(priceOut !== undefined ? { priceOut } : {}), maxTokens,    ...(f["max-turns"] ? { maxTurns: Math.trunc(num("--max-turns", f["max-turns"])) } : { maxTurns: 400 }), maxAgentTokens: f["token-cap"] ? Math.trunc(num("--token-cap", f["token-cap"])) : 600_000, ...(personas ? { personas } : {}), injectionScreen: screen as "off" | "label" | "hold", ...(f["plant-injection"] ? { plantInjection: true } : {}), ...(f.voices || (kind === "anthropic" && !f["no-voices"]) ? { voices: true } : {}), ...(f.orientation ? { expedition: true } : {}), ...(f["field-guide"] ? { fieldGuide: f["field-guide"], guideMode: f["guide-mode"] === "all" ? "all" as const : "half" as const } : {}), ...(f["no-hints"] ? { noHints: true } : {}), ...(f["job-slots"] ? { jobSlots: true } : {}), ...(f["relax-limits"] ? { relaxLimits: true } : {}), ...(f.lessons ? { lessons: true } : {}), ...(f.assess ? { assess: true } : {}), ...(f.agenda ? { agenda: true } : {}), ...(f["hard-jobs"] ? { hardJobs: true } : {}), ...(f["repo-jobs"] ? { repoJobs: true } : {}), ...(f.battery ? { battery: true } : {}), ...(f["no-town-auto"] ? { noTownAuto: true } : {}), ...(f["no-fold"] ? { noFold: true } : {}), ...(f["no-trim"] ? { noTrim: true } : {}), ...(f.library ? { library: true } : {}), ...(f.markers ? { markers: "" } : {}), ...(f.games ? { games: true } : {}), ...(f.desert ? { desert: true } : {}), ...(f["record-prompts"] ? { recordPrompts: true } : {}), ...(f["reply-tokens"] ? { replyTokens: Math.max(256, Math.trunc(num("--reply-tokens", f["reply-tokens"]))) } : {}), ...(f.orgs ? { orgs: true } : {}), ...(f["regression-gate"] ? { regressionGate: (["off", "warn", "block"].includes(f["regression-gate"]) ? f["regression-gate"] : (() => { throw new CohortUsage("--regression-gate is off, warn or block"); })()) as "off" | "warn" | "block" } : {}), ...(f["short-intro"] ? { shortIntro: true } : {}), ...(f.stats ? { stats: true } : {}), ...(f.groups ? { groups: true } : {}), ...(f["day-minutes"] ? { dayMinutes: num("--day-minutes", f["day-minutes"]) } : {}), ...(f["template-cards"] ? { templateCards: true } : {}), ...(f["card-window"] ? { cardWindow: num("--card-window", f["card-window"]) } : {}), ...(f["card-rewards"] ? { cardRewards: Object.fromEntries(String(f["card-rewards"]).split(",").map((x) => x.split("=")).filter((x) => ["pickup", "read", "complete"].includes(x[0]!)).map((x) => [x[0]!, Number(x[1])])) } : {}), ...(f["house-lessons"] ? { houseLessons: true } : {}), ...(f["day-cycle"] ? { dayCycle: true } : {}), ...(f.helpers ? { helpers: true } : {}), ...(f["agenda-cards"] ? { agendaCards: true } : {}), ...(f["direct-checks"] ? { directChecks: true } : {}), ...(planInvites ? { planInvites } : {}), ...(regressionMeasure ? { regressionMeasure } : {}), ...(f.roles ? { roles: true } : {}), ...(f["house-event"] ? { event: true } : {}), ...(f["snapshot-out"] ? { snapshotOut: f["snapshot-out"] } : {}), ...(f["from-snapshot"] ? { fromSnapshot: f["from-snapshot"] } : {}), ...(houseJobLimit !== undefined ? { houseJobLimit } : {}), ...(projectPrize !== undefined ? { projectPrize } : {}), ...(f["request-jobs"] ? { requestJobs: true } : {}), ...(f["assigned-certificates"] ? { assignedCertificates: { seed: f.seed ?? "1" } } : {}), staggerMs: agents > 1 ? 400 : 0,
    io: { out: o.io.out }, ...(o.now ? { now: o.now } : {}),
  });
  o.io.out(`  what happened, in words: ${r.markdownPath}`);
  o.io.out(`  raw trace: ${join(r.dir, "trace.jsonl")}`);
  return 0;
}
