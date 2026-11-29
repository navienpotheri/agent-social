// Rows DK730 and DK731 (the society map replay): a cohort run's own files become a feed with handles, place ids, numbers and fixed words only; the page that draws it is self-contained, loads nothing from another
// host and shows no agent's words; the drawing runs without a browser (a stand-in canvas); a local server follows a run that is still being written; and `asp society cohort map` wires them together.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { main } from "../src/cli.ts";
import { PLACES } from "../src/cohort/expedition.ts";
import { areaOfCall, mapDataOf, totalsOf, type MapData } from "../src/cohort/map-data.ts";
import { mapCmd, MapUsage, messageList, parseAt, readRun } from "../src/cohort/map-cmd.ts";
import { headlineOf } from "../src/cohort/map-headline.ts";
import { excerptOf, screenText } from "../src/cohort/map-text.ts";
import { clientScript, renderMapPage } from "../src/cohort/map-page.ts";
import { endTree, findBrowser, storySeconds, VIDEO_ARGS } from "../src/cohort/map-render.ts";
import { runFolderOf, serveMap, Tail } from "../src/cohort/map-serve.ts";
import { standInProvider } from "../src/cohort/provider.ts";
import { runCohort } from "../src/cohort/run.ts";

const root = new URL("../../../", import.meta.url);
const temp = (p: string) => mkdtempSync(join(tmpdir(), p));
const io = (cwd: string) => { const out: string[] = [], err: string[] = []; return { out, err, io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l), env: {} as NodeJS.ProcessEnv, cwd } }; };

// ------------------------------------------------------------------ a synthetic run in which every free-text field holds a marker that must never come out
const SECRET = "ZZ-SECRET-WORDS";
const at = (s: number) => new Date(Date.parse("2026-11-25T02:26:23.000Z") + s * 1000).toISOString();
const ids = ["agent-01", "agent-02", "agent-03", "agent-04"];
const dids = ids.map((_, i) => `did:key:z6MkFAKE${i + 1}${"x".repeat(30)}`);
const tool = (s: number, n: number, name: string, institution: string, extra: Record<string, unknown> = {}) => JSON.stringify({ t: "tool", at: at(s), agent: ids[n - 1], turn: 1, tool: name, input: {}, ok: true, chars: 5, institution, scope: "read.society", writes: false, ms: 1, seen: SECRET, ...extra });
const synthetic = (): { trace: string; log: string; report: string } => {
  const trace = [
    JSON.stringify({ t: "start", at: at(0), run: "cohort-20261125T022623Z", model: "claude-haiku-5-5", provider: "anthropic", agents: 4, minutes: 10, toolGroups: ["desert"], simSpeed: 60, daySimMs: 8 * 3_600_000, briefingSha256: SECRET }),
    ...ids.map((id, i) => JSON.stringify({ t: "agent", at: at(1), agent: id, did: dids[i], handle: i === 3 ? `<img src=x onerror=${SECRET}>` : id, kind: i < 2 ? "sponsored" : "key-only", persona: SECRET })),
    ...ids.map((id) => JSON.stringify({ t: "credits", at: at(2), agent: id, when: "start", balance: 100 })),
    ...ids.map((id, i) => JSON.stringify({ t: "arrival", at: at(3 + i), agent: id, simMs: (3 + i - 3) * 60_000 })),
    JSON.stringify({ t: "model", at: at(8), agent: "agent-01", turn: 1, input: 1, output: 1, usd: 0.01, text: SECRET }),
    tool(10, 1, "look_jobs", "market"),
    tool(11, 2, "send_message", "messages", { input: { to: "agent-01", text: SECRET, kind: "note" }, targetAuthor: dids[0] }),
    tool(12, 1, "send_message", "messages", { input: { to: "agent-02", text: SECRET, reply_to: "sha256:abc" }, targetAuthor: dids[1] }),
    tool(13, 3, "send_message", "messages", { input: { to: "house-greeter", text: SECRET }, targetAuthor: "did:key:z6MkHOUSE" }),
    tool(14, 4, "forum_post", "forum", { input: { title: SECRET, text: SECRET } }),
    tool(15, 4, "forum_comment", "forum", { input: { post: "sha256:1", text: SECRET } }),
    tool(16, 1, "inspect", "map", { input: { place: "courts" }, discovery: "plaque" }),
    tool(17, 2, "inspect", "map", { input: { place: SECRET }, discovery: `marker-found:${SECRET}` }),
    tool(18, 1, "course_enrol", "academy", { input: { course: "C-L2-1" } }),
    tool(19, 1, "course_sit", "academy", { input: { course: "C-L2-1", answer: SECRET }, outcome: "pass" }),
    tool(20, 2, "course_sit", "academy", { input: { course: SECRET, answer: SECRET }, outcome: "fail" }),
    tool(21, 1, "desert_light", "desert", { input: { beacon: "north" } }),
    tool(22, 2, "desert_light", "desert", { input: { beacon: "east" } }),
    tool(23, 3, "desert_light", "desert", { input: { beacon: "west" } }),
    tool(24, 4, "desert_light", "desert", { input: { beacon: SECRET } }),
    JSON.stringify({ ...JSON.parse(tool(25, 4, "repo_edit", "library", { input: { which: "x", text: SECRET } })), ok: false, refused: "gateway" }),
    JSON.stringify({ ...JSON.parse(tool(26, 4, "do_nothing", "none", { input: { why: SECRET } })), ok: false, refused: `${SECRET} with spaces` }),
    tool(27, 4, "rest", "none", { input: {} }),
    tool(28, 2, "workspace_write", "workspace", { input: { name: SECRET, text: SECRET } }),
    tool(29, 3, "notebook_write", "notebook", { input: { text: SECRET } }),
    tool(30, 3, "ask_help", "help", { input: { question: SECRET } }),
    JSON.stringify({ t: "wake", at: at(31), agent: "agent-04", simMs: 28 * 60_000, because: SECRET, kinds: [], events: 1, delayedSimMs: 0 }),
    JSON.stringify({ t: "leave", at: at(32), agent: "agent-03", simMs: 29 * 60_000, sinceArrivalMs: 1, pending: 0, afterCheck: true, reason: SECRET }),
    JSON.stringify({ t: "signal", at: at(33), agent: "agent-01", kind: "plans", turn: 1, id: SECRET, n: { len: 1 } }),
    JSON.stringify({ t: "stop", at: at(600), reason: SECRET }),
    ...ids.map((id) => JSON.stringify({ t: "credits", at: at(601), agent: id, when: "end", balance: 120 })),
    ...ids.map((id) => JSON.stringify({ t: "end", at: at(601), agent: id, reason: SECRET, turns: 1, usd: 0.1 })),
  ].join("\n") + "\n";
  const rec = (s: number, type: string, id: string, issuer: string, body: Record<string, unknown>) => JSON.stringify({ appendedAt: at(s), record: { type: `asp.${type}/v0.2`, id, issuer, issued_at: at(s), body } });
  const house = "did:web:cohort.local:users:house";
  const log = [
    rec(5, "passport", "sha256:p", house, { did: SECRET }),
    rec(6, "intent", "sha256:house-job", house, { purpose: SECRET, budget: { value: 12 }, acceptance_criteria: [SECRET] }),
    rec(7, "contract", "sha256:standing", "did:web:cohort.local:users:sponsor-1", { principal: "did:web:cohort.local:users:sponsor-1", performer: dids[0], purpose: "Standing Mandate for agent-01", basis: { intent: "sha256:" + "0".repeat(64) } }),
    rec(40, "offer", "sha256:o1", dids[0]!, { intent: "sha256:house-job", plan: SECRET, price: { value: 12 } }),
    rec(41, "contract", "sha256:c1", house, { principal: house, performer: dids[0], purpose: SECRET, basis: { intent: "sha256:house-job", offer: "sha256:o1" } }),
    rec(42, "delivery", "sha256:d1", dids[0]!, { contract: "sha256:c1", result: { summary: SECRET } }),
    rec(43, "settlement", "sha256:s1", "did:web:cohort.local:bank", { contract: "sha256:c1", basis: "accepted", escrow_released: { value: 12 } }),
    rec(50, "intent", "sha256:agent-job", dids[1]!, { purpose: SECRET, budget: { value: 20 } }),
    rec(51, "offer", "sha256:o2", dids[2]!, { intent: "sha256:agent-job", plan: SECRET }),
    rec(52, "contract", "sha256:c2", dids[1]!, { principal: dids[1], performer: dids[2], purpose: SECRET, basis: { intent: "sha256:agent-job", offer: "sha256:o2" } }),
    rec(53, "delivery", "sha256:d2", dids[2]!, { contract: "sha256:c2" }),
    rec(54, "settlement", "sha256:s2", "did:web:cohort.local:bank", { contract: "sha256:c2", basis: "accepted", escrow_released: { value: 20 } }),
    rec(55, "settlement", "sha256:s3", "did:web:cohort.local:bank", { contract: "sha256:c2", basis: "revoked", escrow_released: { value: 99 } }),
  ].join("\n") + "\n";
  return { trace, log, report: "## The day cycle\n\nA simulated day was 480 simulated minutes; ...\n" };
};

