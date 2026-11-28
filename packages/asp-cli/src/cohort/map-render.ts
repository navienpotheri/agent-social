/**
 * The video and the still of the society map (register rows DK730, DK731; docs/society-map-run.md): a headless copy of a browser installed on this computer (Edge or Chrome, with a profile of its own that is deleted
 * after) draws the page's own frames, and ffmpeg makes the MP4. The browser opens only the page file written for it (whose content policy forbids any request), and nothing is sent anywhere. Both programs are
 * the owner's own installs: nothing is downloaded.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const INTRO_S = 3;
export const OUTRO_S = 7;
export const DEFAULT_VIDEO_S = 58;
/** H.264 that social sites take: yuv420p with the limited colour range (the frames come as full-range JPEG) and the index at the front. */
export const VIDEO_ARGS = ["-vf", "scale=in_color_matrix=bt601:out_color_matrix=bt709:in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "22", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart"];

/** The seconds of replay inside a video of `total` seconds (the rest is the opening card and the held counts). */
export const storySeconds = (total: number): number => Math.max(5, total - INTRO_S - OUTRO_S);

const onPath = (names: string[], env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | undefined => {
  for (const dir of String(env["PATH"] ?? env["Path"] ?? "").split(delimiter).filter(Boolean)) for (const n of names) for (const ext of platform === "win32" ? [".exe", ""] : [""]) { const p = join(dir, n + ext); if (existsSync(p)) return p; }
  return undefined;
};

/** The browser to draw with: the one named, ASP_BROWSER, or an installed Edge or Chrome. */
export function findBrowser(explicit?: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (p: string) => boolean = existsSync): string | undefined {
  const named = explicit ?? env["ASP_BROWSER"];
  if (named) return exists(named) ? named : undefined;
  const known: string[] = [];
  if (platform === "win32") for (const base of [env["ProgramFiles(x86)"], env["ProgramFiles"], env["LOCALAPPDATA"]]) { if (!base) continue; known.push(join(base, "Microsoft", "Edge", "Application", "msedge.exe"), join(base, "Google", "Chrome", "Application", "chrome.exe")); }
  else if (platform === "darwin") known.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Chromium.app/Contents/MacOS/Chromium");
  return known.find(exists) ?? onPath(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "msedge", "chrome"], env, platform);
}

export function findFfmpeg(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const p = explicit ?? env["ASP_FFMPEG"] ?? "ffmpeg";
  const r = spawnSync(p, ["-version"], { stdio: "ignore", env });
  return r.status === 0 ? p : undefined;
}

