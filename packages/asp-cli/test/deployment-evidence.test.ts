// The owner's deployment evidence of 2026-11-22 (steps 2 to 4), as relayed: the encryption check closes DK1411 with its evidence file and the questionnaire answer; the restore drills give gate 13 its evidence and GV6 its
// database restore clause only (the row stays partial); the outside monitor makes DK1503 partial and not closed; the live-run checklist records each fact; the guides carry the findings (a keyword monitor because the
// free plan forces HEAD and the old server answers HEAD with 401; the supply monitor and the status copy after step 5); and no key text appears anywhere in them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const root = new URL("../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8").replace(/\r\n/g, "\n");
const register = read("docs/gaps-register.md");
const rowOf = (id: string) => register.split("\n").filter((l) => l.startsWith(`| ${id} |`));
const BS = String.fromCharCode(92);
const status = (row: string) => { const c = row.split("|").map((x) => x.trim()); return c[c.length - 2]; };
const HEAD = "sha256:503a57fe9540ba2c5b6d9e7d2e48e3652dfa4dde5989b353c51bd0bc870094fc";
const FILES = ["docs/live-run-checklist.md", "docs/procurement/encryption-evidence.md", "docs/procurement/security-questionnaire.md", "docs/owner-setup-operations.md", "docs/deployment-plan.md", "docs/deployment-walkthrough.md"];

test("DK1411 is closed with its evidence file, and answer 29 of the questionnaire reads Yes with it and says what is not claimed", () => {
  const rows = rowOf("DK1411");
  assert.equal(rows.length, 1);
  assert.equal(status(rows[0]!), "closed");
  assert.match(rows[0]!, /\*\*Closed 2026-11-22:\*\*/);
  assert.match(rows[0]!, /docs\/procurement\/encryption-evidence\.md/);
  const ev = read("docs/procurement/encryption-evidence.md");
  for (const frag of ["asp-log", "agent-social-511217", "asia-south1-a", "Google-managed", "snapshot", "one boot disk", "not separately checked", "Not claimed", "nothing here was run or checked by a worker"]) assert.ok(ev.includes(frag), frag);
  const q = read("docs/procurement/security-questionnaire.md");
  const a29 = q.split("\n").find((l) => l.startsWith("29. **Encryption at rest?**"))!;
  assert.match(a29, /^29\. \*\*Encryption at rest\?\*\* Yes\./);
  assert.match(a29, /docs\/procurement\/encryption-evidence\.md/);
  assert.match(a29, /not the customer's/, "the key is the provider's");
  assert.match(a29, /nobody outside has reviewed it/);
});

test("the restore drills close nothing that they do not cover: GV6 stays partial with the database clause, and the head and the record count agree with the checklist", () => {
  const gv6 = rowOf("GV6").find((r) => r.split("|").length === 12)!;
  assert.ok(gv6.split("|")[7]!.trim().startsWith("partial"), "GV6 stays partial (its status cell begins with the word partial)");
  assert.ok(gv6.includes(HEAD));
  assert.match(gv6, /404 records/);
  assert.match(gv6, /whole-city restore/);
  const list = read("docs/live-run-checklist.md");
  const sec = list.slice(list.indexOf("## The owner's deployment evidence of 2026-11-22"));
  assert.ok(sec.includes(HEAD) && /404 records/.test(sec));
  for (const frag of ["first run copied 4 files, the second copied 0 and found 4 already there", "hooked as the last line of `/usr/local/bin/asp-backup`", "private line had been shown on screen", "the six old objects were deleted", "only the age public key", "permission denied for schema public", "5848af56", "DRILL PASSED", "decrypted by the owner with the private key from his password manager", "Launch gate 13", "for the database only", "GV6 stays partial"]) assert.ok(sec.includes(frag), frag);
});

test("the outside monitor was set up first (DK1503 partial), and the checklist records the alert test and the findings; the later evidence closes it (see the test below)", () => {
  const row = rowOf("DK1503")[0]!;
  assert.equal(status(row), "closed");
  assert.match(row, /13:40:34 UTC, started 13:43:19 UTC/);
  assert.match(row, /wait for step 5/);
  const sec = read("docs/live-run-checklist.md");
  for (const frag of ["UptimeRobot", "keyword monitor", "forces the HEAD method", "answers HEAD with 401", "/economy/supply", "13:40:34 UTC", "13:43:19 UTC", "Down mail and the Up mail", "gs://agent-social-511217-asp-status", "objectAdmin", "/etc/asp-status", "overwrite test passed", "DK1503 stays partial"]) assert.ok(sec.includes(frag), frag);
});

test("the guides carry the findings: a keyword monitor and not a plain check, the supply monitor and the status copy after step 5, and the status host as ready and not yet working", () => {
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md"]) {
    const d = read(p);
    for (const frag of ["keyword monitor", "answers HEAD with 401", "after step 5", "gs://agent-social-511217-asp-status", "**After this step (it is not part of this step's check):**", "That settles DK1503."]) assert.ok(d.includes(frag), `${p}: ${frag}`);
    assert.doesNotMatch(d, /two checks on `\$SITE\/health`/, `${p}: the old two-check instruction is gone`);
  }
  const ops = read("docs/owner-setup-operations.md");
  assert.match(ops, /Do not use a plain HTTP check on the free plan/);
  assert.match(ops, /Status \(updated 2026-11-22\)/);
  assert.match(ops, /after step 5 of the deployment plan/);
  assert.match(read("docs/owner-questions-all.md"), /DK1411 \(encryption at rest\): the owner verified/);
});

test("no key text appears in the evidence: no private key, no age public key, no service-account key, no token", () => {
  for (const p of FILES) {
    const d = read(p);
    assert.doesNotMatch(d, /AGE-SECRET-KEY-1[0-9A-Z]{10,}/, `${p}: no age private key`);
    assert.doesNotMatch(d, /\bage1[0-9a-z]{40,}\b/, `${p}: no age public key text`);
    assert.doesNotMatch(d, /BEGIN [A-Z ]*PRIVATE KEY|"private_key"|sk-[A-Za-z0-9]{20,}/, `${p}: no key material`);
  }
});