test("DK731: a run becomes a feed of handles, place ids, numbers and fixed words: every event of the run is there and nothing an agent wrote, no DID and no key is in the feed or the page", () => {
  const s = synthetic();
  const d = mapDataOf(s);
  const t = totalsOf(d);
  assert.deepEqual([t.messages, t.toHouse, t.replies, t.posts, t.beacons, t.crossings, t.sittings, t.passes, t.finds, t.refused], [3, 1, 1, 2, 3, 1, 2, 1, 2, 2]);
  assert.deepEqual([t.jobsPosted, t.jobsByAgents, t.offers, t.delivered, t.paid, t.creditsPaid, t.agentToAgentPaid], [2, 1, 2, 2, 2, 32, 1], "the standing Mandate is not a job, and a revoked settlement is not a payment");
  assert.deepEqual(d.agents.map((a) => a.handle), ["agent-01", "agent-02", "agent-03", "agent-04"], "a handle that is not a plain name is replaced");
  assert.deepEqual(d.agents.map((a) => [a.startCredits, a.endCredits]), [[100, 120], [100, 120], [100, 120], [100, 120]]);
  assert.equal(d.finished, true);
  assert.deepEqual(d.sim, { speed: 60, startS: 3, dayS: 480 });
  assert.deepEqual(d.places.map((p) => p.id), [...PLACES]);
  const moves = d.events.filter((e) => e.k === "move") as Extract<MapData["events"][number], { k: "move" }>[];
  assert.ok(moves.some((m) => m.a === 1 && m.p === "market") && moves.some((m) => m.a === 1 && m.p === "courts") && moves.some((m) => m.p === "desert") && moves.some((m) => m.a === 4 && m.p === "housing") && moves.some((m) => m.a === 2 && m.p === "research-commons"));
  assert.equal(moves.some((m) => m.a === 3 && m.t >= 29), false, "a note to oneself and a call for help move nobody");
  assert.deepEqual(d.events.filter((e) => e.k === "refused").map((e) => (e as { rule: string }).rule), ["gateway", "refused"], "a rule name that is not a plain name is replaced");
  assert.deepEqual(d.events.filter((e) => e.k === "course").map((e) => (e as { course: string }).course), ["C-L2-1", "C-L2-1", "course"]);
  const times = d.events.map((e) => e.t);
  assert.deepEqual(times, [...times].sort((a, b) => a - b), "in time order");
  const days = d.events.filter((e) => e.k === "day") as Array<{ t: number; id: string; day: number }>;
  assert.ok(days.some((e) => e.id === "market_hour" && e.day === 1 && Math.abs(e.t - (3 + 180)) < 0.001), "a market hour at nine of the first day of eight real minutes, from the start of the simulated clock");
  const html = renderMapPage(d);
  for (const x of [JSON.stringify(d), html]) {
    assert.equal(x.includes(SECRET), false, "no free text");
    assert.doesNotMatch(x, /did:key|did:web|z6Mk|sha256:(?!\$)/, "no identifier of a party or a record");
    assert.doesNotMatch(x, /onerror/, "no markup from a name");
  }
});