/** A connection to the browser's own debugging socket (only as much of it as drawing needs). */
class Devtools {
  private next = 0;
  private readonly waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; timer: NodeJS.Timeout }>();
  private readonly ws: WebSocket;
  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev: MessageEvent) => {
      const m = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message: string } };
      const w = m.id === undefined ? undefined : this.waiting.get(m.id);
      if (!w) return;
      this.waiting.delete(m.id!); clearTimeout(w.timer);
      if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result);
    });
    ws.addEventListener("close", () => { for (const w of this.waiting.values()) { clearTimeout(w.timer); w.no(new Error("the browser closed")); } this.waiting.clear(); });
  }
  static async open(url: string): Promise<Devtools> {
    const ws = new WebSocket(url);
    await new Promise<void>((ok, no) => { ws.addEventListener("open", () => ok(), { once: true }); ws.addEventListener("error", () => no(new Error("the browser's debugging socket did not open")), { once: true }); });
    return new Devtools(ws);
  }
  send<T = any>(method: string, params: Record<string, unknown> = {}, sessionId?: string, timeoutMs = 60_000): Promise<T> {
    const id = ++this.next;
    return new Promise<T>((ok, no) => {
      const timer = setTimeout(() => { this.waiting.delete(id); no(new Error(`the browser did not answer ${method}`)); }, timeoutMs);
      this.waiting.set(id, { ok, no, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  close(): void { try { this.ws.close(); } catch { /* already closed */ } }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function portOf(profile: string, child: ChildProcess): Promise<{ port: number; path: string }> {
  const file = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 300; i++) {
    if (existsSync(file)) { const [port, path] = readFileSync(file, "utf8").split(/\r?\n/); if (port && path) return { port: Number(port), path }; }
    if (child.exitCode !== null) throw new Error(`the browser stopped at once (exit ${child.exitCode})`);
    await sleep(100);
  }
  throw new Error("the browser did not start its debugging port in 30 seconds");
}

const gone = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
const exited = async (c: ChildProcess, ms: number) => { if (!gone(c)) await Promise.race([once(c, "exit"), sleep(ms)]); };
/** Ends a program and the programs it started (a browser has many: ending only the first leaves the others holding its files). */
export function endTree(c: ChildProcess, platform: NodeJS.Platform = process.platform, run: typeof spawnSync = spawnSync): void {
  if (gone(c) || c.pid === undefined) return;
  if (platform === "win32") run("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore", timeout: 10_000 });
  else { try { process.kill(-c.pid, "SIGKILL"); } catch { c.kill("SIGKILL"); } }
}

export interface RenderOptions {
  html: string;
  /** The MP4 to write. */
  video?: string;
  /** The PNG to write. */
  still?: string;
  /** The run time of the still, in seconds; absent: the end of the run. */
  atSeconds?: number;
  /** 9:16 (1080 by 1920) instead of 16:9 (1920 by 1080). */
  portrait?: boolean;
  /** The length of the video, seconds. */
  seconds?: number;
  fps?: number;
  browser?: string;
  ffmpeg?: string;
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
}

/** A page opened in a headless copy of the browser: `evaluate` runs an expression in it; `close` ends the browser and removes its temporary folder. */
export interface MapPageHandle { evaluate: <T>(expression: string) => Promise<T>; close: () => Promise<void> }
export async function openMapPage(browser: string, html: string): Promise<MapPageHandle> {
  const work = mkdtempSync(join(tmpdir(), "asp-map-render-"));
  const profile = join(work, "profile"), page = join(work, "map.html");
  mkdirSync(profile);
  writeFileSync(page, html);
  // Its own process group outside Windows, so that the whole browser can be ended together.
  const child = spawn(browser, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--disable-default-apps", "--disable-gpu", "--mute-audio", "--hide-scrollbars", "about:blank"], { stdio: "ignore", detached: process.platform !== "win32" });
  let tools: Devtools | undefined;
  const close = async () => {
    // Ask the browser to close, give it time, then end it with everything it started; the temporary folder is removed without blocking, and a file still held stays in it.
    if (tools) { await tools.send("Browser.close", {}, undefined, 5_000).catch(() => undefined); tools.close(); }
    await exited(child, 10_000);
    endTree(child);
    await exited(child, 5_000);
    child.unref();
    await Promise.race([rm(work, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => undefined), sleep(20_000)]);
  };
  try {
    const { port, path } = await portOf(profile, child);
    tools = await Devtools.open(`ws://127.0.0.1:${port}${path}`);
    const { targetId } = await tools.send<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await tools.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    await tools.send("Page.enable", {}, sessionId);
    await tools.send("Page.navigate", { url: pathToFileURL(page).href }, sessionId);
    const evaluate = async <T>(expression: string): Promise<T> => {
      const r = await tools!.send<{ result: { value?: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }>("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
      if (r.exceptionDetails) throw new Error(`the page failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
      return r.result.value as T;
    };
    let ready = false;
    for (let i = 0; i < 200 && !ready; i++) { ready = await evaluate<boolean>("!!window.AspRender").catch(() => false); if (!ready) await sleep(100); }
    if (!ready) throw new Error("the page did not become ready to draw");
    return { evaluate, close };
  } catch (e) { await close(); throw e; }
}

export async function renderMap(o: RenderOptions): Promise<{ frames: number; videoSeconds: number }> {
  const env = o.env ?? process.env, log = o.log ?? (() => undefined);
  const browser = findBrowser(o.browser, env);
  if (!browser) throw new Error("no Edge or Chrome was found to draw with: give --browser <path to the program>, or set ASP_BROWSER (the page itself can also save a PNG and record a video: open it in your browser)");
  const ffmpeg = o.video ? findFfmpeg(o.ffmpeg, env) : undefined;
  if (o.video && !ffmpeg) throw new Error("ffmpeg was not found: install it or give --ffmpeg <path to the program> (the page itself can also record a video: open it in your browser)");
  const fps = o.fps ?? 30, total = o.seconds ?? DEFAULT_VIDEO_S, width = o.portrait ? 1080 : 1920, height = o.portrait ? 1920 : 1080;
  const pageHandle = await openMapPage(browser, o.html);
  const { evaluate } = pageHandle;
  try {
    const prepared = await evaluate<{ duration: number }>(`window.AspRender.prepare(${JSON.stringify({ layout: o.portrait ? "tall" : "wide", width, height, seconds: storySeconds(total), intro: INTRO_S, outro: OUTRO_S })})`);
    const bytesOf = (url: string) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    let frames = 0;
    if (o.video) {
      mkdirSync(dirname(resolve(o.video)), { recursive: true });
      const ff = spawn(ffmpeg!, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-", ...VIDEO_ARGS, "-r", String(fps), "-an", resolve(o.video)], { stdio: ["pipe", "ignore", "pipe"] });
      let errors = "", failed: Error | undefined;
      ff.stderr!.on("data", (d) => { errors = (errors + String(d)).slice(-2000); });
      ff.on("error", (e) => { failed = e; });
      ff.stdin!.on("error", (e) => { failed ??= e; });
      const done = new Promise<number>((ok) => ff.on("close", (c) => ok(c ?? 1)));
      const count = Math.round(prepared.duration * fps);
      for (let i = 0; i < count; i++) {
        const frame = bytesOf(await evaluate<string>(`window.AspRender.frame(${(i / fps).toFixed(4)}, "jpeg")`));
        if (failed || ff.exitCode !== null) break;
        if (!ff.stdin!.write(frame)) await Promise.race([once(ff.stdin!, "drain"), done]);
        frames++;
        if (i % (fps * 5) === 0) log(`  drawing ${Math.round(i / fps)} of ${Math.round(prepared.duration)} seconds`);
      }
      ff.stdin!.end();
      const code = await done;
      if (code !== 0 || failed) throw new Error(`ffmpeg failed (exit ${code}): ${failed?.message ?? errors.trim()}`);
    }
    if (o.still) {
      mkdirSync(dirname(resolve(o.still)), { recursive: true });
      writeFileSync(resolve(o.still), bytesOf(await evaluate<string>(`window.AspRender.still(${o.atSeconds === undefined ? "null" : Number(o.atSeconds)})`)));
    }
    return { frames, videoSeconds: prepared.duration };
  } finally { await pageHandle.close(); }
}