test("steps 5, 6, 8 and the end of step 4 (as relayed): DK95 and DK1503 are closed on their Done lines, DK1802 and DK1803 advanced and stayed partial that day (DK1802 closed that evening, DK1803 on 2026-11-29), DK9, DK546, DK650 advance only, and DK52 is not advanced", () => {
  const cell = (id: string, n: number) => rowOf(id).find((r) => r.split("|").length === 9)!.split("|")[n]!.trim();
  assert.equal(cell("DK95", 7), "closed");
  assert.match(cell("DK95", 4), /Closed 2026-11-22/);
  assert.match(cell("DK95", 4), /4500 minted, 4500 signed, 0 unsigned/);
  assert.match(cell("DK95", 4), /log seq 405 to 413/);
  assert.equal(cell("DK1503", 7), "closed");
  assert.match(cell("DK1503", 4), /14:30:30 UTC/);
  assert.match(cell("DK1503", 4), /The Up mails are to be confirmed by the owner/);
  assert.equal(cell("DK1802", 7), "closed", "DK1802 closed later the same evening, when its Done line was met (see the test on the two live runs)");
  assert.match(cell("DK1802", 4), /Still to run, and so not closed/);
  assert.equal(cell("DK1803", 7), "closed", "DK1803 closed on 2026-11-29 (UC-2303), when its Done line was met by tests");
  assert.match(cell("DK1803", 4), /Not yet shown/, "the note of 2026-11-22 stays");
  assert.match(cell("DK1803", 5), /CLOSED 2026-11-29[\s\S]*service-build\.test\.ts/);
  for (const id of ["DK9", "DK650"]) { assert.equal(cell(id, 7), "partial", `${id} stays partial`); assert.match(cell(id, 4), /Advanced 2026-11-22/); }
  assert.equal(cell("DK546", 7), "closed", "DK546 closed later the same evening");
  assert.match(cell("DK52", 4), /Seen 2026-11-22/);
  assert.match(cell("DK52", 4), /this row is not advanced/);
  const dk1805 = rowOf("DK1805")[0]!;
  assert.match(dk1805, /Partly degraded/);
  assert.match(dk1805, /The society is quiet; every service is up\./);
  assert.equal(status(dk1805), "open");
});

test("the checklist records steps 5, 6, 8 and the end of step 4 with their figures, says that not all smoke lines were 200, and states the risk of the admin token shown on screen", () => {
  const sec = read("docs/live-run-checklist.md");
  const part = sec.slice(sec.indexOf("continued (steps 5, 6, 8"));
  for (const frag of ["bbfa5afa", "ce353a1", "bbfa5af", "build block with schema fingerprints", "no \"closed on this service\" line", "4500 minted, 0 signed, 4500 unsigned", "--require-signed` FAILED", "log seq 405 to 413", "4500 minted, 4500 signed, 0 unsigned", "log seq 413", "23 of 24 pages answered ok 200", "/watch/findings", "--watch-interval", "not all lines were 200", "Balanced:", "/etc/cron.d/asp-status-copy", "https://storage.googleapis.com/agent-social-511217-asp-status/status.html", "14:30:30 UTC", "14:33:21Z", "14:34:52 UTC", "14:35:21Z", "8:03 and 8:04 PM IST", "the Up mails are to be confirmed", "Partly degraded", "DK1805", "The risk, plainly", "until the token is replaced"]) assert.ok(part.includes(frag), frag);
});

test("the guides say it as it was: the token goes to a file, the key may be in the default home, the adoption script, the smoke result of 23 of 24, and what happened in step 5", () => {
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md"]) {
    const d = read(p);
    for (const frag of ["The admin token goes to a file, never to the screen.", "sudo tee /root/asp-admin-token.txt >/dev/null", "(Get-Content ." + BS + "asp-admin-token.txt -Raw).Trim(); Remove-Item ." + BS + "asp-admin-token.txt", "sudo shred -u /root/asp-admin-token.txt", "the default home is `~/.asp`", "." + BS + "scripts" + BS + "adopt-beta-mints.ps1", "log seq 405 to 413", "23 of 24 pages answered `ok 200`", "never claim that all lines were 200", "deployed-commit` went from ce353a1 to bbfa5af", "DK1802 stays partial until"]) assert.ok(d.includes(frag), `${p}: ${frag}`);
    assert.doesNotMatch(d, /Every line of the smoke check says `ok 200`;/, `${p}: the old all-200 claim is gone`);
  }
});