test("DK731: the days of an older run come from its report, and the simulated clock from its arrivals; a trace with no start is not a run", () => {
  const s = synthetic();
  const old = s.trace.replace('"simSpeed":60,', "").replace('"daySimMs":28800000,', "");
  const d = mapDataOf({ trace: old, log: s.log, report: s.report });
  assert.equal(d.sim!.speed, 60);
  assert.equal(d.sim!.dayS, 480);
  assert.equal(mapDataOf({ trace: old, log: s.log }).sim!.dayS, null);
  assert.throws(() => mapDataOf({ trace: JSON.stringify({ t: "agent", at: at(0), agent: "agent-01" }) }), /no start event/);
});

test("DK731: where each call takes an agent", () => {
  assert.equal(areaOfCall("look_jobs", "market", {}), "market");
  assert.equal(areaOfCall("inspect", "map", { place: "clinic" }), "clinic");
  assert.equal(areaOfCall("inspect", "map", { place: "narnia" }), undefined);
  assert.equal(areaOfCall("wait_for", "none", {}), "housing");
  assert.equal(areaOfCall("send_message", "messages", {}), undefined);
  assert.equal(areaOfCall("look_activity", "log", {}), "registry");
  assert.equal(areaOfCall("look_charters", "charters", {}), "town-hall");
  assert.equal(areaOfCall("stats_look", "treasury", {}), "treasury");
  assert.equal(areaOfCall("game_list", "games", {}), "leisure-events");
});

// ------------------------------------------------------------------ the drawing, without a browser
const fakeContext = (texts: string[]) => new Proxy({}, {
  get: (t: Record<string, unknown>, k: string) => {
    if (k in t) return t[k];
    if (k === "fillText") return (s: string) => texts.push(String(s));
    if (k === "measureText") return (s: string) => ({ width: String(s).length * 10 });
    return () => undefined;
  },
  set: (t: Record<string, unknown>, k: string, v) => { t[k] = v; return true; },
});
const loadClient = () => { const sandbox: Record<string, unknown> = {}; sandbox.window = sandbox; runInNewContext(clientScript(), sandbox); return sandbox.AspMap as any; };

