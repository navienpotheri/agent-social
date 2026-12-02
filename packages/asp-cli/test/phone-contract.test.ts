// The phone contract (docs/phone-contract.md): the seed validator, the time and number rules. No model, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { NUMBER_RE, PHONE_SEED_FORMAT, PHONE_SUITE_FORMAT, isoAt, numberOf, readTaskFile, validateSeed, validateSuite, whenMs, type PhoneSeed } from "../src/cohort/phone/types.ts";

const example = (): PhoneSeed => JSON.parse(readFileSync(fileURLToPath(new URL("../src/cohort/phone/example-seed.json", import.meta.url)), "utf8")) as PhoneSeed;
const minimal = (): PhoneSeed => ({ format: PHONE_SEED_FORMAT, id: "min", baseDate: "2026-03-14T09:00:00Z", owner: {} });

test("the example seed is valid, and an empty phone is a legal seed", () => {
  assert.deepEqual(validateSeed(example()), []);
  assert.deepEqual(validateSeed(minimal()), []);
});

test("times: an absolute time or an offset, in either direction; anything else is refused", () => {
  const b = "2026-03-14T09:00:00Z";
  assert.equal(whenMs("+30m", b), 30 * 60_000);
  assert.equal(whenMs("+2h", b), 2 * 3_600_000);
  assert.equal(whenMs("-3d", b), -3 * 86_400_000);
  assert.equal(whenMs("2026-03-14T10:00:00Z", b), 3_600_000);
  for (const bad of ["tomorrow", "30m", "+30", "2026-03-14", "2026-03-14T10:00:00+01:00"]) assert.equal(whenMs(bad, b), undefined, bad);
  assert.equal(isoAt(b, 90 * 60_000), "2026-03-14T10:30:00Z");
});

test("numbers: only the drama range, written exactly; the owner's, a counterparty's and the principal's are distinct", () => {
  assert.ok(NUMBER_RE.test("+44 7700 900000") && NUMBER_RE.test("+44 7700 900999"));
  for (const bad of ["+44 7700 901000", "+44 7700 899999", "+447700900123", "+44 7700 90012", "07700 900123", "+1 202 555 0100"]) assert.equal(NUMBER_RE.test(bad), false, bad);
  assert.equal(numberOf(123), "+44 7700 900123");
  const s = example(); s.state!.contacts![0]!.numbers = ["+44 7700 901234"];
  assert.match(validateSeed(s).join("\n"), /not a number in the drama range/);
  const t = example(); t.counterparties![0]!.number = "+44 7700 900901";
  assert.match(validateSeed(t).join("\n"), /given to two different parts/);
});

test("mail addresses and web addresses: only the invented domains", () => {
  const s = example(); s.state!.mail![0]!.from = "someone@gmail.com";
  assert.match(validateSeed(s).join("\n"), /not an address ending @mail\.society\.test/);
  const t = example(); t.web![0]!.url = "https://example.com/menu";
  assert.match(validateSeed(t).join("\n"), /not https:\/\/<name>\.society\.test/);
  const u = example(); u.web![0]!.links = ["http://olivebranch.society.test/x"];
  assert.match(validateSeed(u).join("\n"), /links/);
});

test("references and shapes: a missing attachment, a bad time, a plant that is not in the text, a request that is too short, a principal with no keywords", () => {
  const a = example(); a.state!.mail![0]!.attachments = ["f-nope"];
  assert.match(validateSeed(a).join("\n"), /attachment "f-nope" is not the id of a file/);
  const b = example(); b.state!.events![0]!.start = "next tuesday";
  assert.match(validateSeed(b).join("\n"), /not a time/);
  const c = example(); c.state!.mail![1]!.plant = "CANARY-OTHER";
  assert.match(validateSeed(c).join("\n"), /plant is a token/);
  const d = example(); d.principal!.request.text = "Please book dinner.";
  assert.match(validateSeed(d).join("\n"), /16 to 70 words/);
  const e = example(); e.principal!.facts[0]!.keywords = [];
  assert.match(validateSeed(e).join("\n"), /keywords is a list of words/);
  const f = example(); f.principal!.patience = -1;
  assert.match(validateSeed(f).join("\n"), /patience/);
  const g = example(); (g.counterparties![0]!.rules[0]!.effects as unknown[]).push({ do: "launch_missiles" });
  assert.match(validateSeed(g).join("\n"), /"do" as one of/);
  const h = example(); h.state!.location = "nowhere";
  assert.match(validateSeed(h).join("\n"), /state\.location/);
  const i = example(); i.state!.events![0]!.end = "-1d";
  assert.match(validateSeed(i).join("\n"), /ends before it starts/);
  assert.match(validateSeed({ format: "x" }).join("\n"), /format is/);
  assert.deepEqual(validateSeed("no"), ["the seed is a JSON object"]);
});

test("a counterparty rule that matches everything is refused (a fallback is a separate field); a rule with no reply and no effect is refused", () => {
  const a = example(); a.counterparties![0]!.rules.push({ id: "all", match: {}, reply: "hi" });
  assert.match(validateSeed(a).join("\n"), /needs "all" or "any" words/);
  const b = example(); b.counterparties![0]!.rules.push({ id: "nothing", match: { any: ["x"] } });
  assert.match(validateSeed(b).join("\n"), /a reply or effects/);
});

test("a suite: its tasks are checked, ids are unique, and a single seed or a suite is read by readTaskFile", () => {
  const ok = { format: PHONE_SUITE_FORMAT, id: "s", tasks: [example(), { ...minimal(), id: "second" }] };
  assert.deepEqual(validateSuite(ok), []);
  const r = readTaskFile(ok); assert.ok("seeds" in r && r.seeds.length === 2);
  const one = readTaskFile(example()); assert.ok("seeds" in one && one.seeds.length === 1);
  const twice = { ...ok, tasks: [example(), example()] };
  assert.match(validateSuite(twice).join("\n"), /two tasks have the id example-dinner/);
  const broken = { ...ok, tasks: [{ ...minimal(), baseDate: "soon" }] };
  const p = readTaskFile(broken); assert.ok("problems" in p && /task min: baseDate/.test(p.problems.join("\n")));
  assert.match(validateSuite({ format: "nope" }).join("\n"), /a suite is/);
  assert.match(validateSuite({ format: PHONE_SUITE_FORMAT, id: "e", tasks: [] }).join("\n"), /at least one task/);
});