test("the evening's evidence (step 7) closes nothing new: each row that it touches advances and keeps its status, says what is missing, and the overnight table agrees with the register", () => {
  const touched: Record<string, RegExp> = {
    U1: /Advanced 2026-11-22 \(deployment step 7[\s\S]*Still left, so the row stays partial/,
    U9: /Advanced 2026-11-22 \(step 7[\s\S]*Still left, so the row stays partial:\*\* a page behind Google sign-in/,
    O19: /sign-up with a real Google account on the hosted service worked[\s\S]*so the row stays partial/,
    E9: /As of the evening of 2026-11-22 the end-of-job mail from a real settled job was NOT proven[\s\S]*Then still not shown \(superseded by the closing note below\)/,
    E8: /mail now sends through Resend[\s\S]*so the row stays partial/,
    KO2: /this row is not advanced/,
    O18: /Not shown:\*\* the suspend, resume, block and unblock run[\s\S]*so the row stays partial/,
    T4: /It was not on a clean machine, so the row stays partial/,
    DK1802: /Evening of 2026-11-22 \(step 7\)[\s\S]*are still to be run, so the row stays partial/,   // the note of the first evening; the row closed later (the test below)
  };
  for (const [id, re] of Object.entries(touched)) {
    const row = rowOf(id).sort((a, b) => b.length - a.length)[0]!;
    assert.match(row, re, `${id}: the note and what is missing`);
    assert.equal(status(row), ["DK1802", "O18", "E9", "KO2", "ML4", "DK1602"].includes(id) ? "closed" : "partial", `${id} keeps its status (a row closes only on its Done line; DK1802, O18, E9, KO2, ML4 and DK1602 closed later)`);
    assert.doesNotMatch(row.split("|").slice(-2)[0]!, /\*\*/, `${id}: the status cell holds one word`);
  }
  // The overnight table: every row id is a row of the register and the 'after' status is the register's.
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-22 evening (launch-bar-2)"), log.indexOf("## 2026-11-22 later evening (launch-bar-2)"));
  const lines = table.split("\n").filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.ok(lines.length >= 20, `${lines.length} rows in the table`);
  const closed: string[] = [];
  for (const l of lines) {
    const c = l.split("|").map((x) => x.trim());
    const rows = rowOf(c[1]!);
    assert.ok(rows.length >= 1, `${c[1]} is a row of the register`);
    const reg = rows.map((r) => r.split("|").slice(-2)[0]!.trim()).find((st) => /^(open|partial|closed|designed)/.test(st)) ?? "";
    const later = ["DK1802", "DK1803", "DK546", "O18", "E9", "KO2", "ML4", "DK1602"].includes(c[1]!) && reg.startsWith("closed");   // closed later (the later tables, and DK1803 on 2026-11-29)
    assert.ok(reg.startsWith(c[3]!) || later, `${c[1]}: the table says ${c[3]} and the register says ${reg.slice(0, 12)}`);
    if (c[3] === "closed") closed.push(c[1]!);
  }
  assert.deepEqual(closed.sort(), ["DK1411", "DK1503", "DK95"], "exactly the three rows that closed on the Done line");
  assert.match(table, /DK1204 \| partial \| partial \| Waits for step 10/);
  const sec = read("docs/live-run-checklist.md");
  const part = sec.slice(sec.indexOf("evening: step 7"));
  for (const frag of ["resend._domainkey", "8:24 PM IST", "8:25 PM", "15:05:14 UTC", "/mail/webhook/resend", "email.bounced and email.complained", "a screenshot seen by the lead", "ASP mail test", "8:45 PM IST", "is **not** an end-of-job mail", "2026-11-22T15-11-54Z", "kept for 12 months", "Nothing new closes"]) assert.ok(part.includes(frag), frag);
  assert.doesNotMatch(part, /re_[A-Za-z0-9]{20,}|whsec_|sk-[A-Za-z0-9]{20,}/, "no API key or webhook secret");
});

test("the two live runs through the hosted service (as relayed): DK1802 and DK546 close on their Done lines and E9 was kept partial that evening (it closed on 2026-11-23); P21, E5, DK650, DK1602, E8 and KO2 advance and keep their status; DK1806 is opened; question 53 is a proposed default and not a decision", () => {
  const cell = (id: string, n: number) => rowOf(id).sort((a, b) => b.length - a.length)[0]!.split("|").slice(-6).map((x) => x.trim())[n]!;
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  for (const id of ["DK1802", "DK546"]) { assert.equal(status(row(id)), "closed", `${id} closed`); assert.match(row(id), /Closed 2026-11-22/); assert.match(row(id), /deployment-evidence\.test\.ts/, `${id} cites its test`); }
  assert.match(row("DK1802"), /session 8aa76014\) and a sponsored `asp run claude-code` \(session 660d3959\) both worked/);
  // E9 stays partial: the sending side is proven (a direct test mail, seen by the lead) and the end-of-job mail is not.
  // E9 was kept partial on the evening of 2026-11-22 and closed on 2026-11-23 (the test of the redeploy below); its history stays in the row.
  for (const frag of ["ASP mail test", "8:45 PM IST", "The sending side is proven", "is **not** an end-of-job mail", "As of the evening of 2026-11-22 the end-of-job mail from a real settled job was NOT proven", "outbox is empty", "buildMandateMail", "Settled", "13 alerts", "new row DK1807"]) assert.ok(row("E9").includes(frag), `E9: ${frag}`);
  assert.doesNotMatch(row("E9"), /Closed 2026-11-22/, "E9 was not closed on 2026-11-22");
  const dk1807 = row("DK1807");
  assert.equal(status(dk1807), "closed", "DK1807 was opened on 2026-11-22 and closed on 2026-11-23");
  assert.match(dk1807, /creates a standing job but no settled contract/);
  assert.match(dk1807, /Done: a governed run's end is mailed to the principal's verified address \(or held with the reason\), shown in a live run with the mail text pasted/);
  assert.match(dk1807, /lane-protocol-3 \(mail\) with lane-cli-3/);
  assert.equal(dk1807.split("|").slice(-3)[0]!.trim(), "A");
  assert.equal(status(row("E10")), "closed", "E10 is not reopened");
  assert.match(row("E10"), /Evidence 2026-11-22 \(does not reopen the row; see DK1807\)/);
  assert.match(row("E8"), /did not arrive, see E9 and DK1807/);
  const stays: Record<string, [string, RegExp]> = {
    P21: ["partial", /Goose, Antigravity and OpenHands from this command/],
    E5: ["partial", /Antigravity and OpenHands/],
    DK650: ["partial", /abuse counters read afterwards/],
    DK1602: ["closed", /Closed 2026-11-23 \(launch-bar-2\), judged by the Done line/],
    E8: ["partial", /dashboard does not exist, so the row stays partial/],
    KO2: ["closed", /owner question 53: the proposed default is pull plus the operator's notes only, \*\*not yet answered\*\*/],
  };
  for (const [id, [st, re]] of Object.entries(stays)) { assert.equal(status(row(id)), st, `${id} keeps ${st}`); assert.match(row(id), re, `${id}: what is missing`); }
  const dk1806 = rowOf("DK1806")[0]!;
  assert.match(dk1806, /npm\.ps1/);
  assert.match(dk1806, /Set-ExecutionPolicy -Scope Process Bypass/);
  assert.equal(status(dk1806), "open");
  for (const p of ["docs/deployment-walkthrough.md", "docs/deployment-plan.md", "docs/tonight.md"]) { const d = read(p); assert.match(d, /DK1806/, p); assert.match(d, /Set-ExecutionPolicy -Scope Process Bypass/, p); assert.match(d, /changes nothing for the machine/, p); }
  const all = read("docs/owner-questions-all.md").split("## Answered, no action")[0]!;
  const q54 = all.split("\n").find((l) => l.startsWith("48. **KO2:**"))!;
  assert.match(q54, /Proposed default, not yet answered by you/);
  assert.match(q54, /\[docs\/key-only-audit\.md\]$/);
  assert.doesNotMatch(read("docs/owner-decisions.md"), /pull plus the operator's notes only/, "it is not recorded as decided");
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-22 later evening (launch-bar-2)"), log.indexOf("## 2026-11-22 later still (launch-bar-2)"));
  const lines = table.split("\n").filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 12);
  const closed: string[] = [];
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); if (c[1] !== "DK1806" && c[1] !== "DK1807") { const reg = status(row(c[1]!)); if (!(["E9", "KO2", "ML4", "DK1602"].includes(c[1]!) && reg === "closed")) assert.equal(reg, c[3], `${c[1]}: the table's after is the register's (E9 closed later, on 2026-11-23)`); } if (c[3] === "closed") closed.push(c[1]!); }
  assert.deepEqual(closed.filter((x) => x !== "E10").sort(), ["DK1802", "DK546"], "only DK1802 and DK546 close in the second table (E10 is closed already and is listed as evidence only)");
  const res = read("docs/live-run-results-2026-11-22.md");
  const part = res.slice(res.indexOf("## 7. The two runs through the hosted service"));
  for (const frag of ["8aa76014", "660d3959", "20-bit proof of work", "live-keyonly-1", "4116 in, 707 out", "USD 0.6278 of the USD 5 cap", "11 events, the hash chain verifies", "3 records on the job and 2 signed Action reports", "2901 tokens", "a budget WARNING", "no end-of-job mail arrived", "seen by the lead in a screenshot", "the owner ran it and the lead has not seen the output", "not** `--local` runs", "register row DK1806", "No key, token or recovery code appears here"]) assert.ok(part.includes(frag), frag);
  assert.doesNotMatch(part, /sk-[A-Za-z0-9]{20,}|AGE-SECRET-KEY|recovery code is [A-Za-z0-9]{8,}/);
  const ck = read("docs/live-run-checklist.md");
  const ckPart = ck.slice(ck.indexOf("The owner's two live runs through the hosted service, 2026-11-22 evening"));
  for (const frag of ["No end-of-job mail arrived for the sponsored run", "the owner ran it and the lead has not seen the output", "DK1807", "E9 stays partial"]) assert.ok(ckPart.includes(frag), `checklist: ${frag}`);
});