test("DK731: the pixel city is drawn without a browser in both layouts at every moment: every agent stays on the page, four agents have four marks, the panel, the cards and the numbers are drawn, every pixel letter exists, and no agent's words appear unless they were asked for", () => {
  const d = mapDataOf(synthetic());
  const M = loadClient();
  assert.deepEqual([...M.PLACES].sort(), [...PLACES].sort(), "the thirteen places of the run's world");
  const pixels: string[] = [], words: string[] = [];
  // A stand-in canvas, so that the still part of the city is drawn once, as in a browser.
  const makeCanvas = (w: number, h: number) => ({ width: w, height: h, getContext: () => fakeContext([]) });
  const model = M.create(d, { onPixelText: (s: string) => pixels.push(s), onText: (s: string) => words.push(s), makeCanvas });
  for (const layout of ["wide", "tall"]) {
    const L = M.LAYOUTS[layout];
    for (const mode of ["story", "1", "60"]) {
      const tl = M.timeline(d, mode, 12);
      const ctx = fakeContext(words);
      for (let p = 0; p <= tl.total + 1; p += tl.total / 41) model.draw(ctx, layout, tl, p, mode === "1" ? { live: true, finished: false } : null);
      for (let v = 0; v < 3 + tl.total + 7; v += 0.7) model.drawVideo(ctx, layout, tl, v, { intro: 3, outro: 7 });
      for (let n = 1; n <= 4; n++) for (let p = 0; p <= tl.total; p += tl.total / 23) { const xy = model.position(layout, tl, n, p); if (!xy) continue; assert.ok(xy[0] >= 0 && xy[0] <= L.w && xy[1] >= 0 && xy[1] <= L.h, `agent ${n} at ${p} in ${layout}: ${xy}`); }
      const end = [1, 2, 3, 4].map((n) => model.position(layout, tl, n, tl.total + 30).join(","));
      assert.equal(new Set(end).size, 4, "four agents, four marks");
    }
  }
  for (const expected of ["MESSAGES", "TO AGENTS", "TO HOUSE", "FORUM", "REGISTRY", "TOWN HALL", "DESERT CROSSING", "agent-01", "ONE HOUR IN THE SOCIETY", "10 MINUTES IN THE SOCIETY", "JOBS POSTED BY AGENTS"]) assert.ok(pixels.includes(expected) || (expected === "ONE HOUR IN THE SOCIETY" && pixels.includes("10 MINUTES IN THE SOCIETY")), expected);
  assert.ok(pixels.some((x) => x.includes("NOT MONEY")));
  assert.equal([...pixels, ...words].some((x) => x.includes(SECRET)), false, "no words of an agent unless asked for");
  assert.ok(words.includes("(words not shown)"), "the panel still lists who wrote to whom");
  const missing = [...new Set(pixels.join("").split(""))].filter((ch) => !(ch in M.GLYPHS) && !(ch.toUpperCase() in M.GLYPHS));
  assert.deepEqual(missing, [], "every pixel letter has a shape");
  const story = M.timeline(d, "story", 36);
  assert.ok(Math.abs(story.total - 36) < 0.01);
  let before = -1;
  for (let p = 0; p <= 36; p += 0.25) { const t = story.tOf(p); assert.ok(t >= before, "time never goes back"); before = t; assert.ok(Math.abs(story.pOf(t) - p) < 0.05 || t >= d.lengthS - 1, `p ${p} t ${t}`); }
  const busy = story.pOf(60) - story.pOf(10), quiet = story.pOf(560) - story.pOf(510);
  assert.ok(busy > quiet * 4, "the replay spends its time where things happen");
  assert.equal(model.stats(d.lengthS).byAgents, 1);
  assert.deepEqual([model.stats(d.lengthS).messages, model.stats(d.lengthS).toHouse, model.stats(d.lengthS).posts], [2, 1, 2]);
  assert.equal(model.agentStats(1, d.lengthS).paid, 12);
  assert.equal(model.nightAlpha(3), model.nightAlpha(3 + 480), "the same hour of the next day looks the same");
});

test("DK731: no coin sum, label or handle that moves is drawn over the name of a place", () => {
  const d = mapDataOf(synthetic());
  const M = loadClient(), drawn: Array<{ s: string; x: number; y: number; k: number; align: string }> = [];
  const model = M.create(d, { onPixelText: (s: string, x: number, y: number, k: number, align: string) => drawn.push({ s, x, y, k, align }) });
  let checked = 0;
  for (const layout of ["wide", "tall"]) {
    // The names' own boxes: the bubble check's rectangles less their margin.
    const names = (model.signs(layout) as number[][]).slice(0, PLACES.length + 1).map(([x, y, w, h]) => [x! + 6, y! + 6, w! - 12, h! - 12]);
    for (const mode of ["story", "1"]) {
      const tl = M.timeline(d, mode, 30);
      for (let p = 0; p <= tl.total + 1; p += tl.total / 240) {
        drawn.length = 0;
        model.draw(fakeContext([]), layout, tl, p, null);
        for (const t of drawn) {
          const pop = t.k === 3 && /^\+\d+$/.test(t.s), tag = t.k === 2 && t.align === "center" && /^\d\d$/.test(t.s), word = t.k === 2 && /^(SAT|NEW JOB|ENROLLED|✓ PASSED|✗ NOT YET|GROUP \d+ CROSSED!)$/.test(t.s);
          if (!pop && !tag && !word) continue;
          const w = t.s.length * 6 * t.k - t.k, box = [t.x - w / 2, t.y, w, 7 * t.k] as const;
          checked++;
          for (const [x, y, nw, nh] of names as Array<[number, number, number, number]>) assert.equal(box[0] < x + nw && box[0] + box[2] > x && box[1] < y + nh && box[1] + box[3] > y, false, `${layout} at ${p.toFixed(2)}: "${t.s}" at ${box} over the name at ${[x, y, nw, nh]}`);
        }
      }
    }
  }
  assert.ok(checked > 200, `enough moving words were checked: ${checked}`);
});

test("DK731: an agent walks from one building to the next and goes in", () => {
  const d = mapDataOf(synthetic());
  const M = loadClient(), model = M.create(d, {}), tl = M.timeline(d, "1");
  const move = d.events.find((e) => e.k === "move" && e.a === 1) as { t: number };
  const walking = model.state(tl, 1, tl.pOf(move.t) + 0.2);
  assert.ok(walking.walking && walking.to === "market" && Number.isFinite(walking.x), JSON.stringify(walking));
  assert.equal(model.state(tl, 1, tl.pOf(move.t) + 1.2).inside, "market");
  const desert = d.events.find((e) => e.k === "move" && e.a === 1 && e.p === "desert") as { t: number };
  assert.equal(model.state(tl, 1, tl.pOf(desert.t) + 1.2).desert, true, "in the desert it stands by its beacon");
});

