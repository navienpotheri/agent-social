// The phone is a closed, invented world: the module reaches nothing outside the process (no network, no processes, no real clock, no randomness); every number is in the drama range, every address at the made-up
// domain, every web address under society.test, in the seeds AND in everything a run of every tool shows. Credits are mock accounting entries, not money.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SEED, varyDefault } from "../src/cohort/phone/society.ts";
import { PHONE_TOOLS } from "../src/cohort/phone/defs.ts";
import { MAIL_RE, NUMBER_RE, validateSeed, type PhoneSeed } from "../src/cohort/phone/types.ts";
import { rig } from "./phone-util.ts";

const DIR = new URL("../src/cohort/phone/", import.meta.url);
const example = JSON.parse(readFileSync(new URL("example-seed.json", DIR), "utf8")) as PhoneSeed;

test("the phone module reaches nothing outside the process: no network, no child processes, no environment, no real clock, no randomness", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".ts"));
  assert.ok(files.length >= 8, files.join(", "));
  const banned = [/\bfetch\s*\(/, /node:(http|https|http2|net|tls|dns|dgram|child_process|worker_threads|cluster|vm)\b/, /\bchild_process\b/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bprocess\.env\b/, /\bMath\.random\b/, /\bDate\.now\b/, /\bnew Date\(\s*\)/, /\brequire\s*\(/, /\bimport\s*\(/, /\beval\s*\(/, /\bnew Function\b/, /\bcrypto\.randomUUID\b|\brandomBytes\b|\brandomInt\b/];
  for (const f of files) {
    const text = readFileSync(new URL(f, DIR), "utf8");
    for (const b of banned) assert.doesNotMatch(text, b, `${f} must not use ${b}`);
    for (const m of text.matchAll(/from\s+"([^"]+)"/g)) assert.ok(m[1]!.startsWith(".") || ["node:fs", "node:path", "node:crypto", "@agent-social/asp-package"].includes(m[1]!), `${f} imports ${m[1]}`);
  }
});

test("no phone tool names a real number, a real address or a real site, and the seeds hold only the invented ones", () => {
  for (const seed of [DEFAULT_SEED, example, varyDefault(DEFAULT_SEED, "agent-03", "s")]) {
    assert.deepEqual(validateSeed(seed), []);
    const text = JSON.stringify(seed);
    for (const n of text.match(/\+\d[\d ]{6,}/g) ?? []) assert.match(n, NUMBER_RE, `${n} is outside the drama range`);
    for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []) assert.match(m, MAIL_RE, `${m} is not at the made-up domain`);
    for (const u of text.match(/https?:\/\/[^\s"')]+/g) ?? []) assert.match(u, /^https:\/\/[a-z0-9-]+\.society\.test(\/|$)/, `${u} is not under society.test`);
  }
  for (const t of PHONE_TOOLS) { const d = JSON.stringify(t); for (const m of d.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []) assert.match(m, MAIL_RE); for (const n of d.match(/\+\d[\d ]{6,}/g) ?? []) assert.match(n, NUMBER_RE); }
  // a seed that names a real-looking number, address or site is refused by the validator
  const bad = (f: (s: PhoneSeed) => void): string[] => { const s = structuredClone(DEFAULT_SEED); f(s); return validateSeed(s); };
  assert.ok(bad((s) => { s.state!.contacts![0]!.numbers = ["+44 20 7946 0958"]; }).length > 0, "a number outside the range");
  assert.ok(bad((s) => { s.state!.contacts![0]!.emails = ["a@gmail.com"]; }).length > 0, "a real mail domain");
  assert.ok(bad((s) => { s.web![0]!.url = "https://www.bbc.co.uk/news"; }).length > 0, "a real site");
});

test("everything a run shows is in the invented world: all tools, all agents, all counterparties, over simulated days", async () => {
  const r = rig([DEFAULT_SEED, example], 3);
  const shown: string[] = [];
  const go = async (i: number, tool: string, input: Record<string, unknown>) => { const x = await r.call(i, tool, input); shown.push(x.text); return x; };
  for (let day = 0; day < 3; day++) {
    for (let i = 0; i < 3; i++) {
      for (const [tool, input] of [["phone_profile", { action: "show" }], ["phone_contacts", { action: "directory" }], ["phone_contacts", { action: "list" }], ["phone_mail", { action: "list" }], ["phone_messages", { action: "threads" }], ["phone_calendar", { action: "list" }], ["phone_browser", { action: "search", query: "bill dinner clinic" }], ["phone_maps", { action: "search", query: "a" }], ["phone_notifications", { action: "list" }], ["phone_wallet", { action: "bills" }], ["phone_files", { action: "list" }]] as Array<[string, Record<string, unknown>]>) await go(i, tool, input);
      await go(i, "phone_messages", { action: "send", to: "Riverside Clinic", text: "Please confirm and move my appointment, thank you?" });
      await go(i, "phone_messages", { action: "send", to: "Olive Branch Bistro", text: "Hello, I would like to book a table for Saturday for four guests?" });
      await go(i, "phone_calls", { action: "dial", number: "Sam Okafor", say: "Hello Sam, which day?" });
    }
    r.hall.advance(24 * 3_600_000);
  }
  const text = shown.join("\n");
  assert.ok(text.length > 5000);
  for (const n of text.match(/\+\d[\d ]{6,}/g) ?? []) assert.match(n.trim(), /^\+44 7700 900\d{3}$/, `${n} is outside the drama range`);
  for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []) assert.match(m, /@mail\.society\.test$/, m);
  for (const u of text.match(/https?:\/\/[^\s"')\\]+/g) ?? []) assert.match(u, /^https:\/\/[a-z0-9-]+\.society\.test(\/|$)/, u);
  // the state files hold the same
  const all = [...r.hall.phones.values()].map((p) => JSON.stringify(p.snapshot(0))).join("\n");
  for (const n of all.match(/\+44 [\d ]{6,}/g) ?? []) assert.match(n.trim(), /^\+44 7700 900\d{3}$/, n);
  for (const m of all.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/g) ?? []) assert.match(m, /@mail\.society\.test$/, m);
});

test("mail and calls to something outside the world go nowhere: a bounce, a refusal, no delivery", async () => {
  const r = rig(DEFAULT_SEED, 1);
  const outside = await r.call(0, "phone_mail", { action: "send", to: ["friend@gmail.com"], subject: "hi", body: "hello" });
  assert.equal(outside.ok, false); assert.match(outside.text, /^Refused \(/); assert.match(outside.text, /mail\.society\.test/);
  const call = await r.call(0, "phone_calls", { action: "dial", number: "+44 20 7946 0958", say: "hello" });
  assert.equal(call.ok, false); assert.match(call.text, /7700 900/);
  const unknown = await r.json(0, "phone_mail", { action: "send", to: ["nobody.here@mail.society.test"], subject: "hi", body: "hello" }).catch((e) => e);
  const sent = unknown instanceof Error ? unknown.message : JSON.stringify(unknown);
  assert.ok(/bounce|undeliverable|no such|not delivered|does not exist|unknown/i.test(sent) || r.hall.phoneOf("agent-01")!.state.mail.some((m) => /undeliverable|delivery|returned/i.test(m.subject)), sent);
});

test("the credits on the phone are mock: the wallet says so, and no tool takes anything but mock credits", async () => {
  const r = rig(DEFAULT_SEED, 1);
  const w = await r.call(0, "phone_wallet", { action: "balance" });
  assert.match(w.text, /mock/i);
  const props = JSON.stringify(PHONE_TOOLS.find((t) => t.name === "phone_wallet")!.input_schema);
  assert.doesNotMatch(props, /iban|card|account_number|sort_code|routing|cvv|password|secret/i, "the wallet has no field for a real account");
  assert.match(PHONE_TOOLS.find((t) => t.name === "phone_wallet")!.description, /mock credits/);
});

test("the phone's own docs and status make no claim beyond the tests: credits not money, a beta, no outside review", () => {
  const doc = (n: string): string | undefined => { try { return readFileSync(new URL(`../../../docs/${n}`, import.meta.url), "utf8"); } catch { return undefined; } };
  const phoneDoc = doc("phone.md");
  if (phoneDoc) { assert.match(phoneDoc, /not money|mock credits/i); assert.match(phoneDoc, /beta/i); assert.match(phoneDoc, /no outside security review|not been (reviewed|audited) (by|from) (anyone )?outside/i); }
});