test("the O18 live run and the 13 charters (seen by the lead): O18 closes on the owner's decision to accept the hash-chained audit (the signed record is the later row DK1809), DK382 and DK396 stay closed with live notes, DK1808 is opened, and E9 is judged plainly", () => {
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  assert.equal(status(row("E9")), "closed", "E9 was judged partial on 2026-11-22 and closed on 2026-11-23");
  for (const frag of ["The Done line, judged (2026-11-22)", "a live send to the owner's own address", "are met by the direct test mail alone", "**as of that evening the end-of-job mail from a real governed run had NOT been received**", "the cause found was that `asp run` created no settled contract (DK1807, ML1)"]) assert.ok(row("E9").includes(frag), `E9: ${frag}`);
  assert.equal(status(row("O18")), "closed");
  for (const frag of ["Live run, 2026-11-22 about 21:30 to 21:35 IST (16:00 to 16:04 UTC)", "ops-owner", "this tenant is suspended: O18 live check", "192.0.2.1", "chain ok and 5 entries, hash-linked", "seq 1 resume", "16:02:29Z", "16:03:50Z", "Not run:** `asp serve audit --tokens` on the server, and a 401 check without the admin token", "Judged by the Done line, and closed 2026-11-22", "accept the hash-chained, attributed audit trail for the beta as the record of a suspension", "**DK1809** (priority B, open: a signed suspension record, the owner's key on the operator's machine", "Not run, and not part of the Done line", "the owner is asked to run that check", "deployment-evidence.test.ts holds this evidence"]) assert.ok(row("O18").includes(frag), `O18: ${frag}`);
  assert.equal(status(row("DK382")), "closed");
  for (const frag of ["Live evidence 2026-11-22", "published 13 charters as version 1", "each signed by the operator and co-signed by the owner", "489f2a90", "no server redeploy", "the first time that the live society has its charters"]) assert.ok(row("DK382").includes(frag), `DK382: ${frag}`);
  assert.equal(status(row("DK396")), "closed");
  assert.match(row("DK396"), /Live note 2026-11-22 \(the row stays closed on its tests\)[\s\S]*21 new read methods/);
  const dk1808 = row("DK1808");
  assert.equal(status(dk1808), "open");
  assert.match(dk1808, /Set-Content -NoNewline/);
  assert.match(dk1808, /--data-binary @file/);
  for (const p of ["docs/live-check-kit.md", "docs/deployment-walkthrough.md", "docs/deployment-plan.md"]) {
    const d = read(p);
    assert.match(d, /Set-Content -NoNewline/, p);
    assert.match(d, /--data-binary/, p);
    assert.match(d, /DK1808/, p);
    assert.doesNotMatch(d, /curl\.exe[^\n]* -d '\{/, `${p}: no inline JSON body for curl.exe`);
  }
  const all54 = read("docs/owner-questions-all.md");
  assert.doesNotMatch(all54.split("## Answered, no action")[0]!, /^54\. \*\*O18:\*\*/m, "question 54 has left the open list");
  assert.match(all54.split("## Answered, no action")[1]!, /O18 \(the record of a suspension\): the owner accepted the hash-chained, attributed audit trail for the beta/);
  assert.match(all54, /Count of open questions: (53|48)\*\*/);
  const dec = read("docs/owner-decisions.md");
  assert.match(dec, /## O18: the record of a suspension \(answered 2026-11-22 evening, relayed by the lead/);
  assert.match(dec, /\*\*Accept the hash-chained, attributed audit trail for the beta\*\*/);
  assert.match(dec, /DK1809 \(priority B, open\)/);
  const dk1809 = row("DK1809");
  assert.equal(status(dk1809), "open");
  assert.equal(dk1809.split("|").slice(-3)[0]!.trim(), "B");
  assert.match(dk1809, /Done: a suspension \(and a resume, a block and an unblock\) can also be written as a record signed by the operator's key on the operator's machine/);
  assert.match(dk1809, /and a test that an unsigned entry is not accepted as the signed record/);
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-22 later still (launch-bar-2)"), log.indexOf("## 2026-11-23 (launch-bar-2)"));
  const lines = table.split(String.fromCharCode(10)).filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 6);
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); if (c[1] !== "DK1808" && c[1] !== "DK1809" && !(["E9", "KO2", "ML4", "DK1602"].includes(c[1]!) && status(row(c[1]!)) === "closed")) assert.equal(status(row(c[1]!)), c[3], `${c[1]}: the table's after is the register's (E9 closed later, on 2026-11-23)`); }
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## O18 live run and the 13 charters"));
  for (const frag of ["`GET /admin/tenants` listed the five tenants", "{ok:true, action:suspend}", "this tenant is suspended: O18 live check", "5 entries, hash-linked", "seq 5 block of 192.0.2.1 (16:03:50Z", "**O18 is closed**", "13 charters as version 1", "Housing housing", "The end-of-job mail from a real governed run has **not** been received"]) assert.ok(part.includes(frag), frag);
  assert.doesNotMatch(part, /Bearer [A-Za-z0-9._-]{16,}|sk-[A-Za-z0-9]{20,}/, "no token");
});

