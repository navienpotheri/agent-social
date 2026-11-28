/**
 * `asp society cohort map <run-dir>` (register rows DK730, DK731; docs/society-map-run.md): the page of a cohort run's society map, a server that follows a run that is still writing its trace, and the video and still
 * made from the same feed. It reads the run folder and writes only the files it is asked for. Credits are mock accounting entries, not money.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { mapDataOf, totalsOf, type MapData, type MapOptions } from "./map-data.ts";
import { headlineOf, type Headline } from "./map-headline.ts";
import { EXCERPT } from "./map-text.ts";
import { renderMapPage, type MapPageOptions } from "./map-page.ts";
import { DEFAULT_VIDEO_S, renderMap, storySeconds, type RenderOptions } from "./map-render.ts";
import { runFolderOf, serveMap } from "./map-serve.ts";

export class MapUsage extends Error {}
export const MAP_USAGE = "asp society cohort map <run-dir> [--out <file.html>] [--serve [--port <n>]] [--video <file.mp4>] [--still <file.png> [--at <mm:ss>]] [--messages] [--no-agent-jobs-tile] [--seconds <video length, default 58>] [--portrait] [--title <text>] [--subtitle <text>] [--browser <path>] [--ffmpeg <path>]";
export const DEFAULT_MAP_PORT = 8791;

export interface MapFlags { out?: string; serve?: boolean; port?: string; video?: string; still?: string; at?: string; seconds?: string; portrait?: boolean; title?: string; subtitle?: string; browser?: string; ffmpeg?: string; messages?: boolean; "no-agent-jobs-tile"?: boolean }
export interface MapIo { out: (l: string) => void; err: (l: string) => void; env: NodeJS.ProcessEnv; cwd: string }
export interface MapHooks { render?: (o: RenderOptions) => Promise<{ frames: number; videoSeconds: number }>; /** Ends the server (a test); without it the server runs until the command is stopped. */ until?: Promise<unknown> }

/** A time of the run as mm:ss or as seconds. */
export function parseAt(s: string): number {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(s.trim());
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  if (/^\d+(\.\d+)?$/.test(s.trim())) return Number(s);
  throw new MapUsage(`--at takes a time of the run as mm:ss (for example 12:30) or in seconds, not ${JSON.stringify(s)}`);
}

/** The words of this computer that no excerpt may show: the user name and the name of the home folder. */
export function personalWords(): string[] {
  const words = [basename(homedir())];
  try { words.push(userInfo().username); } catch { /* no user entry */ }
  return [...new Set(words.filter(Boolean))];
}

export type RunData = MapData & { full?: Headline };

/** The feed of a finished (or half-written) run folder, with the headline numbers of its report. */
export function readRun(dir: string, opts: MapOptions = {}): RunData {
  const trace = join(dir, "trace.jsonl"), log = join(dir, "society", "log", "log.ndjson"), report = join(dir, "report.md"), json = join(dir, "report.json");
  if (!existsSync(trace)) throw new MapUsage(`${trace} does not exist: give the folder of a cohort run (it holds trace.jsonl)\n${MAP_USAGE}`);
  const md = existsSync(report) ? readFileSync(report, "utf8") : undefined;
  let data: MapData;
  try {
    data = mapDataOf({ trace: readFileSync(trace, "utf8"), ...(existsSync(log) ? { log: readFileSync(log, "utf8") } : {}), ...(md ? { report: md } : {}) }, opts);
  } catch (e) { throw new MapUsage(`${trace} holds no run: ${(e as Error).message}`); }
  let parsed: unknown;
  try { parsed = existsSync(json) ? JSON.parse(readFileSync(json, "utf8")) : undefined; } catch { parsed = undefined; }
  const full = headlineOf(data, { ...(md ? { md } : {}), ...(parsed ? { json: parsed } : {}) });
  const { from: _from, differences: _differences, ...numbers } = full;
  // The numbers go with the feed (the end card draws them); where each came from stays here, for the list the owner reads.
  const out: RunData = { ...data, headline: numbers };
  Object.defineProperty(out, "full", { value: full, enumerable: false });
  return out;
}

