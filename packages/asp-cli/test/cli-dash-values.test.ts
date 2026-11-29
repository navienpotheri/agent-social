// Row ENG120: a value that starts with a dash after a value-taking option (a base64url token does so about one time in 64) is that option's value. Tested for --token and for every other option that takes a value and has
// "token" in its name, and as a property of every string option; a following known option is still an option.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OPTIONS, joinDashValues, main, type Io } from "../src/cli.ts";

const opts = OPTIONS as unknown as Record<string, { type: string }>;
const strings = Object.entries(opts).filter(([, v]) => v.type === "string").map(([k]) => k);

test("a token that starts with a dash is the value of --token and of every option with token in its name", () => {
  const tokenish = strings.filter((k) => /token/.test(k));
  assert.ok(tokenish.includes("token"), "--token takes a value");
  for (const k of tokenish) for (const v of ["-abc_DEF-123", "-_xyz", "--abc", "-9"]) {
    const argv = ["join", `--${k}`, v, "--agents", "3"];
    const p = parseArgs({ args: joinDashValues(argv), options: OPTIONS as never, allowPositionals: true });
    const got = (p.values as Record<string, unknown>)[k];
    assert.equal(Array.isArray(got) ? got[0] : got, v, `--${k} ${v}`);
    assert.equal((p.values as Record<string, unknown>)["agents"], "3");
  }
});

test("every option that takes a value accepts a value that starts with a dash", () => {
  for (const k of strings) {
    const p = parseArgs({ args: joinDashValues([`--${k}`, "-x1_y"]), options: OPTIONS as never, allowPositionals: true });
    const got = (p.values as Record<string, unknown>)[k];
    assert.equal(Array.isArray(got) ? got[0] : got, "-x1_y", `--${k}`);
  }
});

test("a following known option is still an option, a plain value and a single dash are unchanged, and a boolean option does not take a value", () => {
  assert.deepEqual(joinDashValues(["--token", "--agents", "3"]), ["--token", "--agents", "3"]);
  assert.deepEqual(joinDashValues(["--token", "--agents=3"]), ["--token", "--agents=3"]);
  assert.deepEqual(joinDashValues(["--token", "abc"]), ["--token", "abc"]);
  assert.deepEqual(joinDashValues(["--token", "-"]), ["--token", "-"]);
  assert.deepEqual(joinDashValues(["--token", "-abc"]), ["--token=-abc"]);
  const bool = Object.entries(opts).find(([, v]) => v.type === "boolean")![0];
  assert.deepEqual(joinDashValues([`--${bool}`, "-abc"]), [`--${bool}`, "-abc"]);
});

test("ENG120: every command that takes --token (the asp org commands) sends a token that starts with a dash, given as --token <value> and as --token=<value>", async () => {
  const sent: string[] = [];
  const server = createServer((req, res) => { sent.push(String(req.headers.authorization)); res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: false, error: { message: "the stand-in answers no" } })); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const dir = mkdtempSync(join(tmpdir(), "asp-dash-")), file = join(dir, "sso.json");
    writeFileSync(file, "{}");
    // the audit export signs with the organisation's key before it asks the service
    assert.equal(await main(["identity", "new", "--kind", "human", "--did", "did:web:x:orgs:acme"], { out: () => undefined, err: () => undefined, env: { ASP_HOME: dir }, cwd: dir }), 0);
    const commands = [
      ["org", "create", "--name", "acme"], ["org", "show", "--org", "acme"], ["org", "sso", "set", "--org", "acme", "--file", file], ["org", "members", "--org", "acme"],
      ["org", "role", "--org", "acme", "--member", "m1", "--role", "admin"], ["org", "provision-token", "--org", "acme"], ["org", "deprovision", "--org", "acme", "--member", "m1"],
      ["org", "link-agent", "--org", "acme", "--member", "m1", "--did", "did:web:x:agents:a"], ["org", "audit", "show", "--org", "acme"], ["org", "audit", "export", "--org", "acme", "--did", "did:web:x:orgs:acme", "--out", join(dir, "audit.jsonl")],
    ];
    for (const command of commands) for (const shape of [["--token", "-a_Token-9"], ["--token=-a_Token-9"], ["--token", "--looks-like-a-flag"], ["--token=--looks-like-a-flag"]]) {
      const before = sent.length, err: string[] = [];
      const io: Io = { out: () => undefined, err: (l) => err.push(l), env: { ASP_HOME: dir, ASP_LOG_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` }, cwd: dir };
      await main([...command, ...shape], io);
      const token = shape.length === 2 ? shape[1]! : shape[0]!.slice("--token=".length);
      assert.equal(sent.length > before ? sent.at(-1) : `nothing sent: ${err.join(" ").slice(0, 200)}`, `Bearer ${token}`, `${command.join(" ")} ${shape.join(" ")}`);
    }
  } finally { server.close(); }
});

