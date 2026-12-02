/**
 * `asp society cohort hub --config <hub.json> [--port 8787]` (open-model strand, UC-2500): one small local server that speaks the Anthropic Messages API and sends each request on to the server that serves the model it names, so
 * that ONE cohort run can mix model families (Claude, DeepSeek, and open models such as Qwen, Gemma and GPT-OSS behind a vLLM or SGLang server). The cohort command is pointed at the hub with `--provider-url http://127.0.0.1:8787`.
 *
 * What it does: reads the request, looks at the `model` field and nothing else, picks the first route whose pattern matches (a pattern is the model name, with `*` standing for any text), and sends the SAME bytes to that route's
 * address plus `/v1/messages`. The answer (status, headers, body, streamed or not) comes back unchanged. `GET /v1/models` lists the routes' patterns; `GET /hub/status` counts requests per route.
 *
 * What it never does: listen on any address but this machine's own (127.0.0.1); change a request body; record, log or count anything about a body; send the caller's own key onward (the key of a route comes from the environment
 * variable the config names, read once at start); print, return or write a key (an error names the variable, never its value); hold a key in the config file (a config with a field other than match, url and keyEnv is refused).
 * Depends on nothing but Node.
 */
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { request as httpsRequest } from "node:https";
import { readFileSync } from "node:fs";
import { CohortUsage } from "./cmd.ts";

export interface HubRoute { match: string; url: string; keyEnv?: string }
export interface HubConfig { routes: HubRoute[] }
export interface HubRouteCount { match: string; requests: number; ok: number; failed: number }
export interface HubStatus { routes: HubRouteCount[]; unknownModel: number; badRequests: number }
export interface Hub { port: number; host: "127.0.0.1"; close: () => Promise<void>; status: () => HubStatus }

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_BODY = 64 * 1024 * 1024;
const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer"]);

const isLoopback = (host: string): boolean => host === "localhost" || host === "::1" || host === "[::1]" || /^127\.\d+\.\d+\.\d+$/.test(host);
const isAnthropicHost = (host: string): boolean => host === "anthropic.com" || host.endsWith(".anthropic.com");
/** The sign-in headers sent to a route: the key as x-api-key, and off the Anthropic host also as a bearer token (the open-model servers and DeepSeek read one or the other); no key, no header. */
export const upstreamAuth = (host: string, key: string | undefined): Record<string, string> => (key ? { "x-api-key": key, ...(isAnthropicHost(host) ? {} : { authorization: `Bearer ${key}` }) } : {});
const patternToRegExp = (p: string): RegExp => new RegExp("^" + p.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");

/** Checks a hub config (already parsed from JSON) and says what is wrong in plain words; it never repeats a value that could be a key. */
export function parseHubConfig(raw: unknown): HubConfig {
  const routes = (raw as { routes?: unknown } | null)?.routes;
  if (!raw || typeof raw !== "object" || Object.keys(raw).some((k) => k !== "routes") || !Array.isArray(routes) || !routes.length) throw new CohortUsage('the hub config is {"routes":[{"match":"claude-*","url":"https://api.anthropic.com","keyEnv":"ANTHROPIC_API_KEY"}, ...]}: a list of at least one route, and nothing else');
  const out: HubRoute[] = [];
  routes.forEach((r: unknown, i: number) => {
    const at = `route ${i + 1}`;
    if (!r || typeof r !== "object" || Array.isArray(r)) throw new CohortUsage(`${at} of the hub config is not an object with match, url and keyEnv`);
    for (const k of Object.keys(r)) if (!["match", "url", "keyEnv"].includes(k)) throw new CohortUsage(`${at} of the hub config has a field "${/^[A-Za-z][A-Za-z0-9_-]{0,30}$/.test(k) ? k : "?"}" that the hub does not know: a route has match, url and keyEnv only (a key is never written in the config: name the environment variable that holds it with keyEnv)`);
    const { match, url, keyEnv } = r as Record<string, unknown>;
    if (typeof match !== "string" || !match.trim()) throw new CohortUsage(`${at} of the hub config needs a "match": the model name it takes, with * for any text (for example claude-* or Qwen/*)`);
    if (typeof url !== "string") throw new CohortUsage(`${at} (${match}) of the hub config needs a "url": where that model's server is (for example http://localhost:30001)`);
    let u: URL;
    try { u = new URL(url); } catch { throw new CohortUsage(`${at} (${match}) has a "url" that is not an address (for example http://localhost:30001 or https://api.anthropic.com)`); }
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new CohortUsage(`${at} (${match}): the url is http or https`);
    if (u.username || u.password || u.search || u.hash) throw new CohortUsage(`${at} (${match}): the url holds no sign-in, query or fragment (a key goes in an environment variable named by keyEnv)`);
    if (keyEnv !== undefined && (typeof keyEnv !== "string" || !ENV_NAME.test(keyEnv))) throw new CohortUsage(`${at} (${match}): keyEnv is the NAME of an environment variable (letters, digits and underscores, for example ANTHROPIC_API_KEY), never the key itself`);
    if (keyEnv === undefined && !isLoopback(u.hostname)) throw new CohortUsage(`${at} (${match}) goes to ${u.host}, which is not on this machine: it needs a keyEnv, the name of the environment variable that holds the key for it`);
    out.push({ match, url: url.replace(/\/+$/, ""), ...(keyEnv ? { keyEnv } : {}) });
  });
  return { routes: out };
}

const send = (res: ServerResponse, status: number, body: unknown): void => { const s = JSON.stringify(body); res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(s) }); res.end(s); };
const fail = (res: ServerResponse, status: number, type: string, message: string): void => send(res, status, { type: "error", error: { type, message } });

