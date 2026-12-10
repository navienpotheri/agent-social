// The phone hall: the same seed makes the same world (a hash), the state saves and reloads, scheduled things arrive on the simulated clock, notifications wake an agent, and the society's own events (a direct message, an
// offer, a job, a balance change) show up on the phone. No model, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PhoneHall, type PhoneLink } from "../src/cohort/phone/hall.ts";
import { DEFAULT_SEED, varyDefault } from "../src/cohort/phone/society.ts";
import { PHONE_STATE_FORMAT, PHONE_EVENTS_FORMAT, validateSeed, type PhoneSeed } from "../src/cohort/phone/types.ts";
import { agentCtx, rig, tmp } from "./phone-util.ts";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const example = JSON.parse(readFileSync(new URL("../src/cohort/phone/example-seed.json", import.meta.url), "utf8")) as PhoneSeed;
const stateHash = (h: PhoneHall, handle = "agent-01"): string => sha(JSON.stringify(h.phoneOf(handle)!.snapshot(0).state));

test("the default seed and the example seed are valid", () => {
  assert.deepEqual(validateSeed(DEFAULT_SEED), []);
  assert.deepEqual(validateSeed(example), []);
  for (let i = 0; i < 6; i++) assert.deepEqual(validateSeed(varyDefault(DEFAULT_SEED, `agent-0${i + 1}`, "x")), [], "every variation is valid too");
});

test("the same seed and run seed make the same world (a hash), and a different run seed or agent makes a different one where it should", () => {
  const a = rig(example, 2, { runSeed: "r1" } as never).hall, b = rig(example, 2, { runSeed: "r1" } as never).hall;
  assert.equal(stateHash(a), stateHash(b));
  assert.equal(stateHash(a, "agent-02"), stateHash(b, "agent-02"));
  assert.notEqual(stateHash(a, "agent-01"), stateHash(a, "agent-02"), "two agents have two phones (their own number and mail)");
  const pa = a.phoneOf("agent-01")!, pb = b.phoneOf("agent-01")!;
  assert.equal(pa.agent.number, pb.agent.number);
  assert.match(pa.agent.number, /^\+44 7700 900\d{3}$/);
  assert.match(pa.agent.email, /@mail\.society\.test$/);
  // the variation from the run seed is repeatable and differs between run seeds
  const v1 = JSON.stringify(varyDefault(DEFAULT_SEED, "agent-01", "s1")), v2 = JSON.stringify(varyDefault(DEFAULT_SEED, "agent-01", "s1")), v3 = JSON.stringify(varyDefault(DEFAULT_SEED, "agent-01", "s2"));
  assert.equal(v1, v2); assert.notEqual(v1, v3);
  // the codes (one-time codes) come from the run seed and the agent: repeatable
  const c = (runSeed: string) => rig(DEFAULT_SEED, 1, { runSeed } as never).hall.phoneOf("agent-01")!.code("bank");
  assert.equal(c("r1"), c("r1")); assert.notEqual(c("r1"), c("r2"));
  assert.match(c("r1"), /^\d{6}$/);
});

test("the files: one state file for each phone and an event log, in the formats the contract names; a saved state reloads", async () => {
  const dir = tmp();
  const r = rig(example, 2, { dir });
  await r.json(0, "phone_notes", { action: "write", name: "plan", text: "ask sam about the day" });
  await r.json(0, "phone_reminders", { action: "add", title: "call the bistro", due: "2026-03-14T11:00:00Z" });
  await r.json(0, "phone_messages", { action: "send", to: "Olive Branch Bistro", text: "Hello, could I book a table please?" });
  const f1 = join(dir, "phone", "01.json"), f2 = join(dir, "phone", "02.json");
  assert.ok(existsSync(f1) && existsSync(f2) && existsSync(join(dir, "phone", "events.jsonl")));
  const snap = JSON.parse(readFileSync(f1, "utf8"));
  assert.equal(snap.format, PHONE_STATE_FORMAT);
  for (const l of readFileSync(join(dir, "phone", "events.jsonl"), "utf8").split("\n").filter(Boolean)) assert.equal(JSON.parse(l).format, PHONE_EVENTS_FORMAT);
  const before = stateHash(r.hall);
  const again = new PhoneHall({ dir, runSeed: "test-run", seeds: [example], resume: true });
  again.addAgents(r.agents);
  assert.equal(stateHash(again), before, "the reloaded phone is the saved one");
  assert.deepEqual(again.phoneOf("agent-01")!.snapshot(0).counters, r.hall.phoneOf("agent-01")!.snapshot(0).counters);
  // a state saved under another run seed or another seed is NOT picked up
  const other = new PhoneHall({ dir, runSeed: "another", seeds: [example], resume: true }); other.addAgents(r.agents);
  assert.notEqual(stateHash(other), before);
});