/** The list of every message and post the map can show, for the owner to read before posting. */
export function messageList(d: RunData, shown: string): string {
  const talk = d.events.filter((e): e is Extract<MapData["events"][number], { k: "msg" | "post" }> => (e.k === "msg" || e.k === "post") && !!e.text);
  const name = (w: number | "house") => (w === "house" ? "house" : d.agents[w - 1]?.handle ?? `agent ${w}`);
  const removed = talk.reduce((n, e) => n + (e.removed ?? 0), 0);
  const at = (t: number) => `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
  const lines = [
    `Every message and forum post shown in ${shown}. Read this before you post it.`,
    `Run ${d.run} (a local ${d.scripted ? "scripted stand-in" : "test"} run). Each text is cut to at most ${EXCERPT} characters (… marks a cut); the speech bubbles show the beginning of the same words.`,
    `Anything that looked like a key, a token, an identifier, an address or a personal detail was replaced by [removed] (${removed} replacement${removed === 1 ? "" : "s"}).`,
    `${talk.filter((e) => e.k === "msg").length} direct messages and ${talk.filter((e) => e.k === "post").length} forum posts.`,
    "",
  ];
  if (d.full) {
    lines.push("The numbers on the end card (report: read from the run's report; counted: counted from the same records):");
    for (const [k, v] of Object.entries(d.full)) if (k !== "from" && k !== "differences") lines.push(`  ${k}: ${v} (${d.full.from[k] ?? "counted"})`);
    for (const x of d.full.differences) lines.push(`  DIFFERENCE ${x}`);
    lines.push("");
  }
  for (const e of talk) lines.push(`${at(e.t)}  ${name(e.a)} -> ${e.k === "post" ? "Forum" : name(e.to)}${e.k === "msg" && e.reply ? " (reply)" : ""}${e.removed ? ` [${e.removed} removed]` : ""}\n    ${e.text}`);
  return lines.join("\n") + "\n";
}

const summary = (d: MapData): string => {
  const t = totalsOf(d);
  return `${d.agents.length} agents${d.scripted ? " (scripted stand-ins)" : ` (${d.models.join(", ")})`}, ${Math.round(d.lengthS / 60)} minutes${d.finished ? "" : " so far"}: ${t.jobsPosted} jobs posted (${t.jobsByAgents} by agents), ${t.delivered} delivered and ${t.paid} paid by agents (${t.creditsPaid} mock credits), ${t.messages - t.toHouse} messages between agents (${t.toHouse} more to the house), ${t.beacons} beacons and ${t.crossings} crossings, ${t.sittings} course sittings (${t.passes} passed), ${t.refused} calls refused`;
};

export async function mapCmd(runDir: string | undefined, f: MapFlags, io: MapIo, hooks: MapHooks = {}): Promise<number> {
  if (!runDir) throw new MapUsage(MAP_USAGE);
  const dir = runFolderOf(resolve(io.cwd, runDir));
  if (dir !== resolve(io.cwd, runDir)) io.out(`the newest run in that folder: ${dir}`);
  const num = (flag: string, v: string | undefined, def: number, min: number, max: number): number => {
    if (v === undefined) return def;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new MapUsage(`${flag} is a number from ${min} to ${max}, not ${JSON.stringify(v)}`);
    return n;
  };
  const seconds = num("--seconds", f.seconds, DEFAULT_VIDEO_S, 20, 180);
  const port = num("--port", f.port, DEFAULT_MAP_PORT, 0, 65535);
  const at = f.at === undefined ? undefined : parseAt(f.at);
  if (f.at !== undefined && !f.still) throw new MapUsage("--at chooses the time of the still: give --still <file.png> with it");
  const page: Omit<MapPageOptions, "live" | "version"> = { ...(f.title ? { title: f.title } : {}), ...(f.subtitle ? { subtitle: f.subtitle } : {}), ...(f.portrait ? { portrait: true } : {}), seconds: storySeconds(seconds), ...(f["no-agent-jobs-tile"] ? { noAgentJobsTile: true } : {}) };
  const words: MapOptions = f.messages ? { messages: true, personal: personalWords() } : {};

  if (f.serve) {
    if (f.video || f.still || f.out) throw new MapUsage("--serve follows a run in the browser; give --out, --video or --still in a command of their own");
    let server;
    try { server = await serveMap(dir, { port, page, data: words }); } catch (e) {
      if ((e as { code?: string }).code !== "EADDRINUSE" || f.port !== undefined) throw new MapUsage((e as Error).message);
      server = await serveMap(dir, { port: 0, page, data: words });
    }
    io.out(`the map of ${dir}`);
    io.out(`  open ${server.url} in a browser on this computer; it follows the run as the trace grows`);
    io.out("  only this computer can reach it; stop it with Ctrl+C");
    try { await (hooks.until ?? new Promise<void>(() => undefined)); } finally { await server.close(); }
    return 0;
  }

  const data = readRun(dir, words);
  const html = renderMapPage(data, page);
  io.out(summary(data));
  for (const x of data.full?.differences ?? []) io.err(`note: ${x}`);
  const listFor = (file: string) => { const list = `${file.slice(0, file.length - extname(file).length)}.messages.txt`; writeFileSync(list, messageList(data, basename(file))); io.out(`wrote the list of every message shown ${list} (read it before you post)`); };
  const out = f.out ? resolve(io.cwd, f.out) : f.video || f.still ? undefined : join(dir, "map.html");
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html); io.out(`wrote the page ${out} (open it in a browser: play, pause, speed, a time slider, save a PNG, record a video)`); if (f.messages) listFor(out); }
  if (f.video || f.still) {
    const video = f.video ? resolve(io.cwd, f.video) : undefined, still = f.still ? resolve(io.cwd, f.still) : undefined;
    const render = hooks.render ?? renderMap;
    try {
      const r = await render({ html, ...(video ? { video } : {}), ...(still ? { still } : {}), ...(at !== undefined ? { atSeconds: at } : {}), ...(f.portrait ? { portrait: true } : {}), seconds, ...(f.browser ? { browser: f.browser } : {}), ...(f.ffmpeg ? { ffmpeg: f.ffmpeg } : {}), env: io.env, log: io.out });
      if (video) io.out(`wrote the video ${video} (${Math.round(r.videoSeconds)} seconds, ${f.portrait ? "1080 by 1920" : "1920 by 1080"})`);
      if (still) io.out(`wrote the still ${still}${at === undefined ? " (the end of the run)" : ` (minute ${f.at})`}`);
      if (f.messages) listFor(video ?? still!);
    } catch (e) { io.err((e as Error).message); return 1; }
  }
  return 0;
}
