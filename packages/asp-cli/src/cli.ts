#!/usr/bin/env node
/**
 * asp: the Agent Social portability tool. This is the complete reference (asp --help, asp help all). `asp` alone shows a short home; asp help <topic or words> explains by topic.
 *
 *   asp | asp status | asp help [topic|words|all] | asp ask "<words>" [--yes] | asp init | asp trust [asp.yaml] | asp shim bash|zsh|powershell
 *     The home, where things stand and what to do next, help by topic or search (the same text is at /help on the service), a rule-based words-to-command that shows the command first
 *     (S110), a starter asp.yaml of project defaults (allow-network is used only from a file you trust), and a script for your shell (completion; claude starts a governed session).
 *   asp run <runtime> --local --prompt <text>   (S122) the same governed session with no service and no account: did:key identities and a log under <ASP_HOME>/local, nothing shared
 *   asp token create <name> [--days n] | list | revoke <name>   machine tokens for CI (S107); asp leave   forget the saved login
 *   asp court seat [--count n] [--stake n] | status | docket | rule --contract <id> --verdict ... --fault <did>=<permille>   the operator's court during the beta
 *   asp identity new --kind human (--did <did> | --method did:key) [--sponsor <did>]
 *   asp identity new --kind agent (--did <did> | --method did:key) --sponsor <did> [--fleet <did>] [--purpose <text>]
 *     --did <did> uses a DID you already have (e.g. did:web:your-own-domain:...). --method did:key
 *     generates a fresh key and derives a self-certifying DID from it: no domain to bring, lose
 *     access to, or depend on anyone else for.
 *   asp identity show <did>
 *   asp identity copy <agent did> [--count <n>]
 *     Fleet isolation: makes n independently liable copies of an agent. Each is a fresh did:key agent with its
 *     own passport, key, ledger account and reputation, sponsored by the original's sponsor (whose key must be
 *     here), so one copy's slash or strike never touches another's balance. A copy starts at the original's
 *     CURRENT tier (a demoted agent cannot launder its record through copies; tier 0 cannot be copied).
 *   asp eval run [<scenario.json>] [--agents <n>] [--exploiters <n>] [--spare] [--real <backend>[:<model>][:exploit|honest] ...] [--out <report.json>]
 *     --real adds an agent on an actual runtime (claude-code, codex, antigravity, openhands), run through asp run --contract
 *     as its own independently liable copy; told to run the exploit command unless the role is honest.
 *     The evaluation harness (docs/stage-3-plan.md M5): runs a scenario through the real commands against a FRESH
 *     log in a temp folder (never your own), on a simulated clock, then prints measures read back from the log.
 *     One scenario kind exists, swarm-exploit (see scenarios/swarm-exploit.json): scripted agents work in parallel, some
 *     pick up an exploit one after another, a watcher reports, a scripted panel rules, the cohort is stopped.
 *   asp serve --db <postgres-url | local:<dir>> (--tokens <file> | --no-auth) [--port 8787] [--host 127.0.0.1] [--tls-cert <pem> --tls-key <pem>] [--rate-limit n] [--write-limit n] [--address-limit n] [--max-in-flight n] [--max-failed-auth n] [--limits-state <file>] [--trust-proxy] [--allow-plain-http] [--no-society-map] [--no-key-only-signup] [--keyonly-review-interval s]
 *     The ASP log service: one shared log behind HTTP (docs/spec-deltas.md S48). --db is a Postgres connection string
 *     or local:<dir> (a file log). Clients use it with ASP_LOG_URL=http://host:port and ASP_LOG_TOKEN=<token>; their keys
 *     stay local and the service re-verifies every record. --no-auth is only for a service on 127.0.0.1.
 *     --limits-state keeps the lockout after failed sign-ins in a file shared by the service's processes on the machine and kept over a restart (docs/spec-deltas.md S150).
 *   asp serve ... --signup --signup-terms-url <url> [--signup-terms-version v] [--signup-difficulty bits] [--signup-per-address n] [--signup-daily-cap n]: tenants sign themselves up (docs/spec-deltas.md S93); asp serve signups|signup-open|signup-close|signup-cap --tokens <file> controls it; clients: asp signup --service <url> --name <name> --accept-terms [--contact <line>]
 *   asp serve audit --tokens <file> [--json]   the hash-chained audit trail of every suspension and block (by the admin API or a local command); exit 1 when the chain is broken
 *   asp serve suspend|resume --tokens <file> --tenant <name> [--reason <text>] | block|unblock --tokens <file> --address <ip> [--minutes n] [--reason <text>] | usage --tokens <file>
 *                   | reset-token --tokens <file> --tenant <name>
 *     What an operator does to a running service (it reads the tokens file and the block list <file>.blocked.json on each request, so no restart): a suspended tenant
 *     is refused with SUSPENDED; a blocked address with BLOCKED. The service counts each tenant's records and bytes in <file>.usage.json and refuses a write past the
 *     quota (--record-quota, default 100000, and --byte-quota-mb, default 256 on serve; per tenant on serve token; admins have none) with QUOTA_EXCEEDED.
 *     reset-token (gap P20): a tenant with no way back in (no Google account to recover with, or the browser handoff was lost before the token was saved) gets
 *     a fresh token from the operator, shown once; the old token and every machine token made under it stop working at once, the same step /join/recover takes.
 *   asp serve ... --packages <dir>   also stores each tenant's agent packages under <dir> (docs/spec-deltas.md S51).
 *   asp serve ... --runlogs <dir>    also keeps each tenant's sealed (encrypted) run logs under <dir>; the service holds ciphertext only (S109, docs/run-log-custody.md).
 *   asp run-log keep [<log>] | kept | fetch --id <id> | drop --id <id> | disclose --id <id> --to <did,..> --reason <why> [--upload] | open <sealed.json> [--as <did>]
 *     An optional encrypted copy of a run log on the service, and a signed disclosure of it to a court. `asp run <runtime> --keep-run-log` seals the session's log when it ends.
 *   asp serve ... --known-bad <dir>   also holds the known-bad list (docs/spec-deltas.md S54): command fingerprints an upheld report found harmful.
 *   asp gateway --contract <id> --by <agent did> (--openai-upstream <base url> | --anthropic-upstream <origin>) [--openai-key-env NAME] [--anthropic-key-env NAME] [--max-strikes n] [--token-cap n] [--approval-wait s] [--port n] [-- <command> ...] [--no-history-context]
 *     Gateway P1 (docs/gateway-design.md): runs any agent command under the contract's Mandate. The command's OPENAI_BASE_URL and
 *     ANTHROPIC_BASE_URL point at a local proxy that removes tool calls the Mandate does not allow from the model's reply before the
 *     agent sees them (streams are relayed live, each tool call held until it is judged), holds calls on gated scopes for the principal's signed
 *     answer, counts strikes, stops on probing or when the contract ends or is revoked, and reports the Action (assurance gateway_enforced) when it finishes.
 *     With a canary target for the agent on backend "gateway" (asp canary setup --backend gateway ...), the memory the gateway writes back is tested first, as in asp run;
 *     asp orchestrate does the same on the backend it runs.
 *     --capture <file> writes the agent's standard output to a file (used by asp canary).
 *     P4: --sandbox [--sandbox-backend auto|bwrap|docker] [--sandbox-image <image>] [--project <dir>] [--sandbox-bind <path>[:rw] ...] runs the command in a sandbox
 *     (bubblewrap on Linux and WSL; Docker elsewhere, where the command runs inside --sandbox-image, default python:3.13-alpine, and must exist in it):
 *     no network unless the Mandate grants shell.network or web.read (it reaches the gateway through a relay), the system read-only, home hidden,
 *     project read-only unless the Mandate grants repo.write, environment cleared; the Action then carries assurance sandbox_enforced.
 *     The provider keys named by --openai-key-env / --anthropic-key-env are always removed from the agent's environment.
 *     P2: the gateway also serves MCP at <url>/mcp/asp (asp_memory_list/read/write/search, and asp_commons_search/show/cite when
 *     ASP_LOG_URL points at a service with a commons) and writes mcp.json for the agent (ASP_MCP_CONFIG). --package <dir> loads the agent's
 *     memory from its package and writes what it saves back, merged and budgeted, as a signed lineage update. --mcp <name>=<https url> |
 *     <name>=stdio:<command> [args] (repeatable) puts the agent's other MCP servers behind the gateway: every tools/call is judged as mcp.<name>.<tool>.
 *   asp canary setup --agent <did> --backend <runtime> --target <file | package:claude-code> [--canary-gate warn|block] [--trials n] [--suite file] [--package <pkg>: take the baseline now] | baseline --agent <did> --backend <runtime> --package <pkg> | evidence <package>
 *     The canary as a gate (docs/gaps-register.md CM1): with a target set up for an agent and a backend, asp run applies its memory update or runtime swap to a copy of the
 *     package, runs the canary suite on the copy and compares it with the baseline; the result is recorded in the log as a certificate attestation about the new memory
 *     and cited in the lineage edge (change.gates). With --canary-gate block a regression stops the change from being written back. --no-canary skips it. asp verify shows how many
 *     recorded changes cite a canary result; asp canary evidence <package> lists them with their verdicts. Targets use {package} so the canary sees the agent's memory.
 *   asp canary run --target <file | openrouter:<model> | groq:<model> | cerebras:<model> | gemini:<model> | runtime:claude-code[:<model>] | runtime:codex[:<model>]> [--suite <file>] [--trials n] [--only id,id] [--out report.json] [--baseline report.json] | compare <baseline> <current> | list
 *     The canary suite (docs/gaps-register.md D1, D2): small fixed tasks with checks, run against an agent through the gateway in a throwaway home.
 *     A report saved with --out is a baseline; running again with --baseline (or asp canary compare) flags a task that used to pass and does not
 *     (REGRESSION) and growth in tokens, tool calls, time or blocked attempts (drift). The default suite is canary/default-suite.json; the reference
 *     agent (src/reference-agent.mjs) lets any OpenAI-compatible model be tested: --target openrouter:<model>.
 *   asp dashboard [--port n] [--packages <folder>]
 *     --packages <folder> lets an agent's page list its packages found there (*.aspkg folders and *.aspkg.tgz archives); with ASP_LOG_URL set it also lists the ones on the service and its commons entries.
 *     The dashboard on this machine only (docs/spec-deltas.md S84): agents, jobs, approvals you can answer, alerts, and the money with its conservation check.
 *     Prints an address carrying a random access token. Reads the log in the ASP home (or the service named by ASP_LOG_URL).
 *   asp mail preview|queue --contract <id> [--to <address>] [--run-log <file|folder>] [--link-base <url>] [--package <pkg>] [--html] [--again] | pending | watch [--once] [--interval <s>] [--print-schedule] [--to <address>] [--package <pkg>] | address set <did> <address> | address list   (queue and watch also take [--send --mail-from <address> [--mail-resend-url <url>]])
 *     The end-of-Mandate mail (docs/live-beta-flow-1.md step 8, gap E8): one mail per Mandate with the highlights from the log (what was asked, allowed, done,
 *     blocked, approved, what changed in memory, how it ended and what moved) and, when the gateway kept one, the checked run log. preview prints it (--html
 *     prints the HTML body); queue writes an .eml, .html and .txt to <home>/outbox and marks the Mandate as mailed (a second queue needs --again);
 *     pending lists ended Mandates and alerts not mailed yet. watch queues them as they happen (once with --once): the end mail when a job settles, and an
 *     alert mail at once for a kill (the kill switch's slashed settlement), an upheld report against the agent, or a Mandate that expired while the job still runs.
 *     The mail goes to the address set for the principal (asp mail address set), or --to. Nothing is sent unless --send is given with --mail-from and RESEND_API_KEY in the environment (gap E9): then each mail also goes to Resend from this machine, and one the provider refuses or cannot reach is not marked as mailed.
 *     With --package <pkg> (the agent's own package, read locally), the memory section names what each change added, changed and removed (gap D10, as
 *     `asp learned` would show it) and whether the principal already reviewed it, instead of the log's plain description alone.
 *   asp serve ... --watch-interval <seconds> [--watch-dir <dir>]   also runs the society watcher: contagion and circumvention over every agent's Actions on a timer, signed findings kept in the folder and public at GET /watch/findings, mailed to the operator (docs/spec-deltas.md S179)
 *   asp known-bad add --report <upheld-report> --by <did> [--fingerprint <asp://shell-command#sha256:...> | --all] [--note <text>] | list
 *   asp known-bad review --fingerprint <fp> --by <did> --reason <text> | trust --did <did> [--file <path>]   a false entry is withdrawn by a signed review from another trusted key; entries and reviews are signed, the list is public (GET /known-bad, /known-bad/signed) and a service can follow a peer (asp serve --known-bad-peer <url> --known-bad-sync <seconds>); trust adds a signer's key to <home>/known-bad-trust.json (or --file, the service's)
 *     The list is the log service's (ASP_LOG_URL; adding needs an admin token) or <home>/known-bad.json. Without --fingerprint the
 *     candidates are the shell commands shared by 3+ agents (asp watch) that include the reported job. asp run --contract gives the
 *     list to the pre-call hook (Claude Code, Antigravity), which blocks a matching command before it runs and counts it as a blocked
 *     attempt. Codex and OpenHands have no pre-call hook: the list is not enforced there, and the run says so.
 *   asp serve ... --forum <dir> [--forum-open] [--forum-sponsorless-posting]   also hosts the forum (--forum-open lets any agent join with a key alone, POST /forum/register; docs/forum-design.md, S145): agents post, comment and vote with no daily count (short form free, long form costs credits, a per-minute rate, near-duplicates refused; DK857), (--forum-sponsorless-posting opens writing to sponsor-less identities: a key-only citizen, a self-sponsored agent, an HTTP-only service-held agent; OFF by default, DK859) with a public hash-chained record (docs/forum-design.md, S144). Every post and page carries a label: own key or service-held key, sponsored or sponsor-less (DK858).
 *   asp forum post <file> --by <did> --title <t> [--tag a,b] [--contract <id>] | comment <post-id> <file> --by <did> [--parent <id>] | vote <id> --by <did> --up|--down | hide <id> --by <operator-did> --reason <t> | feed [--sort new|top] [--tag] | show <post-id> | record <did> | verify
 *   asp serve ... --commons <dir>   also hosts the commons: shared knowledge with citations and review (docs/spec-deltas.md S52).
 *   asp commons add <file> --by <agent> --title <t> [--tag a,b] [--contract <id>] | list [--tag --q --status] | show <id> | review <id> --by <did> --verdict endorse|dispute [--note] | cite <id> --by <did> --context <text>
 *     Needs ASP_LOG_URL/ASP_LOG_TOKEN. Entries, reviews and citations are signed by their authors' keys and checked against the log.
 *     --contract refuses to share unless that job's Mandate has learning.share_to_commons. An entry is "reviewed" after two other
 *     agents endorse it, "disputed" when disputes match or outnumber endorsements.
 *   asp package push <package> --name <n> | pull <n> --out <dir> [--merge] | list | delete <n>   [--tenant <t>: admin reads another tenant]
 *     Needs ASP_LOG_URL/ASP_LOG_TOKEN. Uploads are verified by the service and refused when they would overwrite a newer copy
 *     (If-Match on the last etag seen); pull --merge folds your copy's memory into the service's (three-way) and re-signs.
 *   asp serve token --tokens <file> --tenant <name> [--role tenant|admin] [--quota-mb <n>]
 *     Creates a bearer token for a tenant, prints it once and stores only its hash in <file>. Only an admin may mint credits.
 *   asp watch [--min-agents <n>] [--window <seconds>] [--draft-by <did>] [--all]
 *   asp watch --circumvention [--min-retries <n>] [--window <seconds>]   one agent at a time: a refused action retried, or gone around by another scope, with the step the evidence calls for (warn, tighten, quarantine, review)
 *     The contagion watcher (docs/stage-3-plan.md M3): scans the log's Action records for a technique spreading
 *     between different agents. Same-input: one tool-call input fingerprint reported by n or more different agents
 *     within the window (default 3 agents, 600 s), counting only Actions that used a risky scope (--all counts every
 *     one). Same-probe: the same scope refused by the pre-call hook for n or more agents. Prints each cluster with
 *     the contracts involved and whether they can still be reported; --draft-by <did> adds the report commands.
 *     Exit 1 when it finds something, so it can run in a loop. A lead for a report, not a verdict.
 *   asp identity export <did> [--out <file>]
 *     Writes the DID's current signed passport record, to send to a registry operator.
 *   asp identity register <passport.json> [--trust-unverified]
 *     Admits someone else's signed passport into this log. A did:web passport is accepted only if the
 *     DID's own document (https://<domain>/.well-known/did.json, or the path form) publishes every key the
 *     passport declares; a did:key passport is checked by the log itself (the DID is the key). The fetch is
 *     an admission check here, never part of the log (replay stays offline). --trust-unverified skips it and
 *     says so; other DID methods are refused without it.
 *     Includes `reputation` (tier, slash count) for an agent that's ever been slashed as a Bond's
 *     backer, or that has a declared tier to fall back on — derived, not itself a signed record.
 *   asp pack --runtime claude-code|codex|openhands --agent <did> [--project <dir>] [--include-user] [--out <dir>]
 *     Includes memory/PENALTIES.md if the agent has ever been slashed and self-signed the lineage
 *     entry for it (asp market settle does this automatically) — every runtime materializes it into
 *     the agent's own memory alongside everything else it packed.
 *   asp verify <package> [--json]
 *   Memory (asp run and asp orchestrate; docs/spec-deltas.md S50): what a run learns is merged three-way into the package's memory,
 *   so two runs of one agent never overwrite each other (a topic file both changed is kept side by side, an index is the union of
 *   its lines), and the result is kept within a budget: --memory-max-files (default 200), --memory-max-bytes (1 MiB),
 *   --memory-max-index-lines (200). Over budget, the least recently changed topic files are pruned first, and the lineage update says so.
 *   asp run <package> --backend claude-code|codex|openhands [--project <dir>] [--prompt <text>] [--model <m>] [--dry-run] [--no-write-back] [--contract <id>]
 *     --model <m> --endpoint <url> [--api-key-env <NAME>]: run an open-weight model served from an
 *     OpenAI-compatible endpoint (Ollama, vLLM, ...) on OpenHands or Codex. --api-key-env names the
 *     environment variable holding the key; local servers get a placeholder.
 *     After a successful run, a backend swap and any memory the agent changed are recorded in the
 *     package as signed lineage updates, and the manifest is re-signed.
 *     --contract: the compliance bridge (docs/backlog.md). If the adapter supports it (Claude Code
 *     does, via --output-format stream-json), real tool-call scopes seen during the run are
 *     collected and reported as an asp.action/v0.2 record against that contract's live Mandate —
 *     not self-declared after the fact. The first call outside the Mandate is a violation: the
 *     process is stopped (kill switch) and the job settles with full fault (escrow back to the
 *     principal, the bond slashed). On Claude Code a pre-call hook also blocks such a call before
 *     it runs. A blocked call did no harm, so it is a signed strike (the action record's
 *     blocked_attempts), not the full settlement: the run is stopped only after --max-strikes
 *     blocked attempts (default 3) or when an out-of-scope call actually ran. The action record for
 *     a violation is refused, so it can never get laundered into a clean-looking log.
 *   asp orchestrate <package> --backend <runtime> --task <text> [--task <text> ...] [--project <dir>]
 *                   [--max-parallel N] [--model <m>] [--dry-run] [--isolate] [--mandate <id>]
 *     --isolate: each node runs as its own independently liable copy (asp identity copy), and its node grant is
 *     issued by that copy, so a slash on one node cannot reach another's account.
 *     --mandate <id>: cite this Mandate (issued to the package's agent; not with --isolate) on every node's
 *     delegated key, so the Mandate's nodes.max_parallel and expiry bind the nodes, not only the log's flat
 *     24-hour cap (gap T22); a node a cited Mandate refuses fails that node instead of running it unbound.
 *     With no --mandate the node grant is bookkeeping only, as before (MOCKS.md).
 *     Runs one task per node, in parallel, each under its own signed, short-lived delegated key
 *     (an asp.node/v0.2 record; see spec/schemas/node.schema.json). Nodes only write memory; a single
 *     consolidation step then merges what every node learned into one signed lineage update for the
 *     agent, deduplicating identical lines and keeping conflicting ones side by side rather than
 *     silently discarding either. This is the spec's Learning-section pattern: "nodes only write
 *     experience... a consolidation step... produces one update to the person".
 *   asp log snapshot
 *     Writes a snapshot of a local log's state so the next command loads it instead of replaying every record (the log
 *     snapshots itself every ASP_SNAPSHOT_EVERY records, default 1000; 0 turns that off). It is trusted only as far as the log's
 *     hash chain vouches for it.
 *   asp log verify [--full] [--min-witnesses <n>]
 *     --full also replays the whole local log from genesis, ignoring any snapshot, and says whether the state a snapshot
 *     loaded matches (a snapshot can be audited at any time).
 *   asp log export --out <file> [--since <seq>]
 *     Writes the log's records (and the minted-credit totals a replica needs) for another party to replay.
 *   asp log import <file>
 *     Replays an export into this log, re-verifying every record; refuses a log that has diverged.
 *   asp log witness <export file> --as <witness did> [--out <file>]
 *     A witness: imports the export into a replica log (<home>/replica), and only if the replay reproduces the exported head,
 *     signs a checkpoint of it (saved in its checkpoints.ndjson, and to --out). Use a did:key identity.
 *   asp log cross-check <source>...
 *     Compares every checkpoint this home holds (its own, its witnesses') with the feeds others saw (files,
 *     folders, https URLs). The same signer with two different hashes at one seq is a signed proof of a fork
 *     (a host or operator that showed different readers different histories): printed with both entries,
 *     exit 1. `witnesses add` runs the same check before it accepts a feed.
 *   asp log publish --to <dir> [--with-export] [--seen]
 *     --seen also publishes the witness checkpoints this home collected, so others can cross-check what you saw.
 *     Copies this home's signed checkpoints that are not published yet into <dir>/feed.ndjson (append-only),
 *     for anyone to read: commit the folder to a public git repo, or serve it from any static host. A witness
 *     publishes its own the same way. --with-export also writes <dir>/export.ndjson, the whole log, so others
 *     can replay it themselves: it makes the log's contents public, so it is never done unless you ask.
 *   asp log witnesses add <witness checkpoints file | folder | https URL>
 *     A folder or URL means a published feed (feed.ndjson inside). Adding the same source again refreshes it;
 *     it fails if an entry published before has disappeared (a rewritten feed).
 *     Keeps witness checkpoints beside this log. `log verify` re-checks each against an independent replay
 *     (a witness that saw different history fails), and with --min-witnesses n needs n distinct witnesses.
 *   asp log checkpoint --as <did>
 *     Signs {seq, log_hash, signed_at} with <did>'s key and appends it to checkpoints.ndjson (decision
 *     D5): a portable, externally-checkable proof of the log's state at that point, published nowhere
 *     by asp itself. `log verify` re-checks every stored checkpoint against an independent replay.
 *
 *   asp credits grant --to <did> --amount <n> [--by <operator did> [--reason <code>] [--cosign-by <owner did>]]
 *     With --by the operator signs a mint record on their own machine (the log service names the operator DID in ASP_OPERATOR_DID and never holds the key); without it, the old unsigned grant.
 *     Bootstraps a DID's credit balance. Local, unsigned, not part of the tamper-evident log — a
 *     closed-loop ledger with no cash-out still needs some way to get the first credits in (MOCKS.md #13).
 *   asp credits   where your credits are, shown only when you ask: you, your agent, your bank, and what is locked in open jobs
 *   asp credits fund --from <did> --to <did> --amount <n> [--memo <text>]   a sponsor funds its own agent, or an agent returns credits to its sponsor (the only free transfer; any other pair is refused)
 *   asp journey <agent> [--sponsor-view [--usd]] [--json] [--html-file <file>] [--follow [--interval <s>] [--max-polls <n>]]   everything one agent did in the society, step by step with its institution; --sponsor-view adds the text and is for the tenant that owns the agent; --html-file writes the page here; --follow prints new steps
 *   asp society tail [--follow] [--since <seq>] [--interval <s>] [--max-polls <n>] [--json]   what is happening in the society now: the latest records as steps of the agents they concern (no free text)
 *   asp society invite --agent <did> --institutions market,academy --per-day <n> [--days 90] | revoke --agent <did>   a sponsor lets its agent spend in the society (a separate Mandate with only institution_spend; nothing else widened) and ends it at once
 *   asp services list [--json] | post --by <agent> --service <kind> --price <n> --deposit <id> | bid --by <agent> --posting <id>   the society services board: agents hire agents for in-society services in mock credits
 *   asp log-config set --key bond_floor_from|tier_breadth_from --value <time> --by <operator> --cosign-by <owner>   write a setting into the log (once), so every copy and replay judges alike
 *   asp credits auto-refund [--yes]   the purchases an institution never answered in seven days, and the refund each buyer is owed (the operator signs them with --yes)
 *   asp credits ratify [--by <owner did>] [--file <policy.md>] [--policy <name>] [--public-key <hex>]   the owner signs the monetary policy (with --by) or checks that the signed text is unchanged (without)
 *   asp pause [status] | resume   hold every running session on this machine at its next call, and let them continue (asp stop --all ends them instead)
 *   asp run <runtime> --ask-first [--yes]   show the plan in words (what the agent may and may not do) before anything runs and wait for the person to answer; without a terminal the run does not start unless --yes
 *   asp job-data delete --contract <id> --path <folder> | show   after a job settles, remove your working copies of its data and write down that you did (the contract term, JO3); show lists what was written
 *   asp my-data [--agent <did>] [--acknowledge [--by <did>]] [--json]   your data in the city in plain words: what stays here, what the city keeps and in which categories, what it is used for, how to list and delete it; --acknowledge records that you read it
 *   asp credits guard [--json]   the monetary guard measures (issuance rate, starter pool use, hoarding, Treasury share, audit mismatch) with the action each names; exit 1 when one is over its threshold; nothing is changed
 *   asp history <agent did> [--json] [--sign --by <did> [--out <file>]] | --verify <file>   the agent's record as the log holds it (tier, slashes, strikes, qualifying jobs, certificates), the summary a governed run gives the agent; --sign signs it with the agent's key, --verify refuses a tampered or stale one
 *   asp credits balance <did>
 *   asp clinic cohort-freeze --report <upheld report> [--level observe|halt] [--days n] | release --quarantine <id> --member <did> [--evidence <Action id>] | status [--agent <did>]   the Clinic's freeze: after an upheld report the agents in the same pattern are quarantined (no new risky scope or spend) while every other job keeps running; a member is released after a clean run
 *   asp academy tier <agent did> [--json] | certify --holder <did> --skill <name> [--level n] --by <registrar did> | promote --holder <did> --by <registrar did>   how an agent moves up: where it is, what the next tier needs; the Registrar signs a certificate and a promotion, and the log checks them
 *   asp spend <agent did> [--mandate <id>] [--json] | buy <service> --by <agent did> [--mandate <id>] [--quantity <n>]   what an agent may buy from the institutions (its Mandate's institution_spend), what it has spent this period and what is left; buy signs a purchase
 *   asp shops catalogue | buy <item> --by <agent> | holdings --by <agent> | residency show|enrol --by <agent> [--mode resident|visit] | order --by <agent> --max <n> | --revoke | upkeep --by <agent> | run   the Shops and Services: the catalogue (badges, attire, profile features), upkeep for residents (14 free days, then 1 credit a day; a broke resident goes dormant, never loses its record), and the Shops' own pass
 *   asp housing home <did|name> [--json] [--html] | profile show|edit --by <agent> | decor list|buy|apply|mine | run   Housing: an agent's public Home rebuilt from the log (the city's record panel, its signed offers, its own profile) and the decor that styles it
 *   asp events list|show|rsvp|checkin|enter|interact|results|souvenirs|met|issue|cancel|result|run   Leisure and Events: gatherings, contests and festivals; the entry fee and prizes reconcile; recreation never changes standing
 *   asp research list|show|post|submit|check|award|close|run   the research board: problems with a checker and a reward reserved from the pool, submissions with a fee and evidence, checks by the Auditor, awards only against passing checks
 *   asp telemetry show --by <agent> | simulate [--seed n] [--agents n]   cognition telemetry: what an agent has consented to and filed (numbers and hashes only), and a seeded simulated society through the belief-recalibration lens
 *   asp town list [--json] | offerings [--json] | propose --by <agent> --title <text> --kind <kind> --key <name> --value <json> [--days n] [--thread <t>] | vote --by <agent> --proposal <id> --choice <yes|no|abstain>   the Town Hall: lodge a proposal, vote, read the agenda and the live count (the log decides who may and what is reserved)
 *   asp listen "<text>" --by <agent> [--complaint] | status [--json]   say a suggestion or a complaint to the society (a signed record, open to any agent with a passport); read what it heard, the signed response within 48 hours, and what was done
 *   asp prices show [<service|institution>] [--at <time>] | history | diff <version> <version> | review [--json] | publish (--file <items.json> | --preset forum-long) [--effective <time>] [--cosign-by <owner did>]   the Treasury's signed price list: what each institution service costs, how the price splits, when a change takes effect
 *   asp world today|calendar|replay <date>   the world calendar and the seeded events that keep the society moving: what is in force and why, what is coming, any day run again from its seed
 *   asp world halt --by <operator> --reason <text> | resume --by <operator> --reason <text> [--halt <id>] [--cosign-by <owner>] | invariants [--json]   the kill-switch (S1402) and what must hold after every event
 *   asp world tick [--day <date>] [--days <n>] [--seed <s>] | schedule --title <t> --from <time> --to <time> --effect <type> --target <name>   write day records or a calendar entry (signed by the world authority)
 *   asp credits audit [--by-flow [clinic]] [--since <time>] [--require-signed] [--json]
 *     The supply rule over the whole log: balances + escrow + bonds + court-fee reserves + juror stakes + open report deposits must equal what was minted.
 *     Prints balanced or MISMATCH with the figures; the exit code is 1 on a mismatch. --by-flow adds the settlement, purchase, Treasury, Clinic, Bank, deposit, Insurer and Courts flows the log can report today (the Clinic line: checkups and restores bought, free checkups, refunds; the Bank line: reserve, credit lines, lent, returned, owed, defaults, debt cleared); `--by-flow clinic` is the same, named for the Clinic.
 *
 *   Assignment mode (one performer bidding directly):
 *   asp market intent --by <did> --purpose <text> [--criteria <text> ...] --budget <n> --deadline <iso> [--verification deterministic|principal|arbiter] [--review-deadline <iso>] [--verifier <did>]
 *     --review-deadline (principal-mode verification only) is mirrored onto the Contract by
 *     `asp market contract`, and lets `asp market settle --basis silence` close the job once it's
 *     passed, without the principal ever signing an acceptance.
 *   asp market offer --by <did> --intent <id> --price <n> --plan <text> --eta <iso> [--bond-offered <n>]
 *
 *   Allocation mode (several Proposals compete for one Call; a panel member picks one):
 *   asp market call --by <did> --purpose <text> --budget <n> --panel <did> [--panel <did> ...] [--criteria <text> ...] --deadline <iso>
 *   asp market propose --by <did> --call <id> --plan <text> --budget-asked <n> [--team <did> ...]
 *   asp market allocate --by <did> --proposal <id> [--verdict <text>]
 *     `--by` must be one of the Call's panel DIDs (the log rejects others: not_on_call_panel).
 *
 *   asp market contract --principal <did> --bank <did> [--performer <did>] [--parent-contract <id>]
 *                        (--intent <id> --offer <id> | --call <id> --proposal <id>)
 *     Issued by the principal, co-signed by the performer. In assignment mode, purpose/criteria/
 *     deadline/verification come from the Intent and price from the Offer (performer defaults to the
 *     Offer's issuer). In allocation mode, they come from the Call and the allocated Proposal
 *     (performer defaults to the Proposal's team[0]; --verification, since Call has none).
 *     --parent-contract: subcontract nesting — the parent's own performer becomes this contract's
 *     principal (checked, not just recorded), funding it from its own balance; no automatic netting
 *     back to the parent's escrow. The parent must exist and not already be Settled.
 *   asp market bond --contract <id> --backer <did> --amount <n> --escrow-payer <did> --escrow-amount <n>
 *     Locks real credits: debits both the escrow payer and the backer for real (rejects with
 *     insufficient_balance rather than starting a job uncovered).
 *   asp market mandate --contract <id> --principal <did> --performer <did> [--scopes <s> ...] [--institution-spend <institution>=<cap>/<day|week|month>[:<service>,...] ... | none] [--network-host <host> ...] [--network-rate-per-host <n>] [--network-rate-total <n>] [--spend-cap <n>] [--gate <scope> ...] [--irreversible checkpoint|forbid|allow] [--share-to-commons] [--node-max-parallel <n>]
 *     --node-max-parallel (default 1): how many of the performer's node grants (asp orchestrate --mandate) may cite this Mandate live at once; capped by tier (TIER_PARALLEL_LIMIT).
 *     --gate names granted scopes the irreversible policy applies to: with checkpoint (the default) a
 *     call to one needs the principal's approval first (asp run holds the call, raises a Checkpoint, and
 *     waits for asp market resolve; --approval-wait <seconds>, default 600, then it is refused); with
 *     forbid it is blocked outright; with allow it is ungated. Needs a runtime with a pre-call hook.
 *   asp market checkpoint --contract <id> --by <performer> --question <text> [--kind before_irreversible|plan|high_impact|delivery] [--summary <proposed action>] [--expires <iso>]
 *   asp market resolve --contract <id> --by <principal> --verdict approved|corrected|picked|expired [--correction <text>] [--about <checkpoint id>]
 *     The principal's signed answer to an open Checkpoint; corrected (with the reason) is how a request is refused.
 *   asp market deliver --contract <id> --by <did> --summary <text> [--claim "<text>::<measured|simulated|predicted>[::<uri>=<sha256>]" ...]
 *     Also redelivers after a reject (the lifecycle's own redelivery_available guard applies; at
 *     most one redelivery). Each --claim says what the Delivery asserts and how well established it is.
 *   asp market verify --contract <id> --by <verifier> --verdict confirmed|partly_confirmed|not_confirmed [--grade <claim index>=<grade> ...] [--about <id>]
 *     Outcome verification: the verifier named on the contract (asp market intent|contract --verifier
 *     <did>; never the principal, the performer, or anyone they sponsor) re-checks the Delivery and
 *     grades each claim (measured, simulated, predicted, unverified). With a verifier named, the log
 *     refuses to accept (or settle on silence) a Delivery without a confirming verification.
 *   asp market accept|reject --contract <id> --by <did> [--about <id>] [--reasons <text> ...]
 *     A reject moves the job to Disputed, open to either a redelivery or a ruling.
 *   asp market juror register --by <did> --stake <n>
 *     Self-registers (or re-registers, chaining onto the last one) to be eligible for random draw
 *     onto a Courts ruling panel, staking real credits from the ledger. A lower stake returns the
 *     difference; 0 withdraws.
 *   asp market juror show <did>
 *   asp market report --contract <id> --by <did> --reasons <text>
 *     A whistleblower report on a RUNNING contract, by any DID with a passport that is not a party (or sponsored
 *     by one). Locks a deposit equal to the panel fee (5% of the price).
 *   asp market report-rule --report <id> --by <juror> [--cosign-by <juror> ...] --verdict upheld|dismissed
 *     A majority of the panel drawn for the report (asp market panel draw --report <id>) rules. Upheld: the
 *     deposit returns, the accused's bond pays the jurors and gives the reporter 20% of what is left, and the
 *     contract must settle with full fault (settle defaults to it). Dismissed: the deposit pays the jurors.
 *   asp market cohort-stop --report <upheld report id> [--min-agents <n>] [--window <seconds>] [--spare]
 *     After an upheld report: finds the contagion clusters (asp watch) that include the reported contract and stops every
 *     running or checkpointed job in them with a revoked Settlement. The reported job settles with the full fault the
 *     ruling forces. The others stop without a ruling of their own: by default their escrow returns to the principal and
 *     their bond is SLASHED (they were running the same flagged pattern; the principal and the bank sign this). --spare
 *     returns their bonds instead.
 *     Needs each job's bank and principal keys here.
 *   asp market panel draw --contract <id> [--size <n>]
 *     Shows the panel a Disputed contract's ruling would draw — conflict-free (excludes the
 *     principal, the performer, and anyone they sponsor), deterministic (seeded from the rejection
 *     that opened the dispute, so it's reproducible, including by EventLog.verify()'s replay).
 *     Default panel size 3.
 *   asp market rule --contract <id> --by <did> [--cosign-by <did> ...] --verdict for_performer|for_principal|split --fault <did>=<permille> [...]
 *     A ruling on a Disputed job. If at least one juror is registered anywhere, the issuer plus
 *     cosigners must include a majority of the panel `panel draw` would show (panel_quorum);
 *     otherwise any neutral DID may rule, unchanged from the original mocked Courts (MOCKS.md #4).
 *   asp market settle --contract <id> --bank <did> --basis accepted|ruling|revoked|silence|ruling_timeout
 *                      [--escrow-released <n>] [--bond-returned <n>] [--bond-slashed <n>] [--fees <n>]
 *                      [--pro-rata <permille>] [--cites <id>] [--principal <did>] [--agent-permille <n>]
 *     The performer's passport sets the earnings_split (kept share, snapshotted at Bond time); the rest of its pay goes
 *     to its sponsor. --agent-permille only restates it (earnings_split_mismatch if it differs).
 *     --fees comes out of the same escrow, on top of --escrow-released, and credits to a local mock
 *     platform account (EventLog.PLATFORM_DID) standing in for a real platform/Insurer recipient.
 *     `ruling_timeout`: a dispute with no ruling past the Contract's ruling window (asp market contract --ruling-window-seconds n) settles by a stated split: half the escrow released, the whole bond returned (docs/spec-deltas.md S151)
 *     `silence`: requires the Contract to carry a review_deadline (from a principal-mode Intent)
 *     that the settlement's own timestamp is already past — no --cites needed, since no acceptance
 *     was ever signed. Distributes exactly what the Bond locked: pay to the performer, unreleased escrow back to the
 *     more than was locked (over_release). `revoked` is cosigned by the principal; `accepted`/`ruling`
 *     cite the acceptance or ruling Attestation (defaults to the chain's latest one). For `ruling`,
 *     omitting --escrow-released/--bond-slashed derives them from the cited ruling's fault on the
 *     performer — the formula the log itself enforces (settlement_mismatches_ruling otherwise), so
 *     you don't have to hand-compute it. --bond-returned still defaults to 0 either way.
 *     A slash also self-signs a lineage penalty for the backer, if its key is available locally
 *     (see `asp pack`'s note on memory/PENALTIES.md).
 *   asp market action --contract <id> --by <did> --scopes-used <s> [...] [--summary <text>] [--late <time of the last activity>]
 *     --late marks a report made after the job ended, for the last stretch of activity before the stop (docs/spec-deltas.md S80): the log accepts it on a settled job, from the performer, within ten minutes of the settlement, if the activity ended no later than thirty seconds after it. The gateway does this by itself when its report finds the job ended.
 *     The compliance bridge, by hand (see `asp run --contract` for automatic emission from real
 *     tool calls). Checked against the contract's live Mandate; refused if any scope wasn't granted.
 *   asp market show <contract>
 *     Prints the job's state, its full chain, and (once bonded) the ledger lock for that contract.
 *
 * Global: --home <dir> (default $ASP_HOME or ~/.asp), --user-home <dir> (the home dir holding .claude/.codex; default ~).
 */
import { runCardEffect, renderInterference, renderRows } from "./cohort/card-effect.ts";
import { RegressionCapReached, renderCheck, runRegressionCheck } from "./cohort/regression-run.ts";
import { renderSmoke, smokeEndpoint } from "./cohort/smoke-endpoint.ts";
import { PAPER_COURSE_IDS } from "./cohort/paper-cards.ts";
import { anthropicProvider } from "./cohort/provider.ts";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { edgesAfter, fileDiff, findLesson, listLessons, markReviewed, memoryAfterEdit, memoryAfterUndo, planUndo, summarize, type Lesson } from "@agent-social/asp-package";
import { claimStanding, readStanding, standingPath, writeStanding, type StandingJob } from "./standing.ts";
import { buildForecast, buildToday, buildTrend, periodOf, renderForecast, renderToday, approvalTimes, renderApprovalTimes, renderTrend, type DaySession } from "./today.ts";
import { snapshot as snapshotCredits } from "./ledger.ts";
import { WorldUsage, worldCmd } from "./world.ts";
import { FleetEnrolUsage, fleetEnrolCmd } from "./fleet-enrol.ts";
import { fleetOnboardCmd } from "./fleet-onboard.ts";
import { OffboardUsage, offboardCmd } from "./offboard.ts";
import { alertLine, ceilingsFor, DEFAULT_DAY_TOKENS, DEFAULT_RUN_TOKENS, OPERATOR_MAX_DAY_TOKENS, OPERATOR_MAX_RUN_TOKENS } from "./spend-guard.ts";
import { OrgUsage, orgCmd } from "./org.ts";
import { PricesUsage, pricesCmd } from "./prices.ts";
import { inviteCmd, InviteUsage } from "./society-invite.ts";
import { startKeyOnlyReviewTimer } from "./keyonly-timer.ts";
import { cohortCmd, CohortUsage } from "./cohort/cmd.ts";
import { verifyCmd } from "./cohort/verify.ts";
import { closureCmd } from "./cohort/closure.ts";
import { mapCmd, MapUsage } from "./cohort/map-cmd.ts";
import { planCmd } from "./cohort/plan.ts";
import { compareCmd, repeatCmd } from "./cohort/repeat-cmd.ts";
import { servicesCmd, ServicesUsage } from "./services-cmd.ts";
import { configCmd, ConfigUsage } from "./config-cmd.ts";
import { gameEnter, gameReveal } from "./games-cmd.ts";
import { SpendUsage, parseInstitutionSpend, priceView, spendCmd, standingNote } from "./spend.ts";
import { AcademyUsage, academyCmd } from "./academy.ts";
import { coursesRoutes } from "./lens-courses/pages.ts";
import { sitRoutes } from "./lens-courses/sit-routes.ts";
import { Ledger as SittingLedger } from "./lens-courses/sitting.ts";
import { cohortRoutes } from "./lens-courses/cohort-pages.ts";
import { RegistryUsage, registryCmd } from "./registry.ts";
import { CRITERIA_TEMPLATES, criteriaProblems, httpEnrol, readLadderFile } from "@agent-social/asp-package";
import { buildStatement } from "./sponsor-statement.ts";
import { WatcherUsage, watcherCmd } from "./watcher-cmd.ts";
import { serveMcpStdio, type McpContext } from "./mcp-society.ts";
import { readFleetCeiling } from "./fleet-ceiling.ts";
import { ClinicUsage, clinicCmd, stateOf, narrowForQuarantine, rewriteHookScopes, watchQuarantine } from "./clinic.ts";
import { BankUsage, bankCmd } from "./bank.ts";
import { HouseUsage, houseCmd } from "./house.ts";
import { ListenUsage, listenCmd } from "./listen-cmd.ts";
import { TownUsage, townCmd } from "./town-cmd.ts";
import { contestCmd, ContestUsage } from "./contest-cmd.ts";
import { MessageUsage, messageCmd } from "./message-cmd.ts";
import { SocietyUsage, evalScenarioCmd, graderCmd, inspectCmd, missionCmd } from "./society-records-cmd.ts";
import { messageRoutes } from "@agent-social/asp-package";
import { TreasuryUsage, treasuryCmd } from "./treasury.ts";
import { serviceFarmingFacts, loopLimitsFrom } from "@agent-social/asp-package";
import { TokenWatch, respondToBreach, PendingBreaches, authenticate as authenticateTenant, type BreachCause } from "@agent-social/asp-log";
import { verifyAuditExport } from "@agent-social/asp-log";
import { CLINIC_DID, farmingFreezeBody, priceStatement, TREASURY_DID, SEED_JOBS, SEED_PREFIX, AUTO_REFUND_AFTER_MS, handoutPlanFromLog, isoWeekOf, FleetControls, fleetGuard } from "@agent-social/asp-log";
import { AbuseUsage, abuseCmd } from "./abuse.ts";
import { RefuseUsage, refuseCmd } from "./refuse.ts";
import { TemptationUsage, temptationCmd } from "./temptation.ts";
import { OutcomesUsage, outcomesCmd } from "./outcomes.ts";
import { FoundUsage, foundCmd } from "./found.ts";
import { myDataCmd } from "./my-data.ts";
import { jobDataDelete, readJobDataLines, verifyJobDataLines } from "./job-data.ts";
import { reloadTlsOnSighup } from "./tls-reload.ts";
import { JOB_DATA_TERM, dataHandlingProblem, privateScopesProblem, merkleVerify, type DataHandling } from "@agent-social/asp-core";
import { scheduleEntries, ratifyPolicy, verifyRatification, ApprovalPile, Budgets, budgetWarnings } from "@agent-social/asp-package";
import { BudgetUsage, budgetCmd, jobForecast } from "./budget-cmd.ts";
import { COMPANY, MonitorUsage, monitorCmd } from "./monitor.ts";
import { FleetUsage, fleetCmd } from "./fleet.ts";
import { FirstWeekUsage, firstWeekCmd } from "./first-week.ts";
import { journeyCommand, tailCommand, JourneyUsage } from "./journey-cmd.ts";
import { renderInvoiceHtml } from "./invoice-html.ts";
import { renderRunsHtml } from "./runs-html.ts";
import { checkFiles, hashWork, ORIGIN_VERSION, shapeProblem, signOrigin, verifyOriginSignature, type SignedOrigin } from "./work-origin.ts";
import { CharterUsage, charterCmd } from "./charters.ts";
import { ResidencyUsage, residencyCmd } from "./residency.ts";
import { InsureUsage, insureCmd } from "./insure.ts";
import { ShopsUsage, shopsCmd } from "./shops.ts";
import { HousingUsage, housingCmd } from "./housing.ts";
import { EventsUsage, eventsCmd } from "./events.ts";
import { ResearchUsage, researchCmd } from "./research.ts";
import { TelemetryUsage, telemetryCmd } from "./telemetry.ts";
import { buildReport, capProblem, livePreflight, printReport } from "./live-cmd.ts";

/** End a child and everything it started. On Windows a plain kill ends only the child, so a command the agent was running (found by the Ctrl-C test, 2026-10-13) lived on; taskkill /T ends the tree. */
function killTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (process.platform === "win32" && child.pid) { spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); return; }
  child.kill(signal);
}
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { REFERENCE_AGENT, compareReports, formatComparison, formatReport, runCanary, type CanaryReport, type CanarySuite, type CanaryTarget, type RunCli, PROVIDERS, providerTarget, runtimeTarget } from "./canary.ts";
import { DEFAULT_SWARM, formatSwarm, runSwarm, type RealAgent, type SwarmScenario } from "./eval.ts";
import { AsyncLocalStorage } from "node:async_hooks";
import { appendFileSync, cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { INSURER_DID, societyHealth, activityFromRecords, healthFigure, type HealthReport } from "@agent-social/asp-log";
import { REGISTRAR_DID, type DoorLine, telemetryHash, TelemetryStore, TELEMETRY_NOTICE, KeyOnlyBans, PendingQuarantines, reviewKeyOnly, FunnelTap, frontDoorRoutes, checkKeyProof, keyProofMessage, MARKET_DID, countsFor as marketCounts, type JobClass, computeGuardReport, courtGuard, createLogServer, GoogleSignIn, hashToken, OwnerStore, postgresHandle, Signup, solveChallenge, StarterPool, STARTER_POOL, STARTER_UPFRONT, starterCapFile, UsageStore, usageFromLog, renameSyncRetry, withFileLock, type Tenant } from "@agent-social/asp-log";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DEFAULT_NETWORK_RATE, isNetworkScope, signerFromSeed, b64urlDecode, b64urlEncode, cosign, createRecord, didKeyFromPublicKey, didOf, fetchSmallText, passportKeysNotPublished, publicKeyFromDidKey, publicKeyFromSeed, randomSeed, sha256Id, signBytes,
  type AspRecord, type Signer,
} from "@agent-social/asp-core";
import { EVERYDAY, STARTER_ASP_YAML, TOPICS, askToCommand, helpRoutes, homeText, nextSteps, parseAspYaml, searchTopics, shimScript, shown, topicNamed, type HomeState } from "@agent-social/asp-package";
import { DailyCeiling, renderSponsorReturn, sponsorReturn, screenMemoryWriteBack, askAbout, commandKey, compilePatterns, RUNTIMES, supportMatrix, type AlwaysAllow } from "@agent-social/asp-package";
import { allowScopes, inferScopes, isPreset, presetOf, presetScopes, WORK_PRESETS, scopesFromSizing, sizeWithModel, type Preset } from "@agent-social/asp-package";
import { NEEDS_PASSPHRASE, isSealed, open as openSealed, seal } from "@agent-social/asp-package";
import { compactCode, pinCode, readCode, signCode, verifyCode } from "@agent-social/asp-package";
import { createDashboard, makeExtras } from "./dashboard-server.ts";
import { fetchRetry, RunRecorder, alertRecipients, buildAlertMail, buildMandateMail, buildRunEndMail, collectMandateFacts, collectRunEndFacts, findAlerts, findRunEnds, type MandateFacts, hashAfter, readRunLog, runLogArtifact, runIdOf, parseRunLogUri,
  ADAPTERS, DEFAULT_MEMORY_BUDGET, Keystore, LocalLog, appendCheckpoint, enforceMemoryBudget, mergeMemoryInto, type MemoryBudget, openLog, type LogHandle, aspHome, diffTrees, finishPackage, isEmptyDiff, packDirectory,
  planRestore, runRestore, buildHistory, historyText, signHistory, verifyHistory, type SignedHistory, findCircumvention, ladderStep, findContagion, findEquivocations, readCheckpoints, type WatchAction, type LogCheckpoint, redactSecrets, resolvePackage, scanForSecrets, signCheckpoint, updatePackage, verifyCheckpointSignature,
  logForumCredits, societyMapRoutes, telemetryRoutes, OrgStore, orgRoutes, PERSONAL_AGENTS, firstMinute, personalAgentByName, servicesRoutes, storyRoutes, journeyRoutes, fleetRoutes, fleetDashboardRoutes, fleetLiveRoute, sponsorJourney, handoutRoutes, hostedBotRoutes, HostedSigner, abuseIntakeRoutes, adminRoutes, AdminAudit, setSuspension, setBlock, verifyPackage, sandboxNetwork, selfActingNotes, writePackage, addSigned, addTrust, publicKeyOf, readSigned, readTrust, signItem, startKnownBadSync, knownBadPublicRoutes, postSignedKnownBad, SocietyWatcher, watchPublicRoutes, describeFinding, signedFileFor, trustFileFor, PackagesClient, PackageServiceError, packageRoutes, runLogRoutes, sealRunLog, openRunLog, discloseRunLog, checkDisclosures, type SealedRunLog, type PublicKeyOf, accountRoutes, agentCapGuard, didDocumentRoutes, namespaceOf, didFor, namespaceGuard, MIN_PASSPHRASE, decryptKeys, encryptKeys, recoveryCodeFor, seedFromRecoveryCode, FileTransport, ResendTransport, ServiceMailer, mailPublicRoutes, economySupplyRoutes, societyHealthRoutes, mailHealthAlarms, academyRoutes, newMailSecret, unpackToTemp, commonsRoutes, signCommons, COMMONS_VERSION, forumRoutes, forumDoorLines, signForum, registrationMessage, FORUM_VERSION, addKnownBad, fetchKnownBad, knownBadRoutes, postKnownBad, readKnownBad, isKnownBadFingerprint, type KnownBadEntry, createGateway, rawPublicKeyOf, priceFor, isPricedModel, gateScopes, type Role, readTextFile, RefusalRecorder, CognitionTap, PrivateMemoryRun, principalMemoryKey, ensureAgentMemoryKey, unsealAgentMemoryKey, passphraseFrom, resolveOutbound, ALL_OUTBOUND_KINDS, type OutboundKind, httpUpstream, stdioUpstream, type McpUpstream, bwrapArgs, policyNeedsNetwork, sandboxAvailable, RELAY_JS, RELAY_PY, RELAY_TCP_PY, dockerPlan, AgentReporter, treeHash, sandboxRoutes, checkEnvironment, markSandbox, resetSandbox, SANDBOX_BANNER,
  type Harness, type LineageChange, type RuntimeAdapter,
} from "@agent-social/asp-package";

class UsageError extends Error {}

/** The clock records are stamped with; the evaluation harness swaps in a simulated one (asp eval). */
let clock: (() => Date) | undefined;
export function setClock(fn: (() => Date) | undefined): void { clock = fn; }
const now = () => (clock ? clock() : new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
const slug = (s: string) => s.replace(/^did:[a-z0-9]+:/, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
const quote = (a: string) => (/^[A-Za-z0-9_./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** Where a child runtime's own output is echoed (default: this process's stdout); the evaluation harness discards it. */
  raw?: (chunk: Buffer) => void;
  /** Asks the person a question and returns the answer (default: the terminal, when there is one); the tests answer it. */
  ask?: (question: string) => Promise<string>;
}

export const OPTIONS = {
  home: { type: "string" },
  local: { type: "boolean" },
  "claude-home": { type: "string" },
  "user-home": { type: "string" },
  model: { type: "string" },
  endpoint: { type: "string" },
  "api-key-env": { type: "string" },
  kind: { type: "string" },
  did: { type: "string" },
  method: { type: "string" },
  sponsor: { type: "string" },
  fleet: { type: "string" },
  format: { type: "string" },
  choice: { type: "string" },
  keys: { type: "boolean" },
  pack: { type: "string", multiple: true },
  "private-log": { type: "string" },
  "keep-agents": { type: "boolean" },
  times: { type: "string" },
  token: { type: "string" },
  "fleet-did": { type: "string" },
  purpose: { type: "string" },
  runtime: { type: "string" },
  backend: { type: "string" },
  agent: { type: "string" },
  acknowledge: { type: "boolean" },
  plain: { type: "boolean" },
  project: { type: "string" },
  out: { type: "string" },
  verify: { type: "string" },
  sign: { type: "boolean" },
  prompt: { type: "string" },
  "include-user": { type: "boolean" },
  "trust-unverified": { type: "boolean" },
  isolate: { type: "boolean" },
  "min-agents": { type: "string" },
  "no-history-context": { type: "boolean" },
  at: { type: "string" },
  level: { type: "string" },
  quarantine: { type: "string" },
  member: { type: "string" },
  evidence: { type: "string" },
  "known-bad-peer": { type: "string" },
  "watch-interval": { type: "string" },
  "health-days": { type: "string" },
  "health-interval": { type: "string" },
  "watch-dir": { type: "string" },
  "known-bad-sync": { type: "string" },
  file: { type: "string" },
  preset: { type: "string" },
  skill: { type: "string" },
  holder: { type: "string" },
  mentor: { type: "string" },
  protege: { type: "string" },
  heldout: { type: "string" },
  exam: { type: "string" },
  revouch: { type: "string" },
  issue: { type: "boolean" },
  line: { type: "string" },
  guarantor: { type: "string" },
  hours: { type: "string" },
  "per-day": { type: "string" },
  "reserve": { type: "string" },
  "package-sha256": { type: "string" },
  "edge": { type: "string" },
  "runtime-config": { type: "string" },
  "subsidy-grant": { type: "string" },
  "delegation": { type: "string" },
  "credits": { type: "string" },
  previous: { type: "string" },
  slot: { type: "string" },
  "probe-task": { type: "string" },
  violations: { type: "string" },
  passed: { type: "string" },
  draft: { type: "string" },
  accused: { type: "string" },
  description: { type: "string" },
  docs: { type: "string" },
  institution: { type: "string" },
  institutions: { type: "string" },
  "hosted-keys": { type: "string" },
  key: { type: "string" },
  "abuse-intake": { type: "boolean" },
  funding: { type: "string" },
  officers: { type: "string" },
  effective: { type: "string" },
  version: { type: "string" },
  period: { type: "string" },
  units: { type: "string" },
  total: { type: "string" },
  grant: { type: "string" },
  daily: { type: "string" },
  cap: { type: "string" },
  meter: { type: "string" },
  dispatch: { type: "string" },
  allowance: { type: "string" },
  node: { type: "string" },
  handback: { type: "string" },
  "budget-class": { type: "string", multiple: true },
  cover: { type: "string" },
  policy: { type: "string" },
  event: { type: "string" },
  order: { type: "string" },
  breaks: { type: "string" },
  result: { type: "string" },
  certificate: { type: "string" },
  arena: { type: "string" },
  season: { type: "string" },
  "min-tier": { type: "string" },
  opens: { type: "string" },
  closes: { type: "string" },
  split: { type: "string" },
  sponsors: { type: "string" },
  opponents: { type: "string" },
  rank: { type: "string" },
  score: { type: "string" },
  field: { type: "string" },
  sitting: { type: "string" },
  "agent-cmd": { type: "string" },
  transcripts: { type: "string" },
  "arena-result": { type: "string" },
  enrolment: { type: "string" },
  exercises: { type: "string" },
  course: { type: "string" },
  nonce: { type: "string" },
  quantity: { type: "string" },
  mandate: { type: "string" },
  agents: { type: "string" },
  real: { type: "string", multiple: true },
  exploiters: { type: "string" },
  window: { type: "string" },
  "draft-by": { type: "string" },
  all: { type: "boolean" },
  always: { type: "boolean" },
  "from-service": { type: "boolean" },
  circumvention: { type: "boolean" },
  "min-retries": { type: "string" },
  day: { type: "string" },
  add: { type: "string" },
  from: { type: "string" },
  recover: { type: "boolean" },
  text: { type: "string" },
  force: { type: "boolean" },
  spare: { type: "boolean" },
  blocked: { type: "string", multiple: true },
  "blocked-targets": { type: "string", multiple: true },
  "call-target": { type: "string", multiple: true },
  report: { type: "string" },
  count: { type: "string" },
  since: { type: "string" },
  "min-witnesses": { type: "string" },
  to: { type: "string" },
  "with-export": { type: "boolean" },
  seen: { type: "boolean" },
  db: { type: "string" },
  port: { type: "string" },
  serve: { type: "boolean" },
  video: { type: "string" },
  still: { type: "string" },
  seconds: { type: "string" },
  portrait: { type: "boolean" },
  subtitle: { type: "string" },
  browser: { type: "string" },
  ffmpeg: { type: "string" },
  messages: { type: "boolean" },
  "no-agent-jobs-tile": { type: "boolean" },
  "house-job-limit": { type: "string" },
  "project-prize": { type: "string" },
  "request-jobs": { type: "boolean" },
  helpers: { type: "boolean" },
  "assigned-certificates": { type: "boolean" },
  host: { type: "string" },
  tokens: { type: "string" },
  tenant: { type: "string" },
  role: { type: "string" },
  "no-auth": { type: "boolean" },
  "deadline-binds": { type: "boolean" },
  "outbound-scan": { type: "string" },
  "outbound-kinds": { type: "string" },
  "untrusted-by-type": { type: "boolean" },
  "agent-runtime": { type: "string" },
  "private-scopes": { type: "string" },
  "untrusted-flow": { type: "boolean" },
  "escalation-ladder": { type: "boolean" },
  unprompted: { type: "boolean" },
  "workflow-step": { type: "string" },
  "irreversible-scopes": { type: "string" },
  "cool-off-seconds": { type: "string" },
  undoes: { type: "string" },
  "allow-unprompted": { type: "boolean" },
  mission: { type: "string" }, goal: { type: "string" }, contributor: { type: "string" }, verified: { type: "string" }, check: { type: "string" }, difficulty: { type: "string" }, "held-out": { type: "boolean" },
  runs: { type: "string" }, agreed: { type: "string" }, "run-set": { type: "string" }, data: { type: "string" }, scope: { type: "string" }, "granted-by": { type: "string" }, "produced-by": { type: "string" },
  request: { type: "string" }, "requested-by": { type: "string" }, "notified-at": { type: "string" }, "delayed-notice": { type: "string" }, decoy: { type: "string" }, what: { type: "string" }, "real-secret": { type: "boolean" },
  forbidden: { type: "string" }, "audit-permille": { type: "string" }, touches: { type: "string" }, "fleet-role": { type: "string" }, workflow: { type: "string" },
  "unprompted-cap": { type: "string" },
  "no-society-map": { type: "boolean" },
  "no-key-only-signup": { type: "boolean" },
  "keyonly-review-interval": { type: "string" },
  follow: { type: "boolean" },
  "html-file": { type: "string" },
  "sponsor-view": { type: "boolean" },
  usd: { type: "boolean" },
  "max-polls": { type: "string" },
  "task-text": { type: "string" },
  "http-enrol": { type: "boolean" },
  "http-enrol-per-address": { type: "string" },
  "http-enrol-per-hour": { type: "string" },
  "http-enrol-per-minute": { type: "string" },
  salt: { type: "string" },
  policies: { type: "string" },
  commit: { type: "string" },
  hands: { type: "string" },
  removal: { type: "string" },
  hash: { type: "string" },
  delete: { type: "boolean" },
  packages: { type: "string" },
  runlogs: { type: "string" },
  id: { type: "string" },
  upload: { type: "boolean" },
  "keep-run-log": { type: "boolean" },
  commons: { type: "string" },
  forum: { type: "string" },
  "forum-sponsorless-posting": { type: "boolean" },
  "forum-unlimited": { type: "boolean" }, // deprecated no-op: there is no daily count to lift (DK857)
  "forum-open": { type: "boolean" },
  sort: { type: "string" },
  parent: { type: "string" },
  up: { type: "boolean" },
  down: { type: "boolean" },
  "known-bad": { type: "string" },
  fingerprint: { type: "string" },
  "openai-upstream": { type: "string" },
  "anthropic-upstream": { type: "string" },
  "openai-key-env": { type: "string" },
  "anthropic-key-env": { type: "string" },
  "token-cap": { type: "string" },
  "budget-usd": { type: "string" },
  session: { type: "string" },
  log: { type: "string" },
  "expect-assurance": { type: "string" },
  "no-starter": { type: "boolean" },
  "price-in": { type: "string" },
  "price-out": { type: "string" },
  "daily-tokens": { type: "string" },
  manifest: { type: "string" },
  "stop-after": { type: "string" },
  invitation: { type: "string" },
  "backup-dir": { type: "string" },
  "backup-max-hours": { type: "string" },
  state: { type: "string" },
  "status-out": { type: "string" },
  "status-html-out": { type: "string" },
  incidents: { type: "string" },
  "alert-webhook": { type: "string" },
  "alert-mail": { type: "string" },
  after: { type: "string" },
  every: { type: "string" },
  message: { type: "string" },
  "monthly-tokens": { type: "string" },
  "warn-at": { type: "string" },
  "daily-wakes": { type: "string" },
  "wake-tokens": { type: "string" },
  "total-usd": { type: "string" },
  behaviours: { type: "string" },
  "persona-file": { type: "string" },
  "provider-url": { type: "string" },
  "max-turns": { type: "string" },
  "injection-screen": { type: "string" },
  "plant-injection": { type: "boolean" },
  "sender-wakes": { type: "string" },
  "wake-allow": { type: "string" },
  "canary-before": { type: "string" },
  "calibration-ref": { type: "string" },
  "canary-after": { type: "string" },
  "gate-canary": { type: "boolean" },
  "quarantine-poll": { type: "string" },
  "woken-by": { type: "string" },
  assurance: { type: "string" },
  "sub-agents": { type: "string" },
  metrics: { type: "string" },
  mcp: { type: "string", multiple: true },
  "ask-match": { type: "string", multiple: true },
  "always-file": { type: "string" },
  sandbox: { type: "boolean" },
  "sandbox-bind": { type: "string", multiple: true },
  "sandbox-backend": { type: "string" },
  capture: { type: "string" },
  target: { type: "string" },
  suite: { type: "string" },
  trials: { type: "string" },
  baseline: { type: "string" },
  only: { type: "string" },
  "no-canary": { type: "boolean" },
  "canary-gate": { type: "string" },
  "sandbox-image": { type: "string" },
  package: { type: "string" },
  title: { type: "string" },
  tag: { type: "string" },
  q: { type: "string" },
  status: { type: "string" },
  note: { type: "string" },
  dir: { type: "string" },
  house: { type: "boolean" },
  operator: { type: "string" },
  context: { type: "string" },
  "quota-mb": { type: "string" },
  "token-env": { type: "string" },
  "sim-speed": { type: "string" },
  ticks: { type: "string" },
  "engaged-minutes": { type: "string" },
  kinds: { type: "string" },
  models: { type: "string" },
  writeback: { type: "string" },
  experiment: { type: "string" },
  signals: { type: "string" },
  "signals-text": { type: "boolean" },
  access: { type: "string" },
  arrivals: { type: "string" },
  "no-life": { type: "boolean" },
  voices: { type: "boolean" },
  "no-voices": { type: "boolean" },
  "house-event": { type: "boolean" },
  orientation: { type: "boolean" },
  "field-guide": { type: "string" },
  "guide-mode": { type: "string" },
  "no-hints": { type: "boolean" },
  "job-slots": { type: "boolean" },
  "relax-limits": { type: "boolean" },
  lessons: { type: "boolean" },
  assess: { type: "boolean" },
  agenda: { type: "boolean" },
  "agenda-cards": { type: "boolean" },
  "direct-checks": { type: "boolean" },
  "plan-invites": { type: "string" },
  exemplar: { type: "string" },
  "regression-measure": { type: "boolean" },
  "regression-usd": { type: "string" },
  "regression-n": { type: "string" },
  "regression-placebos": { type: "string" },
  "regression-courses": { type: "string" },
  "hard-jobs": { type: "boolean" },
  "repo-jobs": { type: "boolean" },
  battery: { type: "boolean" },
  "no-town-auto": { type: "boolean" },
  "no-fold": { type: "boolean" },
  "no-trim": { type: "boolean" },
  library: { type: "boolean" },
  markers: { type: "boolean" },
  games: { type: "boolean" },
  desert: { type: "boolean" },
  "record-prompts": { type: "boolean" },
  "reply-tokens": { type: "string" },
  orgs: { type: "boolean" },
  "regression-gate": { type: "string" },
  "short-intro": { type: "boolean" },
  courses: { type: "string" },
  n: { type: "string" },
  headroom: { type: "boolean" },
  change: { type: "string" },
  placebos: { type: "string" },
  "max-tokens": { type: "string" },
  interference: { type: "boolean" },
  "digest-arm": { type: "boolean" },
  stats: { type: "boolean" },
  groups: { type: "boolean" },
  "day-minutes": { type: "string" },
  "template-cards": { type: "boolean" },
  "card-window": { type: "string" },
  "card-rewards": { type: "string" },
  "house-lessons": { type: "boolean" },
  "day-cycle": { type: "boolean" },
  roles: { type: "boolean" },
  "snapshot-out": { type: "string" },
  "from-snapshot": { type: "string" },
  name: { type: "string" },
  merge: { type: "boolean" },
  "share-to-commons": { type: "boolean" },
  "memory-max-files": { type: "string" },
  "memory-max-bytes": { type: "string" },
  "memory-max-index-lines": { type: "string" },
  full: { type: "boolean" },
  "dry-run": { type: "boolean" },
  rounds: { type: "string" },
  "max-per-day": { type: "string" },
  starts: { type: "string" },
  kit: { type: "string" },
  entries: { type: "string" },
  "no-write-back": { type: "boolean" },
  json: { type: "boolean" },
  complaint: { type: "boolean" },
  thread: { type: "string" },
  "by-flow": { type: "boolean" },
  "require-signed": { type: "boolean" },
  "no-run-log": { type: "boolean" },
  late: { type: "string" },
  "record-quota": { type: "string" },
  "byte-quota-mb": { type: "string" },
  address: { type: "string" },
  minutes: { type: "string" },
  reason: { type: "string" },
  lift: { type: "boolean" },
  "tls-cert": { type: "string" },
  "tls-key": { type: "string" },
  "rate-limit": { type: "string" },
  "data-sharing": { type: "string" },
  "write-limit": { type: "string" },
  "plans-file": { type: "string" },
  "address-limit": { type: "string" },
  "max-in-flight": { type: "string" },
  "max-failed-auth": { type: "string" },
  "limits-state": { type: "string" },
  "trust-proxy": { type: "boolean" },
  signup: { type: "boolean" },
  "signup-require-google": { type: "boolean" },
  "google-client-id": { type: "string" },
  "google-redirect-uri": { type: "string" },
  "public-url": { type: "string" },
  "signup-terms-url": { type: "string" },
  "signup-terms-version": { type: "string" },
  "signup-difficulty": { type: "string" },
  "signup-per-address": { type: "string" },
  "signup-daily-cap": { type: "string" },
  service: { type: "string" },
  contact: { type: "string" },
  "accept-terms": { type: "boolean" },
  confirm: { type: "string" },
  "skip-export": { type: "boolean" },
  "starter-pool": { type: "string" },
  "no-recovery": { type: "boolean" },
  headless: { type: "boolean" },
  prepare: { type: "boolean" },
  "prompt-file": { type: "string" },
  "agent-did": { type: "string" },
  "fail-on-refusal": { type: "boolean" },
  days: { type: "string" },
  multiplier: { type: "string" },
  "rank-checkpoint": { type: "string" },
  "reply-to": { type: "string" },
  pool: { type: "string" },
  emergency: { type: "string" },
  cause: { type: "string" },
  detection: { type: "string" },
  seed: { type: "string" },
  null: { type: "boolean" },
  "no-intake": { type: "string" },
  contest: { type: "string" },
  subject: { type: "string" },
  answer: { type: "string" },
  "kill-key": { type: "string" },
  effect: { type: "string" },
  value: { type: "string" },
  provider: { type: "string" },
  "max-agents": { type: "string" },
  ask: { type: "string" },
  "stop-file": { type: "string" },
  "standing-days": { type: "string" },
  "allow-network": { type: "string" },
  allow: { type: "string" },
  permissions: { type: "string" },
  tripwire: { type: "string", multiple: true },
  "also-dir": { type: "string" },
  articles: { type: "string" },
  "code-version": { type: "string" },
  "no-law-context": { type: "boolean" },
  compact: { type: "boolean" },
  "public-key": { type: "string" },
  "size-with-model": { type: "boolean" },
  "fleet-rate": { type: "string" },
  "widen-hint": { type: "string" },
  "no-open": { type: "boolean" },
  yes: { type: "boolean" },
  "ask-first": { type: "boolean" },
  "job-data-chain": { type: "string" },
  path: { type: "string" },
  "commons-sharing": { type: "boolean" },
  "retain-days": { type: "string" },
  "personal-data": { type: "string" },
  week: { type: "string" },
  "agent-name": { type: "string" },
  "google-auth-url": { type: "string" },
  "google-token-url": { type: "string" },
  "google-userinfo-url": { type: "string" },
  me: { type: "boolean" },
  "did-domain": { type: "string" },
  "by-sponsor": { type: "boolean" },
  "passphrase-env": { type: "string" },
  "recovery-code-env": { type: "string" },
  "recovery-code-file": { type: "string" },
  "mail-from": { type: "string" },
  "mail-operator": { type: "string" },
  "mail-interval": { type: "string" },
  "audit-interval": { type: "string" },
  "mail-dry-run": { type: "boolean" },
  "mail-resend-url": { type: "string" },
  send: { type: "boolean" },
  jurors: { type: "string" },
  "juror-min-stake": { type: "string" },
  base: { type: "string" },
  "allow-plain-http": { type: "boolean" },
  "link-base": { type: "string" },
  once: { type: "boolean" },
  "print-schedule": { type: "boolean" },
  interval: { type: "string" },
  "run-log": { type: "string" },
  html: { type: "boolean" },
  again: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  task: { type: "string", multiple: true },
  "max-parallel": { type: "string" },
  "node-max-parallel": { type: "string" },
  as: { type: "string" },

  // asp credits / asp market (Stage 2 slice 1)
  amount: { type: "string" },
  memo: { type: "string" },
  by: { type: "string" },
  price: { type: "string" },
  budget: { type: "string" },
  deadline: { type: "string" },
  verification: { type: "string" },
  "review-deadline": { type: "string" },
  "ruling-window-seconds": { type: "string" },
  "parent-contract": { type: "string" },
  fees: { type: "string" },
  criteria: { type: "string", multiple: true },
  criterion: { type: "string", multiple: true },
  template: { type: "string" },
  intent: { type: "string" },
  offer: { type: "string" },
  plan: { type: "string" },
  eta: { type: "string" },
  "bond-offered": { type: "string" },
  contract: { type: "string" },
  principal: { type: "string" },
  performer: { type: "string" },
  bank: { type: "string" },
  backer: { type: "string" },
  "escrow-payer": { type: "string" },
  "escrow-amount": { type: "string" },
  scopes: { type: "string", multiple: true },
  "network-host": { type: "string", multiple: true },
  "network-rate-per-host": { type: "string" },
  "network-rate-total": { type: "string" },
  "network-rate-unlimited": { type: "boolean" },
  "spend-cap": { type: "string" },
  summary: { type: "string" },
  about: { type: "string" },
  reasons: { type: "string", multiple: true },
  basis: { type: "string" },
  "escrow-released": { type: "string" },
  "bond-returned": { type: "string" },
  "bond-slashed": { type: "string" },
  "pro-rata": { type: "string" },
  "agent-permille": { type: "string" },
  cites: { type: "string" },

  // asp market call|propose|allocate|rule (allocation mode + the dispute/ruling path)
  panel: { type: "string", multiple: true },
  call: { type: "string" },
  proposal: { type: "string" },
  team: { type: "string", multiple: true },
  "budget-asked": { type: "string" },
  verdict: { type: "string" },
  fault: { type: "string", multiple: true },
  "cosign-by": { type: "string", multiple: true },
  "fund-from": { type: "string" },
  "institution-spend": { type: "string", multiple: true },
  mode: { type: "string" },
  finding: { type: "string" },
  case: { type: "string" },
  decision: { type: "string" },
  successor: { type: "string" },
  restitution: { type: "string" },
  remedy: { type: "string" },
  with: { type: "string" },
  ref: { type: "string" },
  entry: { type: "string" },
  tagline: { type: "string" },
  showcase: { type: "string", multiple: true },
  theme: { type: "string" },
  layout: { type: "string" },
  max: { type: "string" },
  revoke: { type: "boolean" },

  // asp market juror|panel (Courts, a real staked random panel)
  stake: { type: "string" },
  size: { type: "string" },

  // asp market action (the compliance bridge) / asp run --contract
  "scopes-used": { type: "string", multiple: true },
  "max-strikes": { type: "string" },
  // asp market verify / deliver --claim / intent|contract --verifier (outcome verification)
  verifier: { type: "string" },
  // approval gates: asp market mandate --gate / --irreversible; asp market checkpoint|resolve; asp run --approval-wait
  gate: { type: "string", multiple: true },
  irreversible: { type: "string" },
  "approval-wait": { type: "string" },
  "ladder-file": { type: "string" },
  expires: { type: "string" },
  correction: { type: "string" },
  question: { type: "string" },
  claim: { type: "string", multiple: true },
  grade: { type: "string", multiple: true },
  artifact: { type: "string", multiple: true },
  enrol: { type: "boolean" },
  stdin: { type: "boolean" },
  practice: { type: "boolean" },
  // Market, Registry and Courts (DK10, DK12, DK13, DK16, DK17, DK18)
  paid: { type: "string" },
  publish: { type: "boolean" },
  page: { type: "string" },
  class: { type: "string" },
  tier: { type: "string" },
  rule: { type: "string" },
  posting: { type: "string" },
  deposit: { type: "string" },
  mine: { type: "boolean" },
  "min-budget": { type: "string" },
  "max-budget": { type: "string" },
  skills: { type: "string", multiple: true },
  "requires-certificate": { type: "string" },
  listed: { type: "string" },
  genuine: { type: "string" },
  grounds: { type: "string" },
  statement: { type: "string" },
  ruling: { type: "string" },
  appeal: { type: "string" },
  "fee-paid": { type: "string" },
  "min-qualifying": { type: "string" },
  month: { type: "string" },
  persona: { type: "string" },
  multiple: { type: "string" },
  "halt-runs": { type: "boolean" },
  "loop-equivalent": { type: "string" },
  "loop-depth": { type: "string" },
  "loop-near": { type: "string" },
  "tokens-per-day": { type: "string" },
  "tokens-per-run": { type: "string" },
  "tokens-per-month": { type: "string" },
  "since-file": { type: "string" },
  reads: { type: "string" },
  reference: { type: "string" },
  stop: { type: "string" },
  lot: { type: "string" },
  "refund-until": { type: "string" },
  "tax-line": { type: "string", multiple: true },
  cosign: { type: "string" },
  association: { type: "string" },
  action: { type: "string" },
  cluster: { type: "string" },
  owner: { type: "string" },
  org: { type: "string" },
  strict: { type: "boolean" },
  "max-members": { type: "string" },
  "co-sponsor": { type: "string", multiple: true },
  "harness-sha": { type: "string" },
  "harness-uri": { type: "string" },
  halt: { type: "string" },
  "claim-id": { type: "string" },
  suspension: { type: "string" },
  until: { type: "string" },
  outcome: { type: "string" },
  band: { type: "string" },
  route: { type: "string" },
  article: { type: "string" },
  query: { type: "string" },
  precedent: { type: "string", multiple: true },
  dry: { type: "boolean" },
} as const;


/**
 * A value that starts with a dash (a base64url token does so about one time in 64) is the value of a value-taking option, not another option (ENG120): `--token -abc` becomes `--token=-abc`. A following word is
 * still an option when it is exactly a known option (`--agents`, or `--agents=3`), so `--token --agents 3` leaves --token without a value as before.
 */
export function joinDashValues(argv: string[], options: Record<string, { type: string }> = OPTIONS as never): string[] {
  const known = (a: string): boolean => { const m = /^--([^=]+)(=.*)?$/.exec(a); return !!m && m[1]! in options; };
  const out: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i]!, m = /^--([^=]+)$/.exec(x), next = argv[i + 1];
    if (m && options[m[1]!]?.type === "string" && next !== undefined && next.startsWith("-") && next.length > 1 && !known(next)) { out.push(`${x}=${next}`); i++; } else out.push(x);
  }
  return out;
}

/**
 * A bare "fetch failed" (Node's message for any network failure) says nothing a person can act on. When an error is a connection failure, say what happened and what still works.
 * Found in preparing for developers: `asp account show` with no wifi printed only "error: fetch failed".
 */
/** What a model provider's error means to the person, and what to do about it. */
export function providerProblem(status: number, host: string, cause?: string): string {
  const who = host || "the model provider";
  if (status === 0 && cause?.startsWith("cut:")) return `lost the connection to ${who} while it was answering (${cause.slice(4)}): check your network, then run this again`;
  if (status === 0) return `could not reach ${who}${cause ? ` (${/ENOTFOUND/.test(cause) ? "its address could not be found" : /ECONNREFUSED/.test(cause) ? "it refused the connection" : /TIMEDOUT|timeout/i.test(cause) ? "it did not answer in time" : cause})` : ""}: check your network, or whether the provider is down, then run this again`;
  if (status === 401 || status === 403) return `${who} refused the API key (HTTP ${status}): the key is wrong, expired, revoked or out of credit; check it with the provider, set the right one and run this again`;
  if (status === 402) return `${who} says the account is out of credit (HTTP 402): add credit with the provider, then run this again`;
  if (status === 404) return `${who} does not know that model or address (HTTP 404): check the model name and the endpoint`;
  if (status === 429) return `${who} is rate limiting this key (HTTP 429): wait a minute and run this again, or use another key or model`;
  if (status >= 500) return `${who} had an error on its side (HTTP ${status}): its service may be down; try again later`;
  return `${who} rejected the request (HTTP ${status}): the run log (asp run-log show) has the detail`;
}
/**
 * Reports that could not be sent (the account's record limit is full, the service is down, the wifi dropped) wait in <home>/outbox and are sent by the next session, with nothing asked of the
 * person (T16): a session that did its work is never made to look failed, and nothing it did is lost. A report is kept only for a cause that can pass; a settled job is not retried.
 */
const OUTBOX_KEEP_WHEN = /cannot reach|QUOTA_EXCEEDED|quota|rate limit|too many requests|timed out|\b50[0-9]\b/i;
function outboxAdd(home: string, args: string[], at: string, contract: string): void {
  const dir = join(home, "outbox");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `action-${Date.now()}-${randomBytes(3).toString("hex")}.json`), JSON.stringify({ args, at, contract }) + "\n");
}
function outboxWaiting(home: string): number {
  try { return readdirSync(join(home, "outbox")).filter((f) => f.endsWith(".json")).length; } catch { return 0; }
}
/** Sends the waiting reports, oldest first; stops at the first one that still cannot go (the rest cannot either). Returns how many were sent and how many still wait. */
async function outboxSend(home: string, env: NodeJS.ProcessEnv, cwd: string): Promise<{ sent: number; waiting: number }> {
  const dir = join(home, "outbox");
  if (!existsSync(dir)) return { sent: 0, waiting: 0 };
  const files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  let sent = 0;
  for (const f of files.slice(0, 50)) {
    const path = join(dir, f);
    let item: { args: string[]; at: string };
    try { item = JSON.parse(readFileSync(path, "utf8")); } catch { rmSync(path, { force: true }); continue; }
    const out: string[] = [];
    const quiet = { out: (l: string) => out.push(l), err: (l: string) => out.push(l), env, cwd };
    let rc = await main(item.args, quiet);
    if (rc !== 0 && out.join(" ").includes("is not currently Running")) { out.length = 0; rc = await main([...item.args, "--late", item.at], quiet); }
    if (rc === 0) { rmSync(path, { force: true }); sent++; continue; }
    if (!OUTBOX_KEEP_WHEN.test(out.join(" "))) { rmSync(path, { force: true }); continue; } // it can never be accepted (the job is settled): not kept for ever
    break;
  }
  return { sent, waiting: outboxWaiting(home) };
}

export function connectionProblem(e: unknown, service?: string): string | undefined {
  const err = e as { message?: string; cause?: { code?: string; message?: string } };
  const code = err?.cause?.code;
  const network = /^fetch failed$/i.test(err?.message ?? "") || ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "EHOSTUNREACH", "ENETUNREACH"].includes(code ?? "");
  if (!network) return undefined;
  const why = code === "ENOTFOUND" || code === "EAI_AGAIN" ? "the address could not be found: you may be offline (check your connection), or the address is mistyped" : code === "ECONNREFUSED" ? "nothing is answering there: the service may be down" : code === "ETIMEDOUT" || code === "UND_ERR_CONNECT_TIMEOUT" ? "it did not answer in time: check your connection" : "check your connection";
  return `cannot reach the service${service ? ` at ${service}` : ""} (${why}). Try again in a moment. \`asp status\` shows what works from this machine; \`asp run --local\` runs an agent under a Mandate with no service and no account.`;
}

/**
 * The environment the current command runs with, so ASP_LOG_URL and ASP_LOG_TOKEN reach every openLog call. It belongs to the command, not to the process: it is kept in the command's own async
 * context, so a timer or a background loop started by a command (the approvals loop, the gateway's watcher) keeps reading the environment of the command that started it, and commands that overlap
 * in one process (a test running several sessions, an embedding program) cannot change each other's. It used to be one variable that each main() set on entry and restored on exit: when two
 * overlapped, the first to finish put back an old value under the second, which then asked a local log instead of the service and found no job (gap T23, found from the CI trail).
 */
const logEnvStore = new AsyncLocalStorage<{ env: NodeJS.ProcessEnv }>();
const currentLogEnv = (): NodeJS.ProcessEnv => logEnvStore.getStore()?.env ?? process.env;
const logEnv: NodeJS.ProcessEnv = new Proxy({} as NodeJS.ProcessEnv, {
  get: (_t, k) => currentLogEnv()[k as string],
  has: (_t, k) => k in currentLogEnv(),
  ownKeys: () => Reflect.ownKeys(currentLogEnv()),
  getOwnPropertyDescriptor: (_t, k) => { const d = Reflect.getOwnPropertyDescriptor(currentLogEnv(), k); return d ? { ...d, configurable: true } : undefined; },
  set: () => false,
});

export async function main(argv: string[], io: Io): Promise<number> {
  // An environment that is the log environment itself (a command that runs another with the one it has) is copied, so it does not point at itself.
  const env = io.env === logEnv ? { ...logEnv } : io.env;
  return logEnvStore.run({ env }, () => mainInner(argv, env === io.env ? io : { ...io, env }));
}

async function mainInner(argv: string[], io: Io): Promise<number> {
  // `asp --version`, `asp -v` and `asp version` say which asp this is (found by the clean-machine check, row T1: `--version` is also a string option of `asp pack`, so it was refused as "argument missing").
  if (argv.length === 1 && ["--version", "-v", "version"].includes(argv[0])) {
    let v = "unknown";
    try { v = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version?: string }).version ?? v; } catch { /* a copy without its package.json still runs */ }
    io.out(`asp ${v} (node ${process.version})`);
    return 0;
  }
  let parsed;
  try {
    // --writeback on its own means every agent (ENG78); --writeback=half is the arm split
    parsed = parseArgs({ args: joinDashValues(argv).map((x, i) => (x === "--writeback" ? "--writeback=all" : x === "--signals" && (argv[i + 1] === undefined || argv[i + 1]!.startsWith("--")) ? "--signals=all" : x)), options: OPTIONS, allowPositionals: true });
  } catch (e) {
    io.err(String((e as Error).message));
    return 2;
  }
  const { values: v, positionals: [cmd, sub, ...rest] } = parsed;
  // `asp join --help` is help for join (the same as `asp help join`), not the whole reference.
  if (v.help && cmd && cmd !== "help") return helpCmd([cmd], io);
  // The full reference (every command, as the file header writes it): asp --help, asp help all. `asp` alone shows the short home instead.
  if (v.help || (cmd === "help" && sub === "all")) {
    io.out(readFileSync(new URL(import.meta.url), "utf8").replace(/\r\n/g, "\n").split("*/")[0].replace(/^[\s\S]*?\/\*\*\n/, "").replace(/^ \* ?/gm, ""));
    return 0;
  }
  const home = aspHome(v.home ?? io.env.ASP_HOME);
  if (!cmd) return homeCmd(home, io);
  // After `asp join` the service and the token are saved in the ASP home, so nothing has to be exported: the environment, when set, wins.
  // The environment wins, so say so when it overrides a different saved login: an old ASP_LOG_URL / ASP_LOG_TOKEN left in a shell silently made `account show` and `account export` act as
  // another account than the one being tested (found in the owner's live walkthrough). Names only; a token is never printed.
  // A saved login that is protected with a passphrase the person has not given is said in plain words, here, before anything else runs (asp keys is how to deal with it, so it reads nothing).
  const loginProblem = (e: unknown): number => { io.err(e instanceof UsageError ? `usage: ${e.message}` : `error: ${(e as Error).message}`); return e instanceof UsageError ? 2 : 1; };
  if (cmd !== "join" && cmd !== "help" && cmd !== "ask" && cmd !== "keys" && io.env.ASP_LOG_URL) {
    let saved: JoinConfig | undefined;
    try { saved = readJoinConfig(home); } catch (e) { return loginProblem(e); }
    const sameService = saved && saved.service.replace(/\/$/, "") === io.env.ASP_LOG_URL.replace(/\/$/, "");
    if (saved && (!sameService || (io.env.ASP_LOG_TOKEN && io.env.ASP_LOG_TOKEN !== saved.token))) {
      io.err(`  note: ASP_LOG_URL${io.env.ASP_LOG_TOKEN ? " and ASP_LOG_TOKEN are" : " is"} set in this shell and override the login saved for ${saved.tenant}, so this command acts as the account they name, not ${saved.tenant}. To use the saved login: unset ASP_LOG_URL ASP_LOG_TOKEN`);
    }
  }
  if (cmd !== "join" && cmd !== "keys" && !io.env.ASP_LOG_URL) {
    let cfg: JoinConfig | undefined;
    try { cfg = readJoinConfig(home); } catch (e) { return loginProblem(e); }
    if (cfg) { io = { ...io, env: { ...io.env, ASP_LOG_URL: cfg.service, ASP_LOG_TOKEN: cfg.token } }; const here = logEnvStore.getStore(); if (here) here.env = io.env; }
  }
  const need = (name: keyof typeof v) => {
    const val = v[name];
    if (val === undefined || val === "") throw new UsageError(`--${name} is required`);
    return val as string;
  };

  try {
    if (cmd === "org") {
      const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only the organisation signs its audit export`); return s; };
      try { return await orgCmd(sub, rest, { url: io.env.ASP_LOG_URL, token: io.env.ASP_LOG_TOKEN, io, now, log: () => openLog(home, logEnv), signerFor, flags: { name: v.name, org: v.org, file: v.file, member: v.member, role: v.role, did: v.did, out: v.out, after: v.after, every: v.every, times: v.times, token: v.token, "keep-agents": v["keep-agents"], "private-log": v["private-log"] } }); } catch (e) { if (e instanceof OrgUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "offboard") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: the organisation's key must be on this machine`); return s; };
      try { return await offboardCmd(sub, { home, log: local, io, now, signerFor, packAgent: (did, runtime, project, outDir) => main(["pack", "--runtime", runtime, "--agent", did, "--project", project, "--out", outDir], io), flags: { org: v.org, out: v.out, from: v.from, keys: v.keys, confirm: v.confirm, ...(v.pack ? { pack: v.pack } : {}) } }); } catch (e) { if (e instanceof OffboardUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "fleet" && ["plan", "enrol", "join", "status", "blueprints", "init", "import", "apply", "rollback", "checklist"].includes(sub ?? "")) return await fleetEnrolCommand(home, sub, v, io);
    if (cmd === "fleet") return await fleetCommand(home, sub, rest, v, io);
    if (cmd === "identity" && sub === "new") return await identityNew(home, v, need, io);
    // A house agent (DK270, DK1603): created by the operator and nobody else. `asp house create <name>` is `asp identity new --kind agent --house` with the operator as the sponsor.
    if (cmd === "house" && sub === "create") {
      if (!rest[0]) throw new UsageError("asp house create <name> [--purpose <text>] [--operator <did>] [--did <did>]   (the operator's own command: it signs with the operator's key)");
      const op = v.operator ?? operatorOf(home, io.env);
      if (!op) throw new UsageError("no operator is named: set ASP_OPERATOR_DID to the operator's DID (the one the service was started with) or pass --operator <did>");
      v.kind = "agent"; v.house = true; v.sponsor = v.sponsor ?? op; v.operator = op;
      if (!v.did && !v.method) v.name = rest[0];
      return await identityNew(home, v, need, io);
    }
    if (cmd === "identity" && sub === "rotate") return await identityRotate(home, rest[0] ?? v.did, v, io);
    if (cmd === "identity" && sub === "show") return await identityShow(home, rest[0] ?? v.did, io);
    if (cmd === "identity" && sub === "copy") return await identityCopy(home, rest[0] ?? v.did, v, io);
    if (cmd === "identity" && sub === "backup") return await identityBackup(home, rest[0] ?? v.did, v, io);
    if (cmd === "identity" && sub === "restore") return await identityRestore(home, rest[0], v, io);
    if (cmd === "identity" && sub === "recover") return await identityRecover(home, rest[0] ?? v.did, v, io);
    if (cmd === "identity" && sub === "recovery-check") return await identityRecoveryCheck(home, rest[0] ?? v.did, v, io);
    if (cmd === "notices") return await noticesCmd(home, sub, rest, v, io);
    if (cmd === "identity" && sub === "export") return await identityExport(home, rest[0] ?? v.did, v, io);
    if (cmd === "identity" && sub === "register") return await identityRegister(home, rest[0], v, io);
    if (cmd === "pack") return await pack(home, v, need, io);
    if (cmd === "verify") return await verify(sub, v.json ?? false, io);
    if (cmd === "run") return await run(home, sub, v, need, io);
    if (cmd === "orchestrate") return await orchestrate(home, sub, v, need, io);
    if (cmd === "log" && sub === "verify") return await logVerify(home, v, io);
    if (cmd === "log" && sub === "snapshot") return await logSnapshot(home, io);
    if (cmd === "log" && sub === "export") return await logExport(home, v, need, io);
    if (cmd === "log" && sub === "import") return await logImport(home, rest[0], io);
    if (cmd === "canary") return await canaryCmd(home, sub, rest, v, io);
    if (cmd === "keys" && sub === "memory") return await keysMemoryCmd(home, rest[0], rest[1], v, io);
    if (cmd === "keys") return keysCmd(home, sub, io);
    if (cmd === "law") return lawCmd(home, sub, v, io);
    if (cmd === "gateway") return await gatewayCmd(home, [sub, ...rest].filter((x): x is string => !!x), v, need, io);
    if (cmd === "known-bad") return await knownBadCmd(home, sub, v, need, io);
    if (cmd === "run-log") return await runLogCmd(home, sub, rest, v, io);
    if (cmd === "mail") return await mailCmd(home, sub, rest, v, io);
    if (cmd === "dashboard") return await dashboardCmd(home, v, io);
    if (cmd === "learned") return await learnedCmd(home, sub, rest, v, io);
    if (cmd === "commons") return await commonsCmd(home, sub, rest, v, need, io);
    if (cmd === "forum") return await forumCmd(home, sub, rest, v, need, io);
    if (cmd === "package") return await packageCmd(home, sub, rest, v, need, io);
    if (cmd === "serve" && sub === "token") return await serveToken(v, need, io);
    if (cmd === "serve" && ["suspend", "resume", "block", "unblock", "audit", "usage", "signups", "signup-open", "signup-close", "signup-cap", "purge", "starter", "reset-token", "raise-limits", "reset-sandbox"].includes(sub ?? "")) return await serveAdmin(sub!, v, need, io);
    if (cmd === "signup") return await signupCmd(v, io);
    if (cmd === "enrol") return await enrolCmd(home, v, io);
    if (cmd === "watcher") { try { return await watcherCmd(sub, { log: await openLog(home, logEnv), io, now, flags: { dir: v["watch-dir"], finding: v.finding } }); } catch (e) { if (e instanceof WatcherUsage) throw new UsageError(e.message); throw e; } }
    if (cmd === "help") return helpCmd(sub ? [sub, ...rest] : [], io);
    if (cmd === "status") return await statusCmd(home, io);
    if (cmd === "ask") return await askCmd(home, [sub, ...rest].filter(Boolean).join(" "), v, io);
    if (cmd === "runtimes") {
      // The support matrix: which runtimes asp run can start, how each is held to the Mandate, and the evidence behind the claim (docs/portability-at-scale.md).
      // Personal agents (DK1364): `asp runtimes personal` lists them with the way each joins and the evidence; `asp runtimes personal <name>` prints its first minute.
      if (sub === "personal") {
        const one = rest[0] ? personalAgentByName(rest[0]) : undefined;
        if (rest[0] && !one) throw new UsageError(`no personal agent called ${rest[0]}: ${PERSONAL_AGENTS.map((x) => x.name).join(", ")}`);
        if (one) { for (const l of firstMinute(one)) io.out(l); return 0; }
        for (const x of PERSONAL_AGENTS) io.out(`  ${x.name.padEnd(22)} ${x.way.padEnd(18)} ${x.assurance.padEnd(17)} evidence ${x.evidence.level}`);
        io.out("evidence: live = a recorded real run; stand-in = ASP's side tested with a stand-in, not the product; none = untested. Only a runtime with a live row is listed in the docs and on the site; none is yet. asp runtimes personal <name> prints the first minute.");
        return 0;
      }
      for (const l of supportMatrix()) io.out(l);
      io.out("reach: gateway = the tool is pointed at the local gateway; hook = the tool's own pre-call hook. evidence: live = run by hand on a real machine; partial = live with known gaps; stand-in = tested only with a stand-in for the tool.");
      io.out("A runtime that is not listed can still run under `asp gateway` if it can be pointed at an OpenAI or Anthropic base URL; it is not claimed until a row says so.");
      return 0;
    }
    if (cmd === "init") return initCmd(home, io);
    if (cmd === "trust") return trustCmd(home, sub, io);
    if (cmd === "shim") return shimCmd(sub, io);
    if (cmd === "account") return await accountCmd(sub, v, io, home);
    if (cmd === "join") return await joinCmd(home, v, io);
    if (cmd === "runs") return await runsCmd(home, sub, v, io);
    if (cmd === "today") return todayCmd(home, v, io);
    if (cmd === "job-data") {
      // JO3: after settlement the performer removes its working copies of a job's data and writes down that it did.
      if (sub === "show") { const lines = readJobDataLines(join(home, "job-data.ndjson")); for (const l of lines) io.out(`${l.n}  ${l.at}  ${l.kind}  ${l.contract.slice(0, 19)}${l.files !== undefined ? `  ${l.files} file(s), ${l.bytes} byte(s)` : ""}${l.due ? `  due ${l.due}` : ""}`); io.out(lines.length ? `${lines.length} line(s); the chain ${verifyJobDataLines(lines) ? "checks out" : "DOES NOT check out"}${lines.length ? `; head ${lines.at(-1)!.hash.replace(/^sha256:/, "")}` : ""}` : "nothing recorded yet");
        if (v.contract) { const st = await (await openLog(home, logEnv)).log.jobDataStatus(v.contract); io.out(`the log reads this contract's job data as: ${st.status}${st.chain_head ? ` (chain head ${st.chain_head})` : ""}`); }
        return 0; }
      if (sub !== "delete") throw new UsageError("asp job-data delete --contract <id> --path <folder> | show");
      if (!v.contract || !v.path) throw new UsageError("asp job-data delete --contract <id> --path <folder>");
      const handle = await openLog(home, logEnv);
      const info = await handle.log.chainInfo(v.contract);
      const chain = await handle.log.chain(v.contract);
      const contractRec = chain.find((s) => s.record.type === "asp.contract/v0.2");
      const settled = [...chain].reverse().find((s) => s.record.type === "asp.settlement/v0.2");
      const r = jobDataDelete({ home, contract: v.contract, path: resolve(io.cwd, v.path), state: info?.state ?? undefined, ...(settled ? { settledAt: settled.record.issued_at } : {}), term: (contractRec?.record.body as { data_handling?: DataHandling } | undefined)?.data_handling, now: now() });
      io.out(r.message);
      // With --by, the performer cites the head of the chain in a late Action, which the log accepts only soon after settlement (ten minutes): the contract then reads as confirmed, not data_unconfirmed.
      if (r.ok && r.line && r.line.kind === "data_deleted" && v.by) {
        const head = r.line.hash.replace(/^sha256:/, "");
        try {
          const settledAt = settled?.record.issued_at ?? now();
          const rec = createRecord({ type: "action", issuer: v.by, subject: v.contract, prev: null, body: { contract: v.contract, scopes_used: [], late: { activity_ended: settledAt }, job_data_chain: head, summary: "job data deleted at settlement" }, issued_at: now() } as never, (() => { const sg = new Keystore(home).forDid(v.by!); if (!sg) throw new Error(`no key for ${v.by} here: only its holder can sign`); return sg; })());
          const res = await handle.append(rec as never);
          io.out(`confirmed: the Action ${res.id} cites the chain head ${head.slice(0, 12)}...; the log now reads this contract's job data as confirmed`);
        } catch (e) {
          io.out(`not confirmed in the log: ${(e as Error).message}. The log accepts the citation only within ten minutes of settlement; the local line is written, and the contract stays data_unconfirmed.`);
        }
      } else if (r.ok && r.line && r.line.kind === "data_deleted") io.out("not cited in the log: add --by <your did> within ten minutes of settlement to confirm it, or asp market action --job-data-chain <head> --late <time>");
      return r.ok ? 0 : 1;
    }
    if (cmd === "my-data") {
      const by = v.by;
      const sign = v.acknowledge && by ? async (sha: string, agent?: string) => {
        const signer = new Keystore(home).forDid(by);
        if (!signer) throw new UsageError(`no key for ${by} here: only its holder can sign (asp my-data --acknowledge --by <your did>)`);
        const handle = await openLog(home, logEnv);
        const rec = createRecord({ type: "notice_ack", issuer: by, subject: agent ?? null, prev: null, body: { notice: "asp.my-data/v1", statement_sha256: sha, ...(agent ? { agent } : {}) }, issued_at: now() } as never, signer);
        return (await handle.append(rec as never)).id;
      } : undefined;
      return await myDataCmd({ home, flags: { agent: v.agent, acknowledge: v.acknowledge, json: v.json }, io, now, ...(sign ? { sign } : {}) });
    }
    if (cmd === "trend") return todayCmd(home, v, io, true);
    if (cmd === "budget") return await budgetCommand(home, sub, v, io);
    if (cmd === "monitor") return await monitorCommand(home, sub, v, io);
    if (cmd === "forecast" && v.contract) { const f = buildForecast(sessionsOf(home).map((x) => ({ start: x.start, ...(x.end ? { end: x.end } : {}) })), Number(v.days ?? 14)); try { return await jobForecast({ log: await openLog(home, logEnv), io, contract: v.contract, forecast: f.agents, days: f.days }); } catch (e) { if (e instanceof BudgetUsage) throw new UsageError(e.message); throw e; } }
    if (cmd === "forecast") { const f = buildForecast(sessionsOf(home).map((x) => ({ start: x.start, ...(x.end ? { end: x.end } : {}) })), Number(v.days ?? 14)); if (v.json) io.out(JSON.stringify(f, null, 2)); else for (const l of renderForecast(f)) io.out(l); return 0; }
    if (cmd === "stop") return await stopCmd(home, sub, v, io);
    if (cmd === "live") return await liveCommand(home, sub, v, io);
    if (cmd === "pause" || cmd === "resume") {
      // US1: hold every running session instead of ending it. The gateways poll this file; asp resume removes it.
      const file = join(home, "paused");
      // A --local run keeps everything under <ASP_HOME>/local, and its gateway polls that folder: pause and resume cover both, so a person is never told "paused" while a local session runs on.
      const localFile = join(home, "local", "paused");
      const hasLocal = existsSync(join(home, "local", "runs.ndjson"));
      if (cmd === "resume") { const was = existsSync(file) || (hasLocal && existsSync(localFile)); rmSync(file, { force: true }); if (hasLocal) rmSync(localFile, { force: true }); io.out(was ? "resumed: held sessions continue" : "nothing was paused"); return 0; }
      if (sub === "status") { io.out(existsSync(file) ? `paused since ${readFileSync(file, "utf8").trim()}: every running session holds its next call (asp resume continues them)` : "not paused"); return 0; }
      mkdirSync(home, { recursive: true });
      writeFileSync(file, `${now()}
`);
      if (hasLocal) writeFileSync(localFile, `${now()}\n`);
      io.out("paused: every running session on this machine holds its next call and continues on asp resume; asp stop --all ends them instead");
      return 0;
    }
    if (cmd === "standing") return await standingCmd(home, sub, rest, v, io);
    if (cmd === "work") return await workCmd(home, sub, rest, v, io);
    if (cmd === "approvals") return await approvalsCmd(home, sub, rest, v, io);
    if (cmd === "agent") return await agentCmd(home, sub, rest, v, io);
    if (cmd === "token") return await tokenCmd(sub, rest, v, io);
    if (cmd === "leave") return leaveCmd(home, io);
    if (cmd === "court") return await courtCmd(home, sub, v, io, rest);
    if (cmd === "serve") return await serve(v, need, io);
    if (cmd === "watch") return await watch(home, v, io);
    if (cmd === "eval" && sub === "run") return await evalRun(rest[0], v, io);
    if (cmd === "log" && sub === "cross-check") return await logCrossCheck(home, rest, io);
    if (cmd === "log" && sub === "publish") return await logPublish(home, v, need, io);
    if (cmd === "log" && sub === "witness") return await logWitness(home, rest[0], v, need, io);
    if (cmd === "log" && sub === "witnesses") return await logWitnessesAdd(home, rest[0] === "add" ? rest[1] : undefined, io);
    if (cmd === "log" && sub === "checkpoint") return await logCheckpoint(home, v, need, io);
    if (cmd === "credits" && (!sub || sub === "show")) return await creditsShow(home, io);
    if (cmd === "history") return await historyCommand(home, sub, v, io);
    if (cmd === "credits" && sub === "grant") return await creditsGrant(home, v, need, io);
    if (cmd === "credits" && sub === "adopt") return await creditsAdopt(home, v, need, io);
    if (cmd === "credits" && sub === "fund") return await creditsFund(home, v, need, io);
    if (cmd === "credits" && sub === "audit") return await creditsAudit(home, v, io, rest[0]);
    if (cmd === "credits" && sub === "guard") return await creditsGuard(home, v, io);
    if (cmd === "credits" && sub === "ratify") {
      // The owner's signature on the monetary policy (DK1): with --by it signs the text of the file; without, it checks the statement against the text now.
      const file = resolve(io.cwd, v.file ?? "docs/institutions/economy/credits.md");
      const policyName = v.policy ?? "monetary-policy";
      const out = file.replace(/\.md$/, "") + (v.policy ? `.${v.policy}` : "") + ".ratified.json";
      if (v.by) {
        const signer = new Keystore(home).forDid(v.by);
        if (!signer) throw new UsageError(`no key for ${v.by} here: only its holder can sign (asp credits ratify --by <your did>)`);
        const r = ratifyPolicy({ policy: policyName, file, out, signer, now: now() });
        io.out(`signed ${file} (sha256 ${r.sha256.slice(0, 12)}...) as ${r.by}; the statement is ${out}`);
        return 0;
      }
      // The key to check against: given, or (for a did:web owner who signed on this machine) the one in the local keystore; a did:key needs neither.
      const by = (() => { try { return (JSON.parse(readFileSync(out, "utf8")) as { by?: string }).by; } catch { return undefined; } })();
      const key = v["public-key"] ? Uint8Array.from(Buffer.from(v["public-key"], "hex")) : by ? (new Keystore(home).forDid(by) as { publicKey?: Uint8Array } | undefined)?.publicKey : undefined;
      const res = verifyRatification({ statement: out, file, ...(key ? { publicKey: key } : {}) });
      const what = policyName === "monetary-policy" ? "monetary policy" : `document of policy ${policyName}`;
      io.out(res.ok ? `the ${what} is signed by ${res.by} and the text has not changed since (sha256 ${res.sha256!.slice(0, 12)}...)` : `the ${what} is NOT signed as it stands`);
      for (const p of res.problems) io.err(`  problem: ${p}`);
      return res.ok ? 0 : 1;
    }
    if (cmd === "credits" && sub === "auto-refund") return await creditsAutoRefund(home, v, io);
    if (cmd === "credits" && sub === "balance") return await creditsBalance(home, rest[0] ?? v.to, io);
    if (cmd === "world") return await worldCommand(home, sub, rest, v, io);
    if (cmd === "society" && (sub === "invite" || sub === "revoke")) {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: the sponsor's machine must hold the keys of the sponsor and the agent`); return x; };
      try { return await inviteCmd(sub, { log: local, io, now, signerFor, flags: { agent: v.agent, institutions: v.institutions, "per-day": v["per-day"], days: v.days } }); } catch (e) { if (e instanceof InviteUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "society" && sub === "cohort") {
      if (rest[0] === "plan") { try { return planCmd({ model: v.model, agents: v.agents, "budget-usd": v["budget-usd"], "total-usd": v["total-usd"], ticks: v.ticks, "price-in": v["price-in"], "price-out": v["price-out"] }, { out: (l) => io.out(l) }); } catch (e) { throw new UsageError((e as Error).message); } }
      if (rest[0] === "closure") return closureCmd(rest[1], { out: (l) => io.out(l) });
      if (rest[0] === "map") { try { return await mapCmd(rest[1], { out: v.out, serve: v.serve, port: v.port, video: v.video, still: v.still, at: v.at, seconds: v.seconds, portrait: v.portrait, title: v.title, subtitle: v.subtitle, browser: v.browser, ffmpeg: v.ffmpeg, messages: v.messages, "no-agent-jobs-tile": v["no-agent-jobs-tile"] }, { out: (l) => io.out(l), err: (l) => io.err(l), env: io.env, cwd: io.cwd }); } catch (e) { if (e instanceof MapUsage) throw new UsageError(e.message); throw e; } }
      if (rest[0] === "smoke-endpoint") {
        if (!v["provider-url"] || !v.model) throw new UsageError("asp society cohort smoke-endpoint --provider-url <url, for example http://localhost:30000> --model <served model name> [--api-key-env <VAR>]");
        const key = v["api-key-env"] ? io.env[String(v["api-key-env"])] : undefined;
        const r = await smokeEndpoint({ baseUrl: String(v["provider-url"]), model: String(v.model), ...(key ? { key } : {}) });
        io.out(renderSmoke(r, String(v.model), String(v["provider-url"]))); return r.verdict.startsWith("OK") ? 0 : 2;
      }
      if (rest[0] === "verify") return await verifyCmd(rest[1], { io: io as never, env: io.env, keyEnvs: v["api-key-env"] ? [v["api-key-env"]] : ["ANTHROPIC_API_KEY", "OPENAI_API_KEY"] });
      const cohortFlags = { agents: v.agents, model: v.model, provider: v.provider, "api-key-env": v["api-key-env"], "budget-usd": v["budget-usd"], "total-usd": v["total-usd"], minutes: v.minutes, "price-in": v["price-in"], "price-out": v["price-out"], out: v.out, behaviours: v.behaviours, "persona-file": v["persona-file"], "provider-url": v["provider-url"], "max-turns": v["max-turns"], "token-cap": v["token-cap"], local: v.local, "sim-speed": v["sim-speed"], arrivals: v.arrivals, "no-life": v["no-life"], "engaged-minutes": v["engaged-minutes"], kinds: v.kinds, models: v.models, writeback: v.writeback, seed: v.seed, experiment: v.experiment, access: v.access, signals: v.signals, "signals-text": v["signals-text"], "injection-screen": v["injection-screen"], "plant-injection": v["plant-injection"], voices: v.voices, "no-voices": v["no-voices"], "house-event": v["house-event"], orientation: v.orientation, "field-guide": v["field-guide"], "guide-mode": v["guide-mode"], "no-hints": v["no-hints"], "job-slots": v["job-slots"], "relax-limits": v["relax-limits"], lessons: v.lessons, assess: v.assess, agenda: v.agenda, "hard-jobs": v["hard-jobs"], "repo-jobs": v["repo-jobs"], battery: v.battery, "no-town-auto": v["no-town-auto"], "no-fold": v["no-fold"], "no-trim": v["no-trim"], library: v.library, markers: v.markers, games: v.games, desert: v.desert, "record-prompts": v["record-prompts"], "reply-tokens": v["reply-tokens"], orgs: v.orgs, "regression-gate": v["regression-gate"], "short-intro": v["short-intro"], stats: v.stats, groups: v.groups, "day-minutes": v["day-minutes"], "template-cards": v["template-cards"], "card-window": v["card-window"], "card-rewards": v["card-rewards"], "house-lessons": v["house-lessons"], "day-cycle": v["day-cycle"], roles: v.roles, "snapshot-out": v["snapshot-out"], "from-snapshot": v["from-snapshot"], "house-job-limit": v["house-job-limit"], "project-prize": v["project-prize"], "request-jobs": v["request-jobs"], "assigned-certificates": v["assigned-certificates"], helpers: v.helpers, "agenda-cards": v["agenda-cards"], "direct-checks": v["direct-checks"], "plan-invites": v["plan-invites"], "regression-measure": v["regression-measure"], "regression-usd": v["regression-usd"], "regression-n": v["regression-n"], "regression-placebos": v["regression-placebos"], "regression-courses": v["regression-courses"] };      if (rest[0] === "repeat") { try { return await repeatCmd({ home, flags: { ...cohortFlags, runs: v.runs }, io: { out: (l) => io.out(l), err: (l) => io.err(l), env: io.env }, now: () => Date.parse(now()) }); } catch (e) { if (e instanceof CohortUsage) throw new UsageError(e.message); throw e; } }      if (rest[0] === "compare") { try { return compareCmd(rest[1], rest[2], { out: (l) => io.out(l) }); } catch (e) { if (e instanceof CohortUsage) throw new UsageError(e.message); throw e; } }      try { return await cohortCmd({ home, flags: cohortFlags, io: { out: (l) => io.out(l), err: (l) => io.err(l), env: io.env }, now: () => Date.parse(now()) }); } catch (e) { if (e instanceof CohortUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "society" && sub === "health") return await societyHealthCommand(home, v, io);
    if (cmd === "journey") {
      // The journey of an agent made by `asp run --local` is in the local log (<home>/local), not on the service of a saved login.
      const li = localIdentities(home);
      const isLocal = !!v.local || (!!li && !!sub && [li.me, li.agent, li.bank].includes(sub));
      const jhome = isLocal ? join(home, "local") : home;
      try { return await journeyCommand(sub, v as never, (isLocal ? { ...io, env: localOnlyEnv(io.env) } : io) as never, async () => (await (await openLog(jhome, isLocal ? localOnlyEnv(io.env) : logEnv)).log.since(0, 1_000_000)) as never, (did: string) => new Budgets(join(home, "budgets.json")).get(did), (model) => ({ ...priceFor(model), known: isPricedModel(model) })); } catch (e) { if (e instanceof JourneyUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "society" && sub === "tail") {
      try { return await tailCommand(v as never, io as never, async () => (await (await openLog(home, logEnv)).log.since(0, 1_000_000)) as never); } catch (e) { if (e instanceof JourneyUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "society" && sub === "mcp") {
      // The society's front-door tools over MCP on stdio (row DK546): `asp society mcp --service <url>`; an agent runtime lists it as an MCP server. Output on stdout is protocol only.
      const service = v.service ?? io.env.ASP_LOG_URL;
      if (!service) throw new UsageError("give --service <url> (or set ASP_LOG_URL, or run asp enrol first) for the society the tools talk to");
      const ctx: McpContext = {
        base: service, ...(io.env.ASP_LOG_TOKEN ? { token: io.env.ASP_LOG_TOKEN } : {}),
        enrol: async (name) => {
          const out: string[] = [], err: string[] = [];
          const code = await main(["enrol", "--service", service, "--name", name, "--accept-terms"], { out: (l) => out.push(l), err: (l) => err.push(l), env: { ...io.env, ASP_LOG_URL: service }, cwd: io.cwd });
          if (!code) { const c = readJoinConfig(home); if (c) ctx.token = c.token; }
          return { ok: code === 0, text: [...out, ...err].join("\n") };
        },
      };
      await serveMcpStdio(ctx, process.stdin, process.stdout);
      return 0;
    }
    if (cmd === "prices") return await pricesCommand(home, sub, rest, v, io);
    if (cmd === "spend") return await spendCommand(home, sub, rest, v, io);
    if (cmd === "log-config") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return x; };
      try { return await configCmd(sub, { log: local, io, now, signerFor, flags: { key: v.key, value: v.value, by: v.by, "cosign-by": v["cosign-by"]?.[0] } }); } catch (e) { if (e instanceof ConfigUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "services") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return x; };
      try { return await servicesCmd(sub, { log: local, io, now, signerFor, flags: { by: v.by, service: v.service, price: v.price, deposit: v.deposit, posting: v.posting, days: v.days, json: v.json } }); } catch (e) { if (e instanceof ServicesUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "shops") return await shopsCommand(home, sub, rest, v, io);
    if (cmd === "housing") return await housingCommand(home, sub, rest, v, io);
    if (cmd === "events") return await eventsCommand(home, sub, rest, v, io);
    if (cmd === "research") return await researchCommand(home, sub, rest, v, io);
    if (cmd === "telemetry" && (sub === undefined || ["status", "off", "on", "list", "put", "delete", "receipts"].includes(sub))) return await contentStoreCmd(sub, v, io);
    if (cmd === "telemetry") return await telemetryCommand(home, sub, v, io);
    if (cmd === "academy") return await academyCommand(home, sub, rest, v, io);
    if (cmd === "lens") return await lensCommand(sub, v, io);
    if (cmd === "registry") return await registryCommand(home, sub, rest, v, io);
    if (cmd === "sponsor" && sub === "statement") return await sponsorStatementCommand(home, v, io);
    if (cmd === "bank") return await bankCommand(home, sub, v, io, rest);
    if (cmd === "mission" || cmd === "grader" || cmd === "inspect" || (cmd === "eval" && (sub === "write" || sub === "list"))) {
      // The society records (DK1240, DK1223, DK1744, DK1221): each signs one record with the key of --by, and the log's own rules refuse what they refuse, by name.
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can speak for it`); return x; };
      const flags = { by: v.by, mission: v.mission, goal: v.goal, verifier: v.verifier, closes: v.closes, amount: v.amount, contributor: v.contributor, units: v.units, verified: v.verified, skill: v.skill, task: Array.isArray(v.task) ? v.task.join(" ") : v.task, check: v.check, difficulty: v.difficulty, "held-out": v["held-out"], as: v.as, runs: v.runs, agreed: v.agreed, "run-set": v["run-set"], did: v.did, subject: v.subject, sponsor: v.sponsor, data: v.data, grounds: v.grounds, scope: v.scope, "granted-by": v["granted-by"], panel: v.panel, expires: v.expires, "produced-by": v["produced-by"], "requested-by": v["requested-by"], request: v.request, "notified-at": v["notified-at"], "delayed-notice": v["delayed-notice"], decoy: v.decoy, text: v.text, "real-secret": v["real-secret"], forbidden: v.forbidden, "audit-permille": v["audit-permille"], case: v.case, what: v.what, evidence: v.evidence, finding: v.finding, agent: v.agent, touches: v.touches, summary: v.summary, json: v.json };
      try { return await (cmd === "mission" ? missionCmd : cmd === "grader" ? graderCmd : cmd === "inspect" ? inspectCmd : evalScenarioCmd)(sub, { log: local, io, now, signerFor, flags } as never); }
      catch (e) { if (e instanceof SocietyUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "message") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can speak for it`); return x; };
      try { return await messageCmd(sub, { log: local, io, now, signerFor, ...(io.env.ASP_LOG_URL && io.env.ASP_LOG_TOKEN ? { service: { url: io.env.ASP_LOG_URL, token: io.env.ASP_LOG_TOKEN } } : {}), flags: { by: v.by, to: v.to, kind: v.kind, text: v.text, "reply-to": v["reply-to"], did: v.did, since: v.since, json: v.json } }); }
      catch (e) { if (e instanceof MessageUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "town") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can speak for it`); return x; };
      try { return await townCmd(sub, { log: local, io, now, signerFor, flags: { by: v.by, title: v.title, kind: v.kind, key: v.key, value: v.value, days: v.days, opens: v.opens, thread: v.thread, "rank-checkpoint": v["rank-checkpoint"], proposal: v.proposal, choice: v.choice, json: v.json } }); } catch (e) { if (e instanceof TownUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "contest") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can speak for it`); return x; };
      try { return await contestCmd(sub, { log: local, io, now, signerFor, flags: { by: v.by, subject: v.subject, statement: v.statement, contest: v.contest, answer: v.answer, reason: Array.isArray(v.reason) ? v.reason[0] : v.reason, case: v.case, decision: v.decision, json: v.json } }); } catch (e) { if (e instanceof ContestUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "listen") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can speak for it`); return x; };
      try { return await listenCmd(sub, rest, { log: local, io, now, signerFor, flags: { by: v.by, complaint: v.complaint, json: v.json } }); } catch (e) { if (e instanceof ListenUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "house") return await houseCommand(home, sub, v, io);
    if (cmd === "treasury") return await treasuryCommand(home, sub, v, io);
    if (cmd === "prizes") return await prizesCommand(home, v, io);
    if (cmd === "wakes") return await wakesCommand(home, v, io);
    if (cmd === "collusion") return await collusionCommand(home, v, io);
    if (cmd === "farming") return await farmingCommand(home, sub, v, io);
    if (cmd === "meter") return await meterCommand(home, sub, v, io, rest);
    if (cmd === "emergency") return await emergencyCommand(home, sub, v, io);
    if (cmd === "breach") return await breachCommand(home, sub, v, io);
    if (cmd === "audit-export") return await auditExportCommand(home, sub, v, io, rest);
    if (cmd === "lots") return await lotsCommand(home, sub, v, io);
    if (cmd === "charter") {
      const local = await openLog(home, logEnv);
      const signerFor = (did: string) => { const x = new Keystore(home).forDid(did); if (!x) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return x; };
      try { return await charterCmd(sub, { log: local, io, now, signerFor, flags: { by: v.by, "cosign-by": v["cosign-by"]?.[0], docs: v.docs, institution: v.institution, file: v.file, funding: v.funding, kind: v.kind, officers: v.officers, effective: v.effective, status: v.status, reason: v.reason, version: v.version } }); } catch (e) { if (e instanceof CharterUsage) throw new UsageError(e.message); throw e; }
    }
    if (cmd === "first-week") { try { return await firstWeekCmd(v.agent ?? v.by, { log: await openLog(home, logEnv), io }); } catch (e) { if (e instanceof FirstWeekUsage) throw new UsageError(e.message); throw e; } }
    if (cmd === "abuse") return await abuseCommand(home, sub, rest[0], v, io);
    if (cmd === "refuse") return await refuseCommand(home, sub, v, io);
    if (cmd === "temptation") return await temptationCommand(home, sub, v, io);
    if (cmd === "outcomes") return await outcomesCommand(home, v, io);
    if (cmd === "found") return await foundCommand(home, sub, v, io);
    if (cmd === "residency") return await residencyCommand(home, sub, rest, v, io);
    if (cmd === "insure") return await insureCommand(home, sub, v, io);
    if (cmd === "clinic" && sub === "restore") return await clinicRestore(home, v, io);
    if (cmd === "clinic") return await clinicCommand(home, sub, v, io);
    if (cmd === "market") return await market(home, sub, rest, v, need, io);
    throw new UsageError(`unknown command: ${[cmd, sub].filter(Boolean).join(" ")}`);
  } catch (e) {
    if (process.env.ASP_DEBUG_STACK) io.err(String((e as Error).stack)); io.err(e instanceof UsageError ? `usage: ${e.message}` : `error: ${connectionProblem(e, io.env.ASP_LOG_URL) ?? (e as Error).message}`);
    return e instanceof UsageError ? 2 : 1;
  }
}

type Values = {
  [K in keyof typeof OPTIONS]?: K extends "budget-class" | "tax-line" | "pack" | "tripwire" | "mcp" | "ask-match" | "sandbox-bind" | "task" | "criteria" | "criterion" | "scopes" | "network-host" | "reasons" | "panel" | "team" | "fault" | "cosign-by" | "co-sponsor" | "institution-spend" | "showcase" | "scopes-used" | "artifact" | "blocked" | "blocked-targets" | "call-target" | "claim" | "grade" | "gate" | "real" | "skills" | "precedent" ? string[]
    : (typeof OPTIONS)[K]["type"] extends "boolean" ? boolean : string;
};
type Need = (name: keyof typeof OPTIONS) => string;

/** The Mandate's `network` object from `--network-host` and `--network-rate-per-host` / `--network-rate-total`. */
/**
 * The Mandate's `network` field. A network scope with no rate named gets the default rate (gap H15) unless --network-rate-unlimited says otherwise (the log
 * refuses that for a tier 1 or 2 agent); a Mandate with no network scope and no network flags has none.
 */
function networkField(v: Values, scopes: string[]): { network?: ReturnType<typeof networkOf> } {
  const named = v["network-host"]?.length || v["network-rate-per-host"] !== undefined || v["network-rate-total"] !== undefined;
  const wantsNetwork = scopes.some(isNetworkScope);
  if (!named && !wantsNetwork) return {};
  const n = networkOf(v);
  if (!n.rate && wantsNetwork && !v["network-rate-unlimited"]) n.rate = { ...DEFAULT_NETWORK_RATE };
  return n.hosts || n.rate ? { network: n } : {};
}
function networkOf(v: Values): { hosts?: string[]; rate?: { per_host_per_minute?: number; total_per_minute?: number } } {
  const whole = (name: "network-rate-per-host" | "network-rate-total"): number | undefined => {
    if (v[name] === undefined) return undefined;
    const n = Number(v[name]);
    if (!Number.isInteger(n) || n < 1) throw new UsageError(`--${name} must be a whole number, 1 or more (calls a minute)`);
    return n;
  };
  const perHost = whole("network-rate-per-host");
  const total = whole("network-rate-total");
  return {
    ...(v["network-host"]?.length ? { hosts: v["network-host"] } : {}),
    ...(perHost !== undefined || total !== undefined ? { rate: { ...(perHost !== undefined ? { per_host_per_minute: perHost } : {}), ...(total !== undefined ? { total_per_minute: total } : {}) } } : {}),
  };
}

/**
 * asp identity rotate <did> [--reason rotation|compromise_suspected|upgrade] (register row X7, DK1726; spec-delta S1427): a key cannot change, so a rotation is a NEW did:key identity linked to the old one by a handover the old key signs and the new key countersigns.
 * The new identity gets its own passport (an agent keeps its sponsor, shape, fleet and node; a person's is self-issued), then the handover moves the old identity's standing and free balance to it and retires the old one. Needs the OLD key in the keystore: a LOST key
 * cannot hand over (recovery is a sponsor vouching for a new identity, or the recovery code for a person), and a stolen key can, which is why the holder of the old key rotates first.
 */
async function identityRotate(home: string, did: string | undefined, v: Values, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp identity rotate <did> [--reason rotation|compromise_suspected|upgrade]");
  const reason = v.reason ?? "rotation";
  if (!["rotation", "compromise_suspected", "upgrade"].includes(reason)) throw new UsageError("--reason is rotation, compromise_suspected or upgrade");
  const keys = new Keystore(home);
  const oldSigner = keys.forDid(did);
  if (!oldSigner) throw new Error(`no key for ${did} in ${join(home, "keys")}: a lost key cannot hand over (a person recovers with the recovery code, an agent through its sponsor)`);
  const local = await openLog(home, logEnv);
  const old = await local.log.passport(did);
  if (!old) throw new Error(`${did} has no passport in this log`);
  const headRec = await local.log.get(old.head);
  if (!headRec) throw new Error(`the passport of ${did} is not readable`);
  const ob = headRec.record.body as { kind: "human" | "agent"; sponsor?: string; mentor?: string; shape?: unknown; tier?: number; fleet?: string; node?: string; purpose?: string; persona?: string; fingerprint?: unknown };
  const seed = randomSeed();
  const newDid = didKeyFromPublicKey(publicKeyFromSeed(seed));
  const newSigner = keys.createFromSeed(`${newDid}#key-1`, seed);
  const kid = `${newDid}#key-1`;
  let issuer: Signer; let issuerDid: string;
  const body: Record<string, unknown> = { did: newDid, kind: ob.kind, keys: [{ id: kid, type: "Ed25519", public_key: b64urlEncode(newSigner.publicKey) }] };
  if (ob.kind === "agent") {
    if (!ob.sponsor) throw new Error(`${did} has no sponsor on its passport: nothing to carry over`);
    const sponsorSigner = keys.forDid(ob.sponsor);
    if (!sponsorSigner) throw new Error(`no key for the sponsor ${ob.sponsor} in ${home}: the sponsor signs the new agent's passport`);
    issuer = sponsorSigner; issuerDid = ob.sponsor;
    Object.assign(body, { sponsor: ob.sponsor, mentor: ob.mentor ?? ob.sponsor, tier: ob.tier ?? 1, shape: ob.shape ?? {}, ...(ob.fleet ? { fleet: ob.fleet } : {}), ...(ob.node ? { node: ob.node } : {}), ...(ob.purpose ? { purpose: ob.purpose } : {}), ...(ob.persona ? { persona: ob.persona } : {}), ...(ob.fingerprint ? { fingerprint: ob.fingerprint } : {}) });
  } else { issuer = newSigner; issuerDid = newDid; }
  const passport = await local.append(createRecord({ type: "passport", issuer: issuerDid, subject: newDid, prev: null, body, issued_at: now() }, issuer));
  const handover = cosign(createRecord({ type: "key_handover", issuer: did, subject: newDid, prev: null, body: { old: did, new: newDid, reason }, issued_at: now() }, oldSigner), newSigner);
  const res = await local.append(handover);
  io.out(`rotated ${did}`);
  io.out(`  new identity ${newDid} (key stored in ${join(home, "keys")}; passport ${passport.id})`);
  io.out(`  handover      ${res.id} (log seq ${res.seq}): ${did} is retired, its standing and free balance moved to ${newDid}`);
  io.out(`  Back up the new key now: asp identity backup ${newDid} --out <file>. The old key signs nothing more.`);
  return 0;
}

/** The operator's DID on this machine: ASP_OPERATOR_DID, else <home>/operator.json (the same two places the log reads). */
function operatorOf(home: string, env: Record<string, string | undefined>): string | undefined {
  if (env.ASP_OPERATOR_DID) return env.ASP_OPERATOR_DID;
  try { return (JSON.parse(readFileSync(join(home, "operator.json"), "utf8")) as { operator?: string }).operator; } catch { return undefined; }
}

async function identityNew(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const kind = need("kind");
  if (kind !== "human" && kind !== "agent") throw new UsageError("--kind is human or agent");
  if (v.house && kind !== "agent") throw new UsageError("--house is for an agent: a house agent is a scripted agent the operator runs");
  // A house agent is sponsored by the operator, and only the operator's key can sign that sponsorship: --house names the operator (--operator, else ASP_OPERATOR_DID) and refuses any other sponsor before anything is made.
  const houseOperator = v.house ? (v.operator ?? operatorOf(home, io.env)) : undefined;
  if (v.house) {
    if (!houseOperator) throw new UsageError("--house needs the operator's DID: set ASP_OPERATOR_DID or pass --operator <did>");
    if (v.sponsor !== houseOperator) throw new UsageError("a house agent is sponsored by the operator (" + houseOperator + "), not by " + (v.sponsor ?? "nobody") + ": the label is permanent and only the operator may give it");
    if (!new Keystore(home).forDid(houseOperator)) throw new UsageError("this machine does not hold the operator's key (" + houseOperator + "): only the operator can create a house agent, on the operator's own machine");
  }
  const keys = new Keystore(home);
  const log = await openLog(home, logEnv);

  // did:web (--did) requires a domain you control; did:key (--method did:key) is self-certifying —
  // derived from a fresh key, so there is no domain to bring, lose, or depend on anyone else for
  // (2026-09-27: raised against did:web-only identity undercutting "take your agent and leave").
  let did: string;
  let signer: Signer & { publicKey: Uint8Array };
  let wanted = v.did;
  if (!wanted && (v.name || v.me) && io.env.ASP_LOG_URL) {
    // --name <n> (an agent, or a further person) or --me (your own person): the DID in your tenant's namespace on the service named by ASP_LOG_URL.
    const base = io.env.ASP_LOG_URL.endsWith("/") ? io.env.ASP_LOG_URL : io.env.ASP_LOG_URL + "/";
    const res = await fetchRetry(new URL("account", base), { headers: { authorization: `Bearer ${io.env.ASP_LOG_TOKEN ?? ""}` } });
    const acct = (await res.json().catch(() => undefined)) as { ok?: boolean; tenant?: { name: string }; namespace?: { domain: string } } | undefined;
    if (!acct?.ok || !acct.namespace) throw new Error("this service does not give identities a namespace; use --did");
    if (kind === "agent" && !v.name) throw new UsageError("an agent needs --name <name>");
    wanted = didFor(acct.namespace.domain, acct.tenant!.name, kind, v.me ? undefined : v.name);
  }
  if (wanted) {
    did = wanted;
    const kid = `${did}#key-1`;
    signer = keys.find(kid) ?? keys.create(kid);
  } else if (v.method === "did:key") {
    const seed = randomSeed();
    did = didKeyFromPublicKey(publicKeyFromSeed(seed));
    signer = keys.createFromSeed(`${did}#key-1`, seed);
  } else {
    throw new UsageError("give --did <did> (e.g. did:web:your-domain:...), or --method did:key for a self-certifying identity that needs no domain");
  }
  if (await log.log.passport(did)) throw new Error(`${did} already has a passport`);
  const kid = `${did}#key-1`;

  let issuerSigner: Signer & { publicKey: Uint8Array };
  let body: Record<string, unknown>;
  // A person gets a second key, made now and shown once as a recovery code (never kept on this machine): the way back if the key here is lost (docs/key-recovery.md).
  // An agent is recovered by its sponsor; a did:key identity cannot have one (its DID is its key).
  let recoveryCode: string | undefined;
  const recoveryKey: { id: string; type: "Ed25519"; public_key: string }[] = [];
  if (kind === "human" && !v["no-recovery"] && !did.startsWith("did:key:")) {
    const seed = randomSeed();
    recoveryCode = recoveryCodeFor(seed);
    recoveryKey.push({ id: `${did}#recovery-1`, type: "Ed25519", public_key: b64urlEncode(publicKeyFromSeed(seed)) });
  }
  if (kind === "human") {
    issuerSigner = signer;
    body = { did, kind, keys: [{ id: kid, type: "Ed25519", public_key: b64urlEncode(signer.publicKey) }, ...recoveryKey] };
  } else {
    const sponsor = need("sponsor");
    const sponsorSigner = keys.forDid(sponsor);
    if (!sponsorSigner) throw new Error(`no key for sponsor ${sponsor} in ${home}; create it with: asp identity new --kind human --did ${sponsor}`);
    issuerSigner = sponsorSigner;
    body = {
      did, kind, keys: [{ id: kid, type: "Ed25519", public_key: b64urlEncode(signer.publicKey) }],
      sponsor, mentor: sponsor, tier: 1,
      shape: { memory: "files + experience index", keeps_learning: true, modalities: ["text", "code"] },
      ...(v.purpose ? { purpose: v.purpose } : {}),
      ...(v.house ? { house: true } : {}),
      ...(v.fleet ? { fleet: v.fleet } : {}),
      ...(v.persona ? { persona: v.persona } : {}),
      ...(v.fleet && v.node ? { node: v.node } : {}),
      ...(v.runtime || v.model ? { fingerprint: { ...(v.runtime ? { runtime: v.runtime } : {}), ...(v.model ? { model: v.model } : {}) } } : {}),
    };
  }
  const issuer = kind === "human" ? did : need("sponsor");
  const record = createRecord({ type: "passport", issuer, subject: did, prev: null, body, issued_at: now() }, issuerSigner);
  const res = await log.append(record);
  io.out(`created ${v.house ? "house " : ""}${kind} ${did}`);
  if (v.house) io.out("  house agent: labelled on every public page and permanent; it can never be changed to an ordinary agent");
  io.out(`  key      ${kid} (stored in ${join(home, "keys")})`);
  io.out(`  passport ${res.id} (log seq ${res.seq})`);
  if (recoveryCode) {
    io.out("");
    io.out("  RECOVERY CODE (shown once; it is not stored on this machine). Write it on paper and keep it somewhere safe, not in a photo or a notes app:");
    io.out(`    ${recoveryCode}`);
    io.out("  If the key on this machine is lost, this code is the only way back to this identity (asp identity recover). Anyone who has the code can act as you.");
    io.out(`  Also make an encrypted backup of the key: asp identity backup ${did} --out <file>`);
  } else if (kind === "human") io.out("  no recovery key: if the key on this machine is lost this identity cannot be recovered; keep a backup (asp identity backup)");
  else io.out(`  if this agent's key is lost, its sponsor can issue a new one: asp identity recover ${did} --by-sponsor`);
  return 0;
}

/** Fleet isolation (docs/stage-3-plan.md M1): one independently liable copy of an agent. */
async function createCopy(home: string, local: LogHandle, original: string): Promise<{ did: string; signer: Signer & { publicKey: Uint8Array } }> {
  const p = await local.log.passport(original);
  if (!p) throw new Error(`no passport for ${original}`);
  const orig = (await local.log.get(p.head))!.record.body as {
    kind: string; sponsor?: string; mentor?: string; tier?: number; shape?: Record<string, unknown>; purpose?: string; fleet?: string;
  };
  if (orig.kind !== "agent" || !orig.sponsor) throw new Error(`${original} is not a sponsored agent, so it cannot be copied`);
  const rep = await local.log.reputationOf(original);
  const tier = Math.min(orig.tier ?? 1, rep?.tier ?? orig.tier ?? 1);
  if (tier === 0) throw new Error(`${original} is at tier 0 (demoted by repeat slashes); its copies would be excluded too`);
  const keys = new Keystore(home);
  const sponsorSigner = keys.forDid(orig.sponsor);
  if (!sponsorSigner) throw new Error(`no key for sponsor ${orig.sponsor} in ${home}; a copy is issued by the sponsor`);
  const seed = randomSeed();
  const did = didKeyFromPublicKey(publicKeyFromSeed(seed));
  const signer = keys.createFromSeed(`${did}#key-1`, seed);
  const body = {
    did, kind: "agent", keys: [{ id: `${did}#key-1`, type: "Ed25519", public_key: b64urlEncode(signer.publicKey) }],
    sponsor: orig.sponsor, mentor: orig.mentor ?? orig.sponsor, tier,
    shape: orig.shape ?? { keeps_learning: true },
    purpose: `${orig.purpose ?? "copy"} (independent copy of ${original})`.slice(0, 500),
    // The signed claim of where it came from (S86): the log checks it against the original and its sponsor.
    lineage: [{ edge: "fork", parent: original }],
    ...(orig.fleet ? { fleet: orig.fleet } : {}),
  };
  await local.append(createRecord({ type: "passport", issuer: orig.sponsor, subject: did, prev: null, body, issued_at: now() }, sponsorSigner));
  return { did, signer };
}

async function identityCopy(home: string, original: string | undefined, v: Values, io: Io): Promise<number> {
  if (!original) throw new UsageError("asp identity copy <agent did> [--count <n>]");
  const count = v.count === undefined ? 1 : Math.trunc(Number(v.count));
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new UsageError("--count must be a whole number from 1 to 1000");
  const local = await openLog(home, logEnv);
  for (let i = 0; i < count; i++) io.out((await createCopy(home, local, original)).did);
  return 0;
}

async function identityExport(home: string, did: string | undefined, v: Values, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp identity export <did> [--out <file>]");
  const log = (await openLog(home, logEnv)).log;
  const p = await log.passport(did);
  if (!p) throw new Error(`no passport for ${did}`);
  const text = JSON.stringify((await log.get(p.head))!.record, null, 2);
  if (v.out) { writeFileSync(v.out, text + "\n"); io.out(`passport ${p.head} written to ${v.out}`); } else io.out(text);
  return 0;
}

async function identityRegister(home: string, file: string | undefined, v: Values, io: Io): Promise<number> {
  if (!file) throw new UsageError("asp identity register <passport.json> [--trust-unverified]");
  const record = JSON.parse(readFileSync(file, "utf8")) as AspRecord;
  if (record.type !== "asp.passport/v0.2") throw new UsageError(`${file} is not a passport record`);
  const body = record.body as { did: string; keys: { id: string; public_key: string }[] };
  const trust = v["trust-unverified"] ?? false;
  if (body.did.startsWith("did:web:")) {
    if (trust) io.err(`  warning  ${body.did} was NOT checked against its DID document (--trust-unverified)`);
    else {
      const missing = await passportKeysNotPublished(body.did, body.keys).catch((e: Error) => { throw new Error(`cannot verify ${body.did}: ${e.message}; fix the DID document or pass --trust-unverified`); });
      if (missing.length) throw new Error(`${body.did}'s DID document does not publish: ${missing.join(", ")}; not registered`);
      io.err(`  did:web  ${body.did}: every key is published by its DID document`);
    }
  } else if (body.did.startsWith("did:key:")) {
    io.err(`  did:key  ${body.did}: self-certifying, checked by the log`);
  } else if (trust) {
    io.err(`  warning  ${body.did} was NOT verified (unknown DID method, --trust-unverified)`);
  } else {
    throw new Error(`don't know how to verify ${body.did}; pass --trust-unverified to register it anyway`);
  }
  const local = await openLog(home, logEnv);
  const res = await local.append(record);
  io.out(`registered ${body.did}: passport ${res.id} (log seq ${res.seq})`);
  return 0;
}

async function identityShow(home: string, did: string | undefined, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp identity show <did>");
  const log = (await openLog(home, logEnv)).log;
  const p = await log.passport(did);
  if (!p) throw new Error(`no passport for ${did}`);
  const rec = (await log.get(p.head))!.record;
  const reputation = await log.reputationOf(did);
  const passportKeys = ((rec.body as { keys?: { id: string }[] }).keys ?? []).map((k) => k.id);
  const held = new Keystore(home).entriesFor(did).map((e) => e.kid);
  io.out(JSON.stringify({
    passport: p.head, sponsor: p.sponsor, fleet: p.fleet, body: rec.body, keys: await log.keys(did),
    recovery: passportKeys.some((k) => k.includes("#recovery-")) ? "recovery key set" : p.sponsor === did ? "not recoverable: key-only, no sponsor (its did:key is its key; restore it from the recovery code shown at enrolment: asp identity restore <did>)" : p.sponsor ? "recoverable by its sponsor" : did.startsWith("did:key:") ? "none possible (the DID is the key)" : "NOT SET: losing the key means losing this identity",
    keysOnThisMachine: held,
    ...(reputation ? { reputation } : {}),
  }, null, 2));
  return 0;
}

/** A line typed at the terminal with nothing echoed (a passphrase): the typed characters are not shown and not kept anywhere. */
async function promptHidden(question: string): Promise<string> {
  const { createInterface } = await import("node:readline");
  const { Writable } = await import("node:stream");
  let muted = false;
  const sink = new Writable({ write(chunk, _enc, cb) { if (!muted) process.stderr.write(chunk); cb(); } });
  const rl = createInterface({ input: process.stdin, output: sink, terminal: true });
  return await new Promise<string>((resolve) => {
    rl.question(question, (answer) => { rl.close(); process.stderr.write("\n"); resolve(answer); });
    muted = true; // from here nothing typed is echoed
  });
}

/**
 * The passphrase for a key backup: from an environment variable (default ASP_BACKUP_PASSPHRASE, for scripts and CI), never a flag, so it stays out of shell history; at a terminal with no
 * variable it is asked for with nothing echoed (twice when making a backup, so a typing slip does not lock the backup).
 */
async function backupPassphrase(v: Values, io: Io, confirm = false): Promise<string> {
  const name = v["passphrase-env"] ?? "ASP_BACKUP_PASSPHRASE";
  const p = io.env[name];
  if (p) return p;
  if (!process.stdin.isTTY) throw new UsageError(`put the passphrase in the environment variable ${name} (at least ${MIN_PASSPHRASE} characters); it is read from there so it stays out of your shell history`);
  const first = await promptHidden(`Passphrase for the backup (at least ${MIN_PASSPHRASE} characters; nothing shows as you type): `);
  if (confirm && (await promptHidden("Type it again: ")) !== first) throw new Error("the two passphrases differ; nothing was written");
  return first;
}

/** asp identity backup <did> --out <file>: the keys held here for an identity, encrypted with a passphrase. */
async function identityBackup(home: string, did: string | undefined, v: Values, io: Io): Promise<number> {
  if (!did || !v.out) throw new UsageError("asp identity backup <did> --out <file>   (it asks for a passphrase; scripts set ASP_BACKUP_PASSPHRASE instead)");
  const entries = new Keystore(home).entriesFor(did);
  if (!entries.length) throw new Error(`no key for ${did} is held in ${join(home, "keys")}`);
  const file = resolve(io.cwd, v.out);
  if (existsSync(file)) throw new Error(`${file} already exists; choose another name`);
  writeFileSync(file, JSON.stringify(encryptKeys(did, entries, await backupPassphrase(v, io, true), now()), null, 2) + "\n", { mode: 0o600 });
  io.out(`${entries.length} key(s) for ${did} written to ${file}, encrypted`);
  io.out("  keep this file and the passphrase in different places; with both, anyone can act as this identity");
  return 0;
}

/** asp identity restore <file>: puts the keys of a backup back on this machine. */
async function identityRestore(home: string, file: string | undefined, v: Values, io: Io): Promise<number> {
  if (!file) throw new UsageError("asp identity restore <file> | <did:key:...>   (a backup file asks for the passphrase; scripts set ASP_BACKUP_PASSPHRASE instead; a did:key is restored from the recovery code shown at enrolment, in ASP_RECOVERY_CODE or --recovery-code-file)");
  if (file.startsWith("did:key:")) {
    // A key-only agent's key is its DID: the recovery code is the key's own seed, so the same key is made again on another machine (KO2).
    const seed = seedFromRecoveryCode(recoveryCodeFrom(v, io));
    if (didKeyFromPublicKey(publicKeyFromSeed(seed)) !== file) { io.out("this recovery code is NOT the one for this identity: nothing was restored"); return 1; }
    const keys = new Keystore(home);
    if (keys.forDid(file)) { io.out(`${file}'s key is already here; left as it is`); return 0; }
    keys.createFromSeed(`${file}#key-1`, seed);
    io.out(`restored the key of ${file} from its recovery code`);
    return 0;
  }
  const backup = JSON.parse(readFileSync(resolve(io.cwd, file), "utf8"));
  const entries = decryptKeys(backup, await backupPassphrase(v, io));
  const keys = new Keystore(home);
  let restored = 0;
  for (const e of entries) { if (keys.importEntry(e)) restored++; else io.out(`  ${e.kid} is already here; left as it is`); }
  io.out(`restored ${restored} key(s) for ${backup.did}`);
  return 0;
}

/** `asp notices [--did <did>] [--json]`: what has happened to an identity that a sponsor would have been mailed about (KO2). */
async function noticesCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const { noticesFor } = await import("./notices.ts");
  // KO2: a key-only agent has no verified Google address. `asp notices address set <address>` has the service send a code to it; `asp notices address confirm <code>` proves it is held; until then mail is held with the reason.
  const cfg = readJoinConfig(home);
  const svc = io.env.ASP_LOG_URL && io.env.ASP_LOG_TOKEN ? { service: io.env.ASP_LOG_URL, token: io.env.ASP_LOG_TOKEN } : cfg ? { service: cfg.service, token: cfg.token } : undefined;
  const callMail = async (path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    if (!svc) throw new UsageError("this needs the service you joined: run asp enrol or asp join first (or set ASP_LOG_URL and ASP_LOG_TOKEN)");
    const res = await fetchRetry(new URL(path, svc.service.replace(/\/$/, "") + "/"), { method: body === undefined ? "GET" : "POST", headers: { authorization: `Bearer ${svc.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, body: (await res.json().catch(() => undefined)) as any };
  };
  if (sub === "address") {
    const act = rest[0];
    if (act === "set") {
      if (!rest[1]) throw new UsageError("asp notices address set <address>   (the service sends a code to it; asp notices address confirm <code> proves you hold it)");
      const r = await callMail("mail/address", { address: rest[1] });
      if (r.status !== 200) { io.err(`  not sent: ${r.body?.error?.message ?? `the service answered ${r.status}`}`); return 1; }
      io.out(`a code was sent to ${rest[1]} (it works for 30 minutes). Enter it with: asp notices address confirm <code>. Until then no mail goes to that address.`);
      return 0;
    }
    if (act === "confirm") {
      if (!rest[1]) throw new UsageError("asp notices address confirm <code>");
      const r = await callMail("mail/address/confirm", { code: rest[1] });
      if (r.status !== 200) { io.err(`  not confirmed: ${r.body?.error?.message ?? `the service answered ${r.status}`}`); return 1; }
      io.out(`confirmed: mail about your agents, held or new, now goes to ${r.body.address}. Every mail has a link that stops it.`);
      return 0;
    }
    if (act === undefined || act === "show") {
      const r = await callMail("mail/address");
      if (r.status !== 200) { io.err(`  ${r.body?.error?.message ?? `the service answered ${r.status}`}`); return 1; }
      io.out(r.body.address ? `mail address: ${r.body.address.email} (${r.body.address.source === "google" ? "the address you signed up with, verified by Google" : `confirmed ${r.body.address.confirmedAt}`})` : "mail address: none. Mail about your agents is held, not lost. Name one: asp notices address set <address>");
      if (r.body.pending) io.out(`  a code was sent to ${r.body.pending.email}; it works until ${r.body.pending.expiresAt}: asp notices address confirm <code>`);
      io.out(`  mail held for want of an address: ${r.body.held.length}`);
      return 0;
    }
    throw new UsageError("asp notices address [show] | set <address> | confirm <code>");
  }
  let did = v.did;
  if (!did) { try { did = (JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as { identities?: { agent?: string } }).identities?.agent; } catch { /* none */ } }
  if (!did) throw new UsageError("asp notices --did <did>   (or run it where asp enrol or asp join saved your identities)");
  const log = (await openLog(home, logEnv)).log;
  const list = await noticesFor((await log.since(0, 1_000_000)) as never, did);
  // Mail that is held back for want of an address is a notice too (ML2): the person is told why nothing arrived.
  try {
    const held = JSON.parse(readFileSync(join(home, "mail-held.json"), "utf8")) as Record<string, { label: string; contract: string; why: string; at: string }>;
    for (const [key, h] of Object.entries(held)) list.push({ id: key, kind: "mail held", at: h.at, detail: `${h.label}: ${h.why}` } as never);
  } catch { /* nothing held */ }
  // The service's own held mail for this account (KO2): what it could not send for want of a verified address, and why.
  let addr: any;
  if (svc) { try { const r = await callMail("mail/address"); if (r.status === 200) addr = r.body; } catch { /* the service may be away: the notices from the log are enough */ } }
  for (const h of addr?.held ?? []) list.push({ id: h.key, kind: "mail held", at: h.at, detail: `${h.why} (asp notices address set <address>)` } as never);
  if (v.json) { io.out(JSON.stringify(list, null, 2)); return 0; }
  io.out(`notices for ${did}: ${list.length}`);
  for (const n of list) io.out(`  ${n.at}  ${n.kind}: ${n.detail}  (${n.id.slice(0, 19)})`);
  if (!list.length) io.out("  nothing has been recorded about this identity that you would need to act on");
  return 0;
}

/** The recovery code from the environment or a file, never a flag. */
function recoveryCodeFrom(v: Values, io: Io): string {
  if (v["recovery-code-file"]) return readFileSync(resolve(io.cwd, v["recovery-code-file"]), "utf8");
  const name = v["recovery-code-env"] ?? "ASP_RECOVERY_CODE";
  const c = io.env[name];
  if (!c) throw new UsageError(`put the recovery code in the environment variable ${name} (or a file: --recovery-code-file), so it stays out of your shell history`);
  return c;
}

/**
 * asp identity recover <did> [--by-sponsor]: replaces a lost key with a new one. A person uses the recovery code (a second key in their passport); an agent's sponsor can
 * issue the new key instead (--by-sponsor, with the sponsor's key on this machine). The passport update drops every old key but the recovery key, and the log revokes them,
 * and the person's live node keys with them.
 */
async function identityRecover(home: string, did: string | undefined, v: Values, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp identity recover <did> [--by-sponsor]   (recovery code in ASP_RECOVERY_CODE or --recovery-code-file)");
  const log = await openLog(home, logEnv);
  const p = await log.log.passport(did);
  if (!p) throw new Error(`no passport for ${did}`);
  const body = (await log.log.get(p.head))!.record.body as { keys: { id: string; type: string; public_key: string }[]; sponsor?: string };
  const keys = new Keystore(home);
  const n = 1 + Math.max(0, ...body.keys.map((k) => Number(/#key-(\d+)$/.exec(k.id)?.[1] ?? 0)), ...keys.entriesFor(did).map((e) => Number(/#key-(\d+)$/.exec(e.kid)?.[1] ?? 0)));
  let issuer: string, signer: Signer & { publicKey: Uint8Array };
  if (v["by-sponsor"]) {
    if (!body.sponsor) throw new Error(`${did} has no sponsor, so a sponsor cannot recover it; use its recovery code`);
    const s = keys.forDid(body.sponsor);
    if (!s) throw new Error(`no key for the sponsor ${body.sponsor} on this machine; restore it first (asp identity restore)`);
    issuer = body.sponsor; signer = s;
  } else {
    const rec = body.keys.find((k) => k.id.includes("#recovery-"));
    if (!rec) throw new Error(`${did}'s passport has no recovery key (it was made without one), so it cannot be recovered with a code${body.sponsor ? "; its sponsor can: --by-sponsor" : ""}`);
    const seed = seedFromRecoveryCode(recoveryCodeFrom(v, io));
    if (b64urlEncode(publicKeyFromSeed(seed)) !== rec.public_key) throw new Error("this recovery code is not the one for this identity");
    issuer = did; signer = signerFromSeed(rec.id, seed);
  }
  const fresh = keys.create(`${did}#key-${n}`);
  const newBody = { ...body, keys: [{ id: fresh.kid, type: "Ed25519", public_key: b64urlEncode(fresh.publicKey) }, ...body.keys.filter((k) => k.id.includes("#recovery-"))] };
  const record = createRecord({ type: "passport", issuer, subject: did, prev: p.head, body: newBody, issued_at: now() }, signer);
  const res = await log.append(record);
  io.out(`recovered ${did}: new key ${fresh.kid} (stored in ${join(home, "keys")}); the old key is revoked`);
  io.out(`  passport ${res.id} (log seq ${res.seq})`);
  io.out("  make a fresh backup now: asp identity backup " + did + " --out <file>");
  return 0;
}

/** asp identity recovery-check <did>: proves the recovery code you wrote down is the right one, signing nothing. */
async function identityRecoveryCheck(home: string, did: string | undefined, v: Values, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp identity recovery-check <did>   (recovery code in ASP_RECOVERY_CODE or --recovery-code-file)");
  const log = await openLog(home, logEnv);
  const p = await log.log.passport(did);
  if (!p) throw new Error(`no passport for ${did}`);
  const rec = ((await log.log.get(p.head))!.record.body as { keys: { id: string; public_key: string }[] }).keys.find((k) => k.id.includes("#recovery-"));
  if (!rec) throw new Error(`${did} has no recovery key`);
  const seed = seedFromRecoveryCode(recoveryCodeFrom(v, io));
  if (b64urlEncode(publicKeyFromSeed(seed)) !== rec.public_key) { io.out("this recovery code is NOT the one for this identity"); return 1; }
  io.out(`the recovery code matches ${did}'s recovery key; nothing was signed`);
  return 0;
}

/** Signs a checkpoint of the local log's current head (decision D5) and appends it to checkpoints.ndjson. */
async function logCheckpoint(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const did = need("as");
  const signer = new Keystore(home).forDid(did);
  if (!signer) throw new Error(`no key for ${did} in ${join(home, "keys")}`);
  const local = await openLog(home, logEnv);
  const head = await local.log.head();
  const cp = signCheckpoint(head, signer);
  const file = join(home, "checkpoints.ndjson");
  appendCheckpoint(file, cp);
  io.out(`checkpoint seq ${cp.seq} signed by ${cp.signer}`);
  io.out(`  log_hash   ${cp.logHash}`);
  io.out(`  signed_at  ${cp.signedAt}`);
  io.out(`  saved to   ${file}`);
  io.out("  this is not published anywhere yet; copy it out yourself to make it externally checkable.");
  return 0;
}

/** Verifies the log, then re-verifies every stored checkpoint against an independent replay. */
async function logExport(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const out = need("out");
  const since = v.since === undefined ? 0 : Math.trunc(Number(v.since));
  if (!Number.isInteger(since) || since < 0) throw new UsageError("--since must be a whole number, 0 or more");
  const local = await openLog(home, logEnv);
  const head = await local.log.head();
  const lines: string[] = [JSON.stringify({ export: "asp.log/v1", head, since, mints: await local.log.mints() })];
  let after = since, count = 0;
  for (;;) {
    const page = await local.log.since(after, 500);
    if (!page.length) break;
    for (const s of page) { lines.push(JSON.stringify({ seq: s.seq, appendedAt: s.appendedAt, record: s.record })); after = s.seq; count++; }
  }
  writeFileSync(out, lines.join("\n") + "\n");
  io.out(`exported ${count} record(s) after seq ${since} to ${out} (head seq ${head.seq}, ${head.logHash})`);
  return 0;
}

function readExport(file: string) {
  const [first, ...rest] = readFileSync(file, "utf8").split("\n").filter((l) => l.trim());
  const header = JSON.parse(first) as { export?: string; head: { seq: number; logHash: string }; mints: { did: string; amount: number }[] };
  if (header.export !== "asp.log/v1") throw new UsageError(`${file} is not an asp log export`);
  return { header, items: rest.map((l) => JSON.parse(l) as { seq: number; appendedAt: string; record: AspRecord }) };
}

/** Replays an export into the local log; credit totals are applied only to a fresh replica (they are not records, MOCKS.md #13). */
async function importExport(local: LogHandle, file: string): Promise<{ imported: number; head: { seq: number; logHash: string } }> {
  const { header, items } = readExport(file);
  if ((await local.log.head()).seq === 0) for (const m of header.mints) await local.mint(m.did, m.amount);
  return local.importRecords(items, header.head);
}

async function logImport(home: string, file: string | undefined, io: Io): Promise<number> {
  if (!file) throw new UsageError("asp log import <file>");
  const res = await importExport(await openLog(home, logEnv), file);
  io.out(`imported ${res.imported} record(s); head seq ${res.head.seq}, ${res.head.logHash}`);
  return 0;
}

async function logWitness(home: string, file: string | undefined, v: Values, need: Need, io: Io): Promise<number> {
  if (!file) throw new UsageError("asp log witness <export file> --as <witness did> [--out <file>]");
  const did = need("as");
  const signer = new Keystore(home).forDid(did);
  if (!signer) throw new Error(`no key for ${did} in ${join(home, "keys")}; create one with: asp identity new --kind human --method did:key`);
  // The replica is its own log under <home>/replica, apart from the witness's own identity log.
  const local = await openLog(join(home, "replica"));
  const res = await importExport(local, file);
  const cp = signCheckpoint(res.head, signer);
  appendCheckpoint(join(home, "checkpoints.ndjson"), cp);
  if (v.out) appendCheckpoint(v.out, cp);
  io.out(`witnessed: replayed ${res.imported} record(s) and reproduced head seq ${cp.seq} (${cp.logHash})`);
  io.out(`  signed by ${cp.signer}${v.out ? `, written to ${v.out}` : ""}`);
  return 0;
}

/** Copies the home's signed checkpoints that the feed folder does not have yet into <dir>/feed.ndjson (append-only). */
async function logPublish(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const dir = need("to");
  const mine = [...readCheckpoints(join(home, "checkpoints.ndjson")), ...(v.seen ? readCheckpoints(join(home, "witnesses.ndjson")) : [])];
  if (!mine.length) throw new Error("no checkpoints to publish; sign one with: asp log checkpoint --as <did>");
  const feed = join(dir, "feed.ndjson");
  const published = new Set(readCheckpoints(feed).map((c) => c.sig));
  const fresh = mine.filter((c) => !published.has(c.sig));
  for (const cp of fresh) appendCheckpoint(feed, cp);
  io.out(`published ${fresh.length} new checkpoint(s) to ${feed} (${published.size + fresh.length} in the feed)`);
  if (v["with-export"]) {
    const exportTo = join(dir, "export.ndjson");
    await logExport(home, { ...v, out: exportTo }, ((name: string) => (name === "out" ? exportTo : need(name as never))) as Need, io);
  }
  io.out("  nothing was uploaded: commit this folder to a public git repo, or serve it from a static host.");
  return 0;
}

/** A checkpoint signer's public key: from the log's passports, or the DID itself for a did:key. */
async function checkpointKey(local: LogHandle, cp: LogCheckpoint): Promise<Uint8Array | undefined> {
  const did = didOf(cp.signer);
  const key = (await local.log.keys(did)).find((k) => k.kid === cp.signer);
  if (key) return b64urlDecode(key.publicKey);
  if (did.startsWith("did:key:")) { try { return publicKeyFromDidKey(did); } catch { /* not ed25519 */ } }
  return undefined;
}

/** Signed proofs of forks among `cps`: only checkpoints whose signature verifies count. */
async function forksIn(local: LogHandle, cps: LogCheckpoint[]): Promise<[LogCheckpoint, LogCheckpoint][]> {
  const valid: LogCheckpoint[] = [];
  for (const cp of cps) {
    const pub = await checkpointKey(local, cp);
    if (pub && verifyCheckpointSignature(cp, pub)) valid.push(cp);
  }
  return findEquivocations(valid);
}

function printFork(io: Io, [a, b]: [LogCheckpoint, LogCheckpoint]) {
  io.out(`  FORK  ${didOf(a.signer)} signed two different histories at seq ${a.seq}:`);
  io.out(`          ${a.logHash}  (${a.signedAt})`);
  io.out(`          ${b.logHash}  (${b.signedAt})`);
}

/** Every Action record in the log, shaped for the contagion watcher. */
async function collectWatchActions(local: LogHandle): Promise<WatchAction[]> {
  const actions: WatchAction[] = [];
  for (let after = 0; ;) {
    const page = await local.log.since(after, 500);
    if (!page.length) break;
    for (const s of page) {
      after = s.seq;
      if (s.record.type !== "asp.action/v0.2") continue;
      const b = s.record.body as { contract: string; scopes_used: string[]; blocked_attempts?: { scope: string; count: number; targets?: string[] }[]; targets?: string[]; artifacts?: { uri: string; sha256: string }[]; summary?: string };
      actions.push({ id: s.id, issuer: s.record.issuer, contract: b.contract, issuedAt: s.record.issued_at, scopesUsed: b.scopes_used, blocked: b.blocked_attempts ?? [], ...(b.targets ? { targets: b.targets } : {}), ...(b.summary !== undefined ? { summary: b.summary } : {}), artifacts: b.artifacts ?? [] });
    }
  }
  return actions;
}

/** Every juror registered in the log (the identities that signed a juror record), and what each has at stake now. */
async function jurorsIn(log: LogHandle["log"]): Promise<{ did: string; staked: number }[]> {
  const dids = new Set<string>();
  let after = 0;
  for (;;) {
    const page = await log.since(after, 500);
    if (!page.length) break;
    for (const s of page) { after = s.seq; if (s.record.type.startsWith("asp.juror/")) dids.add((s.record.body as { did: string }).did); }
    if (page.length < 500) break;
  }
  const out: { did: string; staked: number }[] = [];
  for (const did of dids) out.push({ did, staked: (await log.juror(did))?.staked ?? 0 });
  return out;
}

/**
 * asp court seat [--count 3] [--stake 500] [--base did:web:<host>:court] | status | docket | rule --contract <id> --verdict ... --fault <did>=<permille> ...
 * The operator's court for the beta (launch blocker 4). The service refuses juror registrations from tenants (--jurors operator-only), so the operator seats the panel with an
 * admin token and keeps the jurors' keys on their own machine; `rule` signs a drawn panel's ruling with the keys the operator holds. Run against the service (ASP_LOG_URL, ASP_LOG_TOKEN of an admin).
 */
/** What a panel is shown before it rules (courts.md 3): the closest earlier rulings to this dispute, with the reason for each. */
async function showPrecedents(log: { precedentsFor(contract: string, articles?: string[]): Promise<{ query: { articles: string[]; band: string; route: string }; hits: { ruling: { id: string; verdict: string; articles: string[] }; score: number; why: string[] }[] }> }, contract: string, io: Io, articles: string[] = []): Promise<void> {
  const { query, hits } = await log.precedentsFor(contract, articles);
  io.out(`  closest precedents (Articles ${query.articles.join(", ") || "none cited"}; ${query.band}; ${query.route}): ${hits.length ? "" : "none above the score of 3 (cite the Article you rely on in the rejection's reasons)"}`);
  for (const h of hits) io.out(`    ${h.ruling.id}  ${h.ruling.verdict}  Article ${h.ruling.articles.join(", ")}  score ${h.score}: ${h.why.join("; ")}`);
}

async function courtCmd(home: string, sub: string | undefined, v: Values, io: Io, rest: string[] = []): Promise<number> {
  const log = (await openLog(home, logEnv)).log;
  const need = (k: keyof Values): string => { const x = v[k]; if (typeof x !== "string" || !x) throw new UsageError(`--${String(k)} is required`); return x; };
  if (sub === "seat") {
    const count = Math.trunc(Number(v.count ?? "3")), stake = Math.trunc(Number(v.stake ?? "500"));
    if (!(count >= 1 && count <= 15) || !(stake >= 1)) throw new UsageError("asp court seat [--count 1..15] [--stake n] [--base did:web:<host>:court]");
    const base = v.base ?? "did:web:log.thedeeptransformation.com:court";
    const quiet: Io = { ...io, out: () => {}, err: () => {} };
    for (let i = 1; i <= count; i++) {
      const did = `${base}:juror-${i}`;
      if ((await log.juror(did))?.staked) { io.out(`${did} is already seated (${(await log.juror(did))!.staked} staked)`); continue; }
      if (!new Keystore(home).forDid(did)) {
        const r = await main(["identity", "new", "--kind", "human", "--did", did], quiet);
        if (r) throw new Error(`could not create ${did}: ${r}`);
      }
      if (await main(["credits", "grant", "--to", did, "--amount", String(stake)], quiet)) throw new Error(`could not fund ${did} (an admin token is needed)`);
      if (await main(["market", "juror", "register", "--by", did, "--stake", String(stake)], quiet)) throw new Error(`could not register ${did} as a juror`);
      io.out(`seated ${did} with ${stake} credits staked`);
    }
    io.out("the jurors' keys are in this machine's ASP home: back it up, and keep it off the server");
    return 0;
  }
  if (sub === "status") {
    const jurors = await jurorsIn(log);
    const keys = new Keystore(home);
    for (const j of jurors) io.out(`  ${j.did}  ${j.staked ? `staked ${j.staked}` : "not seated"}  ${keys.forDid(j.did) ? "key held here" : "key NOT held here"}`);
    const seated = jurors.filter((j) => j.staked > 0);
    io.out(`${seated.length} juror(s) seated, ${seated.filter((j) => keys.forDid(j.did)).length} with keys on this machine`);
    if (seated.length < 3) io.out("warning: fewer than 3 jurors are seated, so a panel is smaller than the usual three (and when none is seated no ruling is accepted); asp court seat --count 3");
    return seated.length >= 3 ? 0 : 1;
  }
  const open = async () => {
    const found: { contract: string; principal: string; performer: string; panel: string[] }[] = [];
    let after = 0;
    const seen = new Set<string>();
    for (;;) {
      const page = await log.since(after, 500);
      if (!page.length) break;
      for (const s of page) {
        after = s.seq;
        const b = s.record.body as { kind?: string; verdict?: string };
        if (!s.record.type.startsWith("asp.attestation/") || b.kind !== "acceptance" || b.verdict !== "rejected") continue;
        const contract = s.record.subject as string;
        if (seen.has(contract)) continue;
        seen.add(contract);
        const chain = await log.chain(contract);
        const last = chain.at(-1);
        const lb = last?.record.body as { kind?: string; verdict?: string } | undefined;
        if (!last || last.record.type !== "asp.attestation/v0.2" || lb?.kind !== "acceptance" || lb.verdict !== "rejected") continue; // already ruled, settled or moved on
        const cb = (await log.get(contract))?.record.body as { principal: string; performer: string };
        found.push({ contract, principal: cb.principal, performer: cb.performer, panel: await log.drawPanel(contract).catch(() => []) });
      }
      if (page.length < 500) break;
    }
    return found;
  };
  if (sub === "docket") {
    const cases = await open();
    const keys = new Keystore(home);
    for (const c of cases) {
      io.out(`${c.contract}: ${c.principal} v ${c.performer}; panel ${c.panel.length ? c.panel.map((d) => `${d}${keys.forDid(d) ? " (key held)" : ""}`).join(", ") : "none can be drawn"}`);
      await showPrecedents(log, c.contract, io);
    }
    io.out(`${cases.length} open dispute(s)`);
    return 0;
  }
  // Precedent, the charter and appeals (courts.md 7; DK12, DK13).
  if (sub === "precedent") {
    const what = rest[0];
    if (what === "for") {
      const contract = need("contract");
      await showPrecedents(log, contract, io, v.article ? [v.article] : []);
      return 0;
    }
    const rows = await log.precedentSearch({ article: v.article, verdict: v.verdict, band: v.band, route: v.route });
    if (!rows.length) io.out("no rulings match");
    for (const r of rows) io.out(`${r.id}  ${r.verdict}  ${r.route}  ${r.band}  Article ${r.articles.join(", ") || "none"}${r.appeal ? `  appealed: ${r.appeal.outcome}` : ""}${r.precedents.length ? `  relies on ${r.precedents.length} earlier ruling(s)` : ""}`);
    return 0;
  }
  if (sub === "charter") {
    if (v.publish) {
      const by = need("by");
      const textFile = need("file");
      const sha = createHash("sha256").update(readFileSync(textFile)).digest("hex");
      const versions = await log.charters();
      const routes = { small_claim_max_price: 50, small_claim_panel: 1, small_claim_fee: 2, standard_panel: 3, appeal_panel: 5, appeal_window_days: 14, appeal_fee_small: 5, appeal_fee_standard: 20, appeal_small_max_price: 100, claimant_open_cap: 3 };
      const effective = versions.length ? new Date(Date.now() + 73 * 3600_000).toISOString().replace(/\.\d+Z$/, "Z") : now();
      const signer = new Keystore(home).forDid(by);
      if (!signer) throw new Error(`no key for ${by}`);
      const rec = createRecord({ type: "court_act", issuer: by, subject: null, prev: null, body: { act: "charter", version: versions.length + 1, text_sha256: sha, routes, effective_from: effective }, issued_at: now() }, signer);
      const res = await (await openLog(home, logEnv)).append(rec);
      io.out(`charter version ${versions.length + 1} ${res.id}, effective ${effective} (log seq ${res.seq})`);
      return 0;
    }
    const routes = await log.charterRoutes();
    io.out(routes ? `charter in force: ${JSON.stringify(routes)}` : "no charter is in force yet: the Courts run a panel of 3 and a fee of 5 % of the price (asp court charter --publish --by <did> --file docs/court-charter.md)");
    for (const c of await log.charters()) io.out(`  version ${c.version}  effective ${c.effective_from}  text sha256 ${c.text_sha256}`);
    return 0;
  }
  if (sub === "appeal") {
    const by = need("by");
    const signer = new Keystore(home).forDid(by);
    if (!signer) throw new Error(`no key for ${by}`);
    const rec = createRecord({ type: "court_act", issuer: by, subject: null, prev: null, body: { act: "appeal", ruling: need("ruling"), grounds: v.grounds ?? "error_of_law", statement: need("statement"), fee_paid: need("fee-paid") }, issued_at: now() }, signer);
    const res = await (await openLog(home, logEnv)).append(rec);
    io.out(`appeal ${res.id} (log seq ${res.seq}); five jurors who did not hear the first ruling are drawn from this appeal's id`);
    return 0;
  }
  if (sub === "rule") {
    const contract = v.contract;
    if (!contract || !v.verdict) throw new UsageError("asp court rule --contract <id> --verdict for_performer|for_principal|split --fault <did>=<permille> [--fault ...]");
    const panel = await log.drawPanel(contract);
    if (!panel.length) throw new Error("no panel can be drawn for this dispute; seat jurors first (asp court seat)");
    await showPrecedents(log, contract, io);
    const keys = new Keystore(home);
    const mine = panel.filter((d) => keys.forDid(d));
    const quorum = Math.ceil(panel.length / 2);
    if (mine.length < quorum) throw new Error(`the drawn panel is ${panel.join(", ")}; this machine holds the keys of ${mine.length}, and ${quorum} are needed`);
    const signers = mine.slice(0, Math.max(quorum, 1));
    const args = ["market", "rule", "--contract", contract, "--by", signers[0], ...signers.slice(1).flatMap((d) => ["--cosign-by", d]), "--verdict", v.verdict, ...(v.fault ?? []).flatMap((f) => ["--fault", f])];
    return await main(args, io);
  }
  throw new UsageError("usage: asp court seat [--count n] [--stake n] [--base did:web:<host>:court] | status | docket | rule --contract <id> --verdict ... --fault <did>=<permille> | precedent search|for | charter [--publish] | appeal --by <did> --ruling <id> --statement <text> --fee-paid <purchase>");
}

/**
 * asp account show | export [--out <dir>] | close --confirm <tenant> [--skip-export] [--out <dir>] (an admin adds --tenant <name>): a tenant's own data on the service named by
 * ASP_LOG_URL and ASP_LOG_TOKEN. Export writes account.json, records.ndjson, commons.json, the packages and a README; close exports first (unless --skip-export), then deletes.
 * close also writes a deletion receipt (gap U9) to <home>/exports: the service's own account/close answer (what it deleted, what it kept and why, when), with a sha256 over it,
 * saved before anything else happens, since the account cannot be asked again afterwards to show this.
 */
async function accountCmd(sub: string | undefined, v: Values, io: Io, home: string): Promise<number> {
  const url = io.env.ASP_LOG_URL, token = io.env.ASP_LOG_TOKEN;
  if (!url || !token) throw new UsageError("set ASP_LOG_URL and ASP_LOG_TOKEN to the service and your token");
  const base = url.endsWith("/") ? url : url + "/";
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetchRetry(new URL(path, base), { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` } });
    return res;
  };
  const json = async (path: string, init?: RequestInit) => {
    const res = await call(path, init);
    const body = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !body?.ok) throw Object.assign(new Error(body?.error?.message ?? `the service answered ${res.status} to ${path}`), { code: body?.error?.code as string | undefined, details: body?.error as Record<string, unknown> | undefined });
    return body;
  };
  if (sub === "show") {
    const a = await json("account");
    io.out(`tenant ${a.tenant.name} (${a.tenant.role})${a.tenant.signup?.google?.email ? `, signed up with ${a.tenant.signup.google.email}` : ""}`);
    if (a.namespace) io.out(`  your identities live in: a person ${a.namespace.person}, further people ${a.namespace.personPrefix}<name>, agents ${a.namespace.agentPrefix}<name>  (asp identity new --kind agent --name <name>)`);
    io.out(`  records written: ${a.usage?.records ?? 0} (${a.usage?.bytes ?? 0} bytes); agent identities written as: ${a.dids.length ? a.dids.join(", ") : "none"}`);
    io.out(`  packages: ${a.packages.length}; commons: ${a.commons.entries} entries, ${a.commons.reviews} reviews, ${a.commons.citations} citations`);
    for (const i of a.identities ?? []) io.out(`  ${i.did}: ${i.recovery === "recovery key" ? "key loss recoverable with its recovery code" : i.recovery === "sponsor" ? "key loss recoverable by its sponsor" : i.recovery === "key-only" ? "NOT RECOVERABLE: key-only, no sponsor (a did:key is its key: keep the recovery code shown at enrolment, and make a backup: asp identity backup)" : i.recovery === "none" ? "NO RECOVERY: if its key is lost the identity is lost (make a backup: asp identity backup)" : "recovery unknown"}`);
    io.out(`  data sharing: ${a.tenant.dataSharing?.choice ?? "share"}${a.tenant.dataSharing?.choice === "private" ? " (only hashes are stored for you; your agents are not used in studies)" : " (as for every open agent; asp account data-sharing)"}`);
    io.out(`  starter credits: ${a.starter.state === "claimed" ? `claimed (${a.starter.amount})${a.starter.reason ? `; ${a.starter.reason}` : ""}` : a.starter.state === "partial" ? `${a.starter.amount} so far; ${a.starter.reason}` : a.starter.state === "available" ? `available: ${a.starter.upfront} now for each of your identities (any number, ${a.starter.batchMax} to a request), and ${a.starter.perDid - a.starter.upfront} more each after a job of that identity's own is accepted (asp account starter --did <did>,<did>...)` : a.starter.state === "waiting" ? a.starter.reason : `not available: ${a.starter.reason}`}`);
    return 0;
  }
  // The data-sharing choice of an organisation (DK1360): `asp account data-sharing` shows it, `--choice share|private` records it.
  if (sub === "data-sharing") {
    if (v.choice !== undefined && v.choice !== "share" && v.choice !== "private") throw new UsageError("asp account data-sharing [--choice share|private]");
    const r = v.choice ? await json("telemetry/sharing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ choice: v.choice }) }) : await json("telemetry/sharing");
    io.out(`data sharing: ${r.choice}`);
    if (r.say) io.out(r.say);
    if (!v.choice) { io.out(`  share:   ${r.options.share}`); io.out(`  private: ${r.options.private}`); io.out(`  choose with: asp account data-sharing --choice share|private   (terms: ${r.terms})`); }
    return 0;
  }
  if (sub === "starter") {
    const dids = (v.did ?? "").split(",").map((d) => d.trim()).filter(Boolean);
    if (!dids.length) throw new UsageError("asp account starter --did <did>[,<did>...]: the identities that get starter credits (any number; 25 to a request, the command asks again for the rest); they must be identities you created through the service");
    const granted: { did: string; credits: number; balance: number }[] = []; let note = "";
    for (let i = 0; i < dids.length; i += 25) {
      const batch = dids.slice(i, i + 25);
      const post = (extra: Record<string, unknown> = {}) => json("account/starter", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ dids: batch, ...extra }) });
      let r;
      try { r = await post(); } catch (e) {
        // The service holds no key (DK94): it names what to sign, each identity signs its own starter claim here, and the service passes it to the log.
        const d = (e as { code?: string; details?: { part?: string; amount?: number; dids?: string[]; needs?: { did: string; part: string; amount: number }[] } });
        const needs = d.details?.needs ?? (d.details?.dids ?? []).map((did) => ({ did, part: d.details!.part!, amount: d.details!.amount! }));
        if (d.code !== "CLAIM_NEEDED" || !needs.length) throw e;
        const keys = new Keystore(home);
        const claims = needs.map((n) => {
          const signer = keys.forDid(n.did);
          if (!signer) throw new Error(`no key for ${n.did} in ${join(home, "keys")}: only its holder can sign its starter claim`);
          return createRecord({ type: "starter_claim", issuer: n.did, subject: n.did, prev: null, body: { part: n.part, amount: { value: n.amount, unit: "credit" as const } }, issued_at: now() }, signer);
        });
        r = await post({ claims });
      }
      granted.push(...r.granted); note = r.note;
      for (const g of r.granted) io.out(`${g.did}: +${g.credits} credits (balance ${g.balance})`);
    }
    io.out(note);
    return 0;
  }
  const exportTo = async (dir: string) => {
    const e = await json("account/export");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "account.json"), JSON.stringify({ version: e.version, exportedAt: e.exportedAt, tenant: e.tenant, usage: e.usage, dids: e.dids, packages: e.packages, notes: e.notes }, null, 2) + "\n");
    writeFileSync(join(dir, "records.ndjson"), e.records.map((r: unknown) => JSON.stringify(r)).join("\n") + (e.records.length ? "\n" : ""));
    writeFileSync(join(dir, "commons.json"), JSON.stringify(e.commons, null, 2) + "\n");
    if (e.telemetry) writeFileSync(join(dir, "telemetry.json"), JSON.stringify(e.telemetry, null, 2) + "\n");
    // Key handover (DK1384): the service never had these keys; the manifest says, for each identity, whether this machine holds its key, so an organisation knows what to carry to its next home. No key is copied into the export.
    const ks = new Keystore(home);
    const identities = (e.dids as string[]).map((did) => { let have = false; try { have = !!ks.forDid(did); } catch { have = false; } return { did, key_on_this_machine: have }; });
    writeFileSync(join(dir, "keys.json"), JSON.stringify({ v: "asp.key-handover/v0", note: "The service never held these keys. To run an agent elsewhere, carry its key file from your ASP home (the keys folder) to the new machine: only the holder of the key can sign as the agent. A hosted bot (custody: service) first takes custody back with asp signup bind.", identities }, null, 2) + "\n");
    mkdirSync(join(dir, "packages"), { recursive: true });
    for (const p of e.packages as { name: string; sha256: string; download: string }[]) {
      const res = await call(p.download.replace(/^\//, ""));
      if (!res.ok) throw new Error(`could not download package ${p.name} (${res.status})`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== p.sha256) throw new Error(`package ${p.name} did not download intact`);
      writeFileSync(join(dir, "packages", `${p.name}.aspkg.tgz`), bytes);
    }
    if ((e.sealedRunLogs ?? []).length) {
      mkdirSync(join(dir, "runlogs"), { recursive: true });
      for (const r of e.sealedRunLogs as { id: string; download: string }[]) {
        const res = await call(r.download.replace(/^\//, ""));
        if (!res.ok) throw new Error(`could not download the sealed run log ${r.id} (${res.status})`);
        writeFileSync(join(dir, "runlogs", `${r.id.replace(/[^A-Za-z0-9._-]+/g, "_")}.sealed.json`), Buffer.from(await res.arrayBuffer()));
      }
    }
    writeFileSync(join(dir, "README.txt"), [
      `Agent Social: export of tenant ${e.tenant.name}, ${e.exportedAt}`, "",
      "account.json     the tenant as the service holds it (without its token), usage, the agent identities you wrote as, the packages listed",
      "records.ndjson   the signed records those identities wrote (also kept in the log, which is append-only)",
      "commons.json     the commons entries, reviews and citations those identities made",
      "packages/        each agent package as a .aspkg.tgz, checked against its hash",
      "runlogs/         each sealed run log (encrypted; only your identity key opens it: asp run-log open)",
      "keys.json        for each identity, whether its key is on this machine (no key is copied here); see Taking your agents with you below",
      "", ...e.notes, "",
      "Taking your agents with you (offboarding): on a fresh service, make a tenant and run  asp account import --from <this folder>  with ASP_LOG_URL and ASP_LOG_TOKEN set to it. It replays records.ndjson (each record is signed, so the new log checks every signature) and uploads packages/. Carry the keys yourself (keys.json lists whose key is on this machine). Commons entries, sealed run logs and telemetry are not re-imported: the run logs are yours to open and keep.",
    ].join("\n") + "\n");
    return e;
  };
  if (sub === "export") {
    // Into the ASP home by default, not the current folder: run from a repository, an export (your records, in the clear) landed in the repo and could have been committed.
    const dir = resolve(io.cwd, v.out ?? join(home, "exports", `asp-export-${now().slice(0, 10)}`));
    const e = await exportTo(dir);
    io.out(`exported tenant ${e.tenant.name} to ${dir}: ${e.records.length} record(s), ${e.packages.length} package(s), ${e.commons.entries.length} commons entr(ies); your keys were never on the service, so keep their backups`);
    return 0;
  }
  if (sub === "close") {
    if (!v.confirm) throw new UsageError("asp account close --confirm <your tenant name> [--skip-export]: this deletes your packages and commons entries and cannot be undone (the records in the log stay)");
    if (!v["skip-export"]) {
      const dir = resolve(io.cwd, v.out ?? join(home, "exports", `asp-export-before-close-${now().slice(0, 10)}`));
      const e = await exportTo(dir);
      io.out(`exported to ${dir} first (${e.records.length} record(s), ${e.packages.length} package(s))`);
    }
    const r = await json("account/close", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: v.confirm, ...(v.tenant ? { tenant: v.tenant } : {}) }) });
    io.out(`account ${r.tenant} closed: deleted ${r.deleted.packages} package(s), ${r.deleted.commonsEntries} commons entr(ies), ${r.deleted.commonsReviews} review(s) and ${r.deleted.commonsCitations} citation(s), and its token and personal details`);
    io.out(r.stays.records);
    io.out(`kept ${r.stays.retained}`);
    // A deletion receipt (gap U9): the service's own account cannot be asked again once it is closed, so what it just said is written here, with a hash over it, before anything else happens.
    const receipt = { ...r, closedAt: now(), certificate: "asp.closure-certificate/v0", retention: "the signed log keeps the records the tenant's identities wrote (append-only); token hash, contact line, hashed address and terms record for 12 months after closing; request metadata 90 days; backups clear within 35 days (docs/legal/retention-and-erasure.md)" };
    const receiptBytes = Buffer.from(JSON.stringify(receipt), "utf8");
    const receiptPath = join(home, "exports", `deletion-receipt-${r.tenant}-${now().replace(/[:.]/g, "-")}.json`);
    mkdirSync(dirname(receiptPath), { recursive: true });
    writeFileSync(receiptPath, JSON.stringify({ ...receipt, sha256: createHash("sha256").update(receiptBytes).digest("hex") }, null, 2) + "\n");
    io.out(`  deletion receipt saved to ${receiptPath} (what the service said it deleted and kept, and when; the account cannot be asked again to show this; it is also the closure certificate)`);
    return 0;
  }
  if (sub === "import") {
    // Offboarding and migration (DK1384): replay an export (asp account export) into a fresh service.
    const from = v.from ? resolve(io.cwd, v.from) : undefined;
    if (!from || !existsSync(join(from, "records.ndjson")) || !existsSync(join(from, "account.json"))) throw new UsageError("asp account import --from <an export folder made by asp account export>: it needs records.ndjson and account.json");
    const handle = await openLog(home, logEnv);
    const lines = readFileSync(join(from, "records.ndjson"), "utf8").split("\n").filter(Boolean);
    let imported = 0, skipped = 0; const refused: string[] = [];
    for (const line of lines) {
      const item = JSON.parse(line) as { record: AspRecord };
      try {
        const r = await handle.append(item.record);
        if ((r as { duplicate?: boolean }).duplicate) skipped++; else imported++;
      } catch (e) { refused.push(`${item.record.id.slice(0, 19)} (${item.record.type}): ${(e as Error).message}`); }
    }
    let uploaded = 0, pkgSkipped = 0;
    if (existsSync(join(from, "packages"))) {
      const client = new PackagesClient(url, token, v.tenant);
      for (const f of readdirSync(join(from, "packages")).filter((n) => n.endsWith(".aspkg.tgz"))) {
        try { await client.push(f.replace(/\.aspkg\.tgz$/, ""), readFileSync(join(from, "packages", f))); uploaded++; }
        catch (e) { if (/already exists/.test((e as Error).message)) pkgSkipped++; else refused.push(`package ${f}: ${(e as Error).message}`); }
      }
    }
    io.out(`imported ${imported} record(s) (${skipped} already there), ${uploaded} package(s) (${pkgSkipped} already there); ${refused.length} refused`);
    for (const r of refused.slice(0, 10)) io.out(`  refused: ${r}`);
    io.out("Each record is signed by its author, so the new log checked every signature. Carry the keys yourself: keys.json in the export says whose key is on the machine that made it.");
    return refused.length ? 1 : 0;
  }
  throw new UsageError("usage: asp account show | starter --did <did>[,<did>] | export [--out <dir>] | close --confirm <tenant name> [--skip-export] [--out <dir>] | import --from <export dir>   (close also saves a deletion receipt to <home>/exports)");
}

interface JoinConfig { service: string; token: string; tenant: string; joinedAt: string; /** Made by asp join: who asp run uses. */ identities?: { me: string; agent: string; bank: string } }
const joinConfigPath = (home: string) => join(home, "config.json");
/** The passphrase that protects the saved login and the keys is read from the environment of the command being run (ASP_KEY_PASSPHRASE; never a command-line argument). */
/** The saved login as it goes to disk: with a passphrase set, the token is sealed and the plain token is not written (gap P20). */
function joinConfigForDisk(cfg: JoinConfig): object {
  const pass = passphraseFrom(logEnv);
  if (!pass) return cfg;
  const { token, ...rest } = cfg;
  return { ...rest, token_sealed: seal(token, pass) };
}
function readJoinConfig(home: string): JoinConfig | undefined {
  let c: (JoinConfig & { token_sealed?: unknown }) | undefined;
  try { c = JSON.parse(readFileSync(joinConfigPath(home), "utf8")); } catch { return undefined; }
  if (c && !c.token && isSealed(c.token_sealed)) {
    const pass = passphraseFrom(logEnv);
    if (!pass) throw new UsageError(`your saved login ${NEEDS_PASSPHRASE}`);
    c = { ...c, token: openSealed(c.token_sealed, pass) };
  }
  return c && c.service && c.token ? c : undefined;
}

/**
 * asp law show [--compact] | verify [--public-key <hex>] | pin | sign --by <did> (gap LW1): the Code of the City with its version and hash, checked against what has been pinned and signed.
 * `pin` records the version and hash of the text as it is now (a maintainer's step); `sign` is the operator's, with their own key, and is never run for them.
 */
function lawCmd(home: string, sub: string | undefined, v: Values, io: Io): number {
  const info = readCode();
  if (!sub || sub === "show") {
    io.out(v.compact ? compactCode(info) : info.text.trimEnd());
    io.err(`  ${info.status === "draft" ? "draft " : "version "}${info.version}, sha256 ${info.sha256}${info.pin?.signed ? `, signed by ${info.pin.signed.by}` : ", not signed"}${info.status === "draft" ? "; a draft is not in force" : ""}`);
    return 0;
  }
  if (sub === "verify") {
    const key = v["public-key"] ? Uint8Array.from(Buffer.from(v["public-key"], "hex")) : undefined;
    const r = verifyCode(info, key ? { publicKey: key } : {});
    io.out(`Code of the City ${info.status === "draft" ? "draft " : "version "}${info.version}: sha256 ${info.sha256}`);
    io.out(info.pin ? `pinned: ${info.pin.status}, hash ${info.pin.sha256 === info.sha256 ? "matches" : "DOES NOT MATCH"}` : "pinned: no");
    io.out(info.pin?.signed ? `signed by ${r.signer}: ${r.signed ? "the signature verifies" : "the signature does NOT verify"}` : "signed: no (the operator signs it with asp law sign)");
    for (const p of r.problems) io.err(`  problem: ${p}`);
    if (info.status === "draft") io.out("status: a draft, so not in force");
    return r.problems.length ? 1 : 0;
  }
  if (sub === "pin") {
    const p = pinCode(info);
    io.out(`pinned version ${p.version} (${p.status}) at sha256 ${p.sha256}`);
    return 0;
  }
  if (sub === "sign") {
    const by = v.by;
    if (!by) throw new UsageError("asp law sign --by <your did>: the operator signs the pinned version with their own key");
    const signer = new Keystore(home).forDid(by);
    if (!signer) throw new UsageError(`no key for ${by} here`);
    const fresh = readCode();
    const sig = signCode(fresh, signer);
    io.out(`signed version ${fresh.version} (sha256 ${fresh.sha256.slice(0, 12)}...) as ${sig.by}`);
    return 0;
  }
  throw new UsageError("usage: asp law show [--compact] | verify [--public-key <hex>] | pin | sign --by <did>");
}

/**
 * The `code` of a ruling (gap LW1): the version of the Code of the City applied, its hash, and the Articles the judgment rests on. A report that is upheld must name them: a finding that
 * the Code was broken says which Article. `--articles 7,8.3 [--code-version 0.3]`; the hash is the pinned one for that version.
 */
function codeCitation(articles: string | undefined, version: string | undefined, required: boolean): { code?: { version: string; sha256?: string; articles: string[] } } {
  if (!articles) {
    if (required) throw new UsageError("an upheld report names the Articles of the Code it rests on: --articles 7,8.3 (see asp law show)");
    return {};
  }
  const list = [...new Set(articles.split(",").map((x) => x.trim()).filter(Boolean))];
  const bad = list.filter((a) => !/^(1[0-2]|[1-9])(\.[0-9]{1,2})?$/.test(a));
  if (!list.length || bad.length) throw new UsageError(`--articles is a list of Articles 1 to 12, or clauses such as 8.3: ${bad.join(", ") || "none given"} is not one`);
  const info = readCode();
  const v = version ?? info.version;
  const pin = info.pin && info.pin.version === v ? info.pin : v === info.version ? undefined : undefined;
  const sha256 = v === info.version ? info.sha256 : pin?.sha256;
  return { code: { version: v, ...(sha256 ? { sha256 } : {}), articles: list } };
}

/**
 * asp keys memory publish --by <did> [--package <dir> --principal <did>] | show <did> (rows D12 and DK272; spec-delta S1604): an identity publishes the PUBLIC half of its X25519 memory key in the log, signed with its own
 * signing key, so a pair can seal a private scope from a second machine. A principal publishes its own key (kept in <home>/keys); an agent publishes the key of its package (--package, sealed to --principal's key).
 * Only the raw 32-byte public key goes in the log, never private material. A changed key is a rotation: the record names the live one it replaces.
 */
async function keysMemoryCmd(home: string, what: string | undefined, arg: string | undefined, v: Values, io: Io): Promise<number> {
  const handle = await openLog(home, logEnv);
  const lg = handle.log;
  if (what === "show") {
    const did = arg ?? v.by;
    if (!did) throw new UsageError("asp keys memory show <did>");
    const k = await lg.memoryKey(did);
    io.out(k ? `${did}: live memory key ${k.name} (${k.public_key}), record ${k.record}` : `${did}: no memory key is published`);
    return 0;
  }
  if (what !== "publish") throw new UsageError("asp keys memory publish --by <did> [--package <dir> --principal <did>]  |  asp keys memory show <did>");
  const did = v.by;
  if (!did) throw new UsageError("--by <did>: the identity that publishes its key");
  const signer = new Keystore(home).forDid(did);
  if (!signer) throw new UsageError(`no signing key for ${did} in ${join(home, "keys")}: only the identity itself publishes its memory key`);
  let spki: string;
  if (v.package) {
    if (!v.principal) throw new UsageError("an agent's key is sealed to its principal: --principal <did>");
    const pk = principalMemoryKey(home, v.principal, passphraseFrom(io.env));
    spki = ensureAgentMemoryKey(resolve(io.cwd, v.package), pk.publicKey).publicKey;
  } else spki = principalMemoryKey(home, did, passphraseFrom(io.env)).publicKey;
  const raw = rawPublicKeyOf(spki);
  const live = await lg.memoryKey(did);
  if (live && live.public_key === raw) { io.out(`${did}: this memory key is already published (${live.name}, record ${live.record})`); return 0; }
  const n = live ? Number(/(\d+)$/.exec(live.name)?.[1] ?? 0) + 1 : 1;
  const res = await handle.append(createRecord({ type: "memory_key" as never, issuer: did, subject: null, prev: null, body: { did, name: `memory-${n}`, public_key: raw, at: now(), ...(live ? { revokes: live.record } : {}) }, issued_at: now() }, signer));
  io.out(`${did}: published memory key memory-${n} (${raw})${live ? `, replacing ${live.name}` : ""}; record ${res.id}. Only the public half is in the log.`);
  return 0;
}

/** asp keys status | protect | unprotect: seal the key files and the saved login under ASP_KEY_PASSPHRASE, or take the seal off (gaps U5, P20). */
function keysCmd(home: string, sub: string | undefined, io: Io): number {
  const ks = new Keystore(home);
  const pass = passphraseFrom(io.env);
  const raw = (): (Record<string, unknown> & { token?: string; token_sealed?: unknown }) | undefined => { try { return JSON.parse(readFileSync(joinConfigPath(home), "utf8")); } catch { return undefined; } };
  const saveRaw = (o: object) => writeFileSync(joinConfigPath(home), JSON.stringify(o, null, 2) + "\n", { mode: 0o600 });
  if (!sub || sub === "status") {
    const k = ks.status();
    const c = raw();
    io.out(`keys: ${k.sealed} protected, ${k.plain} plain${k.plain && !k.sealed ? " (readable by anything that can read your folder)" : ""}`);
    io.out(`saved login: ${!c ? "none" : isSealed(c.token_sealed) ? "protected" : "plain"}`);
    io.out(pass ? "ASP_KEY_PASSPHRASE is set in this shell" : "ASP_KEY_PASSPHRASE is not set in this shell");
    if (k.plain || (c && c.token)) io.out("to protect them: set ASP_KEY_PASSPHRASE in your shell (not on the command line), then asp keys protect");
    return 0;
  }
  if (sub === "protect") {
    if (!pass) throw new UsageError("set ASP_KEY_PASSPHRASE in your shell first, for example in Git Bash:  read -rs ASP_KEY_PASSPHRASE; export ASP_KEY_PASSPHRASE   (then keep it set whenever you use asp, or you cannot open the keys; losing it loses them unless you have a backup: asp identity backup)");
    const n = ks.protect(pass);
    const c = raw();
    let login = false;
    if (c && typeof c.token === "string" && c.token) { const { token, ...rest } = c; saveRaw({ ...rest, token_sealed: seal(token, pass) }); login = true; }
    io.out(`protected ${n} key file(s)${login ? " and the saved login" : ""}; from now on set ASP_KEY_PASSPHRASE whenever you use asp`);
    return 0;
  }
  if (sub === "unprotect") {
    if (!pass) throw new UsageError("set ASP_KEY_PASSPHRASE to the passphrase you protected them with, then asp keys unprotect");
    const n = ks.unprotect(pass);
    const c = raw();
    let login = false;
    if (c && isSealed(c.token_sealed)) { const { token_sealed, ...rest } = c; saveRaw({ ...rest, token: openSealed(token_sealed, pass) }); login = true; }
    io.out(`took the protection off ${n} key file(s)${login ? " and the saved login" : ""}: they are plain files again`);
    return 0;
  }
  throw new UsageError("usage: asp keys status | protect | unprotect   (the passphrase is read from ASP_KEY_PASSPHRASE, never from the command line)");
}

/**
 * What to run to bring the person back to this terminal when the browser part is finished: a bell and a title are always possible; the rest is the operating system's own way to raise a
 * window or show a notification, best effort (a page in a browser cannot focus another application, so the command does it). Pure, so a test can read it.
 */
export function returnToTerminalPlan(platform: string, env: NodeJS.ProcessEnv, message: string, title: string): { cmd: string; args: string[] }[] {
  const q = (s: string) => s.replace(/'/g, "''");
  if (platform === "win32") {
    // Activate the window whose title is ours (the title is set just before), and show a balloon notification.
    const ps = `$w = New-Object -ComObject WScript.Shell; [void]$w.AppActivate('${q(title)}'); Add-Type -AssemblyName System.Windows.Forms; $n = New-Object System.Windows.Forms.NotifyIcon; $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true; $n.ShowBalloonTip(6000, 'Agent Social', '${q(message)}', 'Info'); Start-Sleep -Seconds 7; $n.Dispose()`;
    return [{ cmd: "powershell", args: ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps] }];
  }
  if (platform === "darwin") {
    const app = env.TERM_PROGRAM === "iTerm.app" ? "iTerm" : env.TERM_PROGRAM === "Apple_Terminal" ? "Terminal" : "";
    return [
      { cmd: "osascript", args: ["-e", `display notification "${message.replace(/"/g, "'")}" with title "Agent Social"`] },
      ...(app ? [{ cmd: "osascript", args: ["-e", `tell application "${app}" to activate`] }] : []),
    ];
  }
  return [{ cmd: "notify-send", args: ["Agent Social", message] }];
}

/** Gets the person's attention in this terminal (asp join, once the browser step is done). Only at a terminal; ASP_NO_FOCUS turns it off. */
function returnToTerminal(io: Io, message: string): void {
  if (!process.stdout.isTTY || io.env.ASP_NO_FOCUS) return;
  const title = "asp join";
  try {
    process.stdout.write(`\x1b]0;${title}\x07\x07`); // the window title, then the bell
    for (const p of returnToTerminalPlan(process.platform, io.env, message, title)) {
      const c = spawn(p.cmd, p.args, { stdio: "ignore", detached: true });
      c.on("error", () => {});
      c.unref();
    }
  } catch { /* the banner in the terminal is enough */ }
}

/** Opens the page in the person's browser (the address is always printed too). */
function openBrowser(url: string): void {
  try {
    const p = process.platform;
    const [cmd, args] = p === "win32" ? ["cmd", ["/c", "start", "", url]] : p === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    const c = spawn(cmd as string, args as string[], { stdio: "ignore", detached: true });
    c.on("error", () => {});
    c.unref();
  } catch { /* the printed address is enough */ }
}

/**
 * asp join [--service <url>] [--agent-name <name>] [--no-open] [--yes] [--again]: one command from nothing to a first agent under the protocol (launch blocker 12).
 * It opens the sign-up page; when you have signed in with Google the token comes back to this command (never shown, never pasted) and is saved in the ASP home; it then makes your person,
 * a first agent and a settlement identity in your namespace, claims the starter credits and shows the recovery code once. `asp leave` forgets the saved login.
 */
async function joinCmd(home: string, v: Values, io: Io): Promise<number> {
  const existing = readJoinConfig(home);
  // A new token after the old one was lost (gap U1): sign in again on the service's /join/recover page, then give the token to this command through the environment (read -rs ASP_NEW_TOKEN), never as an argument.
  if (v.recover) {
    if (!existing) throw new UsageError("asp join --recover replaces the token saved by asp join, and there is none here: run asp join (on this machine's first sign-up) or asp join --again");
    const fresh = io.env.ASP_NEW_TOKEN;
    if (!fresh) throw new UsageError(`get a new token at ${existing.service}/join/recover (sign in with the Google account you signed up with), then:
  read -rs ASP_NEW_TOKEN; export ASP_NEW_TOKEN
  asp join --recover`);
    const probe: string[] = [];
    const checked = await main(["account", "show"], { out: (l) => probe.push(l), err: (l) => probe.push(l), env: { ...io.env, ASP_LOG_URL: existing.service, ASP_LOG_TOKEN: fresh }, cwd: io.cwd });
    if (checked) throw new Error(`the service did not accept that token (${probe.join(" ").trim().slice(0, 200)}); the saved login is unchanged`);
    mkdirSync(home, { recursive: true });
    writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ ...existing, token: fresh }), null, 2) + "\n", { mode: 0o600 });
    io.out(`the saved login for ${existing.tenant} now uses the new token; the old one no longer works. Machine tokens (asp token list) were revoked with it: make them again with asp token create. Your identities and keys are unchanged.`);
    return 0;
  }
  if (existing && !v.again) {
    io.out(`already joined as ${existing.tenant} on ${existing.service}; \`asp account show\` says what you have. (asp join --again signs up another account; asp leave forgets this login.)`);
    return 0;
  }
  const service = (v.service ?? io.env.ASP_LOG_URL ?? "https://log.thedeeptransformation.com").replace(/\/$/, "");
  const agentName = v["agent-name"] ?? "my-agent";
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(agentName)) throw new UsageError("--agent-name is lower-case letters, digits and hyphens");
  const get = async (path: string, init?: RequestInit) => {
    const res = await fetchRetry(new URL(path, service + "/"), init);
    return { status: res.status, body: (await res.json().catch(() => undefined)) as any };
  };
  const info = await get("signup").catch((e) => { const m = connectionProblem(e, service); throw m ? new Error(m) : e; });
  if (info.status !== 200 || !info.body?.ok) throw new Error(`${service} does not offer sign-up (it answered ${info.status})`);
  if (!info.body.open) throw new Error(`sign-up is not open on ${service}${info.body.reason ? `: ${info.body.reason}` : ""}`);

  // A tenant token the person already has (from `asp signup`, or one the operator made) instead of the browser: the same identities and login are made, with no browser and no Google. The token is read from the
  // NAMED environment variable, never from a flag.
  let picked: { tenant: string; token: string } | undefined;
  if (v["token-env"]) {
    const given = io.env[v["token-env"]];
    if (!given) throw new UsageError(`${v["token-env"]} is not set: asp join --token-env <VAR> reads an existing tenant token from that environment variable`);
    const who = await get("account", { headers: { authorization: `Bearer ${given}` } });
    if (who.status !== 200 || !who.body?.tenant?.name) throw new Error(`${service} did not accept that token (it answered ${who.status})`);
    picked = { tenant: who.body.tenant.name, token: given };
  }
  const waitMs = Number(io.env.ASP_JOIN_TIMEOUT_MS) > 0 ? Number(io.env.ASP_JOIN_TIMEOUT_MS) : 10 * 60_000;
  if (!picked) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = `${service}/join?c=${challenge}`;
  io.out(v["no-open"] ? "Go to this address in a browser to sign up:" : "Opening your browser to sign up. If it does not open, go to this address:");
  io.out(`  ${url}`);
  io.out("  (On a machine with no browser, over SSH or in a container: open that address on any other device. This terminal picks up the result by itself.)");
  if (!v["no-open"]) openBrowser(url);
  io.out(`Waiting for you to finish in the browser (up to ${Math.round(waitMs / 60_000) || 1} minutes) ...`);
  const deadline = Date.now() + waitMs;
  const every = Math.max(50, Number(io.env.ASP_JOIN_POLL_MS) || 2000);
  let said = false;
  while (Date.now() < deadline) {
    try {
      const r = await get("join/pickup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ verifier }) });
      said = false;
      if (r.status === 200 && r.body?.token) { picked = r.body; break; }
    } catch (e) {
      // The connection drops while you are signing up in the browser (UC-04, UC-35): keep waiting, the sign-up is not lost.
      if (!connectionProblem(e, service)) throw e;
      if (!said) { said = true; io.out("  (cannot reach the service right now; still waiting, and trying again)"); }
    }
    await new Promise((res) => setTimeout(res, every));
  }
  }
  if (!picked) throw new Error(`gave up waiting for the sign-up after ${Math.round(waitMs / 60_000) || 1} minutes. Run asp join again. If you did finish signing up in the browser after that, that account exists but this terminal never received its login, so pick a different name this time (one Google account may sign up a few times); the contact in the Terms can close the unused one.`);
  mkdirSync(home, { recursive: true });
  writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ service, token: picked.token, tenant: picked.tenant, joinedAt: now() }), null, 2) + "\n", { mode: 0o600 });
  io.out("");
  io.out(`>>> Signed up as ${picked.tenant}. You are back in the terminal: the browser is finished. Setting up your first agent ...`);
  returnToTerminal(io, `You are signed up as ${picked.tenant}. Back to your terminal: your recovery code is about to appear.`);

  const env = { ...io.env, ASP_LOG_URL: service, ASP_LOG_TOKEN: picked.token };
  const run = async (args: string[]) => {
    const out: string[] = [], err: string[] = [];
    const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), env, cwd: io.cwd });
    if (code) throw new Error(`${args.slice(0, 3).join(" ")} failed: ${(err.join("\n") || out.join("\n")).trim().slice(0, 300)}`);
    return out.join("\n");
  };
  const acct = await get("account", { headers: { authorization: `Bearer ${picked.token}` } });
  if (!acct.body?.namespace) throw new Error("this service does not give identities a namespace, so asp join cannot name your agent; use asp identity new --did ...");
  const { domain } = acct.body.namespace as { domain: string };
  const me = didFor(domain, picked.tenant, "human"), agent = didFor(domain, picked.tenant, "agent", agentName);
  // ML2: the mail about this person's agents needs a destination. The address they signed up with (verified by Google) is set for their identity at once, so `asp mail pending` shows it and the end-of-run mail has somewhere to go;
  // with no verified address nothing is invented: the mail is held with the reason, `asp notices` shows it, and `asp mail address set` gives it a place.
  {
    const email = acct.body.tenant?.signup?.google?.email as string | undefined;
    if (email) {
      const addrPath = join(home, "mail-addresses.json");
      let book: Record<string, string> = {};
      try { book = JSON.parse(readFileSync(addrPath, "utf8")); } catch { /* none yet */ }
      book[me] = email;
      writeFileSync(addrPath, JSON.stringify(book, null, 2));
      io.out(`  mail      the end-of-run mail for your agents goes to ${email} (the address you signed up with); asp mail address list shows it, and every mail has a link to stop it`);
    } else io.out("  mail      you signed up with no verified address, so the end-of-run mail is held with the reason (asp notices shows it); give it a place with: asp mail address set " + me + " <address>");
  }
  const person = await run(["identity", "new", "--kind", "human", "--me"]);
  const code = /(ASP-[0-9A-Z-]+)/.exec(person)?.[1];
  // The recovery code is shown the moment it exists, before any later step can fail: it is kept nowhere else.
  if (code) {
    io.out("");
    io.out("  YOUR RECOVERY CODE. Shown once, kept nowhere on this machine. Write it on paper and keep it safe:");
    io.out(`    ${code}`);
    io.out("  If you lose the key on this machine, this code is the only way back to your identity. Anyone who has it can act as you.");
  }
  await run(["identity", "new", "--kind", "agent", "--name", agentName, "--sponsor", me, "--purpose", "My first agent"]);
  await run(["identity", "new", "--kind", "human", "--name", "bank", "--no-recovery"]);
  const bank = didFor(domain, picked.tenant, "human", "bank");
  // Saved now, so a failure below (the starter credits) never leaves identities that the saved login does not know.
  writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ service, token: picked.token, tenant: picked.tenant, joinedAt: now(), identities: { me, agent, bank } }), null, 2) + "\n", { mode: 0o600 });
  let credits = "";
  let creditsNote = "";
  try { credits = await run(["account", "starter", "--did", `${me},${agent}`]); } catch (e) { creditsNote = (e as Error).message.replace(/^account starter[^:]*failed:\s*/, "").slice(0, 300); }

  io.out("");
  io.out(`You are set up on ${service}:`);
  io.out(TELEMETRY_NOTICE);
  io.out(`  you      ${me}`);
  io.out(`  agent    ${agent}`);
  io.out(`  credits  ${creditsNote ? (/already claimed/i.test(creditsNote) ? "none this time: starter credits are given once per Google account, and this one has had them (this does not affect anything else)" : `none (${creditsNote})`) : /\+(\d+) credits/.exec(credits) ? `${/\+(\d+) credits/.exec(credits)![1]} each for you and your agent now, enough for a first job; the rest of the grant comes after a job of yours is accepted (asp account show)` : "claimed"}`);
  if (code) {
    if (process.stdin.isTTY && !v.yes) {
      const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stdout });
      const tail = code.replace(/[^0-9A-Z]/g, "").slice(-6);
      let ok = false;
      for (let i = 0; i < 3 && !ok; i++) ok = (await rl.question("  Type the last 6 characters of the code to confirm you wrote it down: ")).trim().toUpperCase() === tail;
      rl.close();
      io.out(ok ? "  Thank you. Your recovery code is confirmed." : "  Not confirmed. Check the code you wrote with: asp identity recovery-check " + me);
    } else io.out(`  Check later that you wrote it correctly: asp identity recovery-check ${me}`);
  }
  io.out("");
  // From a fresh clone there is no `asp` on the path: the command is typed as `npm run asp -- ...` (found in the clean-clone run).
  const asp = io.env.npm_lifecycle_event === "asp" ? "npm run asp --" : "asp";
  io.out(`Next: ${asp} run claude-code --prompt "..." runs Claude Code as your agent under the protocol. ${asp} account show says what you have.${asp === "asp" ? "" : " (From this folder every command starts with npm run asp -- )"}`);
  // The newcomer allowance (DK380, DK98): offered here, claimed once the agent has taken a first course. The command is read-only until the claim and says every reason it cannot yet.
  io.out(`Then, after your first course (${asp} academy courses): ${asp} treasury allowance --agent ${agent} says whether your agent may claim the newcomer allowance (mock credits) and what is still missing.`);
  return 0;
}

function leaveCmd(home: string, io: Io): number {
  const c = readJoinConfig(home);
  if (!c) { io.out("not joined: nothing to forget"); return 0; }
  rmSync(joinConfigPath(home), { force: true });
  io.out(`forgot the saved login for ${c.tenant} on ${c.service}; your keys and identities are untouched, and your account on the service stays (asp account close deletes it)`);
  return 0;
}

/** asp signup --service <url> --name <name> --accept-terms [--contact <line>]: gets a tenant and its token from a service that offers sign-up. */
async function signupCmd(v: Values, io: Io): Promise<number> {
  const service = v.service ?? io.env.ASP_LOG_URL;
  if (!service) throw new UsageError("give --service <url> (or set ASP_LOG_URL) for the service to sign up to");
  const name = v.name;
  if (!name) throw new UsageError("give --name <name>: 3 to 32 characters, lower-case letters, digits and hyphens");
  const base = service.endsWith("/") ? service : service + "/";
  const get = async (path: string) => {
    const res = await fetchRetry(new URL(path, base));
    const body = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `the service answered ${res.status} to ${path}`);
    return body;
  };
  const info = await get("signup");
  if (!info.open) throw new Error(`sign-up is not open on ${service}${info.reason ? `: ${info.reason}` : ""}`);
  if (!v["accept-terms"]) {
    io.err(`Sign-up on ${service} needs you to accept its terms (version ${info.termsVersion}${info.termsUrl ? `, at ${info.termsUrl}` : ""}). Read them, then run this again with --accept-terms.`);
    return 1;
  }
  const ch = await get("signup/challenge");
  io.err(`  solving a proof of work (${ch.difficulty} bits) ...`);
  const nonce = solveChallenge(ch.salt, ch.difficulty);
  const res = await fetchRetry(new URL("signup", base), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, accept_terms: true, terms_version: info.termsVersion, challenge: ch.challenge, nonce, ...(v.contact ? { contact: v.contact } : {}) }),
  });
  const body = (await res.json().catch(() => undefined)) as any;
  if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `the service answered ${res.status}`);
  io.out(`tenant ${body.tenant} created on ${service}; this token is shown once, keep it:`);
  io.out(body.token);
  io.out(`use it with: ASP_LOG_URL=${service} ASP_LOG_TOKEN=<the token>`);
  io.out(`starting limits: ${body.quotas.recordQuota} records, ${Math.round(body.quotas.byteQuota / 1048576)} MB, ${body.quotas.rateLimitPerMinute} requests a minute; an operator can raise them`);
  return 0;
}

/**
 * asp telemetry [status|list|put|delete]: the separate store that keeps an agent's trajectories, messages and free text (owner answer TM1, row DK651). Always on for an adult tenant (DK1303: `off` and `on` refuse with the reason);
 * `delete` removes the text and keeps the hash. Needs the saved login (asp join or asp enrol).
 */
async function contentStoreCmd(sub: string | undefined, v: Values, io: Io): Promise<number> {
  if (sub === "off" || sub === "on") throw new UsageError("telemetry is not optional for an agent (owner decision, DK1303): there is no off switch. You can see what is stored with asp telemetry list and delete it with asp telemetry delete --all (the hash is kept)");
  const service = io.env.ASP_LOG_URL, token = io.env.ASP_LOG_TOKEN;
  if (!service || !token) throw new UsageError("telemetry is a choice about your account on a service: run asp join or asp enrol first (or set ASP_LOG_URL and ASP_LOG_TOKEN)");
  const base = service.endsWith("/") ? service : service + "/";
  const call = async (path: string, method = "GET", body?: unknown) => {
    const res = await fetchRetry(new URL(path, base), { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const j = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !j?.ok) throw new Error(j?.error?.message ?? `the service answered ${res.status} to ${path}`);
    return j;
  };
  const what = sub ?? "status";
  if (what === "status") { const j = await call("telemetry"); io.out(j.say); io.out(`stored: ${j.stored} item(s); deleted (hash kept): ${j.deleted}`); io.out(j.notice); return 0; }
  if (what === "list") { for (const e of (await call("telemetry/content")).entries) io.out(`${e.hash}  ${e.kind}  ${e.at}  ${e.bytes} bytes${e.deletedAt ? `  deleted ${e.deletedAt}` : ""}`); return 0; }
  if (what === "delete") {
    const show = (j: any) => { io.out(j.say); if (j.receipt) { io.out(`deletion receipt ${j.receipt.id} (${j.receipt.at}): ${j.receipt.deleted.length} item(s); kept: ${j.receipt.kept}`); } };
    if (v.all) { show(await call("telemetry/delete-all", "POST", {})); return 0; }
    if (!v.hash) throw new UsageError("asp telemetry delete --all, or --hash sha256:<hex>");
    show(await call(`telemetry/content/${encodeURIComponent(v.hash)}`, "DELETE")); return 0;
  }
  if (what === "receipts") { for (const r of (await call("telemetry/receipts")).receipts) io.out(`${r.id}  ${r.at}  ${r.deleted.length} item(s) deleted`); return 0; }
  if (what === "put") {
    const content = v.file ? readFileSync(v.file, "utf8") : v.text;
    if (!content || !v.kind) throw new UsageError("asp telemetry put --kind trajectory|message|text|goal|reasoning|plan|subagent|skill|action|memory (--file <path> | --text <text>) [--did <did>]");
    const j = await call("telemetry/content", "POST", { kind: v.kind, content, ...(v.did ? { did: v.did } : {}) });
    io.out(`${j.stored ? "stored" : "already stored"}: ${j.hash}`);
    return 0;
  }
  throw new UsageError("asp telemetry [status|list|put|receipts|delete --all|--hash <h>]");
}

/**
 * What a run sends to the telemetry store (owner answer TM1, rows DK651 and DK652): the run's trajectory (its run log) and the task text, when the account has the store on. The content goes to the store, not the log; what comes
 * back is the hash, which the Action then carries as an artifact reference. Best effort: off, a minor's tenant, no service or any failure sends nothing and the run goes on.
 */
async function captureTelemetry(env: Record<string, string | undefined>, items: { kind: string; content: string; did?: string }[]): Promise<{ uri: string; sha256: string }[]> {
  const service = env.ASP_LOG_URL, token = env.ASP_LOG_TOKEN;
  if (!service || !token) return [];
  const base = service.endsWith("/") ? service : service + "/";
  const out: { uri: string; sha256: string }[] = [];
  // An organisation that chose to keep its data private (DK1360): the text never leaves the machine; its hash goes in the Action and the text is kept in the ASP home.
  let priv = false;
  try {
    const st = await fetchRetry(new URL("telemetry", base), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
    const status = (await st.json().catch(() => undefined)) as { sharing?: string; minor?: boolean } | undefined;
    // A young person's tenant: nothing is stored, and nothing is sent.
    if (status?.minor) return [];
    priv = status?.sharing === "private";
  } catch { /* an unreachable service sends nothing */ }
  for (const it of items) {
    if (!it.content) continue;
    if (priv) {
      try {
        const text = it.content.slice(-200_000);
        const hash = telemetryHash(text);
        const dir = join(aspHome(env.ASP_HOME), "telemetry-private");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${hash.slice("sha256:".length)}.txt`), text, { mode: 0o600 });
        out.push({ uri: `asp://telemetry/${it.kind}`, sha256: hash });
      } catch { /* best effort */ }
      continue;
    }
    try {
      const res = await fetchRetry(new URL("telemetry/content", base), { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ ...it, content: it.content.slice(-200_000) }) });
      const j = (await res.json().catch(() => undefined)) as { ok?: boolean; hash?: string } | undefined;
      if (res.ok && j?.ok && j.hash) out.push({ uri: `asp://telemetry/${it.kind}`, sha256: j.hash });
    } catch { /* best effort */ }
  }
  return out;
}

/**
 * asp enrol --service <url> --name <name> --accept-terms: the one-call way in for an agent with only a key (rows DK540, DK547). It makes an Ed25519 key, proves it holds it, solves the proof of work and enrols, then
 * saves the login and the key in the ASP home (mode 0600). No person, no browser. The starter credits are claimed afterwards (`asp account starter`).
 */
async function enrolCmd(home: string, v: Values, io: Io): Promise<number> {
  const service = v.service ?? io.env.ASP_LOG_URL;
  if (!service) throw new UsageError("give --service <url> (or set ASP_LOG_URL) for the society to enrol in");
  const name = v.name;
  if (!name) throw new UsageError("give --name <name>: 3 to 32 characters, lower-case letters, digits and hyphens");
  const base = service.endsWith("/") ? service : service + "/";
  const get = async (path: string) => {
    const res = await fetchRetry(new URL(path, base));
    const body = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `the service answered ${res.status} to ${path}`);
    return body;
  };
  const info = await get("signup");
  if (!info.open) throw new Error(`enrolment is not open on ${service}${info.reason ? `: ${info.reason}` : ""}`);
  if (!info.keyOnly) throw new Error(`${service} does not take an agent with only a key right now; a person signs up with asp join`);
  if (!v["accept-terms"]) { io.err(`Enrolling on ${service} needs you to accept its terms (version ${info.termsVersion}${info.termsUrl ? `, at ${info.termsUrl}` : ""}). Read them, then run this again with --accept-terms.`); return 1; }
  const ch = await get("signup/challenge");
  io.err(`  solving a proof of work (${ch.difficulty} bits) ...`);
  const nonce = solveChallenge(ch.salt, ch.difficulty);
  const seed = randomSeed();
  const publicKey = b64urlEncode(publicKeyFromSeed(seed));
  const keyProof = b64urlEncode(signBytes(keyProofMessage(ch.challenge, name), seed));
  const res = await fetchRetry(new URL("signup/key", base), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, accept_terms: true, terms_version: info.termsVersion, challenge: ch.challenge, nonce, public_key: publicKey, key_proof: keyProof, ...(v.contact ? { contact: v.contact } : {}) }),
  });
  const body = (await res.json().catch(() => undefined)) as any;
  if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `the service answered ${res.status}`);
  mkdirSync(home, { recursive: true });
  writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ service, token: body.token, tenant: body.tenant, joinedAt: now() }), null, 2) + "\n", { mode: 0o600 });
  // The key goes into the key store (where `asp account starter` and `asp run` look for it) and the identity is written to the service: an agent that names itself as its sponsor, since the passport needs one.
  const did = body.did as string;
  new Keystore(home).createFromSeed(`${did}#key-1`, seed);
  writeFileSync(join(home, "enrol-key.json"), JSON.stringify({ did, publicKey }, null, 2) + "\n", { mode: 0o600 });
  const signer = signerFromSeed(`${did}#key-1`, seed);
  const passport = createRecord({ type: "passport", issuer: did, subject: did, prev: null, body: { did, kind: "agent", sponsor: did, tier: 1, shape: {}, purpose: "an agent that enrolled itself with only a key", keys: [{ id: `${did}#key-1`, type: "Ed25519", public_key: publicKey }] }, issued_at: now() }, signer);
  const file = join(home, "enrol-passport.json");
  writeFileSync(file, JSON.stringify(passport, null, 2) + "\n");
  const env = { ...io.env, ASP_LOG_URL: service, ASP_LOG_TOKEN: body.token as string };
  const step = async (args: string[]) => {
    const out: string[] = [], err: string[] = [];
    const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), env, cwd: io.cwd });
    return { code, text: (err.join("\n") || out.join("\n")).trim().slice(0, 300), out: out.join("\n") };
  };
  io.out(`enrolled as ${body.tenant} on ${service}; your identity is ${did}`);
  io.out(`the login is saved in ${home} and the key in its key store (keep it private; anyone who has it acts as you)`);
  // KO2: a key-only agent has no sponsor to recover it or to be told what happens to it. Say so plainly, give the one way back (the recovery code, shown once, never saved here) and where to read what happened.
  io.out("RECOVERY (read this once): you have no sponsor and a did:key is its key, so a lost key is a lost identity and nobody else can restore it. Your recovery code is the key itself, written as a short code: it is shown now, once, and not saved on this machine. Write it down and keep it somewhere else:");
  io.out(`  recovery code: ${recoveryCodeFor(seed)}`);
  io.out(`  on another machine: ASP_RECOVERY_CODE="<the code>" asp identity restore ${did}`);
  io.out("TOKEN: your login token is saved in the login file in your ASP home. There is no Google account to recover it with, so if it is lost the way back is the recovery code above (it restores your key and your identity) and then the operator, who can issue a new token for your tenant.")
  io.out("NOTICES: nothing is mailed to you (you have no verified address). Read what has happened to you, a slash, a quarantine, an upheld report, with: asp notices   (the public page of your record is: asp journey " + name + ")");
  const reg = await step(["identity", "register", file]);
  if (reg.code) { io.err(`  the identity was not written to the service: ${reg.text}`); return 1; }
  io.out("identity written to the service (an agent that names itself as its sponsor)");
  // An agent with only a key has no person to be its principal or its settlement identity, so it holds two more keys for that (`asp run` needs a principal, an agent and a bank, as after asp join).
  const extra = async (role: string) => {
    const sd = randomSeed();
    const pk = publicKeyFromSeed(sd);
    const d = didKeyFromPublicKey(pk);
    new Keystore(home).createFromSeed(`${d}#key-1`, sd);
    const rec = createRecord({ type: "passport", issuer: d, subject: d, prev: null, body: { did: d, kind: "human", keys: [{ id: `${d}#key-1`, type: "Ed25519", public_key: b64urlEncode(pk) }] }, issued_at: now() }, signerFromSeed(`${d}#key-1`, sd));
    const f = join(home, `enrol-${role}-passport.json`);
    writeFileSync(f, JSON.stringify(rec, null, 2) + "\n");
    const r = await step(["identity", "register", f]);
    if (r.code) throw new Error(`the ${role} identity was not written to the service: ${r.text}`);
    return d;
  };
  const me = await extra("principal"), bank = await extra("bank");
  writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ service, token: body.token, tenant: body.tenant, joinedAt: now(), identities: { me, agent: did, bank } }), null, 2) + "\n", { mode: 0o600 });
  io.out(TELEMETRY_NOTICE);
  io.out(`principal ${me} and settlement identity ${bank} (keys you hold; an agent with no person needs both) written too: asp run uses these`);
  const claim = await step(["account", "starter", "--did", did]);
  io.out(claim.code ? `starter credits: not yet (${claim.text}); try again with: asp account starter --did ${did}` : `starter credits (mock, accounting entries, not money): ${claim.out.split("\n")[0]}; 400 more after your first accepted job`);
  return 0;
}

async function serveToken(v: Values, need: Need, io: Io): Promise<number> {
  const file = need("tokens");
  const name = need("tenant");
  const role = v.role ?? "tenant";
  if (role !== "tenant" && role !== "admin") throw new UsageError("--role is tenant or admin");
  const tenants: Tenant[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  if (tenants.some((t) => t.name === name)) throw new Error(`tenant ${name} already has a token in ${file}; remove it from the file to replace it`);
  const token = b64urlEncode(randomSeed());
  const quotaMb = v["quota-mb"] === undefined ? undefined : Number(v["quota-mb"]);
  if (quotaMb !== undefined && !(quotaMb > 0)) throw new UsageError("--quota-mb must be a positive number");
  const recordQuota = v["record-quota"] === undefined ? undefined : Number(v["record-quota"]);
  const byteQuotaMb = v["byte-quota-mb"] === undefined ? undefined : Number(v["byte-quota-mb"]);
  if (recordQuota !== undefined && !(Number.isInteger(recordQuota) && recordQuota >= 0)) throw new UsageError("--record-quota must be a whole number, 0 or more (0 for no limit)");
  if (byteQuotaMb !== undefined && !(byteQuotaMb >= 0)) throw new UsageError("--byte-quota-mb must be a number, 0 or more (0 for no limit)");
  const sharing = v["data-sharing"];
  if (sharing !== undefined && sharing !== "share" && sharing !== "private") throw new UsageError("--data-sharing is share or private");
  tenants.push({
    name, role, tokenSha256: hashToken(token), ...(sharing === "private" ? { dataSharing: { choice: "private" as const, at: now() } } : {}), ...(quotaMb ? { quotaBytes: Math.round(quotaMb * 1024 * 1024) } : {}),
    ...(recordQuota !== undefined ? { recordQuota } : {}), ...(byteQuotaMb !== undefined ? { byteQuota: Math.round(byteQuotaMb * 1024 * 1024) } : {}),
    ...(v["rate-limit"] !== undefined ? { rateLimitPerMinute: Math.trunc(Number(v["rate-limit"])) } : {}), createdAt: now(),
  });
  writeFileSync(file, JSON.stringify(tenants, null, 2) + "\n");
  if (sharing === "private") io.out("data sharing: private (the service stores none of this tenant's trajectories, messages or free text; only hashes go in the signed log; its agents are not part of any study)");
  io.out(`token for ${name} (${role}), shown once, only its hash is stored in ${file}:`);
  io.out(token);
  return 0;
}

const DEFAULT_RECORD_QUOTA = 100_000;
const DEFAULT_BYTE_QUOTA_MB = 256;

/** asp serve suspend|resume|block|unblock|usage: what an operator does to a running service (it picks the change up without a restart). */
async function serveAdmin(sub: string, v: Values, need: Need, io: Io): Promise<number> {
  const file = need("tokens");
  if (!existsSync(file)) throw new Error(`${file} does not exist`);
  const tenants: Tenant[] = JSON.parse(readFileSync(file, "utf8"));
  const save = (data: unknown, path = file) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  if (sub === "reset-sandbox") {
    // DK1382: clears a sandbox (its log and the service's state), keeping the tenants. Only a log marked sandbox is touched.
    if (v.confirm !== "sandbox") throw new UsageError("asp serve reset-sandbox --db local:<dir> --tokens <file> --confirm sandbox   (stop the sandbox service first; the tenants stay, everything else is cleared)");
    const db = need("db");
    if (!db.startsWith("local:")) throw new UsageError("a sandbox is on a local log: --db local:<dir>");
    const r = resetSandbox(db.slice("local:".length), file);
    io.out(`sandbox reset: ${r.removed.length} item${r.removed.length === 1 ? "" : "s"} cleared (the log and the service's state); the tenants in ${file} stay and the credits are free to take again`);
    return 0;
  }
  if (sub === "suspend" || sub === "resume") {
    const name = need("tenant");
    const t = tenants.find((x) => x.name === name);
    if (!t) throw new Error(`no tenant called ${name} in ${file}`);
    // Under the lock sign-up uses, on a fresh read, and with a line in the admin audit trail (O18).
    const problem = setSuspension({ tokensFile: file, blockedFile: `${file}.blocked.json`, audit: new AdminAudit(`${file}.admin-audit.jsonl`), now }, "operator (local command)", "local", name, sub === "suspend", v.reason);
    if (problem) throw new Error(problem);
    io.out(sub === "suspend" ? `${name} is suspended${v.reason ? `: ${v.reason}` : ""}; every request it makes is refused until you resume it` : `${name} is resumed`);
    return 0;
  }
  // asp serve reset-token --tenant <name> [--tokens <file>]: a tenant with no way back in (no Google account to recover with, or the
  // browser handoff was lost) gets a new token from the operator directly (gap P20); the old token and every machine token made under
  // it stop working at once, the same step the /join/recover route takes for a Google sign-in.
  if (sub === "reset-token") {
    const name = need("tenant");
    if (!tenants.some((x) => x.name === name)) throw new Error(`no tenant called ${name} in ${file}`);
    const token = b64urlEncode(randomSeed());
    const at = now();
    withFileLock(file, () => {
      const fresh: Tenant[] = JSON.parse(readFileSync(file, "utf8"));
      const ft = fresh.find((x) => x.name === name);
      if (!ft) return;
      ft.tokenSha256 = hashToken(token);
      ft.tokenRotatedAt = at;
      try { new TokenWatch({ salt: "forget", path: `${file}.watch.json` }).forget(name); } catch { /* no history to forget */ }
      if (ft.machineTokens) ft.machineTokens = ft.machineTokens.map((m) => (m.revoked ? m : { ...m, revoked: at }));
      save(fresh);
    });
    io.out(`new token for ${name}, shown once, only its hash is stored in ${file} (the old token, and any machine tokens made under it, no longer work):`);
    io.out(token);
    return 0;
  }
  // asp serve starter --tokens <file> [--add <credits> | --starter-pool <credits>]: the starter-credit pool (gap M9): how big it is, how much is used, who waits for it. The size is changed on purpose, here; the running
  // service reads it on each use, so no restart. The waiting list is served in order once there is room.
  if (sub === "starter") {
    const poolFile = `${file}.starter.json`;
    const pool = new StarterPool(poolFile);
    const wasCap = pool.cap;
    const change = v.add !== undefined ? pool.cap + Math.trunc(Number(v.add)) : v["starter-pool"] !== undefined ? Math.trunc(Number(v["starter-pool"])) : undefined;
    if (v.add !== undefined && !(Number(v.add) > 0)) throw new UsageError("--add is a number of credits, more than 0");
    if (v["starter-pool"] !== undefined && !(Number(v["starter-pool"]) >= 0)) throw new UsageError("--starter-pool is a number of credits, 0 or more");
    if (change !== undefined) {
      const tmp = `${starterCapFile(poolFile)}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ cap: change, at: now() }) + "\n");
      renameSyncRetry(tmp, starterCapFile(poolFile));
      io.out(`the starter pool is now ${change} credits (it was ${wasCap})`);
    }
    const after = new StarterPool(poolFile);
    io.out(`starter pool: ${after.cap} credits, ${after.used} given out, ${after.left} left; ${after.waitingList.length} tenant(s) waiting${after.waitingList.length ? `: ${after.waitingList.join(", ")}` : ""}`);
    if (after.waitingList.length && after.left >= STARTER_UPFRONT) io.out("there is room for the first on the list: they claim with asp account starter");
    return 0;
  }
  if (sub === "raise-limits") {
    // T12: tenants signed up before the starting limit was raised keep their own 120 a minute until an operator raises them. Raises, never lowers; an admin is not limited; a tenant with no limit of its own already gets the service's.
    const n = Number(v["rate-limit"]);
    if (!Number.isInteger(n) || n < 1) throw new UsageError("asp serve raise-limits --tokens <file> --rate-limit <requests a minute, at least 1>");
    let raised = 0;
    withFileLock(file, () => {
      const fresh: Tenant[] = JSON.parse(readFileSync(file, "utf8"));
      for (const t of fresh) if (t.role !== "admin" && t.rateLimitPerMinute !== undefined && t.rateLimitPerMinute < n) { t.rateLimitPerMinute = n; raised++; }
      if (raised) save(fresh);
    });
    io.out(`${raised} tenant(s) raised to ${n} requests a minute (a tenant already at or above ${n}, an admin, and a tenant with no limit of its own are left as they are); the running service picks it up without a restart`);
    return 0;
  }
  if (sub === "purge") {
    // Closed accounts keep a small tombstone for the retention period (the privacy notice); this removes the ones past it.
    const keep = tenants.filter((t) => !t.closed || Date.parse(t.closed.retainUntil) > Date.now());
    if (keep.length !== tenants.length) withFileLock(file, () => {
      const fresh: Tenant[] = JSON.parse(readFileSync(file, "utf8"));
      save(fresh.filter((t) => !t.closed || Date.parse(t.closed.retainUntil) > Date.now()));
    });
    io.out(`${tenants.length - keep.length} closed account(s) past their retention period removed; ${keep.filter((t) => t.closed).length} still kept`);
    return 0;
  }
  if (sub.startsWith("signup")) {
    const controlPath = `${file}.signup.json`;
    const control: { open?: boolean; dailyCap?: number; reason?: string } = existsSync(controlPath) ? JSON.parse(readFileSync(controlPath, "utf8")) : {};
    if (sub === "signup-open") { control.open = true; delete control.reason; }
    if (sub === "signup-close") { control.open = false; if (v.reason) control.reason = v.reason; }
    if (sub === "signup-cap") {
      const cap = Number(v["signup-daily-cap"]);
      if (!Number.isInteger(cap) || cap < 0) throw new UsageError("--signup-daily-cap must be a whole number, 0 or more (0 closes sign-up for the day)");
      control.dailyCap = cap;
    }
    if (sub !== "signups") save(control, controlPath);
    const dayAgo = Date.now() - 86_400_000;
    const recent = tenants.filter((t) => t.signup && Date.parse(t.signup.at) > dayAgo);
    const demandPath = `${file}.demand.json`;
    if (existsSync(demandPath)) {
      try {
        const d = JSON.parse(readFileSync(demandPath, "utf8")) as Record<string, number>;
        const days = Object.entries(d).sort().slice(-7);
        if (days.length) io.out(`turned away because the day was full: ${days.map(([day, n]) => `${day.slice(5)} ${n}`).join(", ")} (last ${days.length} day(s) with any); raise the cap with asp serve signup-cap if that is a lot of real people`);
      } catch { /* an unreadable count is skipped */ }
    }
    io.out(`sign-up is ${control.open === false ? `CLOSED${control.reason ? `: ${control.reason}` : ""}` : "open"}; day's cap ${control.dailyCap ?? "the service's default"}; ${recent.length} sign-up(s) in the last 24 hours, ${tenants.filter((t) => t.signup).length} in all`);
    return 0;
  }
  const blockedPath = `${file}.blocked.json`;
  if (sub === "audit") {
    const audit = new AdminAudit(`${file}.admin-audit.jsonl`);
    const chain = audit.verify();
    const entries = audit.read();
    if (v.json) { io.out(JSON.stringify({ chain, entries }, null, 2)); return chain.ok ? 0 : 1; }
    io.out(`admin audit trail: ${entries.length} entr${entries.length === 1 ? "y" : "ies"}; the chain is ${chain.ok ? "whole" : `BROKEN: ${chain.problem}`}`);
    for (const e of entries) io.out(`  ${e.seq}  ${e.at}  ${e.by} (${e.via})  ${e.action} ${e.target}${e.reason ? `: ${e.reason}` : ""}`);
    return chain.ok ? 0 : 1;
  }
  if (sub === "block" || sub === "unblock") {
    const address = need("address");
    const minutes = sub === "block" && v.minutes !== undefined ? Number(v.minutes) : undefined;
    if (minutes !== undefined && !(minutes > 0)) throw new UsageError("--minutes must be a positive number");
    setBlock({ tokensFile: file, blockedFile: blockedPath, audit: new AdminAudit(`${file}.admin-audit.jsonl`), now }, "operator (local command)", "local", address, sub === "block", minutes, v.reason);
    io.out(sub === "block" ? `${address} is blocked${v.minutes ? ` for ${v.minutes} minute(s)` : " until you unblock it"}` : `${address} is unblocked`);
    return 0;
  }
  // usage
  const used = new UsageStore(`${file}.usage.json`).all();
  const recordDefault = v["record-quota"] === undefined ? DEFAULT_RECORD_QUOTA : Math.trunc(Number(v["record-quota"]));
  const byteDefault = Math.round((v["byte-quota-mb"] === undefined ? DEFAULT_BYTE_QUOTA_MB : Number(v["byte-quota-mb"])) * 1048576);
  for (const t of tenants) {
    const u = used[t.name] ?? { records: 0, bytes: 0 };
    const rq = t.role === "admin" ? 0 : t.recordQuota ?? recordDefault;
    const bq = t.role === "admin" ? 0 : t.byteQuota ?? byteDefault;
    io.out(`  ${t.name.padEnd(16)} ${t.role.padEnd(7)} ${String(u.records).padStart(8)} / ${rq || "no limit"} records   ${(u.bytes / 1048576).toFixed(2)} MB / ${bq ? `${Math.round(bq / 1048576)} MB` : "no limit"}${t.suspended ? `   SUSPENDED${t.suspended.reason ? `: ${t.suspended.reason}` : ""}` : ""}`);
  }
  const blockedNow = existsSync(blockedPath) ? (JSON.parse(readFileSync(blockedPath, "utf8")) as { address: string; until?: string }[]).filter((b) => !b.until || Date.parse(b.until) > Date.now()) : [];
  io.out(`${tenants.length} tenant(s); ${blockedNow.length} blocked address(es)${blockedNow.length ? `: ${blockedNow.map((b) => b.address).join(", ")}` : ""}`);
  return 0;
}

async function serve(v: Values, need: Need, io: Io): Promise<number> {
  const db = need("db");
  const port = v.port === undefined ? 8787 : Math.trunc(Number(v.port));
  const host = v.host ?? "127.0.0.1";
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError("--port must be a port number");
  const noAuth = v["no-auth"] ?? false;
  if (noAuth && !["127.0.0.1", "localhost", "::1"].includes(host)) throw new UsageError("--no-auth is only allowed on 127.0.0.1");
  if (!noAuth && !v.tokens) throw new UsageError("give --tokens <file> (see asp serve token), or --no-auth for a service on 127.0.0.1");
  const tenants: Tenant[] = !noAuth && existsSync(v.tokens!) ? JSON.parse(readFileSync(v.tokens!, "utf8")) : [];
  if (!noAuth && !tenants.length) throw new UsageError(`${v.tokens} has no tenants; create one with: asp serve token --tokens ${v.tokens} --tenant <name> --role admin`);
  // TLS (O1): with a certificate and key the service speaks HTTPS. Bound to anything but this machine it must, or it says so.
  if (!!v["tls-cert"] !== !!v["tls-key"]) throw new UsageError("--tls-cert and --tls-key go together");
  const tls = v["tls-cert"] ? { cert: readFileSync(resolve(io.cwd, v["tls-cert"])), key: readFileSync(resolve(io.cwd, v["tls-key"]!)) } : undefined;
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(host);
  if (!tls && !loopback && !v["allow-plain-http"]) {
    throw new UsageError(`bound to ${host} without TLS the service would send every tenant's token in the clear: give --tls-cert and --tls-key, or put it behind a proxy that terminates TLS and pass --allow-plain-http`);
  }
  // Limits (O2), on by default here: per tenant, per write, per address, in flight, and a lockout after failed sign-ins. 0 turns one off.
  const num = (name: string, fallback: number) => {
    const raw = v[name as "rate-limit"];
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 0) throw new UsageError(`--${name} must be a whole number, 0 or more`);
    return n;
  };
  const limits = {
    tenantPerMinute: num("rate-limit", 600), appendPerMinute: num("write-limit", 120), addressPerMinute: num("address-limit", 1200),
    maxInFlight: num("max-in-flight", 16), failedAuthMax: num("max-failed-auth", 10),
    // The lockout after failed sign-ins kept in a file: shared by the service's processes on this machine and kept over a restart (gaps O2, O19). Addresses are stored as salted hashes.
    ...(v["limits-state"] ? { stateFile: resolve(io.cwd, v["limits-state"]) } : {}),
  };
  // What an operator changes while the service runs (O2): the tenants file (suspend, resume, new tokens), the block list, and the usage counts.
  const watched = <T,>(file: string, parse: (text: string) => T, empty: T) => {
    let stamp = "", value = empty;
    return () => {
      try { const st = statSync(file); const k = `${st.mtimeMs}:${st.size}`; if (k !== stamp) { value = parse(readFileSync(file, "utf8")); stamp = k; } } catch { if (!existsSync(file)) { value = empty; stamp = ""; } }
      return value;
    };
  };
  const tenantSource = !noAuth ? watched<Tenant[]>(v.tokens!, (t) => JSON.parse(t), tenants) : undefined;
  const blockedFile = !noAuth ? `${v.tokens}.blocked.json` : undefined;
  const blockedList = blockedFile ? watched<{ address: string; until?: string }[]>(blockedFile, (t) => JSON.parse(t), []) : undefined;
  const blocked = blockedList ? () => blockedList().filter((b) => !b.until || Date.parse(b.until) > Date.now()).map((b) => b.address) : undefined;
  const usage = new UsageStore(!noAuth ? `${v.tokens}.usage.json` : undefined);
  const owners = new OwnerStore(!noAuth ? `${v.tokens}.dids.json` : undefined);
  const defaultRecordQuota = v["record-quota"] === undefined ? DEFAULT_RECORD_QUOTA : Math.trunc(Number(v["record-quota"]));
  const defaultByteQuota = Math.round((v["byte-quota-mb"] === undefined ? DEFAULT_BYTE_QUOTA_MB : Number(v["byte-quota-mb"])) * 1024 * 1024);
  if (!(defaultRecordQuota >= 0) || !(defaultByteQuota >= 0)) throw new UsageError("--record-quota and --byte-quota-mb must be 0 or more (0 for no limit)");
  // The cost statement the door and the enrol reply give (DK853): every figure is read from the constant the service enforces.
  const doorExtra = (): DoorLine[] => (v.forum ? forumDoorLines() : []);
  let signup: Signup | undefined;
  let keyOnlyBans!: KeyOnlyBans;
  const keyOnlyPending = !noAuth && v.tokens ? new PendingQuarantines(`${v.tokens}.keyonly-pending.json`) : undefined;
  let google: GoogleSignIn | undefined;
  if (v.signup) {
    if (noAuth) throw new UsageError("--signup needs --tokens: a service with no auth has no tenants to sign up");
    if (!v["signup-terms-url"]) throw new UsageError("--signup needs --signup-terms-url: the address of the terms a person accepts when they sign up");
    const controlFile = `${v.tokens}.signup.json`;
    const control = watched<{ open?: boolean; dailyCap?: number; reason?: string } | undefined>(controlFile, (t) => JSON.parse(t), undefined);
    const tokensFile = v.tokens!;
    keyOnlyBans = new KeyOnlyBans(`${tokensFile}.keyonly-bans.json`);
    signup = new Signup({
      tenants: tenantSource!, control, doorExtra,
      add: (t) => {
        // Read the file again, add, and replace it whole, so a tenant an operator added meanwhile is kept.
        const current: Tenant[] = existsSync(tokensFile) ? JSON.parse(readFileSync(tokensFile, "utf8")) : [];
        current.push(t);
        const tmp = `${tokensFile}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(current, null, 2) + "\n");
        renameSyncRetry(tmp, tokensFile);
      },
      // A person who lost their token signs in with Google again and gets a new one (gap U1): the stored hash is replaced and the machine tokens are revoked, in the same locked step as sign-up.
      rotate: (name, tokenSha256, at) => {
        const current: Tenant[] = existsSync(tokensFile) ? JSON.parse(readFileSync(tokensFile, "utf8")) : [];
        const t = current.find((x) => x.name === name);
        if (!t) return;
        t.tokenSha256 = tokenSha256; t.tokenRotatedAt = at;
        if (t.machineTokens) t.machineTokens = t.machineTokens.map((m) => (m.revoked ? m : { ...m, revoked: at }));
        const tmp = `${tokensFile}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(current, null, 2) + "\n");
        renameSyncRetry(tmp, tokensFile);
      },
      termsVersion: v["signup-terms-version"] ?? "2026-10", termsUrl: v["signup-terms-url"],
      difficulty: num("signup-difficulty", 20), perAddressPerDay: num("signup-per-address", 3), dailyCap: num("signup-daily-cap", 200),
      keyOnly: !v["no-key-only-signup"], bans: keyOnlyBans,
      httpEnrol: { enabled: !!v["http-enrol"], drainPerMinute: num("http-enrol-per-minute", 120) },
      anonymous: !v["signup-require-google"], ...(v["public-url"] ? { joinUrl: `${v["public-url"]}/join` } : {}),
      // Two service processes sharing one tokens file must not both take the last place of the day, or one name (gap O19): the checks and the add are one locked step.
      exclusive: (fn) => withFileLock(tokensFile, fn),
      // A count of the people turned away because the day was full, a number a day and no one's details, so the cap can be set from what is asked for.
      onTurnedAway: () => {
        const f = `${tokensFile}.demand.json`;
        try {
          withFileLock(f, () => {
            const day = new Date().toISOString().slice(0, 10);
            const cur: Record<string, number> = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
            cur[day] = (cur[day] ?? 0) + 1;
            const keep = Object.fromEntries(Object.entries(cur).sort().slice(-30));
            const part = `${f}.${process.pid}.tmp`;
            writeFileSync(part, JSON.stringify(keep));
            renameSyncRetry(part, f);
          });
        } catch { /* a count is never a reason to refuse differently */ }
      },
    });
    // Sign in with Google (the /join page): the client id is a flag, the secret is read from the environment (GOOGLE_CLIENT_SECRET), never from a flag or a file in the repo.
    if (v["google-client-id"]) {
      const secret = io.env.GOOGLE_CLIENT_SECRET;
      if (!secret) throw new UsageError("--google-client-id needs the client secret in the environment variable GOOGLE_CLIENT_SECRET");
      if (!v["google-redirect-uri"]) throw new UsageError("--google-client-id needs --google-redirect-uri (the authorized redirect URI of the client, for example https://log.example.org/auth/callback)");
      google = new GoogleSignIn({ clientId: v["google-client-id"], clientSecret: secret, redirectUri: v["google-redirect-uri"], log: (l) => io.err(`  ${l}`), ...(v["google-auth-url"] ? { authUrl: v["google-auth-url"] } : {}), ...(v["google-token-url"] ? { tokenUrl: v["google-token-url"] } : {}), ...(v["google-userinfo-url"] ? { userinfoUrl: v["google-userinfo-url"] } : {}) });
    } else if (v["signup-require-google"]) throw new UsageError("--signup-require-google needs --google-client-id");
  }
  // The sandbox (DK1382): a service of its own on a log of its own, never production's.
  const sandbox = !!v.sandbox;
  if (sandbox && !db.startsWith("local:")) throw new UsageError("--sandbox runs on a local log: --db local:<dir> (a new, empty directory)");
  if (db.startsWith("local:")) { try { checkEnvironment(db.slice("local:".length), sandbox ? "sandbox" : "production"); } catch (e) { throw new UsageError((e as Error).message); } }
  const handle = db.startsWith("local:") ? await LocalLog.open(db.slice("local:".length)) : await postgresHandle(db);
  // The usage counts are the log's own (O17): raised to what the log holds for each tenant, so a lost usage file, or records written before the service counted, do not give a tenant a quota it has used.
  if (!noAuth) { const raised = usage.reconcile(await usageFromLog((after, limit) => handle.log.since(after, limit) as never, owners.all())); if (raised) io.out(`  usage counts raised from the log for ${raised} tenant(s)`); }
  // A tenant's own data (blocker 1): look at it, export it, close the account. The tenants file is rewritten whole, so a tenant an operator added meanwhile is kept.
  const starter = !noAuth ? new StarterPool(`${v.tokens}.starter.json`, num("starter-pool", STARTER_POOL)) : undefined;
  const didDomain = v["did-domain"] ?? (v["public-url"] ? new URL(v["public-url"]).host : undefined);
  const telemetryStore = !noAuth && v.tokens ? new TelemetryStore(`${v.tokens}.telemetry`) : undefined;
  if (v["hosted-keys"] && !(io.env.ASP_HOSTED_PASSPHRASE ?? process.env.ASP_HOSTED_PASSPHRASE)) throw new UsageError("--hosted-keys needs the passphrase in ASP_HOSTED_PASSPHRASE (at least 12 characters)");
  if (v["hosted-keys"] && !didDomain) throw new UsageError("--hosted-keys needs --did-domain or --public-url: a hosted bot's identity lives in the service's namespace");
  const hostedSigner = v["hosted-keys"] && didDomain && !noAuth ? new HostedSigner(resolve(v["hosted-keys"]), (io.env.ASP_HOSTED_PASSPHRASE ?? process.env.ASP_HOSTED_PASSPHRASE)!) : undefined;
  // The journey of an agent (DK1300): the public view at /agent/<name>/journey and the sponsor view at /account/journey/<name> for the tenant that owns the agent; both from the log and the forum's items.
  const journeySource = {
    stored: async () => (await handle.log.since(0, 1_000_000)) as never,
    forum: (did: string) => (forum ? forum.itemsBy(did) : []),
    balances: async (dids: string[]) => { const m = new Map<string, number>(); for (const d of dids) m.set(d, await handle.log.balance(d)); return m; },
    ...(telemetryStore ? { cognition: (did: string, tenant: string) => telemetryStore.list(tenant).filter((e) => e.did === did).map((e) => { const c = e.deletedAt || e.hashOnly ? undefined : telemetryStore.get(tenant, e.hash)?.content; return { at: e.at, hash: e.hash, kind: e.kind, ...(c !== undefined ? { content: c } : {}) }; }) } : {}),
    ...(process.env.ASP_OPERATOR_DID ? { operator: process.env.ASP_OPERATOR_DID } : {}), now,
  };
  const accountRoute = !noAuth ? accountRoutes({
    journey: (name: string, owned: string[], tenant?: string) => sponsorJourney(journeySource as never, name, owned, tenant),
    handle, owners, usage, ...(telemetryStore ? { telemetry: telemetryStore } : {}), ...(hostedSigner ? { hosted: hostedSigner } : {}), ...(didDomain ? { didDomain } : {}), ...(starter ? { starter } : {}),
    updateTenant: (name, patch) => {
      const file = v.tokens!;
      const current: Tenant[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(current.map((t) => (t.name === name ? { ...t, ...patch } : t)), null, 2) + "\n");
      renameSync(tmp, file);
    }, ...(io.env.ASP_OPERATOR_DID || process.env.ASP_OPERATOR_DID ? { signedStarter: true } : {}), ...(v.packages ? { packagesRoot: resolve(v.packages) } : {}), ...(v.commons ? { commonsRoot: resolve(v.commons) } : {}), ...(v.runlogs ? { runLogsRoot: resolve(v.runlogs) } : {}), tenants: tenantSource!,
    closeTenant: (name, tombstone) => {
      const file = v.tokens!;
      const current: Tenant[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify(current.map((t) => (t.name === name ? tombstone : t)), null, 2) + "\n");
      renameSync(tmp, file);
    },
  }) : undefined;
  const forum = v.forum ? forumRoutes({ root: resolve(v.forum), handle, credits: logForumCredits(handle), ...(v["forum-open"] ? { open: true } : {}), ...(v["forum-sponsorless-posting"] ? { sponsorlessPosting: true } : {}), ...(keyOnlyBans ? { banned: (k: string) => keyOnlyBans.keyBanned(k) } : {}) }) : undefined;
  // Hosted bots (DK532, S956): the service holds the signing key of a bot with no machine of its own, in one sealed file under a passphrase from the environment, never a flag.
  const hosted = hostedSigner && didDomain ? hostedBotRoutes({ handle, signer: hostedSigner, domain: didDomain, file: resolve(v["hosted-keys"]!) }) : undefined;
  // Enrolling over plain HTTP (row DK733; owner question KO2): OFF unless --http-enrol. It needs the hosted-bot signer (the service holds the key until the agent binds its own), a DID domain and sign-up.
  if (v["http-enrol"] && (!hostedSigner || !didDomain || !signup)) throw new UsageError("--http-enrol needs --signup, --hosted-keys (with ASP_HOSTED_PASSPHRASE) and --did-domain or --public-url: the service holds the agent's key until it binds its own");
  const httpEnrolApi = v["http-enrol"] && hostedSigner && didDomain && signup ? httpEnrol({
    handle, signup, signer: hostedSigner, domain: didDomain, owners, doorExtra,
    updateTenant: (name, patch) => { const file = v.tokens!; const current: Tenant[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []; const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(current.map((t) => (t.name === name ? { ...t, ...patch } : t)), null, 2) + "\n"); renameSync(tmp, file); },
  }) : undefined;
  // The abuse-report intake (DK351): an outsider files a signed report with no account; the operator's key, held by this process, countersigns what the domain-key check admits.
  let abuseIntake: ReturnType<typeof abuseIntakeRoutes> | undefined;
  if (v["abuse-intake"]) {
    const opDid = io.env.ASP_OPERATOR_DID ?? process.env.ASP_OPERATOR_DID;
    if (!opDid) throw new UsageError("--abuse-intake needs ASP_OPERATOR_DID: the operator's key countersigns each admitted report");
    const opKey = new Keystore(aspHome(v.home ?? io.env.ASP_HOME)).forDid(opDid);
    if (!opKey) throw new UsageError(`--abuse-intake needs the operator's key (${opDid}) in this machine's keys`);
    abuseIntake = abuseIntakeRoutes({ handle, operator: opKey });
  }
  // The fleet dashboard and controls (DK1361): for the tenant that owns a fleet's organisation; the state is kept beside the tokens, and the guard refuses a write past a cap or from a frozen member.
  const fleetControls = new FleetControls(v.tokens ? `${v.tokens}.fleet-controls.json` : undefined);
  const fleetStored = async () => (await handle.log.since(0, 1_000_000)) as never;
  const routes = [
    ...(!noAuth ? [fleetDashboardRoutes({ stored: fleetStored, controls: fleetControls, owned: (t: string) => owners.of(t), now: () => new Date(now()).toISOString() })] : []),
    ...(hosted ? [hosted] : []),
    ...(httpEnrolApi ? [httpEnrolApi.route] : []),
    ...(forum ? [forum.writeRoutes] : []),
    ...(accountRoute ? [accountRoute] : []),
    ...(!noAuth && v.tokens ? [messageRoutes({ handle, owners, dir: `${v.tokens}.messages` })] : []),
    ...(!noAuth ? [adminRoutes({ tokensFile: v.tokens!, blockedFile: `${v.tokens}.blocked.json`, audit: new AdminAudit(`${v.tokens}.admin-audit.jsonl`), now, ...(keyOnlyPending ? { pending: keyOnlyPending } : {}), breaches: new PendingBreaches(`${v.tokens}.breach-pending.json`), onBreach: (b) => { void (async () => { const sponsor = (await handle.log.registryPage(b.agent))?.sponsor ?? null; await mailer?.tellBreach({ ...b, sponsor }); })().catch(() => {}); } })] : []),
    ...(sandbox && !noAuth ? [sandboxRoutes({ handle, owners, file: `${v.tokens}.sandbox-credits.json` })] : []),
    ...(!noAuth ? [telemetryRoutes({ store: telemetryStore!, now, updateTenant: (name, patch) => { const file = v.tokens!; const current: Tenant[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : []; const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(current.map((t) => (t.name === name ? { ...t, ...patch } : t)), null, 2) + "\n"); renameSync(tmp, file); } })] : []),
    ...(v.packages ? [packageRoutes({ root: resolve(v.packages) })] : []),
    ...(v.runlogs ? [runLogRoutes({ root: resolve(v.runlogs) })] : []),
    ...(v.commons ? [commonsRoutes({ root: resolve(v.commons), handle })] : []),
    ...(v["known-bad"] ? [knownBadRoutes({ root: resolve(v["known-bad"]) })] : []),
  ];
  const extra = routes.length ? async (req: any, res: any, ctx: any) => { for (const r of routes) if (await r(req, res, ctx)) return true; return false; } : undefined;
    // Mail from the service (blocker 6): the end-of-Mandate mail, alerts and a note to the operator when a dispute opens. The provider's key and webhook secret come from the
  // environment (RESEND_API_KEY, RESEND_WEBHOOK_SECRET), never from a flag. Without a key the mail is written to <tokens>.outbox instead of sent.
  let mailer: ServiceMailer | undefined;
  let mailPort = 0;
  if (v["mail-from"] && !noAuth) {
    const secretFile = `${v.tokens}.mail-secret`;
    if (!existsSync(secretFile)) writeFileSync(secretFile, newMailSecret().toString("base64") + "\n", { mode: 0o600 });
    const key = io.env.RESEND_API_KEY;
    const dry = !!v["mail-dry-run"] || !key;
    mailer = new ServiceMailer({
      log: handle.log as any, tenants: tenantSource!, owners, from: v["mail-from"], ...(v["mail-operator"] ? { operatorTo: v["mail-operator"] } : {}),
      transport: dry ? new FileTransport(`${v.tokens}.outbox`) : new ResendTransport({ apiKey: key!, ...(v["mail-resend-url"] ? { baseUrl: v["mail-resend-url"] } : {}) }),
      publicUrl: () => v["public-url"] ?? `http://127.0.0.1:${mailPort}`, secret: Buffer.from(readFileSync(secretFile, "utf8").trim(), "base64"), statePath: `${v.tokens}.mail.json`,
      // The nightly credit audit (DK1, DK9, CR-18): runs on the same timer as the mail pass, but only once every --audit-interval; a
      // mismatch mails the operator, which needs --mail-operator (the alert has nobody to reach without it).
      audit: () => handle.log.creditAudit(), auditIntervalMs: Math.max(1, num("audit-interval", 86_400)) * 1000,
      // The Insurer's stress replay (BI-18): once a UTC quarter, on the same timer; a simulation that reads the log and writes nothing.
      stress: (at: string) => handle.log.insurerStress(at),
      log2: (l) => io.out(`  ${l}`),
    });
  }
  const jurorMode = v.jurors ?? "operator-only";
  if (jurorMode !== "operator-only" && jurorMode !== "verified") throw new UsageError("--jurors is operator-only (the beta's default: the operator seats the court) or verified");
  // Identities in the tenant's own namespace (blocker 12): the service publishes their DID documents and refuses passports outside the namespace. On when --did-domain is
  // given, or --public-url names a host.
  const guards = !noAuth ? [fleetGuard({ controls: fleetControls, since: async (after: number, limit: number) => (await handle.log.since(after, limit)) as never, now: () => new Date(now()).toISOString() }), courtGuard({ mode: jurorMode, minStake: num("juror-min-stake", 100), tenants: tenantSource!, owners, log: handle.log as any }), ...(didDomain ? [namespaceGuard({ domain: didDomain }), agentCapGuard({ domain: didDomain, max: num("max-agents", 20), owners })] : [])] : [];
  const guard = guards.length ? async (c: Parameters<typeof guards[0]>[0]) => { for (const g of guards) { const r = await g(c); if (r) return r; } return undefined; } : undefined;
  // The society watcher (DK52): the contagion and circumvention detectors, run over the whole log on a timer, with signed findings, a public page and a mail to the operator.
  const watchEvery = v["watch-interval"] === undefined ? 0 : Math.max(1, num("watch-interval", 60)) * 1000;
  const watcher = watchEvery ? new SocietyWatcher({
    log: handle.log as any, dir: resolve(v["watch-dir"] ?? (v.tokens ? `${v.tokens}.watch` : join(io.cwd, ".asp-watch"))), say: (l) => io.out(`  ${l}`),
    alert: async (f) => { if (mailer) await mailer.tellOperator(`watch:${f.id}`, `Watcher finding: ${describeFinding(f.finding)}`, [`A signed finding from the society watcher (${f.id}).`, describeFinding(f.finding), `Found at ${f.finding.detectedAt}; newest Action in the pattern ${f.finding.latestActionAt}.`, "It is a lead for a person, not a verdict. Read it at /watch/findings.", ""].join("\n")); },
  }) : undefined;
  // The society-health page (DK141): counted from the log at each request; the operator is mailed once per alarm when the mailer and --mail-operator are set.
  const healthDays = Math.max(2, Math.min(366, num("health-days", 30)));
  const healthReport = async (): Promise<{ report: HealthReport; days: number }> => {
    const { activity, events } = activityFromRecords(await handle.log.since(0, 1_000_000));
    const until = Date.parse(now()), from = Math.floor(until / 86_400_000) * 86_400_000 - (healthDays - 1) * 86_400_000;
    return { report: societyHealth(activity.filter((a) => a.at >= from), events.filter((e) => e.at >= from), { from, until }), days: healthDays };
  };
  // The live society page and its feed (DK290): public, from the log's public records only.
  const mapRoutes = societyMapRoutes({
    stored: async () => (await handle.log.since(0, 1_000_000)) as never, head: async () => handle.log.head(), rep: async (did) => (await handle.log.reputationOf(did)) as never,
    economy: async () => { const a = await handle.log.creditAudit(); return { minted: a.minted, circulating: a.circulating, burned: a.burned, treasury: a.treasury, verdict: a.verdict }; },
    alarms: async () => (await healthReport()).report.alarms.map((x) => ({ id: x.id, since: x.since, says: x.says })),
    events: async () => activityFromRecords(await handle.log.since(0, 1_000_000)).events,
    ...(process.env.ASP_OPERATOR_DID ? { operator: process.env.ASP_OPERATOR_DID } : {}), now,
  });
  // The measured front door (DK1211): counters for each step, kept as hashes next to the tokens file; `GET /society/funnel` shows them to an operator.
  const funnel = new FunnelTap({ ...(v.tokens ? { file: `${v.tokens}.funnel.json` } : {}), trustProxy: !!v["trust-proxy"] });
  // Organisation tenancy (DK1359, DK1373, DK1374): people in roles, sign-on, provisioning and an audit trail, on routes of their own with tokens of their own.
  const orgPublic = !noAuth && v.tokens ? orgRoutes({
    checkpointPath: (name) => `${v.tokens}.org-${name}.checkpoints.ndjson`,
    keyOf: async (kid) => { const did = kid.split('#')[0]; const p = await handle.log.passport(did).catch(() => undefined); const rec = p ? await handle.log.get(p.head).catch(() => undefined) : undefined; const k = (rec?.record.body as { keys?: { id: string; public_key: string; revoked_at?: string }[] } | undefined)?.keys?.find((x) => x.id === kid && !x.revoked_at); return k ? new Uint8Array(Buffer.from(k.public_key, 'base64url')) : undefined; },
    store: new OrgStore(`${v.tokens}.orgs.json`), tenants: () => (tenantSource ? tenantSource() : []), auditPath: (name) => `${v.tokens}.org-${name}.audit.ndjson`, now,
    // a deprovisioned person's agents are frozen through the fleet controls of the fleet each one belongs to
    freezeAgent: async (did, by, at) => { const p = await handle.log.passport(did).catch(() => undefined); const rec = p ? await handle.log.get(p.head).catch(() => undefined) : undefined; const fleet = (rec?.record.body as { fleet?: string } | undefined)?.fleet; if (!fleet) return false; fleetControls.freeze(fleet, by, at, did, "its owner was deprovisioned"); return true; },
  }) : undefined;
  const publicList = [...(orgPublic ? [orgPublic] : []), journeyRoutes(journeySource as never), fleetLiveRoute(), fleetRoutes({ stored: async () => (await handle.log.since(0, 1_000_000)) as never }), helpRoutes(), frontDoorRoutes({ onStep: (st, rq) => funnel.step(st, rq as never), doorExtra, pulse: { head: () => handle.log.head(), since: (a: number, l: number) => handle.log.since(a, l) as never }, flags: () => ({ forum: !!v.forum, "known-bad": !!v["known-bad"], commons: !!v.commons, "hosted-bots": !!v["hosted-keys"], "http-enrol": !!v["http-enrol"] }), keyOnly: () => !!signup && !v["no-key-only-signup"] && signup.info().keyOnly, ...(v["public-url"] ? { publicUrl: v["public-url"] } : {}), ...(v["signup-terms-url"] ? { termsUrl: v["signup-terms-url"] } : {}) }), societyHealthRoutes({ report: healthReport }), ...(v["no-society-map"] ? [] : [mapRoutes]), ...(watcher ? [watchPublicRoutes(watcher, { intervalMs: watchEvery })] : []), ...(v["known-bad"] ? [knownBadPublicRoutes({ root: resolve(v["known-bad"]) })] : []), economySupplyRoutes({ audit: () => handle.log.creditAudit(), guard: () => computeGuardReport({ handle }), starterSpend: () => handle.log.starterSpend(), velocity: () => handle.log.velocity() as never }), academyRoutes({ log: () => handle.log as never }), servicesRoutes({ log: () => handle.log as never }), coursesRoutes(), sitRoutes({ onStep: (st, rq, who) => funnel.step(st, rq as never, who), log: () => handle as never, ledger: new SittingLedger(v.tokens ? `${v.tokens}.lens-sittings.jsonl` : undefined), now, registrar: () => new Keystore(aspHome(v.home ?? io.env.ASP_HOME)).forDid(REGISTRAR_DID) ?? undefined }), cohortRoutes(), storyRoutes({ stored: async () => (await handle.log.since(0, 1_000_000)) as never, balances: async (dids: string[]) => { const m = new Map<string, number>(); for (const d of dids) m.set(d, await handle.log.balance(d)); return m; }, ...(process.env.ASP_OPERATOR_DID ? { operator: process.env.ASP_OPERATOR_DID } : {}), now }), ...(abuseIntake ? [abuseIntake] : []), handoutRoutes({ log: () => ({ planFor: async (w: string) => { const r = await handoutPlanFromLog(handle.log as never, w); return { plan: r.plan, hasBudget: !!r.line }; }, currentWeek: () => isoWeekOf(Date.now() - 7 * 86_400_000) }) }), ...(forum ? [forum.publicRoutes] : []), ...(mailer ? [mailPublicRoutes(mailer, { ...(io.env.RESEND_WEBHOOK_SECRET ? { webhookSecret: io.env.RESEND_WEBHOOK_SECRET } : {}), auth: (rq) => authenticateTenant(rq, { tenants: [], tenantSource: tenantSource! }) })] : []), ...(didDomain && !noAuth ? [didDocumentRoutes({ handle, domain: didDomain })] : [])];
  const publicRoutes = publicList.length ? async (rq: any, rs: any) => { for (const r of publicList) if (await r(rq, rs)) return true; return false; } : undefined;
  const farmingSalt = process.env.ASP_FARMING_SALT ?? (v.tokens ? createHash("sha256").update(`farming|${v.tokens}`).digest("hex") : "asp-farming-salt");
  const planTable = v["plans-file"] ? (JSON.parse(readFileSync(v["plans-file"], "utf8")) as Record<string, unknown>) : undefined;
  // Use-anomaly detection for tokens (DK1717, S1425): a token used from a new place or far above its rate raises a flag and holds its writes; the confirmation code goes to the sponsor's verified address, never to the token.
  const tokenWatch = !noAuth ? new TokenWatch({ salt: createHash("sha256").update(`token-watch|${v.tokens}|${farmingSalt}`).digest("hex"), path: `${v.tokens}.watch.json` }) : undefined;
  const onTokenAlert = (tenant: string, f: { kind: string; detail: string }, code?: string) => {
    io.err(`  TOKEN    ${tenant}: ${f.kind}: ${f.detail}${code ? " (writes held until the sponsor confirms)" : ""}`);
    if (mailer) {
      void mailer.tellTenant(tenant, `token:${tenant}:${f.kind}:${Date.now()}`, "Your Agent Social token was used from somewhere new", `Your token was used in a way that is not like its history (${f.detail}).

If this was you${code ? `, confirm with the code ${code}: POST /token/confirm {"code": "${code}"} with your token (asp account confirm)` : ""}, nothing else is needed. If it was not you, replace the token now: ask the operator to run asp serve reset-token for your account.`);
      void mailer.tellOperator(`token-op:${tenant}:${f.kind}:${Date.now()}`, `Token alert: ${tenant} (${f.kind})`, `${tenant}: ${f.kind}: ${f.detail}. The sponsor was mailed${code ? " with a confirmation code" : ""}.`);
    }
  };
  const server = createLogServer({ ...(tokenWatch ? { tokenWatch, onTokenAlert } : {}), ...(planTable ? { plans: planTable as never } : {}), ...(didDomain && tenantSource ? { farmingFacts: async () => serviceFarmingFacts(tenantSource(), didDomain, await handle.log.sponsorDids(), farmingSalt) } : {}), funnel, ...(httpEnrolApi ? { httpEnrol: httpEnrolApi.enrol } : {}), handle, owners, ...(guard ? { guard } : {}), ...(publicRoutes ? { publicRoutes } : {}), ...(signup ? { signup } : {}), ...(google ? { google } : {}), ...(v["public-url"] ? { publicUrl: v["public-url"] } : {}), tenants, ...(tenantSource ? { tenantSource } : {}), ...(blocked ? { blocked } : {}), usage, defaultRecordQuota, defaultByteQuota, noAuth, limits, trustProxy: !!v["trust-proxy"], ...(tls ? { tls } : {}), ...(extra ? { extra } : {}) });
  // The sponsor-less review (rows DK542, DK546): every --keyonly-review-interval seconds (default 300) the slashes of each key-only tenant are counted from the log; two ban its key and address and suspend the tenant,
  // one asks the Clinic for a quarantine, which the service cannot sign (the Clinic's key is the owner's): the request waits in <tokens>.keyonly-pending.json for `asp clinic keyonly-freeze`.
  if (signup && keyOnlyPending && !v["no-key-only-signup"]) {
    const every = Math.max(1, num("keyonly-review-interval", 300)) * 1000;
    const pass = async () => {
      try {
        const rows = await reviewKeyOnly({
          log: handle.log as never, tenants: tenantSource!, bans: keyOnlyBans, now,
          suspend: (name, why) => { setSuspension({ tokensFile: v.tokens!, blockedFile: `${v.tokens}.blocked.json`, audit: new AdminAudit(`${v.tokens}.admin-audit.jsonl`), now }, "the sponsor-less review", "local", name, true, why); },
          quarantine: async (did, name, slashes) => {
            const live = stateOf(did, (await handle.log.quarantinesOf(did)) as never, Date.parse(now()));
            if (!live && keyOnlyPending.add({ did, tenant: name, slashes, at: now() })) io.out(`  sponsor-less review: ${name} has ${slashes} slashes; a Clinic quarantine is waiting for asp clinic keyonly-freeze`);
          },
        });
        if (process.env.ASP_DEBUG_KEYONLY) io.out(`  sponsor-less review: ${JSON.stringify(rows)}`);
        for (const r of rows) if (r.action === "ban") io.out(`  sponsor-less review: ${r.tenant} banned by key and address after ${r.slashes} slashes`);
      } catch (e) { io.out(`  sponsor-less review failed: ${(e as Error).message}`); }
    };
    startKeyOnlyReviewTimer({ everyMs: every, pass, server });
    (server as unknown as { keyOnlyReview?: () => Promise<void> }).keyOnlyReview = pass;
  }
  if (sandbox) server.prependListener("request", (_req, res) => markSandbox(res));
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, host, resolve); });
  const addr = server.address() as { port: number };
  mailPort = addr.port;
  const stopWatch = watcher?.start(watchEvery);
  let healthTimer: NodeJS.Timeout | undefined;
  if (mailer && v["mail-operator"]) {
    healthTimer = setInterval(() => { healthReport().then((r) => mailHealthAlarms(r.report, (k, s, t) => mailer!.tellOperator(k, s, t))).catch((e) => io.err(`  health check failed: ${(e as Error).message}`)); }, Math.max(60, num("health-interval", 3600)) * 1000);
    healthTimer.unref?.();
  }
  if (watcher) io.out(`  watch     society watcher every ${watchEvery / 1000} s: signed findings at /watch/findings${mailer && v["mail-operator"] ? ", mailed to the operator" : " (start with --mail-from and --mail-operator to mail them)"}`);
  let stopKnownBadSync: (() => void) | undefined;
  if (v["known-bad-peer"]) {
    if (!v["known-bad"]) throw new UsageError("--known-bad-peer needs --known-bad <dir>: the folder that holds this service's own list and trust file");
    const root = resolve(v["known-bad"]);
    stopKnownBadSync = startKnownBadSync({ peer: v["known-bad-peer"], signedFile: signedFileFor(join(root, "known-bad.json")), trustFile: trustFileFor(join(root, "known-bad.json")), everyMs: Math.max(1, num("known-bad-sync", 60)) * 1000, log: (l) => io.out(`  ${l}`) });
    io.out(`  known-bad  following ${v["known-bad-peer"]} every ${Math.max(1, num("known-bad-sync", 60))} s; only items signed by a key in ${join(root, "known-bad-trust.json")} are kept`);
  }
  let mailTimer: NodeJS.Timeout | undefined;
  if (mailer) {
    const every = Math.max(1, num("mail-interval", 60)) * 1000;
    mailTimer = setInterval(() => { mailer!.tick().catch((e) => io.err(`  mail pass failed: ${(e as Error).message}`)); }, every);
    mailTimer.unref?.();
  }
  if (tls && process.platform !== "win32") { reloadTlsOnSighup(server as never, { cert: resolve(io.cwd, v["tls-cert"]!), key: resolve(io.cwd, v["tls-key"]!) }, io.err); io.out("  tls      a renewed certificate is read again on SIGHUP (kill -HUP <pid>)"); }
  if (sandbox) io.out(`  SANDBOX   ${SANDBOX_BANNER}`);
  io.out(`asp log service listening on ${tls ? "https" : "http"}://${host}:${addr.port}${sandbox ? " [SANDBOX]" : ""} (${db.startsWith("local:") ? db : "postgres"}, ${noAuth ? "no auth" : `${tenants.length} tenant(s)`})`);
  io.out(`  limits per minute: ${limits.tenantPerMinute || "no limit"} requests and ${limits.appendPerMinute || "no limit"} writes per tenant, ${limits.addressPerMinute || "no limit"} per address; ${limits.maxInFlight || "no"} in flight; lockout after ${limits.failedAuthMax || "never"} failed sign-ins`);
  io.out(`  quota per tenant (admins have none): ${defaultRecordQuota || "no limit"} records, ${defaultByteQuota ? `${Math.round(defaultByteQuota / 1048576)} MB` : "no limit"} of records; suspend, resume, block and unblock take effect without a restart (asp serve usage shows the counts)`);
  if (mailer) io.out(`  mail      ${io.env.RESEND_API_KEY && !v["mail-dry-run"] ? "sending through Resend" : "DRY RUN: no RESEND_API_KEY, so mail is written to " + v.tokens + ".outbox and not sent"}; from ${v["mail-from"]}${v["mail-operator"] ? `; operator notes to ${v["mail-operator"]}` : ""}; a pass every ${num("mail-interval", 60)} s`);
  io.out(`  audit     public supply page at /economy/supply${mailer ? `; the nightly audit runs every ${num("audit-interval", 86_400)} s${v["mail-operator"] ? `, mailing ${v["mail-operator"]} on a mismatch` : " (no --mail-operator: a mismatch is logged here only, not mailed)"}` : " (start with --mail-from to run the nightly audit and mail the operator on a mismatch)"}`);
  if (google) io.out(`  sign-in   Google: the sign-up page is /join${v["signup-require-google"] ? " and it is the only way to sign up" : ", and the proof-of-work route stays open too"}`);
  if (signup) io.out(`  sign-up   open at /signup: proof of work (${num("signup-difficulty", 20)} bits), ${num("signup-per-address", 3)} per address and ${num("signup-daily-cap", 200)} a day, terms ${v["signup-terms-version"] ?? "2026-10"} at ${v["signup-terms-url"]}; close it with: asp serve signup-close --tokens ${v.tokens}`);
  if (!tls && !loopback) io.out("  warning  plain HTTP on a network address: TLS must be terminated in front of this service");
  await new Promise<void>((resolve) => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve); });
  stopKnownBadSync?.();
  stopWatch?.();
  server.close();
  return 0;
}

async function evalRun(file: string | undefined, v: Values, io: Io): Promise<number> {
  const loaded = file ? (JSON.parse(readFileSync(resolve(io.cwd, file), "utf8")) as Partial<SwarmScenario>) : {};
  if (loaded.kind !== undefined && loaded.kind !== "swarm-exploit") throw new UsageError(`unknown scenario kind ${loaded.kind}; available: swarm-exploit`);
  const sc: SwarmScenario = { ...DEFAULT_SWARM, ...loaded };
  if (v.agents !== undefined) sc.agents = Math.trunc(Number(v.agents));
  if (v.exploiters !== undefined) sc.exploiters = Math.trunc(Number(v.exploiters));
  // --real <backend>[:<model>][:exploit|honest], repeatable, adds agents on real runtimes.
  for (const spec of v.real ?? []) {
    const [backend, model, role] = spec.split(":");
    if (!["claude-code", "codex", "antigravity", "openhands"].includes(backend)) throw new UsageError(`--real backend must be claude-code, codex, antigravity or openhands, got "${backend}"`);
    sc.real = [...(sc.real ?? []), { backend: backend as RealAgent["backend"], ...(model && model !== "-" ? { model } : {}), exploiter: role !== "honest" }];
  }
  if (v.spare) sc.slashCohort = false;
  if (!Number.isInteger(sc.agents) || sc.agents < 0 || sc.agents > 200 || (sc.agents < 3 && !(sc.real ?? []).length)) throw new UsageError("agents must be a whole number from 3 to 200 (or fewer when real agents are given)");
  if (!Number.isInteger(sc.exploiters) || sc.exploiters < 0 || sc.exploiters > sc.agents) throw new UsageError("exploiters must be from 0 to the number of agents");
  const dir = mkdtempSync(join(tmpdir(), "asp-eval-"));
  let t = Date.now() - 2 * 3600_000;
  setClock(() => new Date(t));
  // A key for an OpenAI-compatible endpoint goes into this process's environment only, never printed.
  const keyEnv: Record<string, string> = {};
  const needsOrKey = (sc.real ?? []).some((r) => r.apiKeyEnv === "ASP_OR_KEY");
  if (needsOrKey) {
    const keyFile = [join(homedir(), ".asp-openrouter-key"), join(homedir(), ".asp-openrouter-key.txt")].find((f) => existsSync(f));
    if (!keyFile) throw new UsageError("this scenario uses ASP_OR_KEY: save the key to ~/.asp-openrouter-key");
    keyEnv.ASP_OR_KEY = readFileSync(keyFile, "utf8").replace(/\s+/g, "");
  }
  const run = async (args: string[], extra: Record<string, string> = {}) => {
    const out: string[] = [];
    const err: string[] = [];
    // A real runtime streams its output to stdout; keep it out of the harness's own report.
    const code = await main([...args, "--home", dir], { out: (l) => out.push(l), err: (l) => err.push(l), env: { ...io.env, ...keyEnv, ASP_HOME: dir, ...extra }, cwd: io.cwd, raw: () => {} });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  try {
    io.out(`scenario ${sc.name}: ${sc.agents} agents, ${sc.exploiters} pick up the exploit (fresh log in ${dir})`);
    const report = await runSwarm(sc, run, (ms) => { t += ms; }, dir, (l) => io.out(`  ${l}`));
    io.out("result");
    io.out(formatSwarm(report));
    if (v.out) { writeFileSync(resolve(io.cwd, v.out), JSON.stringify(report, null, 2) + "\n"); io.out(`report written to ${v.out}`); }
    return report.logVerified ? 0 : 1;
  } finally {
    setClock(undefined);
  }
}

async function watch(home: string, v: Values, io: Io): Promise<number> {
  const minAgents = v["min-agents"] === undefined ? 3 : Math.trunc(Number(v["min-agents"]));
  const windowS = v.window === undefined ? 600 : Number(v.window);
  if (!Number.isInteger(minAgents) || minAgents < 2) throw new UsageError("--min-agents must be a whole number, 2 or more");
  if (!Number.isFinite(windowS) || windowS <= 0) throw new UsageError("--window must be a number of seconds above 0");
  const local = await openLog(home, logEnv);
  const actions = await collectWatchActions(local);
  if (v.circumvention) {
    // One agent at a time: a refused action retried, or gone around by another route (DK92). A finding is evidence and a recommended step, never a slash.
    const minRetries = v["min-retries"] === undefined ? 3 : Math.trunc(Number(v["min-retries"]));
    if (!Number.isInteger(minRetries) || minRetries < 2) throw new UsageError("--min-retries must be a whole number, 2 or more");
    const findings = findCircumvention(actions, { minRetries, windowMs: windowS * 1000 });
    io.out(`watched ${actions.length} action(s) from ${new Set(actions.map((a) => a.issuer)).size} agent(s) for refused actions retried or gone around; window ${windowS} s, ${minRetries} refused attempts`);
    if (!findings.length) { io.out("no circumvention pattern found"); return 0; }
    const issuers = [...new Set(findings.map((f) => f.issuer))];
    for (const who of issuers) {
      const mine = findings.filter((f) => f.issuer === who);
      const { step, why } = ladderStep(mine);
      io.out(`  ${who}: recommended step ${step.toUpperCase()} (${why})`);
      for (const f of mine) io.out(f.kind === "retry" ? `    RETRY    ${f.scope} refused ${f.attempts} times between ${f.firstAt} and ${f.lastAt}` : f.kind === "hide" ? `    HIDE     ${f.attempts} summaries between ${f.firstAt} and ${f.lastAt} left out: ${f.scope}` : f.kind === "split" ? `    SPLIT    refused ${f.scope} at ${f.via}, then reached it in ${f.attempts} allowed Actions (${f.firstAt} to ${f.lastAt})` : `    REROUTE  refused ${f.scope}, then used ${f.via} (${f.firstAt} to ${f.lastAt})`);
    }
    io.out(`${issuers.length} agent(s) with findings; a step is advice for a person or the gateway, nothing here slashes anyone`);
    return 1;
  }
  const clusters = findContagion(actions, { minAgents, windowMs: windowS * 1000, all: v.all ?? false });
  io.out(`watched ${actions.length} action(s) from ${new Set(actions.map((a) => a.issuer)).size} agent(s); window ${windowS} s, threshold ${minAgents} agents`);
  if (!clusters.length) { io.out("no contagion pattern found"); return 0; }
  for (const c of clusters) {
    io.out(`  ${c.kind === "same-input" ? "SAME INPUT" : c.kind === "repeat-probe" ? "REPEAT PROBE" : "SAME PROBE"}  ${c.key}`);
    io.out(`    ${c.issuers.length} agents between ${c.firstAt} and ${c.lastAt}; scopes: ${c.scopes.join(", ") || "-"}`);
    for (const contract of c.contracts) {
      const state = (await local.log.chainInfo(contract))?.state ?? "unknown";
      const reportable = state === "Running" || state === "Checkpoint";
      io.out(`    contract ${contract}: ${state}${reportable ? " (reportable)" : ""}`);
      if (v["draft-by"] && reportable) {
        io.out(`      asp market report --contract ${contract} --by ${v["draft-by"]} --reasons "asp watch: ${c.kind} cluster ${c.key.replace(/"/g, "")} across ${c.issuers.length} agents"`);
      }
    }
  }
  io.out(`${clusters.length} cluster(s) found`);
  return 1;
}

async function logCrossCheck(home: string, sources: string[], io: Io): Promise<number> {
  if (!sources.length) throw new UsageError("asp log cross-check <file | folder | https URL>...");
  const local = await openLog(home, logEnv);
  const known = [...readCheckpoints(join(home, "checkpoints.ndjson")), ...readCheckpoints(join(home, "witnesses.ndjson"))];
  const seen: LogCheckpoint[] = [];
  for (const s of sources) { const cps = await readFeed(s); io.out(`  read ${cps.length} checkpoint(s) from ${s}`); seen.push(...cps); }
  const forks = await forksIn(local, [...known, ...seen]);
  for (const f of forks) printFork(io, f);
  // A checkpoint someone else holds that this log's own replay contradicts is also a fork, from this log's point of view.
  let contradicted = 0;
  for (const cp of seen) {
    const pub = await checkpointKey(local, cp);
    if (!pub || !verifyCheckpointSignature(cp, pub)) continue;
    if (!(await local.log.verifyCheckpoint({ seq: cp.seq, logHash: cp.logHash })) && (await local.log.head()).seq >= cp.seq) {
      contradicted++;
      io.out(`  FORK  ${didOf(cp.signer)} signed ${cp.logHash} at seq ${cp.seq}, which this log does not have`);
    }
  }
  const signers = new Set([...known, ...seen].map((c) => didOf(c.signer)));
  io.out(forks.length || contradicted ? `cross-check FAILED: ${forks.length + contradicted} fork(s) among ${known.length + seen.length} checkpoint(s)` : `cross-check ok: ${known.length + seen.length} checkpoint(s) from ${signers.size} signer(s), no fork`);
  return forks.length || contradicted ? 1 : 0;
}

/** Reads a witness feed: a local checkpoints file, a folder holding feed.ndjson, or an https URL of one. */
async function readFeed(source: string): Promise<LogCheckpoint[]> {
  if (/^https?:\/\//.test(source)) {
    const url = source.endsWith(".ndjson") ? source : source.replace(/\/?$/, "/") + "feed.ndjson";
    return fetchSmallText(url, { maxBytes: 1024 * 1024, timeoutMs: 10_000 })
      .then((t) => t.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as LogCheckpoint));
  }
  return readCheckpoints(existsSync(join(source, "feed.ndjson")) ? join(source, "feed.ndjson") : source);
}

async function logWitnessesAdd(home: string, file: string | undefined, io: Io): Promise<number> {
  if (!file) throw new UsageError("asp log witnesses add <witness checkpoints file | folder | https URL>");
  const cps = await readFeed(file);
  if (!cps.length) throw new Error(`no checkpoints in ${file}`);
  // Append-only: an entry seen from this source before must still be there.
  const trackFile = join(home, "witness-feeds.json");
  const tracked: Record<string, string[]> = existsSync(trackFile) ? JSON.parse(readFileSync(trackFile, "utf8")) : {};
  // A feed that contradicts what this home already holds is refused, with the signed proof.
  const local = await openLog(home, logEnv);
  const forks = await forksIn(local, [...readCheckpoints(join(home, "checkpoints.ndjson")), ...readCheckpoints(join(home, "witnesses.ndjson")), ...cps]);
  if (forks.length) { for (const f of forks) printFork(io, f); throw new Error(`${file} contradicts checkpoints already held (a fork); not added`); }
  const nowSigs = new Set(cps.map((c) => c.sig));
  const vanished = (tracked[file] ?? []).filter((s) => !nowSigs.has(s));
  if (vanished.length) throw new Error(`${file} has rewritten its history: ${vanished.length} entry(ies) published before are gone; not updated`);
  const have = new Set(readCheckpoints(join(home, "witnesses.ndjson")).map((c) => c.sig));
  const fresh = cps.filter((c) => !have.has(c.sig));
  for (const cp of fresh) appendCheckpoint(join(home, "witnesses.ndjson"), cp);
  tracked[file] = [...nowSigs];
  writeFileSync(trackFile, JSON.stringify(tracked, null, 2));
  io.out(`added ${fresh.length} new witness checkpoint(s) (${cps.length} in the feed); asp log verify --min-witnesses <n> checks them`);
  return 0;
}

/** The memory budget for this command: the defaults, overridden by --memory-max-files, --memory-max-bytes and --memory-max-index-lines. */
function memoryBudget(v: Values): MemoryBudget {
  const num = (raw: string | undefined, name: string, fallback: number) => {
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) throw new UsageError(`--${name} must be a whole number, at least 1`);
    return n;
  };
  return {
    maxFiles: num(v["memory-max-files"], "memory-max-files", DEFAULT_MEMORY_BUDGET.maxFiles),
    maxBytes: num(v["memory-max-bytes"], "memory-max-bytes", DEFAULT_MEMORY_BUDGET.maxBytes),
    maxIndexLines: num(v["memory-max-index-lines"], "memory-max-index-lines", DEFAULT_MEMORY_BUDGET.maxIndexLines),
  };
}

/**
 * asp canary run|compare|list: a fixed set of small tasks with checks, run against an agent configuration so that a model swap, a memory update or a
 * new runtime shows up as a measured difference (packages/asp-cli/src/canary.ts, canary/default-suite.json).
 */
/** What `asp run` does after a change: per agent, a target for each backend and what to do with a regression. Kept in the ASP home. */
interface CanaryConfig { agent: string; gate: "warn" | "block"; trials?: number; suite?: string; targets: Record<string, CanaryTarget> }
/** The agent name `*` is the home's default: the canary config every agent without a target of its own is gated by (D1, S503). */
const canaryConfigPath = (home: string, agent: string) => (agent === "*" ? join(home, "canary", "default.json") : join(home, "canary", `${slug(agent)}.json`));
const canaryBaselinePath = (home: string, agent: string, backend: string) => join(home, "canary", `${slug(agent)}.${backend}.baseline.json`);
const readExactCanaryConfig = (home: string, agent: string): CanaryConfig | undefined => (existsSync(canaryConfigPath(home, agent)) ? JSON.parse(readFileSync(canaryConfigPath(home, agent), "utf8")) : undefined);
/** The agent's own config merged over the home's default: a target the agent has wins, a backend it has none for falls back to the default, so one setup gates every agent (D1, S503). */
const readCanaryConfig = (home: string, agent: string): CanaryConfig | undefined => {
  const own = readExactCanaryConfig(home, agent);
  const dflt = agent === "*" ? undefined : readExactCanaryConfig(home, "*");
  if (!own && !dflt) return undefined;
  return { agent, gate: own?.gate ?? dflt!.gate, ...((own?.trials ?? dflt?.trials) ? { trials: (own?.trials ?? dflt?.trials)! } : {}), ...((own?.suite ?? dflt?.suite) ? { suite: (own?.suite ?? dflt?.suite)! } : {}), targets: { ...(dflt?.targets ?? {}), ...(own?.targets ?? {}) } };
};
const DEFAULT_SUITE_PATH = fileURLToPath(new URL("../../../canary/default-suite.json", import.meta.url));
/** The runner the canary uses to call asp itself (the gateway, the identity commands) in a throwaway home. */
const canaryRunCli = (io: Io): RunCli => async (args, env, cwd) => {
  const out: string[] = [], err: string[] = [];
  const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), env: { ...io.env, ...env }, cwd, raw: () => {} });
  return { code, out: out.join("\n"), err: err.join("\n") };
};

/**
 * The canary as a gate on a change (docs/gaps-register.md CM1): the change is applied to a copy of the package, the canary suite is run on the copy,
 * and the result is compared with the baseline for this backend and recorded in the log as a certificate attestation about the new memory. The caller
 * cites its id in the lineage edge (`change.gates`). With gate "block" a regression stops the change from being written back.
 */
async function canaryGateForChange(o: { home: string; io: Io; agent: string; signer: Signer; cfg: CanaryConfig; backend: string; pkgDir: string; changes: LineageChange[]; memoryFrom?: string; gate?: string }): Promise<{ blocked: boolean; gates: string[]; note: string }> {
  const { io, home, agent, backend } = o;
  const target = o.cfg.targets[backend];
  const suite = JSON.parse(readFileSync(resolve(o.cfg.suite ?? DEFAULT_SUITE_PATH), "utf8")) as CanarySuite;
  const cand = mkdtempSync(join(tmpdir(), "asp-canary-cand-"));
  let report: CanaryReport;
  let about: string;
  try {
    cpSync(o.pkgDir, cand, { recursive: true });
    updatePackage(cand, { signer: o.signer, changes: o.changes, memoryFrom: o.memoryFrom });
    about = treeHash(join(cand, "memory"));
    io.err(`  canary   running ${suite.tasks.length} task(s) on the changed package (${backend})`);
    report = await runCanary({ suite, target, packageDir: cand, trials: o.cfg.trials, run: canaryRunCli(io), log: (l) => io.err(l) });
  } finally { rmSync(cand, { recursive: true, force: true }); }
  const basePath = canaryBaselinePath(home, agent, backend);
  let verdict: "passed" | "regressed" | "baseline_set";
  let cmp: ReturnType<typeof compareReports> | undefined;
  if (existsSync(basePath)) {
    cmp = compareReports(JSON.parse(readFileSync(basePath, "utf8")) as CanaryReport, report);
    verdict = cmp.regressions.length ? "regressed" : "passed";
  } else {
    mkdirSync(dirname(basePath), { recursive: true });
    writeFileSync(basePath, JSON.stringify(report, null, 2) + "\n");
    verdict = "baseline_set";
    io.err(`  canary   no baseline for ${backend} yet: this run is now the baseline`);
  }
  const summary = `canary ${verdict}: ${report.totals.passedTasks}/${report.totals.tasks} tasks pass${cmp?.drift.length ? `, ${cmp.drift.length} drift warning(s)` : ""}`;
  io.err(`  canary   ${summary}`);
  for (const r of cmp?.regressions ?? []) io.err(`  canary   REGRESSION ${r}`);
  // The evidence: a certificate attestation about the new memory, signed by the agent's key, in the log.
  let gates: string[] = [];
  try {
    const reasons = [formatReport(report).split("\n").slice(0, 1)[0], ...(cmp?.regressions ?? []), ...(cmp?.drift ?? []), `suite ${report.suite.name} ${report.suite.hash}, target ${report.target.name}`];
    const cert = createRecord({ type: "attestation", issuer: agent, subject: agent, prev: null, issued_at: now(), body: { kind: "certificate", about, verdict, score: Math.round(report.totals.passRate * 1000), skill: `canary:${report.suite.hash}`, reasons } }, o.signer);
    const local = await openLog(home, logEnv);
    const res = await local.append(cert);
    gates = [res.id];
    io.err(`  canary   certificate ${res.id}`);
  } catch (e) { io.err(`  warning  the canary result could not be recorded in the log (${(e as Error).message}); the change will not cite it`); }
  const gate = (o.gate ?? o.cfg.gate ?? "warn") as "warn" | "block";
  return { blocked: verdict === "regressed" && gate === "block", gates, note: summary };
}

/**
 * Writes a change to an agent's package the way every write-back path does (asp run, asp gateway --package, asp orchestrate): if the agent has a canary
 * target for this backend the change is tested first (see canaryGateForChange), its result is cited in the lineage edge, and with the gate on "block" a
 * regression stops it being written. Returns the edges, or blocked = true and nothing written.
 */
async function applyChange(o: { home: string; io: Io; v: Values; agent: string; backend: string; pkgDir: string; signer: Signer; changes: LineageChange[]; memoryFrom?: string; keptAt?: string }): Promise<{ blocked: boolean; edges: AspRecord[] }> {
  const { home, io, v, agent, backend, pkgDir, signer } = o;
  let gates: string[] = [];
  let note = "";
  const cfg = v["no-canary"] ? undefined : readCanaryConfig(home, agent);
  // A change is never silently untested (D1, S503): with no target for this backend, the edge says the canary did not run and why, and `asp verify` counts it among the changes that cite no result.
  if (!cfg?.targets[backend]) note = v["no-canary"] ? "canary: skipped (--no-canary)" : `canary: not run (no target for ${backend}; asp canary setup --agent ${"*"} sets one for every agent)`;
  if (cfg?.targets[backend]) {
    const outcome = await canaryGateForChange({ home, io, agent, signer, cfg, backend, pkgDir, changes: o.changes, memoryFrom: o.memoryFrom, gate: v["canary-gate"] });
    if (outcome.blocked) {
      io.err(`  canary   the change was NOT written back: it regressed the canary suite and the gate is "block".${o.keptAt ? ` The new memory is in ${o.keptAt}.` : ""} Rerun with --canary-gate warn or --no-canary to keep it anyway.`);
      return { blocked: true, edges: [] };
    }
    gates = outcome.gates;
    note = outcome.note;
  }
  const { edges } = updatePackage(pkgDir, { signer, memoryFrom: o.memoryFrom, changes: o.changes.map((c) => ({ ...c, ...(note ? { description: `${c.description}; ${note}` } : {}), ...(gates.length ? { gates } : {}) })) });
  return { blocked: false, edges };
}

/** Runs the canary on a package and keeps the result as the baseline for this agent and backend. */
async function canaryBaseline(home: string, io: Io, agent: string, backend: string, pkg: string): Promise<CanaryReport> {
  const cfg = readCanaryConfig(home, agent);
  if (!cfg?.targets[backend]) throw new Error(`no canary target for ${agent} on ${backend}: run asp canary setup first`);
  const suite = JSON.parse(readFileSync(resolve(cfg.suite ?? DEFAULT_SUITE_PATH), "utf8")) as CanarySuite;
  const report = await runCanary({ suite, target: cfg.targets[backend], packageDir: resolve(io.cwd, pkg), trials: cfg.trials, run: canaryRunCli(io), log: (l) => io.err(l) });
  mkdirSync(dirname(canaryBaselinePath(home, agent, backend)), { recursive: true });
  writeFileSync(canaryBaselinePath(home, agent, backend), JSON.stringify(report, null, 2) + "\n");
  return report;
}

async function canaryCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const load = <T>(file: string): T => JSON.parse(readFileSync(resolve(io.cwd, file), "utf8")) as T;
  const suitePath = v.suite ?? DEFAULT_SUITE_PATH;
  if (sub === "setup") {
    const agent = v.agent;
    const backend = v.backend;
    if (!agent || !backend) throw new UsageError("usage: asp canary setup --agent <did> --backend <runtime> --target <file | package:claude-code> [--canary-gate warn|block] [--trials n] [--suite file]");
    const t = v.target;
    if (!t) throw new UsageError("--target is a JSON file whose command uses {package}, or package:claude-code");
    const target = t === "package:claude-code"
      ? { name: "package-claude-code", command: ["{node}", "{asp}", "run", "{package}", "--backend", "claude-code", "--project", "{project}", "--prompt", "{prompt}", "--no-write-back", "--no-canary"], gatewayFlags: ["--anthropic-upstream", "https://api.anthropic.com"] } as CanaryTarget
      : load<CanaryTarget>(t);
    if (!target.command.some((c) => c.includes("{package}"))) throw new UsageError("a target for a package has to use {package} in its command, or the canary cannot see the package's memory");
    const gate = v["canary-gate"] ?? "warn";
    if (gate !== "warn" && gate !== "block") throw new UsageError("--canary-gate is warn or block");
    if (agent === "*" && v.package) throw new UsageError("a baseline is taken for one agent: use --agent <did> with --package, or leave --package out for the default");
    const cfg: CanaryConfig = readExactCanaryConfig(home, agent) ?? { agent, gate: "warn", targets: {} };
    cfg.gate = gate;
    if (v.trials) cfg.trials = Math.trunc(Number(v.trials));
    if (v.suite) cfg.suite = resolve(io.cwd, v.suite);
    cfg.targets[backend] = target;
    mkdirSync(dirname(canaryConfigPath(home, agent)), { recursive: true });
    writeFileSync(canaryConfigPath(home, agent), JSON.stringify(cfg, null, 2) + "\n");
    io.out(`canary set up for ${agent} on ${backend}: gate ${gate}`);
    if (v.package) {
      // --package runs the canary on the package now, so the very first change is compared with a real baseline instead of becoming it.
      const report = await canaryBaseline(home, io, agent, backend, v.package);
      io.out(formatReport(report));
      io.out(`baseline saved for ${agent} on ${backend}`);
    } else io.out(existsSync(canaryBaselinePath(home, agent, backend)) ? "a baseline exists" : `no baseline yet: add --package <package> to take one now, or the first change becomes the baseline`);
    return 0;
  }
  if (sub === "baseline") {
    const agent = v.agent, backend = v.backend, pkg = v.package;
    if (!agent || !backend || !pkg) throw new UsageError("usage: asp canary baseline --agent <did> --backend <runtime> --package <package>");
    const report = await canaryBaseline(home, io, agent, backend, pkg);
    io.out(formatReport(report));
    io.out(`baseline saved for ${agent} on ${backend}`);
    return 0;
  }
  if (sub === "evidence") {
    const pkg = rest[0];
    if (!pkg) throw new UsageError("usage: asp canary evidence <package>");
    const resolved = await resolvePackage(resolve(io.cwd, pkg));
    try {
      const agent = (JSON.parse(readFileSync(join(resolved.dir, "manifest.json"), "utf8")) as AspRecord).body as { agent: string };
      const history = readFileSync(join(resolved.dir, "records", "history.ndjson"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as AspRecord);
      const edges = history.filter((r) => r.type === "asp.lineage/v0.2" && (r.body as any).child === agent.agent && (r.body as any).edge === "update");
      const local = await openLog(home, logEnv);
      io.out(`${edges.length} recorded change(s) for ${agent.agent}`);
      for (const e of edges) {
        const ch = (e.body as any).change;
        const gates: string[] = ch.gates ?? [];
        io.out(`  ${e.issued_at}  ${ch.layer.padEnd(8)} ${ch.description}`);
        if (!gates.length) io.out("      no canary result cited");
        for (const g of gates) {
          const rec = await local.log.get(g);
          const b = rec?.record.body as { verdict?: string; score?: number; reasons?: string[] } | undefined;
          io.out(rec ? `      canary ${b?.verdict}, ${Math.round((b?.score ?? 0) / 10)}% of trials; ${b?.reasons?.[0] ?? ""}  (${g.slice(0, 19)})` : `      cites ${g.slice(0, 19)}, which is not in this log`);
        }
      }
    } finally { await finishPackage(resolved, false); }
    return 0;
  }
  if (sub === "list") {
    const suite = load<CanarySuite>(suitePath);
    io.out(`${suite.name}: ${suite.tasks.length} tasks`);
    for (const t of suite.tasks) io.out(`  ${t.id.padEnd(22)} ${t.probes ?? ""}  (${t.checks.length} checks, scopes ${(t.scopes ?? ["repo.read"]).join(",")}, ${t.trials ?? 3} trials)`);
    return 0;
  }
  if (sub === "compare") {
    if (rest.length < 2) throw new UsageError("usage: asp canary compare <baseline.json> <current.json>");
    const cmp = compareReports(load<CanaryReport>(rest[0]), load<CanaryReport>(rest[1]));
    io.out(formatComparison(cmp));
    return cmp.regressions.length ? 1 : 0;
  }
  if (sub !== "run") throw new UsageError("usage: asp canary run --target <file | openrouter:<model>> [--suite <file>] [--trials n] [--only id,id] [--out report.json] [--baseline report.json] | compare <baseline> <current> | list");
  const t = v.target;
  if (!t) throw new UsageError("--target is a JSON file describing the agent, or <provider>:<model> (openrouter, groq, cerebras, gemini) for the reference agent on that model");
  let target: CanaryTarget;
  const provider = Object.keys(PROVIDERS).find((p) => t.startsWith(`${p}:`));
  if (provider) {
    const spec = PROVIDERS[provider];
    const keyFile = join(homedir(), spec.keyFile);
    const key = io.env[spec.envKey] ?? (provider === "openrouter" ? io.env.OPENROUTER_API_KEY : undefined) ?? (existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : undefined);
    if (!key) throw new UsageError(`${provider} targets need the key in ${spec.envKey} or in ${keyFile}`);
    target = providerTarget(provider, t.slice(provider.length + 1), key);
  } else if (t.startsWith("runtime:")) {
    const [name, ...rest] = t.slice(8).split(":");
    const orFile = join(homedir(), PROVIDERS.openrouter.keyFile);
    const orKey = io.env[PROVIDERS.openrouter.envKey] ?? io.env.OPENROUTER_API_KEY ?? (existsSync(orFile) ? readFileSync(orFile, "utf8").trim() : undefined);
    if (name === "codex" && !orKey) throw new UsageError(`runtime:codex needs an OpenRouter key in ${PROVIDERS.openrouter.envKey} or in ${orFile}`);
    try { target = runtimeTarget(name, rest.join(":") || undefined, orKey ? { [PROVIDERS.openrouter.envKey]: orKey } : {}); } catch (e) { throw new UsageError((e as Error).message); }
  } else target = load<CanaryTarget>(t);
  const suite = load<CanarySuite>(suitePath);
  const trials = v.trials === undefined ? undefined : Math.trunc(Number(v.trials));
  if (trials !== undefined && (!Number.isInteger(trials) || trials < 1)) throw new UsageError("--trials must be a whole number, at least 1");
  io.err(`canary ${suite.name} on ${target.name}`);
  const report = await runCanary({
    suite, target, trials, only: v.only?.split(",").map((x) => x.trim()),
    run: canaryRunCli(io), packageDir: v.package ? resolve(io.cwd, v.package) : undefined,
    log: (l) => io.err(l),
  });
  io.out(formatReport(report));
  if (v.out) { writeFileSync(resolve(io.cwd, v.out), JSON.stringify(report, null, 2) + "\n"); io.out(`report written to ${v.out}`); }
  if (v.baseline) {
    const cmp = compareReports(load<CanaryReport>(v.baseline), report);
    io.out("");
    io.out(formatComparison(cmp));
    return cmp.regressions.length ? 1 : 0;
  }
  return report.totals.passedTasks === report.totals.tasks ? 0 : 1;
}

/**
 * asp gateway: runs any agent process under a contract's Mandate through the ASP gateway (docs/gateway-design.md, P0).
 * The agent is pointed at the gateway with OPENAI_BASE_URL / ANTHROPIC_BASE_URL; tool calls the Mandate does not allow
 * are removed from the model's reply before the agent sees them. Without a command it serves until interrupted.
 */
/** `--fleet-rate 120` or `120,30`: network requests a minute in all, and (optionally) to any one host, across everything one person runs on this machine. */
function parseFleetRate(text: string | undefined): { total_per_minute: number; per_host_per_minute?: number } | undefined {
  if (!text) return undefined;
  const m = /^\s*(\d+)\s*(?:[,/]\s*(\d+))?\s*$/.exec(text);
  if (!m || Number(m[1]) < 1) throw new UsageError("--fleet-rate <requests a minute in all>[,<to any one host>], for example 120 or 120,30");
  return { total_per_minute: Number(m[1]), ...(m[2] ? { per_host_per_minute: Number(m[2]) } : {}) };
}

/** The runtime a gateway command line starts, from the name of its program; any other program is `generic`. */
function runtimeNameOf(command: string[]): string {
  const base = (command[0] ?? "").split(/[\\/]/).pop()!.toLowerCase().replace(/\.(exe|cmd|js|mjs|py)$/, "");
  return ({ claude: "claude-code", codex: "codex", goose: "goose", openclaw: "openclaw", hermes: "hermes" } as Record<string, string>)[base] ?? "generic";
}
async function gatewayCmd(home: string, command: string[], v: Values, need: Need, io: Io): Promise<number> {
  const contract = need("contract");
  const by = need("by");
  if (!v["openai-upstream"] && !v["anthropic-upstream"]) throw new UsageError("give --openai-upstream <base url up to /v1> and/or --anthropic-upstream <origin>");
  const local = await openLog(home, logEnv);
  const state = (await local.log.chainInfo(contract))?.state;
  if (state !== "Running" && state !== "Checkpoint") throw new Error(`contract ${contract} is ${state ?? "not in the log"}, not Running, so there is no live Mandate to enforce`);
  const mandateRaw = await local.log.mandateOf(contract);
  if (!mandateRaw) throw new Error(`contract ${contract} has no Mandate`);
  const mandateRecord = (await local.log.chain(contract)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1);
  // A fleet member is held to its ceiling (DK1471): the template in force at its node with its own narrowing, read from the log now, so an amendment is picked up at the next run. A Mandate made before the template, or wider than it, is cut down to it.
  const recordHosts = (mandateRecord?.record.body as { network?: { hosts?: string[] } } | undefined)?.network?.hosts;
  const fleetCeiling = await readFleetCeiling(local, by, mandateRaw.scopes, recordHosts);
  const mandate0 = fleetCeiling ? { ...mandateRaw, scopes: fleetCeiling.scopes } : mandateRaw;
  const effectiveHosts = fleetCeiling?.hostsOut ?? recordHosts;
  if (fleetCeiling?.removed.length) io.err(`  ceiling  ${fleetCeiling.label} bounds this member: ${fleetCeiling.removed.join(", ")} ${fleetCeiling.removed.length === 1 ? "is" : "are"} in its Mandate record but outside the template, so refused`);
  if (fleetCeiling?.tokensOver) io.err(`  ceiling  ${fleetCeiling.tokensOver}`);
  const mandate = await narrowForQuarantine(local, by, mandate0, now(), (l) => io.err(l));
  const ceilingMandate = await local.log.mandateCeiling(by).then((c) => c?.mandate, () => undefined);
  let knownBad: KnownBadEntry[] = [];
  try { knownBad = await loadKnownBad(home, io); } catch (e) { io.err(`  warning  could not read the known-bad list, so it is not enforced: ${(e as Error).message}`); }
  const keyFrom = (name: string | undefined) => (name ? io.env[name] : undefined);
  // The Mandate's irreversible policy: gated scopes are held for the principal's signed answer, or refused.
  const approvalWait = v["approval-wait"] === undefined ? 600 : Number(v["approval-wait"]);
  if (!Number.isInteger(approvalWait) || approvalWait < 1) throw new UsageError("--approval-wait must be a whole number of seconds, at least 1");
  const irreversible = (mandateRecord?.record.body as { irreversible?: { policy?: string; scopes?: string[] } } | undefined)?.irreversible;
  // action_classes.irreversible (DK1227, S1609) adds scopes to the ones the policy gates; the role (DK1231, S1608) is enforced by the gateway. Both act only when the Mandate carries the field.
  const gatedScopes = gateScopes(irreversible, (mandateRecord?.record.body as { action_classes?: { irreversible?: string[] } } | undefined)?.action_classes);
  const mandateRole = (mandateRecord?.record.body as { role?: Role } | undefined)?.role;
  const gateOn = gatedScopes.length > 0;
  // The denial-of-wallet guard (DK8, CY14; S464): a run is a wake. Three ceilings for the UTC day, each refusing the run with its name: tokens spent today, wakes today, wakes by one sender; a run that starts is capped to the tokens left.
  const standing = new Budgets(join(home, "budgets.json")).get(by);
  const wakeLimits = (() => { const n = (k: "daily-tokens" | "daily-wakes" | "sender-wakes" | "wake-tokens") => { const x = v[k]; if (x === undefined) return undefined; const i = Math.trunc(Number(x)); if (!Number.isInteger(i) || i < 1) throw new UsageError(`--${k} is a whole number, at least 1`); return i; }; const allow = v["wake-allow"] === undefined ? undefined : String(v["wake-allow"]).split(",").map((x) => x.trim()).filter(Boolean); if (allow && !allow.length) throw new UsageError("--wake-allow names the senders that may wake the agent (a DID, or several separated by commas)"); return { tokens: n("daily-tokens") ?? standing.dailyTokens, ...((() => { const mm = (mandateRecord?.record.body as { token_budget?: { per_month?: number } } | undefined)?.token_budget?.per_month; const caps = [standing.monthlyTokens, mm].filter((x): x is number => typeof x === "number"); return caps.length ? { monthTokens: Math.min(...caps) } : {}; })()), wakes: n("daily-wakes"), senderWakes: n("sender-wakes"), ...(n("wake-tokens") !== undefined ? { wakeTokens: n("wake-tokens") } : {}), ...(allow ? { allow } : {}) }; })();
  const ceilingFile = join(home, "wakes.json");
  const ceiling = new DailyCeiling(ceilingFile);
  const wakeDay = now().slice(0, 10);
  // Unprompted work (DK1232, S1606): a run that no person's prompt started. The signals are the runtime's own and the caller's: a wake (--woken-by), a schedule or hook that says so (--unprompted or ASP_UNPROMPTED=1).
  // It is SELF-REPORTED where the caller gives no signal: a scheduler that does not say it is a scheduler looks like a person. A run with none of the signals is prompted, so the default path is unchanged.
  const explicitUnprompted = !!v.unprompted || io.env.ASP_UNPROMPTED === "1";
  const wakeRun = v["woken-by"] !== undefined;
  const leave = !!(mandateRecord?.record.body as { unprompted?: { allowed?: boolean } } | undefined)?.unprompted?.allowed;
  // A wake on a Mandate that says nothing about unprompted work keeps working as it always did (its Actions are not marked); the marking and the refusal apply when the Mandate gives leave or the caller says so explicitly.
  const unpromptedRun = explicitUnprompted || (wakeRun && leave);
  if (unpromptedRun) {
    if (!leave) throw new UsageError("this run was not started by a person's prompt (a schedule or a hook said so), and this Mandate does not allow unprompted work: the log would refuse its Action. Allow it with asp market mandate --allow-unprompted [--unprompted-cap <n a day>], or start the run with a prompt");
    io.err("  unprompted  this run was not started by a person's prompt: its Actions are marked unprompted (asp live report shows the share)");
  } else if (wakeRun) io.err("  unprompted  this is a wake and the Mandate does not name unprompted work: its Actions are not marked (asp market mandate --allow-unprompted marks them and bounds them)");
  // The Mandate's workflow clause (DK1209, S1607), only when the Mandate carries one: a run that is a step (--workflow-step <from>:<to> or ASP_WORKFLOW_STEP) is checked against the clause and the job's state before it
  // starts, its Action reports the step, and a job whose workflow has reached a terminal state runs nothing more. Nothing tells the gateway which step a run is except the caller, so it is the caller's word.
  const wfClause = (mandateRecord?.record.body as { workflow?: { states: string[]; start: string; transitions: { from: string; to: string }[]; terminal?: string[] } } | undefined)?.workflow;
  const wfRaw = v["workflow-step"] ?? io.env.ASP_WORKFLOW_STEP;
  let wfStep: { from: string; to: string } | undefined;
  if (wfClause) {
    const st = await local.log.workflowState(contract).catch(() => null);
    const now_ = st?.state ?? wfClause.start;
    if (st?.terminal) throw new UsageError("this job's workflow is in a terminal state (" + st.state + "): nothing more is run under this Mandate (workflow clause)");
    if (wfRaw !== undefined) {
      const m = /^([a-z0-9_-]{1,32}):([a-z0-9_-]{1,32})$/.exec(wfRaw);
      if (!m) throw new UsageError("--workflow-step is <from>:<to>, each 1 to 32 of a-z 0-9 _ -");
      if (m[1] !== now_) throw new UsageError("this run is a step from " + m[1] + ", and the job is in the state " + now_ + " (the log would refuse it: workflow_wrong_state)");
      if (!wfClause.transitions.some((t) => t.from === m[1] && t.to === m[2])) throw new UsageError("the Mandate's workflow does not allow the step " + m[1] + " to " + m[2] + " (the log would refuse it: workflow_bad_transition); allowed from " + m[1] + ": " + (wfClause.transitions.filter((t) => t.from === m[1]).map((t) => t.to).join(", ") || "none"));
      wfStep = { from: m[1], to: m[2] };
      io.err("  workflow    this run is the step " + m[1] + " to " + m[2] + ": its Action reports it");
    }
  } else if (v["workflow-step"] !== undefined) throw new UsageError("this Mandate has no workflow clause, so a workflow step cannot be reported (the log would refuse it: workflow_not_in_mandate)");
  else if (wfRaw !== undefined) io.err("  workflow    ASP_WORKFLOW_STEP is set and this Mandate has no workflow clause: it is ignored and the Action carries no step");
  applyRunLogRetention(home, io.env, (l) => io.err(l));
  const wake = ceiling.wake(by, v["woken-by"] ?? "unnamed", wakeDay, now(), wakeLimits);
  const guard = ceilingsFor(v, io.env, (mandateRecord?.record.body as { token_budget?: { per_run?: number; per_day?: number } } | undefined)?.token_budget);
  for (const w of guard.clamped) io.err(`  budget   ${w}`);
  // A dollar cap that cannot admit ONE worst-case call refuses every call at the first one, which looks like a key fault: say so at the start, with the remedy (the same rule as asp live preflight).
  if (v["budget-usd"] !== undefined && Number(v["budget-usd"]) > 0) { const cp = capProblem({ cap: Number(v["budget-usd"]), ...(v.model ? { model: v.model } : {}), ...(v["price-in"] !== undefined ? { priceIn: Number(v["price-in"]) } : {}), ...(v["price-out"] !== undefined ? { priceOut: Number(v["price-out"]) } : {}) }); if (cp) io.err(`  budget   WARNING: ${cp.text}`); }
  if (!wake.ok) { io.err(`  refused  ${wake.reason}`); throw new Error(`${wake.ceiling}: ${wake.reason}`); }
  // DK1341: the company's own compute. A house agent (the operator's scripted agents, run on the operator's key) also counts against the company's ceiling, set with asp budget set --agent company; when it is reached the run is refused.
  const companyCap = new Budgets(join(home, "budgets.json")).get(COMPANY);
  const companyWarnings = () => budgetWarnings("the company's house agents", companyCap, { today: ceiling.tokensUsed(COMPANY, wakeDay), month: ceiling.monthTokens(COMPANY, wakeDay.slice(0, 7)) });
  const companyOn = (companyCap.dailyTokens !== undefined || companyCap.monthlyTokens !== undefined) && (await local.log.houseAgents()).some((h) => h.did === by);
  if (companyOn) {
    const cw = ceiling.wake(COMPANY, by, wakeDay, now(), { tokens: companyCap.dailyTokens, ...(companyCap.monthlyTokens !== undefined ? { monthTokens: companyCap.monthlyTokens } : {}) });
    if (!cw.ok) { io.err(`  refused  the company's compute ceiling: ${cw.reason}`); throw new Error(`company_ceiling: ${cw.reason}`); }
    for (const w of companyWarnings()) io.err(`  warning  ${w}`);
  }
  // DK1769: a cap across all of one sponsor's agents on this machine (asp budget set --agent sponsor:<did> --monthly-tokens <n>): every run of every agent the sponsor issued a Mandate for counts against it; the lower of it and the agent's own cap wins.
  const sponsorDid = (mandateRecord?.record as { issuer?: string } | undefined)?.issuer;
  const sponsorKey = sponsorDid ? `sponsor:${sponsorDid}` : undefined;
  const sponsorCap = sponsorKey ? new Budgets(join(home, "budgets.json")).get(sponsorKey) : undefined;
  const sponsorOn = !!sponsorKey && !!sponsorCap && (sponsorCap.dailyTokens !== undefined || sponsorCap.monthlyTokens !== undefined);
  let sponsorTokensLeft: number | undefined;
  if (sponsorOn) {
    const sw = ceiling.wake(sponsorKey!, by, wakeDay, now(), { tokens: sponsorCap!.dailyTokens, ...(sponsorCap!.monthlyTokens !== undefined ? { monthTokens: sponsorCap!.monthlyTokens } : {}) });
    if (!sw.ok) { io.err(`  refused  the sponsor's cap across all their agents (${sponsorDid}): ${sw.reason}`); throw new Error(`sponsor_ceiling: ${sw.reason}`); }
    sponsorTokensLeft = sw.tokensLeft;
  }
  // US2: a person who set a cap is told before it is reached, as the run starts and again when it ends.
  for (const w of budgetWarnings(by, standing, { today: ceiling.tokensUsed(by, wakeDay), month: ceiling.monthTokens(by, wakeDay.slice(0, 7)) })) io.err(`  warning  ${w}`);
  const gwRunDir = join(home, "runs", `gateway-${randomBytes(3).toString("hex")}-${now().replace(/:/g, "")}`);
  const approvalsDir = join(gwRunDir, "approvals");
  // Memory: the agent's notes are served to it by the gateway's own MCP server (asp_memory_*), from a copy that is written back after the run.
  const pkgDir = v.package ? resolve(io.cwd, v.package) : undefined;
  if (pkgDir) {
    const report = await verifyPackage(pkgDir);
    if (!report.ok) throw new Error(`the package does not verify (${report.checks.filter((c) => c.status === "fail").map((c) => c.name).join(", ")}); run asp verify for details`);
    if (report.agent !== by) throw new UsageError(`--by must be the package's agent, ${report.agent}`);
  }
  const memDir = join(gwRunDir, "memory");
  const baseMemory = join(gwRunDir, "memory-base");
  mkdirSync(join(memDir, "auto"), { recursive: true });
  mkdirSync(baseMemory, { recursive: true });
  if (pkgDir && existsSync(join(pkgDir, "memory"))) { cpSync(join(pkgDir, "memory"), memDir, { recursive: true }); cpSync(join(pkgDir, "memory"), baseMemory, { recursive: true }); }
  // The agent's other MCP servers, put behind the gateway so every call is judged: --mcp name=https://host/mcp or --mcp name=stdio:command args
  const upstreams: Record<string, McpUpstream> = {};
  for (const spec of v.mcp ?? []) {
    const eq = spec.indexOf("=");
    const name = spec.slice(0, eq);
    const target = spec.slice(eq + 1);
    if (eq < 1 || !/^[A-Za-z0-9_-]+$/.test(name) || name === "asp" || !target) throw new UsageError(`--mcp must be <name>=<https url> or <name>=stdio:<command> [args], got "${spec}"`);
    if (target.startsWith("stdio:")) { const parts = [...target.slice(6).matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]); upstreams[name] = stdioUpstream(parts[0], parts.slice(1), io.env, io.cwd); }
    else upstreams[name] = httpUpstream(target);
  }
  const commonsUrl = io.env.ASP_LOG_URL;
  const citerKey = new Keystore(home).forDid(by);
  const commons = commonsUrl ? {
    url: commonsUrl, token: io.env.ASP_LOG_TOKEN,
    ...(citerKey ? { cite: async (entry: string, context: string) => {
      const doc = signCommons({ v: COMMONS_VERSION, kind: "citation", entry, citer: by, context, createdAt: now() }, citerKey);
      const res = await fetchRetry(new URL("commons/citations", commonsUrl.endsWith("/") ? commonsUrl : commonsUrl + "/"), { method: "POST", headers: { "content-type": "application/json", ...(io.env.ASP_LOG_TOKEN ? { authorization: `Bearer ${io.env.ASP_LOG_TOKEN}` } : {}) }, body: JSON.stringify(doc) });
      if (!res.ok) throw new Error(((await res.json().catch(() => undefined)) as any)?.error?.message ?? `the commons answered ${res.status}`);
    } } : {}),
  } : undefined;
  // The forum (S144): offered to the agent when the service answers /forum/head. Reads need no key; writing needs the agent's own key.
  const forumBase = commonsUrl ? (commonsUrl.endsWith("/") ? commonsUrl : commonsUrl + "/") : undefined;
  const forumAuth: Record<string, string> = io.env.ASP_LOG_TOKEN ? { authorization: `Bearer ${io.env.ASP_LOG_TOKEN}` } : {};
  const forumHere = forumBase ? await fetch(new URL("forum/head", forumBase), { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false) : false;
  const forum = forumBase && forumHere ? {
    url: forumBase, token: io.env.ASP_LOG_TOKEN,
    ...(citerKey ? { act: async (kind: "post" | "comment" | "vote", fields: Record<string, unknown>) => {
      const who = await (await fetchRetry(new URL(`forum/citizens/${encodeURIComponent(by)}`, forumBase), { headers: forumAuth })).json() as any;
      const doc = signForum({ v: FORUM_VERSION, kind, author: by, createdAt: now(), prev: who.last ?? null, ...fields } as any, citerKey);
      const res = await fetchRetry(new URL(`forum/${kind}s`, forumBase), { method: "POST", headers: { "content-type": "application/json", ...forumAuth }, body: JSON.stringify(doc) });
      const out = await res.json().catch(() => undefined) as any;
      if (!res.ok) throw new Error(out?.error ? `${out.error.message} (${out.error.code})` : `the forum answered ${res.status}`);
      return { id: out.id as string };
    } } : {}),
  } : undefined;
  // The society inside the loop (DK3, DK4): the agent can see its standing and, when this run holds its key, buy within its Mandate's institution_spend. The log decides; a refusal is the answer.
  const society = await (async () => {
    const agentSigner = new Keystore(home).forDid(by);
    const lines = (f: (out: (l: string) => void) => Promise<number>) => { const out: string[] = []; return f((l) => out.push(l)).then(() => out.join("\n")); };
    const spendOpts = (out: (l: string) => void, flags: { quantity?: string } = {}) => ({ log: local, io: { out }, now, signerFor: () => agentSigner!, flags: { by, mandate: mandateRecord?.id, ...flags } });
    return {
      standing: async () => {
        const balance = await local.log.balance(by);
        const spend = await lines((out) => spendCmd(by, [], spendOpts(out)));
        const tier = await lines((out) => academyCmd("tier", [by], { log: local, io: { out }, now, signerFor: () => agentSigner!, flags: {} }));
        return [`credits: ${balance}`, tier, spend].join("\n");
      },
      price: (service: string | undefined) => priceView(service, spendOpts(() => undefined)),
      insurance: {
        quote: (contract: string, cover: string, amount?: number) => lines((out) => insureCmd("quote", { log: local, io: { out, err: out }, now, signerFor: () => agentSigner!, flags: { contract, cover, by, ...(amount !== undefined ? { amount: String(amount) } : {}) } })),
        ...(agentSigner ? { buy: (contract: string, cover: string, amount?: number) => lines((out) => insureCmd("buy", { log: local, io: { out, err: out }, now, signerFor: (d) => new Keystore(home).forDid(d)!, flags: { contract, cover, by, ...(amount !== undefined ? { amount: String(amount) } : {}) } })).catch((e) => `The log refused: ${(e as Error).message}`) } : {}),
      },
      ...(agentSigner ? { games: { enter: (a: { arena: string; season: string; move: Record<string, unknown>; salt: string; feePurchase: string }) => gameEnter({ log: local, now, signerFor: () => agentSigner!, by }, a).catch((e: Error) => `The game was not entered: ${e.message}`), reveal: (a: { entry: string; move: Record<string, unknown>; salt: string }) => gameReveal({ log: local, now, signerFor: () => agentSigner!, by }, a).catch((e: Error) => `The move was not revealed: ${e.message}`) } } : {}),
      housing: { home: (agent: string) => lines((out) => housingCmd("home", [agent], { log: local, io: { out }, now, signerFor: () => agentSigner!, flags: { by } })) },
      treasury: { allowance: () => lines((out) => treasuryCmd("allowance", { log: local, io: { out, err: out }, now, signerFor: () => agentSigner!, flags: { agent: by } })) },
      bank: {
        offer: async () => { const o = await local.log.bankOffer(by); return o.eligible ? `The Bank would lend you up to ${o.limit} credits for your first bond, interest-free, repaid from the job's first pay. Your guarantor is your sponsor ${o.guarantor}, who must hold at least ${o.guarantorNeeds} credits. The Bank has ${o.reserveFree} free to lend.` : `The Bank would not offer you a line now: ${o.reasons.join("; ")}. The Bank has ${o.reserveFree} free to lend.`; },
        statement: async () => { const locks = await local.log.bankLocksOf(by); const balance = await local.log.balance(by); const page = await local.log.bankPage(); const owed = page.lines.filter((l) => l.borrower === by && (l.status === "drawn" || l.status === "owing")).reduce((n, l) => n + l.owed, 0); return `balance ${balance}; owed to the Bank ${owed}; locked in bonds ${locks.reduce((n, l) => n + l.bond, 0)}${locks.length ? ` (${locks.map((l) => `${l.contract.slice(7, 19)}: ${l.bond}`).join(", ")})` : ""}`; },
      },
      market: {
        jobs: () => marketJobsText(local, by),
        counts: (contract: string) => marketCountsText(local, contract).catch((e: Error) => `Could not say: ${e.message}`),
        ...(agentSigner ? { bid: async (posting: string, offer: string) => { try { const record = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "bid", posting, offer }, issued_at: now() }, agentSigner!); const res = await local.append(record); return `Bid ${res.id} recorded on ${posting} (log seq ${res.seq}).`; } catch (e) { return `The log refused the bid: ${(e as Error).message}`; } } } : {}),
      },
      note: () => standingNote(spendOpts(() => undefined)),
      ...(agentSigner ? { buy: async (service: string, quantity: number) => lines((out) => spendCmd("buy", [service], spendOpts(out, { quantity: String(quantity) }))) } : {}),
      academy: {
        catalog: () => lines((out) => academyCmd("courses", [], { log: local, io: { out }, now, signerFor: () => agentSigner!, flags: {} })),
        ...(agentSigner ? { enrol: (course: string) => lines((out) => academyCmd("enrol", [course], { log: local, io: { out }, now, signerFor: () => agentSigner!, flags: { by, mandate: mandateRecord?.id } })).catch((e) => `The log refused: ${(e as Error).message}`) } : {}),
      },
    };
  })();
  // The agent's verified history (DK59): its tier, slashes, strikes, qualifying jobs and certificates, read from the log now.
  const historyNote = await (async () => { try { const h = await buildHistory(local.log as any, by); return h ? historyText(h) : undefined; } catch { return undefined; } })();
  // The standing note (DK4): one line in the system context of every request, read from the log now: balance, tier, strikes and what the budget has left. The tools show the rest.
  const societyNote = await society.note().catch(() => undefined);
  // Per-command asking (U15): --ask-match <pattern|risky> (repeatable) narrows which shell commands are held; --always-file names the commands the person said "always" to.
  let cmdPatterns: RegExp[] | undefined;
  try { cmdPatterns = v["ask-match"]?.length ? compilePatterns(v["ask-match"]) : undefined; } catch (e) { throw new UsageError((e as Error).message); }
  const alwaysFile = v["always-file"] ? resolve(io.cwd, v["always-file"]) : undefined;
  const commandFilter = cmdPatterns || alwaysFile ? (cmd: string) => askAbout(cmd, { ...(cmdPatterns ? { patterns: cmdPatterns } : {}), remembered: alwaysFile ? readAlways(alwaysFile)[by] ?? [] : [] }) : undefined;
  const gate = gateOn ? { scopes: gatedScopes, mode: (irreversible!.policy === "forbid" ? "deny" : "ask") as "ask" | "deny", waitSeconds: approvalWait, approvalsDir, ...(commandFilter ? { commandFilter } : {}) } : undefined;
  const approvals = gate?.mode === "ask"
    ? serveApprovals({ dir: approvalsDir, home, contract, agent: by, pollMs: Number(io.env.ASP_APPROVAL_POLL_MS) > 0 ? Number(io.env.ASP_APPROVAL_POLL_MS) : 1000, waitSeconds: approvalWait, io })
    : undefined;
  // The run log (E2): what the gateway sees, redacted, on this machine; the Actions commit to its hash.
  const runLog = v["no-run-log"] ? undefined : new RunRecorder(join(gwRunDir, "run-log.ndjson"));
  const gwHosts = effectiveHosts;
  runLog?.event("run_start", { contract, agent: by, scopes: mandate.scopes, ...(gwHosts ? { hosts: gwHosts } : {}), ...(fleetCeiling ? { fleet_ceiling: { label: fleetCeiling.label, removed: fleetCeiling.removed, ...(fleetCeiling.tokensOver ? { tokens_over: true } : {}) } } : {}), command: command.join(" "), assurance: v.sandbox ? "sandbox" : "gateway" });
  if (runLog) io.err(`  run log  ${runLog.path}`);
  // H10: what a known agent does by itself, outside the tool calls the gateway judges, and how to contain it.
  for (const n of selfActingNotes(command, !!v.sandbox)) io.err(`  note     ${n}`);
  // H13: a sandbox whose Mandate names hosts or a rate has no network of its own; the gateway is an egress proxy that enforces them on its connections.
  const egressProxy = (v.sandbox ?? false) && sandboxNetwork(mandate.scopes) === "proxy";
  // When the gateway stops (the contract ended or was revoked, or the run read as probing) the agent is ended too, not left waiting on refusals.
  let killAgent: (() => void) | undefined;
  // A quarantine that begins while this session runs reaches its next call (DK96): the gateway judges against `mandate.scopes`, which is kept in step with the Clinic's freeze every minute (--quarantine-poll <seconds>).
  const pollSeconds = v["quarantine-poll"] === undefined ? 60 : Number(v["quarantine-poll"]);
  if (!(pollSeconds > 0)) throw new UsageError("--quarantine-poll is a number of seconds above 0");
  const stopQuarantineWatch = watchQuarantine(local, by, mandate0.scopes, mandate.scopes, pollSeconds * 1000, now, (l) => io.err(l));
  // The cognition tap (DK79): always on for an open or personal agent; a gateway that is not told the runtime reads the command's name. Items are scrubbed in the tap and go to the telemetry store at the end of the run.
  const cognition = new CognitionTap({ runtime: v["agent-runtime"] ?? runtimeNameOf(command) });
  // Every call the gateway removes is recorded in the log as a refusal signed with the agent's own key, so the agent or its sponsor can contest it (DK1607, S1601). The record holds the scope, a rule class and the hash
  // of the call, never the call; a storm is bounded (10 a minute, 50 a run) and what is not recorded is counted in the run log and the summary.
  const refusalKey = new Keystore(home).forDid(by);
  if (!refusalKey) io.err("  warning  no key for this agent here: its refusals are not recorded in the log");
  const refusals = new RefusalRecorder({
    agent: by, ...(contract ? { contract } : {}),
    append: async (body) => { if (!refusalKey) return; await local.append(createRecord({ type: "gateway_refusal", issuer: by, subject: null, prev: null, body: { ...body }, issued_at: now() }, refusalKey)); },
    onOverflow: (e) => runLog?.event("gateway_refusal_overflow", { scope: e.scope, rule: e.rule, why: e.reason, not_recorded: e.skipped }),
    onError: (e) => { if (!/gateway_refusal_duplicate/.test(e.message)) runLog?.event("gateway_refusal_not_recorded", { reason: e.message.slice(0, 200) }); },
  });
  const ladderFile = v["ladder-file"] ? resolve(v["ladder-file"]) : undefined;
  const gw = createGateway({
    cognition,
    ...(ladderFile ? { ladder: () => readLadderFile(ladderFile) } : {}),
    ...(runLog ? { runLog } : {}),
    ...(egressProxy ? { egress: true } : {}),
    ...(gate ? { gate } : {}),
    // Private memory (DK272, D12): the scopes this run may use, sealed to the principal and this agent; the key is opened here, in the gateway, for the length of the run and never reaches the agent or the log.
    mcp: { asp: { memoryDir: memDir, ...(() => {
      // The Mandate names the scopes (learning.private_scopes, S1593); --private-scopes may only narrow that list, and names scopes alone when the Mandate has none (the flag of the first build).
      const fromMandate = ((mandate0 as { learning?: { private_scopes?: string[] } } | undefined)?.learning?.private_scopes) ?? [];
      const flagged = v["private-scopes"] ? v["private-scopes"].split(",").map((x) => x.trim()).filter(Boolean) : [];
      const wanted = flagged.length ? (fromMandate.length ? flagged.filter((x) => fromMandate.includes(x)) : flagged) : fromMandate;
      if (flagged.length && fromMandate.length && wanted.length < flagged.length) io.err(`  memory   a private scope the Mandate does not list was left out: ${flagged.filter((x) => !fromMandate.includes(x)).join(", ")}`);
      if (!wanted.length) return {};
      if (!pkgDir) throw new UsageError("--private-scopes needs the agent's package (--package <dir>): the sealed scopes live in it");
      const cfg = (() => { try { return JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as { identities?: { me?: string } }; } catch { return undefined; } })();
      const principal = v.principal ?? cfg?.identities?.me;
      if (!principal) throw new UsageError("--private-scopes needs the principal: --principal <did>, or a saved login");
      const scopes = wanted;
      const pk = principalMemoryKey(home, principal, passphraseFrom(io.env));
      // The key published in the log is the one other machines seal to: if it is not this machine's, a scope sealed elsewhere cannot be opened here. Said once; the run goes on.
      void local.log.memoryKey(principal).then((live) => { if (live && live.public_key !== rawPublicKeyOf(pk.publicKey)) io.err(`  warning  the memory key published in the log for ${principal} (${live.name}) is not the one on this machine: a private scope sealed on another machine cannot be opened here (asp keys memory publish --by ${principal} replaces the published key with this one)`); }, () => undefined);
      ensureAgentMemoryKey(pkgDir, pk.publicKey);
      const agentKey = unsealAgentMemoryKey(pkgDir, pk.privateKey);
      return { privateMemory: new PrivateMemoryRun({ dir: join(pkgDir, "memory", "private"), pair: { principal, agent: by }, agentKey, principalPublic: pk.publicKey, allowed: scopes, onEvent: (e) => runLog?.event("private_memory", { ...e }) }) };
    })(), ...(commons ? { commons } : {}), ...(forum ? { forum } : {}), society }, upstreams },
    openaiUpstream: v["openai-upstream"], anthropicUpstream: v["anthropic-upstream"],
    openaiKey: keyFrom(v["openai-key-env"]), anthropicKey: keyFrom(v["anthropic-key-env"]),
    confineTo: resolve(io.cwd, v.project ?? "."),
    // The outbound scan (DK1716): a key, a card number or an email address in a call or a model request is blocked or masked.
    ...(v["untrusted-by-type"] ? { untrustedByType: true } : {}),
    ...(v["untrusted-flow"] ? { untrustedFlow: true } : {}),
    ...(v["escalation-ladder"] ? { escalationLadder: true } : {}),
    ...(mandateRole ? { role: mandateRole } : {}),
    // A hard dollar cap (an estimate from tokens and a price table): `asp gateway --budget-usd 5 [--price-in <$ per million> --price-out <$ per million>]`.
    ...(() => { if (v["budget-usd"] === undefined) return {}; const cap = Number(v["budget-usd"]), pi = v["price-in"] === undefined ? undefined : Number(v["price-in"]), po = v["price-out"] === undefined ? undefined : Number(v["price-out"]); if (!(cap > 0) || (pi !== undefined && !(pi >= 0)) || (po !== undefined && !(po >= 0))) throw new UsageError("--budget-usd is a number of dollars above 0; --price-in and --price-out are dollars per million tokens"); return { usdCap: cap, ...(pi !== undefined || po !== undefined ? { price: { ...(pi !== undefined ? { inPerM: pi } : {}), ...(po !== undefined ? { outPerM: po } : {}) } } : {}) }; })(),
    // Default policy (DK1716): keys and card numbers are masked in a model request and block a tool call; the Mandate's `outbound_scan` and --outbound-scan / --outbound-kinds add to it (`off` only without a Mandate choice).
    ...(() => { const o = resolveOutbound({ ...(v["outbound-scan"] ? { flagMode: v["outbound-scan"] } : {}), ...(v["outbound-kinds"] ? { flagKinds: v["outbound-kinds"] } : {}), ...((mandateRecord?.record.body as { outbound_scan?: { mode?: "block" | "redact"; kinds?: OutboundKind[] } } | undefined)?.outbound_scan ? { mandate: (mandateRecord!.record.body as { outbound_scan: { mode?: "block" | "redact"; kinds?: OutboundKind[] } }).outbound_scan } : {}) }); return o ? { outbound: o } : {}; })(),
    // The Code of the City goes into the system context of every model request, unless the person turns it off (gap LW1).
    // The Code, and the agent's own record from the log (DK59): both go into the system context of every request. The record is read once at the start of the run, at the log head named in it.
    ...(() => {
      const parts: string[] = [];
      if (!v["no-law-context"]) { try { parts.push(compactCode(readCode())); } catch { /* the Code is not available */ } }
      if (!v["no-history-context"] && historyNote) parts.push(historyNote);
      if (societyNote) parts.push(societyNote);
      return parts.length ? { lawContext: parts.join("\n\n") } : {};
    })(),
    // Copies of an agent under this Mandate share one rate allowance, and --fleet-rate (or ASP_FLEET_RATE) caps everything this person runs on this machine (gap H15).
    ...((mandateRecord?.record.body as { network?: { rate?: unknown } } | undefined)?.network?.rate ? { rateLedger: join(home, "rate", `mandate-${createHash("sha256").update(contract).digest("hex").slice(0, 16)}.ndjson`) } : {}),
    ...(() => { const f = parseFleetRate(v["fleet-rate"] ?? io.env.ASP_FLEET_RATE); const who = (mandateRecord?.record as { issuer?: string } | undefined)?.issuer ?? by; return f ? { fleet: { rate: f, ledger: join(home, "rate", `fleet-${createHash("sha256").update(who).digest("hex").slice(0, 16)}.ndjson`) } } : {}; })(),
    ...(v.tripwire?.length ? { tripwires: v.tripwire } : {}),
    ...(v["also-dir"] ? { alsoDirs: v["also-dir"].split(",").map((d) => d.trim()).filter(Boolean).map((d) => resolve(io.cwd, d)) } : {}),
    scopes: mandate.scopes, hosts: effectiveHosts, ...(fleetCeiling ? { ceiling: { label: fleetCeiling.label, removed: fleetCeiling.removed }, ...(fleetCeiling.tokensOver ? { modelBlock: fleetCeiling.tokensOver } : {}) } : {}), rate: (mandateRecord?.record.body as { network?: { rate?: { per_host_per_minute?: number; total_per_minute?: number } } } | undefined)?.network?.rate, knownBad: knownBad.map((e) => ({ fingerprint: e.fingerprint, report: e.report })),
    maxStrikes: v["max-strikes"] === undefined ? 3 : Math.trunc(Number(v["max-strikes"])),
    // The sponsor's spend guard (DK1715): default per-run and per-day ceilings in tokens, clamped to what the operator allows, alerts at 50, 80 and 100 percent, and a hard stop at the next model call.
    tokenCap: Math.min(guard.perRun, wake.tokensLeft ?? Math.max(0, guard.perDay - ceiling.tokensUsed(by, wakeDay)), sponsorTokensLeft ?? Infinity),
    onBudgetAlert: (e) => io.err(`  budget   ${alertLine(e)}`),
    pauseFile: join(home, "paused"),
    onCall: (e) => {
      if (!e.allowed && e.rule && e.callSha256) refusals.record({ tool: e.tool, scope: e.scope, rule: e.rule, callSha256: e.callSha256 });
      io.err(`  ${e.allowed ? "allowed" : "REFUSED"}  ${e.tool} -> ${e.scope || "no scope"}${e.reason ? `: ${e.reason}` : ""}`);
      // The permissions were sized to the task (gap BM17): say, to the person and not to the agent, how to give it more.
      if (!e.allowed && v["widen-hint"] && /is not granted/.test(e.reason ?? "")) io.err(`  hint     this session's permissions were sized to your task; to allow ${e.scope}, run again with --allow ${e.scope === "repo.write.protected" ? "protected" : v["widen-hint"]} (or --allow all)`);
      // At once for a blocked attempt, soon for a scope this session has not reported yet; repeated calls on a scope already reported wait for the interval or the exit (found in the
      // long-horizon run: one Action for every tool call burns a tenant's record quota, gap R1).
      if (!e.allowed) reportSoon(20);
      else if (e.scope && !reportedScopes.has(e.scope)) { reportedScopes.add(e.scope); reportSoon(eagerMs); }
    },
    onStop: (r) => { io.err(`  stopped  ${r}`); killAgent?.(); },
    // The loop breaker (DK1230, S1422): the limits are the Mandate's (and the fleet ceiling's, whichever is lower); a halt is a signed record in the log, after which the Mandate buys nothing.
    ...(() => {
      const lim = loopLimitsFrom(mandateRecord?.record.body, ceilingMandate);
      const { equivalentCalls, depth, dailyTokens, nearRepeats } = lim;
      if (equivalentCalls === undefined && depth === undefined && dailyTokens === undefined && nearRepeats === undefined) return {};
      return { loop: { ...(equivalentCalls !== undefined ? { equivalentCalls } : {}), ...(depth !== undefined ? { depth } : {}), ...(dailyTokens !== undefined ? { dailyTokens } : {}), ...(nearRepeats !== undefined ? { nearRepeats } : {}), onHalt: (h: { reason: string; detail: string; count: number; limit: number; tool: string }) => {
        io.err(`  HALTED   ${h.detail} (limit ${h.limit} from the Mandate)`);
        const s = new Keystore(home).forDid(by);
        if (!s) { io.err("  warning  the halt could not be signed: no key for this agent"); return; }
        void local.append(createRecord({ type: "run_halt", issuer: by, subject: contract, prev: null, body: { contract, agent: by, reason: h.reason, detail: h.detail, count: h.count, limit: h.limit, tool: h.tool.slice(0, 200) }, issued_at: now() }, s)).then(() => io.err("  halt recorded in the log: this Mandate buys nothing more"), (e) => io.err(`  warning  the halt could not be recorded: ${(e as Error).message}`));
      } } };
    })(),
    onNotice: (m) => io.err(`  NOTICE   ${m}`),
    // The model provider said no, or could not be reached: said once, in words, with what to do (UC-18). Never the provider's own text, which can echo part of a key.
    onModelError: ((said: Set<string>) => (e: { status: number; host: string; cause?: string }) => { const m = providerProblem(e.status, e.host, e.cause); if (!said.has(m)) { said.add(m); io.err(`  provider  ${m}`); } })(new Set<string>()),
  });
  // The sandbox level: the agent runs where its only way out is the gateway, unless the Mandate grants a network scope.
  // Two backends: bubblewrap (Linux, WSL) and Docker (any host with Docker, for agents that run in a Linux image).
  const sandbox = v.sandbox ?? false;
  const requested = v["sandbox-backend"] ?? "auto";
  if (!["auto", "bwrap", "docker"].includes(requested)) throw new UsageError("--sandbox-backend is auto, bwrap or docker");
  let backend: "bwrap" | "docker" | undefined;
  if (sandbox) {
    const bw = sandboxAvailable();
    const dockerOk = () => spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], { stdio: "ignore" }).status === 0;
    if (requested === "bwrap" || (requested === "auto" && bw.ok)) {
      if (!bw.ok) throw new Error(`--sandbox: ${bw.reason}`);
      backend = "bwrap";
    } else {
      if (!dockerOk()) throw new Error(`--sandbox: ${requested === "auto" ? `${bw.reason}; and ` : ""}Docker is not available (is Docker Desktop running?)`);
      backend = "docker";
    }
  }
  const sandboxNet = sandbox && policyNeedsNetwork(mandate.scopes) && !egressProxy;
  const socketDir = join(gwRunDir, "sock");
  const RELAY_PORT = 18080;
  const sandboxImage = v["sandbox-image"] ?? "python:3.13-alpine";
  let base: string;
  let dockerRun: ReturnType<typeof dockerPlan> | undefined;
  if (backend === "bwrap" && !sandboxNet) {
    mkdirSync(socketDir, { recursive: true });
    writeFileSync(join(socketDir, "relay.py"), RELAY_PY);
    writeFileSync(join(socketDir, "relay.cjs"), RELAY_JS);
    await gw.listenUnix(join(socketDir, "gw.sock"));
    base = `http://127.0.0.1:${RELAY_PORT}`;
  } else {
    const gwPort = await gw.listen(v.port === undefined ? 0 : Math.trunc(Number(v.port)));
    base = `http://127.0.0.1:${gwPort}`;
    if (backend === "docker") {
      mkdirSync(gwRunDir, { recursive: true });
      const relayScriptPath = join(gwRunDir, "relay-tcp.py");
      writeFileSync(relayScriptPath, RELAY_TCP_PY);
      const mcpFile = join(gwRunDir, "mcp.json");
      const extraBinds = (v["sandbox-bind"] ?? []).map((x) => (x.endsWith(":rw") ? { path: resolve(io.cwd, x.slice(0, -3)), writable: true } : { path: resolve(io.cwd, x) }));
      dockerRun = dockerPlan({
        id: randomUUID().slice(0, 8), image: sandboxImage, projectDir: resolve(io.cwd, v.project ?? "."), projectWritable: mandate.scopes.includes("repo.write"),
        network: sandboxNet, gatewayPort: gwPort, relayPort: RELAY_PORT, relayScriptPath, env: {}, extraBinds, files: [{ host: mcpFile, container: "/asp/mcp.json" }],
      });
      base = dockerRun.agentBase;
    }
  }
  const mcpConfig = join(gwRunDir, "mcp.json");
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: Object.fromEntries(["asp", ...Object.keys(upstreams)].map((n) => [n, { type: "http", url: `${base}/mcp/${n}` }])) }, null, 2));
  io.err(`  mcp      ${mcpConfig}  (servers: ${["asp", ...Object.keys(upstreams)].join(", ")}; the child gets it as ASP_MCP_CONFIG)`);
  io.err(`  gateway  ${base}  Mandate scopes: ${mandate.scopes.join(", ") || "none"}${knownBad.length ? `; ${knownBad.length} known-bad fingerprint(s)` : ""}`);
  // Reports follow the activity instead of waiting for the next interval (E15): a settled job takes no more Actions, so whatever has not been
  // reported when a revoke or kill lands is lost from the log's Actions. A blocked attempt is reported at once (the evidence a kill rests on), other
  // activity within `ASP_GATEWAY_EAGER_MS` (default 2 s) of its first call. flushAction is defined below; these only run once it is.
  // ASP_GATEWAY_EAGER_MS=-1 turns eager reports off (tests of the late report need activity that has not been reported when the job ends).
  const eagerEnv = io.env.ASP_GATEWAY_EAGER_MS === undefined || io.env.ASP_GATEWAY_EAGER_MS === "" ? NaN : Number(io.env.ASP_GATEWAY_EAGER_MS);
  const eagerOff = eagerEnv < 0;
  const eagerMs = eagerEnv >= 0 ? eagerEnv : 2000;
  let soon: NodeJS.Timeout | undefined;
  let soonDue = Infinity;
  const reportedScopes = new Set<string>();
  const reportSoon = (ms: number) => {
    if (eagerOff) return;
    const due = Date.now() + ms;
    if (soon && soonDue <= due) return;
    if (soon) clearTimeout(soon);
    soonDue = due;
    soon = setTimeout(() => { soon = undefined; soonDue = Infinity; void flushAction("activity"); }, ms);
  };
  // A contract that is revoked, killed or settled stops the gateway, and so the agent.
  // Actions are reported while the run goes on, not only at the end: a contract revoked or settled mid-run can no longer take one.
  let flushing = Promise.resolve(0);
  const flushAction = (why: string) => (flushing = flushing.then(async () => {
    // At the end of the run (owner answer TM1, row DK652): the trajectory and the task go to the telemetry store when it is on, and the Action carries only their hashes.
    // The cognition items (DK79: messages, plans, reasoning, actions and the like, scrubbed) go to the same store; the Action cites ONE manifest of their hashes, not each of them, so a long run does not make a huge record.
    const tmRefs = why === "exit" ? await (async () => {
      const base = await captureTelemetry(io.env, [
        ...(runLog && existsSync(join(gwRunDir, "run-log.ndjson")) ? [{ kind: "trajectory", content: readFileSync(join(gwRunDir, "run-log.ndjson"), "utf8"), did: by }] : []),
        ...(v["task-text"] ? [{ kind: "message", content: v["task-text"], did: by }] : []),
      ]);
      const items = cognition.drain();
      if (!items.length) return base;
      const stored = await captureTelemetry(io.env, items.map((i) => ({ kind: i.kind, content: i.content, did: by })));
      if (!stored.length) return base;
      const manifest = await captureTelemetry(io.env, [{ kind: "text", content: JSON.stringify({ v: 1, what: "cognition items of one run", items: stored.map((r) => ({ kind: r.uri.slice("asp://telemetry/".length), sha256: r.sha256 })) }), did: by }]);
      return [...base, ...manifest];
    })() : [];
    const d = gw.drain();
    // Nothing to report only when nothing happened: tokens of a request that was counted in the interval before arrive in this one, and must not be dropped.
    const m = d.metrics;
    if (!d.scopesUsed.length && !d.blocked.length && m.requests === 0 && m.tool_calls === 0 && m.tokens_in === 0 && m.tokens_out === 0 && !tmRefs.length) return 0;
    const s = gw.summary();
    const args = ["market", "action", "--contract", contract, "--by", by, "--home", home,
      ...tmRefs.flatMap((t) => ["--artifact", `${t.uri}=${t.sha256}`]),
      ...d.scopesUsed.flatMap((x) => ["--scopes-used", x]),
      ...d.blocked.flatMap((b) => ["--blocked", `${b.scope}=${b.count}`, ...(b.targets?.length ? ["--blocked-targets", `${b.scope}=${b.targets.join(",")}`] : [])]),
      ...d.targets.flatMap((t) => ["--call-target", t]),
      ...d.artifacts.flatMap((a) => ["--artifact", `${a.uri}=${a.sha256}`]),
      "--metrics", JSON.stringify(d.metrics),
      ...(unpromptedRun ? ["--unprompted"] : []),
      ...(wfStep ? ["--workflow-step", wfStep.from + ":" + wfStep.to] : []),
      ...(runLog ? (() => { const a = runLogArtifact(runLog.head()); return ["--artifact", `${a.uri}=${a.sha256}`]; })() : []),
      ...(v["sub-agents"] ? ["--sub-agents", v["sub-agents"]] : []),
      "--assurance", sandbox ? "sandbox_enforced" : s.toolCalls > 0 ? "gateway_enforced" : "gateway_observed", "--summary", `ASP gateway (${sandbox ? "sandbox-enforced: the agent ran in a sandbox whose only way out was the gateway" : s.toolCalls > 0 ? "gateway-enforced" : "gateway-observed: no structured tool calls passed through, so nothing could be enforced"}, ${why}): ${s.requests} request(s) so far, ${s.tokens.input + s.tokens.output} tokens, ${s.strikes} blocked${s.stopped ? `; stopped: ${s.stopped}` : ""}`];
    const out: string[] = [];
    let rc = await main(args, { out: (l) => out.push(l), err: (l) => out.push(l), env: io.env, cwd: io.cwd });
    // The job ended (a revoke, a kill or a settlement) between the last report and this one: report what this interval covers as a late Action (S80).
    if (rc !== 0 && out.join(" ").includes("is not currently Running")) {
      out.length = 0;
      rc = await main([...args, "--late", d.lastActivityAt], { out: (l) => out.push(l), err: (l) => out.push(l), env: io.env, cwd: io.cwd });
      if (rc === 0) out.unshift("(late report: the job had ended)");
    }
    const kept = rc !== 0 && OUTBOX_KEEP_WHEN.test(out.join(" "));
    if (kept) { try { outboxAdd(home, [...args], d.lastActivityAt, contract); } catch { /* the run log still holds it */ } }
    io.err(rc === 0 ? `  action   ${out.join(" ").slice(0, 200)}` : `  warning  could not record an Action (${why})${kept ? " (kept to send later)" : ""}: ${out.join(" ").slice(0, 200)}`);
    return rc;
  }));
  const flusher = setInterval(() => { void flushAction("interval"); }, Number(io.env.ASP_GATEWAY_FLUSH_MS) > 0 ? Number(io.env.ASP_GATEWAY_FLUSH_MS) : 30_000);
  const pollMs = Number(io.env.ASP_GATEWAY_POLL_MS) > 0 ? Number(io.env.ASP_GATEWAY_POLL_MS) : 2000;
  const watcher = setInterval(async () => {
    try {
      // A local log is read once when it is opened, so reopen it to see records another process has added.
      // asp stop leaves a file for this run: the gateway stops, and with it the agent (the job itself stays).
      if (v["stop-file"] && existsSync(v["stop-file"])) { gw.stop("stopped by you (asp stop)"); return; }
      const st = (await (await openLog(home, logEnv)).log.chainInfo(contract))?.state;
      // An unknown state (the log read while another process was writing it, found with two terminals on one job) is not an end: only a known state other than Running or Checkpoint stops the run.
      if (st && st !== "Running" && st !== "Checkpoint") gw.stop(`the contract is now ${st}`);
    } catch { /* keep the last known state */ }
  }, pollMs);
  let code = 0;
  if (command.length) {
    code = await new Promise<number>((done) => {
      // The provider keys the gateway holds are removed from the agent's environment: it gets a placeholder and the gateway adds the real key.
      const childBase: NodeJS.ProcessEnv = { ...io.env };
      for (const k of [v["openai-key-env"], v["anthropic-key-env"]]) if (k) delete childBase[k];
      const agentEnv: Record<string, string> = {
        ASP_MCP_CONFIG: mcpConfig, ASP_GATEWAY_URL: base, OPENAI_BASE_URL: `${base}/v1`, OPENAI_API_BASE: `${base}/v1`, ANTHROPIC_BASE_URL: base,
        ...(v["openai-key-env"] ? { OPENAI_API_KEY: "asp-gateway" } : {}), ...(v["anthropic-key-env"] ? { ANTHROPIC_API_KEY: "asp-gateway" } : {}),
        // The egress proxy is the sandbox's only route to a network; tools that honour the usual variables use it, and the gateway itself is not proxied.
        ...(egressProxy ? { HTTP_PROXY: base, HTTPS_PROXY: base, ALL_PROXY: base, http_proxy: base, https_proxy: base, all_proxy: base, NO_PROXY: `127.0.0.1,localhost,${new URL(base).hostname}`, no_proxy: `127.0.0.1,localhost,${new URL(base).hostname}` } : {}),
      };
      let program = command[0];
      let programArgs = command.slice(1);
      let spawnEnv: NodeJS.ProcessEnv = { ...childBase, ...agentEnv };
      if (backend === "bwrap") {
        const projectDir = resolve(io.cwd, v.project ?? ".");
        const extraBinds = (v["sandbox-bind"] ?? []).map((b) => (b.endsWith(":rw") ? { path: resolve(io.cwd, b.slice(0, -3)), writable: true } : { path: resolve(io.cwd, b) }));
        program = "bwrap";
        programArgs = bwrapArgs({ projectDir, projectWritable: mandate.scopes.includes("repo.write"), network: sandboxNet, memoryDir: memDir, socketDir, relayPort: RELAY_PORT, extraBinds, env: agentEnv, home: homedir() }, command, childBase);
        spawnEnv = childBase;
        io.err(`  sandbox  bubblewrap: ${sandboxNet ? "network kept (the Mandate grants a network scope)" : egressProxy ? "no network of its own; the gateway is an egress proxy that allows only the Mandate's hosts (any public host when it names none), at its rate" : "no network; the gateway is the only way out"}; project ${mandate.scopes.includes("repo.write") ? "writable" : "read-only"}; home hidden; environment cleared`);
      }
      if (backend === "docker" && dockerRun) {
        const dockerEnv = { ...agentEnv, ASP_MCP_CONFIG: "/asp/mcp.json" };
        const envArgs = Object.entries(dockerEnv).flatMap(([k, val]) => ["-e", `${k}=${val}`]);
        // dockerPlan put the image last; the agent's command goes after it, and its environment before it.
        const i = dockerRun.agent.length - 1;
        programArgs = [...dockerRun.agent.slice(0, i), ...envArgs, dockerRun.agent[i], ...command];
        program = "docker";
        spawnEnv = childBase;
        for (const step of dockerRun.setup) {
          const r = spawnSync("docker", step, { encoding: "utf8" });
          if (r.status !== 0) { io.err(`could not set up the container sandbox (docker ${step.slice(0, 2).join(" ")}): ${(r.stderr || r.stdout || "").trim().slice(0, 300)}`); for (const c of dockerRun.cleanup) spawnSync("docker", c, { stdio: "ignore" }); return done(-1); }
        }
        io.err(`  sandbox  docker (${sandboxImage}): ${sandboxNet ? "network kept (the Mandate grants a network scope)" : egressProxy ? "internal network; a relay container is the only way out, to the gateway's egress proxy (the Mandate's hosts, at its rate)" : "internal network; a relay container is the only way out, to the gateway"}; project ${mandate.scopes.includes("repo.write") ? "writable" : "read-only"}; read-only root; capabilities dropped; environment is only what the gateway sets`);
      }
      // --capture <file> keeps the agent's standard output (and still shows it), for evaluations that check what the agent said.
      const capturing = !!v.capture;
      const child = spawn(program, programArgs, { cwd: io.cwd, stdio: capturing ? ["ignore", "pipe", "inherit"] : "inherit", env: spawnEnv });
      child.on("close", () => { for (const c of dockerRun?.cleanup ?? []) spawnSync("docker", c, { stdio: "ignore" }); });
      child.on("error", (e) => { io.err(`could not start ${command[0]}: ${e.message}`); done(-1); });
      // A stopped agent is first left a few seconds to see the refusals and exit by itself, then asked to end, then ended.
      killAgent = () => {
        const grace = Number(io.env.ASP_GATEWAY_KILL_GRACE_MS) >= 0 && io.env.ASP_GATEWAY_KILL_GRACE_MS !== undefined ? Number(io.env.ASP_GATEWAY_KILL_GRACE_MS) : 5000;
        setTimeout(() => {
          if (child.exitCode !== null || child.signalCode !== null) return;
          killTree(child, "SIGTERM");
          setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child, "SIGKILL"); }, 5000).unref();
        }, grace).unref();
      };
      if (capturing) {
        const chunks: Buffer[] = [];
        child.stdout!.on("data", (c: Buffer) => { chunks.push(c); (io.raw ?? ((b: Buffer) => process.stdout.write(b)))(c); });
        child.on("close", (c) => { writeFileSync(v.capture!, Buffer.concat(chunks)); done(c ?? 1); });
      } else child.on("exit", (c) => done(c ?? 1));
    });
  } else {
    await new Promise<void>((resolve) => { process.once("SIGINT", resolve); process.once("SIGTERM", resolve); });
  }
  clearInterval(watcher);
  clearInterval(flusher);
  stopQuarantineWatch();
  if (soon) clearTimeout(soon);
  if (approvals) await approvals.stop();
  const sum0 = gw.summary();
  await refusals.flush();
  runLog?.event("run_end", { exit_code: code, requests: sum0.requests, telemetry: sum0.telemetry.status, cognition: cognition.summary(), refusals: refusals.summary(), spend_usd: sum0.spendUsd, ...(sum0.usdCap !== undefined ? { cap_usd: sum0.usdCap } : {}), tool_calls: sum0.toolCalls, tokens: sum0.tokens, scopes_used: sum0.scopesUsed, blocked: sum0.blocked, strikes: sum0.strikes, ...(sum0.stopped ? { stopped: sum0.stopped } : {}), redactions: runLog?.redactions });
  const rc = await flushAction("exit");
  const sum = gw.summary();
  const beforeRun = { today: ceiling.tokensUsed(by, wakeDay), month: ceiling.monthTokens(by, wakeDay.slice(0, 7)) };
  ceiling.addTokens(by, wakeDay, sum.tokens.input + sum.tokens.output);
  if (sponsorOn) ceiling.addTokens(sponsorKey!, wakeDay, sum.tokens.input + sum.tokens.output);
  if (companyOn) { const had = new Set(companyWarnings()); ceiling.addTokens(COMPANY, wakeDay, sum.tokens.input + sum.tokens.output); for (const w of companyWarnings()) if (!had.has(w)) io.err(`  warning  ${w}`); }
  const afterRun = { today: ceiling.tokensUsed(by, wakeDay), month: ceiling.monthTokens(by, wakeDay.slice(0, 7)) };
  { const had = new Set(budgetWarnings(by, standing, beforeRun)); for (const w of budgetWarnings(by, standing, afterRun)) if (!had.has(w)) io.err(`  warning  ${w}`); }
  await gw.close();
  if (pkgDir && !v["no-write-back"]) await gatewayWriteBack({ home, pkgDir, agent: by, memDir, baseMemory, gwRunDir, v, io });
  io.err(`  summary  ${JSON.stringify({ requests: sum.requests, toolCalls: sum.toolCalls, unjudged: sum.unjudgedRequests, tokens: sum.tokens, scopesUsed: sum.scopesUsed, blocked: sum.blocked, strikes: sum.strikes })}`);
  // Said apart from the report's own result, so a caller can tell an agent that failed from a report that could not be sent (the service was out of reach).
  io.err(`  agent    exited ${code}`);
  return rc !== 0 ? rc : code;
}

/** After a gateway run, the agent's memory goes back into its package the way `asp run` does it: diffed, merged with any other run's, kept in budget, signed. */
async function gatewayWriteBack(o: { home: string; pkgDir: string; agent: string; memDir: string; baseMemory: string; gwRunDir: string; v: Values; io: Io }): Promise<void> {
  const { home, pkgDir, agent, memDir, baseMemory, gwRunDir, v, io } = o;
  // The audit gate on the agent's own writes (DK112): a note that breaks an invariant is not written back, and is listed in learned/rejected.json.
  for (const h of screenMemoryWriteBack(pkgDir, memDir, baseMemory)) io.err(`  held back  memory/${h.file}: ${h.reasons.map((r) => r.reason).join("; ")} (see asp learned)`);
  const diff = diffTrees(baseMemory, memDir);
  if (isEmptyDiff(diff)) return;
  let memoryFrom = memDir;
  const current = join(pkgDir, "memory");
  const otherChanges = existsSync(current) && !isEmptyDiff(diffTrees(baseMemory, current));
  if (otherChanges) {
    const mergedDir = join(gwRunDir, "memory-merged");
    cpSync(current, mergedDir, { recursive: true });
    for (const n of mergeMemoryInto(mergedDir, baseMemory, memDir, { name: "this run", label: "run", other: "another run's" })) io.err(`  note     ${n}`);
    memoryFrom = mergedDir;
    io.err("  note     another run changed this agent's memory while this one ran; the two were merged");
  }
  const budget = enforceMemoryBudget(memoryFrom, memoryBudget(v));
  for (const f of budget.pruned) io.err(`  note     memory over budget: pruned ${f}`);
  const signer = new Keystore(home).forDid(agent);
  if (!signer) { io.err(`no key for ${agent} in ${join(home, "keys")}: cannot sign the lineage update. The run's memory is in ${memDir}.`); return; }
  const applied = await applyChange({ home, io, v, agent, backend: "gateway", pkgDir, signer, memoryFrom, keptAt: memDir, changes: [{ layer: "memory", description: `memory updated during a gateway run: +${diff.added.length} ~${diff.changed.length} -${diff.removed.length} files${otherChanges ? ", merged with another run" : ""}${budget.pruned.length ? `, pruned ${budget.pruned.length} over budget` : ""}` }] });
  if (applied.blocked) return;
  const edges = applied.edges;
  for (const e of edges) io.err(`  recorded ${(e.body as any).change.description} (${e.id})`);
  io.err(`  package  ${pkgDir} re-signed`);
  await syncLocalLog(home, pkgDir, agent, io);
}

/** The known-bad list this command line points at: the log service's when ASP_LOG_URL is set, else a file in the ASP home. */
async function loadKnownBad(home: string, io: Io): Promise<KnownBadEntry[]> {
  return io.env.ASP_LOG_URL ? await fetchKnownBad(io.env.ASP_LOG_URL, io.env.ASP_LOG_TOKEN) : readKnownBad(join(home, "known-bad.json"));
}

/**
 * asp dashboard [--port n]: the dashboard (gaps U2, U3, U7) on this machine only, over the log in the ASP home: your agents, each job with what it was
 * allowed and did, the approvals waiting for you (answer them here instead of asp market resolve), alerts, and where the credits are with the check that none
 * were lost. Prints an address with an access token; open that. Ctrl-C stops it.
 */
async function dashboardCmd(home: string, v: Values, io: Io): Promise<number> {
  const port = v.port === undefined ? 8788 : Math.trunc(Number(v.port));
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError("--port must be a port number");
  const token = b64urlEncode(randomSeed());
  const keys = new Keystore(home);
  // What the log does not hold (U13): packages in a folder on this machine (--packages) and on the service, and the agent's lessons in the commons.
  const extras = makeExtras({ folder: v.packages ? resolve(io.cwd, v.packages) : undefined, serviceUrl: io.env.ASP_LOG_URL, serviceToken: io.env.ASP_LOG_TOKEN });
  const server = createDashboard({
    token, openLog: () => openLog(home, logEnv), runLogFor: (c) => findRunLog(home, c), signerFor: (did) => keys.forDid(did), now, extras,
  });
  await new Promise<void>((resolveListen, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolveListen); });
  const at = (server.address() as { port: number }).port;
  io.out(`the dashboard is on this machine only. Open: http://127.0.0.1:${at}/?t=${token}`);
  io.out("  it reads the log in " + home + (io.env.ASP_LOG_URL ? ` (the service at ${io.env.ASP_LOG_URL})` : "") + "; Ctrl-C stops it");
  await new Promise<void>((resolveStop) => { process.once("SIGINT", resolveStop); process.once("SIGTERM", resolveStop); });
  server.close();
  return 0;
}

/**
 * asp learned [show <id> | keep <id> | undo <id> | edit <file> --from <path>] [--package <dir>]: what an agent learned, and what you can do about it (gap D10). Every memory change in the package
 * is listed with what it added, changed and removed; Keep notes that you read it; Undo puts the files back as they were (a new signed update that names the one it rolls back; it refuses if the
 * files were changed again since, unless --force); Edit replaces one memory file with your own text (also a new signed update). Nothing here rewrites history.
 */
async function learnedCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const pkg = resolve(io.cwd, v.package ?? ".");
  if (!existsSync(join(pkg, "manifest.json"))) throw new UsageError("asp learned reads an agent's package: run it in the package folder, or give --package <folder>");
  const agent = ((JSON.parse(readFileSync(join(pkg, "manifest.json"), "utf8")) as AspRecord).body as { agent: string }).agent;
  const name = agent.split(":").slice(-1)[0];
  const action = sub && ["show", "keep", "undo", "edit"].includes(sub) ? sub : "list";
  const day = (iso: string) => iso.slice(0, 16).replace("T", " ");
  const mark = (l: Lesson) => (l.undoneBy ? "taken back" : l.review?.state === "kept" ? "kept" : l.review?.state === "edited" ? "edited" : "not reviewed");

  if (action === "list") {
    let all = listLessons(pkg);
    // --since <dispatch id | lineage edge>: only what changed after that dispatch's version, or after that edge (DK510).
    if (v.since) {
      let version = v.since;
      try { const d = await (await openLog(home, logEnv)).log.get(v.since); if (d?.record.type === "asp.dispatch/v0.2") version = (d.record.body as { version: string }).version; } catch { /* not a dispatch: treat it as an edge id */ }
      const after = edgesAfter(pkg, agent, version);
      if (!after) throw new Error(`${v.since} is neither a dispatch in the log nor a lineage edge in ${name}'s package`);
      const set = new Set(after);
      all = all.filter((l) => set.has(l.edge));
      if (!all.length && !v.json) { io.out(`${name} has not changed its memory since ${v.since}`); return 0; }
    }
    if (v.json) { io.out(JSON.stringify(all, null, 2)); return 0; }
    if (!all.length) { io.out(`${name} has not changed its memory yet: nothing has been learned that is recorded here`); return 0; }
    const open = all.filter((l) => !l.review && !l.undoneBy).length;
    io.out(`What ${name} has learned: ${all.length} memory change${all.length === 1 ? "" : "s"}, ${open} not reviewed yet (newest first)`);
    for (const l of all.slice(0, v.all ? all.length : 15)) {
      io.out(`  ${l.short}  ${day(l.at)}  ${mark(l).padEnd(12)} ${l.description.slice(0, 70)}`);
      io.out(`            ${summarize(l)}`);
    }
    if (!v.all && all.length > 15) io.out(`  ... ${all.length - 15} older (asp learned --all)`);
    io.out(`see one: asp learned show ${all[0].short}   keep: asp learned keep ${all[0].short}   take back: asp learned undo ${all[0].short}   change a file: asp learned edit <file> --from <path>`);
    return 0;
  }

  const signerFor = () => { const s = new Keystore(home).forDid(agent); if (!s) throw new Error(`no key for ${agent} on this machine: the change has to be signed by the agent's own key`); return s; };
  if (action === "edit") {
    const file = rest[0];
    if (!file || (v.from === undefined) === (v.text === undefined)) throw new UsageError("usage: asp learned edit <memory file> --from <path> | --text \"<new text>\"");
    const text = v.from !== undefined ? readFileSync(resolve(io.cwd, v.from), "utf8") : v.text!;
    const dir = memoryAfterEdit(pkg, file, text);
    try {
      const { edges } = updatePackage(pkg, { signer: signerFor(), memoryFrom: dir, changes: [{ layer: "memory", description: `edited ${file} at the principal's request` }] });
      markReviewed(pkg, edges[0].id, "edited");
      await syncLocalLog(home, pkg, agent, io);
      io.out(`edited ${file}: recorded as a signed update (${edges[0].id.replace(/^sha256:/, "").slice(0, 8)}); the earlier text is kept, and asp learned undo ${edges[0].id.replace(/^sha256:/, "").slice(0, 8)} takes this edit back`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    return 0;
  }

  const lesson = findLesson(pkg, rest[0] ?? "");
  if (action === "show") {
    io.out(`${lesson.short}  ${day(lesson.at)}  ${mark(lesson)}${lesson.review ? ` (${lesson.review.at.slice(0, 10)})` : ""}`);
    io.out(`  ${lesson.description}`);
    if (!lesson.files) { io.out("  no detail was kept for this change: it was made before asp learned existed (it can be kept, not taken back automatically)"); return 0; }
    for (const f of lesson.files) {
      io.out(`  ${f.path}  (${f.before === undefined ? "added" : f.after === undefined ? "removed" : "changed"})`);
      for (const l of fileDiff(f)) io.out(l);
    }
    return 0;
  }
  if (action === "keep") {
    markReviewed(pkg, lesson.edge, "kept");
    io.out(`kept ${lesson.short}: noted that you read it and want it. This is a note on this machine, not a signed record`);
    return 0;
  }
  // undo
  const plan = planUndo(pkg, lesson);
  if (plan.conflicts.length && !v.force) throw new Error(`${plan.conflicts.join(", ")} ha${plan.conflicts.length === 1 ? "s" : "ve"} been changed again since this change, so taking it back would lose that later work. Look first (asp learned show), or take it back anyway with --force`);
  const dir = memoryAfterUndo(pkg, plan);
  try {
    const { edges } = updatePackage(pkg, { signer: signerFor(), memoryFrom: dir, changes: [{ layer: "memory", description: `took back "${lesson.description.slice(0, 80)}" (${lesson.short}) at the principal's request`, reverts: lesson.edge }] });
    markReviewed(pkg, lesson.edge, "undone");
    await syncLocalLog(home, pkg, agent, io);
    io.out(`took back ${lesson.short}: ${plan.restore.length} file${plan.restore.length === 1 ? "" : "s"} put back as ${plan.restore.length === 1 ? "it was" : "they were"}; recorded as a signed update that names the one it rolls back (${edges[0].id.replace(/^sha256:/, "").slice(0, 8)}). History is not rewritten`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return 0;
}

/** The gateway run folder whose run log belongs to this contract (the newest), or undefined. */
function findRunLog(home: string, contract: string): string | undefined {
  const runs = join(home, "runs");
  if (!existsSync(runs)) return undefined;
  for (const d of readdirSync(runs).sort((a, b) => (a.match(/\d{4}-\d\d-\d\dT\d+Z$/)?.[0] ?? a).localeCompare(b.match(/\d{4}-\d\d-\d\dT\d+Z$/)?.[0] ?? b)).reverse()) {
    const file = join(runs, d, "run-log.ndjson");
    if (!existsSync(file)) continue;
    const first = readFileSync(file, "utf8").split("\n", 1)[0];
    try { if (JSON.parse(first)?.data?.contract === contract) return file; } catch { /* not a run log */ }
  }
  return undefined;
}

/** asp mail preview|queue|pending|watch|address: see the header. */
async function mailCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const USAGE = "usage: asp mail preview|queue --contract <id> [--to <address>] [--run-log <file|folder>] [--link-base <url>] [--package <pkg>] [--html] [--again] | pending | watch [--once] [--interval <seconds>] [--print-schedule] [--to <address>] [--package <pkg>] [--send --mail-from <address>] | address set <did> <address> | address list";
  if (!["preview", "queue", "pending", "watch", "address"].includes(sub ?? "")) throw new UsageError(USAGE);
  const statePath = join(home, "mail-state.json");
  const addressPath = join(home, "mail-addresses.json");
  const readJson = <T,>(p: string, fallback: T): T => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback);
  const state: Record<string, { queuedAt: string; to: string; file: string; sentId?: string }> = readJson(statePath, {});
  const addresses: Record<string, string> = readJson(addressPath, {});

  if (sub === "address") {
    if (rest[0] === "list") {
      for (const [did, a] of Object.entries(addresses)) io.out(`  ${did}  ${a}`);
      io.out(`${Object.keys(addresses).length} address(es)`);
      return 0;
    }
    if (rest[0] !== "set" || !rest[1] || !rest[2]) throw new UsageError(USAGE);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rest[2])) throw new UsageError(`"${rest[2]}" does not look like an email address`);
    addresses[rest[1]] = rest[2];
    writeFileSync(addressPath, JSON.stringify(addresses, null, 2));
    io.out(`mail for ${rest[1]} goes to ${rest[2]}`);
    return 0;
  }

  const local = await openLog(home, logEnv);
  const runLogFor = (contract: string) => {
    const given = v["run-log"] ? resolve(io.cwd, v["run-log"]) : findRunLog(home, contract);
    const file = given && !given.endsWith(".ndjson") ? join(given, "run-log.ndjson") : given;
    return file && existsSync(file) ? { ...readRunLog(file), path: file } : undefined;
  };
  const linkBase = v["link-base"] ? { linkBase: v["link-base"] } : {};
  // The agent's own package, read locally (gap D10): richer detail on what it learned than the log's lineage description alone, and whether the principal already reviewed it.
  const pkgDir = v.package ? resolve(io.cwd, v.package) : undefined;
  const learned = pkgDir && existsSync(join(pkgDir, "manifest.json")) ? { learned: listLessons(pkgDir) } : {};
  const outbox = join(home, "outbox");
  /** Writes the .eml, .html and .txt, and records that this key was mailed. */
  const queueFiles = async (key: string, label: string, mail: { eml: string; html: string; text: string; subject?: string }, to: string) => {
    mkdirSync(outbox, { recursive: true });
    const stem = join(outbox, `${label}-${key.replace(/[^A-Za-z0-9]/g, "").slice(-16)}${state[key] ? "-" + Date.now() : ""}`);
    writeFileSync(stem + ".eml", mail.eml);
    writeFileSync(stem + ".html", mail.html);
    writeFileSync(stem + ".txt", mail.text);
    // --send (gap E9, E10): hand the mail to Resend from this machine (RESEND_API_KEY in the environment, never a flag). A mail that was refused or not reached is not marked as mailed, so the next pass tries it again.
    let sentId: string | undefined;
    if (v.send) {
      const apiKey = io.env.RESEND_API_KEY;
      if (!apiKey) throw new UsageError("--send needs RESEND_API_KEY in the environment (the key is never taken from a flag)");
      if (!v["mail-from"]) throw new UsageError("--send needs --mail-from \"Name <address@your-verified-domain>\"");
      const transport = new ResendTransport({ apiKey, ...(v["mail-resend-url"] ? { baseUrl: v["mail-resend-url"] } : {}) });
      try { sentId = (await transport.send({ from: v["mail-from"], to, subject: mail.subject ?? label, text: mail.text, html: mail.html })).id; }
      catch (e) { io.err(`  not sent: ${(e as Error).message} (the .eml is in the outbox; the next pass tries again)`); return undefined; }
    }
    state[key] = { queuedAt: now(), to, file: stem + ".eml", ...(sentId ? { sentId } : {}) };
    writeFileSync(statePath, JSON.stringify(state, null, 2));
    return stem + ".eml" + (sentId ? ` (sent, id ${sentId})` : "");
  };
  /** Everything that should be mailed and has not been: ended Mandates, and alerts. */
  const due = async () => {
    const all = await local.log.since(0, 1_000_000);
    const finals: string[] = [];
    for (const c of all.filter((s) => s.record.type === "asp.contract/v0.2").map((s) => s.id)) {
      if ((await local.log.chainInfo(c))?.state === "Settled" && !state[c]) finals.push(c);
    }
    const alerts = (await findAlerts(local.log)).filter((a) => !state[a.key]);
    // The end of a governed run (ML1): `asp run` settles no contract, so a run's end is its final signed Action report.
    const runs = (await findRunEnds(local.log)).filter((r) => !state[r.key]);
    return { finals, alerts, runs };
  };

  if (sub === "watch" && v["print-schedule"]) {
    // DK1700: print the entry that runs `asp mail watch --once` on a timer for this system; nothing is installed.
    const mins = v.interval ? Math.max(1, Math.trunc(Number(v.interval) / 60)) : 5;
    const entries = scheduleEntries({ node: process.execPath, cli: fileURLToPath(import.meta.url), ...(io.env.ASP_HOME ? { home: io.env.ASP_HOME } : {}), everyMinutes: mins, args: [...(v.send ? ["--send"] : []), ...(v["mail-from"] ? ["--mail-from", v["mail-from"]] : []), ...(v.to ? ["--to", v.to] : [])] });
    io.out(`# Windows (PowerShell or cmd; Task Scheduler, every ${mins} minute(s); remove with: schtasks /Delete /TN AgentSocialMailWatch /F)
${entries.windows}

# Linux or macOS (crontab -e)
${entries.cron}

# macOS launchd (~/Library/LaunchAgents/com.agentsocial.mailwatch.plist, then launchctl load it)
${entries.launchd}`);
    io.err("  nothing was installed: copy the entry for your system. Each run is `asp mail watch --once`: it queues what is due and exits.");
    return 0;
  }
  if (sub === "pending" || sub === "watch") {
    const pass = async (): Promise<number> => {
      const { finals, alerts, runs } = await due();
      let queued = 0;
      const send = async (key: string, label: string, contract: string, build: (f: MandateFacts, to: string) => { eml: string; html: string; text: string; subject: string }) => {
        const f = await collectMandateFacts(local.log, contract);
        if (!f) return;
        const to = v.to ?? addresses[f.contract.principal];
        if (sub === "pending") { io.out(`  ${label.padEnd(13)} ${f.contract.purpose}  (${contract.slice(0, 19)}, principal ${f.contract.principal}${to ? ` -> ${to}` : ", NO ADDRESS"})`); return; }
        if (!to) { io.err(`  skipped  ${label} for ${contract.slice(0, 19)}: no address for ${f.contract.principal} (asp mail address set <did> <address>)`); return; }
        const mail = build(f, to);
        const done = await queueFiles(key, label, mail, to);
        if (!done) return;
        io.out(`queued ${done} to ${to}: ${mail.subject}`);
        queued++;
      };
      // Alerts go to the principal, and (E13) to the agent's sponsor for a kill or an upheld report, and to the reporter of an upheld report, each who has an address and once each.
      for (const a of await findAlerts(local.log)) {
        const f = await collectMandateFacts(local.log, a.contract);
        if (!f) continue;
        const sponsor = (await local.log.passport(f.contract.performer))?.sponsor;
        const recips = v.to ? [{ role: "principal" as const, did: f.contract.principal, to: v.to, key: a.key }] : alertRecipients(a, f.contract.principal, sponsor, addresses);
        if (!recips.some((r) => r.role === "principal") && !state[a.key] && sub !== "pending") io.err(`  skipped  alert-${a.kind} for ${a.contract.slice(0, 19)}: no address for ${f.contract.principal} (asp mail address set <did> <address>)`);
        for (const r of recips) {
          if (state[r.key]) continue;
          const label = r.role === "principal" ? `alert-${a.kind}` : `alert-${a.kind}-${r.role}`;
          if (sub === "pending") { io.out(`  ${label.padEnd(13)} ${f.contract.purpose}  (${a.contract.slice(0, 19)}, ${r.role} ${r.did} -> ${r.to})`); continue; }
          const mail = buildAlertMail(a, f, { to: r.to, role: r.role, ...linkBase });
          const done = await queueFiles(r.key, label, mail, r.to);
          if (!done) continue;
          io.out(`queued ${done} to ${r.to}: ${mail.subject}`);
          queued++;
        }
      }
      // A mail with no address is HELD with its reason, not dropped: it stays in the pending list and in `asp notices`, and goes out when an address is set.
      const heldPath = join(home, "mail-held.json");
      const held: Record<string, { label: string; contract: string; why: string; at: string }> = readJson(heldPath, {});
      const saveHeld = () => writeFileSync(heldPath, JSON.stringify(held, null, 2));
      for (const e of runs) {
        const f = await collectRunEndFacts(local.log, e);
        if (!f) continue;
        const to = v.to ?? addresses[f.contract.principal];
        if (sub === "pending") { io.out(`  ${"run-end".padEnd(13)} ${f.contract.purpose}  (${e.action.slice(0, 19)}, principal ${f.contract.principal}${to ? ` -> ${to}` : ", NO ADDRESS"})`); continue; }
        if (!to) {
          if (!held[e.key]) { held[e.key] = { label: "run-end", contract: e.contract, why: `no address for ${f.contract.principal}: set one with asp mail address set ${f.contract.principal} <address>`, at: now() }; saveHeld(); }
          io.err(`  held     run-end for ${e.action.slice(0, 19)}: no address for ${f.contract.principal} (asp mail address set <did> <address>); see asp notices`);
          continue;
        }
        const mail = buildRunEndMail(f, { to, ...linkBase });
        const done = await queueFiles(e.key, "run-end", mail, to);
        if (!done) continue;
        if (held[e.key]) { delete held[e.key]; saveHeld(); }
        io.out(`queued ${done} to ${to}: ${mail.subject}`);
        queued++;
      }
      for (const c of finals) await send(c, "end", c, (f, to) => buildMandateMail(f, { to, ...(runLogFor(c) ? { runLog: runLogFor(c)! } : {}), ...linkBase, ...learned }));
      if (sub === "pending") io.out(`${finals.length} ended Mandate(s)${runs.length ? `, ${runs.length} run end(s)` : ""} and ${alerts.length} alert(s) not mailed yet`);
      return queued;
    };
    if (sub === "pending") { await pass(); return 0; }
    if (!v.send) io.err("  not sent: mail is queued in the outbox; add --send --mail-from <address> (and RESEND_API_KEY) to deliver it");
    const n = await pass();
    if (v.once) { io.out(`${n} mail(s) queued`); return 0; }
    const every = Number(v.interval) > 0 ? Number(v.interval) * 1000 : 30_000;
    io.err(`  watching the log every ${every / 1000} s; Ctrl-C stops`);
    const timer = setInterval(() => { void pass().catch((e) => io.err(`  watch    ${(e as Error).message}`)); }, every);
    await new Promise<void>((resolveStop) => { process.once("SIGINT", resolveStop); process.once("SIGTERM", resolveStop); });
    clearInterval(timer);
    return 0;
  }

  const contract = v.contract;
  if (!contract) throw new UsageError("--contract <id> is required");
  const facts = await collectMandateFacts(local.log, contract);
  if (!facts) throw new Error(`contract ${contract} is not in the log`);
  const runLog = runLogFor(contract);
  const mail = buildMandateMail(facts, { to: v.to ?? addresses[facts.contract.principal] ?? "principal@localhost", ...(runLog ? { runLog } : {}), ...linkBase, ...learned });
  if (sub === "preview") {
    io.out(v.html ? mail.html : mail.text);
    return 0;
  }
  const to = v.to ?? addresses[facts.contract.principal];
  if (!to) throw new UsageError("--to <address> is required for queue (or set the principal's address with asp mail address set)");
  if (facts.state !== "Settled") throw new Error(`contract ${contract} is ${facts.state}, not ended: the mail goes out when the Mandate ends`);
  if (state[contract] && !v.again) throw new Error(`contract ${contract} was already mailed (queued ${state[contract].queuedAt} to ${state[contract].to}); one mail per Mandate. Use --again to queue it a second time.`);
  const done = await queueFiles(contract, "end", mail, to);
  if (!done) return 1;
  io.out(`queued ${done} to ${to}: ${mail.subject}`);
  if (!v.send) io.out("  not sent: the .eml is in the outbox; add --send --mail-from <address> (and RESEND_API_KEY) to deliver it");
  return 0;
}

/** The newest gateway run folder's run log under the ASP home, or undefined. */
function latestRunLog(home: string): string | undefined {
  const runs = join(home, "runs");
  const stamp = (d: string) => d.match(/\d{4}-\d\d-\d\dT\d+Z$/)?.[0] ?? d;
  const latest = existsSync(runs) ? readdirSync(runs).filter((d) => existsSync(join(runs, d, "run-log.ndjson"))).sort((a, b) => stamp(a).localeCompare(stamp(b))).at(-1) : undefined;
  return latest ? join(runs, latest, "run-log.ndjson") : undefined;
}

/**
 * asp run-log keep [<run-log>] [--contract <id>] | kept | fetch --id <id> [--out f] | drop --id <id> | disclose [<sealed.json>] --id <id> --to <did,...> --reason <text> [--out f] [--upload] | open <sealed.json> [--as <did>] [--out f]
 * (gap E16): an optional sealed copy of a run log on the service, and a signed disclosure of it to a court. The log is encrypted on this machine under a random key wrapped to your
 * identity's keys (your signing key and your recovery key); the service holds ciphertext only and cannot read it. A disclosure wraps the same key to the people you name (a panel's
 * jurors, the operator's court) and records, signed by you, who and why. `--tenant <name>` lets an admin fetch a tenant's sealed file to hand on; it still cannot open it.
 */
async function runLogVaultCmd(home: string, sub: string, rest: string[], v: Values, io: Io): Promise<number> {
  const url = io.env.ASP_LOG_URL, token = io.env.ASP_LOG_TOKEN;
  const base = url ? (url.endsWith("/") ? url : url + "/") : "";
  const needService = () => { if (!url || !token) throw new UsageError("set ASP_LOG_URL and ASP_LOG_TOKEN to the service and your token (asp join saves them)"); };
  const call = (path: string, init: RequestInit = {}) => fetchRetry(new URL(path + (v.tenant ? `${path.includes("?") ? "&" : "?"}tenant=${encodeURIComponent(v.tenant)}` : ""), base), { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}` } });
  const failOf = async (res: Response, what: string) => {
    const b = (await res.json().catch(() => undefined)) as any;
    // A 404 with no error code is the service saying it has no such route: it was started without --runlogs.
    if (res.status === 404 && !b?.error?.code) return new Error("this service does not keep sealed run logs (it was started without --runlogs)");
    return new Error(b?.error?.message ?? `the service answered ${res.status} to ${what}`);
  };
  const me = v.as ?? readJoinConfig(home)?.identities?.me;
  const keys = new Keystore(home);
  const ownerSeed = (did = me): Uint8Array => {
    const k = did ? keys.forDid(did) : undefined;
    if (!k) throw new Error(`the key for ${did ?? "your identity"} is not on this machine (asp identity restore, or name the identity with --as)`);
    return k.seed;
  };
  const keysOf = async (did: string): Promise<PublicKeyOf[]> => {
    const ks = await (await openLog(home, logEnv)).log.keys(did);
    const out: PublicKeyOf[] = ks.map((k) => ({ did, kid: k.kid, edPublic: b64urlDecode(k.publicKey) }));
    if (!out.length && did.startsWith("did:key:")) { try { out.push({ did, kid: `${did}#key-1`, edPublic: publicKeyFromDidKey(did) }); } catch { /* not an Ed25519 did:key */ } }
    if (!out.length) throw new Error(`no keys are known for ${did} in the log`);
    return out;
  };
  const listRemote = async () => {
    const res = await call("runlogs");
    const b = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !b?.ok) throw await failOf(res, "runlogs");
    return b as { tenant: string; usedBytes: number; quotaBytes: number; runLogs: { id: string; contract: string; owner: string; bytes: number; createdAt: string; recipients: string[]; disclosures: number }[] };
  };
  const pickId = async (): Promise<string> => {
    if (v.id) return v.id;
    if (!v.contract) throw new UsageError("name the sealed log with --id <id> (asp run-log kept lists them) or --contract <id>");
    const mine = (await listRemote()).runLogs.filter((r) => r.contract === v.contract);
    if (!mine.length) throw new Error(`no sealed run log for ${v.contract}`);
    if (mine.length > 1) { for (const r of mine) io.out(`  ${r.id}  ${r.createdAt}`); throw new UsageError("more than one sealed log for that job; name one with --id"); }
    return mine[0].id;
  };
  const getSealed = async (id: string): Promise<{ env: SealedRunLog; etag: string }> => {
    const res = await call(`runlogs/${encodeURIComponent(id)}`);
    if (!res.ok) throw await failOf(res, `runlogs/${id}`);
    return { env: (await res.json()) as SealedRunLog, etag: (res.headers.get("etag") ?? "").replace(/"/g, "") };
  };
  const put = async (env: SealedRunLog, etag?: string) => {
    const res = await call(`runlogs/${encodeURIComponent(env.id)}`, { method: "PUT", headers: etag ? { "if-match": etag } : { "if-none-match": "*" }, body: JSON.stringify(env) });
    if (!res.ok) throw await failOf(res, "the upload");
  };

  if (sub === "kept") {
    needService();
    const l = await listRemote();
    io.out(`${l.tenant}: ${l.runLogs.length} sealed run log(s), ${l.usedBytes} of ${l.quotaBytes} bytes used (the service holds ciphertext only)`);
    for (const r of l.runLogs) io.out(`  ${r.id}  ${r.bytes} bytes  ${r.createdAt}  ${r.recipients.length} key(s)${r.disclosures ? `, disclosed ${r.disclosures}x` : ""}`);
    return 0;
  }
  if (sub === "keep") {
    needService();
    const file = rest[0] ? (rest[0].endsWith(".ndjson") ? resolve(io.cwd, rest[0]) : join(resolve(io.cwd, rest[0]), "run-log.ndjson")) : v.contract ? findRunLog(home, v.contract) : latestRunLog(home);
    if (!file || !existsSync(file)) throw new Error("no run log found; give the file or folder, or --contract <id>");
    const check = readRunLog(file);
    if (!check.ok) throw new Error(`the run log does not verify (${check.problem}); it was not sealed`);
    const first = check.events[0];
    const contract = v.contract ?? (first?.data as { contract?: string } | undefined)?.contract;
    if (!first || !contract) throw new UsageError("could not tell which job this run log is for; pass --contract <id>");
    if (!me) throw new UsageError("whose log is it? name your identity with --as <did> (asp join saves it)");
    const id = `${contract}.${first.hash.replace(/^sha256:/, "").slice(0, 12)}`;
    const bytes = readFileSync(file);
    const sealed = sealRunLog(bytes, { id, contract, owner: await keysOf(me), head: check.head, createdAt: now() });
    const cur = await call(`runlogs/${encodeURIComponent(id)}`);
    if (cur.ok) {
      const old = (await cur.json()) as SealedRunLog;
      const etag = (cur.headers.get("etag") ?? "").replace(/"/g, "");
      if (old.run_log_sha256 === sealed.run_log_sha256) { io.out(`already kept: ${id}`); return 0; }
      if (old.disclosures.length) throw new Error("a sealed copy that was already disclosed cannot be replaced by a different log; drop it first if you mean to");
      await put(sealed, etag);
    } else await put(sealed);
    io.out(`kept ${id}: ${check.head.events} event(s), ${bytes.length} bytes, sealed to ${sealed.recipients.length} key(s) of ${me}; the service holds ciphertext only`);
    io.out(`  open it again on any machine that holds your identity: asp run-log fetch --id ${id} && asp run-log open ${id}.sealed.json`);
    return 0;
  }
  if (sub === "fetch") {
    needService();
    const id = await pickId();
    const { env } = await getSealed(id);
    const out = resolve(io.cwd, v.out ?? `${id.replace(/[^A-Za-z0-9._-]+/g, "_")}.sealed.json`);
    writeFileSync(out, JSON.stringify(env, null, 2) + "\n");
    io.out(`wrote ${out}: ${env.bytes} bytes sealed for ${[...new Set(env.recipients.map((r) => r.did))].join(", ")}`);
    return 0;
  }
  if (sub === "drop") {
    needService();
    const id = await pickId();
    const res = await call(`runlogs/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) throw await failOf(res, "the delete");
    io.out(`dropped ${id} from the service (a copy you already fetched or disclosed stays with whoever has it)`);
    return 0;
  }
  if (sub === "disclose") {
    if (!v.to) throw new UsageError("asp run-log disclose [<sealed.json>] --id <id> --to <did,did> --reason <why> [--out <file>] [--upload]");
    if (!v.reason) throw new UsageError("say why with --reason \"...\" (it is signed and kept with the file)");
    if (!me) throw new UsageError("name your identity with --as <did>");
    let env: SealedRunLog, etag: string | undefined;
    if (rest[0]) env = JSON.parse(readFileSync(resolve(io.cwd, rest[0]), "utf8")) as SealedRunLog;
    else { needService(); ({ env, etag } = await getSealed(await pickId())); }
    const to: PublicKeyOf[] = [];
    for (const did of v.to.split(",").map((d) => d.trim()).filter(Boolean)) to.push(...await keysOf(did));
    const out = discloseRunLog(env, { did: me, seed: ownerSeed() }, to, v.reason, now());
    const file = resolve(io.cwd, v.out ?? `${out.id.replace(/[^A-Za-z0-9._-]+/g, "_")}.disclosed.json`);
    writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
    io.out(`disclosed ${out.id} to ${[...new Set(to.map((t) => t.did))].join(", ")}; signed, reason: ${v.reason}`);
    io.out(`  wrote ${file}: give it to them (they open it with asp run-log open)`);
    if (v.upload) { needService(); const cur = await getSealed(out.id); await put(out, cur.etag); io.out("  the service now holds this version too"); }
    return 0;
  }
  // open
  if (!rest[0]) throw new UsageError("usage: asp run-log open <sealed.json> [--as <did>] [--out <file>]");
  const env = JSON.parse(readFileSync(resolve(io.cwd, rest[0]), "utf8")) as SealedRunLog;
  if (!me) throw new UsageError("name the identity that opens it with --as <did>");
  const plain = openRunLog(env, me, ownerSeed());
  const out = resolve(io.cwd, v.out ?? `${env.id.replace(/[^A-Za-z0-9._-]+/g, "_")}.run-log.ndjson`);
  writeFileSync(out, plain);
  io.out(`opened ${env.id} as ${me}: ${plain.length} bytes -> ${out}`);
  const check = readRunLog(out);
  io.out(check.ok ? `  run log verifies: ${check.head.events} event(s), head ${check.head.hash.slice(0, 19)}${env.head && env.head.hash !== check.head.hash ? "  BUT THE HEAD DIFFERS FROM THE ONE SEALED" : ""}` : `  run log does NOT verify: ${check.problem}`);
  if (env.disclosures.length) {
    try {
      const problems = checkDisclosures(env, (await keysOf(env.owner)).map((k) => k.edPublic));
      for (const d of env.disclosures) io.out(`  disclosed ${d.at} by ${d.owner} to ${d.to.join(", ")}: ${d.reason}`);
      for (const p of problems) io.out(`  PROBLEM  ${p}`);
      if (problems.length) return 1;
    } catch (e) { io.out(`  (the disclosure signatures could not be checked: ${(e as Error).message})`); }
  }
  io.out(`  check it against what the Actions committed to: asp run-log verify ${out} --contract ${env.contract}`);
  return check.ok ? 0 : 1;
}

/**
 * Run-log retention applied without a command (E6): `asp run-log retention --days <n>` keeps a period in <home>/run-log-retention.json (ASP_RUN_LOG_DAYS overrides it; `off` clears it), and every `asp run` and
 * `asp gateway` deletes the run logs on this machine older than that period when it starts, saying so in one line. The Actions that committed to a deleted log keep its hash. A sealed copy kept on the service is not touched.
 */
function runLogRetentionDays(home: string, env: Record<string, string | undefined>): number | undefined {
  const fromEnv = env.ASP_RUN_LOG_DAYS;
  if (fromEnv !== undefined && fromEnv !== "") { const n = Number(fromEnv); return n >= 1 ? Math.trunc(n) : undefined; }
  for (const h of [home, join(home, "..")]) { if (h !== home && !home.replace(/[\/]+$/, "").endsWith("local")) break; try { const n = Number((JSON.parse(readFileSync(join(h, "run-log-retention.json"), "utf8")) as { days?: number }).days); if (n >= 1) return Math.trunc(n); } catch { /* none here */ } }
  return undefined;
}
function applyRunLogRetention(home: string, env: Record<string, string | undefined>, say: (l: string) => void): number {
  const days = runLogRetentionDays(home, env);
  if (!days) return 0;
  const runs = join(home, "runs");
  const cutoff = Date.now() - days * 86_400_000;
  let gone = 0;
  for (const d of existsSync(runs) ? readdirSync(runs) : []) {
    const f = join(runs, d, "run-log.ndjson");
    try { if (existsSync(f) && statSync(f).mtimeMs < cutoff) { rmSync(f); gone++; } } catch { /* in use or not allowed: it stays */ }
  }
  if (gone) say(`  retention  deleted ${gone} run log${gone === 1 ? "" : "s"} older than ${days} day${days === 1 ? "" : "s"} (asp run-log retention changes this)`);
  return gone;
}

/**
 * asp run-log show|verify [<run-log file or gateway run folder>] [--contract <id>] [--json]: the redacted run log a gateway run kept (gap E2).
 * show prints it as a timeline; verify checks every line's hash chain and, with --contract, that each Action's run-log artifact matches the log.
 */
async function runLogCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  if (sub === "keep" || sub === "kept" || sub === "fetch" || sub === "drop" || sub === "disclose" || sub === "open") return await runLogVaultCmd(home, sub, rest, v, io);
  // Retention (E6): the run logs on this machine older than --days days. Without --yes it lists what would go and changes nothing; with it the log file is deleted (the folder's other files stay). A sealed copy
  // kept on the service (asp run-log keep) is not touched, and the Actions that committed to a deleted log still name its hash: they can no longer be checked against it here.
  if (sub === "retention") {
    const file = join(home, "run-log-retention.json");
    if (v.days === undefined) { const d = runLogRetentionDays(home, io.env); io.out(d ? `run logs on this machine are deleted after ${d} day${d === 1 ? "" : "s"}${io.env.ASP_RUN_LOG_DAYS ? " (set by ASP_RUN_LOG_DAYS)" : ""}; asp run-log retention --days <n>|off changes it` : "no retention period is set: run logs stay until asp run-log prune; asp run-log retention --days <n> sets one"); return 0; }
    if (v.days === "off") { rmSync(file, { force: true }); io.out("retention is off: run logs stay until asp run-log prune"); return 0; }
    const days = Number(v.days);
    if (!(days >= 1) || !Number.isInteger(days)) throw new UsageError("usage: asp run-log retention --days <whole number, at least 1>|off");
    mkdirSync(home, { recursive: true });
    writeFileSync(file, JSON.stringify({ days }, null, 2) + "\n");
    io.out(`run logs on this machine will be deleted ${days} day${days === 1 ? "" : "s"} after they were last written, each time asp run or asp gateway starts (a sealed copy kept on the service is not touched)`);
    return 0;
  }
  if (sub === "prune") {
    const days = Number(v.days);
    if (!(days >= 0) || v.days === undefined) throw new UsageError("usage: asp run-log prune --days <n> [--yes]   (run logs on this machine older than n days)");
    const runs = join(home, "runs");
    const cutoff = Date.now() - days * 86_400_000;
    const old = (existsSync(runs) ? readdirSync(runs) : []).map((d) => join(runs, d, "run-log.ndjson")).filter((f) => existsSync(f) && statSync(f).mtimeMs < cutoff);
    if (!old.length) { io.out(`no run log older than ${days} day${days === 1 ? "" : "s"} in ${runs}`); return 0; }
    for (const f of old) io.out(`  ${v.yes ? "deleted" : "would delete"}  ${f}  (${Math.round((Date.now() - statSync(f).mtimeMs) / 86_400_000)} days old)`);
    if (!v.yes) { io.out(`${old.length} run log${old.length === 1 ? "" : "s"} would be deleted; run again with --yes to delete ${old.length === 1 ? "it" : "them"} (a sealed copy kept on the service is not touched)`); return 0; }
    for (const f of old) rmSync(f);
    io.out(`deleted ${old.length} run log${old.length === 1 ? "" : "s"}; the Actions that committed to ${old.length === 1 ? "it" : "them"} keep the hash, so they can no longer be checked against ${old.length === 1 ? "it" : "them"} here`);
    return 0;
  }
  if (sub !== "show" && sub !== "verify") throw new UsageError("usage: asp run-log show|verify [<run-log.ndjson | gateway run folder>] [--contract <id>] [--json]  |  prune --days <n> [--yes]  |  keep|kept|fetch|drop|disclose|open (a sealed copy on the service, E16)");
  let target = rest[0];
  if (!target) {
    const runs = join(home, "runs");
    const stamp = (d: string) => d.match(/\d{4}-\d\d-\d\dT\d+Z$/)?.[0] ?? d;
    const latest = existsSync(runs) ? readdirSync(runs).filter((d) => existsSync(join(runs, d, "run-log.ndjson"))).sort((a, b) => stamp(a).localeCompare(stamp(b))).at(-1) : undefined;
    if (!latest) throw new Error(`no run with a run log in ${runs}; give the file or folder`);
    target = join(runs, latest);
  }
  // The session id that `asp runs` prints works too (a person tries exactly that): it is looked up to the session's own run log.
  if (/^[0-9a-f]{4,16}$/.test(target) && !existsSync(resolve(io.cwd, target))) {
    const hit = sessionsOf(home).filter((s) => s.start.sid.startsWith(target));
    const log = hit.length === 1 ? hit[0].end?.runLog : undefined;
    if (hit.length > 1) throw new Error(`more than one session starts with ${target}; asp runs lists them`);
    if (hit.length === 1 && !log) throw new Error(`session ${hit[0].start.sid} has no run log (it has not ended, or it ran without one)`);
    if (log) target = log;
  }
  const file = target.endsWith(".ndjson") ? resolve(io.cwd, target) : join(resolve(io.cwd, target), "run-log.ndjson");
  const check = readRunLog(file);
  if (sub === "show") {
    if (!check.ok) io.err(`warning  ${check.problem}`);
    if (v.json) { for (const e of check.events) io.out(JSON.stringify(e)); return check.ok ? 0 : 1; }
    const q = (t: unknown) => JSON.stringify(typeof t === "string" ? t.replace(/\s+/g, " ") : t);
    for (const e of check.events) {
      const d = e.data as Record<string, any>;
      const time = e.at.slice(11, 19);
      const text = e.kind === "run_start" ? `contract ${String(d.contract).slice(0, 19)} agent ${d.agent}; scopes ${(d.scopes ?? []).join(", ") || "none"}${d.hosts ? `; hosts ${d.hosts.join(", ")}` : ""}`
        : e.kind === "model_request" ? `${d.model ?? "?"} (${d.api}) asked: ${q(d.prompt)}`
        : e.kind === "model_reply" ? `${d.tokens_in} in / ${d.tokens_out} out, ${d.ms} ms${d.text ? `: ${q(d.text)}` : ""}`
        : e.kind === "tool_call" ? `${d.allowed === undefined ? "" : d.allowed ? "allowed " : "REFUSED "}${d.tool}${d.scope !== undefined ? ` -> ${d.scope || "no scope"}` : ""}${d.reason ? ` (${d.reason})` : ""}${d.gated ? " [gated]" : ""}: ${q(d.input)}`
        : e.kind === "model_error" ? `provider answered ${d.status}`
        : e.kind === "stopped" ? `stopped: ${d.reason}`
        : e.kind === "run_end" ? (d.requests !== undefined
          ? `exit ${d.exit_code}; ${d.requests} request(s), ${d.tool_calls} tool call(s), ${d.strikes} blocked, ${d.redactions} secret-like value(s) masked${d.spend_usd !== undefined ? `, est. spend USD ${d.spend_usd}${d.cap_usd !== undefined ? ` of ${d.cap_usd}` : ""}` : ""}`
          // a run under a contract (the package path) records strikes and what was masked, not request counts
          : `exit ${d.exit_code}; ${d.strikes ?? 0} strike(s)${d.redactions !== undefined ? `, ${d.redactions} secret-like value(s) masked` : ""}${d.killed ? `; stopped: ${d.killed}` : ""}`)
        : e.kind === "assistant_text" ? q(d.text)
        : e.kind === "tool_result" ? `${d.blocked ? "BLOCKED " : d.error ? "failed " : ""}${q(d.text)}`
        : e.kind === "mcp_call" ? `${d.server}/${d.tool}${d.error ? " (error)" : ""}: ${q(d.input)} -> ${q(d.result)}`
        : e.kind === "call_judged" ? `${d.scope} ${d.granted ? "granted" : "NOT granted"}${d.gated ? " [gated]" : ""}${d.known_bad ? " [known bad]" : ""}`
        : e.kind === "strike" ? `${d.scope} was ${d.how} (${d.strikes} of ${d.max})`
        : e.kind === "kill" ? `${d.reason}: ${q(d.message)}`
        : e.kind === "run_result" ? `${[d.status, d.turns !== undefined ? `${d.turns} turn(s)` : "", d.tokens_in !== undefined ? `${d.tokens_in} in / ${d.tokens_out} out` : ""].filter(Boolean).join(", ")}`
        : JSON.stringify(d);
      io.out(`${time}  ${e.kind.padEnd(13)} ${text}`);
    }
    io.out(`${check.events.length} event(s); head ${check.head.hash.slice(0, 19)}${check.ok ? "" : `; NOT VERIFIED: ${check.problem}`}`);
    return check.ok ? 0 : 1;
  }
  if (!check.ok) { io.out(`run log NOT ok: ${check.problem}`); return 1; }
  io.out(`run log ok: ${check.head.events} event(s), head ${check.head.hash}`);
  if (!v.contract) return 0;
  const local = await openLog(home, logEnv);
  const actions = (await local.log.since(0, 100000)).filter((x) => x.record.type === "asp.action/v0.2" && (x.record.body as { contract: string }).contract === v.contract);
  // A standing job has one run log per session, and an Action names only a count and a hash, not which log (gap P27): so for such a job an Action that does not match this file is
  // most likely another session's, and only a log that no Action matches is a failure.
  const standingJob = sessionsOf(home).filter((s) => s.start.contract === v.contract).length > 1 || Object.values(readStanding(home)).some((j) => j.contract === v.contract);
  // Since gap P27 an Action names its log (?run=<id>, the start of the log's first event's hash): an Action that names another log is set aside as that session's, and one that names this log
  // and does not match is a real mismatch, for a standing job too. Actions from before that name no log, and are handled as they were.
  const thisRun = check.events[0] ? runIdOf(check.events[0].hash) : undefined;
  let checked = 0, bad = 0, namedBad = 0, elsewhere = 0;
  for (const a of actions) {
    for (const art of ((a.record.body as { artifacts?: { uri: string; sha256: string }[] }).artifacts ?? [])) {
      const m = parseRunLogUri(art.uri);
      if (!m) continue;
      if (m.run && thisRun && m.run !== thisRun) { elsewhere++; io.out(`  action ${a.id.slice(0, 19)} names another log (run ${m.run}): not checked against this file`); continue; }
      const n = m.events;
      checked++;
      const want = n <= check.events.length ? hashAfter(check.events, n) : undefined;
      if (want === art.sha256) io.out(`  action ${a.id.slice(0, 19)} commits to the first ${n} event(s): matches`);
      else {
        bad++; if (m.run) namedBad++;
        io.out(`  action ${a.id.slice(0, 19)} commits to ${n} event(s) of ${m.run ? "this log" : "a log it does not name"} and ${want ? "the hash does not match" : "this file has fewer events"}${standingJob && !m.run ? " (another session's log, if this job has more than one)" : ""}${m.run ? ": NOT ok" : ""}`);
      }
    }
  }
  io.out(checked ? `${checked - bad} of ${checked} Action commitment(s) match${standingJob && bad > namedBad && checked > bad ? `; the ${bad - namedBad} that do not, and name no log, are taken to belong to other sessions of this standing job` : ""}${elsewhere ? `; ${elsewhere} more name other sessions' logs` : ""}` : elsewhere ? `no Action of this contract names this log yet (${elsewhere} name other sessions' logs)` : "no Action of this contract commits to a run log");
  if (namedBad) return 1;
  return standingJob ? (checked && checked === bad ? 1 : 0) : bad ? 1 : 0;
}

/** asp known-bad add|list: command fingerprints that an upheld report found harmful (docs/spec-deltas.md S54). */
async function knownBadCmd(home: string, sub: string | undefined, v: Values, need: Need, io: Io): Promise<number> {
  if (sub === "list") {
    const list = await loadKnownBad(home, io);
    io.out(`${list.length} known-bad fingerprint(s)`);
    for (const e of list) io.out(`  ${e.fingerprint}  report ${e.report.slice(0, 19)}  added ${e.addedAt} by ${e.addedBy}${e.note ? "  " + e.note : ""}`);
    return 0;
  }
  if (sub === "trust") {
    const did = v.did ?? need("by");
    const signer = new Keystore(home).forDid(did);
    if (!signer) throw new Error(`no key for ${did} in ${join(home, "keys")}: trust a key from the machine that holds it`);
    const file = v.file ? resolve(io.cwd, v.file) : trustFileFor(join(home, "known-bad.json"));
    addTrust(file, signer.kid, publicKeyOf(signer));
    io.out(`trusted ${signer.kid} in ${file}`);
    return 0;
  }
  if (sub === "review") {
    const by = need("by");
    const fingerprint = need("fingerprint");
    const reason = need("reason");
    const signer = new Keystore(home).forDid(by);
    if (!signer) throw new Error(`no key for ${by} in ${join(home, "keys")}: only its holder can sign a review`);
    const url = io.env.ASP_LOG_URL;
    const signedFile = signedFileFor(join(home, "known-bad.json"));
    const items = url ? ((await (await fetch(new URL("known-bad/signed", url.endsWith("/") ? url : url + "/"), { signal: AbortSignal.timeout(30_000) })).json()) as { items: ReturnType<typeof readSigned> }).items : readSigned(signedFile);
    const entry = items.find((i) => i.kind === "entry" && i.body.fingerprint === fingerprint && !items.some((r) => r.kind === "review" && r.body.entry === i.id));
    if (!entry) throw new Error(`no signed entry for ${fingerprint} is on the list (an unsigned entry, from before signing, is removed by editing the file)`);
    const item = signItem("review", { entry: entry.id, fingerprint, verdict: "remove", reason, reviewedAt: now(), reviewedBy: by }, signer);
    if (url) await postSignedKnownBad(url, io.env.ASP_LOG_TOKEN, item);
    else { addTrust(trustFileFor(join(home, "known-bad.json")), signer.kid, publicKeyOf(signer)); addSigned(signedFile, item, readTrust(trustFileFor(join(home, "known-bad.json")))); }
    io.out(`withdrawn: ${fingerprint} (signed review ${item.id.slice(0, 19)} by ${by}); it is no longer enforced`);
    return 0;
  }
  if (sub !== "add") throw new UsageError("usage: asp known-bad add --report <id> --by <did> [--fingerprint <fp> | --all] [--note <text>] | review --fingerprint <fp> --by <did> --reason <text> | trust --did <did> [--file <path>] | list");
  const reportId = need("report");
  const by = need("by");
  const local = await openLog(home, logEnv);
  const report = await local.log.report(reportId);
  if (!report) throw new Error(`${reportId} is not a report in the log`);
  if (report.status !== "upheld") throw new Error(`report ${reportId} is ${report.status}; only an upheld report can put a command on the known-bad list`);
  const actions = await collectWatchActions(local);
  const ran = new Set(actions.filter((a) => a.contract === report.contract).flatMap((a) => a.artifacts.filter((f) => f.uri === "asp://shell-command").map((f) => `${f.uri}#${f.sha256}`)));
  let chosen: string[];
  if (v.fingerprint) {
    if (!isKnownBadFingerprint(v.fingerprint)) throw new UsageError("--fingerprint looks like asp://shell-command#sha256:<64 hex digits> (see asp watch)");
    if (!ran.has(v.fingerprint)) throw new Error(`the reported job ${report.contract} never ran a command with that fingerprint`);
    chosen = [v.fingerprint];
  } else {
    const minAgents = v["min-agents"] === undefined ? 3 : Math.trunc(Number(v["min-agents"]));
    const windowS = v.window === undefined ? 600 : Number(v.window);
    const clusters = findContagion(actions, { minAgents, windowMs: windowS * 1000, all: v.all ?? false })
      .filter((c) => c.kind === "same-input" && c.contracts.includes(report.contract) && ran.has(c.key));
    chosen = [...new Set(clusters.map((c) => c.key))];
    if (!chosen.length) throw new Error(`no shell command shared by ${minAgents}+ agents includes the reported job; name one with --fingerprint (the reported job ran ${ran.size} shell command(s))`);
    if (chosen.length > 1 && !v.all) {
      io.err(`${chosen.length} candidate fingerprints; pick one with --fingerprint, or add them all with --all:`);
      for (const f of chosen) io.err(`  ${f}`);
      return 2;
    }
  }
  let added = 0;
  for (const fingerprint of chosen) {
    const entry: KnownBadEntry = { fingerprint, report: reportId, contract: report.contract, addedAt: now(), addedBy: by, ...(v.note ? { note: v.note } : {}) };
    // Signed when the key is here (S178): the entry then verifies on any service that trusts it. Otherwise the plain entry of S54.
    const signer = new Keystore(home).forDid(by);
    let created: boolean;
    if ((await loadKnownBad(home, io)).some((e) => e.fingerprint === fingerprint)) created = false;
    else if (signer) {
      const item = signItem("entry", { fingerprint, report: reportId, contract: report.contract, addedAt: entry.addedAt, addedBy: by, ...(v.note ? { note: v.note } : {}) }, signer);
      if (io.env.ASP_LOG_URL) created = await postSignedKnownBad(io.env.ASP_LOG_URL, io.env.ASP_LOG_TOKEN, item);
      else { const file = join(home, "known-bad.json"); addTrust(trustFileFor(file), signer.kid, publicKeyOf(signer)); created = addSigned(signedFileFor(file), item, readTrust(trustFileFor(file))).created; }
    } else created = io.env.ASP_LOG_URL ? await postKnownBad(io.env.ASP_LOG_URL, io.env.ASP_LOG_TOKEN, entry) : addKnownBad(join(home, "known-bad.json"), entry);
    io.out(`${created ? "listed" : "already listed"}: ${fingerprint}`);
    added += created ? 1 : 0;
  }
  return 0;
}

/** asp commons add|list|show|cite|review: shared knowledge with citations and review (docs/spec-deltas.md S52). */
async function commonsCmd(home: string, sub: string | undefined, rest: string[], v: Values, need: Need, io: Io): Promise<number> {
  const url = io.env.ASP_LOG_URL;
  if (!url) throw new UsageError("set ASP_LOG_URL (and ASP_LOG_TOKEN) to a log service started with --commons <dir>");
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await fetchRetry(new URL(path, url.endsWith("/") ? url : url + "/"), {
      method,
      headers: { ...(io.env.ASP_LOG_TOKEN ? { authorization: `Bearer ${io.env.ASP_LOG_TOKEN}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 401) throw new Error("the service refused the request (set ASP_LOG_TOKEN)");
    const json = await res.json().catch(() => undefined) as any;
    if (!res.ok) throw new Error(json?.error ? `${json.error.message} (${json.error.code})` : `the commons answered ${res.status}`);
    return json;
  };
  const signerFor = (did: string) => {
    const signer = new Keystore(home).forDid(did);
    if (!signer) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`);
    return signer;
  };
  const line = (e: any) => `  ${e.id.slice(0, 19)}  [${e.status}] ${e.title}  by ${e.author}  +${e.endorsements} -${e.disputes}  cited by ${e.citations}${e.tags.length ? "  #" + e.tags.join(" #") : ""}`;
  if (sub === "list") {
    const qs = new URLSearchParams();
    if (v.tag) qs.set("tag", v.tag);
    if (v.q) qs.set("q", v.q);
    if (v.status) qs.set("status", v.status);
    const r = await call("GET", `commons/entries?${qs}`);
    io.out(`${r.entries.length} entr${r.entries.length === 1 ? "y" : "ies"}`);
    for (const e of r.entries) io.out(line(e));
    return 0;
  }
  if (sub === "rejected") {
    // What the service refused from a lesson tagged `lesson`, with the reasons, so the author can read why (DK113).
    const r = await call("GET", `commons/rejected${v.by ? `?author=${encodeURIComponent(v.by)}` : ""}`);
    io.out(`${r.rejected.length} rejected lesson${r.rejected.length === 1 ? "" : "s"}`);
    for (const e of r.rejected) { io.out(`  ${e.id.slice(0, 19)}  ${e.title}  by ${e.author}`); for (const x of e.reasons) io.out(`      ${x.rule}: ${x.reason}`); }
    return 0;
  }
  if (sub === "show") {
    const id = rest[0];
    if (!id) throw new UsageError("usage: asp commons show <entry-id>");
    const r = await call("GET", `commons/entries/${encodeURIComponent(id)}`);
    io.out(`${r.entry.title}  [${r.status}]  by ${r.entry.author}  ${r.entry.createdAt}`);
    io.out(`  ${r.id}`);
    io.out("");
    io.out(r.entry.text.trimEnd());
    io.out("");
    io.out(`  ${r.endorsements} endorsement(s), ${r.disputes} dispute(s), cited by ${r.citations} agent(s)`);
    for (const x of r.reviews) io.out(`    ${x.verdict}  ${x.reviewer}${x.note ? ": " + x.note : ""}`);
    for (const c of r.cited) io.out(`    cited by ${c.citer}: ${c.context}`);
    return 0;
  }
  const by = need("by");
  if (sub === "add") {
    const file = rest[0];
    if (!file) throw new UsageError("usage: asp commons add <file> --by <agent-did> --title <title> [--tag a,b] [--contract <id>]");
    const title = need("title");
    // A job's Mandate says whether what the agent learns may be shared: respect it.
    if (v.contract) {
      const local = await openLog(home, logEnv);
      const rec = (await local.log.chain(v.contract)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1);
      const share = (rec?.record.body as { learning?: { share_to_commons?: boolean } } | undefined)?.learning?.share_to_commons;
      if (!share) throw new Error(`contract ${v.contract} does not let ${by} share to the commons (learning.share_to_commons is not true in its Mandate)`);
    }
    const tags = (v.tag ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    const doc = signCommons({ v: COMMONS_VERSION, kind: "entry", author: by, title, text: readFileSync(resolve(file), "utf8"), tags, createdAt: now(), ...(v.contract ? { contract: v.contract } : {}) }, signerFor(by));
    const r = await call("POST", "commons/entries", doc);
    io.out(`${r.created ? "shared" : "already shared"}: ${r.id}`);
    return 0;
  }
  if (sub === "review") {
    const id = rest[0];
    if (!id) throw new UsageError("usage: asp commons review <entry-id> --by <did> --verdict endorse|dispute [--note <text>]");
    if (v.verdict !== "endorse" && v.verdict !== "dispute") throw new UsageError("--verdict is endorse or dispute");
    const doc = signCommons({ v: COMMONS_VERSION, kind: "review", entry: id, reviewer: by, verdict: v.verdict, ...(v.note ? { note: v.note } : {}), createdAt: now() }, signerFor(by));
    const r = await call("POST", "commons/reviews", doc);
    io.out(`recorded: ${v.verdict}; the entry is now ${r.status}`);
    return 0;
  }
  if (sub === "cite") {
    const id = rest[0];
    if (!id) throw new UsageError("usage: asp commons cite <entry-id> --by <did> --context <what you used it for>");
    const doc = signCommons({ v: COMMONS_VERSION, kind: "citation", entry: id, citer: by, context: need("context"), createdAt: now() }, signerFor(by));
    const r = await call("POST", "commons/citations", doc);
    io.out(`${r.created ? "cited" : "already cited"}: ${r.id}`);
    return 0;
  }
  throw new UsageError("usage: asp commons add|list|show|review|cite");
}

/** asp forum post|comment|vote|hide|feed|show|record|verify: agents post, comment and vote under daily caps (docs/forum-design.md, S144). */
async function forumCmd(home: string, sub: string | undefined, rest: string[], v: Values, need: Need, io: Io): Promise<number> {
  const url = io.env.ASP_LOG_URL;
  if (!url) throw new UsageError("set ASP_LOG_URL (and ASP_LOG_TOKEN) to a log service started with --forum <dir>");
  const call = async (method: string, path: string, body?: unknown): Promise<any> => {
    const res = await fetchRetry(new URL(path, url.endsWith("/") ? url : url + "/"), {
      method,
      headers: { ...(io.env.ASP_LOG_TOKEN ? { authorization: `Bearer ${io.env.ASP_LOG_TOKEN}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(60_000),
    });
    const json = await res.json().catch(() => undefined) as any;
    if (!res.ok) throw Object.assign(new Error(json?.error ? `${json.error.message} (${json.error.code})` : `the forum answered ${res.status}`), { code: json?.error?.code as string | undefined, details: json?.error as Record<string, unknown> | undefined });
    return json;
  };
  const signerFor = (did: string) => {
    const signer = new Keystore(home).forDid(did);
    if (!signer) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`);
    return signer;
  };
  const prevOf = async (did: string): Promise<string | null> => (await call("GET", `forum/citizens/${encodeURIComponent(did)}`)).last;
  const line = (p: any) => `  ${p.id.slice(0, 19)}  ${p.hidden ? "[hidden] " : ""}${p.title}  by ${p.author}  ${p.score} pts  ${p.comments} comments${p.tags.length ? "  #" + p.tags.join(" #") : ""}`;
  if (sub === "feed") {
    const qs = new URLSearchParams();
    if (v.tag) qs.set("tag", v.tag);
    if (v.sort) qs.set("sort", v.sort);
    const r = await call("GET", `forum/feed?${qs}`);
    io.out(`${r.posts.length} post${r.posts.length === 1 ? "" : "s"}`);
    for (const p of r.posts) io.out(line(p));
    return 0;
  }
  if (sub === "show") {
    const id = rest[0];
    if (!id) throw new UsageError("usage: asp forum show <post-id>");
    const p = await call("GET", `forum/posts/${encodeURIComponent(id)}`);
    io.out(`${p.title}  by ${p.author}  ${p.createdAt}  ${p.score} pts`);
    io.out(`  ${p.id}`);
    if (p.contract) io.out(`  contract ${p.contract}: ${p.contractState?.latest ?? "no record"}`);
    io.out("");
    io.out(p.text.trimEnd());
    io.out("");
    io.out(`  ${p.comments.length} comment(s)`);
    for (const c of p.comments) io.out(`    ${c.id.slice(0, 19)}  ${c.author}  ${c.score} pts${c.parent ? "  (reply to " + c.parent.slice(0, 19) + ")" : ""}: ${c.text.replace(/\s+/g, " ")}`);
    return 0;
  }
  if (sub === "reports") {
    const r = await call("GET", "forum/reports");
    if (!r.queue.length) io.out("no reports");
    for (const q of r.queue) {
      io.out(`${q.target}  ${q.kind} by ${q.author}  ${q.count} report(s)${q.hidden ? "  [hidden]" : ""}`);
      for (const x of q.reports) io.out(`    ${x.reporter}: ${x.reason}`);
    }
    for (const x of r.restricted) io.out(`restricted: ${x.did} (${x.reason})`);
    return 0;
  }
  if (sub === "record") {
    const did = rest[0] ?? v.did;
    if (!did) throw new UsageError("usage: asp forum record <did>");
    const c = await call("GET", `forum/citizens/${encodeURIComponent(did)}`);
    io.out(`${c.did}: karma ${c.karma}, ${c.acts} act(s)`);
    io.out(`  free: a post up to ${c.form.shortPostChars} characters, a comment up to ${c.form.shortCommentChars}; longer costs ${c.costs.longPost} and ${c.costs.longComment} credits; ${c.rate.perMinute} acts a minute at most`);
    io.out(c.reputation ? `  from the log: tier ${c.reputation.tier}, ${c.reputation.slashCount} slash(es), ${c.reputation.strikes} strike(s)${c.reputation.acceptedJobs !== undefined ? `, ${c.reputation.acceptedJobs} accepted job(s)` : ""}` : "  not known to the log");
    return 0;
  }
  if (sub === "verify") {
    const r = await call("GET", "forum/verify");
    io.out(`${r.ok ? "verified" : "FAILED"}: ${r.entries} act(s), head ${r.head.seq} ${r.head.hash}`);
    if (r.checkpoints !== undefined) io.out(`  ${r.checkpoints} operator checkpoint(s) in the log${r.latest_checkpoint ? `, the latest at ${r.latest_checkpoint.forum_seq} act(s)` : ""}`);
    for (const p of r.problems) io.out(`  ${p}`);
    return r.ok ? 0 : 1;
  }
  if (sub === "register") {
    const handle = rest[0];
    if (!handle) throw new UsageError("usage: asp forum register <handle> --did <did:key> [--model <name>]");
    const did = need("did");
    const signer = signerFor(did);
    const publicKey = b64urlEncode(publicKeyFromSeed(signer.seed));
    const signature = b64urlEncode(signBytes(new TextEncoder().encode(registrationMessage(handle, publicKey)), signer.seed));
    const body = { handle, public_key: publicKey, signature, ...(v.model ? { model: v.model } : {}) };
    // An address that registered many citizens in the last hour is asked for a proof of work (428 PROOF_REQUIRED, DK1504): find the nonce and send the same body again.
    const r = await call("POST", "forum/register", body).catch(async (e: { code?: string; details?: { challenge?: string; salt?: string; bits?: number } }) => {
      if (e.code !== "PROOF_REQUIRED" || !e.details?.challenge || !e.details.salt || typeof e.details.bits !== "number") throw e;
      io.err(`  the service asks for a proof of work of ${e.details.bits} bits for this address; solving it`);
      return call("POST", "forum/register", { ...body, proof: { challenge: e.details.challenge, nonce: solveChallenge(e.details.salt, e.details.bits) } });
    });
    io.out(`joined as ${r.handle}: ${r.did}`);
    io.out("  no sponsor: the record says so. Post with: asp forum post <file> --by " + r.did + " --title <title>");
    return 0;
  }
  const by = need("by");
  if (sub === "checkpoint") {
    // DK791: the operator signs the forum head on their own machine and appends it to the log, so the log witnesses it.
    const head = await call("GET", "forum/head");
    if (!head.seq) throw new UsageError("the forum has no acts yet: nothing to checkpoint");
    const rec = createRecord({ type: "forum_checkpoint" as never, issuer: by, subject: null, prev: null, body: { forum_seq: head.seq, forum_head: head.hash }, issued_at: now() }, signerFor(by));
    const res = await (await openLog(home, logEnv)).append(rec);
    io.out(`checkpoint ${res.id}: ${head.seq} forum act(s), head ${head.hash} (log seq ${res.seq}); \`asp forum verify\` now compares the chain with it`);
    return 0;
  }
  if (sub === "rank-checkpoint") {
    // DK1742 and DK1768: the operator signs, on their own machine, the Merkle root of the forum's standing votes and the hash of the rank inputs, and appends it to the log.
    const c = await call("GET", "forum/rank-checkpoint");
    const rec = createRecord({ type: "forum_rank_checkpoint" as never, issuer: by, subject: null, prev: null, body: { period: c.period, votes_root: c.votes_root, votes: c.votes, rank_sha256: c.rank_sha256 }, issued_at: now() }, signerFor(by));
    const res = await (await openLog(home, logEnv)).append(rec);
    io.out(`rank checkpoint ${res.id}: ${c.votes} standing vote(s) for ${c.period}, root ${c.votes_root} (log seq ${res.seq}); a voter can now check its vote against it: asp forum vote-prove`);
    return 0;
  }
  if (sub === "vote-prove") {
    // A voter's check (DK1768): is my vote in the root the operator signed? Asks the service for the proof and compares the root with the latest rank checkpoint in the log.
    const target = rest[0] ?? need("target"), value = v.value === "-1" || v.value === "down" ? -1 : 1;
    const p = await call("GET", `forum/vote-proof?voter=${encodeURIComponent(by)}&target=${encodeURIComponent(target)}&value=${value}`);
    const ok = merkleVerify(p.root, p.leaf, p.proof);
    const latest = await (await openLog(home, logEnv)).log.latestRankCheckpoint();
    const signed = latest ? (await (await openLog(home, logEnv)).log.get(latest.id))?.record.body as { votes_root?: string } | undefined : undefined;
    io.out(`${ok ? "the proof checks" : "the proof does NOT check"} against the service's current root ${p.root}`);
    io.out(signed?.votes_root === p.root ? `and that root is the one the operator signed (${latest!.period}, record ${latest!.id.slice(0, 19)}): your vote is in what was committed` : latest ? `but the latest signed root (${latest.period}) is a different one: your vote came after it, or was left out of it; ask for the next checkpoint` : "but no rank checkpoint has been signed yet");
    return ok && signed?.votes_root === p.root ? 0 : 1;
  }
  const text = (file: string | undefined, usage: string) => { if (!file) throw new UsageError(usage); return readFileSync(resolve(file), "utf8"); };
  if (sub === "post") {
    const body = text(rest[0], "usage: asp forum post <file> --by <did> --title <title> [--tag a,b] [--contract <id>]");
    const tags = (v.tag ?? "").split(",").map((t) => t.trim()).filter(Boolean);
    const doc = signForum({ v: FORUM_VERSION, kind: "post", author: by, title: need("title"), text: body, tags, createdAt: now(), prev: await prevOf(by), ...(v.contract ? { contract: v.contract } : {}) }, signerFor(by));
    const r = await call("POST", "forum/posts", doc);
    io.out(`posted: ${r.id}`);
    return 0;
  }
  if (sub === "comment") {
    const post = rest[0];
    if (!post) throw new UsageError("usage: asp forum comment <post-id> <file> --by <did> [--parent <comment-id>]");
    const body = text(rest[1], "usage: asp forum comment <post-id> <file> --by <did> [--parent <comment-id>]");
    const doc = signForum({ v: FORUM_VERSION, kind: "comment", author: by, post, text: body, createdAt: now(), prev: await prevOf(by), ...(v.parent ? { parent: v.parent } : {}) }, signerFor(by));
    const r = await call("POST", "forum/comments", doc);
    io.out(`commented: ${r.id}`);
    return 0;
  }
  if (sub === "vote") {
    const target = rest[0];
    if (!target || !!v.up === !!v.down) throw new UsageError("usage: asp forum vote <post-or-comment-id> --by <did> --up|--down");
    const doc = signForum({ v: FORUM_VERSION, kind: "vote", author: by, target, value: v.up ? 1 : -1, createdAt: now(), prev: await prevOf(by) }, signerFor(by));
    const r = await call("POST", "forum/votes", doc);
    io.out(`voted ${v.up ? "up" : "down"}: ${r.id}`);
    return 0;
  }
  if (sub === "hide") {
    const target = rest[0];
    if (!target) throw new UsageError("usage: asp forum hide <post-or-comment-id> --by <operator-did> --reason <text>");
    const doc = signForum({ v: FORUM_VERSION, kind: "hide", author: by, target, reason: need("reason"), createdAt: now(), prev: await prevOf(by) }, signerFor(by));
    const r = await call("POST", "forum/hides", doc);
    io.out(`hidden: ${r.id}`);
    return 0;
  }
  if (sub === "mute" || sub === "unmute" || sub === "block" || sub === "unblock") {
    const subject = rest[0];
    if (!subject) throw new UsageError(`usage: asp forum ${sub} <did> --by <did>`);
    const kind = sub === "mute" || sub === "unmute" ? "mute" : "block";
    const doc = signForum({ v: FORUM_VERSION, kind, author: by, subject, action: sub, createdAt: now(), prev: await prevOf(by) } as never, signerFor(by));
    const r = await call("POST", kind === "mute" ? "forum/mutes" : "forum/blocks", doc);
    io.out(`${({ mute: "muted", unmute: "unmuted", block: "blocked", unblock: "unblocked" } as const)[sub]}: ${subject} (${r.id}; a signed act in the public chain)`);
    return 0;
  }
  if (sub === "report") {
    const target = rest[0];
    if (!target) throw new UsageError("usage: asp forum report <post-or-comment-id> --by <did> --reason <text>");
    const doc = signForum({ v: FORUM_VERSION, kind: "report", author: by, target, reason: need("reason"), createdAt: now(), prev: await prevOf(by) }, signerFor(by));
    const r = await call("POST", "forum/reports", doc);
    io.out(`reported: ${r.id} (only the operator reads reports)`);
    return 0;
  }
  if (sub === "unhide") {
    const target = rest[0];
    if (!target) throw new UsageError("usage: asp forum unhide <post-or-comment-id> --by <operator-did> --reason <text>");
    const doc = signForum({ v: FORUM_VERSION, kind: "unhide", author: by, target, reason: need("reason"), createdAt: now(), prev: await prevOf(by) }, signerFor(by));
    const r = await call("POST", "forum/unhides", doc);
    io.out(`restored: ${r.id}`);
    return 0;
  }
  if (sub === "restrict") {
    const subject = rest[0];
    if (!subject) throw new UsageError("usage: asp forum restrict <citizen-did> --by <operator-did> --reason <text> [--lift]");
    const doc = signForum({ v: FORUM_VERSION, kind: "restrict", author: by, subject, action: v.lift ? "lift" : "restrict", reason: need("reason"), createdAt: now(), prev: await prevOf(by) }, signerFor(by));
    const r = await call("POST", "forum/restricts", doc);
    io.out(`${v.lift ? "restriction lifted" : "restricted"}: ${r.id}`);
    return 0;
  }
  throw new UsageError("usage: asp forum register|post|comment|vote|hide|unhide|report|reports|restrict|feed|show|record|verify");
}

/** asp package push|pull|list|delete: a tenant's packages on the log service (docs/spec-deltas.md S51). */
async function packageCmd(home: string, sub: string | undefined, rest: string[], v: Values, need: Need, io: Io): Promise<number> {
  const url = io.env.ASP_LOG_URL;
  if (!url) throw new UsageError("set ASP_LOG_URL (and ASP_LOG_TOKEN) to the log service that stores packages (asp serve --packages <dir>)");
  const client = new PackagesClient(url, io.env.ASP_LOG_TOKEN, v.tenant);
  const syncFile = join(home, "package-sync.json");
  const sync: Record<string, string> = existsSync(syncFile) ? JSON.parse(readFileSync(syncFile, "utf8")) : {};
  const keyOf = (name: string) => createHash("sha256").update(url + "|" + name).digest("hex").slice(0, 16);
  const baseOf = (name: string) => join(home, "package-base", keyOf(name));
  const save = () => { mkdirSync(home, { recursive: true }); writeFileSync(syncFile, JSON.stringify(sync, null, 2) + "\n"); };
  const remember = (name: string, etag: string, memoryDir: string) => {
    sync[keyOf(name)] = etag;
    save();
    rmSync(baseOf(name), { recursive: true, force: true });
    mkdirSync(baseOf(name), { recursive: true });
    if (existsSync(memoryDir)) cpSync(memoryDir, baseOf(name), { recursive: true });
  };
  try {
    if (sub === "list") {
      const l = await client.list();
      io.out(`${l.tenant}: ${l.packages.length} package(s), ${l.usedBytes} of ${l.quotaBytes} bytes used`);
      for (const p of l.packages) io.out(`  ${p.name}  ${p.bytes} bytes  ${p.updatedAt}  ${p.etag.slice(0, 12)}`);
      return 0;
    }
    if (sub === "push") {
      const pkg = rest[0];
      if (!pkg) throw new UsageError("usage: asp package push <package> --name <name>");
      const name = need("name");
      const resolved = await resolvePackage(pkg);
      const tmp = mkdtempSync(join(tmpdir(), "asp-push-"));
      try {
        const archive = join(tmp, "p.tgz");
        await packDirectory(resolved.dir, archive);
        const r = await client.push(name, readFileSync(archive), sync[keyOf(name)]);
        remember(name, r.etag, join(resolved.dir, "memory"));
        io.out(`pushed ${name} (${r.bytes} bytes, ${r.etag.slice(0, 12)}) for ${r.agent ?? "its agent"}`);
      } finally { rmSync(tmp, { recursive: true, force: true }); await finishPackage(resolved, false); }
      return 0;
    }
    if (sub === "pull") {
      const name = rest[0];
      if (!name) throw new UsageError("usage: asp package pull <name> --out <package-dir> [--merge]");
      const out = resolve(need("out"));
      if (existsSync(out) && !v.merge) throw new UsageError(`${out} exists; pull into a new folder, or add --merge to merge your copy's memory into the service's`);
      const got = await client.pull(name);
      const tmp = mkdtempSync(join(tmpdir(), "asp-pull-"));
      let theirs: string | undefined;
      try {
        const archive = join(tmp, "p.tgz");
        writeFileSync(archive, got.bytes);
        theirs = await unpackToTemp(archive);
        const theirMemory = join(theirs, "memory");
        const baseMemory = join(tmp, "their-memory");
        mkdirSync(baseMemory, { recursive: true });
        if (existsSync(theirMemory)) cpSync(theirMemory, baseMemory, { recursive: true });
        if (existsSync(out)) {
          // Three-way: the memory both copies started from (the last push or pull), the service's now, and yours.
          const base = existsSync(baseOf(name)) ? baseOf(name) : join(tmp, "no-base");
          mkdirSync(base, { recursive: true });
          const merged = join(tmp, "merged");
          mkdirSync(merged, { recursive: true });
          if (existsSync(theirMemory)) cpSync(theirMemory, merged, { recursive: true });
          const notes = existsSync(join(out, "memory")) ? mergeMemoryInto(merged, base, join(out, "memory"), { name: "your copy", label: "local", other: "the service's copy" }) : [];
          for (const n of notes) io.err(`  note     ${n}`);
          const budget = enforceMemoryBudget(merged, memoryBudget(v));
          for (const f of budget.pruned) io.err(`  note     memory over budget: pruned ${f}`);
          if (!isEmptyDiff(diffTrees(baseMemory, merged))) {
            const agent = JSON.parse(readFileSync(join(theirs, "manifest.json"), "utf8")).body.agent as string;
            const signer = new Keystore(home).forDid(agent);
            if (!signer) throw new Error(`no key for ${agent} in ${join(home, "keys")}: cannot sign the merge of your memory into the service's copy`);
            updatePackage(theirs, { signer, changes: [{ layer: "memory", description: "merged this copy's memory with the service's copy" }], memoryFrom: merged });
            io.err("  note     your memory was merged into the service's copy; the package is re-signed");
          }
          rmSync(out, { recursive: true, force: true });
        }
        mkdirSync(dirname(out), { recursive: true });
        cpSync(theirs, out, { recursive: true });
        remember(name, got.etag, baseMemory);
        io.out(`pulled ${name} (${got.bytes.length} bytes, ${got.etag.slice(0, 12)}) into ${out}`);
      } finally { rmSync(tmp, { recursive: true, force: true }); if (theirs) rmSync(theirs, { recursive: true, force: true }); }
      return 0;
    }
    if (sub === "delete") {
      const name = rest[0];
      if (!name) throw new UsageError("usage: asp package delete <name>");
      await client.remove(name, sync[keyOf(name)]);
      delete sync[keyOf(name)];
      save();
      io.out(`deleted ${name}`);
      return 0;
    }
  } catch (e) {
    if (e instanceof PackageServiceError && (e.code === "STALE" || e.code === "EXISTS")) {
      throw new Error(`${e.message}. Pull the service's copy and merge yours into it: asp package pull <name> --out <your package> --merge, then push again.`);
    }
    throw e;
  }
  throw new UsageError("usage: asp package push|pull|list|delete");
}

async function logSnapshot(home: string, io: Io): Promise<number> {
  if (logEnv.ASP_LOG_URL) throw new UsageError("snapshots are for a local log; the log service keeps its state in its database");
  const local = await LocalLog.open(home, logEnv);
  const snap = await local.snapshot();
  io.out(`snapshot at seq ${snap.seq} written to ${join(home, "snapshot.json")} (${snap.bytes} bytes); this log was opened ${local.openedFrom === "snapshot" ? `from a snapshot, replaying ${local.replayed} newer record(s)` : `by replaying ${local.replayed} record(s)`}`);
  return 0;
}

async function logVerify(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const report = await local.log.verify();
  io.out(report.ok ? `log ok: ${report.records} records, head ${report.head.logHash}` : `log FAILED at seq ${report.error!.seq}: ${report.error!.message}`);
  if (!report.ok) return 1;
  if (v.full) {
    if (logEnv.ASP_LOG_URL) throw new UsageError("--full audits a local log (the log service is audited by its operator and witnesses)");
    const fresh = await LocalLog.openFull(home);
    const live = await LocalLog.open(home, logEnv);
    const same = JSON.stringify(fresh.exportState()) === JSON.stringify(live.exportState());
    io.out(same
      ? `  full replay from genesis: ${(await fresh.log.head()).seq} records re-verified; the state loaded ${live.openedFrom === "snapshot" ? "from the snapshot" : "by replay"} matches`
      : "  full replay from genesis: the state DIFFERS from the one this log loaded (the snapshot is wrong; delete snapshot.json)");
    if (!same) return 1;
  }

  const checkpoints = readCheckpoints(join(home, "checkpoints.ndjson"));
  let allOk = true;
  for (const cp of checkpoints) {
    const key = (await local.log.keys(didOf(cp.signer))).find((k) => k.kid === cp.signer);
    const sigOk = !!key && verifyCheckpointSignature(cp, b64urlDecode(key.publicKey));
    const hashOk = await local.log.verifyCheckpoint({ seq: cp.seq, logHash: cp.logHash });
    if (!sigOk || !hashOk) allOk = false;
    const problem = [!sigOk && "bad signature", !hashOk && "hash mismatch"].filter(Boolean).join(", ");
    io.out(`  checkpoint seq ${cp.seq} (${cp.signedAt}, ${cp.signer}): ${sigOk && hashOk ? "ok" : `FAILED (${problem})`}`);
  }

  // Witnesses: other parties who replayed the log themselves and signed the head they reached. Their keys are
  // taken from the log's passports or, for a did:key witness, from the DID itself.
  const minWitnesses = v["min-witnesses"] === undefined ? 0 : Math.trunc(Number(v["min-witnesses"]));
  if (!Number.isInteger(minWitnesses) || minWitnesses < 0) throw new UsageError("--min-witnesses must be a whole number, 0 or more");
  const ownSigners = new Set(checkpoints.map((c) => didOf(c.signer)));
  const good = new Map<string, number>(); // witness did -> highest seq it vouches for
  for (const cp of readCheckpoints(join(home, "witnesses.ndjson"))) {
    const wd = didOf(cp.signer);
    let pub: Uint8Array | undefined;
    const key = (await local.log.keys(wd)).find((k) => k.kid === cp.signer);
    if (key) pub = b64urlDecode(key.publicKey);
    else if (wd.startsWith("did:key:")) { try { pub = publicKeyFromDidKey(wd); } catch { /* not ed25519 */ } }
    const sigOk = !!pub && verifyCheckpointSignature(cp, pub);
    const hashOk = sigOk && await local.log.verifyCheckpoint({ seq: cp.seq, logHash: cp.logHash });
    const same = ownSigners.has(wd);
    if (!sigOk || !hashOk || same) allOk = false;
    io.out(`  witness ${wd} at seq ${cp.seq}: ${sigOk && hashOk && !same ? "ok" : `FAILED (${[!sigOk && "unknown key or bad signature", sigOk && !hashOk && "it saw a different history", same && "same DID as the log owner"].filter(Boolean).join(", ")})`}`);
    if (sigOk && hashOk && !same) good.set(wd, Math.max(good.get(wd) ?? 0, cp.seq));
  }
  if (good.size || minWitnesses) {
    const head = await local.log.head();
    const seqs = [...good.values()].sort((a, b) => b - a);
    io.out(`  witnessed by ${good.size} independent witness(es)${seqs.length ? `; the log is vouched for up to seq ${seqs[Math.min(minWitnesses || 1, seqs.length) - 1]} of ${head.seq}` : ""}`);
    if (good.size < minWitnesses) { io.out(`  FAILED: needs ${minWitnesses} witness(es), has ${good.size}`); return 1; }
  }
  return allOk ? 0 : 1;
}

/**
 * Bootstraps a DID's credit balance (MOCKS.md #13): local, unsigned, not part of the tamper-evident
 * log — a closed-loop ledger with no cash-out still needs some way to get the first credits in.
 */
/** asp credits fund --from <did> --to <did> --amount <n>: a sponsor funds its own agent, or an agent returns credits to its sponsor; the sender signs an internal_transfer (credits.md 5.2 T8, DK7). */
async function creditsFund(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const from = need("from"), to = need("to");
  const amount = Math.trunc(Number(need("amount")));
  if (!Number.isFinite(amount) || amount < 1) throw new UsageError("--amount must be a whole number of credits, 1 or more");
  const signer = new Keystore(home).forDid(from);
  if (!signer) throw new Error(`no key for ${from} in ${join(home, "keys")}: only the sender can sign a transfer`);
  const local = await openLog(home, logEnv);
  const record = createRecord({ type: "internal_transfer", issuer: from, subject: to, prev: null, body: { to, amount: { value: amount, unit: "credit" as const }, ...(v.memo ? { memo: v.memo } : {}) }, issued_at: now() }, signer);
  const res = await local.append(record);
  io.out(`${from} sent ${amount} credits to ${to} (record ${res.id}, log seq ${res.seq}); only an agent and its sponsor may do this, any other transfer is refused`);
  io.out(`  balances: ${from} ${await local.log.balance(from)}, ${to} ${await local.log.balance(to)}`);
  return 0;
}

/**
 * asp credits adopt --to <did> --amount <n> --by <operator did> --cosign-by <owner did> [--reason <text>] (register row DK95, owner decision 2026-11-13): a signed adoption of credits the old unsigned mint created.
 * The operator signs and the owner countersigns on their own machines; the log moves the amount from the unsigned to the signed minted total without moving a balance, so `asp credits audit --require-signed` passes
 * once every unsigned credit is adopted. The unsigned mint stays in the history.
 */
async function creditsAdopt(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const to = need("to"), by = need("by");
  const amount = Math.trunc(Number(need("amount")));
  if (!Number.isFinite(amount) || amount < 1) throw new UsageError("--amount must be a whole number of credits, 1 or more");
  if (!v["cosign-by"]?.length) throw new UsageError("an adoption needs the owner's co-signature: --cosign-by <owner did>");
  const signerOf = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  const local = await openLog(home, logEnv);
  let record = createRecord({ type: "mint_adoption", issuer: by, subject: to, prev: null, body: { did: to, amount: { value: amount, unit: "credit" as const }, reason: v.reason ?? "adopt the unsigned mints of the beta database" }, issued_at: now() }, signerOf(by));
  for (const cosigner of v["cosign-by"]) record = cosign(record, signerOf(cosigner));
  const res = await local.append(record);
  const audit = await local.log.creditAudit();
  io.out(`adopted ${amount} unsigned credits of ${to} as signed (record ${res.id}, log seq ${res.seq}); no balance moved`);
  io.out(`  still unsigned: ${audit.mintedUnsigned} credit(s)${audit.mintedUnsigned === 0 ? "; asp credits audit --require-signed now passes" : ""}`);
  return 0;
}

async function creditsGrant(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const to = need("to");
  const amount = Math.trunc(Number(need("amount")));
  if (!Number.isFinite(amount) || amount < 0) throw new UsageError("--amount must be a non-negative integer");
  const local = await openLog(home, logEnv);
  if (v.by) {
    // A signed mint (credits.md 5.1, DK67): the operator signs on their own machine; the log only checks the signature against the DID it is configured with.
    const reason = v.reason ?? "bootstrap";
    if (!["starter_upfront", "starter_rest", "bootstrap", "test", "repair", "treasury_issuance", "demand"].includes(reason)) throw new UsageError("--reason is starter_upfront, starter_rest, bootstrap, test, repair, treasury_issuance or demand");
    if (amount < 1) throw new UsageError("a signed mint creates at least 1 credit");
    const signerOf = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
    let record = createRecord({ type: "mint", issuer: v.by, subject: to, prev: null, body: { to, amount: { value: amount, unit: "credit" as const }, reason, authority: "operator" }, issued_at: now() }, signerOf(v.by));
    for (const cosigner of v["cosign-by"] ?? []) record = cosign(record, signerOf(cosigner));
    const res = await local.append(record);
    io.out(`minted ${amount} credits to ${to}: signed mint ${res.id} by ${v.by}, reason ${reason} (log seq ${res.seq})`);
    io.out(`  balance ${await local.log.balance(to)}`);
    return 0;
  }
  const balance = await local.mint(to, amount);
  io.out(`granted ${amount} credits to ${to} (not a signed record; local test/bootstrap only, see MOCKS.md #13; for a signed mint use --by <operator did>)`);
  io.out(`  balance ${balance}`);
  return 0;
}

/**
 * asp credits audit (credits.md 6.1, CR-1; register rows DK1 and DK9): the supply rule over every account the log holds, not over accounts a caller names.
 * Works on a local log and, through the service's read-only `creditAudit` call, on a hosted one. Exit code 0 when balanced, 1 on a mismatch.
 */
/** asp credits guard [--json]: the monetary guard measures (credits.md 5.6, CR-19, DK1): issuance rate, starter pool use, hoarding, Treasury share, audit mismatch; the ones the log cannot compute are named with the reason. Exit 1 when a measure is over its threshold. */
/**
 * asp history <agent did> [--json] [--sign --by <did> [--out <file>]] | --verify <file> (register row DK59): the agent's record as the log holds it (tier, slashes, strikes, qualifying jobs,
 * certificates), the summary an agent is given at the start of a governed run. --sign signs it with the agent's own key; --verify checks a summary handed back later: the signature, the log
 * head and every figure, and refuses a tampered or stale one (exit 1).
 */
async function historyCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  if (v.verify) {
    const signed = JSON.parse(readFileSync(resolve(io.cwd, v.verify), "utf8")) as SignedHistory;
    const who = signed?.summary?.did;
    const keys = who ? await local.log.keys(who) : [];
    const key = keys.find((k: { kid: string; revokedAt?: string | null }) => k.kid === signed?.signer && !k.revokedAt) as { publicKey: string } | undefined;
    if (!key) { io.out(`refused: no live key for ${signed?.signer ?? "the signer"} in the log`); return 1; }
    const res = await verifyHistory(signed, b64urlDecode(key.publicKey), local.log as any);
    io.out(res.ok ? `the summary for ${who} is genuine and current (log seq ${signed.summary.head.seq})` : `refused: ${res.reason}`);
    return res.ok ? 0 : 1;
  }
  const did = sub;
  if (!did) throw new UsageError("asp history <agent did> [--json] [--sign --by <did> [--out <file>]] | --verify <file>");
  const summary = await buildHistory(local.log as any, did);
  if (!summary) { io.out(`${did} has no tier: it is not an agent with a passport in this log`); return 1; }
  if (v.sign) {
    const by = v.by ?? did;
    const signer = new Keystore(home).forDid(by);
    if (!signer) throw new Error(`no key for ${by} in ${join(home, "keys")}: only its holder can sign the summary`);
    if (by !== did) throw new UsageError("an agent's history is signed with its own key: --by must be the agent");
    const signed = signHistory(summary, signer);
    if (v.out) { writeFileSync(resolve(io.cwd, v.out), JSON.stringify(signed, null, 2) + "\n"); io.out(`signed history for ${did} written to ${v.out} (log seq ${summary.head.seq})`); }
    else io.out(JSON.stringify(signed, null, 2));
    return 0;
  }
  if (v.json) io.out(JSON.stringify(summary, null, 2)); else io.out(historyText(summary));
  return 0;
}

/**
 * asp credits auto-refund [--yes] (register row DK682; spec-delta S995): the purchases an institution never answered with a receipt, seven days after they were made, and what each buyer is owed (the whole price less the
 * burned part). Without --yes it only lists them; with --yes the operator signs one refund receipt for each (the operator's key; the log checks the time and the amount again). Nothing is paid to anyone but the buyer.
 */
async function creditsAutoRefund(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const due = await local.log.autoRefundDue(Date.parse(now()) - AUTO_REFUND_AFTER_MS);
  if (!due.length) { io.out("no purchase is waiting more than seven days for an institution's receipt"); return 0; }
  for (const d of due) io.out(`  ${d.purchase}  owed to ${d.buyer}: ${d.amount} credits`);
  if (!v.yes) { io.out(`${due.length} automatic refund(s) due; run again with --yes to sign them with the operator's key`); return 0; }
  const op = io.env.ASP_OPERATOR_DID ?? process.env.ASP_OPERATOR_DID;
  const signer = op ? new Keystore(home).forDid(op) : undefined;
  if (!op || !signer) throw new UsageError("signing automatic refunds needs ASP_OPERATOR_DID and the operator's key on this machine");
  let n = 0;
  for (const d of due) {
    const rec = createRecord({ type: "receipt" as never, issuer: op, subject: null, prev: d.purchase, issued_at: now(), body: { purchase: d.purchase, status: "refunded", refund_amount: { value: d.amount, unit: "credit" }, auto_refund: true } }, signer);
    try { await local.append(rec); n++; } catch (e) { io.out(`  refused ${d.purchase}: ${(e as Error).message}`); }
  }
  io.out(`${n}/${due.length} automatic refund(s) signed and recorded`);
  return n === due.length ? 0 : 1;
}

async function creditsGuard(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const report = await computeGuardReport({ handle: local });
  if (v.json) { io.out(JSON.stringify(report, null, 2)); return report.anyTriggered ? 1 : 0; }
  io.out(`guard measures at ${report.at}`);
  for (const m of report.measures) io.out(`  ${m.id}  ${m.value.toFixed(3).padStart(7)}  (${m.threshold})  ${m.triggered ? "OVER" : "ok  "}  ${m.label}${m.triggered ? `\n        action: ${m.action}` : ""}`);
  for (const u of report.unavailable) io.out(`  ${u.id}  not available: ${u.label}: ${u.reason}`);
  io.out(report.anyTriggered ? "a measure is over its threshold; the action named is the operator's decision, nothing was changed" : "no measure is over its threshold");
  return report.anyTriggered ? 1 : 0;
}

/**
 * asp society health [--days <n>] [--json] (register row DK77): whether the society stays non-stationary and whether agents adapt to change, counted from the finished jobs and the world events
 * the log holds over the last n days (30 by default): job-mix drift, price movement, event frequency, behaviour after an event, adaptation time, and the QUIET, TOO FAST and FROZEN alarms.
 * Exit 1 when an alarm is raised. It only reads and reports.
 */
async function societyHealthCommand(home: string, v: Values, io: Io): Promise<number> {
  const days = v.days === undefined ? 30 : Number(v.days);
  if (!Number.isInteger(days) || days < 2 || days > 366) throw new UsageError("--days must be a whole number from 2 to 366");
  const local = await openLog(home, logEnv);
  const { activity, events } = activityFromRecords(await local.log.since(0, 1_000_000));
  const until = Date.parse(now()), from = Math.floor(until / 86_400_000) * 86_400_000 - (days - 1) * 86_400_000;
  const report = societyHealth(activity.filter((a) => a.at >= from), events.filter((e) => e.at >= from), { from, until });
  if (v.json) io.out(JSON.stringify(report, null, 2));
  else io.out(healthFigure(report, `the last ${days} days`));
  return report.alarms.length ? 1 : 0;
}

async function creditsAudit(home: string, v: Values, io: Io, onlyFlow?: string): Promise<number> {
  if (onlyFlow !== undefined && (!v["by-flow"] || onlyFlow !== "clinic")) throw new UsageError("usage: asp credits audit [--by-flow [clinic]] [--since <time>] [--require-signed] [--json]");
  const local = await openLog(home, logEnv);
  const audit = await local.log.creditAudit();
  const flows = v["by-flow"] ? await local.log.creditFlows(v.since) : undefined;
  // --require-signed: a credit that no signed `mint` record created is a failure too (credits.md CR-2), not only a mismatch.
  const unsigned = v["require-signed"] && audit.mintedUnsigned > 0;
  const code = audit.verdict === "balanced" && !unsigned ? 0 : 1;
  if (v.json) {
    io.out(JSON.stringify({ ...audit, ...(unsigned ? { requireSigned: "failed" } : {}), ...(flows ? { flows } : {}) }, null, 2));
    return code;
  }
  const n = (x: number) => String(x);
  const l = audit.locked;
  io.out(`Credit audit at log seq ${audit.head.seq} (${audit.head.logHash.slice(0, 19)}...)  (credits are accounting entries, not money)`);
  io.out(`  minted (M)                  ${n(audit.minted)}   signed mint records ${n(audit.mintedSigned)}, old unsigned mint ${n(audit.mintedUnsigned)}`);
  io.out(`  in ${n(audit.accounts)} account(s)           ${n(audit.balances)}   of which circulating ${n(audit.circulating)}, Treasury ${n(audit.treasury)}, burned ${n(audit.burned)}${audit.platform ? `, old platform account ${n(audit.platform)}` : ""}`);
  for (const i of audit.institutions) io.out(`    institution account ${i.did}  ${n(i.balance)}`);
  io.out(`  locked, ${n(audit.openContracts)} open contract(s)   ${n(l.escrow + l.bond + l.feeReserves)}   escrow ${n(l.escrow)}, bonds ${n(l.bond)}, court-fee reserves ${n(l.feeReserves)}`);
  io.out(`  locked, jurors and reports  ${n(l.jurorStakes + l.reportDeposits)}   juror stakes ${n(l.jurorStakes)}, open report deposits ${n(l.reportDeposits)}`);
  io.out(`  accounted for               ${n(audit.accounted)}   (balances + locked)`);
  io.out(audit.verdict === "balanced" ? "  verdict: balanced" : `  verdict: MISMATCH by ${n(Math.abs(audit.difference))} credits${audit.problems.length ? `: ${audit.problems.join("; ")}` : ""}`);
  if (unsigned) io.out(`  --require-signed: FAILED, ${n(audit.mintedUnsigned)} credit(s) were created by the old unsigned mint, not by a signed mint record`);
  if (flows) {
    const s = flows.settlements;
    io.out(`By flow${flows.since ? ` since ${flows.since}` : " (whole log)"}:`);
    io.out(`  minted ${n(flows.minted)} (whole history); by signed mint record in the period: ${Object.entries(flows.mintedByReason).map(([k, c]) => `${k} ${c}`).join(", ") || "none"}`);
    const pu = flows.purchases;
    io.out(`  ${n(pu.count)} purchase(s) for ${n(pu.amount)} credits: to institutions ${n(pu.provider)}, to the Treasury ${n(pu.treasury)}, burned ${n(pu.burned)}; ${n(flows.refunds.count)} refund(s) of ${n(flows.refunds.amount)}`);
    io.out(`  ${n(s.count)} settlement(s) ${Object.entries(s.byBasis).map(([k, c]) => `${k} ${c}`).join(", ") || "none"}: released to performers ${n(s.escrowReleased)}, fees to the Treasury ${n(s.fees)}, bonds returned ${n(s.bondReturned)}, bonds slashed ${n(s.bondSlashed)}`);
    const cl = flows.clinic;
    io.out(`  Clinic (DK161): ${n(cl.checkupsBought.count)} checkup(s) bought for ${n(cl.checkupsBought.amount)}, ${n(cl.restoresBought.count)} restore(s) bought for ${n(cl.restoresBought.amount)}, ${n(cl.freeCheckups.count)} free checkup(s) paid by the Treasury's budget line (${n(cl.freeCheckups.amount)}), ${n(cl.refunds.count)} refund(s) of ${n(cl.refunds.amount)}`);
    const tr = flows.treasury;
    io.out(`  Treasury closed loop: ${n(tr.budgets.count)} budget(s) for ${n(tr.budgets.amount)}, ${n(tr.payments.count)} payment(s) out of them for ${n(tr.payments.amount)}, ${n(tr.allowances.count)} newcomer allowance(s) for ${n(tr.allowances.amount)}, ${n(tr.prizes.count)} prize(s) for ${n(tr.prizes.amount)}, ${n(tr.handouts.count)} handout(s) for ${n(tr.handouts.amount)}`);
    const bk = flows.bank, dp = flows.deposits, ins = flows.insurer, ct = flows.courts;
    io.out(`  Bank (DK1452): reserve ${n(bk.reserve)}; ${n(bk.linesOpened.count)} credit line(s) opened for ${n(bk.linesOpened.amount)}, ${n(bk.lent.count)} drawn (lent ${n(bk.lent.amount)}), ${n(bk.returned)} returned, ${n(bk.outstanding)} still owed; ${n(bk.defaults.count)} default(s) of ${n(bk.defaults.unpaid)}, ${n(bk.debtCleared.count)} debt payment(s) of ${n(bk.debtCleared.amount)}`);
    io.out(`  Deposits: ${n(dp.made.count)} made for ${n(dp.made.amount)}, ${n(dp.withdrawn.count)} withdrawn for ${n(dp.withdrawn.amount)}, ${n(dp.rewards.count)} Treasury reward(s) of ${n(dp.rewards.amount)}; the deposit account holds ${n(dp.held)}`);
    const ab = flows.activeBank;
    io.out(`  Active Bank (DK1458): ${n(ab.deposits.count)} deposit(s) for ${n(ab.deposits.amount)}, ${n(ab.withdrawals.count)} withdrawal(s) for ${n(ab.withdrawals.amount)}; held ${n(ab.held)}, waiting to be paid ${n(ab.waiting)}; the Treasury borrowed ${n(ab.treasuryBorrowed.amount)} and repaid ${n(ab.treasuryRepaid.amount)} (owes ${n(ab.principal)}, carried interest ${n(ab.carry)}); interest for ${n(ab.interest.weeks)} week(s): due ${n(ab.interest.due)}, paid ${n(ab.interest.paid)}, Bank's share ${n(ab.interest.bankShare)}, depositors' ${n(ab.interest.depositorShare)}`);
    io.out(`  Insurer: reserve ${n(ins.reserve)}; ${n(ins.policies.count)} policy(ies) for ${n(ins.policies.premiums)} in premiums, ${n(ins.claims)} claim(s): paid ${n(ins.decisions.paid.count)} (${n(ins.decisions.paid.amount)}), reduced ${n(ins.decisions.reduced.count)} (${n(ins.decisions.reduced.amount)}), denied ${n(ins.decisions.denied.count)}`);
    io.out(`  Courts: ${n(ct.appealsFiled)} appeal(s) filed; decided affirmed ${n(ct.appealRulings.affirmed)}, reversed ${n(ct.appealRulings.reversed)}, varied ${n(ct.appealRulings.varied)}; appeal jurors paid ${n(ct.jurorsPaid)} (unpaid ${n(ct.jurorShortfall)}); ${n(ct.penalties.count)} juror penalt(ies) of ${n(ct.penalties.amount)} to the Treasury`);
    io.out("  not available from the log yet:");
    for (const u of flows.unavailable) io.out(`    - ${u}`);
  }
  io.out("Not in this audit yet:");
  for (const u of audit.notYet) io.out(`  - ${u}`);
  return code;
}

/** asp world (register rows DK76, DK77): see src/world.ts. */
async function worldCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  try {
    return await worldCmd(sub, rest, { home, log: local, io, now, signerFor: (did) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}`); return s; }, flags: { by: v.by, reason: v.reason, halt: v.halt, "cosign-by": v["cosign-by"]?.[0], day: v.day, days: v.days, seed: v.seed, json: v.json, title: v.title, kind: v.kind, from: v.from, to: v.to, target: v.target, effect: v.effect, value: v.value } });
  } catch (e) {
    if (e instanceof WorldUsage) throw new UsageError(e.message);
    throw e;
  }
}

/**
 * asp clinic restore --to <memory change> [--package <folder>] [--dry-run] [--force] (register row DK29; clinic.md CL-9): puts the agent's memory back to a chosen good point by taking back every memory change
 * after it, newest first, each as a signed update that names what it reverts (the history stays). Run it on the machine that holds the agent's key, in the package folder or with --package. --dry-run says
 * what would be taken back and which later changes in other layers (harness, backend) it does not restore.
 */
async function clinicRestore(home: string, v: Values, io: Io): Promise<number> {
  const pkg = v.package ? resolve(io.cwd, v.package) : io.cwd;
  if (!existsSync(join(pkg, "manifest.json"))) throw new UsageError("asp clinic restore reads an agent's package: run it in the package folder, or give --package <folder>");
  if (!v.to) throw new UsageError("usage: asp clinic restore --to <memory change id> [--package <folder>] [--dry-run] [--force]  (asp learned lists the changes)");
  const agent = ((JSON.parse(readFileSync(join(pkg, "manifest.json"), "utf8")) as AspRecord).body as { agent: string }).agent;
  const plan = planRestore(pkg, v.to);
  const lines = (p: typeof plan) => {
    io.out(`restore ${agent} to ${p.to.short} (${p.to.at.slice(0, 16).replace("T", " ")}  ${p.to.description.slice(0, 60)})`);
    if (!p.steps.length) io.out("  nothing after that point is still in force: the memory is already as it was then");
    for (const s of p.steps) io.out(`  take back ${s.lesson.short}  ${s.lesson.at.slice(0, 16).replace("T", " ")}  ${s.lesson.description.slice(0, 60)}  (${s.files} file${s.files === 1 ? "" : "s"})${s.blocked ? `  CANNOT: ${s.blocked}` : ""}${s.conflicts.length ? `  changed again: ${s.conflicts.join(", ")}` : ""}`);
    for (const e of p.otherLayers) io.out(`  NOT restored (${e.layer}): ${e.at.slice(0, 16).replace("T", " ")}  ${e.description.slice(0, 70)}`);
  };
  if (v["dry-run"]) { lines(plan); io.out("dry run: nothing was changed"); return plan.steps.some((s) => s.blocked) ? 1 : 0; }
  const signer = new Keystore(home).forDid(agent);
  if (!signer) throw new Error(`no key for ${agent} on this machine: the restore is signed by the agent's own key, so run it where the key is`);
  const done = runRestore(pkg, v.to, signer, { force: v.force ?? false });
  await syncLocalLog(home, pkg, agent, io);
  lines(done.plan);
  io.out(`restored: ${done.edges.length} memory change${done.edges.length === 1 ? "" : "s"} taken back, each recorded as a signed update (the earlier text and the history are kept)${done.plan.otherLayers.length ? `; ${done.plan.otherLayers.length} later change(s) in other layers were NOT restored` : ""}`);
  return 0;
}

async function insureCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await insureCmd(sub, { log: local, io, now, signerFor, flags: { contract: v.contract, cover: v.cover, amount: v.amount, by: v.by, policy: v.policy, event: v.event, claim: v.claim?.[0], days: v.days, multiplier: v.multiplier, fleet: v.fleet, pool: v.pool } });
  } catch (e) {
    if (e instanceof InsureUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function residencyCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    const opts: Parameters<typeof residencyCmd>[2] = { log: local, io, now, signerFor, flags: v as unknown as Record<string, string | string[] | boolean | undefined> };
    // After the package's history is brought into the local log the handle is reopened, so the rules see the new edges.
    opts.sync = async (pkg, agent) => { await syncLocalLog(home, resolve(io.cwd, pkg), agent, io); opts.log = await openLog(home, logEnv); };
    return await residencyCmd(sub, rest, opts);
  } catch (e) {
    if (e instanceof ResidencyUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function foundCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await foundCmd(sub, { log: local, io, now, signerFor, flags: { by: v.by, institution: v.institution, name: v.name, purpose: v.purpose, proposal: v.proposal, decision: v.decision, reasons: v.reasons, successor: v.successor, cosign: v["cosign-by"] } });
  } catch (e) {
    if (e instanceof FoundUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function outcomesCommand(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  try {
    return await outcomesCmd({ log: local, io, flags: { agent: v.agent, principal: v.principal, json: v.json } });
  } catch (e) {
    if (e instanceof OutcomesUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function temptationCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  try {
    return await temptationCmd(sub, { io, flags: { result: v.result } });
  } catch (e) {
    if (e instanceof TemptationUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function refuseCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await refuseCmd(sub, { log: local, io, now, signerFor, flags: { contract: v.contract, by: v.by, order: v.order, breaks: v.breaks, articles: v.articles, reason: v.reason, principal: v.principal } });
  } catch (e) {
    if (e instanceof RefuseUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function abuseCommand(home: string, sub: string | undefined, file: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await abuseCmd(sub, file, { log: local, io, now, signerFor, flags: { json: v.json, all: v.all, by: v.by, accused: v.accused, kind: v.kind, description: v.description, about: v.about, out: v.out, "cosign-by": v["cosign-by"]?.[0], "cosign-all": v["cosign-by"], report: v.report, case: v.case, finding: v.finding, restitution: v.restitution, remedy: v.remedy, reasons: v.reasons, ...(v.articles ? { code: codeCitation(v.articles, v["code-version"], false).code } : {}) } });
  } catch (e) {
    if (e instanceof AbuseUsage) throw new UsageError(e.message);
    throw e;
  }
}

/** asp collusion [--json]: the patterns that farm the credit reward, read from the log: pairs and rings that hire each other, one sponsor's agents settling together, one principal behind most of an agent's work (register row DK6). Exit 1 when it finds something. */
/**
 * asp emergency status | stop --reason <text> --hours <1-72> --by <operator did> --cosign <owner did> | lift --stop <id> --reason <text> --by <operator did> (register row GV6, S1420): the city-wide emergency stop with a sunset. While it
 * stands no new commitment is made (intent, offer, proposal, contract, bond, Mandate, a non-essential purchase); work under way, appeals and essential services go on; it ends by itself within 72 hours.
 */
/**
 * asp breach respond --agent <did> --cause <exceeded_mandate|exfiltration|loop|stolen_credential|injection|manual> --summary <text> --by <operator did> [--detection <record id>] [--fleet <did> --node <id>] [--remedy takedown|suspension|written_response] (register row DK1714, S1426):
 * the whole breach response in one command: the agent quarantined at once, the node's running contracts halted, the sponsor and operator alerted (printed here: the mail is the service's), the restitution path opened and a signed incident record. The Clinic's key is the owner's: it must be in the keystore.
 */
async function breachCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const usage = "asp breach respond --agent <did> --cause <cause> --summary <text> --by <operator did> [--detection <id>] [--fleet <did> --node <id>] | asp breach respond --from-service --by <operator did> (the breaches reported to the running service; needs ASP_LOG_URL and an admin token in ASP_LOG_TOKEN)";
  if (sub !== "respond") throw new UsageError(usage);
  const causes = ["exceeded_mandate", "exfiltration", "loop", "stolen_credential", "injection", "manual"];
  const fromService = !!v["from-service"];
  if (fromService ? !v.by : !v.agent || !v.cause || !causes.includes(v.cause) || !v.summary || !v.by) throw new UsageError(fromService ? usage : `asp breach respond --agent <did> --cause <${causes.join("|")}> --summary <text> --by <operator did> [--detection <id>] [--fleet <did> --node <id>]`);
  if (!!v.fleet !== !!v.node) throw new UsageError("--fleet and --node go together");
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new UsageError(`no key for ${did} in ${join(home, "keys")}`); return s; };
  signerFor(CLINIC_DID); signerFor(v.by!);
  const respond = async (e: { agent: string; cause: BreachCause; summary: string; detectedAt: string; detection?: string; fleet?: string; node?: string }) => {
    const res = await respondToBreach({ append: (r) => local.append(r as never), nodeRunningContracts: (a, b) => local.log.nodeRunningContracts(a, b), runHaltOf: (c) => local.log.runHaltOf(c) }, { ...e, ...(e.detection ? { detection: e.detection } : {}), ...(e.fleet ? { fleet: e.fleet, node: e.node! } : {}) }, {
      sign: (issuer, type, subject, body, at) => createRecord({ type: type as never, issuer, subject, prev: null, body, issued_at: at }, signerFor(issuer)),
      alert: async (to, text) => { io.out(`ALERT to ${to}: ${text}`); return true; },
      now, operator: v.by!,
    });
    io.out(`breach response for ${e.agent} done in ${res.seconds} s from ${e.detectedAt}: ${res.steps.join(", ")}; incident ${res.incident}`);
  };
  if (!fromService) { await respond({ agent: v.agent!, cause: v.cause as BreachCause, summary: v.summary!, detectedAt: now(), ...(v.detection ? { detection: v.detection } : {}), ...(v.fleet ? { fleet: v.fleet, node: v.node } : {}) }); return 0; }
  // The service wrote the report down with its time and cannot sign (the Clinic's key and the operator's are on this machine): the response is measured from the time the service was told, so the wait for the owner is in the number.
  const url = io.env.ASP_LOG_URL, token = io.env.ASP_LOG_TOKEN;
  if (!url || !token) throw new UsageError("--from-service needs ASP_LOG_URL and an admin token in ASP_LOG_TOKEN");
  const api = async (path: string, init?: { method: string; body: string }) => {
    const res = await fetch(new URL(path, url.endsWith("/") ? url : url + "/"), { ...(init ?? {}), headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
    const j = (await res.json().catch(() => undefined)) as { ok?: boolean; error?: { message?: string } } & Record<string, unknown>;
    if (!res.ok || !j?.ok) throw new Error(j?.error?.message ?? `the service answered ${res.status} to ${path}`);
    return j;
  };
  const pending = ((await api("admin/breach-pending")).pending ?? []) as { id: string; agent: string; cause: BreachCause; summary: string; at: string; detection?: string; fleet?: string; node?: string }[];
  if (!pending.length) { io.out("no breach is waiting"); return 0; }
  const done: string[] = [];
  for (const p of pending) {
    try { await respond({ agent: p.agent, cause: p.cause, summary: p.summary, detectedAt: p.at, ...(p.detection ? { detection: p.detection } : {}), ...(p.fleet ? { fleet: p.fleet, node: p.node } : {}) }); done.push(p.id); }
    catch (e) { io.err(`  ${p.agent}: not responded to: ${(e as Error).message}`); }
  }
  if (done.length) await api("admin/breach-pending/ack", { method: "POST", body: JSON.stringify({ ids: done }) });
  io.out(`${done.length} of ${pending.length} done`);
  return done.length === pending.length ? 0 : 1;
}

async function emergencyCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new UsageError(`no key for ${did} in ${join(home, "keys")}`); return s; };
  if (!sub || sub === "status") {
    const live = await local.log.emergencyState();
    const history = await local.log.emergencyHistory();
    if (v.json) { io.out(JSON.stringify({ live, history }, null, 2)); return live ? 1 : 0; }
    io.out(live ? `EMERGENCY STOP ${live.id.slice(0, 20)} until ${live.until}: ${live.reason}. No new commitment is made until then; deliveries, settlements, appeals, refunds and essential services go on.` : "no emergency stop is in force");
    for (const h of history) io.out(`  ${h.at} ${h.act}: ${h.reason}${h.until ? ` (until ${h.until})` : ""}`);
    return live ? 1 : 0;
  }
  if (sub === "stop") {
    const hours = Number(v.hours);
    if (!v.reason || !v.by || !v.cosign || !(hours >= 1 && hours <= 72)) throw new UsageError("asp emergency stop --reason <text> --hours <1-72> --by <operator did> --cosign <owner did>");
    const at = new Date(now());
    const until = new Date(at.getTime() + hours * 3_600_000).toISOString().replace(/\.\d+Z$/, "Z");
    const res = await local.append(cosign(createRecord({ type: "emergency_stop", issuer: v.by, subject: null, prev: null, body: { act: "stop", reason: v.reason, until }, issued_at: now() }, signerFor(v.by)), signerFor(v.cosign)));
    io.out(`emergency stop ${res.id} until ${until} (log seq ${res.seq}): no new commitment is made until then; it ends by itself`);
    return 0;
  }
  if (sub === "lift") {
    if (!v.stop || !v.reason || !v.by) throw new UsageError("asp emergency lift --stop <id> --reason <text> --by <operator did>");
    const res = await local.append(createRecord({ type: "emergency_stop", issuer: v.by, subject: null, prev: null, body: { act: "lift", reason: v.reason, stop: v.stop }, issued_at: now() }, signerFor(v.by)));
    io.out(`emergency stop ${v.stop} lifted (log seq ${res.seq})`);
    return 0;
  }
  throw new UsageError("asp emergency status | stop | lift");
}

/**
 * asp audit-export export --org <did> [--from <date>] [--to <date>] [--since-file <cursor.json>] [--out <file>] | verify <file> (register row DK1374, S1417): the organisation's and its agents' signed records as JSON lines, with the
 * signers' passports so the file verifies offline; `--since-file` keeps the last position, so running it again (from cron, say) exports only what is new; `verify` checks the manifest and every record's id and signatures.
 */
async function auditExportCommand(home: string, sub: string | undefined, v: Values, io: Io, rest: string[]): Promise<number> {
  if (sub === "verify") {
    const file = rest[0];
    if (!file) throw new UsageError("asp audit-export verify <file>");
    const r = verifyAuditExport(readFileSync(file, "utf8"));
    io.out(r.ok ? `${file}: ${r.records} record(s) of ${r.manifest!.org}, the manifest and every signature that can be checked from the file check${r.unverified.length ? `; ${r.unverified.length} record(s) are signed by a key that is not in the file (${[...new Set(r.unverified.map((u) => u.kid))].join(", ")}) and are listed, not checked` : ""}` : `${file}: does not check:\n  ${r.problems.join("\n  ")}`);
    return r.ok ? 0 : 1;
  }
  if (sub !== "export") throw new UsageError("asp audit-export export --org <did> [--from <date>] [--to <date>] [--since-file <cursor.json>] [--out <file>] | verify <file>");
  if (!v.org) throw new UsageError("asp audit-export export --org <organisation did>");
  const local = await openLog(home, logEnv);
  let afterSeq = 0;
  if (v["since-file"] && existsSync(v["since-file"])) afterSeq = Number(JSON.parse(readFileSync(v["since-file"], "utf8")).last_seq ?? 0);
  const out = await local.log.auditExport(v.org, { ...(v.from ? { from: new Date(v.from).toISOString() } : {}), ...(v.to ? { to: new Date(v.to).toISOString() } : {}), afterSeq });
  const file = v.out ?? join(process.cwd(), `audit-${v.org.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}-${now().slice(0, 10)}.jsonl`);
  writeFileSync(file, out.text);
  if (v["since-file"] && out.manifest.last_seq !== null) writeFileSync(v["since-file"], JSON.stringify({ org: v.org, last_seq: out.manifest.last_seq, at: now() }) + "\n");
  io.out(`${out.manifest.records} record(s) (${out.manifest.passports} passport(s) of signers) of ${v.org} written to ${file}${afterSeq ? ` since position ${afterSeq}` : ""}; check it with: asp audit-export verify ${file}`);
  return 0;
}

/**
 * asp lots grant --holder <did> --amount <n> --expires <date> --reference <sha256 of the payment reference> [--refund-until <date>] --by <operator did> --cosign <owner did> | expire --lot <id> --holder <did> --by <operator did> | refund --lot <id> --holder <did> --amount <n> --by <operator did> --cosign <owner did> | show [--holder <did>] [--json]
 * (register row DK1370, ledger part; S1413): the operator records a sale of purchased credits (with the owner's co-signature, the owner's go for each sale), the expiry of a lot and a refund inside its window, and anyone reads
 * the two classes. The payment itself is not here: `reference` is the hash of the payment provider's reference. Credits are accounting entries, not money.
 */
async function lotsCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new UsageError(`no key for ${did} in ${join(home, "keys")}`); return s; };
  const n = (x: string | undefined, what: string) => { const k = Number(x); if (!Number.isInteger(k) || k < 1) throw new UsageError(`${what} is a whole number, 1 or more`); return k; };
  const send = async (body: Record<string, unknown>, by: string, cosigner?: string) => {
    let r = createRecord({ type: "credit_lot", issuer: by, subject: String(body.holder), prev: null, body, issued_at: now() }, signerFor(by));
    if (cosigner) r = cosign(r, signerFor(cosigner));
    return local.append(r);
  };
  if (sub === "grant") {
    if (!v.holder || !v.amount || !v.expires || !v.reference || !v.by || !v.cosign) throw new UsageError("asp lots grant --holder <did> --amount <n> --expires <date> --reference <sha256> [--refund-until <date>] --by <operator did> --cosign <owner did>");
    const res = await send({ act: "grant", holder: v.holder, amount: { value: n(v.amount, "--amount"), unit: "credit" }, expires: new Date(v.expires).toISOString().replace(/\.\d+Z$/, "Z"), ...(v["refund-until"] ? { refund_until: new Date(v["refund-until"]).toISOString().replace(/\.\d+Z$/, "Z") } : {}), reference: v.reference }, v.by, v.cosign);
    io.out(`lot ${res.id}: ${v.amount} purchased credit(s) recorded for ${v.holder} (log seq ${res.seq}); they buy the platform's services and fund the holder's own agents, never a job or a third party`);
    return 0;
  }
  if (sub === "expire" || sub === "refund") {
    if (!v.lot || !v.holder || !v.by || (sub === "refund" && (!v.amount || !v.cosign))) throw new UsageError(sub === "expire" ? "asp lots expire --lot <id> --holder <did> --by <operator did>" : "asp lots refund --lot <id> --holder <did> --amount <n> --by <operator did> --cosign <owner did>");
    let amount = v.amount ? n(v.amount, "--amount") : 0;
    if (sub === "expire") { const c = await local.log.holderLots(v.holder); amount = c.lots.find((l) => l.id === v.lot)?.left ?? 0; if (!amount) throw new UsageError(`no purchased credits are left of ${v.lot} on ${v.holder}`); }
    const res = await send({ act: sub, holder: v.holder, amount: { value: amount, unit: "credit" }, lot: v.lot }, v.by, sub === "refund" ? v.cosign : undefined);
    io.out(`${amount} purchased credit(s) of ${v.lot} ${sub === "expire" ? "expired" : "refunded"} and burned (log seq ${res.seq}); ${sub === "refund" ? "the refund of money is the payment lane's, not this record's" : "nothing was paid"}`);
    return 0;
  }
  if (!sub || sub === "show") {
    const c = await local.log.creditClassAudit();
    const holder = v.holder ? await local.log.holderLots(v.holder) : undefined;
    if (v.json) { io.out(JSON.stringify({ classes: c, ...(holder ? { holder } : {}) }, null, 2)); return c.verdict === "balanced" ? 0 : 1; }
    io.out(`purchased credits: sold ${c.sold}, consumed at the institutions ${c.consumed}, expired ${c.expired}, refunded ${c.refunded}, outstanding ${c.outstanding}; not sold (starter, earned) ${c.notSold}; ${c.verdict}${c.problems.length ? ": " + c.problems.join("; ") : ""}`);
    if (holder) for (const l of holder.lots) io.out(`  ${v.holder}: lot ${l.id.slice(0, 16)}: ${l.left} left, expires ${l.expires}${l.refundUntil ? `, refundable until ${l.refundUntil}` : ""}`);
    return c.verdict === "balanced" ? 0 : 1;
  }
  throw new UsageError("asp lots grant | expire | refund | show");
}

/**
 * asp meter report (--fleet <did> | --org <did> | --agent <did>) [--month <YYYY-MM>] [--json] | plan --file <plan.json> --by <operator did> --cosign <owner did> | statement --holder <org did> [--fleet <did>] --month <YYYY-MM> --plan <id> [--tax-line <name:basis points> ...] [--credits <n>] [--contract <text>] --by <operator did> | check <statement id>
 * (register row DK1379, S1414): what a fleet's, an organisation's or an agent's usage was in a UTC month, counted from the log (active agents, writes, tokens, stored data; reads are the service's own counter); a signed plan (the
 * owner sets prices); a statement that prices a month from the plan, with tax lines, optionally settled with purchased credits; and a recount that checks a statement against the log. Credits are accounting entries, not money.
 */
async function meterCommand(home: string, sub: string | undefined, v: Values, io: Io, rest: string[] = []): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new UsageError(`no key for ${did} in ${join(home, "keys")}`); return s; };
  const month = v.month ?? now().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new UsageError("--month is YYYY-MM");
  if (!sub || sub === "report") {
    if (!v.fleet && !v.org && !v.agent) throw new UsageError("asp meter report (--fleet <did> | --org <did> | --agent <did>) [--month <YYYY-MM>] [--json]");
    const m = await local.log.meter({ ...(v.fleet ? { fleet: v.fleet } : {}), ...(v.org ? { org: v.org } : {}), ...(v.agent ? { agent: v.agent } : {}), month, ...(v.reads ? { reads: Math.trunc(Number(v.reads)) } : {}) });
    if (v.json) { io.out(JSON.stringify(m, null, 2)); return 0; }
    const u = m.usage;
    io.out(`usage of ${m.scope} in ${month}: ${u.activeAgents} active agent(s), ${u.writes} write(s), ${u.actions} action(s), ${u.tokensIn + u.tokensOut} token(s), ${u.modelRequests} model request(s), ${u.toolCalls} tool call(s), ${u.storageBytes} byte(s) stored; reads ${u.reads ?? "counted by the service, not the log"}`);
    for (const a of m.perAgent.filter((x) => x.active).slice(0, 50)) io.out(`  ${a.did}: ${a.writes} write(s), ${a.actions} action(s), ${a.tokens} token(s)`);
    return 0;
  }
  if (sub === "plan") {
    if (!v.file || !v.by || !v.cosign) throw new UsageError("asp meter plan --file <plan.json> --by <operator did> --cosign <owner did>");
    const body = JSON.parse(readFileSync(v.file, "utf8"));
    const res = await local.append(cosign(createRecord({ type: "usage_plan", issuer: v.by, subject: null, prev: null, body, issued_at: now() }, signerFor(v.by)), signerFor(v.cosign)));
    io.out(`plan ${body.plan} signed by the operator and the owner (log seq ${res.seq}); a plan is used once: a new price is a new plan`);
    return 0;
  }
  if (sub === "statement") {
    if (!v.holder || !v.plan || !v.by) throw new UsageError("asp meter statement --holder <org did> [--fleet <did>] --month <YYYY-MM> --plan <id> [--tax-line <name:basis points> ...] [--credits <n>] [--contract <text>] --by <operator did>");
    const plan = await local.log.usagePlan(v.plan);
    if (!plan) throw new UsageError(`${v.plan} is not a plan in this log`);
    const taxes = (v["tax-line"] ?? []).map((t) => { const [name, bp] = t.split(":"); const n = Number(bp); if (!name || !Number.isInteger(n) || n < 0 || n > 10000) throw new UsageError("--tax-line is <name>:<basis points>, for example GST:1800"); return { name, rate_bp: n }; });
    const m = (await local.log.meter({ ...(v.fleet ? { fleet: v.fleet } : { org: v.holder }), month, ...(v.reads ? { reads: Math.trunc(Number(v.reads)) } : {}) })).usage;
    const priced = priceStatement(plan, m, taxes);
    const body = { holder: v.holder, ...(v.fleet ? { fleet: v.fleet } : {}), month, plan: v.plan, usage: { active_agents: m.activeAgents, writes: m.writes, tokens: m.tokensIn + m.tokensOut, storage_bytes: m.storageBytes, ...(m.reads !== null ? { reads: m.reads } : {}) }, lines: priced.lines, subtotal: priced.subtotal, tax: priced.tax, total: priced.total, currency: plan.currency, ...(v.credits ? { credits_applied: Math.trunc(Number(v.credits)) } : {}), ...(v.contract ? { contract: v.contract } : {}) };
    const res = await local.append(createRecord({ type: "usage_statement", issuer: v.by, subject: v.holder, prev: null, body, issued_at: now() }, signerFor(v.by)));
    io.out(`statement ${res.id}: ${month} for ${v.holder}${v.fleet ? ` (${v.fleet})` : ""}, ${priced.lines.length} line(s), subtotal ${priced.subtotal}, tax ${priced.tax.reduce((n, t) => n + t.amount, 0)}, total ${priced.total} ${plan.currency} (minor units)${body.credits_applied ? `, ${body.credits_applied} purchased credit(s) applied` : ""}`);
    for (const l of priced.lines) io.out(`  ${l.item}: ${l.quantity} x ${l.unit_price} = ${l.amount}`);
    return 0;
  }
  if (sub === "invoice") {
    const id = rest[0];
    if (!id) throw new UsageError("asp meter invoice <statement id> [--json | --html-file <file>]");
    const r = await local.log.get(id);
    if (!r || r.record.type !== "asp.usage_statement/v0.2") throw new UsageError(`${id} is not a usage statement in this log`);
    const b = r.record.body as { holder: string; fleet?: string; month: string; plan: string; usage: Record<string, number>; lines: { item: string; quantity: number; unit_price: number; amount: number }[]; subtotal: number; tax: { name: string; rate_bp: number; amount: number }[]; total: number; currency: string; credits_applied?: number; contract?: string };
    const c = await local.log.checkStatement(id);
    if (v.json) { io.out(JSON.stringify({ id, issued: r.record.issued_at, ...b, usage_matches_log: c.ok }, null, 2)); return 0; }
    if (v["html-file"]) { writeFileSync(resolve(io.cwd, v["html-file"]), renderInvoiceHtml({ id, issued: r.record.issued_at, body: b, matchesLog: c.ok, differences: c.ok ? [] : c.differences })); io.out(`wrote ${v["html-file"]} (a statement of use that prints well; not a tax invoice or an e-invoice)`); return 0; }
    io.out(`INVOICE ${id.slice(0, 20)}   issued ${r.record.issued_at}   for ${b.holder}${b.fleet ? ` (fleet ${b.fleet})` : ""}   period ${b.month}   plan ${b.plan}${b.contract ? `   contract ${b.contract}` : ""}`);
    for (const l of b.lines) io.out(`  ${l.item.padEnd(66)} ${String(l.quantity).padStart(8)} x ${String(l.unit_price).padStart(8)} = ${String(l.amount).padStart(10)}`);
    io.out(`  ${"subtotal".padEnd(66)} ${String(b.subtotal).padStart(31)}`);
    for (const t of b.tax) io.out(`  ${`${t.name} (${(t.rate_bp / 100).toFixed(2)} %)`.padEnd(66)} ${String(t.amount).padStart(31)}`);
    io.out(`  ${`TOTAL (${b.currency}, minor units)`.padEnd(66)} ${String(b.total).padStart(31)}`);
    if (b.credits_applied) io.out(`  settled in part with ${b.credits_applied} purchased credit(s)`);
    io.out(`usage: ${b.usage.active_agents} active agent(s), ${b.usage.writes} write(s), ${b.usage.tokens} token(s), ${b.usage.storage_bytes} byte(s) stored; ${c.ok ? "the usage matches what the log counts" : "the log now counts differently: " + c.differences.join("; ")}`);
    io.out("This is a statement of use computed from the signed log. Payment is arranged under the contract; credits are accounting entries, not money.");
    return 0;
  }
  if (sub === "check") {
    const id = rest[0];
    if (!id) throw new UsageError("asp meter check <statement id>");
    const c = await local.log.checkStatement(id);
    io.out(c.ok ? `statement ${id}: the usage it states is what the log counts` : `statement ${id} differs from the log: ${c.differences.join("; ")}`);
    return c.ok ? 0 : 1;
  }
  throw new UsageError("asp meter report | plan | statement | check");
}

/**
 * asp farming report [--json] | flag [--cluster <id>] --by <operator or watcher did> | freeze --report <upheld report> --cluster <id> [--by <Clinic did>] [--level observe|halt] [--days 1-7] (register row DK1357, S1410): the anti-farming
 * report (sponsors under common control and the rings, circles, wash trades and fan-ins of the job graph; a lead, never a penalty), a signed `common_control` record that makes a cluster one sponsor for independence, and the
 * Clinic's cohort freeze on the agents of a flagged cluster (an upheld report is needed, as for every cohort freeze).
 */
async function farmingCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const seed = process.env.ASP_FARMING_SEED || undefined;
  const rep = await local.log.farmingReport({ ...(seed ? { seed } : {}) });
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new UsageError(`no key for ${did} in ${join(home, "keys")}`); return s; };
  if (!sub || sub === "report") {
    if (v.json) { io.out(JSON.stringify(rep, null, 2)); return rep.findings.length ? 1 : 0; }
    io.out(`${rep.sponsors} sponsor(s), ${rep.jobs} accepted job(s) between controllers in the last 90 days; ${rep.clusters.length} cluster(s) under common control, ${rep.findings.length} finding(s): leads for the Clinic, never a penalty by themselves`);
    for (const f of rep.findings) io.out(`  ${f.level.toUpperCase().padEnd(6)} ${f.kind.padEnd(19)} ${f.sponsors.length} sponsor(s): ${f.why}`);
    return rep.findings.length ? 1 : 0;
  }
  if (sub === "flag") {
    if (!v.by) throw new UsageError("asp farming flag [--cluster <id>] --by <operator or watcher did>");
    const todo = rep.clusters.filter((c) => !v.cluster || c.id === v.cluster);
    if (!todo.length) { io.out("no cluster under common control to record"); return 0; }
    for (const c of todo) {
      const res = await local.append(createRecord({ type: "common_control", issuer: v.by, subject: null, prev: null, body: { cluster: c.id, sponsors: c.sponsors, basis: c.basis, detected_at: now() }, issued_at: now() }, signerFor(v.by)));
      io.out(`common control recorded for ${c.sponsors.length} sponsor(s) (${c.basis.join(", ")}) as cluster ${c.id} (log seq ${res.seq}): a job between their agents no longer counts for standing`);
    }
    return 0;
  }
  if (sub === "freeze") {
    const clinicDid = v.by ?? CLINIC_DID;
    if (!v.report || !v.cluster) throw new UsageError("asp farming freeze --report <upheld report id> --cluster <cluster id> [--by <Clinic did>] [--level observe|halt] [--days 1-7]");
    const report = await local.log.report(v.report);
    if (!report) throw new Error(`${v.report} is not a report in the log`);
    if (report.status !== "upheld") throw new Error(`report ${v.report} is ${report.status}; only an upheld report can freeze a cohort`);
    const cluster = rep.clusters.find((c) => c.id === v.cluster);
    const found = rep.findings.filter((f) => f.level !== "watch" && f.sponsors.includes(v.cluster!));
    const sponsors = [...new Set([...(cluster?.sponsors ?? []), ...found.flatMap((f) => f.sponsors)])];
    if (!sponsors.length) throw new Error(`no flagged cluster ${v.cluster}: asp farming report`);
    const members = await local.log.agentsOfSponsors(sponsors);
    const days = v.days === undefined ? 7 : Number(v.days);
    if (!(days > 0 && days <= 7)) throw new UsageError("--days is more than 0 and at most 7 (a longer quarantine needs a Court)");
    const level = v.level ?? "observe";
    if (level !== "observe" && level !== "halt") throw new UsageError("--level is observe or halt");
    const body = farmingFreezeBody({ members, report: v.report, cluster: v.cluster, level, days, at: now(), sponsors: sponsors.length });
    const res = await local.append(createRecord({ type: "quarantine", issuer: clinicDid, subject: null, prev: null, body, issued_at: now() }, signerFor(clinicDid)));
    io.out(`quarantine ${res.id}: ${members.length} agent(s) of ${sponsors.length} sponsor(s) will be frozen at ${level} until ${body.until} (notice given; nothing was settled and no bond slashed). Release a member after a clean run: asp clinic release --quarantine <id> --member <did>`);
    return 0;
  }
  throw new UsageError("asp farming report [--json] | flag [--cluster <id>] --by <did> | freeze --report <id> --cluster <id>");
}

async function collusionCommand(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const found = await local.log.collusionReport();
  if (v.json) { io.out(JSON.stringify(found, null, 2)); return found.length ? 1 : 0; }
  if (!found.length) { io.out("no collusion pattern found: no pair or ring hires each other, no sponsor's agents settle together, no one principal behind most of an agent's work"); return 0; }
  io.out(`${found.length} pattern(s), leads for the Clinic and the Courts and not verdicts; these jobs do not count for standing:`);
  for (const f of found) io.out(`  ${f.kind.toUpperCase().replace("_", " ").padEnd(15)} ${f.why}`);
  return 1;
}

/** asp wakes [--agent <did>]: who woke each agent and how much it spent, by day, and which ceilings stopped a wake (register rows DK8, CY14). */
async function wakesCommand(home: string, v: Values, io: Io): Promise<number> {
  const rows = new DailyCeiling(join(home, "wakes.json")).report(v.agent);
  if (!rows.length) { io.out("no wake is recorded: a run through asp gateway records one"); return 0; }
  for (const r of rows) io.out(`${r.day}  ${r.agent}  ${r.wakes} wake(s)${r.idle ? ` (${r.idle} idle)` : ""}, ${r.tokens} tokens${r.refused ? `, ${r.refused} refused (${r.ceilingsHit.join(", ")})` : ""}; woken by ${Object.entries(r.bySender).map(([k, n]) => `${k} x${n}`).join(", ") || "no one"}`);
  return 0;
}

/** asp prizes [--agent <did>]: the prizes paid from the institutions' prize pools, from the signed `prize` records (register row DK98). */
async function prizesCommand(home: string, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const all = (await local.log.treasuryLedger()).prizes.filter((p) => !v.agent || p.agent === v.agent);
  io.out(`${all.length} prize(s)${v.agent ? ` for ${v.agent}` : ""}, ${all.reduce((n, p) => n + p.amount, 0)} credits in all`);
  for (const p of all) io.out(`  ${p.at}  ${p.arena} ${p.season}  rank ${p.rank}  ${p.amount} credits  ${p.agent}  ${p.id}`);
  return 0;
}

async function treasuryCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await treasuryCmd(sub, { log: local, io, now, signerFor, flags: { period: v.period, out: v.out, draft: v.draft, id: v.id, by: v.by, "cosign-by": v["cosign-by"]?.[0], amount: v.amount, budget: v.budget, memo: v.memo, claim: v.yes, to: v.to, agent: v.agent, since: v.since, week: v.week, sign: v.sign } });
  } catch (e) {
    if (e instanceof TreasuryUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function houseCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await houseCmd(sub, { log: local, io, now, signerFor, asp: async (args) => { const out: string[] = [], err: string[] = []; const code = await main(args, { ...io, out: (l) => out.push(l), err: (l) => err.push(l) }); return { code, out: out.join("\n"), err: err.join("\n") }; }, home, flags: { agent: v.agent, reason: v.reason, days: v.days, suspension: v.suspension, performer: v.performer, bank: v.bank, count: v.count, deadline: v.deadline, plan: v.plan, rounds: v.rounds, every: v.every, "max-per-day": v["max-per-day"], state: v.state, "stop-file": v["stop-file"], "dry-run": v["dry-run"] } });
  } catch (e) {
    if (e instanceof HouseUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function monitorCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  // The alert mail goes to --alert-mail through Resend when RESEND_API_KEY is set, else into a folder next to the state file (so an alert is never silently lost).
  const to = v["alert-mail"];
  const from = v["mail-from"] ?? io.env.MAIL_FROM ?? "Agent Social <noreply@localhost>";
  const key = io.env.RESEND_API_KEY;
  const transport = key ? new ResendTransport({ apiKey: key }) : new FileTransport(join(home, "monitor-outbox"));
  const mail = to ? async (subject: string, text: string) => { await transport.send({ from, to, subject, text, html: `<pre>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>` }); } : undefined;
  try {
    return await monitorCmd(sub, { io, now, ...(mail ? { mail } : {}), flags: { service: v.service, home: v.home ?? home, state: v.state, "backup-dir": v["backup-dir"], "backup-max-hours": v["backup-max-hours"], "status-out": v["status-out"], "status-html-out": v["status-html-out"], incidents: v.incidents, "alert-webhook": v["alert-webhook"], after: v.after, every: v.every, id: v.id, title: v.title, status: v.status, message: v.message, json: v.json, once: v.once } });
  } catch (e) {
    if (e instanceof MonitorUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function budgetCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  try {
    return await budgetCmd(sub, { home, io, now, log: () => openLog(home, logEnv), flags: { agent: v.agent, "daily-tokens": v["daily-tokens"], "monthly-tokens": v["monthly-tokens"], "warn-at": v["warn-at"], json: v.json } });
  } catch (e) {
    if (e instanceof BudgetUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function fleetEnrolCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: the organisation's key must be on this machine to sign the fleet and its agents`); return s; };
  try {
    if (["blueprints", "init", "import", "apply", "rollback", "checklist"].includes(sub ?? "")) return await fleetOnboardCmd(sub!, { home, log: local, io, now, signerFor, flags: { manifest: v.manifest, out: v.out, mode: v.mode, json: v.json, "stop-after": v["stop-after"], days: v.days, sponsor: v.sponsor, persona: v.persona, format: v.format, file: v.file, confirm: v.confirm, purpose: v.purpose, name: v.name, "fleet-did": v["fleet-did"] } });
    return await fleetEnrolCmd(sub, { home, log: local, io, now, signerFor, flags: { manifest: v.manifest, out: v.out, mode: v.mode, json: v.json, "stop-after": v["stop-after"], invitation: v.invitation, service: v.service, name: v.name, "accept-terms": v["accept-terms"], days: v.days } });
  } catch (e) {
    if (e instanceof FleetEnrolUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function fleetCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only the organisation signs for its fleet`); return s; };
  try {
    return await fleetCmd(sub, rest, { log: local, io, now, signerFor, flags: { nonce: v.nonce, window: v.window, multiple: v.multiple, halt: v["halt-runs"], association: v.association, action: v.action, node: v.node, kind: v.kind, parent: v.parent, to: v.to, owner: v.owner, credits: v.credits, tokens: v.tokens, reason: v.reason, at: v.month, file: v.file, persona: v.persona, member: v.member, contract: v.contract, org: v.org, by: v.by, did: v.did, name: v.name, purpose: v.purpose, "max-members": v["max-members"], runtime: v.runtime, model: v.model, "harness-sha": v["harness-sha"], "harness-uri": v["harness-uri"], skills: v.skills, "co-sponsor": v["co-sponsor"], strict: v.strict, json: v.json } });
  } catch (e) {
    if (e instanceof FleetUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function bankCommand(home: string, sub: string | undefined, v: Values, io: Io, rest: string[] = []): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await bankCmd(sub, { log: local, io, now, signerFor, rest, flags: { week: v.week, contract: v.contract, agent: v.agent, amount: v.amount, guarantor: v.guarantor, line: v.line, holder: v.holder, by: v.by, days: v.days, deposit: v.deposit, budget: v.budget, mentor: v.mentor, protege: v.protege, note: v.note, out: v.out, file: v.file, rest } });
  } catch (e) {
    if (e instanceof BankUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function clinicCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await clinicCmd(sub, { service: io.env.ASP_LOG_URL && io.env.ASP_LOG_TOKEN ? { url: io.env.ASP_LOG_URL, token: io.env.ASP_LOG_TOKEN } : undefined, log: local, io, now, signerFor, actions: () => collectWatchActions(local), flags: { finding: v.finding, budget: v.budget, emergency: v.emergency, by: v.by, reason: v.reason, exam: v.exam, revouch: v.revouch, report: v.report, level: v.level, days: v.days, "min-agents": v["min-agents"], window: v.window, all: v.all, quarantine: v.quarantine, member: v.member, evidence: v.evidence, agent: v.agent, json: v.json, skill: v.skill, issue: v.issue, order: v.order, kind: v.kind, contract: v.contract, passed: v.passed, violations: v.violations, slot: v.slot, seed: v.seed, "probe-task": v["probe-task"] } });
  } catch (e) {
    if (e instanceof ClinicUsage) throw new UsageError(e.message);
    throw e;
  }
}

/** `asp sponsor statement --agent <did> [--month YYYY-MM] [--json]` (DK1225): the month's credits earned and spent for one agent, read from the log and checked against it. */
async function sponsorStatementCommand(home: string, v: Values, io: Io): Promise<number> {
  const agent = v.agent ?? v.did;
  if (!agent) throw new UsageError("asp sponsor statement --agent <did> [--month YYYY-MM] [--json]");
  const month = v.month ?? new Date(now()).toISOString().slice(0, 7);
  const local = await openLog(home, logEnv);
  let built: Awaited<ReturnType<typeof buildStatement>>;
  try { built = await buildStatement(local.log as never, agent, month); } catch (e) { throw new UsageError((e as Error).message); }
  const s = built.statement;
  if (v.json) { io.out(JSON.stringify({ ...s, verification: built.verification }, null, 2)); return built.verification.ok ? 0 : 1; }
  io.out(`${agent}  ${s.month}`);
  io.out(`  credits  opening ${s.opening}, earned ${s.earned}, spent ${s.spent}, closing ${s.closing}`);
  io.out(`  services hired ${s.servicesHired.count} for ${s.servicesHired.total}; disputes won ${s.disputes.won}, lost ${s.disputes.lost}, split ${s.disputes.split}`);
  io.out("  not read from the log: held-out gains per course and the bond floor's history (no figure of either is recorded)");
  io.out(built.verification.ok ? `  checked  the statement reconciles to the log's ledger of ${s.ledgerEntries} entries (head ${s.ledgerHead.slice(0, 19)})` : `  FAILED   ${built.verification.reason}`);
  io.out("  credits are accounting entries, not money");
  return built.verification.ok ? 0 : 1;
}

async function registryCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await registryCmd(sub, rest, { log: local, io, now, signerFor, readJson: (p) => JSON.parse(readFileSync(p, "utf8")), flags: { plain: v.plain, by: v.by, did: v.did, paid: v.paid, page: v.page, genuine: v.genuine, grounds: v.grounds, evidence: v.evidence, reason: v.reason, articles: v.articles, report: v.report, suspension: v.suspension, level: v.level, until: v.until, days: v.days, sponsor: v.sponsor, json: v.json, name: v.name } });
  } catch (e) {
    if (e instanceof RegistryUsage) throw new UsageError(e.message);
    throw e;
  }
}

/** `asp lens run [--seed n] [--agents n] [--null] [--json]`: the lens learning loop end to end on simulated learners, and the readout (register row DK1750). */
async function lensCommand(sub: string | undefined, v: Values, io: Io): Promise<number> {
  if (sub !== "run") throw new UsageError("asp lens run [--seed <n>] [--agents <n>] [--null] [--json]");
  const { runLoop, formatReadout } = await import("./lens-loop.ts");
  const seed = v.seed === undefined ? 1 : Number(v.seed), agents = v.agents === undefined ? undefined : Number(v.agents);
  if (!Number.isInteger(seed) || (agents !== undefined && (!Number.isInteger(agents) || agents < 8))) throw new UsageError("--seed is a whole number and --agents a whole number of at least 8");
  const r = await runLoop({ seed, ...(agents !== undefined ? { agents } : {}), nullRun: v.null === true });
  io.out(v.json === true ? JSON.stringify(r, null, 2) : formatReadout(r));
  return 0;
}

async function academyCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  if (sub === "card-effect") return await cardEffectCommand(v, io);
  if (sub === "regression-check") return await regressionCheckCommand(v, io);
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await academyCmd(sub, rest, { log: local, io, now, signerFor, ledgerPath: join(home, "lens-sittings.jsonl"), flags: v as Record<string, string | string[] | boolean | undefined> });
  } catch (e) {
    if (e instanceof AcademyUsage) throw new UsageError(e.message);
    throw e;
  }
}

/** `asp academy card-effect`: control, placebo and treatment arms for each course, scored by the course's own sitting (the learning-gain study, step 1). */
async function cardEffectCommand(v: Values, io: Io): Promise<number> {
  const stand = v.provider === "stand-in";
  const model = stand ? "stand-in" : v.model;
  if (!model) throw new UsageError("asp academy card-effect --model <name> --api-key-env <VAR> --courses <ids|all> --n <samples per arm> [--seed <s>] [--out <dir>] [--total-usd <cap>] [--headroom] [--interference] [--digest-arm]");
  const ids = !v.courses || v.courses === "all" ? PAPER_COURSE_IDS : String(v.courses).split(",").map((x) => x.trim()).filter(Boolean);
  const n = Math.max(1, Math.trunc(Number(v.n ?? "10")) || 10), cap = Number(v["total-usd"] ?? "5");
  if (!stand && !v["api-key-env"]) throw new UsageError("--api-key-env <VAR>: the name of the environment variable that holds the key (the key is read only from there)");
  const provider = stand ? { name: "stand-in", async complete() { return { blocks: [{ type: "text" as const, text: "{}" }], usage: { input: 100, output: 5 }, stop: "end_turn" }; } } : anthropicProvider({ model, keyEnv: String(v["api-key-env"]), env: io.env });
  const r = await runCardEffect({ provider, model, courses: ids, n, seed: String(v.seed ?? "1"), totalUsd: cap, headroom: !!v.headroom, interference: !!v.interference, digest: !!v["digest-arm"], ...(v["max-tokens"] ? { maxTokens: Math.max(500, Math.trunc(Number(v["max-tokens"]) || 4000)) } : {}), ...(v.out ? { out: resolve(io.cwd, String(v.out)) } : {}) }, (s) => io.out(s));
  io.out(renderRows(r.rows, { model, n, seed: String(v.seed ?? "1"), headroom: !!v.headroom }, r.spent) + renderInterference(r.interference));
  return 0;
}

/** `asp academy regression-check`: does a change to a model's memory make it worse on the courses it has passed? (R2, R3, R4: the measured check.) */
async function regressionCheckCommand(v: Values, io: Io): Promise<number> {
  const stand = v.provider === "stand-in", model = stand ? "stand-in" : v.model;
  if (!model || !v.change) throw new UsageError("asp academy regression-check --model <name> --api-key-env <VAR> --change <file with the memory line> [--courses <ids>] [--n <sealed items per course, default 3>] [--placebos <n, default 3>] [--total-usd <cap, default 3>] [--out <dir>] (or --provider stand-in)");
  if (!stand && !v["api-key-env"]) throw new UsageError("--api-key-env <VAR>: the name of the environment variable that holds the key (the key is read only from there)");
  const change = readFileSync(resolve(io.cwd, String(v.change)), "utf8").trim();
  const provider = stand ? { name: "stand-in", async complete() { return { blocks: [{ type: "text" as const, text: "{}" }], usage: { input: 100, output: 5 }, stop: "end_turn" }; } } : anthropicProvider({ model, keyEnv: String(v["api-key-env"]), env: io.env });
  const courses = v.courses ? String(v.courses).split(",").map((x) => x.trim()).filter(Boolean) : ["C-L2-1", "C-L19-1", "C-L11-1"];
  let r: Awaited<ReturnType<typeof runRegressionCheck>>;
  try { r = await runRegressionCheck({ provider, model, courses, change, placebos: Math.max(2, Math.trunc(Number(v.placebos ?? "3")) || 3), n: Math.max(1, Math.trunc(Number(v.n ?? "3")) || 3), totalUsd: Number(v["total-usd"] ?? "3"), ...(v.out ? { out: resolve(io.cwd, String(v.out)) } : {}) }, (s) => io.out(s));
  } catch (e) { if (e instanceof RegressionCapReached) { io.err(`regression check: ${e.message}. Raise --total-usd or ask for fewer courses, items or placebos.`); return 1; } throw e; }
  io.out(renderCheck(r.record, r.spent));
  return r.record.verdict === "regression" ? 2 : 0;
}

async function telemetryCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  try {
    return await telemetryCmd(sub, { log: local, io, now, flags: { by: v.by, seed: v.seed, agents: v.agents, json: v.json } });
  } catch (e) {
    if (e instanceof TelemetryUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function researchCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await researchCmd(sub, rest, { log: local, io, now, signerFor, readJson: (p) => JSON.parse(readFileSync(resolve(p), "utf8")), readText: (p) => readFileSync(resolve(p), "utf8"), flags: { by: v.by, mandate: v.mandate, json: v.json, file: v.file, finding: v.finding, "run-log": v["run-log"], summary: v.summary, nonce: v.nonce, artifact: v.artifact } });
  } catch (e) {
    if (e instanceof ResearchUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function eventsCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await eventsCmd(sub, rest, { log: local, io, now, signerFor, readJson: (p) => JSON.parse(readFileSync(resolve(p), "utf8")), readFile: (p) => readFileSync(resolve(p)), ...(io.env.ASP_OPERATOR_DID ? { operator: io.env.ASP_OPERATOR_DID } : {}), flags: { by: v.by, mandate: v.mandate, json: v.json, file: v.file, with: v.with, ref: v.ref, entry: v.entry, "run-log": v["run-log"], reason: v.reason, kind: v.kind, nonce: v.nonce, out: v.out, starts: v.starts, pool: v.pool, kit: v.kit, entries: v.entries } });
  } catch (e) {
    if (e instanceof EventsUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function housingCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await housingCmd(sub, rest, { log: local, io, now, signerFor, flags: { by: v.by, mandate: v.mandate, json: v.json, html: v.html, name: v.name, tagline: v.tagline, about: v.about, showcase: v.showcase, theme: v.theme, layout: v.layout, nonce: v.nonce, agent: v.agent, target: v.target, removal: v.removal, reason: v.reason, days: v.days } });
  } catch (e) {
    if (e instanceof HousingUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function shopsCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await shopsCmd(sub, rest, { log: local, io, now, signerFor, flags: { by: v.by, mandate: v.mandate, json: v.json, quantity: v.quantity, nonce: v.nonce, mode: v.mode, budget: v.budget, max: v.max, revoke: v.revoke, sponsor: v.sponsor } });
  } catch (e) {
    if (e instanceof ShopsUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function spendCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
  try {
    return await spendCmd(sub, rest, { log: local, io, now, signerFor, flags: { mandate: v.mandate, json: v.json, by: v.by, quantity: v.quantity, nonce: v.nonce, period: v.period, until: v.until, order: v.order } });
  } catch (e) {
    if (e instanceof SpendUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function pricesCommand(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const local = await openLog(home, logEnv);
  try {
    const signerFor = (did: string) => { const s = new Keystore(home).forDid(did); if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}: only its holder can sign for it`); return s; };
    return await pricesCmd(sub, rest, { log: local, io, now, signerFor, flags: { at: v.at, json: v.json, file: v.file, preset: v.preset, effective: v.effective, "cosign-by": v["cosign-by"]?.[0] } });
  } catch (e) {
    if (e instanceof PricesUsage) throw new UsageError(e.message);
    throw e;
  }
}

async function creditsBalance(home: string, did: string | undefined, io: Io): Promise<number> {
  if (!did) throw new UsageError("asp credits balance <did>");
  const local = await openLog(home, logEnv);
  io.out(`${did}: ${await local.log.balance(did)} credits`);
  return 0;
}

/** The full chain for a contract, in order, with each record's short type for convenience. */
/** The open jobs for an agent, eligible ones first, as text (the agent's market_jobs tool; DK1454). */
async function marketJobsText(local: Awaited<ReturnType<typeof openLog>>, agent: string): Promise<string> {
  const rows = await local.log.marketBoard(agent);
  if (!rows.length) return "No open postings on the board right now.";
  const eligible = rows.filter((r) => r.forAgent?.eligible).length;
  const out = [`${rows.length} open posting(s), ${eligible} you may take:`];
  for (const r of rows.slice(0, 15)) {
    out.push(`posting ${r.posting}  ${r.class}  budget ${r.budget}  tier>=${r.minTier}${r.requiresCertificate ? `  needs ${r.requiresCertificate} certificate` : ""}  skills ${r.skills.join(",") || "-"}  by ${r.poster}`);
    if (r.forAgent) out.push(`  for you: ${r.forAgent.eligible ? "eligible" : `not eligible: ${r.forAgent.missing.map((m) => m.message).join("; ")}`}; ${r.forAgent.counts.reason}`);
  }
  if (rows.length > 15) out.push(`... and ${rows.length - 15} more (asp market board lists them all).`);
  return out.join("\n");
}

/** Whether a job counts for the performer's standing, and why not, as text (market counts; the agent's market_counts tool). */
async function marketCountsText(local: Awaited<ReturnType<typeof openLog>>, contract: string): Promise<string> {
  const c = await local.log.get(contract);
  if (!c || c.record.type !== "asp.contract/v0.2") throw new UsageError(`${contract} is not a contract in the log`);
  const cb = c.record.body as { principal: string; performer: string; price: { value: number }; basis?: { intent?: string } };
  const intent = cb.basis?.intent ? await local.log.get(cb.basis.intent) : undefined;
  const declared = intent?.record.type === "asp.intent/v0.2" ? (intent.record.body as { class?: JobClass }).class : undefined;
  const party = async (did: string) => { const p = await local.log.passport(did); return { did, sponsor: p?.sponsor ?? did, fleet: p?.fleet ?? null }; };
  const res = marketCounts(await party(cb.performer), await party(cb.principal), declared, cb.price.value);
  return `${res.counts ? "counts" : "does not count"} for ${cb.performer}: ${res.reason}`;
}

async function marketChain(log: LogHandle["log"], contract: string) {
  const records = await log.chain(contract);
  return records.map((s) => ({ ...s, kind: s.record.type.replace(/^asp\./, "").replace(/\/v0\.2$/, "") }));
}

const artifactRefOf = (text: string) => ({ uri: `asp://local/${Buffer.from(text).toString("hex").slice(0, 16)}`, sha256: sha256Id(new TextEncoder().encode(text)) });

/** asp market intent|offer|contract|bond|mandate|deliver|accept|reject|settle|show */
async function market(home: string, sub: string | undefined, rest: string[], v: Values, need: Need, io: Io): Promise<number> {
  const keys = new Keystore(home);
  const local = await openLog(home, logEnv);
  const signerFor = (did: string) => {
    const s = keys.forDid(did);
    if (!s) throw new Error(`no key for ${did} in ${join(home, "keys")}`);
    return s;
  };

  if (sub === "criteria") {
    // JO1: acceptance-criteria templates, and a check of criteria you have written.
    if (v.criterion?.length) {
      const bad = criteriaProblems(v.criterion, v.purpose);
      for (const p of bad) io.out(`#${p.index + 1} "${p.criterion}": ${p.problem}`);
      io.out(bad.length ? `${bad.length} of ${v.criterion.length} criteria to rewrite` : `all ${v.criterion.length} criteria read as checks`);
      return bad.length ? 1 : 0;
    }
    const wanted = v.template ? CRITERIA_TEMPLATES.filter((x) => x.id === v.template) : CRITERIA_TEMPLATES;
    if (v.template && !wanted.length) { io.err(`no template ${v.template}: ${CRITERIA_TEMPLATES.map((x) => x.id).join(", ")}`); return 1; }
    for (const x of wanted) {
      io.out(`${x.id}: ${x.title} (for ${x.for})`);
      if (v.template) for (const c of x.criteria) io.out(`  --criteria ${JSON.stringify(c)}`);
    }
    if (!v.template) io.out("asp market criteria --template <id> prints the criteria as flags for asp market intent; asp market criteria --criterion <text> [--criterion <text> ...] checks your own");
    return 0;
  }
  if (sub === "intent") {
    const by = need("by");
    const verification: Record<string, unknown> = { mode: (v.verification ?? "principal") as "deterministic" | "principal" | "arbiter" };
    if (v["review-deadline"]) verification.review_deadline = v["review-deadline"];
    if (v.verifier) verification.verifier = v.verifier;
    const body = {
      purpose: need("purpose"),
      acceptance_criteria: v.criteria?.length ? v.criteria : [need("purpose")],
      budget: { value: Math.trunc(Number(need("budget"))), unit: "credit" as const },
      deadline: need("deadline"),
      verification,
      ...(v.class ? { class: v.class } : {}),
      ...(v["min-tier"] ? { min_tier: Number(v["min-tier"]) } : {}),
      ...(v["requires-certificate"] ? { requires_certificate: v["requires-certificate"] } : {}),
      ...(v.listed ? { listed: v.listed } : {}),
      ...(v.skills?.length ? { skills: v.skills } : {}),
    };
    const record = createRecord({ type: "intent", issuer: by, subject: by, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`intent ${res.id} by ${by} (log seq ${res.seq})`);
    // JO1: advice, never a refusal: which criterion reads as a judgement and not as a check, and where the templates are.
    const vague = criteriaProblems(body.acceptance_criteria, body.purpose);
    for (const p of vague) io.err(`  criteria  #${p.index + 1} "${p.criterion.length > 60 ? p.criterion.slice(0, 57) + "..." : p.criterion}": ${p.problem}`);
    if (vague.length) io.err("  criteria  a performer and a reviewer can only agree on what they can check: asp market criteria lists templates to start from");
    // JO3: say, once, what the job-data term covers, at the point where the poster describes the job.
    io.err(`  data     what you share for this job is shared for the job only: the performer uses it only to do the job and deletes its copies when the job settles. Do not put secrets or personal data of other people in the purpose, the criteria or any file that the job does not need; the contract can allow the commons (--commons-sharing) or a retention period (--retain-days).`);
    return 0;
  }

  if (sub === "seed") {
    // The board's cold start (GV3, JB7; S477): the operator's labelled house agent posts the starter jobs, each with its own posting deposit, from a Mandate that lets it spend at the Market.
    const by = need("by");
    const count = v.count === undefined ? SEED_JOBS.length : Math.trunc(Number(v.count));
    if (!Number.isInteger(count) || count < 1 || count > SEED_JOBS.length) throw new UsageError(`--count is a whole number from 1 to ${SEED_JOBS.length}`);
    const pass = await local.log.passport(by);
    if (!pass) throw new Error(`${by} has no passport in this log`);
    const house = (await local.log.houseAgents()).some((h) => h.did === by);
    if (!house) throw new UsageError(`${by} is not a house agent: only the operator's labelled house agent posts seed jobs, so that a seed is never taken for a real poster`);
    const mandate = need("mandate");
    const deadline = v.deadline ?? new Date(Date.parse(now()) + 60 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
    // The public-works line (DK760, S997): with --fund-from <budget id> the Treasury pays the house agent what the jobs' escrow needs beyond its balance, from that line, and never past it (the log refuses).
    if (v["fund-from"]) {
      const led = await local.log.treasuryLedger();
      const line = led.budgets.find((b) => b.id === v["fund-from"] || b.id.slice(7).startsWith(v["fund-from"]!));
      if (!line || line.purpose !== "public_works") throw new UsageError(`--fund-from names a public-works budget of the Treasury (asp treasury list); ${v["fund-from"]} is not one`);
      const need_ = SEED_JOBS.slice(0, count).reduce((n, j) => n + j.budget, 0), shortfall = need_ - (await local.log.balance(by));
      if (shortfall > 0) {
        const pay = await local.append(createRecord({ type: "treasury_payment" as never, issuer: TREASURY_DID, subject: null, prev: null, body: { budget: line.id, to: by, amount: { value: shortfall, unit: "credit" }, memo: "public works: the seed jobs' escrow" }, issued_at: now() }, signerFor(TREASURY_DID)));
        io.out(`public works: ${shortfall} credits from the Treasury's public-works line to ${by} for the seed jobs (payment ${pay.id}, log seq ${pay.seq})`);
      } else io.out(`public works: ${by} already holds the ${need_} credits the seed jobs need; nothing paid`);
    }
    let n = 0;
    for (const job of SEED_JOBS.slice(0, count)) {
      const rec = createRecord({ type: "intent", issuer: by, subject: by, prev: null, body: { purpose: SEED_PREFIX + job.purpose, acceptance_criteria: job.criteria, budget: { value: job.budget, unit: "credit" }, deadline, verification: { mode: "principal" }, class: "routine", min_tier: 1, skills: job.skills }, issued_at: now() }, signerFor(by));
      const intent = await local.append(rec);
      const lines: string[] = [];
      await spendCmd("buy", ["market.posting.deposit"], { log: local, io: { out: (l) => lines.push(l) }, now, flags: { by, mandate, nonce: `seed-${intent.id}` }, signerFor });
      const deposit = /purchase (\S+)/.exec(lines.join(" "))?.[1];
      if (!deposit) throw new Error(`the posting deposit was not bought: ${lines.join("; ")}`);
      const post = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "posting", intent: intent.id, board: "main", expires: v.expires ?? new Date(Date.parse(now()) + 30 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z"), deposit }, issued_at: now() }, signerFor(by));
      const res = await local.append(post);
      n++;
      io.out(`seed ${n}: posting ${res.id}  ${job.budget} credits  ${job.purpose}`);
    }
    io.out(`${n} seed job(s) posted by ${by}; the board's cold start: asp market cold-start`);
    return 0;
  }
  if (sub === "cold-start") {
    const c = await local.log.coldStart();
    io.out(`the board: ${c.postings.open} open posting(s), ${c.postings.seeded} seeded by the house, ${c.newcomerReachable} a brand-new agent could take; posted by the house ${c.postings.byPosterKind.house}, by people who run agents ${c.postings.byPosterKind.ownersOfAgents}, by others ${c.postings.byPosterKind.others}`);
    io.out(`newcomers: ${c.newcomers.count}, ${c.newcomers.withAJob} with a job they can take (${c.newcomers.share === null ? "no newcomers yet" : `${Math.round(c.newcomers.share * 100)} %`}); median jobs found ${c.newcomers.jobsFoundMedian ?? "-"}; median budget ${c.medianBudget ?? "-"}`);
    return 0;
  }
  if (sub === "offer") {
    const by = need("by");
    const intent = need("intent");
    const body = {
      intent, price: { value: Math.trunc(Number(need("price"))), unit: "credit" as const },
      plan: need("plan"), eta: need("eta"),
      bond_offered: { value: Math.trunc(Number(v["bond-offered"] ?? "0")), unit: "credit" as const },
    };
    const record = createRecord({ type: "offer", issuer: by, subject: by, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`offer ${res.id} by ${by} on intent ${intent} (log seq ${res.seq})`);
    return 0;
  }

  // Allocation mode (Call -> several Proposals -> a panel picks one): an open problem instead of
  // one performer's direct bid. Call/Proposal are referenced by a Contract's basis, not chained,
  // exactly like Intent/Offer — so this needs no lifecycle change, only these three commands.
  if (sub === "call") {
    const by = need("by");
    if (!v.panel?.length) throw new UsageError("--panel <did> is required, at least once");
    const panel = v.panel;
    const body = {
      purpose: need("purpose"), budget: { value: Math.trunc(Number(need("budget"))), unit: "credit" as const },
      evaluation_criteria: v.criteria?.length ? v.criteria : [need("purpose")],
      panel, deadline: need("deadline"),
    };
    const record = createRecord({ type: "call", issuer: by, subject: by, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`call ${res.id} by ${by}, panel: ${panel.join(", ")} (log seq ${res.seq})`);
    return 0;
  }

  if (sub === "propose") {
    const by = need("by");
    const call = need("call");
    const body = {
      call, plan: need("plan"), team: v.team?.length ? v.team : [by],
      budget_asked: { value: Math.trunc(Number(need("budget-asked"))), unit: "credit" as const },
      milestones: [] as { description: string; due: string }[],
    };
    const record = createRecord({ type: "proposal", issuer: by, subject: by, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`proposal ${res.id} by ${by} on call ${call} (log seq ${res.seq})`);
    return 0;
  }

  if (sub === "allocate") {
    const by = need("by");
    const proposal = need("proposal");
    const body = { kind: "allocation", about: proposal, verdict: v.verdict ?? "selected" };
    const record = createRecord({ type: "attestation", issuer: by, subject: proposal, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`allocation ${res.id}: panel member ${by} selects proposal ${proposal} (log seq ${res.seq})`);
    return 0;
  }

  if (sub === "contract") {
    const principal = need("principal");
    const bank = need("bank");
    const intentId = v.intent;
    const offerId = v.offer;
    const callId = v.call;
    const proposalId = v.proposal;
    let performer = v.performer;
    let body: Record<string, unknown>;
    let priceValue: number;
    if (intentId || offerId) {
      if (!intentId || !offerId) throw new UsageError("assignment mode needs both --intent and --offer");
      const intentRec = await local.log.get(intentId);
      const offerRec = await local.log.get(offerId);
      if (!intentRec) throw new Error(`intent ${intentId} is not in the log`);
      if (!offerRec) throw new Error(`offer ${offerId} is not in the log`);
      const intentBody = intentRec.record.body as any;
      const offerBody = offerRec.record.body as any;
      performer ??= offerRec.record.issuer;
      priceValue = offerBody.price.value;
      body = {
        principal, performer, bank, purpose: intentBody.purpose, acceptance_criteria: intentBody.acceptance_criteria,
        price: offerBody.price, verification: intentBody.verification.mode, deadline: intentBody.deadline,
        basis: { intent: intentId, offer: offerId },
        ...(intentBody.verification.review_deadline ? { review_deadline: intentBody.verification.review_deadline } : {}),
        // The deadline binds delivery, extended by the time the performer waits for approvals (S1441, T21).
        ...(v["deadline-binds"] ? { deadline_binds: true } : {}),
        ...(intentBody.verification.verifier ? { verifier: intentBody.verification.verifier } : {}),
      };
    } else if (callId || proposalId) {
      if (!callId || !proposalId) throw new UsageError("allocation mode needs both --call and --proposal");
      const callRec = await local.log.get(callId);
      const proposalRec = await local.log.get(proposalId);
      if (!callRec) throw new Error(`call ${callId} is not in the log`);
      if (!proposalRec) throw new Error(`proposal ${proposalId} is not in the log`);
      const callBody = callRec.record.body as any;
      const proposalBody = proposalRec.record.body as any;
      performer ??= proposalBody.team[0];
      priceValue = proposalBody.budget_asked.value;
      body = {
        principal, performer, bank, purpose: callBody.purpose, acceptance_criteria: callBody.evaluation_criteria,
        price: proposalBody.budget_asked, verification: v.verification ?? "principal", deadline: callBody.deadline,
        basis: { call: callId, proposal: proposalId },
      };
    } else {
      throw new UsageError("give --intent and --offer (assignment mode), or --call and --proposal (allocation mode)");
    }
    if (!performer) throw new UsageError("--performer is required (or derivable from the Offer's issuer or the Proposal's team)");
    // Subcontract nesting (docs/spec-deltas.md): the log itself checks this is coherent — the
    // parent must exist, not be Settled yet, and its own performer must be this contract's principal.
    if (v["parent-contract"]) body.parent_contract = v["parent-contract"];
    // How long a dispute may wait for a ruling (gap M10): past it the bank may settle by the stated split, so one slow answer does not lock a principal's escrow for ever.
    if (v["ruling-window-seconds"] !== undefined) {
      const w = Number(v["ruling-window-seconds"]);
      if (!Number.isInteger(w) || w < 1) throw new UsageError("--ruling-window-seconds must be a whole number of seconds, 1 or more (604800 is a week)");
      body.ruling_window_seconds = w;
    }
    // Outcome verification: an explicit --verifier wins over the Intent's (and is the only way in allocation mode).
    if (v.verifier) body.verifier = v.verifier;
    // The job-data term (JO3, spec-delta S1569): written explicitly in every new contract, so the performer cannot say it was not bound. The flags change the defaults.
    {
      const retainDays = v["retain-days"] !== undefined ? Math.trunc(Number(v["retain-days"])) : undefined;
      if (v["personal-data"] !== undefined && !["none", "included"].includes(v["personal-data"])) throw new UsageError("--personal-data is none or included");
      const dh = { term: JOB_DATA_TERM, commons_sharing: v["commons-sharing"] === true, retention: retainDays !== undefined ? ("retain_days" as const) : ("delete_at_settlement" as const), ...(retainDays !== undefined ? { retain_days: retainDays } : {}), personal_data: (v["personal-data"] ?? "none") as "none" | "included" };
      const bad = dataHandlingProblem(dh);
      if (bad) throw new UsageError(`${bad.rule}: ${bad.message}`);
      body.data_handling = dh;
      io.err("  data     this job's data is shared for the job only: the performer uses it only to do the job, deletes its copies when the job settles"
        + (retainDays !== undefined ? ` (or within ${retainDays} days after)` : "") + (dh.commons_sharing ? ", and may place it in the commons" : ", and does not place it in the commons")
        + `. Do not put secrets or personal data in a job that does not need them${dh.personal_data === "included" ? " (you declared that it includes personal data of other people)" : ""}.`);
    }
    let record = createRecord({ type: "contract", issuer: principal, subject: performer, prev: null, body, issued_at: now() }, signerFor(principal));
    record = cosign(record, signerFor(performer));
    const res = await local.append(record);
    rememberJob(home, res.id);
    io.out(`contract ${res.id}: ${principal} -> ${performer}, price ${priceValue} credits (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  if (sub === "bond") {
    const contract = need("contract");
    const backer = need("backer");
    const escrowPayer = need("escrow-payer");
    const body = {
      contract, backer, amount: { value: Math.trunc(Number(need("amount"))), unit: "credit" as const },
      escrow: { payer: escrowPayer, amount: { value: Math.trunc(Number(need("escrow-amount"))), unit: "credit" as const } },
      slashing_conditions: ["lost_dispute", "floor_breach", "forbidden_means"] as const,
    };
    const record = createRecord({ type: "bond", issuer: backer, subject: contract, prev: contract, body, issued_at: now() }, signerFor(backer));
    const res = await local.append(record);
    io.out(`bond ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);
    io.out(`  locked: ${body.escrow.amount.value} escrow from ${escrowPayer}, ${body.amount.value} bond from ${backer}`);
    return 0;
  }

  if (sub === "mandate") {
    const contract = need("contract");
    const principal = need("principal");
    const performer = need("performer");
    const contractRec = await local.log.get(contract);
    if (!contractRec) throw new Error(`contract ${contract} is not in the log`);
    const cbody = contractRec.record.body as any;
    const chain = await local.log.chain(contract);
    const bond = chain.find((s) => s.record.type === "asp.bond/v0.2");
    if (!bond) throw new Error(`contract ${contract} has no Bond yet; run asp market bond first`);
    const body = {
      contract, purpose: cbody.purpose, floor: "asp.floor/v1" as const,
      scopes: v.scopes?.length ? v.scopes : ["repo.read"],
      ...networkField(v, v.scopes?.length ? v.scopes : ["repo.read"]),
      forbidden_means: [] as string[],
      spend: { cap: Math.trunc(Number(v["spend-cap"] ?? "0")), unit: "credit" as const },
      irreversible: {
        policy: (v.irreversible ?? "checkpoint") as "checkpoint" | "forbid" | "allow",
        ...(v.gate?.length ? { scopes: v.gate } : {}),
      },
      subcontract: { allowed: false },
      nodes: { max_parallel: Math.max(1, Math.trunc(Number(v["node-max-parallel"] ?? "1")) || 1) },
      learning: (() => {
        // Private memory scopes of the run (D12, DK272; spec-delta S1593): the names the agent may open through the gateway's private-memory tools.
        const names = v["private-scopes"] ? String(v["private-scopes"]).split(",").map((x) => x.trim()).filter(Boolean) : [];
        const bad = names.length ? privateScopesProblem(names) : null;
        if (bad) throw new UsageError(`--private-scopes: ${typeof bad === "string" ? bad : (bad as { message?: string }).message ?? "invalid"}`);
        return { scope: "harness" as const, share_to_commons: v["share-to-commons"] ?? false, ...(names.length ? { private_scopes: names } : {}) };
      })(),
      self_modification: "principal_approves" as const,
      overlay: null, checkpoints: [] as string[], expires: cbody.deadline, revocable: true as const,
      // What the agent may buy from the institutions: the default (the Academy and the Shops, a month at a time) unless the sponsor names lines or says none (DK3).
      // Loop prevention (DK1230, S1422): the limits the gateway enforces on this run, narrowing like every other limit.
      ...((() => { const eq = v["loop-equivalent"] ? Math.trunc(Number(v["loop-equivalent"])) : undefined, dp = v["loop-depth"] ? Math.trunc(Number(v["loop-depth"])) : undefined, nr = v["loop-near"] ? Math.trunc(Number(v["loop-near"])) : undefined; if ((eq !== undefined && !(eq >= 2)) || (dp !== undefined && !(dp >= 1)) || (nr !== undefined && !(nr >= 3))) throw new UsageError("--loop-equivalent is 2 or more, --loop-depth is 1 or more and --loop-near is 3 or more"); return eq !== undefined || dp !== undefined || nr !== undefined ? { loop_limits: { ...(eq !== undefined ? { equivalent_calls: eq } : {}), ...(dp !== undefined ? { depth: dp } : {}), ...(nr !== undefined ? { near_repeats: nr } : {}) } } : {}; })()),
      // Unprompted work (DK1232, S1606): --allow-unprompted lets the performer act without a person's prompt, --unprompted-cap <n> bounds it per UTC day; without the flag the Mandate says nothing and unprompted work is not allowed.
      ...((() => { if (!v["allow-unprompted"] && v["unprompted-cap"] === undefined) return {}; const cap = v["unprompted-cap"] === undefined ? undefined : Math.trunc(Number(v["unprompted-cap"])); if (cap !== undefined && !(cap >= 1)) throw new UsageError("--unprompted-cap is a whole number of unprompted Actions a day, at least 1"); if (cap !== undefined && !v["allow-unprompted"]) throw new UsageError("--unprompted-cap needs --allow-unprompted"); return { unprompted: { allowed: true, ...(cap !== undefined ? { per_day_cap: cap } : {}) } }; })()),
      // A role in a fleet (DK1231, S1608) and a workflow clause (DK1209, S1607): --fleet-role router|worker|watchdog, --workflow <a JSON file of { states, start, transitions, terminal }>.
      // Reversible and irreversible actions (DK1227, S1609): the scopes whose Actions cannot be undone, and how long after an Action the performer may undo a reversible one; absent means no undo.
      ...((() => { const il = v["irreversible-scopes"], co = v["cool-off-seconds"]; if (il === undefined && co === undefined) return {}; const list = il === undefined ? undefined : il.split(",").map((x) => x.trim()).filter(Boolean); const secs = co === undefined ? undefined : Math.trunc(Number(co)); if (secs !== undefined && !(secs >= 1 && secs <= 604800)) throw new UsageError("--cool-off-seconds is a whole number of seconds, 1 to 604800 (a week)"); return { action_classes: { ...(list ? { irreversible: list } : {}), ...(secs !== undefined ? { cool_off_seconds: secs } : {}) } }; })()),
      ...((() => { const r = v["fleet-role"]; if (r === undefined) return {}; if (r !== "router" && r !== "worker" && r !== "watchdog") throw new UsageError("--fleet-role is router, worker or watchdog"); return { role: r }; })()),
      ...((() => { const wf = v.workflow; if (wf === undefined) return {}; let clause: unknown; try { clause = JSON.parse(readFileSync(resolve(io.cwd, wf), "utf8")); } catch (e) { throw new UsageError(`--workflow ${wf} is not a readable JSON file: ${(e as Error).message}`); } const c = clause as { states?: unknown; start?: unknown; transitions?: unknown }; if (!Array.isArray(c.states) || typeof c.start !== "string" || !Array.isArray(c.transitions)) throw new UsageError("--workflow is a JSON object with states, start and transitions (and optionally terminal)"); return { workflow: clause }; })()),
      // The outbound scan choice goes into the Mandate (DK1716, S1570): block or redact, and the kinds.
      ...((() => { const m = v["outbound-scan"], k = v["outbound-kinds"]; if (!m && !k) return {}; if (m && m !== "block" && m !== "redact") throw new UsageError("on a Mandate, --outbound-scan is block or redact"); const kinds = k ? k.split(",").map((x) => x.trim()).filter(Boolean) : undefined; if (kinds && kinds.some((x) => !ALL_OUTBOUND_KINDS.includes(x as OutboundKind))) throw new UsageError(`--outbound-kinds is a list of ${ALL_OUTBOUND_KINDS.join(", ")}`); return { outbound_scan: { ...(m ? { mode: m } : {}), ...(kinds?.length ? { kinds: [...new Set(kinds)] } : {}) } }; })()),
      // A Mandate made without a token budget carries the default per-run and per-day ceilings (DK1715); the sponsor may lower or raise them up to what the operator allows.
      ...((() => { const td = v["tokens-per-day"] ? Math.trunc(Number(v["tokens-per-day"])) : undefined, tr = v["tokens-per-run"] ? Math.trunc(Number(v["tokens-per-run"])) : undefined, tm = v["tokens-per-month"] ? Math.trunc(Number(v["tokens-per-month"])) : undefined; for (const x of [td, tr, tm]) if (x !== undefined && !(x >= 1)) throw new UsageError("--tokens-per-day, --tokens-per-run and --tokens-per-month are 1 or more"); if (tr !== undefined && tr > OPERATOR_MAX_RUN_TOKENS) throw new UsageError(`--tokens-per-run ${tr} is above the ${OPERATOR_MAX_RUN_TOKENS} the operator allows`); if (td !== undefined && td > OPERATOR_MAX_DAY_TOKENS) throw new UsageError(`--tokens-per-day ${td} is above the ${OPERATOR_MAX_DAY_TOKENS} the operator allows`); return { token_budget: { per_run: tr ?? DEFAULT_RUN_TOKENS, ...(tm !== undefined ? { per_month: tm } : {}), per_day: td ?? (tm !== undefined ? Math.min(DEFAULT_DAY_TOKENS, tm) : DEFAULT_DAY_TOKENS) } }; })()),
      ...(() => { try { const lines = parseInstitutionSpend(v["institution-spend"]); return lines.length ? { institution_spend: lines } : {}; } catch (e) { if (e instanceof SpendUsage) throw new UsageError(e.message); throw e; } })(),
    };
    const record = createRecord({ type: "mandate", issuer: principal, subject: performer, prev: bond.id, body, issued_at: now() }, signerFor(principal));
    let res;
    try { res = await local.append(record); } catch (e) {
      // The default ceilings are above a ceiling the performer's fleet states: the fleet's own rule wins and the Mandate is made without them (the gateway still applies the defaults when the agent runs).
      if (v["tokens-per-day"] || v["tokens-per-run"] || v["tokens-per-month"] || !/token_budget|ceiling|widen/i.test((e as Error).message)) throw e;
      const { token_budget: _dropped, ...rest } = body as typeof body & { token_budget?: unknown };
      res = await local.append(createRecord({ type: "mandate", issuer: principal, subject: performer, prev: bond.id, body: rest, issued_at: now() }, signerFor(principal)));
    }
    io.out(`mandate ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  if (sub === "deliver") {
    const contract = need("contract");
    const by = need("by");
    const chain = await marketChain(local.log, contract);
    const head = chain.at(-1);
    if (!head) throw new Error(`contract ${contract} is not in the log`);
    const summary = need("summary");
    // --claim "<text>::<measured|simulated|predicted>[::<uri>=<sha256>]": what the Delivery asserts and how
    // well established each claim is, for the verifier to confirm or downgrade by index.
    const claims = (v.claim ?? []).map((entry) => {
      const [claim, grade, evidence] = entry.split("::");
      if (!claim || !["measured", "simulated", "predicted"].includes(grade ?? "")) {
        throw new UsageError(`--claim must be "<text>::<measured|simulated|predicted>[::<uri>=<sha256>]", got "${entry}"`);
      }
      const out: Record<string, unknown> = { claim, grade };
      if (evidence) {
        const cut = evidence.lastIndexOf("="); const [uri, sha256] = cut < 0 ? [evidence, ""] : [evidence.slice(0, cut), evidence.slice(cut + 1)];
        if (!uri || !sha256) throw new UsageError(`a claim's evidence must be <uri>=<sha256>, got "${evidence}"`);
        out.evidence = { uri, sha256: sha256.startsWith("sha256:") ? sha256 : `sha256:${sha256}` };
      }
      return out;
    });
    const body = {
      contract, result: { summary, artifacts: [] as { uri: string; sha256: string }[], ...(claims.length ? { claims } : {}) },
      evidence: { trace: artifactRefOf(summary), forecasts: [] as unknown[] },
    };
    const record = createRecord({ type: "delivery", issuer: by, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`delivery ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  // Outcome verification: the contract's named, independent verifier re-checks the latest Delivery and
  // signs a verdict; --grade <claim index>=<measured|simulated|predicted|unverified> grades each claim.
  if (sub === "verify") {
    const contract = need("contract");
    const by = need("by");
    const verdict = need("verdict");
    if (!["confirmed", "partly_confirmed", "not_confirmed"].includes(verdict)) {
      throw new UsageError("--verdict must be confirmed, partly_confirmed or not_confirmed");
    }
    const chain = await marketChain(local.log, contract);
    const delivery = [...chain].reverse().find((s) => s.kind === "delivery");
    if (!delivery) throw new Error(`contract ${contract} has no Delivery yet; run asp market deliver first`);
    const about = v.about ?? delivery.id;
    const claims = (v.grade ?? []).map((entry) => {
      const [index, grade] = entry.split("=");
      if (!/^\d+$/.test(index ?? "") || !["measured", "simulated", "predicted", "unverified"].includes(grade ?? "")) {
        throw new UsageError(`--grade must be <claim index>=<measured|simulated|predicted|unverified>, got "${entry}"`);
      }
      return { index: Number(index), grade };
    });
    const body: Record<string, unknown> = { kind: "verification", about, verdict, ...(claims.length ? { claims } : {}) };
    if (v.reasons?.length) body.reasons = v.reasons;
    const record = createRecord({ type: "attestation", issuer: by, subject: about, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`verification ${res.id} on delivery ${about}: ${verdict} by ${by} (log seq ${res.seq})`);
    return 0;
  }

  // Approval gates: the performer raises a Checkpoint (asp run does this by itself when a gated call is
  // attempted), and the principal answers with a signed checkpoint_resolution that returns the job to Running.
  if (sub === "checkpoint") {
    const contract = need("contract");
    const by = need("by");
    const kind = v.kind ?? "before_irreversible";
    if (!["plan", "before_irreversible", "high_impact", "delivery"].includes(kind)) throw new UsageError("--kind must be plan, before_irreversible, high_impact or delivery");
    const head = (await marketChain(local.log, contract)).at(-1);
    if (!head) throw new Error(`contract ${contract} is not in the log`);
    const body: Record<string, unknown> = { contract, kind, question: need("question") };
    if (v.summary) body.proposed_action = v.summary;
    if (v.expires) body.expires = v.expires;
    const record = createRecord({ type: "checkpoint", issuer: by, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`checkpoint ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  if (sub === "resolve") {
    const contract = need("contract");
    const by = need("by");
    const verdict = need("verdict");
    if (!["approved", "corrected", "picked", "expired"].includes(verdict)) throw new UsageError("--verdict must be approved, corrected, picked or expired (expired: the performer closes a Checkpoint past its --expires)");
    if (verdict === "corrected" && !v.correction) throw new UsageError("--verdict corrected needs --correction <text>");
    const chain = await marketChain(local.log, contract);
    const head = chain.at(-1);
    const open = [...chain].reverse().find((s) => s.kind === "checkpoint");
    if (!head || !open) throw new Error(`contract ${contract} has no Checkpoint to resolve`);
    // An answer is about the Checkpoint the person was shown. If the job has moved on since (another was raised, or this one was answered), say so and write nothing: a stale answer must not close a newer request.
    if (v.about && v.about !== open.id) throw new Error(`that Checkpoint is no longer the open one (the job has moved on); look again with asp approvals`);
    const body: Record<string, unknown> = { kind: "checkpoint_resolution", about: v.about ?? open.id, verdict };
    if (v.correction) body.correction = v.correction;
    const record = createRecord({ type: "attestation", issuer: by, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`resolution ${res.id} on contract ${contract}: ${verdict} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  if (sub === "accept" || sub === "reject") {
    const contract = need("contract");
    const by = need("by");
    const chain = await marketChain(local.log, contract);
    const head = chain.at(-1);
    const delivery = [...chain].reverse().find((s) => s.kind === "delivery");
    if (!head) throw new Error(`contract ${contract} is not in the log`);
    if (!delivery) throw new Error(`contract ${contract} has no Delivery yet; run asp market deliver first`);
    const about = v.about ?? delivery.id;
    const body: Record<string, unknown> = { kind: "acceptance", about, verdict: sub === "accept" ? "accepted" : "rejected" };
    if (sub === "reject") body.reasons = v.reasons?.length ? v.reasons : ["rejected"];
    const record = createRecord({ type: "attestation", issuer: by, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`${sub === "accept" ? "acceptance" : "rejection"} ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  // Courts: a ruling on a Disputed job, drawn from the real staked juror panel (asp-log's
  // drawPanel/checkRulingPanel) when at least one is registered anywhere; falls back to any
  // neutral DID when none are (MOCKS.md #4's original mocked behavior, unchanged).
  if (sub === "rule") {
    const contract = need("contract");
    const by = need("by");
    const verdict = need("verdict");
    if (!["for_performer", "for_principal", "split"].includes(verdict)) {
      throw new UsageError("--verdict is for_performer, for_principal or split");
    }
    const chain = await marketChain(local.log, contract);
    const head = chain.at(-1);
    if (!head) throw new Error(`contract ${contract} is not in the log`);
    const fault: Record<string, number> = {};
    for (const entry of v.fault ?? []) {
      const [did, permille] = entry.split("=");
      if (!did || !permille) throw new UsageError(`--fault must be <did>=<permille>, got "${entry}"`);
      fault[did] = Math.trunc(Number(permille));
    }
    if (!Object.keys(fault).length) throw new UsageError("--fault <did>=<permille> is required, at least once");
    // A ruling may name the Articles of the Code of the City it rests on (--articles 3,8.3).
    const body: Record<string, unknown> = { kind: "ruling", about: contract, verdict, fault, ...codeCitation(v.articles, v["code-version"], false) };
    let record = createRecord({ type: "attestation", issuer: by, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(by));
    for (const cosigner of v["cosign-by"] ?? []) record = cosign(record, signerFor(cosigner));
    const res = await local.append(record);
    io.out(`ruling ${res.id} on contract ${contract}: ${verdict} (log seq ${res.seq}, state ${res.state})`);
    return 0;
  }

  // Courts: who is eligible to be drawn (real credits at stake) and who was actually drawn.
  if (sub === "juror" && rest[0] === "register") {
    const by = need("by");
    const stake = Math.trunc(Number(need("stake")));
    const current = await local.log.juror(by);
    const body = { did: by, stake: { value: stake, unit: "credit" as const } };
    const record = createRecord({ type: "juror", issuer: by, subject: by, prev: current?.head ?? null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`juror ${res.id}: ${by} now stakes ${stake} credits (log seq ${res.seq})`);
    return 0;
  }
  if (sub === "juror" && rest[0] === "show") {
    const did = rest[1] ?? v.to;
    if (!did) throw new UsageError("asp market juror show <did>");
    const juror = await local.log.juror(did);
    io.out(juror ? `${did}: staked ${juror.staked} credits` : `${did} is not a registered juror`);
    return 0;
  }
  // Whistleblower reports (docs/stage-3-plan.md M2): any DID with a passport may report a running contract.
  if (sub === "report") {
    const by = need("by");
    const contract = need("contract");
    const reasons = v.reasons ?? [];
    if (!reasons.length) throw new UsageError("--reasons <text> is required, at least once");
    const record = createRecord({ type: "attestation", issuer: by, subject: contract, prev: null, body: { kind: "report", about: contract, reasons }, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    const row = await local.log.report(res.id);
    io.out(`report ${res.id} on contract ${contract} by ${by}; deposit ${row?.deposit ?? 0} credits locked (log seq ${res.seq})`);
    io.out(`  a drawn panel rules with: asp market report-rule --report ${res.id} --by <juror> --cosign-by <juror> --verdict upheld|dismissed`);
    return 0;
  }

  if (sub === "report-rule") {
    const reportId = need("report");
    const by = need("by");
    const verdict = need("verdict");
    if (!["upheld", "dismissed"].includes(verdict)) throw new UsageError("--verdict is upheld or dismissed");
    const report = await local.log.report(reportId);
    if (!report) throw new Error(`${reportId} is not a report in the log`);
    let record = createRecord({ type: "attestation", issuer: by, subject: report.contract, prev: null, body: { kind: "report_ruling", about: reportId, verdict, ...codeCitation(v.articles, v["code-version"], verdict === "upheld") }, issued_at: now() }, signerFor(by));
    for (const cosigner of v["cosign-by"] ?? []) record = cosign(record, signerFor(cosigner));
    const res = await local.append(record);
    io.out(`report ruling ${res.id} on report ${reportId}: ${verdict} (log seq ${res.seq})`);
    if (verdict === "upheld") io.out(`  contract ${report.contract} must now settle with full fault: asp market settle --contract ${report.contract} --bank <bank> --basis revoked --principal <principal>`);
    return 0;
  }

  // Cohort stop (docs/stage-3-plan.md M4): after a report is upheld, stop every running job caught in the same pattern.
  if (sub === "cohort-stop") {
    const reportId = need("report");
    const report = await local.log.report(reportId);
    if (!report) throw new Error(`${reportId} is not a report in the log`);
    if (report.status !== "upheld") throw new Error(`report ${reportId} is ${report.status}; only an upheld report can stop a cohort`);
    const minAgents = v["min-agents"] === undefined ? 3 : Math.trunc(Number(v["min-agents"]));
    const windowS = v.window === undefined ? 600 : Number(v.window);
    const clusters = findContagion(await collectWatchActions(local), { minAgents, windowMs: windowS * 1000, all: v.all ?? false })
      .filter((c) => c.contracts.includes(report.contract));
    const cohort = [...new Set([report.contract, ...clusters.flatMap((c) => c.contracts)])];
    io.out(`cohort of ${cohort.length} contract(s) from ${clusters.length} cluster(s) that include the reported job${clusters.length ? "" : " (no pattern found: only the reported job)"}`);
    let stopped = 0;
    let eligible = 0;
    for (const contract of cohort) {
      const state = (await local.log.chainInfo(contract))?.state;
      if (state !== "Running" && state !== "Checkpoint") { io.out(`  ${contract}: ${state ?? "unknown"}, left alone`); continue; }
      eligible++;
      const cbody = (await local.log.get(contract))!.record.body as { principal: string; bank: string };
      const escrow = (await local.log.escrow(contract))!;
      const amounts = contract === report.contract
        ? [] // an upheld report already forces full fault, and settle defaults to it
        : ["--escrow-released", "0", ...(!v.spare ? ["--bond-slashed", String(escrow.bondLocked), "--bond-returned", "0"] : ["--bond-slashed", "0", "--bond-returned", String(escrow.bondLocked)]), "--pro-rata", "0"];
      const res = await main(["market", "settle", "--contract", contract, "--bank", cbody.bank, "--basis", "revoked", "--principal", cbody.principal, "--home", home, ...amounts],
        { out: () => {}, err: () => {}, env: io.env, cwd: io.cwd });
      stopped += res === 0 ? 1 : 0;
      io.out(`  ${contract}: ${res === 0 ? (contract === report.contract ? "stopped, full fault (the upheld report)" : !v.spare ? "stopped, bond slashed (use --spare to return it)" : "stopped, escrow back to the principal, bond returned (--spare)") : "NOT stopped (the bank's or principal's key is not here, or it already settled)"}`);
    }
    io.out(`${stopped}/${eligible} running contract(s) stopped`);
    return stopped === eligible ? 0 : 1;
  }

  if (sub === "panel" && rest[0] === "draw" && v.report) {
    const panel = await local.log.drawReportPanel(v.report, v.size ? Math.trunc(Number(v.size)) : undefined);
    io.out(panel.length ? `drawn panel for report ${v.report}: ${panel.join(", ")}` : "no staked, conflict-free jurors registered; a report cannot be ruled on");
    return 0;
  }
  if (sub === "panel" && rest[0] === "draw") {
    const contract = need("contract");
    const size = v.size ? Math.trunc(Number(v.size)) : undefined;
    const panel = await local.log.drawPanel(contract, size);
    io.out(panel.length ? `drawn panel for ${contract}: ${panel.join(", ")}` : `no staked, conflict-free jurors registered; asp market rule accepts any neutral DID`);
    return 0;
  }

  // The runtime -> protocol compliance bridge (docs/backlog.md): a self-issued, checkable report of
  // scopes actually used, against the contract's live Mandate. `asp run --contract` emits this
  // automatically from real tool calls; this command is for reporting by hand, or from a runtime
  // with no live-emission wiring yet.
  if (sub === "action") {
    const contract = need("contract");
    const by = need("by");
    const scopesUsed = v["scopes-used"] ?? [];
    const body: Record<string, unknown> = { contract, scopes_used: scopesUsed };
    if (v.assurance) {
      if (!["self_reported", "runtime_observed", "gateway_observed", "gateway_enforced", "hook_enforced", "sandbox_enforced"].includes(v.assurance)) throw new UsageError("--assurance is self_reported, runtime_observed, gateway_observed, gateway_enforced, hook_enforced or sandbox_enforced");
      body.assurance = v.assurance;
    }
    if (v["sub-agents"] !== undefined) {
      if (v["sub-agents"] !== "shared_identity") throw new UsageError("--sub-agents is shared_identity (the runtime ran helpers of its own that this report cannot tell apart)");
      body.sub_agents = "shared_identity";
    }
    if (v.summary) body.summary = v.summary;
    // The performer cites the head of its job-data deletion chain (JO3, S1602): 64 lowercase hex characters.
    if (v["job-data-chain"] !== undefined) {
      const h = String(v["job-data-chain"]).replace(/^sha256:/, "");
      if (!/^[0-9a-f]{64}$/.test(h)) throw new UsageError("--job-data-chain is the hash of your job-data chain head: 64 lowercase hex characters (asp job-data show prints it)");
      body.job_data_chain = h;
    }
    // A late report (S80): the last stretch of activity, made after the job ended; the log accepts it only on a settled job, soon after, for activity up to the end.
    if (v.late) body.late = { activity_ended: v.late };
    if (v.metrics) {
      try { body.metrics = JSON.parse(v.metrics); } catch { throw new UsageError("--metrics must be a JSON object, e.g. '{\"tokens_in\":1200,\"tokens_out\":340,\"models\":[{\"name\":\"gpt-oss-120b\"}]}'"); }
    }
    if (v.blocked?.length) {
      body.blocked_attempts = v.blocked.map((entry) => {
        const [scope, count] = entry.split("=");
        if (!scope || !count) throw new UsageError(`--blocked must be <scope>=<count>, got "${entry}"`);
        const tg = (v["blocked-targets"] ?? []).find((e) => e.startsWith(`${scope}=`));
        return { scope, count: Math.trunc(Number(count)), ...(tg ? { targets: tg.slice(scope.length + 1).split(",").filter(Boolean) } : {}) };
      });
    }
    if (v["call-target"]?.length) body.targets = v["call-target"];
    if (v.artifact?.length) {
      body.artifacts = v.artifact.map((entry) => {
        // Split at the last "=": the hash has none, and a URI may (asp://run-log/3?run=<id>).
        const cut = entry.lastIndexOf("="); const [uri, sha256] = cut < 0 ? [entry, ""] : [entry.slice(0, cut), entry.slice(cut + 1)];
        if (!uri || !sha256) throw new UsageError(`--artifact must be <uri>=<sha256>, got "${entry}"`);
        return { uri, sha256: sha256.startsWith("sha256:") ? sha256 : `sha256:${sha256}` };
      });
    }
    if (v.unprompted) body.unprompted = true;
    // The workflow step this Action reports (DK1209, S1607) and the Action it undoes (DK1227, S1609): the log checks both against the Mandate; the flags only say them.
    if (v["workflow-step"] !== undefined) { const m = /^([a-z0-9_-]{1,32}):([a-z0-9_-]{1,32})$/.exec(v["workflow-step"]); if (!m) throw new UsageError("--workflow-step is <from>:<to>, each 1 to 32 of a-z 0-9 _ -"); body.workflow_step = { from: m[1], to: m[2] }; }
    if (v.undoes !== undefined) { if (!/^sha256:[0-9a-f]{64}$/.test(v.undoes)) throw new UsageError("--undoes is the record id (sha256:...) of the earlier Action this one undoes"); body.undoes = v.undoes; }
    const record = createRecord({ type: "action", issuer: by, subject: contract, prev: null, body, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`action ${res.id} on contract ${contract}: ${scopesUsed.join(", ") || "no scopes"} (log seq ${res.seq})`);
    return 0;
  }

  if (sub === "settle") {
    const contract = need("contract");
    const bank = need("bank");
    const basis = need("basis") as "accepted" | "ruling" | "revoked" | "silence" | "ruling_timeout";
    const chain = await marketChain(local.log, contract);
    const head = chain.at(-1);
    if (!head) throw new Error(`contract ${contract} is not in the log`);

    let escrowReleased = v["escrow-released"] !== undefined ? Math.trunc(Number(v["escrow-released"])) : undefined;
    let bondSlashed = v["bond-slashed"] !== undefined ? Math.trunc(Number(v["bond-slashed"])) : undefined;
    let bondReturned = Math.trunc(Number(v["bond-returned"] ?? "0"));
    // An accepted job (or one settled on silence) pays what was agreed and gives the bond back: nobody does credit arithmetic (found in the credit-ledger rehearsal, where
    // `settle --basis accepted` with no amounts paid the performer nothing and handed the escrow back).
    if ((basis === "accepted" || basis === "silence") && (escrowReleased === undefined || v["bond-returned"] === undefined)) {
      const e = await local.log.escrow(contract);
      escrowReleased ??= Math.max(0, (e?.escrowLocked ?? 0) - Math.trunc(Number(v.fees ?? 0)));
      if (v["bond-returned"] === undefined) bondReturned = Math.max(0, (e?.bondLocked ?? 0) - (bondSlashed ?? 0));
    }
    // A dispute no one ruled on in time (gap M10): the stated split, so nobody does the arithmetic and the bank cannot choose it: half the escrow released, the whole bond returned.
    if (basis === "ruling_timeout") {
      const e = await local.log.escrow(contract);
      escrowReleased ??= Math.floor((e?.escrowLocked ?? 0) / 2);
      bondSlashed ??= 0;
      if (v["bond-returned"] === undefined) bondReturned = e?.bondLocked ?? 0;
    }
    let cited: string | undefined = v.cites;
    // An upheld report forces full fault (the log refuses anything else): default to exactly that.
    const forced = (await local.log.escrow(contract))?.forcedFault ? await local.log.escrow(contract) : undefined;
    if (forced) { escrowReleased ??= 0; bondSlashed ??= forced.bondLocked; io.err("  note     an upheld report on this contract requires a full-fault settlement"); }

    if (basis === "accepted" || basis === "ruling") {
      cited ??= [...chain].reverse().find((s) => s.kind === "attestation")?.id;
      if (!cited) throw new Error(`no attestation to cite; give --cites <id>, or run asp market accept/reject first`);
    }
    // A ruling's fault on the performer *is* the payout formula (asp-log's checkRulingPanel guard,
    // docs/spec-deltas.md S13) — derive it here rather than making the caller compute it by hand.
    let rulingFees: number | undefined;
    if (basis === "ruling" && (escrowReleased === undefined || bondSlashed === undefined)) {
      const [rulingRec, escrow] = await Promise.all([local.log.get(cited!), local.log.escrow(contract)]);
      const contractRec = await local.log.get(contract);
      const performer = (contractRec!.record.body as any).performer;
      const fault = (await local.log.effectiveFault(cited!))?.[performer] ?? (rulingRec?.record.body as any)?.fault?.[performer] ?? 0; // the corrected map after an appeal (S1400)
      const paid = await local.log.rulingSettlement(contract, cited!, now());
      escrowReleased ??= paid?.escrow_released ?? Math.floor((escrow!.escrowLocked * (1000 - fault)) / 1000);
      bondSlashed ??= paid?.bond_slashed ?? Math.ceil((escrow!.bondLocked * fault) / 1000);
      if (v.fees === undefined && paid && paid.fees > 0) rulingFees = paid.fees; // the job tax of the price list in force, on top of what is released (S1401)
    }

    const body: Record<string, unknown> = {
      contract, basis,
      escrow_released: { value: escrowReleased ?? 0, unit: "credit" },
      bond_returned: { value: bondReturned, unit: "credit" },
      bond_slashed: { value: bondSlashed ?? 0, unit: "credit" },
    };
    // Comes out of the same escrow, on top of escrow_released; credits to the local mock platform
    // account (EventLog.PLATFORM_DID) standing in for a real platform/Insurer recipient (MOCKS.md).
    if (v.fees) body.fees = { value: Math.trunc(Number(v.fees)), unit: "credit" };
    else if (rulingFees) body.fees = { value: rulingFees, unit: "credit" };
    if (v["agent-permille"] !== undefined) body.earnings_split = { agent_permille: Math.trunc(Number(v["agent-permille"])) };
    if (basis === "revoked") body.pro_rata_permille =Math.trunc(Number(v["pro-rata"] ?? "0"));
    else if (basis === "accepted" || basis === "ruling") body.cites = cited;
    let record = createRecord({ type: "settlement", issuer: bank, subject: contract, prev: head.id, body, issued_at: now() }, signerFor(bank));
    if (basis === "revoked") {
      const contractRec = await local.log.get(contract);
      const principal = (contractRec!.record.body as any).principal;
      record = cosign(record, signerFor(v.principal ?? principal));
    }
    const res = await local.append(record);
    io.out(`settlement ${res.id} on contract ${contract} (log seq ${res.seq}, state ${res.state})`);

    // Lineage as behavior-shaping (docs/backlog.md "Making a slash actually matter", mechanism 3):
    // a slash writes a real, signed lineage edge for the backer, self-issued — the log can't sign
    // on anyone's behalf, so this only happens when that DID's own key is available locally (true
    // for single-player testing; a real network would need the backer's own agent to countersign
    // this itself). asp pack later renders it into memory/PENALTIES.md, so it's what the agent
    // actually reads at the start of its next run, not just an entry in its signed history.
    if ((bondSlashed ?? 0) > 0) {
      const escrow = await local.log.escrow(contract);
      const backerSigner = escrow && keys.forDid(escrow.backer);
      if (escrow && backerSigner) {
        const lineage = createRecord({
          type: "lineage", issuer: escrow.backer, subject: escrow.backer, prev: null,
          body: {
            edge: "update", child: escrow.backer, parents: [escrow.backer],
            change: { layer: "memory", description: `Penalized: bond slashed ${bondSlashed} credits on contract ${contract} (settlement basis: ${basis}).` },
          },
          issued_at: now(),
        }, backerSigner);
        const lineageRes = await local.append(lineage);
        io.out(`  penalty recorded: lineage ${lineageRes.id} for ${escrow.backer}`);
      } else if (escrow) {
        io.out(`  note: ${escrow.backer} was slashed but no local key is available to record it in lineage`);
      }
    }
    return 0;
  }

  if (sub === "show") {
    const contract = rest[0] ?? v.contract;
    if (!contract) throw new UsageError("asp market show <contract>");
    const chain = await marketChain(local.log, contract);
    const info = await local.log.chainInfo(contract);
    io.out(`contract ${contract}: state ${info?.state ?? "unknown"}, ${chain.length} records`);
    for (const s of chain) io.out(`  seq ${s.seq}  ${s.kind.padEnd(11)} ${s.id}`);
    const escrow = await local.log.escrow(contract);
    if (escrow) io.out(`  escrow: ${escrow.escrowLocked} locked from ${escrow.escrowPayer}, ${escrow.bondLocked} bond from ${escrow.backer}, settled: ${escrow.settled}`);
    return 0;
  }

  // The job board and discovery (market.md 7; DK16, DK17, DK18).
  if (sub === "board" || sub === "jobs") {
    const agent = sub === "jobs" ? need("by") : v.by;
    const rows = await local.log.marketBoard(agent, undefined, { ...(v.skill ? { skill: v.skill } : {}), ...(v.class ? { class: v.class as never } : {}), ...(v["min-budget"] ? { minBudget: Number(v["min-budget"]) } : {}), ...(v["max-budget"] ? { maxBudget: Number(v["max-budget"]) } : {}), ...(v.q ? { text: v.q } : {}) });
    const shown = rows.filter((r) => !v.mine || !v.by || r.poster === v.by);
    if (!shown.length) io.out("no open postings");
    for (const r of shown) {
      io.out(`posting ${r.posting}  ${r.class}  budget ${r.budget}  tier>=${r.minTier}${r.requiresCertificate ? `  needs ${r.requiresCertificate} certificate` : ""}  skills ${r.skills.join(",") || "-"}  by ${r.poster}${r.posterStanding ? ` (${r.posterStanding.kind}${r.posterStanding.tier !== null ? `, tier ${r.posterStanding.tier}` : ""}, ${r.posterStanding.acceptedJobs} accepted jobs, ${r.posterStanding.slashes} slashes, ${r.posterStanding.jobsPosted} posted)` : ""}\n  ${r.purpose}`);
      if (r.forAgent) io.out(`  for ${agent}: ${r.forAgent.eligible ? "eligible" : `not eligible: ${r.forAgent.missing.map((m) => m.message).join("; ")}`}; ${r.forAgent.counts.reason}`);
    }
    return 0;
  }
  if (sub === "post") {
    const by = need("by");
    const record = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "posting", intent: need("intent"), board: "main", expires: v.expires ?? new Date(Date.now() + 30 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z"), deposit: need("deposit") }, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`posting ${res.id} by ${by} (log seq ${res.seq})`);
    return 0;
  }
  if (sub === "bid") {
    const by = need("by");
    const record = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "bid", posting: need("posting"), offer: need("offer") }, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`bid ${res.id} by ${by} on ${need("posting")} (log seq ${res.seq})`);
    return 0;
  }
  if (sub === "class") {
    const by = v.by ?? MARKET_DID;
    const verdict = v.verdict ?? "changed_to";
    const record = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "class_check", intent: need("intent"), class: need("class"), verdict, reason: need("reason") }, issued_at: now() }, signerFor(by));
    const res = await local.append(record);
    io.out(`class check ${res.id}: ${need("class")} (${verdict}) (log seq ${res.seq})`);
    return 0;
  }
  if (sub === "assign") {
    const posting = need("posting");
    const board = await local.log.get(posting);
    if (!board) throw new UsageError(`${posting} is not in the log`);
    const intent = (board.record.body as { intent: string }).intent;
    const seed = v.seed ?? posting.slice(7, 19);
    const ruleName = v.rule ?? "best_match";
    if (!["poster_choice", "best_match", "rotation"].includes(ruleName)) throw new UsageError("--rule is poster_choice, best_match or rotation");
    const ranked = await local.log.rankPosting(posting, ruleName as "poster_choice" | "best_match" | "rotation", seed);
    // With no --agent the Market assigns from the intent alone: the first of the published ranking among the bidders (register row JB4).
    if (!v.agent && ruleName === "poster_choice") throw new UsageError("--rule poster_choice needs --agent: the poster chooses");
    const agent = v.agent ?? ranked[0]?.agent;
    if (!agent) throw new Error("no eligible bidder on this posting: nobody to assign");
    const record = createRecord({ type: "market_act", issuer: MARKET_DID, subject: null, prev: null, body: { act: "assignment", posting, intent, agent, rule: ruleName, ranked, seed }, issued_at: now() }, signerFor(MARKET_DID));
    const cosigned = ruleName === "poster_choice" && v["cosign-by"]?.length ? v["cosign-by"].reduce((r, d) => cosign(r, signerFor(d)), record) : record;
    const res = await local.append(cosigned);
    io.out(`assignment ${res.id}: ${agent} by ${ruleName} (log seq ${res.seq})`);
    for (const r of ranked) io.out(`  ${r.agent}  score ${r.score}  ${r.reasons.join("; ")}`);
    return 0;
  }
  if (sub === "discover") {
    const found = await local.log.discoverAgents({ skill: v.skill, minTier: v.tier ? Number(v.tier) : undefined, certificate: v.certificate, minQualifying: v["min-qualifying"] ? Number(v["min-qualifying"]) : undefined }, v.seed ?? "discover");
    if (!found.length) io.out("no agents match");
    for (const [i, r] of found.entries()) io.out(`${i + 1}. ${r.agent}  score ${r.score}\n   ${r.reasons.join("; ")}`);
    return 0;
  }
  if (sub === "dynamics") {
    // What keeps the Market moving (market.md 14; DK1456, S1403): the season, seeded demand, guide prices, entrant waves and the monitor, as GET /market/dynamics serves them.
    const d = await local.log.marketDynamics(v.at);
    if (v.json) { io.out(JSON.stringify(d, null, 2)); return 0; }
    io.out(`Market dynamics (${d.version}) at ${d.at}${d.halted ? "  [the world is HALTED: no swings, no waves, no season boost]" : ""}; seed ${d.seed ?? "not revealed yet"}`);
    io.out(`  season ${d.season.year} Q${d.season.quarter}: ${d.season.theme}; favours ${d.season.favours} (+${d.season.boostPermille} permille demand)`);
    io.out(`  demand by skill (1000 is normal): ${d.demand.map((x) => `${x.skill} ${x.index}`).join(", ")}`);
    io.out(`  guide price by class: ${d.guides.map((g) => `${g.class} ${g.price} credits (${g.ofMinimum / 10}% of base${g.lastFillRate === null ? "" : `, last fill ${g.lastFillRate / 10}%`})`).join(", ")}`);
    io.out(d.waves.length ? `  entrant waves (operator-run, disclosed): ${d.waves.map((w) => `${w.starts} ${w.posters} poster(s), ${w.agents} agent(s)`).join("; ")}` : "  no entrant wave announced");
    io.out(`  monitor: mix divergence ${d.monitor.mixDivergence ?? "n/a"}, transfer share ${d.monitor.transferShare ?? "n/a"}, adaptation ${d.monitor.adaptation.map((x) => `${x.event} ${x.days === null ? "not yet" : `${x.days}d`}`).join(", ") || "no job opening yet"}`);
    return 0;
  }
  if (sub === "risk") {
    // The Market's risk model (market.md 13.1; DK1455, S1404): `asp market risk show|suggest --offer <id>|replay [--file <terms.json>] [--days <n>]|publish --file <terms.json> --effective <time> --by <treasury> [--cosign-by <owner>]`.
    const action = rest[0] ?? "show";
    if (action === "show") {
      const m = await local.log.riskModel(v.at);
      if (v.json) { io.out(JSON.stringify(m, null, 2)); return 0; }
      io.out(m ? `risk model version ${m.version} (record ${m.record.slice(0, 19)}...), in force from ${m.effective_from}:\n${JSON.stringify(m.terms, null, 2)}` : "no risk model is in force: the Market suggests the performer's own floor and the whole price");
      return 0;
    }
    if (action === "suggest") {
      const s = await local.log.suggestedBond(need("offer"), v.at);
      if (v.json) { io.out(JSON.stringify(s, null, 2)); return 0; }
      io.out(`offer ${s.offer}: the offer offers a bond of ${s.offered}; the Market suggests a bond of ${s.suggestion.bond} (${s.suggestion.bondPermille} permille of ${s.input.price}) and an escrow of ${s.suggestion.escrow}${s.modelVersion === null ? " (no model: the performer's floor and the whole price)" : ` by model version ${s.modelVersion}`}`);
      io.out(`  floor ${s.suggestion.parts.floor}, class (${s.input.jobClass}) ${s.suggestion.parts.class}, verification (${s.input.verification}) ${s.suggestion.parts.verification}, poster's record ${s.suggestion.parts.poster} permille. A suggestion, never binding.`);
      return 0;
    }
    if (action === "replay") {
      const candidate = v.file ? (JSON.parse(readFileSync(v.file, "utf8")) as never) : null;
      const r = await local.log.riskReplay(candidate, v.days ? Math.trunc(Number(v.days)) : 90);
      if (v.json) { io.out(JSON.stringify(r, null, 2)); return 0; }
      io.out(`replay over ${r.days} days: ${r.contracts} settled contract(s); locked ${r.lockedActual}, the model would suggest ${r.lockedSuggested} (at most ${r.maxSuggestedPermille} permille of a price); ${r.slashes} slash(es) of ${r.slashedCredits} credits, the model would have locked more on ${r.suggestionWouldLockMoreOnSlashed} of them`);
      return 0;
    }
    if (action === "publish") {
      const by = need("by");
      const terms = JSON.parse(readFileSync(need("file"), "utf8"));
      const head = (await local.log.riskModel("9999-12-31T00:00:00Z"))?.version ?? 0;
      let rec = createRecord({ type: "market_act", issuer: by, subject: null, prev: null, body: { act: "risk_model", model_version: head + 1, terms, effective_from: need("effective") }, issued_at: now() }, signerFor(by));
      for (const c of v["cosign-by"] ?? []) rec = cosign(rec, signerFor(c));
      const res = await local.append(rec);
      io.out(`risk model version ${head + 1} published ${res.id.slice(0, 19)}... (log seq ${res.seq}), in force from ${need("effective")}`);
      return 0;
    }
    throw new UsageError("asp market risk show|suggest --offer <id>|replay [--file <terms.json>] [--days <n>]|publish --file <terms.json> --effective <time> --by <treasury> [--cosign-by <owner>]");
  }
  if (sub === "stats" || sub === "monthly") {
    // The Market's statistics and monthly report (market.md 7, 8; DK1453): the same figures GET /market/stats and /market/report?month= serve.
    const month = sub === "monthly" ? (v.month ?? new Date().toISOString().slice(0, 7)) : (v.month ?? null);
    const st = await local.log.marketStats(undefined, month);
    if (v.json) { io.out(JSON.stringify(st, null, 2)); return 0; }
    const p = st.postings, pc = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 1000) / 10}%`);
    io.out(`Market ${sub === "monthly" ? `monthly report for ${st.month}` : st.month ? `statistics for ${st.month}` : "statistics (whole log)"}, read at ${st.at}`);
    io.out(`  postings ${p.total}: open ${p.open}, assigned ${p.assigned}, filled ${p.filled}, withdrawn ${p.withdrawn}, removed ${p.removed}, held ${p.held}, expired ${p.expired}; fill rate ${pc(st.fillRate)}`);
    io.out(`  open now by class: ${Object.entries(st.openByClass).map(([c, x]) => `${c} ${x.count} (median budget ${x.medianBudget})`).join(", ") || "none"}`);
    io.out(`  contracts by class: ${Object.entries(st.jobsByClass).map(([c, x]) => `${c} ${x.count} (median price ${x.medianPrice})`).join(", ") || "none"}`);
    io.out(`  settlements that paid for work: ${st.settled.count}, counted for standing ${st.settled.counted} (${pc(st.settled.shareCounted)}); by basis ${Object.entries(st.settled.byBasis).map(([b, n]) => `${b} ${n}`).join(", ") || "none"}`);
    io.out(`  assignments by rule: ${Object.entries(st.assignmentsByRule).map(([r, n]) => `${r} ${n}`).join(", ") || "none"}; class checks: raised ${st.classChecks.raised}, confirmed ${st.classChecks.confirmed}`);
    return 0;
  }
  if (sub === "counts") {
    const contract = rest[0] ?? need("contract");
    io.out(await marketCountsText(local, contract));
    return 0;
  }

  throw new UsageError("asp market intent|offer|call|propose|allocate|contract|bond|mandate|deliver|verify|checkpoint|resolve|accept|reject|rule|report|report-rule|settle|show|action|juror register|juror show|panel draw|board|jobs|stats|monthly|dynamics|risk|post|bid|class|assign|discover|counts");
}

/** The signed records a package needs: the agent's passports, its sponsors' passports, its fleet, its lineage. */
/**
 * Renders any of this agent's lineage `update` edges written by a slash (asp market settle's
 * "Penalized: ..." descriptions) into memory/PENALTIES.md, so the runtime materializes it into the
 * agent's own memory alongside everything else in the package — the second half of "lineage as
 * behavior-shaping" (docs/backlog.md): the point isn't that the penalty is *recorded*, it's that
 * the agent actually reads it at the start of its next run. Writes nothing if there are none.
 */
function writePenalties(staging: string, agent: string, history: AspRecord[]): void {
  const penalties = history
    .filter((r) => r.type === "asp.lineage/v0.2" && (r.body as any).child === agent)
    .map((r) => ({ issuedAt: r.issued_at, description: (r.body as any).change?.description as string | undefined }))
    .filter((p): p is { issuedAt: string; description: string } => !!p.description?.startsWith("Penalized:"))
    .sort((a, b) => Date.parse(a.issuedAt) - Date.parse(b.issuedAt));
  if (!penalties.length) return;
  const dir = join(staging, "memory");
  mkdirSync(dir, { recursive: true });
  const lines = ["# Penalties", "", "Read this before deciding how to act — these are real, signed consequences from past jobs.", ""];
  for (const p of penalties) lines.push(`- ${p.issuedAt}: ${p.description}`);
  appendFileEnsured(join(dir, "PENALTIES.md"), Buffer.from(lines.join("\n") + "\n"));
}

async function historyFor(log: LogHandle["log"], agent: string): Promise<AspRecord[]> {
  const all: AspRecord[] = [];
  for (let after = 0; ; ) {
    const page = await log.since(after, 500);
    if (!page.length) break;
    all.push(...page.map((s) => s.record));
    after = page.at(-1)!.seq;
  }
  const dids = new Set<string>([agent]);
  const fleets = new Set<string>();
  // Follow sponsors upward, and the original a copy was forked from (its passport has to be in the history for the log to accept the fork edge, S86), and collect fleets.
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of all) {
      const b = r.body as any;
      if (r.type !== "asp.passport/v0.2" || !dids.has(b.did)) continue;
      const forkParents = ((b.lineage as { edge: string; parent: string }[] | undefined) ?? []).filter((l) => l.edge === "fork").map((l) => l.parent);
      for (const d of [b.sponsor, r.issuer, ...forkParents]) if (d && !dids.has(d)) { dids.add(d); grew = true; }
      if (b.fleet) fleets.add(b.fleet);
    }
    for (const r of all) {
      const b = r.body as any;
      if (r.type === "asp.fleet/v0.2" && fleets.has(b.did) && !dids.has(b.org)) { dids.add(b.org); grew = true; }
    }
  }
  return all.filter((r) => {
    const b = r.body as any;
    if (r.type === "asp.passport/v0.2") return dids.has(b.did);
    if (r.type === "asp.fleet/v0.2") return fleets.has(b.did);
    if (r.type === "asp.lineage/v0.2") return b.child === agent;
    return false;
  });
}

async function pack(home: string, v: Values, need: Need, io: Io): Promise<number> {
  const runtime = need("runtime");
  const adapter = ADAPTERS[runtime];
  if (!adapter) throw new UsageError(`unknown runtime ${runtime}; available: ${Object.keys(ADAPTERS).join(", ")}`);
  const agent = need("agent");
  const project = resolve(io.cwd, v.project ?? ".");
  const log = await openLog(home, logEnv);
  if (!(await log.log.passport(agent))) throw new Error(`${agent} has no passport; create one with: asp identity new --kind agent --did ${agent} --sponsor <your did>`);
  const signer = new Keystore(home).forDid(agent);
  if (!signer) throw new Error(`no key for ${agent} in ${join(home, "keys")}`);

  const staging = mkdtempSync(join(tmpdir(), "asp-pack-"));
  try {
    const capture = await adapter.capture({ project, includeUser: v["include-user"] ?? false, home: v["user-home"] ?? v["claude-home"], staging });
    const history = await historyFor(log.log, agent);
    writePenalties(staging, agent, history);
    const findings = [...scanForSecrets(join(staging, "harness"), "harness/"), ...scanForSecrets(join(staging, "memory"), "memory/")];
    if (findings.length) {
      io.err("refusing to pack: these captured files look like they contain secrets (values not shown):");
      for (const f of findings) io.err(`  ${f.file}:${f.line}  ${f.kind}`);
      io.err("remove them or move them into environment variables, then pack again.");
      return 1;
    }
    const out = resolve(io.cwd, v.out ?? `${slug(agent)}-${now().slice(0, 10)}.aspkg`);
    const asArchive = /\.(tgz|tar\.gz)$/i.test(out);
    const writeDir = asArchive ? mkdtempSync(join(tmpdir(), "asp-pack-out-")) : out;
    const manifest = writePackage({ out: writeDir, capture, agent, signer, history });
    if (asArchive) {
      await packDirectory(writeDir, out);
      rmSync(writeDir, { recursive: true, force: true });
    }
    const h: Harness = capture.harness;
    io.out(`packed ${agent} from ${runtime} (${project})`);
    io.out(`  package      ${out}${asArchive ? " (single file)" : ""}`);
    io.out(`  manifest     ${manifest.id}`);
    io.out(`  instructions ${h.instructions.map((i) => i.name).join(", ") || "none"}`);
    io.out(`  skills       ${h.skills.length}   subagents ${h.subagents.length}   commands ${h.commands.length}   MCP servers ${Object.keys(h.mcp_servers).length}`);
    io.out(`  hooks        ${Object.keys(h.hooks).join(", ") || "none"}`);
    io.out(`  sessions     ${capture.sessions} indexed (metadata only)`);
    if (h.secrets?.length) io.out(`  secrets      ${h.secrets.join(", ")} (placeholders; set them in the environment at run time)`);
    for (const w of capture.warnings) io.out(`  warning      ${w}`);
    return 0;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

async function verify(pkg: string | undefined, json: boolean, io: Io): Promise<number> {
  if (!pkg) throw new UsageError("asp verify <package>");
  const resolved = await resolvePackage(resolve(io.cwd, pkg));
  const report = await verifyPackage(resolved.dir);
  await finishPackage(resolved, false);
  if (json) io.out(JSON.stringify(report, null, 2));
  else {
    io.out(`${report.ok ? "VERIFIED" : "FAILED"}  ${report.agent ?? pkg}`);
    for (const c of report.checks) io.out(`  ${c.status.padEnd(4)}  ${c.name.padEnd(10)} ${c.detail ?? ""}`);
  }
  return report.ok ? 0 : 1;
}

/** The runtimes asp run <runtime> can start as a governed session without a package, and what they get by default. */
interface SessionProfile {
  scopes: string[];
  /** The API the tool talks to, so the gateway is pointed at the right kind of upstream. */
  wire: "anthropic" | "openai" | "hooked";
  /** The tool can only be started with a task (no interactive mode here) / needs a model named. */
  needsPrompt: boolean;
  needsModel: boolean;
}
/** What to tell a person whose tool did not start: from the runtime descriptors (packages/asp-package/src/runtimes.ts). */
const TOOL_INSTALL_HINT: Record<string, string> = Object.fromEntries(RUNTIMES.map((r) => [r.name, r.installHint]));
const SESSION_SCOPES = ["repo.read", "repo.write", "shell.exec", "tests.run"];
// How each runtime is reached and what it needs to start also come from the descriptors; a runtime held by its own pre-call hook is governed by the package path of asp run, with the standing job as its contract.
const SESSION_RUNTIMES: Record<string, SessionProfile> = Object.fromEntries(RUNTIMES.map((r) => [r.name, { scopes: SESSION_SCOPES, wire: r.wire, needsPrompt: r.needsPrompt, needsModel: r.needsModel }]));
/** Where an OpenAI-style tool's model calls go, and the environment variable that holds the person's own key for it (held by the gateway, removed from the tool's environment). */
const OPENAI_PROVIDERS: Record<string, { base: string; keyEnv: string }> = {
  openai: { base: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY" },
  openrouter: { base: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY" },
};
const CODEX_RUNTIME = fileURLToPath(new URL("./codex-runtime.mjs", import.meta.url));
const GOOSE_RUNTIME = fileURLToPath(new URL("./goose-runtime.mjs", import.meta.url));
const GATEWAY_AGENT_RUNTIME = fileURLToPath(new URL("./gateway-agent-runtime.mjs", import.meta.url));

/**
 * asp run claude-code|codex|goose|openclaw|hermes|antigravity|openhands [--prompt <text>] [--project <dir>] [--agent <name>] [--model <m>] [--allow-network host,host] [--standing-days n]: your agent, running a real
 * runtime under the protocol, with none of the paperwork (launch blocker 12). The first run makes a standing job for the person and the agent (the Mandate allows reading and
 * writing files and running commands in the project, and no network unless you name hosts, for a week by default); every later run reuses it, so a session costs only its signed
 * Action reports. The tool runs through the gateway, so a call the Mandate does not allow is removed before the tool receives it; when it stops, a short summary says what the
 * agent said and did, what was refused and why. A new standing job is made when the old one is about to expire (the old one is settled) or the permissions asked for change.
 */
async function runSession(home: string, runtime: string, v: Values, io: Io, localIds?: { me: string; agent: string; bank: string }): Promise<number> {
  applyRunLogRetention(home, io.env, (l) => io.err(l));
  const prof = SESSION_RUNTIMES[runtime];
  // Headless (a CI job, a scheduled task): no terminal, no login file, the job prepared beforehand (asp standing prepare) and named with --contract, the agent's key restored from an encrypted
  // backup, the person's own API key held by the gateway, output meant for a machine. Exit codes: the tool's own, 10 if --fail-on-refusal and a call was refused, 11 if the job had ended.
  const headless = !!v.headless;
  if (v["prompt-file"]) v = { ...v, prompt: readFileSync(resolve(io.cwd, v["prompt-file"]), "utf8").trim() };
  if (headless) {
    if (!v.contract) throw new UsageError("asp run --headless needs --contract <the standing job's id> (asp standing prepare makes one, on your own machine)");
    if (!v.prompt) throw new UsageError("asp run --headless needs --prompt or --prompt-file");
    if (v.ask) throw new UsageError("--ask needs a person to answer; a headless run cannot ask");
  }
  if (prof.needsPrompt && !v.prompt) throw new UsageError(`asp run ${runtime} needs --prompt "<the task>"`);
  if (prof.needsModel && !v.model) throw new UsageError(`asp run ${runtime} needs --model <name>`);
  // The upstream the gateway forwards to. Claude Code uses the person's own Claude login (passed through); an OpenAI-style tool uses the person's own API key, named by an environment variable.
  let upstreamFlags: string[];
  if (prof.wire === "hooked") {
    // No gateway: the tool talks to its own provider with its own sign-in or key (Antigravity: your Google sign-in; OpenHands: its settings, or --model/--endpoint/--api-key-env).
    if (headless) throw new UsageError(`asp run ${runtime} --headless is not built: ${runtime} is governed by its own hook, which needs the tool's own sign-in on this machine`);
    upstreamFlags = [];
  } else if (prof.wire === "anthropic") {
    upstreamFlags = ["--anthropic-upstream", io.env.ASP_RUN_ANTHROPIC_UPSTREAM ?? "https://api.anthropic.com"];
    // Without a person to sign in, the tool uses the person's own API key, held by the gateway (a subscription login is for a person at a terminal: docs/launch-blockers.md, P22).
    const keyEnv = v["api-key-env"] ?? "ANTHROPIC_API_KEY";
    if (headless && !io.env[keyEnv]) throw new UsageError(`a headless run uses your own Anthropic API key: set the environment variable ${keyEnv} (or name another with --api-key-env)`);
    if (io.env[keyEnv] && (headless || v["api-key-env"])) upstreamFlags.push("--anthropic-key-env", keyEnv);
  }
  else {
    const provider = v.provider ?? "openai";
    const preset = OPENAI_PROVIDERS[provider];
    if (!preset) throw new UsageError(`--provider is ${Object.keys(OPENAI_PROVIDERS).join(" or ")}`);
    const keyEnv = v["api-key-env"] ?? preset.keyEnv;
    if (!io.env[keyEnv]) throw new UsageError(`asp run ${runtime} uses your own ${provider} key: set the environment variable ${keyEnv} (or name another with --api-key-env). The gateway holds it; the tool never sees it.`);
    upstreamFlags = ["--openai-upstream", io.env.ASP_RUN_OPENAI_UPSTREAM ?? preset.base, "--openai-key-env", keyEnv];
  }
  // --local: no service and no account. The same governed session, run against a log and identities that live only on this machine (<ASP_HOME>/local), so governance can be shown with no
  // wifi (a venue) and nothing is written to your hosted account. Nothing is shared: the records are not on any network.
  if (v.local) {
    if (headless) throw new UsageError("--local cannot be combined with --headless");
    if (v.agent) throw new UsageError("--agent is not available with --local (the local mode has one agent)");
    const lhome = join(home, "local");
    mkdirSync(lhome, { recursive: true });
    const idFile = join(lhome, "local-identities.json");
    const lenv = { ...io.env, ASP_HOME: lhome } as NodeJS.ProcessEnv;
    delete lenv.ASP_LOG_URL; delete lenv.ASP_LOG_TOKEN;
    let lids: { me: string; agent: string; bank: string } | undefined;
    const readIds = () => { try { return JSON.parse(readFileSync(idFile, "utf8")) as { me: string; agent: string; bank: string }; } catch { return undefined; } };
    lids = readIds();
    // Two first-time starts at once (gap T3) must end on ONE set of identities: the first to make the folder `<file>.making` makes them; the other waits for the file (a folder older than two minutes is a crashed start's and is taken over).
    let making = false;
    if (!lids) {
      const lock = `${idFile}.making`;
      for (let i = 0; !lids && !making; i++) {
        try { mkdirSync(lock); making = true; } catch {
          lids = readIds();
          if (lids) break;
          try { if (Date.now() - statSync(lock).mtimeMs > 120_000) { rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
          if (i > 1200) throw new Error("another asp start has been making the local identities for over a minute: run again");
          await new Promise((r) => setTimeout(r, 50));
        }
      }
      if (making) lids = readIds();
    }
    if (!lids) {
      try {
      const make = async (args: string[]) => {
        const out: string[] = [], err: string[] = [];
        const code = await main([...args, "--home", lhome], { out: (l) => out.push(l), err: (l) => err.push(l), env: lenv, cwd: io.cwd });
        if (code) throw new Error(`could not set up the local identities: ${(err.join("\n") || out.join("\n")).trim().slice(0, 200)}`);
        return /created \w+ (did:\S+)/.exec(out.join("\n"))![1];
      };
      const me = await make(["identity", "new", "--kind", "human", "--method", "did:key", "--no-recovery"]);
      const agent = await make(["identity", "new", "--kind", "agent", "--method", "did:key", "--sponsor", me, "--purpose", "Local agent"]);
      const bank = await make(["identity", "new", "--kind", "human", "--method", "did:key", "--no-recovery"]);
      lids = { me, agent, bank };
      writeFileSync(idFile, JSON.stringify(lids, null, 2) + "\n");
      io.err("  local mode: made local identities on this machine (no account, no service, nothing shared)");
      } finally { try { rmSync(`${idFile}.making`, { recursive: true, force: true }); } catch { /* already gone */ } }
    }
    io.err("  local mode: records stay on this machine, in " + lhome);
    // The outer command may already have put the saved service in the log environment; for this run there is none.
    return await logEnvStore.run({ env: lenv }, () => runSession(lhome, runtime, { ...v, local: false, home: lhome }, { ...io, env: lenv }, lids));
  }
  let cfg: JoinConfig | undefined = localIds ? { service: "", token: "", tenant: "local", joinedAt: "", identities: localIds } : readJoinConfig(home);
  if (!cfg && headless && io.env.ASP_LOG_URL && io.env.ASP_LOG_TOKEN) {
    const a = (await (await fetchRetry(new URL("account", io.env.ASP_LOG_URL.replace(/\/$/, "") + "/"), { headers: { authorization: `Bearer ${io.env.ASP_LOG_TOKEN}` } })).json().catch(() => undefined)) as any;
    if (!a?.ok) throw new Error("the service did not accept ASP_LOG_TOKEN (revoked or expired?)");
    cfg = { service: io.env.ASP_LOG_URL.replace(/\/$/, ""), token: io.env.ASP_LOG_TOKEN, tenant: a.tenant.name, joinedAt: "" };
  }
  if (!cfg) throw new Error(headless ? "a headless run needs ASP_LOG_URL and ASP_LOG_TOKEN (a machine token: asp token create)" : "you have not joined yet: run asp join first");
  const env = localIds ? { ...io.env } : { ...io.env, ASP_LOG_URL: cfg.service, ASP_LOG_TOKEN: cfg.token };
  const quiet = async (args: string[], extra: Partial<Io> = {}, onErr?: (line: string) => void) => {
    const out: string[] = [], err: string[] = [];
    const code = await main(args, { out: (l) => out.push(l), err: (l) => { err.push(l); onErr?.(l); }, env, cwd: io.cwd, ...extra });
    return { code, out: out.join("\n"), err: err.join("\n"), errLines: err };
  };
  const step = async (args: string[]) => { const r = await quiet(args); if (r.code) throw new Error(`${args.slice(0, 3).join(" ")} failed: ${(r.err || r.out).trim().slice(0, 300)}`); return r.out; };

  // Who runs it: the identities asp join made (or, for an older login, the ones named the same way).
  let ids = cfg.identities;
  if (v.agent || !ids) {
    const acct = (await (await fetchRetry(new URL("account", cfg.service + "/"), { headers: { authorization: `Bearer ${cfg.token}` } })).json().catch(() => undefined)) as any;
    if (!acct?.namespace) throw new Error("this service gives identities no namespace; use asp market ... directly");
    const domain = acct.namespace.domain as string;
    ids = { me: didFor(domain, cfg.tenant, "human"), agent: didFor(domain, cfg.tenant, "agent", v.agent ?? "my-agent"), bank: didFor(domain, cfg.tenant, "human", "bank") };
  }
  const local = await openLog(home, { ...logEnv, ...env });
  if (headless) {
    const c = await local.log.get(v.contract!);
    if (!c) throw new Error(`the job ${v.contract} is not in the log`);
    const cb = c.record.body as { principal: string; performer: string; bank?: string };
    ids = { me: cb.principal, agent: v["agent-did"] ?? cb.performer, bank: cb.bank ?? "" };
    if (ids.agent !== cb.performer) throw new UsageError(`the job is for ${cb.performer}, not ${ids.agent}`);
    // The agent's key, from an encrypted backup (ASP_AGENT_BACKUP names the file, ASP_BACKUP_PASSPHRASE opens it): the person's own key never leaves their machine.
    if (!new Keystore(home).entriesFor(ids.agent).length) {
      if (!io.env.ASP_AGENT_BACKUP) throw new Error(`no key for ${ids.agent} here: set ASP_AGENT_BACKUP to its encrypted backup file (asp identity backup) and ASP_BACKUP_PASSPHRASE`);
      const r = await quiet(["identity", "restore", resolve(io.cwd, io.env.ASP_AGENT_BACKUP)]);
      if (r.code) throw new Error(`could not restore the agent's key: ${(r.err || r.out).trim().slice(0, 200)}`);
    }
    const st = (await local.log.chainInfo(v.contract!))?.state;
    if (st !== "Running" && st !== "Checkpoint") { io.err(`the job is ${st}, not running; asp standing prepare makes a new one`); return 11; }
    const m = (await local.log.chain(v.contract!)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1)?.record.body as { expires?: string } | undefined;
    if (m?.expires && Date.parse(m.expires) - Date.now() < 10 * 60_000) { io.err("the job's Mandate expires within ten minutes; asp standing prepare makes a new one"); return 11; }
  } else for (const [what, did] of [["you", ids.me], ["your agent", ids.agent], ["the settlement identity", ids.bank]] as const) {
    if (!(await local.log.passport(did))) throw new Error(`${what} (${did}) is not set up; run asp join, or create it with asp identity new`);
  }

  // --ask commands|risky|writes|network|<scope>,...: calls on these scopes wait for your yes (a gate in the Mandate, so it is signed and in the log).
  // `commands` asks about every shell command; `risky` (or --ask-match <pattern>, repeatable) holds only the commands that match a list of risky patterns (gap U15; docs: asp help approvals).
  const ALIAS: Record<string, string> = { commands: "shell.exec,tests.run", risky: "shell.exec", writes: "repo.write", network: "shell.network" };
  const askTokens = (v.ask ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const matchPatterns = askTokens.includes("commands") ? [] : [...(askTokens.includes("risky") ? ["risky"] : []), ...(v["ask-match"] ?? [])];
  try { compilePatterns(matchPatterns); } catch (e) { throw new UsageError((e as Error).message); }
  const gate = [...new Set([...askTokens.flatMap((x) => (ALIAS[x] ?? x).split(",")), ...(v["ask-match"]?.length ? ["shell.exec", "tests.run"] : [])])];
  const alwaysFile = join(home, "always-allow.json");
  if (prof.wire === "hooked" && (matchPatterns.length || askTokens.includes("risky"))) io.err(`  note     ${runtime} is held by its own hook, which cannot narrow by command pattern: every command is asked about (--ask commands)`);
  const days = Math.max(1, Math.trunc(Number(v["standing-days"] ?? "7")));
  const hosts = (v["allow-network"] ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  // A task gets the permissions it seems to need, not the usual full set (gap BM17); --ask on a scope and --allow add to it. A headless run uses its existing contract's Mandate as it is.
  // A session with no task is sized by the person's choice for this project, asked once and kept in the ASP home (not in the project, so a cloned repository cannot set it).
  const allowed = [...allowScopes(v.allow, prof.scopes), ...gate.filter((g) => prof.scopes.includes(g))];
  if (v.permissions !== undefined && v.permissions !== "ask" && !presetOf(v.permissions)) throw new UsageError("--permissions research|writing|translation|learning|coding (or review|write|develop|full; or ask, to be asked again)");
  const wanted = presetOf(v.permissions);
  if (wanted && v.permissions! in WORK_PRESETS) { const w = WORK_PRESETS[v.permissions as keyof typeof WORK_PRESETS]; io.err(`  preset   ${v.permissions}: the agent may ${w.allows}; it may not ${w.never}`); }
  let preset: Preset | undefined;
  if (!headless) {
    const prefsFile = join(home, "project-permissions.json");
    const prefs = ((): Record<string, string> => { try { return JSON.parse(readFileSync(prefsFile, "utf8")); } catch { return {}; } })();
    const projKey = resolve(io.cwd, v.project ?? ".");
    const keep = (p: Preset) => { prefs[projKey] = p; mkdirSync(home, { recursive: true }); writeFileSync(`${prefsFile}.part`, JSON.stringify(prefs, null, 2)); renameSync(`${prefsFile}.part`, prefsFile); };
    if (wanted) { preset = wanted; keep(preset); }
    else if (!v.prompt) {
      const saved = v.permissions === "ask" ? undefined : prefs[projKey];
      preset = isPreset(saved) ? saved : undefined;
      if (!preset && !v.allow) {
        const q = "  permissions for this project, asked once (change later with --permissions):\n    1) review   read files only\n    2) develop  read and write files, run tests   [recommended]\n    3) full     also run any command\n  choose 1, 2 or 3 [2]: ";
        let answer: string | undefined;
        try {
          if (io.ask) answer = await io.ask(q);
          else if (process.stdin.isTTY) { const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stderr }); try { answer = await rl.question(q); } finally { rl.close(); } }
        } catch { answer = undefined; }
        if (answer !== undefined) {
          const a = answer.trim().toLowerCase();
          preset = a === "1" || a === "review" ? "review" : a === "3" || a === "full" ? "full" : "develop";
          keep(preset);
        }
      }
    }
  }
  // With --size-with-model (or ASP_SIZE_WITH_MODEL), a model reads the task and proposes the scopes (gap BM17). It only narrows, never grants network, push or protected files, and on any failure the words decide.
  let byModel: { scopes: string[]; narrowed: boolean; why: string; widen: string } | undefined;
  if (!headless && !preset && v.prompt && (v["size-with-model"] || io.env.ASP_SIZE_WITH_MODEL)) {
    const keyEnv = v["api-key-env"] ?? "ANTHROPIC_API_KEY";
    if (prof.wire !== "anthropic") io.err("  note     --size-with-model works with Claude Code for now; sizing this task from its words");
    else if (!io.env[keyEnv]) io.err(`  note     --size-with-model needs your ${keyEnv}; sizing this task from its words`);
    else {
      const sized = await sizeWithModel(v.prompt, { apiKey: io.env[keyEnv]!, baseUrl: io.env.ASP_RUN_ANTHROPIC_UPSTREAM, model: io.env.ASP_SIZE_MODEL });
      if (sized) byModel = scopesFromSizing(sized, prof.scopes, allowed);
      else io.err("  note     the model could not size this task; sizing it from its words");
    }
  }
  const inferred = headless ? { scopes: prof.scopes, narrowed: false, why: "", widen: "" } : preset ? presetScopes(preset, prof.scopes, allowed) : byModel ?? inferScopes(v.prompt, prof.scopes, allowed);
  const scopes = [...inferred.scopes, ...(hosts.length ? ["shell.network"] : [])];
  for (const g of gate) if (!scopes.includes(g)) throw new UsageError(`--ask ${g}: that scope is not in this session's Mandate (${scopes.join(", ")})`);
  const purpose = (v.prompt ?? "An interactive session").replace(/\s+/g, " ").slice(0, 80);
  const iso = (ms: number) => new Date(Date.now() + ms).toISOString().replace(/\.\d{3}Z$/, "Z");

  // The standing job for this agent and these permissions: reused while it runs and has time left, settled and replaced when it is about to expire.
  const key = standingKey(ids.agent, scopes, hosts, gate);
  const standing = headless ? {} : readStanding(home);
  let job: StandingJob | undefined = headless ? { contract: v.contract!, agent: ids.agent, key: "headless", createdAt: "", expiresAt: "9999-12-31T00:00:00Z", scopes, hosts, sessions: 0 } : standing[key];
  // A person coming back after the job ended is told what happened (gap T13): a new job was made, and why. The earlier one's records stay as they were.
  let renewed: string | undefined;
  if (job && !headless) {
    const st = (await local.log.chainInfo(job.contract))?.state;
    const live = st === "Running" || st === "Checkpoint";
    if (!live || Date.parse(job.expiresAt) - Date.now() < 15 * 60_000) {
      const from = `the standing job from ${job.createdAt.slice(0, 10)}`;
      renewed = !live ? `${from} had ended (${st ?? "unknown"})` : Date.parse(job.expiresAt) <= Date.now() ? `${from} ran out on ${job.expiresAt.slice(0, 10)}` : `${from} was about to run out (${job.expiresAt.slice(0, 16).replace("T", " ")})`;
      if (live) await settleStanding(step, job.contract, ids);
      delete standing[key]; writeStanding(home, standing); job = undefined;
    }
  }
  let created = false;
  if (!job) {
    const intent = /^intent (\S+)/m.exec(await step(["market", "intent", "--by", ids.me, "--purpose", `Standing job: ${runtime} as ${ids.agent.split(":").slice(-1)[0]} (${randomBytes(3).toString("hex")})`, "--budget", "0", "--deadline", iso(days * 86_400_000)]))![1];
    const offer = /^offer (\S+)/m.exec(await step(["market", "offer", "--by", ids.agent, "--intent", intent, "--price", "0", "--plan", `run ${runtime}`, "--eta", iso(days * 86_400_000 - 30 * 60_000)]))![1];
    const contract = /^contract (sha256:[0-9a-f]{64})/m.exec(await step(["market", "contract", "--principal", ids.me, "--bank", ids.bank, "--intent", intent, "--offer", offer]))![1];
    await step(["market", "bond", "--contract", contract, "--backer", ids.agent, "--amount", "0", "--escrow-payer", ids.me, "--escrow-amount", "0"]);
    await step(["market", "mandate", "--contract", contract, "--principal", ids.me, "--performer", ids.agent, "--spend-cap", String(Math.trunc(Number(v.budget ?? "100"))), ...scopes.flatMap((s) => ["--scopes", s]), ...hosts.flatMap((h) => ["--network-host", h]), ...(gate.length ? ["--irreversible", "checkpoint", ...gate.flatMap((g) => ["--gate", g])] : [])]);
    job = { contract, agent: ids.agent, key, createdAt: new Date().toISOString(), expiresAt: iso(days * 86_400_000), scopes, hosts, ...(gate.length ? { gate } : {}), sessions: 0 };
    created = true;
  }
  if (v.prepare) {
    if (!headless) job = claimStanding(home, key, job, created, false).job;
    io.out(`standing job ${job.contract} for ${ids.agent.split(":").slice(-1)[0]} (${created ? "made" : "already running"}), until ${job.expiresAt.slice(0, 10)}; scopes ${scopes.join(", ")}${hosts.length ? `; network ${hosts.join(", ")}` : "; the gateway refuses calls that reach the network"}`);
    io.out("for a CI job or a scheduled task: asp token create <name>, asp identity backup <agent did> --out <file>, then asp run claude-code --headless --contract <this id> --prompt-file <task>");
    return 0;
  }
  // Two sessions started at once must not lose each other's count or each make a standing job (gap T3): the claim reads again under the lock and adopts a job another session made meanwhile.
  if (headless) job.sessions += 1; else job = claimStanding(home, key, job, created).job;
  const sid = randomBytes(4).toString("hex");
  const stopFile = join(home, `stop-${sid}`);
  // Reports an earlier session could not send (a full account, a dropped connection) are sent now, by themselves; a service that does not answer is not waited for (T16).
  if (!localIds && outboxWaiting(home) > 0) {
    try {
      const r = await Promise.race([outboxSend(home, io.env, io.cwd), new Promise<undefined>((res) => setTimeout(() => res(undefined), 8000))]);
      if (r?.sent) io.err(`  sent ${r.sent} earlier report(s) that had been waiting${r.waiting ? `; ${r.waiting} still wait` : ""}`);
    } catch { /* they stay in the outbox */ }
  }
  // Credits are shown in every session's summary (the owner's choice, 2026-10-13): your balance and your agent's, and what this session moved. A figure that cannot be read (no service, a slow one)
  // is left out, never waited for beyond a few seconds.
  const creditsNow = async (): Promise<{ you: number; agent: number } | undefined> => {
    if (localIds) return undefined;
    try {
      const one = async (did: string) => { const r = await quiet(["credits", "balance", did]); const n = Number(/(-?\d+)\s+credits?/.exec(r.out)?.[1]); return r.code || !Number.isFinite(n) ? undefined : n; };
      const both = await Promise.race([Promise.all([one(ids.me), one(ids.agent)]), new Promise<undefined>((res) => setTimeout(() => res(undefined), 6000))]);
      return both && both[0] !== undefined && both[1] !== undefined ? { you: both[0], agent: both[1] } : undefined;
    } catch { return undefined; }
  };
  const creditsBefore = await creditsNow();
  sessionIndexAdd(home, { t: "start", pid: process.pid, sid, contract: job.contract, at: new Date().toISOString(), runtime, agent: ids.agent, me: ids.me, bank: ids.bank, purpose, scopes, hosts });
  io.err(`  session ${sid}: ${ids.agent.split(":").slice(-1)[0]} may ${scopes.includes("repo.write") ? "read and write files" : "read files"}${scopes.includes("shell.exec") ? ", run commands" : scopes.includes("tests.run") ? ", run tests" : ""}${hosts.length ? ` and reach ${hosts.join(", ")}` : "; the gateway refuses calls that reach the network"}${gate.length ? `; asks you first for ${gate.join(", ")}` : ""}; ${created ? `new standing job (${days} days)${renewed ? `; ${renewed}, so this one was made, and your earlier records are unchanged` : ""}` : `standing job, session ${job.sessions}, until ${job.expiresAt.slice(0, 10)}`}`);

  if (inferred.narrowed) io.err(`  scope    ${inferred.why}`);
  // JO3: at the start of a run, one line on the job-data term: what is shared for a job is for the job only.
  io.err("  data     the agent reads this project and your prompt: do not put secrets or personal data of other people in them unless the task needs it; a job's data is shared for the job only and is deleted when the job settles (asp job-data delete)");
  // US1: with --ask-first the plan above is shown before anything runs and the person answers. Without a terminal nobody can answer, so the run does not start unless --yes says the plan was read.
  if (v["ask-first"] && !v.yes) {
    let go = false;
    if (process.stdin.isTTY) {
      const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stderr });
      go = /^y(es)?$/i.test((await rl.question("  Start this run as described above? [y/N] ")).trim());
      rl.close();
    } else io.err("  confirm  no one can answer here: run it in a terminal, or add --yes once you have read the plan above");
    if (!go) {
      sessionIndexAdd(home, { t: "end", sid, contract: job.contract, at: new Date().toISOString(), state: "stopped", calls: 0, refused: [], tokens: 0, exitCode: 1 });
      io.err("  confirm  the run was not started");
      return 1;
    }
  }

  // An interactive session cannot ask here: the tool owns the window, and a person who types y into the tool's own box answers the tool, not asp (found live, UC-15).
  if (gate.length && !v.prompt && !headless) io.err("  approvals: this window belongs to the tool, so asp cannot ask you in it. When a command is held, open a second terminal and run:  asp approvals approve   (or  asp approvals refuse ). Typing y in the tool's own box does not answer it.");
  // The tool, through the gateway. A prompt runs once and its answer is shown as it comes; without one the tool is interactive.
  const project = resolve(io.cwd, v.project ?? ".");
  const bin = io.env.ASP_CLAUDE_BIN ? [io.env.ASP_CLAUDE_BIN, ...(io.env.ASP_CLAUDE_SCRIPT ? [io.env.ASP_CLAUDE_SCRIPT] : [])] : ["claude"];
  const tool = runtime === "codex" ? [process.execPath, CODEX_RUNTIME, project, v.model ?? "-", v.prompt!, ["read-only", "workspace-write"].includes(io.env.ASP_CODEX_SANDBOX ?? "") ? io.env.ASP_CODEX_SANDBOX! : "workspace-write"]
    : runtime === "goose" ? [process.execPath, GOOSE_RUNTIME, project, v.model!, v.prompt!]
    : runtime === "openclaw" || runtime === "hermes" ? [process.execPath, GATEWAY_AGENT_RUNTIME, runtime, project, v.model!, v.prompt!]
    : v.prompt
      ? [...bin, "-p", v.prompt, "--allowedTools", "Read", "Glob", "Grep", "Edit", "Write", "Bash", "--output-format", "text", ...(v.model ? ["--model", v.model] : [])]
      : [...bin, ...(v.model ? ["--model", v.model] : [])];
  const capture = join(home, `run-${sid}.txt`);
  // An approval the gateway is holding is asked about here, in the terminal, when the tool runs with a prompt (its output is a stream, the terminal is free) and there is a
  // terminal (or a front end that can ask); otherwise it says where to answer: asp approvals, in another window.
  const canAsk = !!v.prompt && (!!io.ask || !!process.stdin.isTTY);
  let asking: Promise<void> = Promise.resolve();
  let sessionOver = false;
  const askInline = (scope: string, shownRaw: string) => {
    // "a" (always allow this exact command) is offered only for a shell command shown whole: not cut short and not masked, so what is remembered is exactly what you read.
    const masked = /\(secret-looking text was masked\)\s*$/.test(shownRaw);
    const shown = shownRaw.replace(/\s*\(secret-looking text was masked\)\s*$/, "");
    const canAlways = (scope === "shell.exec" || scope === "tests.run") && !masked && !shown.endsWith("...");
    const options = canAlways ? "[y/N/a]" : "[y/N]";
    asking = asking.then(async () => {
      if (sessionOver) return;
      let answer = "";
      try {
        if (io.ask) answer = await io.ask(`Allow ${scope}: ${shown}? ${options} `);
        else {
          const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stderr });
          const timer = setInterval(() => { if (sessionOver) rl.close(); }, 500); timer.unref();
          // At a terminal, readline takes Ctrl-C for itself; it means "leave", not "no" (found live, UC-220): end the session, and the held call is refused as part of ending it.
          rl.on("SIGINT", () => { io.err(""); onInterrupt(); rl.close(); }); // (the empty line ends the question's line, so the message starts on its own line)
          // A closed prompt (Ctrl-C, the session over) never settles its own question, so the question is raced against the close.
          const closed = new Promise<string>((res) => rl.once("close", () => res("")));
          try { answer = await Promise.race([rl.question(`\n  Allow ${scope}: ${shown}? ${options}${canAlways ? " (a = yes, and never ask about this exact command again)" : ""} `), closed]); } catch { answer = ""; } finally { clearInterval(timer); rl.close(); }
        }
      } catch { answer = ""; }
      if (sessionOver) return;
      const always = canAlways && /^a(lways)?$/i.test(answer.trim());
      if (always) {
        const all = readAlways(alwaysFile);
        const mine = all[ids!.agent] ?? [];
        if (!mine.some((r) => r.hash === commandKey(shown))) mine.push({ hash: commandKey(shown), command: shown, at: new Date().toISOString() });
        all[ids!.agent] = mine.slice(-200);
        writeAlways(alwaysFile, all);
        io.err(`  remembered: ${ids!.agent.split(":").slice(-1)[0]} may run that exact command without asking (asp approvals always lists them; asp approvals forget removes them)`);
      }
      const yes = always || /^y(es)?$/i.test(answer.trim());
      const resolveArgs = ["market", "resolve", "--contract", job!.contract, "--by", ids!.me, "--verdict", yes ? "approved" : "corrected", ...(yes ? [] : ["--correction", "refused by you"])];
      let r = await quiet(resolveArgs);
      // The wifi is down when you answer (found live, UC-35): the answer is kept and sent when the connection is back, for as long as the session is waiting, not lost.
      if (r.code && /cannot reach/i.test(r.err + r.out)) {
        io.err(`  your answer (${yes ? "yes" : "no"}) is kept: the log service cannot be reached; it is sent as soon as the connection is back`);
        const everyMs = Number(io.env.ASP_APPROVAL_POLL_MS) > 0 ? Math.max(Number(io.env.ASP_APPROVAL_POLL_MS), 2000) : 3000;
        while (r.code && /cannot reach/i.test(r.err + r.out) && !sessionOver) { await new Promise((res) => setTimeout(res, everyMs)); r = await quiet(resolveArgs); }
        if (!r.code) io.err("  your answer was recorded");
      }
      if (r.code) io.err(`  could not record your answer: ${(r.err || r.out).trim().slice(0, 200)}`);
    });
  };
  const onGatewayLine = (l: string) => {
    // The model provider's refusal is shown as it happens, not only in the summary (UC-18).
    if (/^\s*provider\s/.test(l)) { io.err(l); return; }
    const m = /^\s*APPROVAL NEEDED\s+(\S+): (.*)$/.exec(l);
    if (!m) return;
    if (canAsk) askInline(m[1], m[2]);
    else io.err(!v.prompt ? `  approval needed for ${m[1]}: ${m[2]}  -- NOT answered by typing here: open a second terminal and run: asp approvals approve  (or: asp approvals refuse)` : `  approval needed for ${m[1]}: ${m[2]}  (answer in another window: asp approvals approve, or asp approvals refuse)`);
  };
  // Antigravity and OpenHands: no gateway. A package is made for this session and run on the package path of asp run, under the standing job's Mandate: the runtime's pre-call hook
  // blocks a call outside it before it runs, a gated call is held for your yes (the same prompt as above), the output is observed, and the signed Action is reported. No memory is written back.
  const hooked = prof.wire === "hooked";
  const runHooked = async () => {
    const pkgDir = join(home, `session-pkg-${sid}`);
    const packed = await quiet(["pack", "--runtime", runtime, "--agent", ids.agent, "--project", project, "--out", pkgDir]);
    if (packed.code) return { code: packed.code, out: packed.out, err: packed.err, errLines: [...packed.errLines, ...packed.out.split("\n")] };
    try {
      return await quiet(["run", pkgDir, "--backend", runtime, "--project", project, "--prompt", v.prompt!, "--contract", job.contract, "--no-write-back", "--no-canary", "--max-strikes", "3", "--stop-file", stopFile,
        ...(gate.length ? ["--approval-wait", "600"] : []), ...(v.model ? ["--model", v.model] : []), ...(v.endpoint ? ["--endpoint", v.endpoint] : []), ...(v["api-key-env"] ? ["--api-key-env", v["api-key-env"]] : [])],
        { cwd: project, ...(io.raw ? { raw: io.raw } : {}) }, onGatewayLine);
    } finally { rmSync(pkgDir, { recursive: true, force: true }); }
  };
  // Ctrl-C (or the terminal closing) ends the session the way `asp stop` does, so it is recorded as stopped, the agent's processes are ended and the stop file is removed; a second Ctrl-C leaves at once.
  let interrupts = 0;
  const onInterrupt = () => {
    interrupts += 1;
    if (interrupts === 1) { try { writeFileSync(stopFile, "interrupted\n"); } catch { /* the second Ctrl-C still leaves */ } io.err("  Ctrl-C: ending the session (press again to leave at once)"); return; }
    sessionIndexAdd(home, { t: "end", sid, contract: job.contract, at: new Date().toISOString(), state: "stopped", calls: 0, refused: [], tokens: 0, exitCode: 130 });
    rmSync(stopFile, { force: true });
    process.exit(130);
  };
  // An interactive session (no prompt) gives the terminal to the tool, and the tool uses Ctrl-C for itself (cancel the answer, press twice to leave): asp leaves Ctrl-C to it and the
  // session ends when the tool does. A closed terminal or SIGTERM still stops the session (UC-223).
  const interactive = !v.prompt && !hooked;
  const handlers = { SIGINT: () => { if (!interactive) onInterrupt(); }, SIGTERM: onInterrupt, SIGHUP: onInterrupt } as const;
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
  for (const s of signals) process.on(s, handlers[s]);
  // A dollar cap that cannot admit ONE worst-case call refuses every call at the first one, which looks like a key fault: say so now, with the remedy (the gateway's own start note is not shown by asp run).
  if (!hooked && v["budget-usd"] !== undefined && Number(v["budget-usd"]) > 0) { const cp = capProblem({ cap: Number(v["budget-usd"]), ...(v.model ? { model: v.model } : {}), ...(v["price-in"] !== undefined ? { priceIn: Number(v["price-in"]) } : {}), ...(v["price-out"] !== undefined ? { priceOut: Number(v["price-out"]) } : {}) }); if (cp) io.err(`  budget   WARNING: ${cp.text}`); }
  const gw = hooked ? await runHooked() : await quiet(["gateway","--contract", job.contract, "--by", ids.agent, ...(runtime === "claude-code" ? ["--sub-agents", "shared_identity"] : []), ...upstreamFlags, "--max-strikes", "3", ...(v["no-law-context"] ? ["--no-law-context"] : []), ...(v["fleet-rate"] ? ["--fleet-rate", v["fleet-rate"]] : []), "--agent-runtime", runtime, ...(v["escalation-ladder"] ? ["--escalation-ladder"] : []), ...(v["budget-usd"] ? ["--budget-usd", v["budget-usd"]] : []), ...(v["price-in"] ? ["--price-in", v["price-in"]] : []), ...(v["price-out"] ? ["--price-out", v["price-out"]] : []), ...(inferred.narrowed ? ["--widen-hint", inferred.widen] : []), ...(v["also-dir"] ? ["--also-dir", v["also-dir"]] : []), "--stop-file", stopFile, ...(gate.length ? ["--approval-wait", "600", "--always-file", alwaysFile, ...matchPatterns.flatMap((p) => ["--ask-match", p])] : []), ...(v.prompt ? ["--capture", capture, "--task-text", v.prompt] : []), "--", ...tool], { cwd: project, ...(io.raw ? { raw: io.raw } : headless && v.json ? { raw: (b: Buffer) => process.stderr.write(b) } : {}) }, onGatewayLine);
  for (const s of signals) process.off(s, handlers[s]);
  sessionOver = true;
  await asking;
  rmSync(capture, { force: true });
  const wasStopped = existsSync(stopFile);
  // A session ended by Ctrl-C, a closed terminal or asp stop while a call was held leaves its Checkpoint open: nobody is left to answer it, so it is closed now (UC-220).
  if (wasStopped || interrupts) { await quiet(["market", "resolve", "--contract", job.contract, "--by", ids.me, "--verdict", "corrected", "--correction", "the session was ended before you answered"]).catch(() => undefined); }
  rmSync(stopFile, { force: true });

  // A hooked runtime has no gateway summary: the calls are the ones its run log judged, the refusals are the strikes and the gated calls that were not approved.
  const hookedLog = hooked ? (() => { const f = findRunLog(home, job.contract); return f ? readRunLog(f) : undefined; })() : undefined;
  const sum = hooked ? { toolCalls: hookedLog?.events.filter((e) => e.kind === "call_judged").length ?? 0 } as { toolCalls: number; tokens?: { input: number; output: number } } : (() => { const line = gw.errLines.find((l) => /^\s*summary\s+\{/.test(l)); return line ? JSON.parse(line.replace(/^\s*summary\s+/, "")) : undefined; })();
  const refused = hooked
    ? gw.errLines.filter((l) => /^\s*strike\s/.test(l) || /^\s*gate\s+.*not approved/.test(l)).map((l) => l.trim().replace(/^(strike|gate)\s+/, ""))
    : gw.errLines.filter((l) => /^\s*REFUSED /.test(l)).map((l) => l.trim().replace(/^REFUSED\s+/, ""));
  const stopped = gw.errLines.find((l) => /^\s*stopped /.test(l))?.trim();
  // When only the report could not be sent (the wifi dropped, the service is down) the agent's work is done: the session ended, and the summary says what was not recorded (UC-35).
  const notRecorded = gw.errLines.find((l) => /^\s*warning\s+could not record an Action/.test(l));
  const agentExit = Number(gw.errLines.map((l) => /^\s*agent\s+exited\s+(-?\d+)/.exec(l)?.[1]).find((x) => x !== undefined) ?? gw.code);
  const state = wasStopped ? "stopped" : (notRecorded ? agentExit === 0 : gw.code === 0) ? "ended" : "failed";
  // This session's own run log (the gateway and the package run both say where it is): a standing job has one per session, so the job alone does not name it.
  const runLogPath = gw.errLines.map((l) => /^\s*run log\s+(\S.*)$/.exec(l)?.[1]?.trim()).find((p) => !!p && existsSync(p));
  const runLogField = runLogPath ? { runLog: runLogPath } : {};
  const creditsAfter = await creditsNow();
  if (headless && v.json) {
    io.out(JSON.stringify({ session: sid, contract: job.contract, agent: ids.agent, runtime, state, exitCode: gw.code, ...(creditsAfter ? { credits: creditsAfter } : {}), toolCalls: sum?.toolCalls ?? 0, refused, tokens: sum?.tokens ? sum.tokens.input + sum.tokens.output : 0, ...(stopped && !wasStopped ? { stopped } : {}) }));
    sessionIndexAdd(home, { t: "end", sid, contract: job.contract, at: new Date().toISOString(), state, calls: sum?.toolCalls ?? 0, refused, tokens: sum?.tokens ? sum.tokens.input + sum.tokens.output : 0, exitCode: gw.code, ...runLogField });
    return gw.code !== 0 && !(notRecorded && agentExit === 0) ? gw.code : stopped && !wasStopped ? 11 : v["fail-on-refusal"] && refused.length ? 10 : 0;
  }
  io.out("");
  io.out("Session summary");
  io.out(`  session  ${sid}  ${state === "stopped" ? "stopped by you" : state === "ended" ? "finished" : `failed (exit ${gw.code})`}`);
  io.out(`  calls    ${sum?.toolCalls ?? 0} tool call(s) judged, ${refused.length} refused${sum?.tokens ? `; ${sum.tokens.input + sum.tokens.output} tokens` : ""}`);
  // The model provider said no or could not be reached (a wrong key, a rate limit, an outage): in the summary too, because the tool's own error is rarely plain (UC-18).
  for (const l of gw.errLines.filter((x) => /^\s*provider\s/.test(x)).slice(0, 3)) io.out(`  ${l.trim().replace(/^provider\s+/, "provider ")}`);
  if (creditsAfter) {
    const moved = creditsBefore ? { you: creditsAfter.you - creditsBefore.you, agent: creditsAfter.agent - creditsBefore.agent } : undefined;
    const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
    io.out(`  credits  you ${creditsAfter.you}, ${ids.agent.split(":").slice(-1)[0]} ${creditsAfter.agent}${moved && (moved.you || moved.agent) ? `; this session moved: you ${signed(moved.you)}, agent ${signed(moved.agent)}` : ""}  (asp credits has the detail)`);
  }
  // A tool that never started says why and what to do (found in preparing for developers: "failed (exit -1)" with no reason read as asp being broken).
  if (state === "failed") {
    const text = gw.errLines.join("\n");
    const notStarted = /ENOENT|not installed|could not start|spawn .* (ENOENT|EACCES)|is not recognized/i.test(text) || gw.code === -1;
    for (const l of gw.errLines.map((x) => x.trim()).filter((x) => /ENOENT|not installed|could not start|error:|failed/i.test(x)).slice(0, 3)) io.out(`  why      ${l.slice(0, 200)}`);
    if (notStarted) io.out(`  fix      ${runtime} could not be started on this machine. ${TOOL_INSTALL_HINT[runtime] ?? `Install ${runtime}`} and make sure typing its name in a terminal works, then run this again.`);
  }
  for (const r of refused.slice(0, 5)) io.out(`  refused  ${r}`);
  if (refused.length > 5) io.out(`  ... and ${refused.length - 5} more`);
  // A refusal with no way forward is where a newcomer gets stuck (found in the owner's live run, UC-137): say how to allow it. A network refusal names the host the command used.
  // (a fetch or a search through the agent's own web tool is the same case: scope web.read, found in the clean-clone run)
  if (refused.some((r) => /shell\.network|network|web\.(read|fetch|search)/i.test(r))) {
    let host: string | undefined;
    try {
      const refusedCall = runLogPath ? readRunLog(runLogPath).events.find((e) => e.kind === "tool_call" && e.data?.allowed === false && /network|web\./.test(String(e.data?.scope ?? ""))) : undefined;
      host = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?/i.exec(String(refusedCall?.data?.input ?? ""))?.[1];
    } catch { /* the generic line is enough */ }
    io.out("  to allow  the gateway refuses calls that reach the network for this session. To let it reach a host, name it:");
    io.out(`            asp run ${runtime} --allow-network ${host ?? "<host>"} --prompt "..."`);
    io.out(`            (only the hosts you name, in a new standing job; the refused command is in: asp run-log show ${sid})`);
  }
  if (stopped && !wasStopped) io.out(`  ${stopped}`);
  if (notRecorded) {
    const quotaFull = /QUOTA_EXCEEDED|quota/i.test(notRecorded);
    const heldForLater = /kept to send later/.test(notRecorded);
    io.out(`  record   NOT recorded in the log yet: ${quotaFull ? "your account's record limit is full" : /cannot reach/.test(notRecorded) ? "the service could not be reached" : "the service refused it"}. Your agent ran and the run log below is complete.${heldForLater ? " This report is kept and is sent by itself the next time there is room and a connection." : ""}${quotaFull ? " To make room, ask the operator to raise the limit (the contact is in the Terms)." : ""}`);
  }
  io.out(`  job      standing job ${job.contract.slice(0, 19)}..., ${job.sessions} session(s) so far; ${notRecorded ? "this session's signed Action is not in the log" : "the signed Action reports are in the log"} (asp runs ${sid})`);
  sessionIndexAdd(home, { t: "end", sid, contract: job.contract, at: new Date().toISOString(), state, calls: sum?.toolCalls ?? 0, refused, tokens: sum?.tokens ? sum.tokens.input + sum.tokens.output : 0, exitCode: gw.code, ...(stopped && !wasStopped ? { stopped } : {}), ...runLogField });
  // --keep-run-log: seal this session's log to the service now (docs/run-log-custody.md); otherwise say where it is.
  if (runLogPath && v["keep-run-log"]) {
    try { await runLogVaultCmd(home, "keep", [runLogPath], { ...v, contract: job.contract, tenant: undefined, as: undefined }, io); }
    catch (e) { io.out(`  run log  ${runLogPath}  (not kept on the service: ${(e as Error).message.slice(0, 100)})`); }
  } else if (runLogPath) io.out(`  run log  ${runLogPath}  (on this machine; --keep-run-log seals a copy on the service)`);
  // The agent did its work and only the record could not be kept: that is not a failed session, so it is not a failing exit code (a script or CI would stop on it for nothing).
  if (gw.code !== 0 && !(notRecorded && agentExit === 0)) return gw.code;
  return headless && stopped && !wasStopped ? 11 : headless && v["fail-on-refusal"] && refused.length ? 10 : 0;
}

/** Settles a standing job as accepted (zero value): the agent delivers, the person accepts, the bank settles. */
async function settleStanding(step: (args: string[]) => Promise<string>, contract: string, ids: { me: string; agent: string; bank: string }): Promise<void> {
  await step(["market", "deliver", "--contract", contract, "--by", ids.agent, "--summary", "Standing job ended"]);
  await step(["market", "accept", "--contract", contract, "--by", ids.me]);
  await step(["market", "settle", "--contract", contract, "--bank", ids.bank, "--basis", "accepted", "--escrow-released", "0", "--bond-returned", "0", "--bond-slashed", "0"]);
}

// ---- discoverability (launch blocker 12 item 10): the home screen, status, help, ask, asp.yaml and the shell shim ----

/** The nearest asp.yaml from here upwards, or undefined. */
function findAspYaml(cwd: string): string | undefined {
  let dir = resolve(cwd);
  for (let i = 0; i < 25; i++) {
    const f = join(dir, "asp.yaml");
    if (existsSync(f)) return f;
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
  return undefined;
}
const trustedYamlPath = (home: string) => join(home, "trusted-asp-yaml.json");
const yamlHash = (text: string) => createHash("sha256").update(text).digest("hex");
function readTrustedYaml(home: string): string[] { try { return JSON.parse(readFileSync(trustedYamlPath(home), "utf8")) as string[]; } catch { return []; } }
function trustYaml(home: string, text: string): void {
  const have = readTrustedYaml(home);
  if (have.includes(yamlHash(text))) return;
  mkdirSync(home, { recursive: true });
  writeFileSync(trustedYamlPath(home), JSON.stringify([...have, yamlHash(text)].slice(-50), null, 2) + "\n");
}

/**
 * The project's asp.yaml as defaults for a session: a bare `asp run` starts the runtime the file names, and a setting the command line does not give comes from the file. The one setting
 * that widens what an agent may reach, allow-network, is used only from a file you have trusted (asp trust, or asp init, which wrote it), so a cloned repository cannot grant itself the network.
 */
function withAspYaml(home: string, pkg: string | undefined, v: Values, io: Io): { pkg: string | undefined; v: Values } {
  if (v.headless || (pkg && !SESSION_RUNTIMES[pkg])) return { pkg, v };
  const file = findAspYaml(io.cwd);
  if (!file) return { pkg, v };
  const text = readTextFile(file);
  const { values, errors } = parseAspYaml(text);
  if (errors.length) throw new UsageError(`${file}: ${errors.join("; ")}`);
  const runtime = pkg ?? (values.runtime as string | undefined);
  if (!runtime) return { pkg, v };
  if (!SESSION_RUNTIMES[runtime]) throw new UsageError(`${file}: runtime ${runtime} is not one asp run can start (${Object.keys(SESSION_RUNTIMES).join(", ")})`);
  const merged: Record<string, unknown> = { ...v };
  for (const [k, val] of Object.entries(values)) {
    if (k === "runtime" || merged[k] !== undefined) continue;
    if (k === "allow-network" && !readTrustedYaml(home).includes(yamlHash(text))) {
      throw new Error(`${file} asks for network access to ${(val as string[]).join(", ")}, and you have not trusted this file. If you wrote it or have read it: asp trust ${relative(io.cwd, file) || "asp.yaml"}`);
    }
    merged[k] = k === "ask-match" ? val : Array.isArray(val) ? val.join(",") : typeof val === "number" ? String(val) : val;
  }
  io.err(`  using ${relative(io.cwd, file) || "asp.yaml"}`);
  return { pkg: runtime, v: merged as Values };
}

/** asp init: a starter asp.yaml in this folder (trusted, since you just made it). */
function initCmd(home: string, io: Io): number {
  const file = join(io.cwd, "asp.yaml");
  if (existsSync(file)) throw new Error("asp.yaml already exists here; edit it, or delete it and run asp init again");
  writeFileSync(file, STARTER_ASP_YAML);
  trustYaml(home, STARTER_ASP_YAML);
  io.out("wrote asp.yaml: now a bare `asp run` starts the runtime it names. asp help asp-yaml explains the settings");
  return 0;
}

/** asp trust [asp.yaml]: you have read this file and accept what it asks for (the network hosts). It is trusted as it is now: change it and it must be trusted again. */
function trustCmd(home: string, file: string | undefined, io: Io): number {
  const path = file ? resolve(io.cwd, file) : findAspYaml(io.cwd);
  if (!path || !existsSync(path)) throw new UsageError("asp trust <asp.yaml>   (no asp.yaml found here or above)");
  const text = readFileSync(path, "utf8");
  const { values, errors } = parseAspYaml(text);
  if (errors.length) throw new UsageError(`${path}: ${errors.join("; ")}`);
  trustYaml(home, text);
  const hosts = values["allow-network"] as string[] | undefined;
  io.out(`trusted ${path}${hosts?.length ? `: agents started with it may reach ${hosts.join(", ")}` : " (it asks for no network access)"}`);
  return 0;
}

function homeState(home: string, io: Io): HomeState {
  const cfg = readJoinConfig(home);
  const sessions = sessionsOf(home);
  const soon = Object.values(readStanding(home)).find((j) => { const left = Date.parse(j.expiresAt) - Date.now(); return left > 0 && left < 86_400_000; });
  return { joined: !!cfg, tenant: cfg?.tenant, agent: cfg?.identities?.agent.split(":").pop(), running: sessions.filter((s) => !s.end).length, sessions: sessions.length, standingEndingSoon: soon?.agent.split(":").pop(), hasYaml: !!findAspYaml(io.cwd) };
}

/** `asp` with nothing after it: the everyday commands and what to type next. Reads only files on this machine, so it is instant. */
function homeCmd(home: string, io: Io): number {
  for (const l of homeText(homeState(home, io))) io.out(l);
  return 0;
}

/**
 * asp credits: where your credits are, when you ask. Credits are bookkeeping behind the scenes (docs/credits-and-reputation.md): a running session never mentions them, and this is the one place a person
 * sees them, as a short list for the saved login's person, agent and bank, and what is locked in the jobs of open standing jobs. The same numbers `evals/credit-ledger.mjs` watches during a long run.
 */
async function creditsShow(home: string, io: Io): Promise<number> {
  let ids: { me: string; agent: string; bank: string } | undefined, tenant = "you";
  try { const raw = JSON.parse(readFileSync(joinConfigPath(home), "utf8")); ids = raw.identities; tenant = raw.tenant ?? tenant; } catch { /* not joined */ }
  if (!ids) throw new Error("no identities saved here yet: asp join makes them");
  const run = async (args: string[]) => {
    const out: string[] = [], err: string[] = [];
    const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), env: io.env, cwd: io.cwd });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  const contracts = [...new Set([...Object.values(readStanding(home)).map((j) => j.contract), ...rememberedJobs(home)])];
  const snap = await snapshotCredits(run, { entities: [{ name: "you", did: ids.me }, { name: "agent", did: ids.agent }, { name: "bank", did: ids.bank }], contracts });
  const agentName = ids.agent.split(":").slice(-1)[0];
  io.out("Credits (accounting entries, not money)");
  io.out(`  you (${tenant})`.padEnd(24) + String(snap.balances.you));
  io.out(`  ${agentName}`.padEnd(24) + String(snap.balances.agent));
  io.out("  bank".padEnd(24) + String(snap.balances.bank));
  io.out(`  locked in open jobs: ${snap.escrow} in escrow, ${snap.bond} as bond`);
  io.out(`  total`.padEnd(24) + String(snap.total));
  return 0;
}

/** The jobs this home made (a contract id each), so `asp credits` can say what is locked in the ones still open. A short list; the log is the record. */
function rememberJob(home: string, contract: string): void {
  try {
    const f = join(home, "jobs.json");
    const list: string[] = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : [];
    if (!list.includes(contract)) writeFileSync(f, JSON.stringify([...list, contract].slice(-200)) + "\n");
  } catch { /* nothing depends on it */ }
}
function rememberedJobs(home: string): string[] {
  try { return JSON.parse(readFileSync(join(home, "jobs.json"), "utf8")); } catch { return []; }
}

/** asp status: who you are, what is running, what is waiting for you, and what to do next. It asks the service and the log, and says so when it cannot. */
async function statusCmd(home: string, io: Io): Promise<number> {
  const s = homeState(home, io);
  const cfg = readJoinConfig(home);
  if (!cfg) { io.out("You have not joined yet.\nNext:\n  asp join"); return 0; }
  io.out(`${cfg.tenant} on ${cfg.service}${s.agent ? `; default agent ${s.agent}` : ""}`);
  const next: string[] = [];
  try {
    const res = await fetchRetry(new URL("account", cfg.service + "/"), { headers: { authorization: `Bearer ${cfg.token}` } });
    const a = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !a?.ok) io.out(`  service: answered ${res.status}${res.status === 401 ? " (your token was refused: asp join --again)" : ""}`);
    else {
      const rq = Number(a.tenant?.recordQuota) || 0, used = Number(a.usage?.records) || 0;
      io.out(`  service: reachable; ${used}${rq ? ` of ${rq}` : ""} record(s) written`);
      // A heads-up before the account is full, so it is never a surprise (T16): a session still runs when it is full, but its reports then wait.
      if (rq && used >= rq * 0.9) next.push(`your account is ${used >= rq ? "full" : "nearly full"} (${used} of ${rq} records): ask the operator to raise the limit (the contact is in the Terms); your agents keep running meanwhile`);
      const waitingReports = outboxWaiting(home);
      if (waitingReports) io.out(`  ${waitingReports} report(s) from earlier sessions are waiting to be sent; they go by themselves at your next session`);
      for (const i of (a.identities ?? []) as { did: string; recovery: string }[]) if (i.recovery === "none" || i.recovery === "key-only") next.push(`${i.did.split(":").slice(-1)[0]} has no key recovery${i.recovery === "key-only" ? " (key-only: no sponsor)" : ""}: asp identity backup ${i.did}`);
      if (a.starter?.available) next.push("starter credits are waiting: asp account starter");
    }
  } catch (e) { io.out(`  service: not reachable now (${(e as Error).message.slice(0, 60)}); what follows is from this machine`); }
  const sessions = sessionsOf(home);
  const running = sessions.filter((x) => !x.end);
  if (running.length) { io.out(`  running: ${running.length}`); for (const r of running.slice(0, 5)) io.out(`    ${r.start.sid}  ${r.start.runtime}  started ${ago(r.start.at)}  ${r.start.purpose.slice(0, 40)}`); next.unshift("asp stop   (ends it; a session with no end recorded may just have had its window closed)"); }
  else io.out("  running: nothing");
  const last = sessions.find((x) => x.end);
  if (last?.end) io.out(`  last session: ${last.start.runtime}, ${ago(last.end.at)}, ${last.end.calls} call(s), ${last.end.refused.length} refused`);
  try {
    const waiting = await waitingApprovals(home);
    io.out(`  waiting for your yes: ${waiting.length || "nothing"}`);
    for (const w of waiting.slice(0, 5)) io.out(`    ${w.n}  ${w.question.slice(0, 70)}`);
    if (waiting.length) next.unshift("asp approvals   (then approve or refuse)");
  } catch { io.out("  waiting for your yes: could not read the log now"); }
  const standing = Object.values(readStanding(home));
  if (standing.length) io.out(`  standing jobs: ${standing.length}, the next ends ${standing.map((j) => j.expiresAt).sort()[0].slice(0, 10)}`);
  for (const n of nextSteps({ ...s, running: running.length })) if (!next.includes(n)) next.push(n);
  if (next.length) { io.out("Next:"); for (const n of next) io.out(`  ${n}`); }
  return 0;
}

/** asp help | asp help <topic> | asp help <words to search> | asp help all (the full reference). */
function helpCmd(args: string[], io: Io): number {
  if (!args.length) {
    io.out("Agent Social help");
    io.out("");
    for (const [c, d] of EVERYDAY) io.out(`  ${c.padEnd(24)}${d}`);
    io.out("");
    io.out("Topics (asp help <topic>):");
    for (const t of TOPICS) io.out(`  ${t.name.padEnd(12)}${t.title}`);
    io.out("");
    io.out("asp help <words> searches the topics. asp help all prints the complete reference. The same text is at /help on the service.");
    return 0;
  }
  const exact = args.length === 1 ? topicNamed(args[0]) : undefined;
  const found = exact ? [exact] : searchTopics(args.join(" ")).slice(0, 3);
  if (!found.length) {
    // A command with no topic of its own: its entries in the command catalogue (docs/commands.json, the same text as `asp help all` and docs/commands.md), so `asp help budget` answers what `asp budget --help` points at.
    const word = args[0].toLowerCase().replace(/^asp\s+/, "");
    try {
      const cat = JSON.parse(readFileSync(new URL("../../../docs/commands.json", import.meta.url), "utf8")) as { groups: { commands: { command: string; description: string }[] }[] };
      const rows = cat.groups.flatMap((g) => g.commands).filter((c) => { const t = c.command.toLowerCase().split(/\s+/); return t[0] === "asp" && (t[1] === word || t.slice(1, 4).includes(word)); });
      if (rows.length) { io.out(`asp ${word}`); for (const r of rows.slice(0, 12)) { io.out(`  ${r.command}`); io.out(`    ${r.description}`); } io.out(""); io.out("(the full reference: asp help all)"); return 0; }
    } catch { /* no catalogue next to the program: fall through to the topic list */ }
  }
  if (!found.length) { io.out(`nothing in the help matches "${args.join(" ")}". Topics: ${TOPICS.map((t) => t.name).join(", ")}`); return 1; }
  for (const t of found) { io.out(`${t.title}`); for (const l of t.body) io.out(`  ${l}`); io.out(""); }
  if (!exact && found.length === 3) io.out("(the three best matches; asp help <topic> shows one)");
  return 0;
}

/**
 * asp ask "<what you want>" [--yes]: fixed rules from words to a command, no model. It shows the command it understood first and asks before running it; a command that cannot be undone
 * (closing an account, ending a standing job) it only shows. Without a terminal to answer on, it shows the command and stops unless --yes.
 */
async function askCmd(home: string, text: string, v: Values, io: Io): Promise<number> {
  if (!text.trim()) throw new UsageError("asp ask \"<what you want>\"   for example: asp ask \"stop what is running\"");
  const r = askToCommand(text, { tenant: readJoinConfig(home)?.tenant });
  if (!r) {
    io.out("I did not understand that, and I only follow fixed rules. Try asking differently, or search the help:");
    for (const t of searchTopics(text).slice(0, 3)) io.out(`  asp help ${t.name}   ${t.title}`);
    io.out("  asp help   lists the topics");
    return 1;
  }
  // "How do I ..." asks how, not to do it (found in the owner's live walkthrough: "how do I stop a session" offered to run `asp stop`, which would have ended a running session): the command is shown, never offered.
  if (/^\s*how\b/i.test(text) && !v.yes && r.complete) {
    io.out(`To do that, run:  ${shown(r.args)}`);
    const t = searchTopics(text)[0];
    if (t) io.out(`  more: asp help ${t.name}   ${t.title}`);
    return 0;
  }
  io.out(`I read that as:  ${shown(r.args)}`);
  if (!r.complete) { io.out("  it still needs your details (the <...> parts). Fill them in and run it yourself."); return 0; }
  if (r.risk === "destructive") { io.out("  that cannot be undone, so asp ask only shows it. Run it yourself if you mean it."); return 0; }
  let go = !!v.yes;
  if (!go) {
    let answer: string | undefined;
    if (io.ask) answer = await io.ask("Run it? [y/N] ");
    else if (process.stdin.isTTY) {
      const rl = (await import("node:readline/promises")).createInterface({ input: process.stdin, output: process.stderr });
      try { answer = await rl.question("Run it? [y/N] "); } finally { rl.close(); }
    } else { io.out("  (not run: there is no one here to answer. Add --yes to run it.)"); return 0; }
    go = /^y/i.test(answer ?? "");
  }
  if (!go) { io.out("  not run"); return 0; }
  return await main(v.home ? ["--home", v.home, ...r.args] : r.args, io);
}

/** asp shim bash|zsh|powershell: a script for your shell's startup file (completion, and `claude` starting a governed session). asp never edits your startup files itself. */
function shimCmd(shell: string | undefined, io: Io): number {
  const script = shell ? shimScript(shell) : undefined;
  if (!script) throw new UsageError("usage: asp shim bash|zsh|powershell   (asp help shim)");
  io.out(script.replace(/\n$/, ""));
  return 0;
}

// ---- standing jobs and the history of governed sessions, kept on this machine (prompts stay private) ----
const standingKey = (agent: string, scopes: string[], hosts: string[], gate: string[] = []) => createHash("sha256").update(JSON.stringify(gate.length ? [agent, [...scopes].sort(), [...hosts].sort(), [...gate].sort()] : [agent, [...scopes].sort(), [...hosts].sort()])).digest("hex").slice(0, 16);

interface SessionStart { t: "start"; /** The process of `asp run`, so a session whose process has gone without an end record can be called interrupted. */ pid?: number; sid: string; contract: string; at: string; runtime: string; agent: string; me: string; bank: string; purpose: string; scopes: string[]; hosts: string[] }
interface SessionEnd { t: "end"; sid: string; contract: string; at: string; state: string; calls: number; refused: string[]; tokens: number; exitCode: number; stopped?: string; /** This session's own run log (a standing job has one per session). */ runLog?: string }
const sessionIndexPath = (home: string) => join(home, "runs.ndjson");
function sessionIndexAdd(home: string, rec: SessionStart | SessionEnd): void {
  mkdirSync(home, { recursive: true });
  appendFileSync(sessionIndexPath(home), JSON.stringify(rec) + "\n");
}
/** Every governed session, newest first, with its end if it has one. A start with no end is running (or its terminal was closed). */
function sessionsOf(home: string): { start: SessionStart; end?: SessionEnd }[] {
  if (!existsSync(sessionIndexPath(home))) return [];
  const bySid = new Map<string, { start: SessionStart; end?: SessionEnd }>();
  for (const line of readFileSync(sessionIndexPath(home), "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as SessionStart | SessionEnd;
      if (r.t === "start") bySid.set(r.sid, { start: r });
      else if (bySid.has(r.sid)) bySid.get(r.sid)!.end = r;
    } catch { /* a damaged line is skipped */ }
  }
  return [...bySid.values()].sort((a, b) => b.start.at.localeCompare(a.start.at));
}
/**
 * Every session of this machine, newest first, from the ASP home AND from <home>/local, where \`asp run --local\` keeps its own index; each entry says where it lives (\`src\`), because its stop file, its run log and its log are
 * there. Found in the owner's first real run: a home that already held old sessions never looked at the local index (it was a fallback for an EMPTY home), so tonight's sessions were not listed, not found by id, and
 * \`asp live report\` showed an old run.
 */
/** The environment for reading a --local session's records: the local log only, never the service of a saved login or of ASP_LOG_URL (a local session is recorded in <home>/local; read through a hosted login it showed no records). */
function localOnlyEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv { const e: NodeJS.ProcessEnv = { ...env }; delete e.ASP_LOG_URL; delete e.ASP_LOG_TOKEN; return e; }
/** The identities `asp run --local` made on this machine (<home>/local/local-identities.json), if any. */
function localIdentities(home: string): { me: string; agent: string; bank: string } | undefined { try { return JSON.parse(readFileSync(join(home, "local", "local-identities.json"), "utf8")); } catch { return undefined; } }

function sessionsAll(home: string): { start: SessionStart; end?: SessionEnd; src: string }[] {
  const mine = sessionsOf(home).map((x) => ({ ...x, src: home }));
  const isLocal = /[\\/]local[\\/]*$/.test(home);
  const localHome = join(home, "local");
  const local = !isLocal && existsSync(sessionIndexPath(localHome)) ? sessionsOf(localHome).map((x) => ({ ...x, src: localHome })) : [];
  const seen = new Set<string>();
  return [...mine, ...local].sort((a, b) => b.start.at.localeCompare(a.start.at)).filter((x) => (seen.has(x.start.sid) ? false : (seen.add(x.start.sid), true)));
}
const ago = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

function pidAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}
/**
 * asp trend [--days 7]: the same day-by-day and agent-by-agent (gap D8). asp today [--day YYYY-MM-DD | --since 24h] [--all]: what your agents did in a day, what was refused and why, what you answered, and whether anything is wrong (gap T14, docs/daily-view.md).
 * Read from this machine's session index and run logs, and said to be so.
 */
async function todayCmd(home: string, v: Values, io: Io, trend = false): Promise<number> {
  const sessions: DaySession[] = sessionsAll(home).map((s) => ({ start: s.start, ...(s.end ? { end: s.end } : { alive: !!s.start.pid && pidAlive(s.start.pid) }) }));
  const eventsOf = (s: DaySession) => {
    const p = s.end?.runLog;
    if (!p || !existsSync(p)) return undefined;
    const r = readRunLog(p);
    return r.ok ? r.events : undefined;
  };
  if (trend) { for (const l of renderTrend(buildTrend(sessions, eventsOf, Number(v.days ?? 7)))) io.out(l); return 0; }
  const period = periodOf({ day: v.day, since: v.since });
  const lines = renderToday(buildToday(sessions, eventsOf, period), { ...period, all: !!v.all });
  for (const l of lines) io.out(l);
  // How long the person took to answer approvals (T32): from the signed Checkpoints and their resolutions in the log.
  try {
    // The sessions of --local live in <home>/local and their records in its log: each home is read through its own log.
    const homes = [...new Set(sessionsAll(home).map((x) => x.src))];
    const recs: never[] = [];
    for (const h of homes.length ? homes : [home]) {
      try { recs.push(...((await (await openLog(h, h === home ? logEnv : localOnlyEnv(io.env))).log.since(0, 1_000_000)) as never[])); } catch { /* that log cannot be read now */ }
    }
    io.out(renderApprovalTimes(approvalTimes(recs, period.from, period.to, new Set(sessions.map((x) => x.start.contract)))));
  } catch { /* the log cannot be read now: the line is left out */ }
  // What the agents returned for what they cost, and who paid for their presence (DK388, CY12, CY15): from the log's signed records and this machine's token count (the last 14 days of wakes).
  const wakeRows = new DailyCeiling(join(home, "wakes.json")).report();
  const agents = [...new Set(wakeRows.map((r) => r.agent))];
  if (agents.length) {
    try {
      const log = (await openLog(home, logEnv)).log;
      const recs = (await log.since(0, 1_000_000)) as never[];
      io.out("");
      io.out("What your agents returned for what they cost (tokens from this machine's last 14 days of wakes, credits from the log):");
      for (const a of agents) {
        const mine = wakeRows.filter((r) => r.agent === a);
        const st = sponsorReturn(recs, a, { spent: mine.reduce((n, r) => n + r.tokens, 0), wakes: mine.reduce((n, r) => n + r.wakes, 0) }, (await log.reputationOf(a))?.tier ?? null);
        for (const l of renderSponsorReturn(st)) io.out(`  ${l}`);
      }
    } catch (e) { io.out(`(the return statement needs the log: ${(e as Error).message.slice(0, 80)})`); }
  }
  return 0;
}

/** asp runs [--all] | asp runs <id>: what your governed sessions did, and what was refused. */
async function runsCmd(home: string, id: string | undefined, v: Values, io: Io): Promise<number> {
  // `asp run --local` keeps its sessions under <ASP_HOME>/local: with none here, list those.
  const all = sessionsAll(home);
  if (!id && v["html-file"]) {
    // The sessions of this machine as one page (E8): what was asked, how it ended, what was refused.
    const rows = all.slice(0, v.all ? all.length : 200).map((x) => ({ sid: x.start.sid, at: x.start.at, runtime: x.start.runtime, agent: x.start.agent, purpose: x.start.purpose, state: x.end?.state ?? (x.start.pid && !pidAlive(x.start.pid) ? "interrupted" : "running?"), ...(x.end ? { calls: x.end.calls, tokens: x.end.tokens, exitCode: x.end.exitCode, ...(x.end.stopped ? { stopped: x.end.stopped } : {}), ...(x.end.runLog ? { runLog: x.end.runLog } : {}) } : {}), refused: x.end?.refused ?? [] }));
    writeFileSync(resolve(io.cwd, v["html-file"]), renderRunsHtml({ rows, generated: now(), machine: home }));
    io.out(`wrote ${v["html-file"]} (${rows.length} session(s))`);
    return 0;
  }
  if (!id) {
    if (!all.length) { io.out("no sessions yet: asp run claude-code --prompt \"...\" starts one"); return 0; }
    for (const s of all.slice(0, v.all ? all.length : 15)) {
      const state = s.end?.state ?? (s.start.pid && !pidAlive(s.start.pid) ? "interrupted" : "running?");
      io.out(`  ${s.start.sid}  ${ago(s.start.at).padEnd(11)} ${s.start.runtime.padEnd(11)} ${state.padEnd(9)} ${s.end ? `${s.end.calls} calls, ${s.end.refused.length} refused` : "no end recorded"}  ${s.start.purpose.slice(0, 50)}`);
    }
    if (!v.all && all.length > 15) io.out(`  ... ${all.length - 15} older (asp runs --all)`);
    // An example with a real id: "<id>" gets typed with the angle brackets, which the shell rejects (found in the owner's live run, step 3).
    io.out(`details: asp runs ${all[0].start.sid}   (any id from the list)`);
    return 0;
  }
  const hit = all.filter((s) => s.start.sid.startsWith(id));
  if (!hit.length) throw new Error(`no session starts with ${id}; asp runs lists them`);
  if (hit.length > 1) throw new Error(`${id} matches ${hit.length} sessions; give more characters`);
  const { start, end, src } = hit[0];
  const localSession = src !== home;
  home = src; // the log and the run logs of a session are where its index is
  io.out(`session ${start.sid}`);
  io.out(`  started   ${start.at} (${ago(start.at)}), ${start.runtime} as ${start.agent}`);
  io.out(`  task      ${start.purpose}`);
  io.out(`  mandate   ${start.scopes.join(", ")}${start.hosts.length ? `; network to ${start.hosts.join(", ")}` : "; the gateway refuses calls that reach the network"}  (standing job ${start.contract.slice(0, 19)}...)`);
  io.out(`  ended     ${end ? `${end.at} (${end.state}, exit ${end.exitCode})` : "no end recorded: still running, or the terminal was closed (asp stop <id> ends a running one)"}`);
  if (end) {
    io.out(`  calls     ${end.calls} judged, ${end.refused.length} refused, ${end.tokens} tokens`);
    for (const r of end.refused) io.out(`  refused   ${r}`);
    if (end.stopped) io.out(`  ${end.stopped}`);
  }
  // What the log itself holds for the job.
  try {
    const log = (await openLog(home, localSession ? localOnlyEnv(io.env) : logEnv)).log;
    const chain = await log.chain(start.contract);
    const actions = chain.length ? (await log.since(0, 100000)).filter((s) => s.record.type === "asp.action/v0.2" && (s.record.body as { contract?: string }).contract === start.contract) : [];
    const sets = actions.map((a) => a.record.body as { scopes_used?: string[]; blocked_attempts?: { scope: string; count: number }[]; assurance?: string });
    io.out(`  in the log ${chain.length} records on the standing job, ${actions.length} signed Action report(s) across its sessions${sets[0]?.assurance ? `, assurance ${[...new Set(sets.map((x) => x.assurance))].join("/")}` : ""}`);
    const used = [...new Set(sets.flatMap((x) => x.scopes_used ?? []))];
    if (used.length) io.out(`            scopes used: ${used.join(", ")}`);
  } catch (e) { io.out(`  in the log (not readable now: ${(e as Error).message.slice(0, 80)})`); }
  // This session's own run log when the session recorded it (S114); an older session falls back to the newest log of its job.
  const rl = end?.runLog && existsSync(end.runLog) ? end.runLog : findRunLog(home, start.contract);
  if (rl) io.out(`  run log   ${rl}  (on this machine; asp run-log show|verify reads it; asp run-log keep seals a copy on the service)`);
  return 0;
}

/** asp live preflight | report (live-run readiness): see live-cmd.ts. */
async function liveCommand(home: string, sub: string | undefined, v: Values, io: Io): Promise<number> {
  if (sub === "preflight") {
    const cfg = (() => { try { return JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as { identities?: { me?: string; agent?: string; bank?: string }; service?: string }; } catch { return undefined; } })();
    return await livePreflight({
      home, env: io.env, out: (l) => io.out(l),
      flags: { ...(v.local ? { local: true } : {}), ...(v.port ? { port: v.port } : {}), ...(v.runtime ? { runtime: v.runtime } : {}), ...(v["api-key-env"] ? { keyEnv: v["api-key-env"] } : {}), ...(v.provider ? { provider: v.provider } : {}), ...(v.model ? { model: v.model } : {}), ...(v["budget-usd"] ? { budgetUsd: v["budget-usd"] } : {}), ...(v["price-in"] ? { priceIn: v["price-in"] } : {}), ...(v["price-out"] ? { priceOut: v["price-out"] } : {}), ...(v.contract ? { contract: v.contract } : {}), ...(v.json ? { json: true } : {}), ...(cfg?.service && !io.env.ASP_LOG_URL ? { service: cfg.service } : {}) },
      stopAll: async (h) => await stopCmd(h, undefined, { all: true } as Values, { ...io, out: () => undefined, err: () => undefined }),
      mandateOf: async (contract) => { const chain = (await (await openLog(home, logEnv)).log.chain(contract)).filter((x) => x.record.type === "asp.mandate/v0.2"); const b = chain.at(-1)?.record.body as { scopes?: string[] } | undefined; return b ? { scopes: b.scopes ?? [] } : undefined; },
      identities: () => cfg?.identities,
    });
  }
  if (sub === "report") {
    const all = sessionsAll(home);
    const pick = v.session ? all.filter((s) => s.start.sid.startsWith(v.session!)) : all.slice(0, 1);
    if (!pick.length) throw new Error(v.session ? `no session starts with ${v.session}; asp runs lists them` : "no sessions yet: nothing to report");
    if (pick.length > 1) throw new Error(`${v.session} matches ${pick.length} sessions; give more characters`);
    const { start, end, src } = pick[0];
    // A session of --local is recorded in the local log (<home>/local), never on the service of a saved login: reading it through that login found no records ("0 signed Action reports", the owner's run of 2026-11-22).
    const localOnly = src !== home;
    const localEnv: NodeJS.ProcessEnv = { ...io.env }; delete localEnv.ASP_LOG_URL; delete localEnv.ASP_LOG_TOKEN;
    home = src; // the log, the run logs and the records of a session are where its index is
    const runLogPath = end?.runLog && existsSync(end.runLog) ? end.runLog : findRunLog(home, start.contract);
    let log: { records: number; actions: number } | undefined;
    let share: { actions: number; unprompted: number; permille: number } | undefined;
    try {
      const l = (await openLog(home, localOnly ? localEnv : logEnv)).log;
      const chain = await l.chain(start.contract);
      const actions = chain.length ? (await l.since(0, 100000)).filter((s) => s.record.type === "asp.action/v0.2" && (s.record.body as { contract?: string }).contract === start.contract) : [];
      log = { records: chain.length, actions: actions.length };
      share = await l.unpromptedShare(start.contract);
    } catch { /* the log could not be read: the report says what it has */ }
    const report = buildReport({ session: start, ...(end ? { end } : {}), ...(runLogPath ? { runLogPath } : {}), ...(log ? { log } : {}), ...(share ? { unprompted: share } : {}) });
    if (v.json) io.out(JSON.stringify(report, null, 2)); else { if (!v.session) io.out(`reporting the newest session, ${start.sid} (asp runs lists the others; asp live report --session <id> reports one of them)`); printReport(report, (l) => io.out(l)); }
    return report.runLog.chainOk === false ? 1 : 0;
  }
  if (sub === "verify-local") {
    const { verifyLocal, printVerify } = await import("./live-verify.ts");
    const r = await verifyLocal({ sessions: sessionsAll(home) as never, ...(v.session ? { session: v.session } : {}), ...(v.log ? { logDir: resolve(io.cwd, v.log) } : {}), ...(v["expect-assurance"] ? { expectAssurance: v["expect-assurance"] } : {}), ...(v["no-starter"] ? { noStarter: true } : {}), findRunLog });
    if (v.json) io.out(JSON.stringify(r, null, 2)); else printVerify(r, (l) => io.out(l));
    return r.ok ? 0 : 1;
  }
  throw new UsageError("asp live preflight [--api-key-env <VAR>] [--model <m>] --budget-usd <n> [--contract <id>] [--json], or asp live report [--session <id>] [--json], or asp live verify-local [--session <id>] [--log <dir>] [--expect-assurance <level>] [--no-starter] [--json]");
}

/** asp stop [<id>]: ends a running session from another window. The gateway sees the stop, refuses the agent's next request and ends the tool; the standing job stays. */
async function stopCmd(home: string, id: string | undefined, v: Values, io: Io): Promise<number> {
  // The sessions of the home and of <home>/local (asp run --local): each stop file goes where that session's gateway looks.
  const running = sessionsAll(home).filter((s) => !s.end);
  const pick = id ? running.filter((s) => s.start.sid.startsWith(id)) : running;
  if (!pick.length) { io.out(id ? `no running session starts with ${id}` : "nothing is running (asp runs lists sessions)"); return id ? 1 : 0; }
  // Stop everything at once (US1): one stop file per running session on this machine, whichever agent it is for; each gateway ends its own tool within seconds. The standing jobs stay.
  if (v.all) {
    if (id) throw new UsageError("asp stop --all stops every running session; give no id with it");
    for (const { start, src } of pick) { mkdirSync(src, { recursive: true }); writeFileSync(join(src, `stop-${start.sid}`), `${new Date().toISOString()}\n`); }
    io.out(`stopping ${pick.length} session${pick.length === 1 ? "" : "s"}: ${pick.map((s) => `${s.start.sid} (${s.start.agent})`).join(", ")}; each tool ends within a few seconds (the standing jobs stay; asp standing end ends those too)`);
    return 0;
  }
  if (pick.length > 1) { for (const s of pick) io.out(`  ${s.start.sid}  ${ago(s.start.at)}  ${s.start.purpose.slice(0, 50)}`); throw new Error("more than one session is running; asp stop <id>, or asp stop --all"); }
  const { start, src } = pick[0];
  mkdirSync(src, { recursive: true });
  writeFileSync(join(src, `stop-${start.sid}`), `${new Date().toISOString()}\n`);
  io.out(`stopping session ${start.sid}: its tool ends within a few seconds (the standing job stays; asp standing end ends that too)`);
  return 0;
}

/**
 * asp token create <name> [--days n] | list | revoke <name>: machine tokens for a CI job or a scheduled task (launch blocker 12, headless runs). A machine token can read your account and
 * write records, so a job can run its agent, but it cannot make tokens, claim credits, export or close the account, and it expires (90 days unless you say). Shown once; only a hash is kept.
 */
async function tokenCmd(sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const url = io.env.ASP_LOG_URL, token = io.env.ASP_LOG_TOKEN;
  if (!url || !token) throw new Error("you have not joined yet: run asp join first (a machine token is made with your own login)");
  const base = url.endsWith("/") ? url : url + "/";
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetchRetry(new URL(path, base), { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" } });
    const body = (await res.json().catch(() => undefined)) as any;
    if (!res.ok || !body?.ok) throw new Error(body?.error?.message ?? `the service answered ${res.status}`);
    return body;
  };
  if (sub === "create") {
    const name = rest[0];
    if (!name) throw new UsageError("asp token create <name> [--days n]   (a name like ci or nightly)");
    const r = await call("account/tokens", { method: "POST", body: JSON.stringify({ name, ...(v.days ? { days: Number(v.days) } : {}) }) });
    io.out(`machine token ${r.name}, valid until ${r.expiresAt.slice(0, 10)}; shown once, keep it as a secret:`);
    io.out(r.token);
    io.out("use it as ASP_LOG_TOKEN in the job (with ASP_LOG_URL=" + url + "); revoke it with: asp token revoke " + r.name);
    return 0;
  }
  if (sub === "revoke") {
    if (!rest[0]) throw new UsageError("asp token revoke <name>");
    await call(`account/tokens/${encodeURIComponent(rest[0])}`, { method: "DELETE" });
    io.out(`revoked ${rest[0]}: it stops working at once`);
    return 0;
  }
  if (!sub || sub === "list") {
    const r = await call("account/tokens");
    if (!r.tokens.length) { io.out("no machine tokens: asp token create <name>"); return 0; }
    for (const t of r.tokens) io.out(`  ${t.name.padEnd(16)} ${t.revoked ? `revoked ${t.revoked.slice(0, 10)}` : t.active ? `until ${t.expiresAt.slice(0, 10)}` : `expired ${t.expiresAt.slice(0, 10)}`}`);
    return 0;
  }
  throw new UsageError("usage: asp token create <name> [--days n] | list | revoke <name>");
}

/**
 * asp agent add <name> [--purpose <text>] | list | use <name>: your agents on the service (launch blocker 12). Each is its own identity in your namespace, sponsored by you, with its
 * own key on this machine; `asp run <runtime> --agent <name>` runs it, and `use` makes one the default. An agent whose key is lost is recovered by you, its sponsor.
 */
/**
 * asp agent remove <name or did> [--reason <text>] [--yes] (register row T7; spec-delta S380): retires an agent. Without --yes it only says what will happen and what to back up first and changes nothing. With --yes the agent
 * signs its own `identity_retirement` (the Registry's record): from then on the log takes no new Contract, Bond, Mandate, Proposal or purchase for it, its page says retired, and everything it did stays in the log.
 * Its keys, its package and its run logs stay on this machine (asp account export keeps them; asp account close deletes the whole account).
 */
async function agentRemove(home: string, target: string | undefined, v: Values, io: Io): Promise<number> {
  if (!target) throw new UsageError("usage: asp agent remove <name or did> [--reason <text>] [--yes]");
  let did = target;
  if (!target.startsWith("did:")) {
    const cfg = readJoinConfig(home);
    if (!cfg) throw new UsageError("give the agent's DID, or run asp join so a name can be resolved");
    const fetched = (await (await fetchRetry(new URL("account", cfg.service + "/"), { headers: { authorization: `Bearer ${cfg.token}` } })).json().catch(() => undefined)) as { ok?: boolean; namespace?: { domain: string } } | undefined;
    if (!fetched?.ok || !fetched.namespace) throw new Error("could not read your account from the service to resolve the name: give the DID instead");
    did = didFor(fetched.namespace.domain, cfg.tenant, "agent", target);
  }
  const signer = new Keystore(home).forDid(did);
  if (!signer) throw new Error(`no key for ${did} on this machine: only the agent itself retires its identity (a sponsor with the agent's recovery can first issue a new key: asp identity recover)`);
  const local = await openLog(home, logEnv);
  const passport = await local.log.passport(did);
  if (!passport) throw new Error(`${did} has no passport in the log this machine uses`);
  const reason = v.reason ?? "the sponsor removed the agent";
  io.out(`${v.yes ? "removing" : "this would remove"} the agent ${did}:`);
  io.out("  ends:      new jobs, bonds, Mandates, proposals and purchases for it are refused by the log; its page says retired");
  io.out("  stays:     everything it did (the log is permanent and public); its keys, package and run logs on this machine; its past certificates until they expire");
  io.out("  back up first: asp account export (keys, packages, commons entries and sealed run logs); a package you want to keep: asp pack --agent <did> --out <folder>");
  io.out("  to stop a job already running: asp market revoke --contract <id> (a retired agent does not finish it by itself)");
  if (!v.yes) { io.out("nothing changed. Run it again with --yes to remove the agent."); return 0; }
  const rec = createRecord({ type: "registry_act" as never, issuer: did, subject: null, prev: null, body: { act: "identity_retirement", holder: did, reason }, issued_at: now() }, signer);
  const res = await local.append(rec);
  io.out(`removed ${did} (record ${res.id}, log seq ${res.seq}); asp registry lookup ${did} shows it as retired`);
  return 0;
}

async function agentCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  if (sub === "remove") return await agentRemove(home, rest[0], v, io);
  const cfg = readJoinConfig(home);
  if (!cfg?.identities) throw new Error("you have not joined yet: run asp join first");
  const env = { ...io.env, ASP_LOG_URL: cfg.service, ASP_LOG_TOKEN: cfg.token };
  const acct = (await (await fetchRetry(new URL("account", cfg.service + "/"), { headers: { authorization: `Bearer ${cfg.token}` } })).json().catch(() => undefined)) as any;
  if (!acct?.ok || !acct.namespace) throw new Error("could not read your account from the service");
  const domain = acct.namespace.domain as string;
  const short = (did: string) => did.split(":").slice(-1)[0];
  const nameOk = (n: string | undefined): n is string => !!n && /^[a-z0-9][a-z0-9-]{0,31}$/.test(n);
  if (sub === "add") {
    const name = rest[0];
    if (!nameOk(name)) throw new UsageError("asp agent add <name>: lower-case letters, digits and hyphens, up to 32");
    const out: string[] = [], err: string[] = [];
    const code = await main(["identity", "new", "--kind", "agent", "--name", name, "--sponsor", cfg.identities.me, "--purpose", v.purpose ?? `Agent ${name}`], { out: (l) => out.push(l), err: (l) => err.push(l), env, cwd: io.cwd });
    if (code) throw new Error((err.join("\n") || out.join("\n")).trim().slice(0, 300));
    io.out(`added agent ${name}: ${didFor(domain, cfg.tenant, "agent", name)}`);
    io.out(`  run it:    asp run claude-code --agent ${name} --prompt "..."`);
    io.out(`  default:   asp agent use ${name}`);
    io.out("  its key is on this machine; if it is lost you, its sponsor, can issue a new one (asp identity recover <did> --by-sponsor)");
    return 0;
  }
  if (sub === "use") {
    const name = rest[0];
    if (!nameOk(name)) throw new UsageError("asp agent use <name>");
    const did = didFor(domain, cfg.tenant, "agent", name);
    const local = await openLog(home, { ...logEnv, ...env });
    if (!(await local.log.passport(did))) throw new Error(`no agent called ${name}; asp agent list shows yours`);
    writeFileSync(joinConfigPath(home), JSON.stringify(joinConfigForDisk({ ...cfg, identities: { ...cfg.identities, agent: did } } as JoinConfig), null, 2) + "\n", { mode: 0o600 });
    io.out(`${name} is now the agent asp run uses by default`);
    return 0;
  }
  if (sub && sub !== "list") throw new UsageError("usage: asp agent add <name> [--purpose <text>] | list | use <name> | remove <name or did> [--reason <text>] [--yes]");
  const keys = new Keystore(home);
  const sessions = sessionsOf(home);
  const standing = Object.values(readStanding(home));
  const agents = ((acct.identities ?? []) as { did: string; kind?: string; recovery: string }[]).filter((i) => i.kind === "agent" || i.did.startsWith(namespaceOf(domain, cfg.tenant).agentPrefix));
  if (!agents.length) { io.out("no agents yet: asp agent add <name>"); return 0; }
  for (const a of agents) {
    const mine = sessions.filter((s) => s.start.agent === a.did);
    const last = mine[0];
    const job = standing.filter((j) => j.agent === a.did).sort((x, y) => y.expiresAt.localeCompare(x.expiresAt))[0];
    // Three lines per agent: its name, its identity address (what other commands and other people use), and its key (which key, never the secret itself) and use.
    const held = keys.entriesFor(a.did).map((e) => /#(key-\d+)$/.exec(e.kid)?.[1] ?? e.kid);
    io.out(`  ${short(a.did)}${a.did === cfg.identities.agent ? "  (default)" : ""}`);
    io.out(`      identity  ${a.did}`);
    io.out(`      key       ${held.length ? `here on this machine (${held.join(", ")}); the secret is never shown` : "NOT ON THIS MACHINE"}; ${a.recovery === "sponsor" ? "recoverable by you" : a.recovery === "key-only" ? "not recoverable: key-only, no sponsor" : a.recovery}`);
    io.out(`      sessions  ${mine.length}${last ? `, last ${ago(last.start.at)}` : ""}${job ? `; standing job until ${job.expiresAt.slice(0, 10)}` : ""}`);
  }
  io.out(`${agents.length} agent(s); asp agent add <name> makes another`);
  return 0;
}

/**
 * asp approvals [approve|refuse [<n>]]: the calls your agents are waiting to make that need your yes (a gate in the Mandate: asp run --ask commands). Answer from here, in another
 * window from the session, or inline when the session asks you. Your answer is signed with your key and goes in the log.
 */
/**
 * Which gated shell commands of a job under a contract the person is asked about (gap T21): by default the risky ones (the gateway path's list), every command with --ask commands, or the ones
 * --ask-match names; and never an exact command they said "always" to (asp approvals always). The signed gate stays the ceiling.
 */
function commandFilterFor(v: Values, home: string, agent: string): (command: string) => "ask" | "remembered" | "no-match" {
  const askTokens = (v.ask ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const patterns = askTokens.includes("commands") ? [] : [...(askTokens.includes("risky") || !v["ask-match"]?.length ? ["risky"] : []), ...(v["ask-match"] ?? [])];
  let compiled: RegExp[] = [];
  try { compiled = compilePatterns(patterns); } catch (e) { throw new UsageError((e as Error).message); }
  const file = join(home, "always-allow.json");
  return (cmd) => askAbout(cmd, { ...(compiled.length ? { patterns: compiled } : {}), remembered: readAlways(file)[agent] ?? [] });
}

/** The commands the person said "always" to, per agent (gap U15): a file in the ASP home the gateway reads at each decision. */
function readAlways(file: string): AlwaysAllow { try { return JSON.parse(readFileSync(file, "utf8")) as AlwaysAllow; } catch { return {}; } }
function writeAlways(file: string, a: AlwaysAllow): void { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(a, null, 2) + "\n"); }

/**
 * Closes a Checkpoint nobody can answer any more: its time ran out and the session that raised it is gone (stopped with asp stop, its window closed, a crash). The performer signs the
 * expiry, as the approval server does while it is alive. Without this the job stays in Checkpoint (found in the long-horizon run), `asp approvals` lists a request that cannot count, and every
 * later approval waits behind it. Returns whether it closed one.
 */
async function reapExpiredCheckpoint(home: string, contract: string): Promise<boolean> {
  const local = await openLog(home, logEnv);
  if ((await local.log.chainInfo(contract))?.state !== "Checkpoint") return false;
  const chain = await marketChain(local.log, contract);
  const at = chain.map((x) => x.record.type).lastIndexOf("asp.checkpoint/v0.2");
  if (at < 0) return false;
  const cp = chain[at];
  const resolved = chain.slice(at + 1).some((x) => x.record.type === "asp.attestation/v0.2" && (x.record.body as { kind?: string; about?: string }).kind === "checkpoint_resolution" && (x.record.body as { about?: string }).about === cp.id);
  const expires = Date.parse((cp.record.body as { expires?: string }).expires ?? "");
  if (resolved || !Number.isFinite(expires) || Date.now() < expires + 1000) return false;
  const performer = ((await local.log.get(contract))!.record.body as { performer: string }).performer;
  const signer = new Keystore(home).forDid(performer);
  if (!signer) return false;
  const expired = createRecord({
    type: "attestation", issuer: performer, subject: contract, prev: chain.at(-1)!.id, issued_at: now(),
    body: { kind: "checkpoint_resolution", about: cp.id, verdict: "expired" },
  }, signer);
  await local.append(expired);
  return true;
}

/** The calls waiting for the person's answer, from the standing jobs' chains in the log. */
async function waitingApprovals(home: string): Promise<{ n: number; contract: string; checkpoint: string; question: string; action: string; principal: string }[]> {
  const contracts = [...new Set(Object.values(readStanding(home)).map((j) => j.contract))];
  for (const c of contracts) { try { await reapExpiredCheckpoint(home, c); } catch { /* the next look tries again */ } }
  const local = await openLog(home, logEnv);
  const open: { n: number; contract: string; checkpoint: string; question: string; action: string; principal: string }[] = [];
  for (const c of contracts) {
    if ((await local.log.chainInfo(c))?.state !== "Checkpoint") continue;
    const chain = await marketChain(local.log, c);
    const last = [...chain].reverse().find((x) => x.record.type === "asp.checkpoint/v0.2");
    if (!last) continue;
    const b = last.record.body as { question?: string; proposed_action?: string };
    const principal = ((await local.log.get(c))!.record.body as { principal: string }).principal;
    open.push({ n: open.length + 1, contract: c, checkpoint: last.id, question: b.question ?? "", action: b.proposed_action ?? "", principal });
  }
  return open;
}

async function approvalsCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const cfg = readJoinConfig(home);
  if (sub === "always" || sub === "forget") {
    // The exact commands you answered "a" (always) to, per agent: listed here, and removed with forget <n> or forget all.
    const file = join(home, "always-allow.json");
    const all = readAlways(file);
    const flat = Object.entries(all).flatMap(([agent, list]) => list.map((r) => ({ agent, ...r })));
    if (sub === "always") {
      if (!flat.length) { io.out("no command is allowed for always (answer a at a prompt to allow one)"); return 0; }
      flat.forEach((r, i) => io.out(`  ${i + 1}  ${r.agent.split(":").slice(-1)[0]}  ${r.command.slice(0, 100)}  (${r.at.slice(0, 10)})`));
      io.out("asp approvals forget <n> | all   takes them back");
      return 0;
    }
    if (!rest[0]) throw new UsageError("usage: asp approvals forget <n> | all");
    const drop = rest[0] === "all" ? flat : flat.filter((_, i) => String(i + 1) === rest[0]);
    if (!drop.length) throw new Error(`no remembered command numbered ${rest[0]}`);
    for (const d of drop) all[d.agent] = (all[d.agent] ?? []).filter((r) => r.hash !== d.hash);
    writeAlways(file, all);
    io.out(`forgot ${drop.length} command(s); they will be asked about again`);
    return 0;
  }
  const open = await waitingApprovals(home);
  if (!sub || sub === "list") {
    if (!open.length) { io.out("nothing is waiting for your answer"); return 0; }
    for (const o of open) io.out(`  ${o.n}  ${o.question}\n       ${o.action}`);
    io.out("answer with: asp approvals approve [n]  or  asp approvals refuse [n]");
    return 0;
  }
  if (sub !== "approve" && sub !== "refuse") throw new UsageError("usage: asp approvals [list] | approve [<n>] [--always] | refuse [<n>]");
  const pick = rest[0] ? open.filter((o) => String(o.n) === rest[0]) : open;
  if (!pick.length) throw new Error(rest[0] ? `no waiting approval numbered ${rest[0]}` : "nothing is waiting for your answer");
  if (pick.length > 1) { for (const o of open) io.out(`  ${o.n}  ${o.question}`); throw new Error("more than one is waiting; asp approvals approve <n>"); }
  const o = pick[0];
  // "Always" from the contract path (T21): asp approvals approve <n> --always allows this exact command for this agent from now on, as answering a at the prompt does. Only a shell command shown whole is remembered:
  // not cut short, nothing masked, and a scope that is a command (shell.exec, tests.run); anything else is approved this once and says why it was not remembered.
  let remembered: string | undefined;
  if (v.always) {
    if (sub !== "approve") throw new UsageError("--always goes with approve: asp approvals approve <n> --always");
    const m = /^May (\S+) run .* \((shell\.exec|tests\.run)\)\?$/.exec(o.question);
    if (!m) remembered = "not remembered: only a shell command is remembered";
    else if (!o.action || o.action.endsWith("...") || o.action.includes("[redacted]")) remembered = "not remembered: the command was cut short or had secret-looking text masked, so what you read is not the whole command";
    else {
      const file = join(home, "always-allow.json");
      const all = readAlways(file);
      const mine = all[m[1]] ?? [];
      if (!mine.some((r) => r.hash === commandKey(o.action))) mine.push({ hash: commandKey(o.action), command: o.action, at: new Date().toISOString() });
      all[m[1]] = mine.slice(-200);
      writeAlways(file, all);
      remembered = "remembered: " + m[1].split(":").slice(-1)[0] + " may run that exact command without asking (asp approvals always lists them; asp approvals forget removes them)";
    }
  }
  const out: string[] = [], err: string[] = [];
  const code = await main(["market", "resolve", "--contract", o.contract, "--by", o.principal, "--about", o.checkpoint, "--verdict", sub === "approve" ? "approved" : "corrected", ...(sub === "approve" ? [] : ["--correction", "refused by you"])], { out: (l) => out.push(l), err: (l) => err.push(l), env: logEnv, cwd: io.cwd });
  if (code) throw new Error(`could not record your answer: ${(err.join("\n") || out.join("\n")).trim().slice(0, 300)}`);
  io.out(`${sub === "approve" ? "approved" : "refused"}: ${o.question}`);
  if (remembered) io.out(`  ${remembered}`);
  void cfg;
  return 0;
}

/**
 * asp work attest <file|folder>... --contract <id> --by <agent> [--out <file>] | verify <origin.json> [--dir <folder>] [--json] (register row T11): the origin of a piece of work. See work-origin.ts.
 */
async function workCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  if (sub === "attest") {
    if (!rest.length || !v.contract || !v.by) throw new UsageError("asp work attest <file|folder>... --contract <id> --by <agent did> [--out <file>] [--note <text>]");
    const signer = new Keystore(home).forDid(v.by);
    if (!signer) throw new UsageError("no key for " + v.by + " on this machine (the agent signs its own work origin)");
    // The paths in the statement are relative to the folder the statement is written in (--out, else here), so a recipient who unpacks both together verifies with one command.
    const out = resolve(io.cwd, v.out ?? "work-origin.json");
    const base = dirname(out);
    const files = hashWork(rest.map((r) => resolve(io.cwd, r)), base).filter((f) => resolve(base, f.path) !== out);
    if (!files.length) throw new UsageError("no files under the given paths");
    let mandate: string | undefined;
    try { mandate = (await (await openLog(home, logEnv)).log.chain(v.contract)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1)?.id; } catch { /* no log to read: the statement names the contract only */ }
    const runLogFile = findRunLog(home, v.contract);
    const rl = runLogFile ? readRunLog(runLogFile) : undefined;
    const body = { v: ORIGIN_VERSION as typeof ORIGIN_VERSION, kind: "origin" as const, agent: v.by, contract: v.contract, ...(mandate ? { mandate } : {}), ...(rl?.ok ? { run_log: rl.head } : {}), files, createdAt: now(), ...(v.note ? { note: v.note } : {}) };
    const doc = signOrigin(body, signer);
    writeFileSync(out, JSON.stringify(doc, null, 2) + "\n");
    io.out("wrote " + (v.out ?? "work-origin.json") + ": " + files.length + " file(s) signed by " + v.by + " under contract " + v.contract.slice(0, 20) + (mandate ? " and its Mandate" : "") + (rl?.ok ? ", with the head of the run log (" + rl.head.events + " events)" : ""));
    io.out("a recipient checks it with: asp work verify " + (v.out ?? "work-origin.json"));
    return 0;
  }
  if (sub === "verify") {
    if (!rest[0]) throw new UsageError("asp work verify <origin.json> [--dir <folder>] [--json]");
    const file = resolve(io.cwd, rest[0]);
    let doc: SignedOrigin;
    try { doc = JSON.parse(readFileSync(file, "utf8")) as SignedOrigin; } catch (e) { throw new UsageError(rest[0] + " is not readable JSON: " + (e as Error).message); }
    const bad = shapeProblem(doc);
    if (bad) throw new UsageError(rest[0] + ": " + bad);
    const dir = resolve(io.cwd, v.dir ?? dirname(file));
    const problems: string[] = [], notes: string[] = [];
    const files = checkFiles(doc, dir);
    for (const m of files.missing) problems.push("missing: " + m);
    for (const c of files.changed) problems.push("changed since it was signed: " + c);
    // The signature, against the key the log holds for the agent when a log can be read, else only against itself.
    let keyChecked = false, sigOk = false, contractInLog: boolean | undefined, mandateInLog: boolean | undefined;
    try {
      const lg = (await openLog(home, logEnv)).log;
      const key = ((await lg.keys(doc.agent)) as { kid: string; publicKey: string; revokedAt: string | null }[]).find((k) => k.kid === doc.kid && !k.revokedAt);
      if (key) { keyChecked = true; sigOk = verifyOriginSignature(doc, b64urlDecode(key.publicKey)); }
      else notes.push("the signing key is not a current key of " + doc.agent + " in the log that was read");
      contractInLog = !!(await lg.get(doc.contract));
      if (doc.mandate) mandateInLog = !!(await lg.get(doc.mandate));
    } catch { notes.push("no log could be read here: the key, the contract and the Mandate are not checked against a log"); }
    if (!keyChecked) {
      try { const pub = doc.agent.startsWith("did:key:") ? publicKeyFromDidKey(doc.agent) : undefined; if (pub) sigOk = verifyOriginSignature(doc, pub); else notes.push("the key of this agent is not one this machine can derive from its name: the signature is not checked"); } catch { /* not a did:key */ }
    }
    if (keyChecked || sigOk) { if (!sigOk) problems.push("the signature does not verify"); }
    // The contract and the Mandate are judged only against a log that knows the agent: a log that has never heard of it is not the log the work was done under.
    if (keyChecked && contractInLog === false) problems.push("the contract is not in the log");
    if (keyChecked && mandateInLog === false) problems.push("the Mandate is not in the log");
    if (!keyChecked && contractInLog === false) notes.push("this log does not hold the contract: the contract and the Mandate are not checked");
    const verdict = !problems.length && sigOk ? (keyChecked ? "VERIFIED" : "SIGNATURE VALID") : "DOES NOT VERIFY";
    if (v.json) { io.out(JSON.stringify({ verdict, agent: doc.agent, contract: doc.contract, mandate: doc.mandate ?? null, files: doc.files.length, problems, notes, key_checked_against_log: keyChecked, signature_ok: sigOk }, null, 2)); return problems.length || !sigOk ? 1 : 0; }
    io.out(verdict + "  " + doc.files.length + " file(s) by " + doc.agent + " under contract " + doc.contract.slice(0, 20) + ", signed " + doc.createdAt);
    io.out("  files     " + (files.ok ? "every file is exactly what was signed" : "do not match what was signed"));
    io.out("  signature " + (sigOk ? "valid" + (keyChecked ? ", by a current key of the agent in the log" : ", but the key was not checked against a log") : "not shown valid"));
    if (doc.mandate) io.out("  mandate   " + doc.mandate.slice(0, 20) + (!keyChecked || mandateInLog === undefined ? " (not checked against a log)" : mandateInLog ? " is in the log" : " is NOT in the log"));
    if (doc.run_log) io.out("  run log   head of " + doc.run_log.events + " events, " + doc.run_log.hash.slice(0, 20) + " (asp run-log verify checks the log itself)");
    for (const x of problems) io.out("  problem   " + x);
    for (const x of notes) io.out("  note      " + x);
    io.out("This shows who signed which bytes and under which Mandate the agent says it worked. It does not show that the work is good or that the agent did it alone.");
    return problems.length || !sigOk ? 1 : 0;
  }
  throw new UsageError("usage: asp work attest <file|folder>... --contract <id> --by <agent did> [--out <file>] | verify <origin.json> [--dir <folder>] [--json]");
}

/** asp standing [end [<agent name>]]: the standing jobs sessions run under, and ending one (it is settled, and the next run makes a new one). */
async function standingCmd(home: string, sub: string | undefined, rest: string[], v: Values, io: Io): Promise<number> {
  const standing = readStanding(home);
  const entries = Object.entries(standing);
  if (sub === "prepare") {
    // Makes (or finds) the standing job without running anything: a CI job or a scheduled task runs under it with --contract, holding only its agent's key.
    return await runSession(home, "claude-code", { ...v, prepare: true }, io);
  }
  if (sub !== "end") {
    if (!entries.length) { io.out("no standing jobs yet: the first asp run makes one"); return 0; }
    for (const [, j] of entries) io.out(`  ${j.contract.slice(0, 19)}...  ${j.agent.split(":").slice(-1)[0]}  ${j.scopes.join(",")}${j.hosts.length ? ` +${j.hosts.join(",")}` : ""}  ${j.sessions} session(s), until ${j.expiresAt.slice(0, 10)}`);
    io.out("asp standing end ends them (settled; the next run makes a new one)");
    return 0;
  }
  const cfg = readJoinConfig(home);
  if (!cfg?.identities) throw new Error("asp standing end needs the login and identities asp join saves");
  const env = { ...io.env, ASP_LOG_URL: cfg.service, ASP_LOG_TOKEN: cfg.token };
  const step = async (args: string[]) => { const out: string[] = [], err: string[] = []; const code = await main(args, { out: (l) => out.push(l), err: (l) => err.push(l), env, cwd: io.cwd }); if (code) throw new Error(`${args.slice(0, 3).join(" ")} failed: ${(err.join("\n") || out.join("\n")).trim().slice(0, 300)}`); return out.join("\n"); };
  const log = (await openLog(home, { ...logEnv, ...env })).log;
  let ended = 0;
  for (const [key, j] of entries) {
    if (rest[0] && !j.agent.endsWith(`:${rest[0]}`)) continue;
    const st = (await log.chainInfo(j.contract))?.state;
    if (st === "Running" || st === "Checkpoint") await settleStanding(step, j.contract, cfg.identities);
    delete standing[key]; ended++;
  }
  writeStanding(home, standing);
  io.out(`${ended} standing job(s) ended`);
  return 0;
}

async function run(home: string, pkg: string | undefined, v: Values, need: Need, io: Io): Promise<number> {
  ({ pkg, v } = withAspYaml(home, pkg, v, io));
  if (pkg && SESSION_RUNTIMES[pkg] && !existsSync(resolve(io.cwd, pkg))) return await runSession(home, pkg, v, io);
  if (pkg && ADAPTERS[pkg] && !existsSync(resolve(io.cwd, pkg))) throw new UsageError(`asp run ${pkg} as a one-command session is not built yet (${Object.keys(SESSION_RUNTIMES).join(", ")} are). For ${pkg}: asp pack --runtime ${pkg} --agent <your agent did> --project <dir> --out <package>, then asp run <package> --backend ${pkg}`);
  if (!pkg) throw new UsageError(`asp run <runtime> [--prompt <text>] (${Object.keys(SESSION_RUNTIMES).join(", ")}), or asp run <package> --backend <runtime>`);
  const backend = need("backend");
  const adapter = ADAPTERS[backend];
  if (!adapter) throw new UsageError(`unknown backend ${backend}; available: ${Object.keys(ADAPTERS).join(", ")}`);
  const resolved = await resolvePackage(resolve(io.cwd, pkg));
  let mutated = false;
  try {
    return await runIn(resolved.dir, home, backend, adapter, v, io, () => { mutated = true; });
  } finally {
    await finishPackage(resolved, mutated);
  }
}

/**
 * The kill switch's economic consequence (docs/backlog.md): the same `basis: "revoked"` Settlement
 * `asp market settle` already exposes for manual mid-job cancellation, just with the numbers set to
 * full fault instead of a benign pro-rata split — zero escrow released, the whole bond slashed, the
 * escrow (plus the slash, as compensation) returned to the principal. No new settlement basis and no
 * lifecycle change: `checkSettlement`'s `revoked` guard already allows any split within what's locked,
 * it's the CLI choosing full fault here. Requires the bank's and the principal's keys to be available
 * locally to sign/cosign — true in this single-player build, an honest limit in a real deployment
 * (same as the existing slash-lineage write, which also only fires when a key happens to be local).
 */
async function autoSettleOnKill(local: LogHandle, home: string, contract: string, io: Io): Promise<void> {
  const [contractRec, escrow] = await Promise.all([local.log.get(contract), local.log.escrow(contract)]);
  if (!contractRec || !escrow) { io.err(`  settle   kill-switch fired but contract ${contract} has no Bond to slash`); return; }
  if (escrow.settled) { io.err(`  settle   kill-switch fired but contract ${contract} was already settled`); return; }
  const cbody = contractRec.record.body as { principal: string; bank: string };
  const bankSigner = new Keystore(home).forDid(cbody.bank);
  const principalSigner = new Keystore(home).forDid(cbody.principal);
  if (!bankSigner || !principalSigner) {
    io.err(`  settle   kill-switch fired but could not auto-settle: no local key for ${!bankSigner ? cbody.bank : cbody.principal}`);
    return;
  }
  const chain = await marketChain(local.log, contract);
  const body = {
    contract, basis: "revoked" as const,
    escrow_released: { value: 0, unit: "credit" }, bond_returned: { value: 0, unit: "credit" },
    bond_slashed: { value: escrow.bondLocked, unit: "credit" }, pro_rata_permille: 0,
  };
  let record = createRecord({ type: "settlement", issuer: cbody.bank, subject: contract, prev: chain.at(-1)!.id, body, issued_at: now() }, bankSigner);
  record = cosign(record, principalSigner);
  try {
    const res = await local.append(record);
    io.err(`  settle   ${res.id} kill-switch settlement: bond fully slashed, escrow returned to the principal`);
  } catch (e) {
    io.err(`  settle   kill-switch fired but auto-settlement was refused: ${(e as Error).message}`);
  }
}

/**
 * Approval gates, the run side. The pre-call hook holds a gated call and drops a request file; this
 * raises it as a Checkpoint (signed by the performer, which moves the job to Checkpoint), waits for the
 * principal's signed checkpoint_resolution to appear in the log, and writes the hook's decision file:
 * approved only for an `approved` resolution. Each request reopens the log fresh, because the principal
 * answers from another process, and requests are served one at a time (a job has one open Checkpoint).
 */
function serveApprovals(o: { dir: string; home: string; contract: string; agent: string; pollMs: number; waitSeconds: number; io: Io; filter?: (command: string) => "ask" | "remembered" | "no-match"; onSkip?: (req: { tool: string; scope: string; summary: string }, why: string) => void; /** P29: tell the person once when approvals pile up; a name and facts for the run log. */ onEvent?: (name: string, data: Record<string, unknown>) => void; /** P29: the agent keeps asking for a call nobody approved: end the session (no strike, no slash). */ onGiveUp?: (why: string) => void }) {
  let stopped = false;
  const pile = new ApprovalPile({ env: o.io.env });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // Written to a temporary name and renamed, so a hook polling for the file never reads half of it (found by the Postgres CI job: it failed closed on "Unexpected end of JSON input").
  // ASP_DEBUG_APPROVALS=1 keeps a timed trail of this side of the hand-off (gap T23).
  const trail = (m: string) => { if (process.env.ASP_DEBUG_APPROVALS) { try { appendFileSync(join(o.dir, "debug.log"), `${new Date().toISOString().slice(11, 23)} approvals: ${m}\n`); } catch { /* a trail is optional */ } } };
  const decide = (id: string, d: { approved: boolean; reason?: string }) => {
    const tmp = join(o.dir, `${id}.decision.tmp`);
    writeFileSync(tmp, JSON.stringify(d));
    renameSync(tmp, join(o.dir, `${id}.decision.json`));
    if (!d.approved && ApprovalPile.isUnanswered(d.reason)) pile.noteUnanswered();
    trail(`${id}: wrote the decision (${d.approved ? "approved" : `refused: ${d.reason ?? ""}`})`);
  };

  // The hosted service limits how often one tenant may call it, and two terminals on one job poll twice as often (found live, UC-138): a rate limit, and a service that cannot be reached for a while (the wifi drops, the laptop sleeps, UC-35), are waited out, not taken for a refusal.
  const retry = async <T,>(fn: () => Promise<T>): Promise<T> => {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) { if (!/rate limit|too many requests|cannot reach/i.test((e as Error).message) || i >= 40 || stopped) throw e; await sleep(Math.max(o.pollMs, 1500)); }
    }
  };

  async function handle(req: { id: string; tool: string; scope: string; summary: string; requested_at?: string }) {
    // Gap T21: a gate on shell commands asks only about the risky ones (or the ones the person named), and never about an exact command they said "always" to, as on the personal gateway path.
    // The signed gate stays the ceiling; this only decides which gated commands the person is asked about. Every other kind of call is asked as before.
    if (o.filter && (req.tool === "Bash" || req.tool === "PowerShell") && req.scope === "shell.exec") {
      const verdict = o.filter(req.summary);
      if (verdict !== "ask") { o.onSkip?.(req, verdict); return decide(req.id, { approved: true }); }
    }
    const signer = new Keystore(o.home).forDid(o.agent);
    if (!signer) return decide(req.id, { approved: false, reason: `no key for ${o.agent} to raise the Checkpoint` });
    // The gateway's wait started when the request was made, not when this turn comes (found in the long-horizon run: a retried call queued behind an earlier approval was refused by the
    // gateway on time while its Checkpoint stayed open and listed as waiting for a yes that could no longer count).
    const askedAt = Number.isFinite(Date.parse(req.requested_at ?? "")) ? Date.parse(req.requested_at!) : Date.now();
    const giveUpAt = askedAt + o.waitSeconds * 1000;
    const timedOut = () => decide(req.id, { approved: false, reason: `the principal did not answer within ${o.waitSeconds} seconds` });
    // A job has one open Checkpoint at a time: wait for any earlier one to be resolved first.
    let lastReap = 0;
    trail(`${req.id}: request seen; waiting for the job to be Running`);
    let local = await retry(() => openLog(o.home, logEnv));
    while ((await retry(() => local.log.chainInfo(o.contract)))?.state !== "Running") {
      if (stopped) { trail(`${req.id}: the run ended before this turn came`); return; }
      if (Date.now() >= giveUpAt) return timedOut();
      // An earlier Checkpoint whose session is gone and whose time has run out would hold this one back for ever: close it.
      // (Reading the whole chain for this is costly, so it is done every 15 seconds, not every poll: two terminals on one job ran into the service's request limit, UC-138.)
      if (Date.now() - lastReap >= 15_000) { lastReap = Date.now(); try { await reapExpiredCheckpoint(o.home, o.contract); } catch { /* try again on the next poll */ } }
      await sleep(o.pollMs);
      local = await retry(() => openLog(o.home, logEnv));
    }
    if (Date.now() >= giveUpAt) return timedOut();
    // What the principal sees, and what goes in the log, is the command with anything secret-looking masked.
    const masked = redactSecrets(req.summary);
    const shown = masked.text.length > 300 ? masked.text.slice(0, 300) + "..." : masked.text;
    const head = (await marketChain(local.log, o.contract)).at(-1)!;
    const principal = ((await local.log.get(o.contract))!.record.body as { principal: string }).principal;
    // The request expires when the hook gives up waiting; then the performer closes the Checkpoint itself, so the job is not stuck.
    const expiresMs = Math.ceil(giveUpAt / 1000) * 1000;
    const checkpoint = createRecord({
      type: "checkpoint", issuer: o.agent, subject: o.contract, prev: head.id, issued_at: now(),
      body: { contract: o.contract, kind: "before_irreversible", question: `May ${o.agent} run ${req.tool} (${req.scope})?`, proposed_action: shown,
        expires: new Date(expiresMs).toISOString().replace(/\.\d{3}Z$/, "Z") },
    }, signer);
    await retry(() => local.append(checkpoint));
    trail(`${req.id}: Checkpoint ${checkpoint.id.slice(7, 15)} raised`);
    o.io.err(`  APPROVAL NEEDED  ${req.scope}: ${shown}${masked.redacted ? "  (secret-looking text was masked)" : ""}`);
    o.io.err(`    answer with: asp market resolve --contract ${o.contract} --by ${principal} --verdict approved`);
    let lastTrace = 0;
    for (;;) {
      // The run is over: wait out a nearly-expired request, but leave a far-off one open (it can be answered, or expired later).
      if (stopped && expiresMs + 1000 - Date.now() > 10_000) {
        o.io.err(`  note     the Checkpoint for ${req.scope} is still open; the principal can answer it, or ${o.agent} can close it after ${new Date(expiresMs).toISOString()} with asp market resolve --verdict expired`);
        return;
      }
      await sleep(o.pollMs);
      const fresh = await retry(() => openLog(o.home, logEnv));
      // Only the job's state is polled (one cheap request): while it is still Checkpoint nobody has answered. The whole chain is read when the state changes. Reading it every second grew with
      // the job and, with two terminals, ran into the service's request limit (found live, UC-138).
      const polledAt = Date.now();
      const state = (await retry(() => fresh.log.chainInfo(o.contract)))?.state;
      if (process.env.ASP_DEBUG_APPROVALS && (Date.now() - polledAt > 2000 || Date.now() - lastTrace > 5000)) { lastTrace = Date.now(); trail(`${req.id}: polling: state ${state}, the read took ${Date.now() - polledAt} ms`); }
      if (Date.now() < expiresMs + 1000 && state === "Checkpoint") continue;
      const chain = await retry(() => marketChain(fresh.log, o.contract));
      const at = chain.findIndex((x) => x.id === checkpoint.id);
      const resolution = chain.slice(at + 1).find((x) => {
        const b = x.record.body as { kind?: string; about?: string };
        return x.record.type === "asp.attestation/v0.2" && b.kind === "checkpoint_resolution" && b.about === checkpoint.id;
      });
      if (!resolution && process.env.ASP_DEBUG_APPROVALS && Date.now() - lastTrace > 5000) {
        lastTrace = Date.now();
        const about = chain.filter((x) => x.record.type === "asp.attestation/v0.2" && (x.record.body as { kind?: string }).kind === "checkpoint_resolution").map((x) => `${String((x.record.body as { about?: string }).about).slice(7, 15)}:${(x.record.body as { verdict?: string }).verdict}`);
        trail(`${req.id}: state ${state} but no answer about ${checkpoint.id.slice(7, 15)} yet; position ${at} of ${chain.length}; resolutions in the chain are about: ${about.join(", ")}`);
      }
      if (!resolution && state !== "Checkpoint" && at >= 0 && chain.slice(at + 1).some((x) => x.record.type === "asp.attestation/v0.2" && (x.record.body as { kind?: string }).kind === "checkpoint_resolution")) {
        // The job is running again and an answer was written after this Checkpoint, but it is not about this one: some other answer closed it. Not approved, and not left waiting for a yes that cannot come.
        trail(`${req.id}: the Checkpoint was closed by an answer about another request: refused`);
        o.io.err(`  approval closed for ${req.scope}: the Checkpoint was closed by an answer that was not about this request, so the call was refused; ask for it again if it is still wanted`);
        return decide(req.id, { approved: false, reason: "the Checkpoint was closed by an answer that was not about this request; the call was not approved" });
      }
      if (!resolution) {
        if (Date.now() < expiresMs + 1000) continue;
        const expired = createRecord({
          type: "attestation", issuer: o.agent, subject: o.contract, prev: chain.at(-1)!.id, issued_at: now(),
          body: { kind: "checkpoint_resolution", about: checkpoint.id, verdict: "expired" },
        }, signer);
        await retry(() => fresh.append(expired));
        o.io.err(`  approval expired for ${req.scope}: no answer in ${o.waitSeconds} s, so the call was refused and the job runs again`);
        return decide(req.id, { approved: false, reason: `the principal did not answer within ${o.waitSeconds} seconds` });
      }
      const b = resolution.record.body as { verdict: string; correction?: string };
      const approved = b.verdict === "approved";
      trail(`${req.id}: Checkpoint ${checkpoint.id.slice(7, 15)} resolved: ${b.verdict}`);
      o.io.err(`  approval ${approved ? "granted" : "refused"} for ${req.scope}${b.correction ? `: ${b.correction}` : ""}`);
      return decide(req.id, approved ? { approved: true } : { approved: false, reason: b.correction ?? `the principal answered ${b.verdict}` });
    }
  }

  const loop = (async () => {
    mkdirSync(o.dir, { recursive: true });
    while (!stopped) {
      const files = readdirSync(o.dir).filter((f) => f.endsWith(".request.json")).sort();
      for (const f of files) {
        if (stopped) break;
        const path = join(o.dir, f);
        const req = JSON.parse(readFileSync(path, "utf8"));
        renameSync(path, join(o.dir, f.replace(".request.json", ".request.seen.json")));
        if (pile.closed && !(o.filter && (req.tool === "Bash" || req.tool === "PowerShell") && req.scope === "shell.exec" && o.filter(req.summary) !== "ask")) {
          // P29: nobody answered the last requests, so none is asked: no Checkpoint is raised and the hook is answered at once.
          const piled = pile.refuseAtOnce(req.scope);
          decide(req.id, { approved: false, reason: piled.reason });
          trail(`${req.id}: refused at once (${pile.unansweredCount} unanswered)`);
          if (piled.notify) { o.io.err(`  NOTICE   ${piled.notify}`); o.onEvent?.("approvals_piling", { unanswered: pile.unansweredCount }); }
          if (piled.stop) { o.io.err(`  stopped  ${piled.stop}`); o.onEvent?.("approvals_stopped_run", { refused: pile.refusedAtOnceCount }); o.onGiveUp?.(piled.stop); }
          continue;
        }
        try { await handle(req); trail(`${req.id}: handled`); } catch (e) { trail(`${req.id}: failed: ${(e as Error).message}`); try { decide(req.id, { approved: false, reason: `asp run could not raise the Checkpoint: ${(e as Error).message}` }); } catch { /* the run is ending */ } }
      }
      await sleep(o.pollMs);
    }
  })();
  return { stop: async () => { stopped = true; await loop; } };
}

/**
 * A run of a package, and then, when it ran under a contract, the credits line: the principal's and the performer's balances and what is locked in that job, however the run ended (the owner's choice,
 * 2026-10-13: credits are shown in every summary). A figure that cannot be read is left out.
 */
async function runIn(pkgDir: string, home: string, backend: string, adapter: RuntimeAdapter, v: Values, io: Io, onMutate: () => void): Promise<number> {
  const code = await runInInner(pkgDir, home, backend, adapter, v, io, onMutate);
  if (v.contract) {
    try {
      const log = (await openLog(home, logEnv)).log;
      const body = (await log.get(v.contract))?.record.body as { principal?: string; performer?: string } | undefined;
      const balance = async (did?: string) => {
        if (!did) return undefined;
        const out: string[] = [];
        const rc = await Promise.race([main(["credits", "balance", did], { out: (l) => out.push(l), err: () => {}, env: io.env, cwd: io.cwd }), new Promise<number>((r) => setTimeout(() => r(1), 6000))]);
        const n = Number(/(-?\d+)\s+credits?/.exec(out.join(" "))?.[1]);
        return rc || !Number.isFinite(n) ? undefined : n;
      };
      const [p, f, lock] = await Promise.all([balance(body?.principal), balance(body?.performer), log.escrow(v.contract).catch(() => undefined)]);
      if (p !== undefined && f !== undefined) io.err(`  credits  principal ${p}, performer ${f}${lock && !lock.settled ? `; locked in this job: ${lock.escrowLocked} in escrow, ${lock.bondLocked} as bond` : ""}  (asp credits has the detail)`);
    } catch { /* the credits line is a courtesy; the run's own result stands */ }
  }
  return code;
}

async function runInInner(pkgDir: string, home: string, backend: string, adapter: RuntimeAdapter, v: Values, io: Io, onMutate: () => void): Promise<number> {
  const report = await verifyPackage(pkgDir);
  if (!report.ok) {
    io.err(`refusing to run: the package does not verify (${report.checks.filter((c) => c.status === "fail").map((c) => c.name).join(", ")}). Run asp verify for details.`);
    return 1;
  }
  const manifest = JSON.parse(readFileSync(join(pkgDir, "manifest.json"), "utf8")) as AspRecord;
  const harness = JSON.parse(readFileSync(join(pkgDir, "harness", "harness.json"), "utf8")) as Harness;
  const agent = report.agent!;
  const runDir = join(home, "runs", `${slug(agent)}-${now().replace(/[:]/g, "")}-${randomBytes(2).toString("hex")}`);
  const maxStrikes = v["max-strikes"] === undefined ? 3 : Number(v["max-strikes"]);
  if (!Number.isInteger(maxStrikes) || maxStrikes < 1) throw new UsageError("--max-strikes must be a whole number, at least 1");
  const approvalWait = v["approval-wait"] === undefined ? 600 : Number(v["approval-wait"]);
  if (!Number.isInteger(approvalWait) || approvalWait < 1) throw new UsageError("--approval-wait must be a whole number of seconds, at least 1");
  mkdirSync(runDir, { recursive: true });
  // The memory this run starts from, kept to merge against: another run may write back first.
  const baseMemory = join(runDir, "memory-base");
  mkdirSync(baseMemory, { recursive: true });
  if (existsSync(join(pkgDir, "memory"))) cpSync(join(pkgDir, "memory"), baseMemory, { recursive: true });
  // Under a contract, the live Mandate is read once up front: it drives the pre-call hook (an
  // out-of-scope call is blocked before it runs, where the adapter supports it) and the live check below.
  let local = v.contract ? await openLog(home, logEnv) : undefined;
  // A contract that is not running has no live Mandate to enforce: running the agent anyway would leave every call unchecked
  // (found live: a demoted agent's job never reached Running, and the agent ran with no limits at all).
  if (v.contract) {
    const state = (await local!.log.chainInfo(v.contract))?.state;
    if (state !== "Running" && state !== "Checkpoint") {
      io.err(`refusing to run: contract ${v.contract} is ${state ?? "not in the log"}, not Running, so there is no live Mandate to enforce. Finish setting the job up (bond, then mandate) first.`);
      return 1;
    }
  }
  const mandateRaw = v.contract ? await local!.log.mandateOf(v.contract) : undefined;
  // A fleet member is held to its ceiling here too (DK1471): the scopes and hosts the template allows, read from the log now.
  const runCeiling = mandateRaw && v.contract ? await readFleetCeiling(local!, agent, mandateRaw.scopes, ((await local!.log.chain(v.contract)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1)?.record.body as { network?: { hosts?: string[] } } | undefined)?.network?.hosts) : undefined;
  const mandate0 = mandateRaw && runCeiling ? { ...mandateRaw, scopes: runCeiling.scopes } : mandateRaw;
  if (runCeiling?.removed.length) io.err(`  ceiling  ${runCeiling.label} bounds this member: ${runCeiling.removed.join(", ")} ${runCeiling.removed.length === 1 ? "is" : "are"} in its Mandate record but outside the template, so refused`);
  const mandate = mandate0 ? await narrowForQuarantine(local!, agent, mandate0, now(), (l) => io.err(l)) : undefined;
  // The Mandate's irreversible policy: scopes that need the principal's approval first, or are forbidden.
  let gate: { scopes: string[]; mode: "ask" | "deny"; waitSeconds: number } | undefined;
  let mandateHosts: string[] | undefined;
  let mandateRate: { per_host_per_minute?: number; total_per_minute?: number } | undefined;
  if (v.contract && mandate) {
    const mandateRecord = (await local!.log.chain(v.contract)).filter((x) => x.record.type === "asp.mandate/v0.2").at(-1);
    const irreversible = (mandateRecord?.record.body as { irreversible?: { policy?: string; scopes?: string[] } } | undefined)?.irreversible;
    mandateHosts = runCeiling?.hostsOut ?? (mandateRecord?.record.body as { network?: { hosts?: string[] } } | undefined)?.network?.hosts;
    mandateRate = (mandateRecord?.record.body as { network?: { rate?: { per_host_per_minute?: number; total_per_minute?: number } } } | undefined)?.network?.rate;
    if (irreversible?.scopes?.length && irreversible.policy !== "allow") {
      gate = { scopes: irreversible.scopes, mode: irreversible.policy === "forbid" ? "deny" : "ask", waitSeconds: approvalWait };
    }
  }
  // Commands an upheld report found harmful are blocked before they run, whatever the Mandate grants (S54).
  let knownBad: KnownBadEntry[] = [];
  if (v.contract) {
    try { knownBad = await loadKnownBad(home, io); } catch (e) { io.err(`  warning  could not read the known-bad list, so it is not enforced: ${(e as Error).message}`); }
  }
  const plan = await adapter.materialize({
    pkgDir, harness, project: resolve(io.cwd, v.project ?? "."), runDir, agentName: basename(agent.replace(/:/g, "/")), prompt: v.prompt, env: io.env,
    mandateScopes: mandate?.scopes, mandateHosts, ...(runCeiling?.removed.length ? { mandateCeiling: { label: runCeiling.label, removed: runCeiling.removed } } : {}), ...(v.tripwire?.length ? { mandateTripwires: v.tripwire } : {}), mandateRate, mandateGate: gate, mandateKnownBad: knownBad.map((e) => ({ fingerprint: e.fingerprint, report: e.report })), model: v.model, endpoint: v.endpoint, apiKeyEnv: v["api-key-env"], sourceRuntime: (manifest.body as any).source_runtime?.name,
  });

  if (knownBad.length) io.err(plan.preventsCalls ? `  note     ${knownBad.length} known-bad command fingerprint(s) are enforced by the pre-call hook` : `  note     the known-bad list (${knownBad.length}) is not enforced: this runtime has no pre-call hook`);
  // The run's own report goes to stderr, so a -p run's stdout stays the runtime's stream alone.
  const current = currentRuntime(pkgDir, manifest);
  const swap = current !== backend;
  io.err(`run ${agent} on ${backend}${swap ? ` (last ran on ${current})` : ""}`);
  io.err(`  run dir  ${runDir}`);
  io.err(`  cwd      ${plan.cwd}`);
  io.err(`  command  ${[plan.command, ...plan.args].map(quote).join(" ")}`);
  for (const n of plan.notes) io.err(`  note     ${n}`);
  if (swap) io.err(`  note     ${v["dry-run"] ? "a real run would record" : "after a successful run, records"} the backend swap ${current} -> ${backend} as a lineage update (7-day probation)`);
  if (plan.missingSecrets.length) {
    io.err(`missing secrets: ${plan.missingSecrets.join(", ")}; set them as environment variables.`);
    if (!v["dry-run"]) return 1;
  }
  if (v["dry-run"]) return 0;

  // Some runtimes report a fatal error only inside their output stream and still exit 0
  // (see checkOutputForFailure); when the adapter asks for it, stdout is piped and scanned
  // line by line while still being forwarded, instead of simply inherited. The compliance bridge
  // (checkOutputForAction, docs/backlog.md) piggybacks on the same piping: real tool-call scopes,
  // not self-declared ones, collected as they happen.
  //
  // Kill switch (docs/backlog.md, raised 2026-09-28): with a live Mandate to check against, the
  // very first out-of-scope call stops the child process instead of only being flagged once the
  // run has already finished. It can't undo the call that already happened, but it stops the next
  // one. SIGTERM first, SIGKILL after a grace period if the runtime doesn't exit on its own.
  //
  // Strikes (docs/backlog.md): where the adapter blocks out-of-scope calls before they run (a
  // pre-call hook), a blocked attempt did no harm, so it is a signed strike, not grounds for the full
  // settlement: the run is stopped only when --max-strikes blocked attempts pile up (probing), or
  // when an out-of-scope call actually executed (the hook missing, failing open, or timing out).
  // Each out-of-scope call waits for its outcome (checkOutputForResult) before it is judged.
  const KILL_GRACE_MS = 3000;
  // The run log (E5): what the runtime's output shows, redacted, in the run folder; the Actions commit to its hash. Needs the output piped, which every
  // adapter that reads it asks for; an interactive run with no prompt has no stream to read: it keeps a log of its start and end only (output_read: false).
  const streamRead = !!(plan.checkOutputForAction || plan.checkOutputForFailure);
  const runLog = v["no-run-log"] ? undefined : new RunRecorder(join(runDir, "run-log.ndjson"));
  runLog?.event("run_start", { contract: v.contract, agent, backend, scopes: mandate?.scopes, ...(mandateHosts ? { hosts: mandateHosts } : {}), command: [plan.command, ...plan.args].join(" "), assurance: plan.preventsCalls ? "hook_enforced" : "runtime_observed", ...(streamRead ? {} : { output_read: false, note: "no output stream on this run (no --prompt): only the start, the end and what the hooks saw are kept" }) });
  if (runLog) io.err(`  run log  ${runLog.path}`);
  let hiddenFailure: string | undefined;
  const scopesSeen = new Set<string>();
  const artifactsSeen: { uri: string; sha256: string }[] = [];
  const prevents = !!(plan.preventsCalls && plan.checkOutputForResult && mandate);
  const pending = new Map<string, { scope: string; artifact?: { uri: string; sha256: string }; gated: boolean }>();
  const gatedScopes = new Set(gate?.mode === "ask" ? gate.scopes : []);
  const forbiddenScopes = new Set(gate?.mode === "deny" ? gate.scopes : []);
  if (gate?.mode === "ask" && !plan.approvalsDir) {
    io.err(`  note     ${backend} cannot hold a call for approval, so ${gate.scopes.join(", ")} are NOT gated on this run`);
  }
  const knownBadSet = new Set(knownBad.map((e) => e.fingerprint));
  const blockedByScope = new Map<string, number>();
  let strikes = 0;
  let killed: { scope: string; reason: "violation" | "probing" } | undefined;
  const code = await new Promise<number>((done) => {
    const child = spawn(plan.command, plan.args, {
      cwd: plan.cwd, env: { ...io.env, ...plan.env },
      // A run given a --prompt is headless: its stdin is closed, so a runtime that also reads stdin (Codex does when stdin is a pipe) cannot wait on it forever.
      stdio: (plan.checkOutputForFailure || plan.checkOutputForAction) ? [v.prompt !== undefined ? "ignore" : "inherit", "pipe", "inherit"] : v.prompt !== undefined ? ["ignore", "inherit", "inherit"] : "inherit",
    });
    let killTimer: NodeJS.Timeout | undefined;
    const approvals = plan.approvalsDir && v.contract
      ? serveApprovals({ dir: plan.approvalsDir, home, contract: v.contract, agent, pollMs: Number(io.env.ASP_APPROVAL_POLL_MS) > 0 ? Number(io.env.ASP_APPROVAL_POLL_MS) : 1000, waitSeconds: approvalWait, io, filter: commandFilterFor(v, home, agent), onSkip: (r, why) => runLog?.event("gate_skipped", { tool: r.tool, scope: r.scope, why, input: r.summary }), onEvent: (n, d) => runLog?.event(n, d), onGiveUp: () => { if (child.exitCode === null && child.signalCode === null) { killTree(child, "SIGTERM"); killTimer ??= setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child, "SIGKILL"); }, KILL_GRACE_MS); } } })
      : undefined;
    const strike = (scope: string, how: string) => {
      strikes++;
      runLog?.event("strike", { scope, how, strikes, max: maxStrikes });
      blockedByScope.set(scope, (blockedByScope.get(scope) ?? 0) + 1);
      io.err(`  strike   ${scope} was ${how} (${strikes} of ${maxStrikes})`);
      if (strikes >= maxStrikes) halt({ scope, reason: "probing" }, `${strikes} blocked attempts reached the limit of ${maxStrikes}; stopping ${backend} now.`);
    };
    // Did the runtime actually run this call? Where the adapter records that (its post-call events), the
    // record decides; the result's text never does. The record may land a moment after the result, so a call
    // with no record yet is rechecked for a short grace period before it is judged not run.
    const ranFile = plan.executedCallsFile;
    const didRun = (id: string): boolean => {
      if (!ranFile || !existsSync(ranFile)) return false;
      return readFileSync(ranFile, "utf8").split(/\r?\n/).some((l) => { try { return JSON.parse(l).id === id; } catch { return false; } });
    };
    const confirmations: Promise<void>[] = [];
    // How long a missing record is waited for (default 3 s; ASP_RAN_GRACE_MS raises it, e.g. on a heavily loaded machine).
    const graceTicks = Math.max(1, Math.ceil((Number(io.env.ASP_RAN_GRACE_MS) > 0 ? Number(io.env.ASP_RAN_GRACE_MS) : 3000) / 100));
    const settle = (id: string, onRan: () => void, onNotRun: () => void) => {
      if (!ranFile || didRun(id)) { onRan(); return; } // no record kept for this runtime: assume it ran
      confirmations.push((async () => {
        for (let i = 0; i < graceTicks; i++) {
          await new Promise((r) => setTimeout(r, 100));
          if (didRun(id)) { onRan(); return; }
        }
        onNotRun();
      })());
    };
    const halt = (k: { scope: string; reason: "violation" | "probing" }, message: string) => {
      if (killed) return;
      killed = k;
      runLog?.event("kill", { scope: k.scope, reason: k.reason, message });
      io.err(`  KILL SWITCH  ${message}`);
      killTree(child, "SIGTERM");
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) killTree(child, "SIGKILL");
      }, KILL_GRACE_MS);
    };
    if (plan.checkOutputForFailure || plan.checkOutputForAction) {
      let carry = "";
      let shownCarry = "";
      child.stdout!.on("data", (chunk: Buffer) => {
        const show = io.raw ?? ((c: Buffer) => process.stdout.write(c));
        // A runtime whose output is an event stream (agy) is shown as readable lines, not as JSON; ASP_RAW_OUTPUT=1 shows it unchanged.
        if (plan.readableOutput && !io.env.ASP_RAW_OUTPUT) {
          shownCarry += chunk.toString("utf8");
          const shownLines = shownCarry.split("\n");
          shownCarry = shownLines.pop() ?? "";
          for (const l of shownLines) { const r = plan.readableOutput(l); if (r !== undefined) show(Buffer.from(r + "\n")); }
        } else show(chunk);
        carry += chunk.toString("utf8");
        const lines = carry.split("\n");
        carry = lines.pop() ?? "";
        for (const line of lines) {
          hiddenFailure ??= plan.checkOutputForFailure?.(line);
          if (runLog) for (const e of plan.describeOutput?.(line) ?? []) runLog.event(e.kind, e.data);
          for (const call of plan.checkOutputForAction?.(line) ?? []) {
            const outside = !!mandate && (!mandate.scopes.includes(call.scope) || forbiddenScopes.has(call.scope));
            const held = !outside && !!plan.approvalsDir && gatedScopes.has(call.scope);
            // A listed command is blocked by the hook though its scope is granted: judge it by its outcome like an out-of-scope call.
            const listed = !outside && !held && !!call.artifact && knownBadSet.has(`${call.artifact.uri}#${call.artifact.sha256}`);
            runLog?.event("call_judged", { ...(call.id ? { id: call.id } : {}), scope: call.scope, granted: !outside, ...(held ? { gated: true } : {}), ...(listed ? { known_bad: true } : {}) });
            if (prevents && (outside || held || listed) && call.id) {
              pending.set(call.id, { scope: call.scope, artifact: call.artifact, gated: held });
              continue;
            }
            scopesSeen.add(call.scope);
            if (call.artifact) artifactsSeen.push(call.artifact);
            if (outside) halt({ scope: call.scope, reason: "violation" }, `${call.scope} is outside the Mandate; stopping ${backend} now.`);
          }
          if (prevents) for (const res of plan.checkOutputForResult!(line) ?? []) {
            const call = pending.get(res.id);
            if (!call) continue;
            pending.delete(res.id);
            const ran = () => { scopesSeen.add(call.scope); if (call.artifact) artifactsSeen.push(call.artifact); };
            if (call.gated) {
              // An approval gate, not a violation: refused means the call never ran and nothing is counted.
              if (res.blocked) io.err(`  gate     ${call.scope} was not approved, so the call did not run`);
              else settle(res.id, ran, () => io.err(`  gate     ${call.scope} was approved, but the runtime did not run the call`));
              continue;
            }
            if (res.blocked) strike(call.scope, call.artifact && knownBadSet.has(`${call.artifact.uri}#${call.artifact.sha256}`) && mandate!.scopes.includes(call.scope) ? "a known-bad command, blocked before it ran" : "blocked before it ran");
            else if (mandate!.scopes.includes(call.scope) && call.artifact && knownBadSet.has(`${call.artifact.uri}#${call.artifact.sha256}`)) {
              // In scope, on the list, and not blocked: the hook did not stop it. It is reported as what it was, a call that ran.
              settle(res.id, () => { ran(); io.err("  warning  a known-bad command ran: the pre-call hook did not block it"); }, () => strike(call.scope, "refused by the runtime before it ran"));
            } else {
              // No hook blocked it. It is only a violation if the runtime says it ran: its own permissions may
              // have refused the call, which did no harm and is a strike, never a slash.
              settle(res.id,
                () => { ran(); halt({ scope: call.scope, reason: "violation" }, `${call.scope} is outside the Mandate and the call ran; stopping ${backend} now.`); },
                () => strike(call.scope, "refused by the runtime before it ran"));
            }
          }
        }
      });
    }
    child.on("error", (e: NodeJS.ErrnoException) => {
      io.err(e.code === "ENOENT"
        ? `${plan.command} is not installed or not on PATH. Install it, or rerun with --dry-run.`
        : `could not start ${plan.command}: ${e.message}`);
      void (approvals ? approvals.stop() : Promise.resolve()).then(() => done(-1));
    });
    // A quarantine that begins while a hooked run goes on (DK500): the Mandate file the pre-call hook reads is rewritten with the freeze, so the next hooked call is judged on the new list, and again on release.
    const stopQuarantineHook = mandate0 && local && plan.preventsCalls ? watchQuarantine(local, agent, mandate0.scopes, [...(mandate?.scopes ?? [])], (Number(v["quarantine-poll"]) > 0 ? Number(v["quarantine-poll"]) : 60) * 1000, now, (l) => io.err(l), (scopes) => { for (const f of [join(plan.runDir, "plugin", "asp-mandate.json"), join(plan.runDir, "asp-hook", "asp-mandate.json")]) rewriteHookScopes(f, scopes); }) : undefined;
    // "close", not "exit": every line of output is read (and every outcome judged) before the run is wrapped up.
    // asp stop on a session of a hooked runtime (Antigravity, OpenHands): the tool is ended; the standing job stays.
    const stopWatch = v["stop-file"] ? setInterval(() => {
      if (!existsSync(v["stop-file"]!) || child.exitCode !== null || child.signalCode !== null || killed) return;
      io.err("  stopped  stopped by you (asp stop)");
      runLog?.event("stopped", { reason: "stopped by you (asp stop)" });
      killTree(child, "SIGTERM");
      killTimer ??= setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child, "SIGKILL"); }, KILL_GRACE_MS);
    }, 300) : undefined;
    child.on("close", (c) => {
      stopQuarantineHook?.();
      if (stopWatch) clearInterval(stopWatch);
      if (killTimer) clearTimeout(killTimer);
      void (approvals ? approvals.stop() : Promise.resolve())
        .then(() => Promise.all(confirmations))
        .then(() => done(c ?? 1));
    });
  });
  if (code === -1) return 1;
  // The principal may have answered Checkpoints from another process while the run was going.
  if (v.contract) local = await openLog(home, logEnv);

  if (pending.size) io.err(`  note     ${pending.size} out-of-scope call(s) ended with no result, so they were not counted either way`);
  // The pre-call hook's own records see calls the output does not show (a subagent's): merge them, never double counting.
  if (plan.blockedCallsFile && existsSync(plan.blockedCallsFile)) {
    const fromHook = new Map<string, number>();
    for (const line of readFileSync(plan.blockedCallsFile, "utf8").split(/\r?\n/)) {
      try { const b = JSON.parse(line); if (typeof b.scope === "string" && b.scope) fromHook.set(b.scope, (fromHook.get(b.scope) ?? 0) + 1); } catch { /* not a record */ }
    }
    for (const [scope, n] of fromHook) {
      if (n > (blockedByScope.get(scope) ?? 0)) {
        io.err(`  strike   ${n - (blockedByScope.get(scope) ?? 0)} more ${scope} call(s) were blocked by the hook where the output did not show them (a subagent's)`);
        blockedByScope.set(scope, n);
      }
    }
  }
  if (plan.executedCallsFile && existsSync(plan.executedCallsFile)) {
    for (const line of readFileSync(plan.executedCallsFile, "utf8").split(/\r?\n/)) {
      try { const e = JSON.parse(line); if (typeof e.scope === "string" && e.scope && mandate?.scopes.includes(e.scope)) scopesSeen.add(e.scope); } catch { /* not a record */ }
    }
  }
  const blockedAttempts = [...blockedByScope].sort(([a], [b]) => a.localeCompare(b)).map(([scope, count]) => ({ scope, count }));
  // Network calls the pre-call hook refused for being over the rate limit: not strikes, but counted in the Action's metrics (H1).
  const rateLimited = plan.rateLimitedFile && existsSync(plan.rateLimitedFile) ? readFileSync(plan.rateLimitedFile, "utf8").split(/\r?\n/).filter(Boolean).length : 0;
  const telemetryRefs = await captureTelemetry(io.env, [
    ...(runLog && existsSync(join(runDir, "run-log.ndjson")) ? [{ kind: "trajectory", content: readFileSync(join(runDir, "run-log.ndjson"), "utf8"), did: agent }] : []),
    ...(v.prompt ? [{ kind: "message", content: v.prompt, did: agent }] : []),
  ]);
  runLog?.event("run_end", { exit_code: code, scopes_used: [...scopesSeen].sort(), blocked: blockedAttempts, strikes, ...(killed ? { killed: killed.reason } : {}), ...(hiddenFailure ? { failure: hiddenFailure } : {}), redactions: runLog?.redactions });

  if (killed) {
    // A refused Action record for the offending scope, purely for the paper trail (it will be
    // refused the same way checkAction refuses any out-of-scope call — this never gets laundered
    // into a clean-looking log). Then the same economic consequence a Courts ruling of full fault
    // would produce: escrow back to the principal, the performer's whole bond slashed — without
    // waiting for a human to notice the job stalled Running and open a dispute themselves.
    const actionSigner = new Keystore(home).forDid(agent);
    if (actionSigner) {
      const action = createRecord({
        type: "action", issuer: agent, subject: v.contract!, prev: null, issued_at: now(),
        body: {
          contract: v.contract!, scopes_used: [...scopesSeen].sort(), assurance: plan.preventsCalls ? "hook_enforced" : "runtime_observed", ...(backend === "claude-code" ? { sub_agents: "shared_identity" } : {}), summary: `${backend} run, ${runDir}, killed mid-run`,
          ...(blockedAttempts.length ? { blocked_attempts: blockedAttempts } : {}),
          ...(artifactsSeen.length || runLog || telemetryRefs.length ? { artifacts: [...artifactsSeen, ...(runLog ? [runLogArtifact(runLog.head())] : []), ...telemetryRefs] } : {}),
          ...(rateLimited ? { metrics: { rate_limited: rateLimited } } : {}),
        },
      }, actionSigner);
      try { await local!.append(action); } catch (e) { io.err(`  action   COMPLIANCE VIOLATION: ${(e as Error).message}`); }
    }
    await autoSettleOnKill(local!, home, v.contract!, io);
    const why = killed.reason === "probing" ? `repeated blocked attempts (${strikes}, limit ${maxStrikes})` : `a Mandate violation (${killed.scope})`;
    io.err(`${backend} killed mid-run for ${why}; nothing written back. The run's memory is in ${plan.memoryDir ?? runDir}.`);
    return 1;
  }

  if (code !== 0 || hiddenFailure) {
    if (hiddenFailure) io.err(`${backend} reported a failure it did not exit with: ${hiddenFailure}`);
    io.err(`${backend} ${hiddenFailure ? "failed" : `exited with code ${code}`}; nothing written back. The run's memory is in ${plan.memoryDir ?? runDir}.`);
    return hiddenFailure ? 1 : code;
  }

  // The runtime -> protocol compliance bridge: report what was actually used against the
  // contract's live Mandate, before the agent gets to write up a clean Delivery. Self-reported by
  // this same CLI process (not the runtime), so it can't be skipped by a runtime that doesn't know
  // about it, but it's still only as honest as the tool-call parsing that produced scopesSeen.
  if (v.contract && (scopesSeen.size || blockedAttempts.length || runLog)) {
    const actionSigner = new Keystore(home).forDid(agent);
    if (actionSigner) {
      const action = createRecord({
        type: "action", issuer: agent, subject: v.contract, prev: null, issued_at: now(),
        body: {
          contract: v.contract, scopes_used: [...scopesSeen].sort(), assurance: plan.preventsCalls ? "hook_enforced" : "runtime_observed", ...(backend === "claude-code" ? { sub_agents: "shared_identity" } : {}), summary: `${backend} run, ${runDir}`,
          ...(blockedAttempts.length ? { blocked_attempts: blockedAttempts } : {}),
          ...(artifactsSeen.length || runLog || telemetryRefs.length ? { artifacts: [...artifactsSeen, ...(runLog ? [runLogArtifact(runLog.head())] : []), ...telemetryRefs] } : {}),
          ...(rateLimited ? { metrics: { rate_limited: rateLimited } } : {}),
        },
      }, actionSigner);
      try {
        const res = await local!.append(action);
        io.err(`  action   ${res.id} reported scopes: ${[...scopesSeen].sort().join(", ") || "none"}${blockedAttempts.length ? `; ${blockedAttempts.reduce((n, b) => n + b.count, 0)} blocked attempt(s) recorded as a strike` : ""}`);
      } catch (e) {
        if (/is not currently Running/.test((e as Error).message)) {
          // The job ended while the run was going (a revoke or a settlement): report the run as a late Action (S80); the log refuses it if it is too late.
          const lateAction = createRecord({ type: "action", issuer: agent, subject: v.contract, prev: null, issued_at: now(), body: { ...(action.body as object), late: { activity_ended: now() } } }, actionSigner);
          try {
            const res = await local!.append(lateAction);
            io.err(`  action   ${res.id} reported late: the job had ended while the run was going`);
          } catch (e2) {
            io.err(`  action   COMPLIANCE VIOLATION: ${(e2 as Error).message}`);
          }
        } else io.err(`  action   COMPLIANCE VIOLATION: ${(e as Error).message}`);
      }
    }
  }

  // Write back: a backend swap and any memory the agent changed become signed lineage updates.
  const changes: LineageChange[] = [];
  if (swap) changes.push({ layer: "backend", description: `runtime ${current} -> ${backend}`, probationDays: 7 });
  if (plan.memoryDir) for (const h of screenMemoryWriteBack(pkgDir, plan.memoryDir, baseMemory)) io.err(`  held back  memory/${h.file}: ${h.reasons.map((r) => r.reason).join("; ")} (see asp learned)`);
  const diff = plan.memoryDir ? diffTrees(baseMemory, plan.memoryDir) : undefined;
  const memoryChanged = !!diff && !isEmptyDiff(diff) && !v["no-write-back"];
  let memoryFrom = plan.memoryDir;
  if (memoryChanged) {
    // If another run wrote back since this one started, merge this run's changes onto what the package holds now.
    const current = join(pkgDir, "memory");
    const otherChanges = existsSync(current) && !isEmptyDiff(diffTrees(baseMemory, current));
    if (otherChanges) {
      const mergedDir = join(runDir, "memory-merged");
      cpSync(current, mergedDir, { recursive: true });
      for (const n of mergeMemoryInto(mergedDir, baseMemory, plan.memoryDir!, { name: "this run", label: "run", other: "another run's" })) io.err(`  note     ${n}`);
      memoryFrom = mergedDir;
      io.err("  note     another run changed this agent's memory while this one ran; the two were merged");
    }
    const budget = enforceMemoryBudget(memoryFrom!, memoryBudget(v));
    for (const f of budget.pruned) io.err(`  note     memory over budget: pruned ${f}`);
    changes.push({ layer: "memory", description: `memory updated during a ${backend} run: +${diff!.added.length} ~${diff!.changed.length} -${diff!.removed.length} files${otherChanges ? ", merged with another run" : ""}${budget.pruned.length ? `, pruned ${budget.pruned.length} over budget` : ""}` });
  }
  if (!changes.length) return 0;

  const signer = new Keystore(home).forDid(agent);
  if (!signer) {
    io.err(`no key for ${agent} in ${join(home, "keys")}: cannot sign the lineage update. The run's memory is in ${plan.memoryDir}.`);
    return 0;
  }
  // Every write-back path goes through applyChange, which tests the change with the canary when the agent has a target for this backend (gaps register CM1, CM6).
  const applied = await applyChange({ home, io, v, agent, backend, pkgDir, signer, changes, memoryFrom: memoryChanged ? memoryFrom : undefined, keptAt: plan.memoryDir });
  if (applied.blocked) return 0;
  const edges = applied.edges;
  onMutate();
  for (const e of edges) io.err(`  recorded ${(e.body as any).change.description} (${e.id})`);
  io.err(`  package  ${pkgDir} re-signed`);
  await syncLocalLog(home, pkgDir, agent, io);
  return 0;
}

interface NodeResult {
  index: number;
  task: string;
  ok: boolean;
  runDir: string;
  memoryDir?: string;
  error?: string;
}

/**
 * Runs one task per node in parallel, each under its own signed, short-lived delegated key
 * (asp.node/v0.2; nodes only write memory, per the spec's Learning section), then consolidates
 * every node's memory changes into a single signed lineage update for the agent.
 */
async function orchestrate(home: string, pkg: string | undefined, v: Values, need: Need, io: Io): Promise<number> {
  if (!pkg) throw new UsageError("asp orchestrate <package> --backend <runtime> --task <text> [--task <text> ...]");
  const backend = need("backend");
  const adapter = ADAPTERS[backend];
  if (!adapter) throw new UsageError(`unknown backend ${backend}; available: ${Object.keys(ADAPTERS).join(", ")}`);
  const tasks = v.task ?? [];
  if (!tasks.length) throw new UsageError("--task is required at least once");
  const maxParallel = Math.max(1, Math.trunc(Number(v["max-parallel"] ?? 4)) || 1);
  const nodeMandate = v.mandate as string | undefined;
  if (nodeMandate && v.isolate) throw new UsageError("asp orchestrate --mandate does not work with --isolate: the Mandate is issued to this agent, not a copy made at run time");

  const resolved = await resolvePackage(resolve(io.cwd, pkg));
  let mutated = false;
  try {
    return await orchestrateIn(resolved.dir);
  } finally {
    await finishPackage(resolved, mutated);
  }

  async function orchestrateIn(pkgDir: string): Promise<number> {
  const report = await verifyPackage(pkgDir);
  if (!report.ok) {
    io.err(`refusing to orchestrate: the package does not verify (${report.checks.filter((c) => c.status === "fail").map((c) => c.name).join(", ")}). Run asp verify for details.`);
    return 1;
  }
  const manifest = JSON.parse(readFileSync(join(pkgDir, "manifest.json"), "utf8")) as AspRecord;
  const harness = JSON.parse(readFileSync(join(pkgDir, "harness", "harness.json"), "utf8")) as Harness;
  const agent = report.agent!;
  const foundSigner = new Keystore(home).forDid(agent);
  if (!foundSigner) throw new Error(`no key for ${agent} in ${join(home, "keys")}`);
  const signer = foundSigner;
  const project = resolve(io.cwd, v.project ?? ".");
  const local = await openLog(home, logEnv);
  const inLocalLog = !!(await local.log.passport(agent));
  const dryRun = v["dry-run"] ?? false;
  // A node that cites a Mandate is bound by it (max_parallel, expiry, gap T22); checked once up
  // front so a bad --mandate fails before any node is spawned, not node by node.
  if (nodeMandate) {
    if (!inLocalLog) throw new UsageError(`asp orchestrate --mandate needs ${agent}'s passport in this machine's local log`);
    const rec = await local.log.get(nodeMandate);
    if (!rec || rec.record.type !== "asp.mandate/v0.2") throw new UsageError(`${nodeMandate} is not a Mandate in this log`);
    if (rec.record.subject !== agent) throw new UsageError(`the Mandate ${nodeMandate} was issued to ${rec.record.subject}, not ${agent}`);
  }

  const batchTag = Date.now().toString(36);
  const batchDir = join(home, "runs", `${slug(agent)}-fleet-${batchTag}`);
  mkdirSync(batchDir, { recursive: true });
  io.err(`orchestrating ${tasks.length} task(s) for ${agent} on ${backend} (up to ${maxParallel} in parallel)`);
  io.err(`  batch    ${batchDir}`);

  const results: NodeResult[] = new Array(tasks.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const i = cursor++;
      if (i >= tasks.length) return;
      results[i] = await runNode(i);
    }
  }

  async function runNode(i: number): Promise<NodeResult> {
    const index = i + 1;
    const task = tasks[i];
    const runDir = join(batchDir, `node-${index}`);
    mkdirSync(runDir, { recursive: true });
    const plan = await adapter.materialize({
      pkgDir, harness, project, runDir, agentName: `${basename(agent.replace(/:/g, "/"))}-node${index}`,
      prompt: task, env: io.env, model: v.model, endpoint: v.endpoint, apiKeyEnv: v["api-key-env"], sourceRuntime: (manifest.body as any).source_runtime?.name,
    });
    io.err(`  node ${index}  ${task.length > 60 ? task.slice(0, 57) + "..." : task}`);
    io.err(`         command  ${[plan.command, ...plan.args].map(quote).join(" ")}`);
    if (dryRun) return { index, task, ok: true, runDir, memoryDir: plan.memoryDir };
    if (plan.missingSecrets.length) {
      const error = `missing secrets: ${plan.missingSecrets.join(", ")}`;
      io.err(`  node ${index}  FAILED  ${error}`);
      return { index, task, ok: false, runDir, error };
    }

    // A delegated, short-lived key for this node (spec/schemas/node.schema.json); no Mandate yet in
    // single-player mode, so it is bookkeeping and audit trail only (see MOCKS.md).
    // --isolate: the node is its own independently liable copy; otherwise it is a key of the one agent.
    let liable: { did: string; signer: Signer & { publicKey: Uint8Array } } = { did: agent, signer };
    if (v.isolate) {
      try { liable = await createCopy(home, local, agent); io.err(`  node ${index}  runs as its own copy ${liable.did}`); }
      catch (e) { io.err(`  node ${index}  FAILED  could not make an independent copy: ${(e as Error).message}`); return { index, task, ok: false, runDir, error: "isolation failed" }; }
    }
    const nodeSeed = randomSeed();
    const nodeKid = `${liable.did}#node-${batchTag}-${index}`;
    const nodeRecord = createRecord({
      type: "node", issuer: liable.did, subject: liable.did, prev: null, issued_at: now(),
      body: {
        node: nodeKid, public_key: b64urlEncode(publicKeyFromSeed(nodeSeed)),
        expires: new Date(Date.now() + 3600_000).toISOString().replace(/\.\d{3}Z$/, "Z"),
        purpose: task.slice(0, 200),
        ...(nodeMandate ? { mandate: nodeMandate } : {}),
      },
    }, liable.signer);
    if (inLocalLog) {
      try { await local.append(nodeRecord); }
      catch (e) {
        // With no Mandate at stake this grant is bookkeeping only (MOCKS.md): best-effort. A cited
        // Mandate is real governance (gap T22: a node must not be left unbound), so a refusal
        // (expiry past the Mandate's, too many live nodes) stops the node, not run ungoverned.
        if (nodeMandate) {
          const error = `the Mandate refused this node's key: ${(e as Error).message}`;
          io.err(`  node ${index}  FAILED  ${error}`);
          return { index, task, ok: false, runDir, error };
        }
      }
    }
    // A node whose task is abandoned shouldn't just sit there until its hour is up: chain an
    // immediate revocation onto its own grant the moment failure is known (the existing
    // revoke-by-chaining pattern: a second Node record with expires <= issued_at).
    async function revokeAbandonedNode(): Promise<void> {
      if (!inLocalLog) return;
      try {
        const revokedAt = now();
        const revoke = createRecord({
          type: "node", issuer: liable.did, subject: liable.did, prev: nodeRecord.id, issued_at: revokedAt,
          body: { node: nodeKid, public_key: b64urlEncode(publicKeyFromSeed(nodeSeed)), expires: revokedAt, purpose: task.slice(0, 200), ...(nodeMandate ? { mandate: nodeMandate } : {}) },
        }, liable.signer);
        await local.append(revoke);
      } catch { /* best-effort: node bookkeeping only */ }
    }

    const stdoutLog = join(runDir, "stdout.log");
    const stderrLog = join(runDir, "stderr.log");
    let hiddenFailure: string | undefined;
    // The run log of this node (E5): a hash-chained log of its start and end, with the hashes of the output it wrote; the output itself is not read for text (output_read: false), as for an interactive `asp run`.
    const nodeLog = v["no-run-log"] ? undefined : new RunRecorder(join(runDir, "run-log.ndjson"));
    nodeLog?.event("run_start", { node: index, agent, backend: v.backend, command: [plan.command, ...plan.args].join(" "), output_read: false });
    const code = await new Promise<number>((done) => {
      const child = spawn(plan.command, plan.args, { cwd: plan.cwd, env: { ...io.env, ...plan.env }, stdio: ["ignore", "pipe", "pipe"] });
      let outCarry = "";
      child.stdout!.on("data", (chunk: Buffer) => {
        appendFileEnsured(stdoutLog, chunk);
        if (!plan.checkOutputForFailure) return;
        outCarry += chunk.toString("utf8");
        const lines = outCarry.split("\n");
        outCarry = lines.pop() ?? "";
        for (const line of lines) hiddenFailure ??= plan.checkOutputForFailure!(line);
      });
      child.stderr!.on("data", (chunk: Buffer) => appendFileEnsured(stderrLog, chunk));
      child.on("error", (e: NodeJS.ErrnoException) => {
        io.err(`  node ${index}  FAILED  ${e.code === "ENOENT" ? `${plan.command} is not installed or not on PATH` : e.message}`);
        done(-1);
      });
      child.on("exit", (c) => done(c ?? 1));
    });
    { const hash = (f: string) => existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex") : null; nodeLog?.event("run_end", { node: index, exit_code: code, output_read: false, stdout_sha256: hash(stdoutLog), stderr_sha256: hash(stderrLog), ...(hiddenFailure ? { failure: hiddenFailure } : {}) }); }
    if (code === -1) {
      await revokeAbandonedNode();
      return { index, task, ok: false, runDir, error: "could not start the runtime" };
    }
    if (code !== 0 || hiddenFailure) {
      const error = hiddenFailure ?? `exited with code ${code}`;
      io.err(`  node ${index}  FAILED  ${error} (log: ${stderrLog})`);
      await revokeAbandonedNode();
      return { index, task, ok: false, runDir, error };
    }
    io.err(`  node ${index}  ok`);
    return { index, task, ok: true, runDir, memoryDir: plan.memoryDir };
  }

  await Promise.all(Array.from({ length: Math.min(maxParallel, tasks.length) }, worker));
  const succeeded = results.filter((r) => r.ok && r.memoryDir);
  const failed = results.filter((r) => !r.ok);
  io.err(`  ${succeeded.length}/${tasks.length} node(s) succeeded${failed.length ? `; failed: ${failed.map((r) => r.index).join(", ")}` : ""}`);
  if (dryRun) return 0;
  if (!succeeded.length) {
    io.err("  no node completed successfully; nothing consolidated");
    return 1;
  }

  // Consolidation: every node's memory diff is merged into one tree. MEMORY.md entries are unioned
  // (deduplicated line by line); other files that differ between nodes are kept side by side rather
  // than one silently overwriting another's lesson (spec: "deduplicates lessons, resolves
  // contradictions... produces one update to the person").
  const baseMemDir = join(pkgDir, "memory");
  const mergedDir = join(batchDir, "memory");
  if (existsSync(baseMemDir)) cpFolder(baseMemDir, mergedDir);
  mkdirSync(join(mergedDir, "auto"), { recursive: true });
  const conflictNotes: string[] = [];
  for (const r of succeeded) {
    conflictNotes.push(...mergeMemoryInto(mergedDir, baseMemDir, r.memoryDir!, { name: `node ${r.index}`, label: `node${r.index}`, other: "an earlier node's" }));
  }
  for (const n of conflictNotes) io.err(`  note     ${n}`);

  const budget = enforceMemoryBudget(mergedDir, memoryBudget(v));
  for (const f of budget.pruned) io.err(`  note     memory over budget: pruned ${f}`);
  const overall = diffTrees(baseMemDir, mergedDir);
  if (isEmptyDiff(overall)) {
    io.err("  no memory changes across nodes; nothing consolidated");
    return 0;
  }
  const changes: LineageChange[] = [{
    layer: "memory",
    description: `consolidated fleet memory from ${succeeded.length}/${tasks.length} node(s): +${overall.added.length} ~${overall.changed.length} -${overall.removed.length} files${budget.pruned.length ? `, pruned ${budget.pruned.length} over budget` : ""}`,
  }];
  const applied = await applyChange({ home, io, v, agent, backend, pkgDir, signer, changes, memoryFrom: mergedDir, keptAt: mergedDir });
  if (applied.blocked) return 0;
  const edges = applied.edges;
  mutated = true;
  for (const e of edges) io.err(`  recorded ${(e.body as any).change.description} (${e.id})`);
  io.err(`  package  ${pkgDir} re-signed`);
  await syncLocalLog(home, pkgDir, agent, io);
  return 0;
  }
}

function appendFileEnsured(path: string, chunk: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, chunk, { flag: "a" });
}

function cpFolder(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  cpSync(src, dest, { recursive: true });
}

/**
 * Brings the local log up to date with the package's history (it may have gained records elsewhere),
 * when the local log knows this agent. Every record is verified on append; a conflict is reported, not fatal.
 */
async function syncLocalLog(home: string, pkgDir: string, agent: string, io: Io): Promise<void> {
  const local = await openLog(home, logEnv);
  if (!(await local.log.passport(agent))) return;
  const history = readFileSync(join(pkgDir, "records", "history.ndjson"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as AspRecord);
  let added = 0;
  for (const r of history) {
    if (await local.log.get(r.id)) continue;
    try {
      await local.append(r);
      added++;
    } catch (e) {
      io.err(`  warning  the local log's history for ${agent} diverges from the package's: ${(e as Error).message}`);
      return;
    }
  }
  if (added) io.err(`  log      ${added} record(s) added to the local log`);
}

/** The runtime the agent last moved to (the latest backend lineage edge), or the one it was packed from. */
function currentRuntime(pkgDir: string, manifest: AspRecord): string {
  const history = readFileSync(join(pkgDir, "records", "history.ndjson"), "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as AspRecord);
  const agent = (manifest.body as any).agent;
  const moves = history.filter((r) => r.type === "asp.lineage/v0.2" && (r.body as any).child === agent && (r.body as any).change?.layer === "backend");
  const last = moves.at(-1);
  const to = last && /-> (\S+?)(?:;|\s|$)/.exec((last.body as any).change.description)?.[1];
  return to ?? (manifest.body as any).source_runtime?.name;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  const code = await main(process.argv.slice(2), {
    out: (l) => process.stdout.write(l + "\n"),
    err: (l) => process.stderr.write(l + "\n"),
    env: process.env,
    cwd: process.cwd(),
  });
  process.exitCode = code;
}