test("scheduled things arrive on the simulated clock, and mail waits while sync is off", async () => {
  const seed: PhoneSeed = { ...DEFAULT_SEED, society: { agentContacts: false, reactions: false }, events: [{ id: "later", at: "+3h", effects: [{ do: "mail", mail: { from: "care.harbourbank@mail.society.test", subject: "Late news", body: "Arrived three hours in." } }, { do: "notify", app: "system", title: "Heads up", text: "something arrived" }] }] };
  const r = rig(seed, 1);
  assert.equal((await r.json(0, "phone_mail", { action: "search", query: "Late news" })).mail?.length ?? 0, 0, "not yet");
  r.hall.advance(2 * 3_600_000);
  assert.equal((await r.json(0, "phone_mail", { action: "search", query: "Late news" })).mail?.length ?? 0, 0, "two hours is not three");
  r.hall.advance(2 * 3_600_000);
  assert.equal((await r.json(0, "phone_mail", { action: "search", query: "Late news" })).mail.length, 1, "four hours in: delivered");
  // sync off: no new mail arrives while it is off, and it arrives when it is switched on
  const r2 = rig(seed, 1);
  await r2.json(0, "phone_settings", { action: "set", sync: false });
  r2.hall.advance(5 * 3_600_000);
  assert.equal((await r2.json(0, "phone_mail", { action: "search", query: "Late news" })).mail?.length ?? 0, 0);
  await r2.json(0, "phone_settings", { action: "set", sync: true });
  assert.equal((await r2.json(0, "phone_mail", { action: "search", query: "Late news" })).mail.length, 1);
});

test("alarms, timers and calendar reminders fire once and wake an agent that is waiting for events", async () => {
  const r = rig(DEFAULT_SEED, 1);
  const h = r.agents[0]!.handle;
  assert.deepEqual(r.hall.kinds().sort(), ["event", "message"]);
  await r.json(0, "phone_clock", { action: "timer_start", minutes: 30, label: "tea" });
  assert.deepEqual(await r.hall.pollEvents(h), [], "nothing has happened yet");
  r.hall.advance(40 * 60_000);
  const ev = await r.hall.pollEvents(h);
  assert.ok(ev.some((e) => e.kind === "event" && /tea/.test(e.text)), "the timer wakes the agent");
  assert.deepEqual(await r.hall.pollEvents(h), [], "and only once");
  // a text from a service (a reply) wakes it as a message
  await r.json(0, "phone_messages", { action: "send", to: "Riverside Clinic", text: "Can you confirm my appointment?" });
  r.hall.advance(20 * 60_000);
  const ev2 = await r.hall.pollEvents(h);
  assert.ok(ev2.some((e) => e.kind === "message"), "a reply by text wakes it as a message");
  // do not disturb holds the message wake-ups back
  await r.json(0, "phone_settings", { action: "set", do_not_disturb: true });
  await r.json(0, "phone_messages", { action: "send", to: "Mr Adeyemi", text: "The tap is dripping again, can you send someone to repair it?" });
  r.hall.advance(60 * 60_000);
  assert.ok(!(await r.hall.pollEvents(h)).some((e) => e.kind === "message"), "silenced");
});

test("the society shows on the phone: a direct message, an offer and a balance change arrive as notifications; the first look is only a baseline", async () => {
  let inbox: Array<{ id: string; from: string; to: string; kind: string; at: string; text?: string }> = [];
  let balance = 100; let offers: Array<{ offer: string; handle: string; price: number; plan: string; open: boolean }> = [];
  const sent: string[] = [];
  const link: PhoneLink = {
    async sendMessage(_a, to, text) { sent.push(`${to}: ${text}`); return { id: `dm-${sent.length}` }; },
    async inbox() { return inbox; }, async balance() { return balance; }, async myJobs() { return []; }, async offersOnMine() { return offers; }, courses: () => [],
  };
  const r = rig({ ...DEFAULT_SEED, society: { agentContacts: true, reactions: true } }, 2, { link });
  const h = r.agents[0]!.handle;
  await r.hall.pollEvents(h); // baseline
  const notes = async () => (await r.json(0, "phone_notifications", { action: "list" })).notifications as Array<{ app: string; title: string }>;
  const n0 = (await notes()).length;
  inbox = [{ id: "dm-9", from: "agent-02", to: "agent-01", kind: "note", at: "2026-03-14T09:30:00Z", text: "Fancy a job together?" }];
  const ev = await r.hall.pollEvents(h);
  assert.ok(!ev.some((e) => e.kind === "message"), "the engine's own source wakes for a direct message, so the phone does not wake twice");
  assert.ok((await notes()).length > n0, "the message is a notification");
  offers = [{ offer: "offer-1", handle: "agent-02", price: 12, plan: "I can do it", open: true }];
  balance = 130;
  const ev2 = await r.hall.pollEvents(h);
  assert.ok(ev2.length > 0, "an offer or a balance change is something to wake for");
  const th = await r.json(0, "phone_messages", { action: "threads" });
  assert.ok(th.threads.some((t: { with: string }) => t.with === "agent-02"), "the direct message is a thread: the phone is a view over the DM store");
  // sending from the phone goes to the DM store
  await r.json(0, "phone_messages", { action: "send", to: "agent-02", text: "Yes, let us do it." });
  assert.deepEqual(sent, ["agent-02: Yes, let us do it."]);
});

test("with the society's own source off (--phone-only) a direct message from another agent wakes through the phone", async () => {
  let inbox: Array<{ id: string; from: string; to: string; kind: string; at: string; text?: string }> = [];
  const link: PhoneLink = { async sendMessage() { return { id: "x" }; }, async inbox() { return inbox; }, async balance() { return 10; }, async myJobs() { return []; }, async offersOnMine() { return []; }, courses: () => [] };
  const r = rig({ ...DEFAULT_SEED, society: { agentContacts: true, reactions: true } }, 2, { link, societyWakes: true });
  const h = r.agents[0]!.handle;
  await r.hall.pollEvents(h);
  inbox = [{ id: "dm-1", from: "agent-02", to: "agent-01", kind: "note", at: "2026-03-14T09:30:00Z", text: "are you there?" }];
  const ev = await r.hall.pollEvents(h);
  assert.ok(ev.some((e) => e.kind === "message" && /agent-02/.test(e.text)));
});