/** Starts the hub on 127.0.0.1 (port 0 picks a free one). Keys are read from `env` now, once; a route whose key variable is unset is refused here, naming the variable. */
export async function startHub(o: { config: HubConfig; env: Record<string, string | undefined>; port?: number }): Promise<Hub> {
  const keys: (string | undefined)[] = [];
  for (const r of o.config.routes) {
    const k = r.keyEnv ? o.env[r.keyEnv] : undefined;
    if (r.keyEnv && !k && !isLoopback(new URL(r.url).hostname)) throw new CohortUsage(`the environment variable ${r.keyEnv} is not set, and the route for ${r.match} (${new URL(r.url).host}) needs it: set it in this window and start the hub again; the key is read only from there`);
    keys.push(k || undefined);
  }
  const matchers = o.config.routes.map((r) => patternToRegExp(r.match));
  const counts = o.config.routes.map((r) => ({ match: r.match, requests: 0, ok: 0, failed: 0 }));
  let unknownModel = 0, badRequests = 0;
  const status = (): HubStatus => ({ routes: counts.map((c) => ({ ...c })), unknownModel, badRequests });

  const forward = (idx: number, req: IncomingMessage, res: ServerResponse, body: Buffer): void => {
    const route = o.config.routes[idx]!, target = new URL(route.url + "/v1/messages"), key = keys[idx], c = counts[idx]!;
    c.requests++;
    const h: Record<string, string> = { "content-type": String(req.headers["content-type"] ?? "application/json"), "content-length": String(body.length) };
    for (const k of ["anthropic-version", "anthropic-beta"]) { const v = req.headers[k]; if (typeof v === "string") h[k] = v; }
    Object.assign(h, upstreamAuth(target.hostname, key));
    const doRequest = target.protocol === "https:" ? httpsRequest : httpRequest;
    const up = doRequest(target, { method: "POST", headers: h }, (ur: IncomingMessage) => {
      const rh: IncomingHttpHeaders = {};
      for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k) && v !== undefined) rh[k] = v;
      const st = ur.statusCode ?? 502;
      if (st < 400) c.ok++; else c.failed++;
      res.writeHead(st, rh);
      ur.pipe(res);
      ur.on("error", () => res.destroy());
    });
    up.on("error", (e: NodeJS.ErrnoException) => {
      c.failed++;
      if (!res.headersSent) fail(res, 502, "api_error", `the hub could not get an answer from the server for ${route.match} (${target.host}): ${e.code ?? e.name}`);
      else res.destroy();
    });
    res.on("close", () => { if (!res.writableEnded) up.destroy(); });
    up.end(body);
  };

  const server: Server = createServer((req, res) => {
    const host = String(req.headers.host ?? "");
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return fail(res, 403, "permission_error", "the hub answers only to this machine's own address (127.0.0.1)");
    const path = (req.url ?? "").split("?")[0];
    if (req.method === "GET" && path === "/v1/models") return send(res, 200, { data: o.config.routes.map((r) => ({ type: "model", id: r.match, display_name: r.match })), first_id: o.config.routes[0]!.match, last_id: o.config.routes.at(-1)!.match, has_more: false });
    if (req.method === "GET" && path === "/hub/status") return send(res, 200, status());
    if (req.method !== "POST" || path !== "/v1/messages") return fail(res, 404, "not_found_error", "the hub serves POST /v1/messages, GET /v1/models and GET /hub/status");
    const chunks: Buffer[] = []; let size = 0, tooBig = false;
    req.on("data", (d: Buffer) => { size += d.length; if (size > MAX_BODY) tooBig = true; else chunks.push(d); });
    req.on("error", () => res.destroy());
    req.on("end", () => {
      if (tooBig) { badRequests++; return fail(res, 413, "request_too_large", "the request is larger than the hub takes (64 MB)"); }
      const body = Buffer.concat(chunks);
      let model: unknown;
      try { model = (JSON.parse(body.toString("utf8")) as { model?: unknown }).model; } catch { badRequests++; return fail(res, 400, "invalid_request_error", "the request body is not JSON"); }
      if (typeof model !== "string" || !model) { badRequests++; return fail(res, 400, "invalid_request_error", 'the request has no "model": the hub picks the server from it'); }
      const idx = matchers.findIndex((m) => m.test(model as string));
      if (idx < 0) { unknownModel++; return fail(res, 404, "not_found_error", `the hub has no route for the model "${model.slice(0, 120)}"; its routes match: ${o.config.routes.map((r) => r.match).join(", ")}`); }
      forward(idx, req, res, body);
    });
  });
  await new Promise<void>((ok, bad) => { server.once("error", bad); server.listen(o.port ?? 8787, "127.0.0.1", () => ok()); }).catch((e: NodeJS.ErrnoException) => { throw new CohortUsage(e.code === "EADDRINUSE" ? `port ${o.port ?? 8787} is already in use on this machine: choose another with --port` : `the hub could not start: ${e.code ?? e.message}`); });
  return { port: (server.address() as { port: number }).port, host: "127.0.0.1", status, close: () => new Promise<void>((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}

/** The command: reads the config, starts the hub, says what it routes (host names and the NAMES of key variables, never a key) and runs until the signal aborts. */
export async function hubCmd(f: { config?: string; port?: string }, io: { out: (l: string) => void; err: (l: string) => void; env: Record<string, string | undefined>; signal?: AbortSignal }): Promise<number> {
  if (!f.config) throw new CohortUsage("asp society cohort hub --config <hub.json> [--port 8787]: the config lists the routes, for example {\"routes\":[{\"match\":\"claude-*\",\"url\":\"https://api.anthropic.com\",\"keyEnv\":\"ANTHROPIC_API_KEY\"},{\"match\":\"Qwen/*\",\"url\":\"http://localhost:30001\"}]}");
  const port = f.port === undefined ? 8787 : Number(f.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new CohortUsage("--port is a whole number from 0 to 65535 (default 8787)");
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(f.config, "utf8")); } catch (e) { throw new CohortUsage(`the hub config ${f.config} could not be read as JSON: ${(e as NodeJS.ErrnoException).code ?? "not valid JSON"}`); }
  const config = parseHubConfig(raw);
  const hub = await startHub({ config, env: io.env, port });
  io.out(`model hub listening on http://127.0.0.1:${hub.port} (this machine only); point a cohort at it with --provider-url http://127.0.0.1:${hub.port}`);
  for (const r of config.routes) { const u = new URL(r.url); io.out(`  ${r.match}  ->  ${u.origin}${u.pathname === "/" ? "" : u.pathname}${r.keyEnv ? `  (key from ${r.keyEnv}: ${io.env[r.keyEnv] ? "set" : "not set; not needed on this machine"})` : "  (no key)"}`); }
  io.out("it records nothing of any request; GET /hub/status shows the count of requests per route. Stop it with Ctrl+C.");
  await new Promise<void>((done) => {
    const stop = (): void => done();
    if (io.signal?.aborted) return done();
    io.signal?.addEventListener("abort", stop, { once: true });
    if (!io.signal) { process.once("SIGINT", stop); process.once("SIGTERM", stop); }
  });
  const s = hub.status();
  await hub.close();
  io.out(`hub stopped. requests per route: ${s.routes.map((r) => `${r.match} ${r.requests} (${r.failed} failed)`).join("; ")}; unknown model ${s.unknownModel}; bad requests ${s.badRequests}.`);
  return 0;
}
