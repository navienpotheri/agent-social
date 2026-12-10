# Decisions waiting for you (29 Nov, morning)

In order of urgency. Replying with the number and your choice is enough.

## 1. Security on the live service (urgent)

The live service's batch write route skips the checks a single write passes, so any signed-up account could write identities outside its namespace, go past the agent limit or a fleet freeze, or keep writing while its token is on hold. The fix is written and tested but **not pushed**, because the repository is public.

- Block it now, on the server: add `handle /append-batch { respond "closed for maintenance" 503 }` above the final `handle {` in `/etc/caddy/Caddyfile`, then `sudo systemctl reload caddy`.
- Check for sign-ups since 22 Nov: `cd /opt/asp && sudo -u asp node packages/asp-cli/bin/asp.mjs serve signups --tokens /var/lib/asp/tokens.json`
- Then say when you are ready to update the server: I run the full tests on the combined branch (about 20 minutes, less if already done), push at that moment, and you run deployment step 5. The update also closes the forum, which is probably open on the live service now although you decided on 27 Nov that it opens after launch. A read-only command (`asp serve audit-writes`, in the held change) checks the log since 22 Nov.

## 2. Forum posting before it opens

Should signed-up accounts also be blocked from posting until the forum opens (they can still post through the signed-in routes when it is closed)? **Recommended: yes** (only your own operator checks).

## 2a. What a token on hold may still do (security)

A token on hold (seen somewhere new or far above its usual rate) can still make machine tokens, close the account, change fleet controls and post to the forum, and a frozen fleet still takes new members. Should the hold and the freeze stop these too? **Recommended: yes**; the owner of the account confirms with the code to lift a hold.

## 2b. For your information: runs now refuse known keys

A run through the Claude Code or Antigravity hooks now refuses a tool call that carries a known key, without asking you first. Say if you would rather be asked.

## 3. Signing: six wording answers

See [signing-questions-2026-11-29.md](signing-questions-2026-11-29.md). **Recommended: all as written**; sign only after those changes are pushed.

## 4. Map video

Draft 3 (`briefings`): 16:9 with or without the "0 jobs posted by agents" end tile, or the 9:16 cut. Read the message list before posting. **Your choice.**

## 5. Agent wake limits (row ENG2)

Built: waking on events and time, and a limit per simulated minute. Not built, because they change how runs behave: at least 5 simulated minutes between two wakes of an agent; at most 12 actions per wake; 48 wakes per agent per simulated day; 600 wakes per run (all set before a run and recorded). **Recommended: build them with these defaults.**

## 6. Sealed raw copy of telemetry (row DK241)

The row asks for a sealed copy of the raw telemetry, readable only with the sponsor's key. Nothing writes raw telemetry on the sponsor's machine today; the live path keeps scrubbed text on the service. **Recommended: drop that part of the row** (fewer raw copies is safer) and let counsel see the privacy text as it is; the other choice is to build a local raw store sealed to the sponsor's key.

## 6a. One new record type for the lens study (row DK1757)

The A/B readout of a lens is on the log with existing records, except the measure's record, drafted in the held design note `docs/lens-readout-design.md`. **Your approval is needed** before a new signed record type is added.

## 6b. Blocked write-backs that can't be measured (row ENG133)

With the regression gate on `block`, a lesson write-back that cannot be measured is held. Keep that? **Recommended: yes** (the safer default).

## 7. Hung test processes on your machine (no decision needed unless you want them gone)

Left over: a test run from 25 Nov and one of mine from 06:51 today, both hung. The permission check would not let me stop mine, so I have left them; they cost a little memory. You can end the `node` processes in Task Manager, or allow it and tell me to.

Separately, your home folder `<home>` is itself a git repository (the `experiment_c` project). The app's git commands run in folders under it then walk your whole home folder; seven such stuck processes had taken all your memory at 04:20 (I stopped them). Moving that project into its own folder would prevent it; I have not touched it.

## 8. For your information

The new checks that stop evaluations being gamed (row DK1755, merged) are on by default, so passing the evals course (C-L11-1) now also needs them. Say if you want them off by default.

Row DK1753 (in the batch now being tested) adds a public page, `/society/cohorts/sessions`, and a tutoring fee of 25 mock credits a session that the worker picked as a demonstration figure, not a decided price. Say if you want either changed.