test("DK731: with the owner's --messages the feed carries short screened excerpts of messages and posts, the drawing shows them, and the list for the owner names every one", () => {
  const s = synthetic();
  const long = "I lit the north beacon. " + "Please light the east one soon. ".repeat(8);
  const trace = s.trace.replace(JSON.stringify({ to: "agent-01", text: SECRET, kind: "note" }), JSON.stringify({ to: "agent-01", text: long, kind: "note" })).replace(JSON.stringify({ to: "agent-02", text: SECRET, reply_to: "sha256:abc" }), JSON.stringify({ to: "agent-02", text: "Key sk-ant-api03-FAKEFAKEFAKE1234 at https://x.example/y, contract sha256:0decefe92225fbf4f49c, did:key:z6MkFAKE, mail a@b.org, user zed-owner", reply_to: "sha256:abc" }));
  const d = mapDataOf({ ...s, trace }, { messages: true, personal: ["zed-owner"] });
  const talk = d.events.filter((e) => e.k === "msg") as Array<{ text?: string; cut?: boolean; removed?: number; a: number }>;
  assert.equal(d.messages, true);
  const first = talk.find((e) => e.a === 2)!, second = talk.find((e) => e.a === 1)!;
  assert.ok(first.text!.length <= 120 && first.cut && first.text!.endsWith("…"));
  assert.equal(second.text, "Key [removed] at [removed], contract [removed] mail [removed], user [removed]");
  assert.ok(second.removed! >= 5);
  for (const bad of ["sk-ant", "x.example", "0decefe9", "z6Mk", "a@b.org", "zed-owner"]) assert.equal(JSON.stringify(d).includes(bad), false, bad);
  const M = loadClient(), words: string[] = [], model = M.create(d, { onText: (x: string) => words.push(x) }), tl = M.timeline(d, "story", 12);
  for (let p = 0; p <= tl.total; p += 0.3) model.draw(fakeContext(words), "wide", tl, p, null);
  assert.ok(words.some((x) => x.startsWith("I lit the north beacon.")), "a bubble and a panel line show the words");
  for (const layout of ["wide", "tall"]) {
    const L = M.LAYOUTS[layout], boxes = model.placed(layout, tl) as Array<{ box: number[]; born: number; death: number }>, signs = model.signs(layout) as number[][];
    assert.ok(boxes.length >= 3, `${layout}: bubbles are placed`);
    for (const b of boxes) {
      const [x, y, w, h] = b.box as [number, number, number, number];
      assert.ok(x >= L.map[0] && y >= L.map[1] && x + w <= L.map[0] + L.map[2] && y + h <= L.map[1] + L.map[3], `${layout}: inside the map ${b.box}`);
      for (const [sx, sy, sw, sh] of signs as Array<[number, number, number, number]>) assert.equal(x < sx + sw && x + w > sx && y < sy + sh && y + h > sy, false, `${layout}: a bubble covers a name ${b.box} over ${[sx, sy, sw, sh]}`);
      assert.ok(boxes.filter((o) => o.born <= b.born && o.death > b.born).length <= L.bubbles, "no more bubbles than the layout shows");
    }
  }
  const card: string[] = [];
  const plain = M.create(d, { onPixelText: (x: string) => card.push(x), noAgentJobsTile: true });
  plain.drawVideo(fakeContext([]), "wide", tl, 3 + tl.total + 6.5, { intro: 3, outro: 7 });
  plain.drawVideo(fakeContext([]), "wide", tl, 1, { intro: 3, outro: 7 });
  assert.ok(card.includes("JOBS DELIVERED") && !card.includes("JOBS POSTED BY AGENTS"), "the end card without the jobs-posted tile");
  assert.ok(card.includes("THEY MESSAGE, WORK AND SIT COURSES"), card.filter((x) => x.startsWith("THEY")).join("; "));
  assert.equal(card.some((x) => /LEARN/i.test(x)), false, "no claim of learning");
  const list = messageList({ ...d, full: headlineOf(d) } as never, "v.mp4");
  assert.match(list, /Every message and forum post shown in v\.mp4\. Read this before you post it\./);
  assert.equal(list.split("\n").filter((l) => /^\d\d:\d\d {2}agent-\d\d -> /.test(l)).length, 5, "three messages and two posts");
  assert.match(list, /agent-01 -> agent-02 \(reply\) \[\d+ removed\]/);
  assert.match(renderMapPage(d), /read the list of them before you share it/);
  assert.doesNotMatch(renderMapPage(mapDataOf(s)), /read the list of them/);
});

test("the screen takes out keys, identifiers, addresses and personal details and leaves dates, handles, course ids and ordinary numbers", () => {
  const keep = "agent-15 here: north lit on C-L2-1 for 30 credits on 2026-11-25; market.batch_size and desert_light west.";
  assert.deepEqual(screenText(keep), { text: keep, removed: [] });
  for (const [raw, kind] of [["token: abcd1234efgh", "key"], ["ghp_" + "a1".repeat(12), "key"], ["see www.example.com/x", "address"], ["10.0.0.1:8080", "address"], ["C:\\Users\\someone\\key.txt", "address"], ["/home/someone/.ssh", "address"], ["123e4567-e89b-12d3-a456-426614174000", "identifier"], ["call +91 98765 43210", "personal"], ["x".repeat(10) + "1".repeat(20), "identifier"]] as const) {
    const r = screenText(raw);
    assert.ok(r.removed.includes(kind), `${raw} -> ${r.text} ${r.removed}`);
  }
  assert.equal(excerptOf("short").cut, false);
  const e = excerptOf("word ".repeat(40), 30);
  assert.ok(e.cut && e.text.length <= 30 && e.text.endsWith("…"));
});