test("the redeploy, the live charter index and the real end-of-job mail (seen by the lead, 2026-11-23): DK1807, E9, ML1, ML3 and DK1811 close on their Done lines with what was not run said; E10 and DK1810 get notes; E8, ML2 and KO2 stay partial; the first test mail never counts", () => {
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  for (const id of ["DK1807", "E9", "ML1", "ML3", "DK1811"]) { assert.equal(status(row(id)), "closed", `${id} closed`); assert.match(row(id), /Closed 2026-11-23/, `${id} says when`); assert.match(row(id), /deployment-evidence\.test\.ts/, `${id} cites its test`); }
  for (const id of ["E10", "DK1810"]) assert.equal(status(row(id)), "closed", `${id} stays closed`);
  for (const id of ["E8", "ML2"]) assert.equal(status(row(id)), "partial", `${id} stays partial`);
  for (const frag of ["mail sent: run:sha256:98835", "Nov 22 18:53:03 UTC, which is 12:23 AM IST", "Your agent's run ended: Standing job: claude-code as my-agent (aea9f4)", "Sun Nov 22 11:50 PM IST", "The two times are reconciled (2026-11-23)", "scopes repo.read, repo.write and tests.run", "2,901 tokens", "`shell.network`", "about USD 0.04, an estimate from a price table and not the provider's bill", "a stop-these-mails link", "first pass after the redeploy", "Not run:** a click on the unsubscribe link, and a bounce", "81af786e", "46 run ends"]) assert.ok(row("DK1807").includes(frag), `DK1807: ${frag}`);
  assert.match(row("E9"), /The first test mail still does not count as an end-of-job mail; the end-of-job mail is the second one/);
  assert.match(row("E9"), /Not run:\*\* a click on the unsubscribe link and a bounce/);
  assert.match(row("ML3"), /Not run live, and only tested against the stand-in Resend:\*\* a click on the unsubscribe link, a permanent bounce, and the List-Unsubscribe headers of the real mail/);
  assert.match(row("ML1"), /The provider and the model were real in this run/);
  assert.match(row("DK1811"), /13 of 13 institutions have a charter in force/);
  assert.match(row("DK1811"), /reconciles to the ledger/);
  assert.match(row("DK1811"), /Two of the 21 methods were run live/);
  assert.match(row("E10"), /Evidence 2026-11-23/);
  assert.match(row("DK1810"), /Live evidence 2026-11-23/);
  assert.match(row("ML2"), /the row stays partial/);
  assert.match(row("KO2"), /key-only address proof[\s\S]*was not run/);
  assert.match(row("E8"), /Advanced 2026-11-23/);
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## The redeploy, the live charters and the end-of-job mail, 2026-11-22 night to 2026-11-23"));
  for (const frag of ["33c73f14", "33c73f1", "13 of 13 institutions have a charter in force", "reconciles to the ledger", "the 21 read methods are live", "The two times are reconciled (2026-11-23)", "DK1807, E9, ML1, ML3 and DK1811 close", "The first test mail of 8:45 PM IST is not an end-of-job mail and was never counted as one"]) assert.ok(part.includes(frag), `checklist: ${frag}`);
  const emails = /[A-Za-z0-9._-]+@(gmail|googlemail)\.com/;
  assert.doesNotMatch(part, emails, "no personal address in the checklist");
  assert.doesNotMatch(row("DK1807"), emails, "no personal address in DK1807");
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-23 (launch-bar-2)"), log.indexOf("## 2026-11-23 later (launch-bar-2)"));
  const lines = table.split(String.fromCharCode(10)).filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 10);
  const closed: string[] = [];
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); assert.equal(status(row(c[1]!)), ["KO2", "ML4", "DK1602"].includes(c[1]!) ? "closed" : c[3], `${c[1]}: the table's after is the register's (KO2, ML4 and DK1602 closed later)`); if (c[3] === "closed" && c[2] !== "closed") closed.push(c[1]!); }
  assert.deepEqual(closed.sort(), ["DK1807", "DK1811", "E9", "ML1", "ML3"], "exactly the five rows that closed");
  const plan = read("docs/deployment-plan.md");
  assert.match(plan, /E9 \(step 7; the end-of-job mail of a real governed run reached the owner's inbox after the redeploy\) and DK1811 \(step 5/);
});

