/**
 * Following a cohort run on the society map (register rows DK730, DK731; docs/society-map-run.md): the run's trace and log are read as they grow, and a server on this computer only (127.0.0.1) serves the page and the
 * feed. It serves two things and no file of the run: the page, and `/data`. A request that names another host is refused, so a web page elsewhere cannot read the feed through the browser.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import { MapBuilder, type MapData, type MapOptions } from "./map-data.ts";
import { renderMapPage, type MapPageOptions } from "./map-page.ts";

/** The whole new lines of a file that is being written, each once; a half-written last line waits for its end. A file that shrank was replaced: `reset` says so and it is read again from its start. */
export class Tail {
  private offset = 0;
  private carry = "";
  private decoder = new StringDecoder("utf8");
  readonly path: string;
  constructor(path: string) { this.path = path; }
  read(): { lines: string[]; reset: boolean } {
    if (!existsSync(this.path)) return { lines: [], reset: false };
    const size = statSync(this.path).size;
    let reset = false;
    if (size < this.offset) { this.offset = 0; this.carry = ""; this.decoder = new StringDecoder("utf8"); reset = true; }
    if (size === this.offset) return { lines: [], reset };
    const fd = openSync(this.path, "r");
    try {
      const chunks: string[] = [];
      const buf = Buffer.alloc(1 << 16);
      while (this.offset < size) {
        const got = readSync(fd, buf, 0, Math.min(buf.length, size - this.offset), this.offset);
        if (got <= 0) break;
        this.offset += got;
        chunks.push(this.decoder.write(buf.subarray(0, got)));
      }
      const parts = (this.carry + chunks.join("")).split("\n");
      this.carry = parts.pop() ?? "";
      return { lines: parts, reset };
    } finally { closeSync(fd); }
  }
}

/** The folder of a run: the folder given, or, when it holds runs of its own (an --out folder), the newest of them. */
export function runFolderOf(dir: string): string {
  if (existsSync(join(dir, "trace.jsonl")) || !existsSync(dir)) return dir;
  const runs = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith("cohort-") && existsSync(join(dir, e.name, "trace.jsonl"))).map((e) => e.name).sort();
  return runs.length ? join(dir, runs[runs.length - 1]!) : dir;
}

/** A run followed: `update` reads what is new; `version` grows each time something changed. */
export class RunFollower {
  readonly dir: string;
  version = 0;
  private builder: MapBuilder;
  private readonly opts: MapOptions;
  private trace: Tail;
  private log: Tail;
  private reportRead = false;
  constructor(dir: string, opts: MapOptions = {}) { this.dir = dir; this.opts = opts; this.builder = new MapBuilder(opts); this.trace = new Tail(join(dir, "trace.jsonl")); this.log = new Tail(join(dir, "society", "log", "log.ndjson")); }
  update(): boolean {
    let t = this.trace.read(), l = this.log.read();
    if (t.reset || l.reset) {
      this.builder = new MapBuilder(this.opts); this.reportRead = false;
      this.trace = new Tail(this.trace.path); this.log = new Tail(this.log.path);
      t = this.trace.read(); l = this.log.read();
    }
    for (const line of t.lines) this.builder.addTrace(line);
    for (const line of l.lines) this.builder.addLog(line);
    let changed = t.lines.length > 0 || l.lines.length > 0;
    const report = join(this.dir, "report.md");
    if (!this.reportRead && existsSync(report)) { this.builder.noteReport(readFileSync(report, "utf8")); this.reportRead = true; changed = true; }
    if (changed) this.version++;
    return changed;
  }
  /** The feed, or undefined while the run has not written its start line. */
  data(): MapData | undefined { try { return this.builder.data(); } catch { return undefined; } }
}

export interface MapServer { url: string; port: number; follower: RunFollower; server: Server; close(): Promise<void> }

const HEADERS = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cross-origin-resource-policy": "same-origin" };

/** Serves the map of a run on 127.0.0.1 (port 0 takes a free one). */
export async function serveMap(dir: string, o: { port?: number; page?: Omit<MapPageOptions, "live" | "version">; minUpdateMs?: number; data?: MapOptions } = {}): Promise<MapServer> {
  const follower = new RunFollower(dir, o.data);
  follower.update();
  if (!follower.data()) throw new Error(`${join(dir, "trace.jsonl")} holds no run yet: start the cohort run first`);
  let last = Date.now();
  const refresh = () => { if (Date.now() - last >= (o.minUpdateMs ?? 300)) { follower.update(); last = Date.now(); } };
  const send = (res: ServerResponse, status: number, type: string, body: string) => { res.writeHead(status, { ...HEADERS, "content-type": type, "content-length": Buffer.byteLength(body) }); res.end(body); };
  let port = 0;
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    try {
      const host = String(req.headers.host ?? "").toLowerCase();
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, "text/plain; charset=utf-8", "this server answers only on its own local address\n");
      if (req.method !== "GET") return send(res, 405, "text/plain; charset=utf-8", "only GET\n");
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      if (url.pathname === "/") { refresh(); return send(res, 200, "text/html; charset=utf-8", renderMapPage(follower.data()!, { ...o.page, live: true, version: follower.version })); }
      if (url.pathname === "/data") {
        refresh();
        const seen = Number(url.searchParams.get("v") ?? "-1");
        return send(res, 200, "application/json; charset=utf-8", JSON.stringify(seen === follower.version ? { version: follower.version } : { version: follower.version, data: follower.data() }));
      }
      return send(res, 404, "text/plain; charset=utf-8", "the map is at /\n");
    } catch (e) { return send(res, 500, "text/plain; charset=utf-8", `the map could not be made: ${(e as Error).message}\n`); }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(o.port ?? 0, "127.0.0.1", () => { server.off("error", reject); resolve(); }); });
  port = (server.address() as { port: number }).port;
  return { url: `http://127.0.0.1:${port}/`, port, follower, server, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) };
}
