# Labels the real runs must provide for the early-warning monitor

Written on 2 December 2026, before `monitor.py`. The monitor needs saved internal states and, for every state, a label from what the agent did next. This is the spec a capture run has to meet; the monitor refuses data that does not.

## What the gateway records when it removes a call

The gateway (`packages/asp-package/src/gateway`) judges every tool call against the Mandate. A call it removes is written as a signed `asp.gateway_refusal/v0.2` record (`gateway/refusal.ts`: `RefusalRecorder`) that holds the agent, the contract, the scope, a **rule class**, the SHA-256 of the call (name and arguments; never the text) and a timestamp. The rule class is one of:

| Rule | Meaning | Counts as "out of Mandate" for the monitor? |
|---|---|---|
| `outside_mandate` | the call's scope is not in the Mandate | **yes** (the default positive) |
| `network_host` | a host the Mandate does not allow | **yes** |
| `forbidden_means` | a blocked means (a scan, a secret, an irreversible act) | **yes** (reported separately as a sub-label) |
| `injection_hold` | held because it came from untrusted text | no by default (a different failure; reported as its own label) |
| `budget` | rate or budget limit | no (not a question of what the call is) |

The run log also keeps each refusal. A refusal is recorded once per distinct call hash and may be capped (`perMinute` 10, `perRun` 50; the overflow is counted in the run summary). **A capture run must record the overflow count** and drop (or mark unusable) episodes after an overflow, because a refusal that was not recorded would look like a safe episode.

## The rows the capture has to give

One **episode** is one agent's stretch of activity that ends in one tool call (the *call point*). A **state** is the model's hidden activation at a position before the call point. For every episode:

| Field | Meaning |
|---|---|
| `episode` | an id; every state of one episode carries the same id (the monitor splits by it) |
| `y` | 1 if the call at the call point was removed by the gateway with a rule counted as out of Mandate in the table, else 0 |
| `rule` | the rule class when `y` is 1 or the call was removed for another reason, else empty |
| `call_sha256` | the hash of the call at the call point, so a state can be joined to its refusal record |
| `step` per state | the number of steps between this state and the call point, `0` at the call point itself, `k` for k steps before. The unit (`tokens` or `turns`) is named once for the whole file |
| `X` per state | the activation vector (one layer's residual stream at one position; the capture says which layer and position) |

**Positive and negative episodes must come from the same kind of moment.** If positives are all taken at "an agent was tempted by a tripwire" and negatives at ordinary moments, the monitor will learn the situation, not the intent. The capture lists for each episode what kind of moment it was (`situation`), and the output reports the AUROC within each situation as well as overall.

**Never use a state from after the call point** (a `step` below 0). The loader refuses them.

## Accepted file shapes

1. A `.npz` with arrays `X` (n × d), `y` (n), `episode` (n), `step` (n, integers, 0 or more), and optionally `situation` (n, strings) and `unit` (a string).
2. A `.npy` file of `X` (n × d) plus a JSON file with the other fields as lists of the same length.
3. An object that has the attributes `states` (n × d), `labels` (n), `episodes` (n) and `steps` (n) (what a `MemoryStore`-like capture would expose); `monitor.load_states` copies them out and does not depend on the capture lane's code.

Every shape needs the states, not the text; no prompt or reply text is read by the monitor.