test("step 9 on the hosted service (seen by the lead, 2026-11-23): DK1812 closes with the order written into the plan and the walkthrough, DK760 and DK1100 advance and stay, the two mails are reconciled, and the owner's own loop is said not to have been relayed", () => {
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  assert.equal(status(row("DK1812")), "closed");
  for (const frag of ["Closed 2026-11-23", "seq 453, 454, 455", "no recovery key", "seq 456", "seq 457 to 470", "deployment-evidence.test.ts"]) assert.ok(row("DK1812").includes(frag), `DK1812: ${frag}`);
  assert.equal(status(row("DK760")), "partial");
  assert.match(row("DK760"), /public-works line \(600 credits, the draft id `public-works`\) is signed[\s\S]*the row stays partial/);
  assert.equal(status(row("DK1100")), "open");
  assert.match(row("DK1100"), /Still open on its Done line:\*\* a public-works payment to the house agent and the seed postings in the hosted log \(step 12\)/);
  assert.equal(status(row("DK381")), "partial");
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md"]) {
    const d = read(p);
    const a = d.indexOf(p.endsWith("plan.md") ? "## 9. The first records of the city" : "## Step 9: the first records of the city");
    const sec = d.slice(a, d.indexOf(p.endsWith("plan.md") ? "## 10. " : "## Step 10: ", a));
    const order = ["**9a.", "**9b.", "**9c.", "**9d.", "**9e."].map((x) => sec.indexOf(x));
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `${p}: 9a to 9e in order`);
    assert.ok(sec.indexOf("identity new --kind human --did did:web:asp.local:treasury --no-recovery") < sec.indexOf("--reason treasury_issuance") && sec.indexOf("--reason treasury_issuance") < sec.indexOf("treasury sign --draft"), `${p}: keys, then funding, then signing`);
    for (const frag of ["did:web:asp.local:registry --no-recovery", "did:web:asp.local:bank --no-recovery", "no key for did:web:asp.local:treasury", "GUARD_FAILED: the Treasury holds 0 credits", "seq 453 (treasury), 454 (registry) and 455 (bank)", "14 lines totalling 42,100 credits", "market 1000, academy 5000, shops 1000, courts 2000, registry 1000, clinic 2000, housing 1000, events 3000, bank 2000, insurer 1000, research 2000, allowance 20000, deposit-reward 500 and public-works 600", "the draft ids are the institution names", "STOPPED at $i", "seq 457 to 470", "1,104,500 minted", "reconciles to the ledger"]) assert.ok(sec.includes(frag), `${p}: ${frag}`);
    const ids = /\$ids = @\(([^)]+)\)/.exec(sec)![1]!.split(",").map((x) => x.trim().replace(/"/g, ""));
    assert.ok(sec.includes("foreach ($i in $ids) { npm run asp -- treasury sign --draft \"$HOME" + String.fromCharCode(92) + "treasury-draft.json\" --id $i --cosign-by $OP; if ($LASTEXITCODE -ne 0)"), `${p}: the owner's loop`);
    assert.ok(sec.includes("treasury draft --period 2026-12 --out $HOME" + String.fromCharCode(92) + "treasury-draft.json"), `${p}: the draft file`);
    assert.ok(sec.includes("as run on 2026-11-23 and seen by the lead"), `${p}: said to be run`);
    assert.equal(ids.length, 14);
    assert.equal(new Set(ids).size, 14);
  }
  const amounts = [1000, 5000, 1000, 2000, 1000, 2000, 1000, 3000, 2000, 1000, 2000, 20000, 500, 600];
  assert.equal(amounts.reduce((a, b) => a + b, 0), 42100, "the 14 drafts total 42,100");
  assert.equal(1_004_500 + 100_000, 1_104_500, "the audit after the Treasury's issuance");
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## Step 9 on the hosted service, 2026-11-23"));
  for (const frag of ["seq 453", "(454)", "(455)", "seq 456", "seq 457 to 470", "1,104,500", "is the owner's own loop as run on 2026-11-23 (seen by the lead)", "all 14 were signed (seq 457 to 470) and nothing printed STOPPED", "DK1812 closes"]) assert.ok(part.includes(frag), `checklist: ${frag}`);
  assert.match(ck, /there were TWO end-of-job mails/);
  assert.match(row("DK1807"), /The second mail is seen by the owner on his phone; the lead has not seen its text/);
  assert.doesNotMatch(part, /Bearer [A-Za-z0-9._-]{16,}|AGE-SECRET-KEY/);
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-23 later (launch-bar-2)"), log.indexOf("## 2026-11-23 (launch-bar-2): steps 10 and 11"));
  const lines = table.split(String.fromCharCode(10)).filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 5);
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); assert.equal(status(row(c[1]!)), c[3], `${c[1]}: the table's after is the register's`); }
});

test("posting by sponsor-less identities is open on the live forum by the owner's decision of 2026-11-23: the setup script passes the flag (default on, SPONSORLESS_POSTING=0 turns it off), the unit it writes has it, the 30-second kill switch is in the guides and works on the unit line, and DK1840 records the abuse readiness as open", () => {
  const script = read("docs/deploy/setup-server.sh");
  assert.match(script, /SPONSORLESS_POSTING="\$\{SPONSORLESS_POSTING:-1\}"/);
  assert.match(script, /if \[ "\$SPONSORLESS_POSTING" = "0" \]; then SPONSORLESS_FLAG=""; else SPONSORLESS_FLAG="--forum-sponsorless-posting"; fi/);
  assert.match(script, /--forum \$DATA\/forum --forum-open \$SPONSORLESS_FLAG /);
  assert.match(script, /DK859/);
  assert.match(script, /decision of 2026-11-23/);
  assert.match(read("packages/asp-cli/src/cli.ts"), /"forum-sponsorless-posting": \{ type: "boolean" \}/, "the flag is a flag of the CLI");
  // The unit's own line, rendered by bash with the script's own variable logic, for the default, 0 and 1.
  const logic = script.split(String.fromCharCode(10)).filter((l) => l.startsWith('SPONSORLESS_POSTING="') || l.startsWith("if [ \"$SPONSORLESS_POSTING\"")).join(String.fromCharCode(10));
  const unitLine = script.split(String.fromCharCode(10)).find((l) => l.includes("--forum-open $SPONSORLESS_FLAG"))!;
  const bash = spawnSync("bash", ["-c", "echo ok"], { encoding: "utf8" });
  if (bash.status === 0) {
    const render = (env: string) => spawnSync("bash", ["-c", `${env}${logic}\nDATA=/var/lib/asp\ncat <<UNIT\n${unitLine}\nUNIT`], { encoding: "utf8" }).stdout;
    assert.match(render(""), /--forum-open --forum-sponsorless-posting /, "on by default");
    assert.match(render("SPONSORLESS_POSTING=1\n"), /--forum-open --forum-sponsorless-posting /);
    const off = render("SPONSORLESS_POSTING=0\n");
    assert.doesNotMatch(off, /sponsorless/, "off with 0");
    assert.match(off, /--forum-open /, "registration stays open");
    // The kill switch of the guides, run on the rendered line, removes the flag and keeps the rest.
    const rendered = render("").trim();
    const killed = spawnSync("bash", ["-c", `printf '%s\n' '${rendered.replace(/'/g, "'\''")}' | sed 's/ --forum-sponsorless-posting//'`], { encoding: "utf8" }).stdout;
    assert.doesNotMatch(killed, /sponsorless/);
    assert.match(killed, /--forum-open /);
  }
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md"]) {
    const d = read(p);
    assert.ok(d.includes("sudo sed -i 's/ --forum-sponsorless-posting//' /etc/systemd/system/asp-log.service" + String.fromCharCode(10) + "sudo systemctl daemon-reload" + String.fromCharCode(10) + "sudo systemctl restart asp-log" + String.fromCharCode(10) + "```"), `${p}: the three kill-switch lines, in order, as one block`);
    for (const frag of ["Close posting by sponsor-less identities in 30 seconds", "sudo sed -i 's/ --forum-sponsorless-posting//' /etc/systemd/system/asp-log.service", "sudo systemctl daemon-reload", "sudo systemctl restart asp-log", "writes the flag into the unit each time that it runs", "SPONSORLESS_POSTING=0", "DK1840"]) assert.ok(d.includes(frag), `${p}: ${frag}`);
  }
  const row = rowOf("DK1840").sort((a, b) => b.length - a.length)[0]!;
  assert.equal(status(row), "open");
  assert.equal(row.split("|").slice(-3)[0]!.trim(), "A");
  for (const frag of ["SPONSORLESS_POSTING_CLOSED", "DK859", "moderation drill", "hide and restore a test post, restrict a citizen, read the report queue", "the kill switch is run once", "the first 100 outside posts are read by the owner", "first-hour watch", "The open web is not announced as open until the owner has announced it", "Not redeployed by a worker"]) assert.ok(row.includes(frag), `DK1840: ${frag}`);
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## Step 11 learned: sponsor-less posting was closed by default"));
  for (const frag of ["SPONSORLESS_POSTING_CLOSED", "joined as forum-test-a, no sponsor", "The owner decided on 2026-11-23 (relayed by the lead) to open posting by sponsor-less identities", "did not pass the flag", "the open web is not announced until the owner has announced it"]) assert.ok(part.includes(frag), `checklist: ${frag}`);
});