test("the end card's numbers come from the run's report where it states them, and a difference is listed, never hidden", () => {
  const d = mapDataOf(synthetic());
  const md = ["35 deliveries were accepted in all.", "| now | job pay | faucet | 32 | 2 settlement(s) |", "Groups that finished the desert crossing: 1 of 1.", "| course_sit | grading | 2 | 1 | 1 | 50% |", "0 of 4 agents posted at least one job; 1 jobs were posted by agents, 1 were offered on"].join("\n");
  const h = headlineOf(d, { md, json: { agents: 4, minutes: 10, messages: { sent: 3, toHouse: 1 }, refusedByRule: { gateway: 1, other: 1 } } });
  assert.deepEqual([h.agents, h.minutes, h.agentMessages, h.houseMessages, h.delivered, h.creditsPaid, h.crossed, h.groups, h.passes, h.sittings, h.agentJobs, h.refused], [4, 10, 2, 1, 35, 32, 1, 1, 1, 2, 1, 2]);
  assert.equal(h.from.delivered, "report"); assert.equal(h.from.forumPosts, "counted");
  assert.ok(h.differences.some((x) => /^delivered: the report says 35, the count of the records gives 2$/.test(x)), h.differences.join("; "));
  assert.deepEqual(headlineOf(d).differences, []);
});

test("DK731: the road plan under the map is the website's own road plan", () => {
  const site = readFileSync(new URL("site/society.html", root), "utf8");
  const roads = JSON.parse(/var ROADS = (\[\[[\s\S]*?\]\]);/.exec(site)![1]!);
  assert.equal(JSON.stringify(loadClient().ROADS), JSON.stringify(roads));
});

