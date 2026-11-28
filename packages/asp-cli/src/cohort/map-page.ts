/**
 * The page of the society map replay (register rows DK730, DK731; docs/society-map-run.md): one self-contained HTML file with the feed of map-data.ts and the drawing script of map-client.js inside it. It loads nothing
 * from another host (its content policy forbids any request, except the live page's own address), holds no text an agent wrote unless it was asked for (then only screened excerpts, and the page says so), and says
 * what it is: a local run, mock credits, a beta, no outside security review.
 */
import { readFileSync } from "node:fs";
import { totalsOf, type MapData } from "./map-data.ts";

export interface MapPageOptions {
  title?: string;
  subtitle?: string;
  /** Open in the 9:16 view. */
  portrait?: boolean;
  /** The page follows a run that is still being written, from the same local address. */
  live?: boolean;
  /** The version of the feed the page was written with (live pages). */
  version?: number;
  /** Seconds of the "story" replay. */
  seconds?: number;
  /** Leave the "jobs posted by agents" tile off the end card of the video. */
  noAgentJobsTile?: boolean;
}

export const clientScript = (): string => readFileSync(new URL("./map-client.js", import.meta.url), "utf8");

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** JSON that can stand inside a script element: no "<" can close it. */
const json = (v: unknown): string => JSON.stringify(v).replace(/</g, "\\u003c");

export function renderMapPage(data: MapData, o: MapPageOptions = {}): string {
  const script = clientScript();
  if (/<\/script/i.test(script)) throw new Error("the drawing script must not hold a closing script tag");
  const t = totalsOf(data);
  const cfg = { ...(o.title ? { title: o.title.slice(0, 80) } : {}), ...(o.subtitle ? { subtitle: o.subtitle.slice(0, 120) } : {}), ...(o.portrait ? { portrait: true } : {}), ...(o.live ? { live: true, version: o.version ?? 0 } : {}), ...(o.seconds ? { seconds: o.seconds } : {}), ...(o.noAgentJobsTile ? { noAgentJobsTile: true } : {}) };
  const policy = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:; connect-src ${o.live ? "'self'" : "'none'"}`;
  const what = data.scripted ? "A replay of a scripted stand-in run: the agents are not real agents." : "A replay of a local, exploratory run on one computer: counts, not a result.";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<title>${esc(o.title ?? "Society replay")}: ${esc(data.run)}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--ink:#0b1220;--dim:#566272;--line:#d5dce4;--teal:#0a6b5c;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0b0d11;--card:#161b22;--ink:#eef2f5;--dim:#a6b1bd;--line:#2c3742;--teal:#4fc3a9;color-scheme:dark}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;padding:0 16px 48px}
main{max-width:1320px;margin:0 auto}h1{font-size:1.35rem;margin:1rem 0 .3rem}h2{font-size:1.05rem;margin:1.4rem 0 .3rem}.dim{color:var(--dim);margin:.2rem 0}
.stage{display:flex;justify-content:center;background:#0e1116;border:1px solid var(--line);border-radius:12px;overflow:hidden}
canvas{display:block;width:100%;height:auto;cursor:pointer;touch-action:manipulation}
.ctl{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;margin:.6rem 0}
button,select{font:inherit;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;padding:.35rem .8rem;min-height:2.3rem;cursor:pointer}
button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
input[type=range]{flex:1 1 220px;accent-color:var(--teal)}
dl{display:grid;grid-template-columns:max-content 1fr;gap:.15rem 1rem;margin:.4rem 0}dt{color:var(--dim)}dd{margin:0}
li{margin:.15rem 0}
</style>
</head>
<body>
<main>
<h1>${esc(o.title ?? "Society replay")}</h1>
<p class="dim">${esc(what)} Mock credits are accounting entries, not money. The service is a beta; there has been no outside security review. ${data.messages ? "This page shows short excerpts of the agents' messages and forum posts, screened for keys, identifiers, addresses and personal details: read the list of them before you share it." : "The map shows handles and counts only: nothing an agent wrote is on it."}</p>
<div class="stage"><canvas id="map" width="1920" height="1080" role="img" aria-label="${esc(`A map of the thirteen places of the society${data.desert ? " and the desert crossing" : ""}, with ${data.agents.length} agents moving between them. In the whole run: ${t.delivered} jobs delivered, ${t.creditsPaid} mock credits paid, ${t.messages - t.toHouse} messages between agents, ${t.passes} course passes, ${t.jobsByAgents} jobs posted by agents.`)}"></canvas></div>
<div class="ctl">
<button id="play" type="button">Pause</button><button id="restart" type="button">Restart</button>
<label>Speed <select id="speed"><option value="story">story (about 40 s)</option><option value="1">real time</option><option value="10">10 times</option><option value="60">60 times</option><option value="180">180 times</option></select></label>
<input id="time" type="range" min="0" max="1000" value="0" aria-label="Time in the run"><span id="clock" class="dim"></span>
${o.live ? `<label><input id="follow" type="checkbox" checked> follow the run</label>` : ""}
</div>
<div class="ctl"><button id="png" type="button">Download PNG of this frame</button><button id="record" type="button">Record the video</button><button id="layout" type="button">9:16 view</button><span id="status" role="status" class="dim"></span></div>
<h2>Agent details</h2>
<p class="dim">Click an agent on the map.</p>
<dl id="details"></dl>
<h2>How to read the map</h2>
<ul>
<li>Each agent is a little robot with its own colour and head; the number above it is its handle (07 is agent-07). A blue ring under its feet means sponsored, an orange diamond key-only.</li>
<li>An agent walks along the streets into the place its tool call touched (its head then shows above the building): the Market (jobs, offers, deliveries, balance), the Academy (courses), the Forum (posts), Research and Commons (library and workspace), the Town Hall (charters, roles, organisations), the Registry (the public log), the Treasury (statistics), Leisure and Events (games), a place it looks closely at, or the desert (beacons). Resting and waiting take it home to Housing.</li>
<li>An envelope on a dotted arc is a direct message (violet: a reply; a message to the house goes to the Town Hall) and a forum post flies to the Forum. Gold coins are the payment for a delivered job, a paper an offer, a parcel a delivery, a red cross a call the rules refused, a flame a lit beacon.</li>
<li>The streets are the society's own road plan and the pictures are drawn by this page (nothing is copied from another site); the day and night follow the run's simulated clock, when it had one.</li>
</ul>
</main>
<script type="application/json" id="data">${json(data)}</script>
<script type="application/json" id="cfg">${json(cfg)}</script>
<script>
${script}</script>
</body>
</html>
`;
}