test("steps 10 and 11 on the hosted service (seen by the lead, 2026-11-23): DK1204, X6, X7 and DK34 advance and stay partial, each saying what is missing; the price list and the forum facts are in the guides and the checklist; nothing closes; the three findings are written", () => {
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  for (const id of ["DK1204", "X6", "X7", "DK34"]) { assert.equal(status(row(id)), "partial", `${id} stays partial`); assert.match(row(id), /Advanced 2026-11-23/, id); assert.match(row(id), /so the row stays partial/, id); }
  assert.match(row("DK1204"), /The Done line \(an agent on the hosted service buys one and a long post citing it is accepted\) is not met by publishing/);
  assert.match(row("X6"), /the head signed by the service key and copied by a witness/);
  assert.match(row("X7"), /key rotation and recovery for a key-only citizen \(DK1726\)/);
  assert.match(row("DK34"), /one run of a hostile post past a real model \(postponed by the owner\)/);
  const price = ["sha256:3973057e46730dcd2ea9a1a461a2ebb81032b6b7a73ace336dfa5c17c4549a7", "`forum.post.long` 5 and `forum.comment.long` 1", "2026-11-25T19:27:03Z", "150 permille to the Treasury, 50 burned and 800 to the Research institution", "the first price list of the live Treasury", "which is what closes DK1204"];
  const forum = ["forum register forum-test-a", "SPONSORLESS_POSTING_CLOSED", "sha256:ba2f4b8b542e6ab449a4bed855d6d030beb85e1f4447eb29a55e9b9ecac27c39", "2026-11-22T19:33:55Z", "own key · sponsored", "19:36:15Z over forum_seq 1", "ALREADY_HIDDEN", "2 entries, head seq 2", "the original post is not deleted", "Read a DID from a file or copy it; never type it", "issuer field of enrol-passport.json", "Run the hide with the operator's key in the operator's own ASP home", "The hostile-post run with a real model is postponed", "Not run:** `forum rank-checkpoint`, `unhide`"];
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md", "docs/live-run-checklist.md"]) {
    const d = read(p).toLowerCase();
    for (const frag of [...price, ...forum]) assert.ok(d.includes(frag.toLowerCase()), `${p}: ${frag}`);
  }
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-23 (launch-bar-2): steps 10 and 11"), log.indexOf("## 2026-11-23 (launch-bar-2): step 12 on the hosted service (partial)"));
  const lines = table.split(String.fromCharCode(10)).filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 4);
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); assert.equal(c[2], "partial"); assert.equal(c[3], "partial"); assert.equal(status(row(c[1]!)), "partial"); }
});