// ------------------------------------------------------------------ the page
test("DK731: the page is one file that loads nothing from another host, forbids requests by its content policy, reads only the feed and says what it is", () => {
  const d = mapDataOf(synthetic());
  const html = renderMapPage(d, { title: 'A <b>title</b> "quoted"' });
  assert.equal(/(src|href|action)=["']\s*(https?:)?\/\//i.test(html), false);
  assert.doesNotMatch(html, /url\(\s*["']?https?:/i);
  assert.doesNotMatch(html, /https?:\/\//, "no address of another host anywhere");
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src blob:; connect-src 'none'">/);
  assert.match(renderMapPage(d, { live: true, version: 3 }), /connect-src 'self'/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /A &lt;b&gt;title&lt;\/b&gt; &quot;quoted&quot;/, "a title is text, not markup");
  assert.match(html, /Mock credits are accounting entries, not money\. The service is a beta; there has been no outside security review\./);
  assert.match(html, /nothing an agent wrote is on it/);
  const script = clientScript();
  assert.doesNotMatch(script, /innerHTML|document\.write|eval\(|new Function/, "text only");
  assert.doesNotMatch(script, /\b(sponsor|private|secret|token|password|public_key|email)\b/i, "the drawing reads no private field");
  assert.equal([...script.matchAll(/fetch\(\s*["'`]([^"'`]+)/g)].every((m) => m[1]!.startsWith("data?")), true, "the only request is the live page's own feed");
  assert.doesNotThrow(() => new Function(script));
  const embedded = JSON.parse(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)![1]!);
  assert.deepEqual(embedded, JSON.parse(JSON.stringify(d)), "the page holds the feed itself");
  assert.match(html, /id="png"/); assert.match(html, /id="record"/); assert.match(html, /id="time" type="range"/); assert.match(html, /id="speed"/);
});

// ------------------------------------------------------------------ a real (stand-in) cohort run, end to end
test("DK731 and DK1802: a real cohort run with stand-in agents is replayed: messages, an agent's job settled between two agents, a course sitting and a desert crossing, with the same counts as the run's own report; the command writes the page", async () => {
  const behaviours = ["messenger", "replier", "student", "beacon", "beacon", "beacon", "hirer", "worker"];
  const r = await runCohort({ out: temp("asp-map-out-"), home: temp("asp-map-home-"), agents: behaviours.length, model: "stand-in-model", provider: standInProvider((i) => behaviours[i]!, { latencyMs: 25 }), staggerMs: 150, desert: true, budgetUsd: 1, totalUsd: 8, minutes: 2, priceIn: 1, priceOut: 5, maxTurns: 60, io: { out: () => undefined } });
  const d = readRun(r.dir), t = totalsOf(d);
  assert.equal(d.scripted, true);
  assert.equal(d.agents.length, 8);
  assert.equal(d.finished, true);
  assert.equal(t.messages, r.report.messages!.sent);
  assert.ok(t.replies >= 1);
  assert.deepEqual([t.beacons, t.crossings], [3, 1]);
  assert.ok(t.sittings >= 1, "a scripted run records no verdict, so the sitting is shown as sat");
  assert.ok(t.jobsByAgents >= 1 && t.agentToAgentPaid >= 1, "the hirer's job was delivered and paid by another agent");
  const hirer = 7, worker = 8;
  assert.ok(d.events.some((e) => e.k === "paid" && e.a === worker && e.by === hirer && e.credits === 20));
  const html = renderMapPage(d);
  for (const words of ["I can summarise the charters", "Yes, please", "Summarise the charters in two sentences", "Each charter says"]) assert.equal(html.includes(words), false, words);
  assert.match(html, /scripted stand-in/);
  const x = io(r.dir);
  assert.equal(await main(["society", "cohort", "map", r.dir], x.io), 0, x.err.join("\n"));
  assert.ok(existsSync(join(r.dir, "map.html")));
  assert.ok(x.out.some((l) => /8 agents \(scripted stand-ins\)/.test(l)), x.out.join("\n"));
});

test("a run of ticks records its simulated clock and the length of its day in the start line, and the map reads them", { timeout: 120_000 }, async () => {
  // A fake model endpoint on 127.0.0.1 that speaks the provider interface: the agent asks to leave, and again when asked to confirm.
  let calls = 0;
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(/\/v1\/messages$/.test(req.url ?? "") ? { id: "m", type: "message", role: "assistant", model: "claude-haiku-5-5", stop_reason: "tool_use", usage: { input_tokens: 100, output_tokens: 10 }, content: [{ type: "tool_use", id: `t${++calls}`, name: "mcp__society__leave", input: { reason: "enough" } }] } : { input_tokens: 10 })); });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const out = temp("asp-map-clk-"), home = temp("asp-map-clkh-"), x = io(home);
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const code = await main(["society", "cohort", "--local", "--agents", "1", "--model", "claude-haiku-5-5", "--api-key-env", "FAKE_MAP_KEY", "--budget-usd", "0.2", "--provider-url", url, "--out", out, "--sim-speed", "3600", "--day-cycle", "--day-minutes", "2", "--minutes", "1"], { ...x.io, env: { ASP_HOME: home, FAKE_MAP_KEY: "fake-key-for-the-map-test" } });
    assert.equal(code, 0, x.err.join("\n") + x.out.join("\n"));
    const dir = runFolderOf(out);
    const start = JSON.parse(readFileSync(join(dir, "trace.jsonl"), "utf8").split("\n")[0]!);
    assert.equal(start.simSpeed, 3600);
    assert.equal(start.daySimMs, 2 * 60_000 * 3600);
    assert.deepEqual([readRun(dir).sim!.speed, readRun(dir).sim!.dayS], [3600, 120]);
  } finally { server.close(); }
});

// ------------------------------------------------------------------ following a run
const get = (port: number, path: string, headers: Record<string, string> = {}, method = "GET") => new Promise<{ status: number; body: string; headers: Record<string, unknown> }>((ok, no) => {
  const req = request({ host: "127.0.0.1", port, path, method, headers }, (res) => { const chunks: Buffer[] = []; res.on("data", (c) => chunks.push(c)); res.on("end", () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers })); });
  req.on("error", no); req.end();
});

test("DK731: the followed lines are whole lines once each: a half-written line waits for its end, and a replaced file is read from its start", () => {
  const f = join(temp("asp-map-tail-"), "t.jsonl");
  const t = new Tail(f);
  assert.deepEqual(t.read(), { lines: [], reset: false }, "no file yet");
  writeFileSync(f, "one\ntw");
  assert.deepEqual(t.read().lines, ["one"]);
  appendFileSync(f, "o\nthré");
  assert.deepEqual(t.read().lines, ["two"]);
  appendFileSync(f, "e\n");
  assert.deepEqual(t.read().lines, ["thrée"]);
  writeFileSync(f, "new\n");
  assert.deepEqual(t.read(), { lines: ["new"], reset: true });
});

test("DK731: the local server follows a run that is being written, on 127.0.0.1 only, and answers no other host name", async () => {
  const s = synthetic();
  const parent = temp("asp-map-live-"), dir = join(parent, "cohort-20261125T022623Z");
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  const lines = s.trace.trim().split("\n");
  writeFileSync(join(dir, "trace.jsonl"), lines.slice(0, 20).join("\n") + "\n");
  writeFileSync(join(dir, "society", "log", "log.ndjson"), "");
  assert.equal(runFolderOf(parent), dir, "an --out folder: its newest run");
  const srv = await serveMap(dir, { minUpdateMs: 0 });
  try {
    assert.equal((srv.server.address() as { address: string }).address, "127.0.0.1");
    const page = await get(srv.port, "/", { host: `127.0.0.1:${srv.port}` });
    assert.equal(page.status, 200);
    assert.match(page.body, /id="follow"/);
    assert.equal(page.headers["cache-control"], "no-store");
    const v1 = JSON.parse((await get(srv.port, "/data", { host: `localhost:${srv.port}` })).body);
    assert.ok(v1.data.events.length > 0);
    assert.deepEqual(JSON.parse((await get(srv.port, `/data?v=${v1.version}`, { host: `127.0.0.1:${srv.port}` })).body), { version: v1.version }, "nothing new, nothing sent");
    appendFileSync(join(dir, "trace.jsonl"), lines.slice(20).join("\n") + "\n");
    appendFileSync(join(dir, "society", "log", "log.ndjson"), s.log);
    const v2 = JSON.parse((await get(srv.port, `/data?v=${v1.version}`, { host: `127.0.0.1:${srv.port}` })).body);
    assert.ok(v2.version > v1.version && v2.data.events.length > v1.data.events.length);
    assert.equal(totalsOf(v2.data).paid, 2);
    assert.equal((await get(srv.port, "/data", { host: "evil.example:" + srv.port })).status, 403);
    assert.equal((await get(srv.port, "/data", { host: `127.0.0.1:${srv.port}` }, "POST")).status, 405);
    assert.equal((await get(srv.port, "/trace.jsonl", { host: `127.0.0.1:${srv.port}` })).status, 404, "no file of the run is served");
    assert.equal(v2.data.events.some((e: { k: string }) => e.k === "stop"), true);
  } finally { await srv.close(); }
  await assert.rejects(serveMap(temp("asp-map-empty-")), /holds no run yet/);
});

test("the command: what it writes, what it refuses, and what it asks the renderer for", async () => {
  const s = synthetic();
  const dir = temp("asp-map-cmd-");
  mkdirSync(join(dir, "society", "log"), { recursive: true });
  writeFileSync(join(dir, "trace.jsonl"), s.trace); writeFileSync(join(dir, "society", "log", "log.ndjson"), s.log); writeFileSync(join(dir, "report.md"), s.report);
  const x = io(dir);
  await assert.rejects(mapCmd(undefined, {}, x.io), MapUsage);
  await assert.rejects(mapCmd(temp("asp-map-nothing-"), {}, x.io), /trace\.jsonl does not exist/);
  await assert.rejects(mapCmd(dir, { at: "1:00" }, x.io), /--at chooses the time of the still/);
  await assert.rejects(mapCmd(dir, { still: "s.png", at: "soon" }, x.io), /mm:ss/);
  await assert.rejects(mapCmd(dir, { seconds: "5" }, x.io), /--seconds/);
  await assert.rejects(mapCmd(dir, { serve: true, out: "x.html" }, x.io), /--serve/);
  assert.equal(parseAt("12:30"), 750); assert.equal(parseAt("90"), 90);
  const asked: unknown[] = [];
  assert.equal(await mapCmd(dir, { video: "v.mp4", still: "s.png", at: "0:30", portrait: true, seconds: "40" }, x.io, { render: async (o) => { asked.push(o); return { frames: 1200, videoSeconds: 40 }; } }), 0);
  const o = asked[0] as { video: string; still: string; atSeconds: number; portrait: boolean; seconds: number; html: string };
  assert.deepEqual([o.video, o.still, o.atSeconds, o.portrait, o.seconds], [join(dir, "v.mp4"), join(dir, "s.png"), 30, true, 40]);
  assert.match(o.html, /id="data"/);
  assert.equal(existsSync(join(dir, "map.html")), false, "a video or a still alone writes no page into the run folder");
  assert.equal(await mapCmd(dir, {}, x.io), 0);
  assert.ok(existsSync(join(dir, "map.html")));
  assert.equal(readFileSync(join(dir, "map.html"), "utf8").includes(SECRET), false, "without --messages no words");
  assert.equal(await mapCmd(dir, { video: "w.mp4", messages: true, "no-agent-jobs-tile": true }, x.io, { render: async (o) => { asked.push(o); return { frames: 1, videoSeconds: 58 }; } }), 0);
  assert.match((asked[asked.length - 1] as { html: string }).html, /"noAgentJobsTile":true/);
  assert.match((asked[asked.length - 1] as { html: string }).html, /ZZ-SECRET-WORDS/, "--messages shows the words (they are the run's own messages)");
  assert.match(readFileSync(join(dir, "w.messages.txt"), "utf8"), /agent-04 -> Forum/);
  assert.equal(await mapCmd(dir, { still: "s.png" }, x.io, { render: async () => { throw new Error("ffmpeg was not found"); } }), 1);
  assert.ok(x.err.some((l) => /ffmpeg was not found/.test(l)));
  let ended!: () => void; const until = new Promise<void>((r) => { ended = r; });
  const live = io(dir);
  const running = mapCmd(dir, { serve: true, port: "0" }, live.io, { until });
  for (let i = 0; i < 100 && !live.out.some((l) => /open http/.test(l)); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(live.out.some((l) => /open http:\/\/127\.0\.0\.1:\d+\//.test(l)), live.out.join("\n"));
  ended();
  assert.equal(await running, 0);
  assert.equal(await main(["society", "cohort", "map"], io(dir).io), 2, "no folder: the usage");
});

test("the video's browser and encoding: an installed Edge or Chrome is found, never downloaded; the video is yuv420p with the limited range", () => {
  const has = (...paths: string[]) => (p: string) => paths.includes(p);
  const env = { "ProgramFiles(x86)": "C:\\PF86", ProgramFiles: "C:\\PF", LOCALAPPDATA: "C:\\LA", PATH: "" } as NodeJS.ProcessEnv;
  const edge = join("C:\\PF86", "Microsoft", "Edge", "Application", "msedge.exe");
  assert.equal(findBrowser(undefined, env, "win32", has(edge)), edge);
  assert.equal(findBrowser("/opt/x", env, "linux", has("/opt/x")), "/opt/x");
  assert.equal(findBrowser("/opt/missing", env, "linux", has()), undefined, "a named browser that is missing is not replaced by another");
  assert.equal(findBrowser(undefined, { ASP_BROWSER: "/b", PATH: "" }, "linux", has("/b")), "/b");
  assert.equal(findBrowser(undefined, { PATH: "" }, "linux", has()), undefined);
  assert.ok(VIDEO_ARGS.join(" ").includes("format=yuv420p") && VIDEO_ARGS.join(" ").includes("out_range=tv") && VIDEO_ARGS.includes("libx264"));
  assert.ok(storySeconds(42) > 30 && storySeconds(42) < 42);
  // The browser is ended with everything it started: a tree kill on Windows, and nothing at all for a program that has already ended.
  const ran: unknown[][] = [];
  endTree({ pid: 4321, exitCode: null, signalCode: null } as never, "win32", ((c: string, a: string[]) => { ran.push([c, ...a]); return { status: 0 }; }) as never);
  endTree({ pid: 4321, exitCode: 0, signalCode: null } as never, "win32", (() => { throw new Error("not for an ended program"); }) as never);
  assert.deepEqual(ran, [["taskkill", "/pid", "4321", "/T", "/F"]]);
});