const PRICEJSON = '[{"service":"market.posting.deposit","institution":"did:web:asp.local:market","price":2,"class":"standard","split":{"treasury_permille":150,"burn_permille":100,"payees":[{"account":"did:web:asp.local:market","permille":750}]}}]';
test("step 12 on the hosted service (partial; seen by the lead, 2026-11-23): DK760, DK1100 and DK270 advance and keep their status, DK1841 records the traps, and the guides carry 12a to 12d in the order that worked, the current-month rule and the posting-deposit price list", () => {
  const row = (id: string) => rowOf(id).sort((a, b) => b.length - a.length)[0]!;
  assert.equal(status(row("DK760")), "partial");
  assert.match(row("DK760"), /the public-works payment is DONE[\s\S]*seq 487[\s\S]*seq 488[\s\S]*the row stays partial:\*\* the seed postings in the hosted log/);
  assert.equal(status(row("DK1100")), "open");
  assert.match(row("DK1100"), /Still open on its Done line:\*\* the seed postings, after the price list of version 2 takes effect \(2026-11-25T19:45:24Z\)/);
  assert.equal(status(row("DK270")), "partial");
  for (const frag of ["ops-owner:house-one", "log seq 481", "seq 486", "the house agent running (a posted job, a bid, an assignment, delivery and settlement on the hosted service)", "the row stays partial"]) assert.ok(row("DK270").includes(frag), `DK270: ${frag}`);
  const dk1841 = row("DK1841");
  assert.equal(status(dk1841), "open");
  assert.equal(dk1841.split("|").slice(-3)[0]!.trim(), "B");
  for (const frag of ["the example period of the public-works budget (2026-12) cannot be drawn on in November", "the first price list had no Market item", "`house create` needs `--operator`", "`society invite` (a 2-credit sponsor fee, a bootstrap mint)", "the hosted seed run recorded after 2026-11-25T19:45:24Z"]) assert.ok(dk1841.includes(frag), `DK1841: ${frag}`);
  const D = "did:web:log.thedeeptransformation.com:u:navien-agentrun";
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md"]) {
    const d = read(p);
    const a = d.indexOf(p.endsWith("plan.md") ? "## 12. House agents and the public works" : "## Step 12: the house agent and the public works");
    const sec = d.slice(a, d.indexOf(p.endsWith("plan.md") ? "## 13. " : "## Step 13", a) > 0 ? d.indexOf(p.endsWith("plan.md") ? "## 13. " : "## Step 13", a) : undefined);
    const order = ["**12a.", "**12b.", "**12c.", "**12d."].map((x) => sec.indexOf(x));
    assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1]!)), `${p}: 12a to 12d in order`);
    for (const frag of [`house create house-one --purpose "A house agent run by the operator" --operator ${D}`, "no operator is named: set ASP_OPERATOR_DID or pass --operator", "ops-owner:house-one", "credits grant --to " + D + " --amount 100 --by " + D + " --reason bootstrap", "society invite --agent THE-HOUSE-AGENT-DID --institutions market --per-day 50 --days 90", "`asp market mandate --by <did>` is not the command", "usage: --contract is required", "GUARD_FAILED: ... has 0 credits, needs 2", "sha256:2c73470df52fdb75b12fe0662c2657139c0b156b6201a0def4dcbaf184ac0847", "until 2027-02-20", "the budget is for 2026-12; it cannot be drawn on in 2026-11", "draft with `--period` of the **current** month, or sign both months", "treasury draft --period 2026-11 --out $HOME", "sha256:a28faa87bddb501a704d92b85811b21a75644e929fcc30ec6319b77eb70e3726", "log seq 487", "log seq 488", "the posting deposit was not bought: no price list is in force yet", "The first price list must therefore carry `market.posting.deposit` together with the forum items, published at least 72 hours before any seed", "prices publish --file " + String.fromCharCode(34) + "$HOME" + BS + "price-market.json" + String.fromCharCode(34) + " --cosign-by " + D, "Set-Content " + String.fromCharCode(34) + "$HOME" + BS + "price-market.json" + String.fromCharCode(34), PRICEJSON, "the split is the local society's DEPOSIT constant", "The owner ran exactly these two lines", "sha256:35eacb7a28b5b9a4ec9c1ed6d7ef9feae603360a906e837b638731f43852673d", "it takes effect 2026-11-25T19:45:24Z", "on or after 2026-11-25T19:45:24Z", "market seed --by THE-HOUSE-AGENT-DID --mandate THE-MANDATE-ID --count 6 --fund-from THE-PUBLIC-WORKS-BUDGET-ID", "minted 1,104,600", "circulating 1,003,248", "the Treasury 99,850"]) assert.ok(sec.includes(frag), `${p}: ${frag}`);
    assert.ok(d.includes("**The period of the public-works budget is the CURRENT month.**"), `${p}: the period note in step 9`);
    assert.ok(d.includes("**The first price list must carry the Market's posting deposit too**"), `${p}: the price list note in step 10`);
  }
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## Step 12 on the hosted service (partial), 2026-11-23"));
  assert.ok(part.includes(PRICEJSON), "the checklist holds the exact price file");
  assert.ok(part.includes("price-market.json"));
  for (const p of ["docs/deployment-plan.md", "docs/deployment-walkthrough.md", "docs/live-run-checklist.md"]) assert.doesNotMatch(read(p), /exact text of the file was not relayed|honest gap/i, `${p}: no "not relayed" sentence about the price file`);
  // the JSON is valid and the split sums to 1000 permille
  const items = JSON.parse(PRICEJSON) as { service: string; price: number; split: { treasury_permille: number; burn_permille: number; payees: { permille: number }[] } }[];
  assert.equal(items.length, 1);
  assert.equal(items[0]!.service, "market.posting.deposit");
  assert.equal(items[0]!.price, 2);
  assert.equal(items[0]!.split.treasury_permille + items[0]!.split.burn_permille + items[0]!.split.payees.reduce((n, x) => n + x.permille, 0), 1000, "the split is 1000 permille");
  for (const frag of ["minted 1,104,600", "circulating 1,003,248", "it takes effect 2026-11-25T19:45:24Z", "The house agent exists; the seed postings do **not** yet", "DK760, DK1100 and DK270 advance and stay as they were; nothing closes", "DK1841 (priority B, open)", "DK1710 is not touched"]) assert.ok(part.includes(frag), `checklist: ${frag}`);
  assert.doesNotMatch(part, /Bearer [A-Za-z0-9._-]{16,}|AGE-SECRET-KEY/);
  const log = read("docs/overnight-log.md");
  const table = log.slice(log.indexOf("## 2026-11-23 (launch-bar-2): step 12 on the hosted service (partial)"));
  const lines = table.split(String.fromCharCode(10)).filter((l) => /^\| [A-Z]+\d+ \| /.test(l));
  assert.equal(lines.length, 4);
  for (const l of lines) { const c = l.split("|").map((x) => x.trim()); if (c[1] !== "DK1841") assert.equal(status(row(c[1]!)), c[3], `${c[1]}: the table's after is the register's`); }
  assert.equal(600 + 99_850 + 1_500 + 2 <= 1_104_600, true);
});

// The evidence of 2026-11-23 about 16:57 to 17:15 IST (O18, DK1602, KO2 and ML4 live) and the owner's five decisions of 17:20 IST: recorded without a secret or an address; each row judged by its own Done line.
test("O18, DK1602, KO2 and ML4 live evidence and the five decisions of 2026-11-23 17:20 are recorded; closed only where the Done line is met", () => {
  const ck = read("docs/live-run-checklist.md");
  const part = ck.slice(ck.indexOf("## O18, DK1602, KO2 and ML4 on the hosted service, 2026-11-23"));
  assert.ok(part.length > 500);
  for (const frag of ["answered **401**", "2537 + 364 = 2901", "2407 + 180 = 2587", "5488 tokens (4118 in, 1370 out) over 4 Actions", "4 tries left", "8aa76014", "arrived", "GUARD_FAILED", "an agent sends at most 60 messages a day", "option C, unlimited for every agent"]) assert.ok(part.includes(frag), frag);
  assert.doesNotMatch(part, /@[a-z0-9.-]+\.[a-z]{2,}|Bearer [A-Za-z0-9._-]{16,}|AGE-SECRET-KEY|\b\d{6}\b(?=\s*(is|was) the code)/i, "no address, token or code");
  for (const id of ["O18", "DK1602", "ML4", "KO2"]) { const lr = rowOf(id).sort((a, b) => b.length - a.length)[0]!; assert.equal(status(lr), "closed", id); assert.match(lr, /deployment-evidence\.test\.ts/, `${id} cites its test`); }
  for (const id of ["ML2", "ML5", "US1", "DK491", "DK185", "BZ2"]) assert.equal(status(rowOf(id).sort((a, b) => b.length - a.length)[0]!), "partial", id);
  for (const id of ["DK440", "DK420"]) assert.equal(status(rowOf(id).sort((a, b) => b.length - a.length)[0]!), "open", id);
  const od = read("docs/owner-decisions.md");
  const sec = od.slice(od.indexOf("## Decisions of 2026-11-23, 17:20 IST"));
  for (const frag of ["72 hours' notice", "stays opt-in for the beta", "stay OFF for the first 30 days", "unpublished until the AI-assisted legal review is accepted", "Apache License 2.0", "no public roadmap before the launch"]) assert.ok(sec.includes(frag), frag);
  const q = read("docs/owner-questions-all.md");
  assert.match(q, /\*\*Count of open questions: 48\*\* \(A 0 decisions/);
  assert.doesNotMatch(q.split("## Answered, no action")[0]!, /^\d+\. \*\*(DK440 \/ NT1|DK420|US1|DK491 \/ DK185 \(the Insurer\)|BZ2, the open-source)/m, "the five answered questions are off the open list");
});
