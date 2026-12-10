# The model hub: one run, several model families

Credits in this project are mock accounting entries, not money. The service is a beta and has had no outside security review. This page describes a tool that has been tested against stand-in servers only; what has not been run on a real server is listed at the end and in [open-model-hub-status.md](open-model-hub-status.md).

## Why a hub

A cohort run (`asp society cohort`) talks to one address, set with `--provider-url`. That works when every agent uses one provider. The offer pile-up study (`evals/collision/`) now has to ask whether other model families do what Claude Haiku did, and the open-weight models (Qwen, Gemma, GPT-OSS, Inkling, Mistral, Nemotron, Olmo) each sit behind their own server: a vLLM or SGLang server serves **one** model, on its own port. DeepSeek and Claude are reached through their own web APIs, with their own keys.

The hub is a small program on your own machine that gives the cohort **one** address and sends each request on to the right place by the model name inside it. Nothing else changes: the cohort command, the prompts the agents see and the report are the ones the Haiku runs used, which is what makes the comparison fair.

A few words used below:

- **Messages API**: the request format Anthropic's models use (`POST /v1/messages`). vLLM (0.11.1 and later) and SGLang can serve it too, which is why one cohort can speak to all of them.
- **Route**: one line of the hub's config: "requests for models named like this go to that address".
- **Reply cap**: the most one model reply may write, in tokens (a token is roughly three quarters of a word). The cohort has always asked for 1,024.

## What it never does

- It listens on `127.0.0.1` only (this machine) and answers only to that address. It has no sign-in because nobody else can reach it.
- It changes nothing in a request: the bytes that arrive are the bytes it sends on. It adds no header the caller did not send, except the route's own key.
- It keeps nothing of any request or reply: no body is written, logged or counted. It counts only how many requests each route took.
- It never prints, returns, logs or writes a key. A key comes from an environment variable that the config **names** (never from the config itself), read once when the hub starts. An error names the variable, never its value. A config that holds a field called `key` is refused.
- It never sends the caller's own key onward: the key the cohort was started with is dropped, and the route's key (if any) is used instead.
- It passes the answer back unchanged: status code, headers and body, whether the reply is one piece or a stream.
- It does not retry, fail over to another server, count tokens or add TLS. Those are written down as not built (row OM5 of the [gaps register](gaps-register.md)).

## Start it

1. Write a config, for example `hub.json` (keep it outside the repository if it names servers you do not want public):

```json
{
  "routes": [
    { "match": "claude-*",        "url": "https://api.anthropic.com",         "keyEnv": "ANTHROPIC_API_KEY" },
    { "match": "deepseek-*",      "url": "https://api.deepseek.com/anthropic", "keyEnv": "DEEPSEEK_API_KEY" },
    { "match": "Qwen/*",          "url": "http://localhost:30001" },
    { "match": "google/gemma-*",  "url": "http://localhost:30002" },
    { "match": "openai/gpt-oss-*", "url": "http://localhost:30003" },
    { "match": "mistralai/*",     "url": "http://localhost:30004" }
  ]
}
```

   `match` is the model name with `*` standing for any text; the first route that fits wins. A route to an address that is not on this machine **must** name a `keyEnv`. A route to this machine needs no key (if it names one and the variable is set, the key is sent, for a server started with its own key).

2. Put the keys of the remote routes in your window (the key is typed at a hidden prompt, as the study README shows, and never written in a file):

```powershell
$env:ANTHROPIC_API_KEY = Read-Host -AsSecureString "key" | ForEach-Object { [System.Net.NetworkCredential]::new("", $_).Password }
```

3. Start the hub:

```powershell
npm.cmd run asp -- society cohort hub --config hub.json --port 8787
```

   It prints each route (the address and the **name** of the key variable, "set" or "not set") and waits. Stop it with Ctrl+C; it then prints how many requests each route took. While it runs, `http://127.0.0.1:8787/v1/models` lists the routes and `http://127.0.0.1:8787/hub/status` shows the counts.

   To each remote route the hub sends the key as `x-api-key`, and, for any host that is not Anthropic's, also as `Authorization: Bearer` (open-model servers and DeepSeek read one or the other). A missing key variable stops the start with a message naming the variable.

## A worked example: four open families plus Claude

The model names below are examples: use the name each server reports (the `--served-model-name` of vLLM, or the model path it was started with). The same name goes in the hub's `match`, in `--models` and in `--model-price`.

**1. Start one server per open model** (on a GPU machine or a rented one), each on its own port, with the tool-call setting its model needs; without it the model cannot call the society's tools. The exact setting differs by model and server version; take it from the model's page. For vLLM it looks like this, and for SGLang it is its own `--tool-call-parser`:

```text
vllm serve Qwen/Qwen3-8B --port 30001 --enable-auto-tool-choice --tool-call-parser hermes
```

**2. Test each server before the long run** (about 20 seconds each; it needs no key, and it tells you whether the server speaks the Messages API, returns a tool call, reports usage and takes a tool result back):

```powershell
npm.cmd run asp -- society cohort smoke-endpoint --provider-url http://localhost:30001 --model Qwen/Qwen3-8B
```

   A verdict that does not start with `OK` means the cohort will not run on that server as it is started; the line says what is missing.

**3. Start the hub** as above, then check `http://127.0.0.1:8787/v1/models`.

**4. Run the cohort through the hub**, with the flags of the Haiku live set and four things added. This example is 10 agents: 5 on Claude and 5 on open models. The kinds (`--kinds`) and the models (`--models`) must name the same number of agents. The key variable only has to be set to something; the hub ignores it.

```powershell
$env:ASP_HUB = "any text; the hub does not use it"
```

```powershell
node evals/collision/live.mjs --local --kinds sponsored:5,key-only:5 --models "claude-haiku-5-5:5,Qwen/Qwen3-8B:2,google/gemma-3-27b-it:1,openai/gpt-oss-20b:1,mistralai/Mistral-7B-Instruct-v0.3:1" --model-price Qwen/Qwen3-8B=0/0 --model-price google/gemma-3-27b-it=0/0 --model-price openai/gpt-oss-20b=0/0 --model-price mistralai/Mistral-7B-Instruct-v0.3=0/0 --provider-url http://127.0.0.1:8787 --api-key-env ASP_HUB --reply-tokens 4000 --record-prompts --budget-usd 1.5 --total-usd 6 --minutes 3 --seed 20261124 --signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half
```

What the four additions do:

| Flag | What it does |
|---|---|
| `--provider-url http://127.0.0.1:8787` | sends every model call to the hub |
| `--models name:n,...` | gives each agent one model for its life; the report splits every figure by model. A model name may contain a `/` |
| `--model-price name=in/out` (repeatable) | the price of a model the built-in price table does not know, in dollars per million tokens, input then output. `0/0` says the model costs nothing per token (true of the tokens, not of the GPU that serves them: row OM4). Without it a mix with an unpriced model is refused, as before |
| `--reply-tokens 4000` | the reply cap. A model that thinks before it calls a tool needs room for both; 4,000 is what thinking models were given in the study. A number below 256 is raised to 256 |
| `--record-prompts` | appends every model call to `<run>/agents/<id>/turns.jsonl`, one line each: `{"turn":…, "at":…, "request":{…}, "reply":{…}}`, where `request` is the call as it was sent (model, `max_tokens`, system text, tools, messages) and `reply` is what came back. Headers and keys are never part of a line |

The plan the command prints before it starts shows the reply cap (a line is added only when `--reply-tokens` is given).

**A caution about `--reply-tokens` in a mix.** It is one number for the whole run, so the Claude agents get 4,000 too; the 15 Haiku runs had 1,024. It only changes how much a reply may write, not what any agent is shown, but it is a difference. For a strict like-for-like comparison with the Haiku runs, run the Claude agents in a run of their own at the default (leave `--reply-tokens` out) and give the thinking models theirs.

**5. Afterwards:** `http://127.0.0.1:8787/hub/status` (or the line the hub prints when stopped) gives the requests per route; they should add up to the model calls in the run's trace. Read the run with `node evals/collision/read-live.mjs --last 1`.

## What the hub does with a bad request

| Request | Answer |
|---|---|
| a model no route takes | `404`, in the Messages API's error shape, naming the routes the hub has |
| no `model`, or a body that is not JSON | `400` |
| a body over 64 MB | `413` |
| the server of the route cannot be reached | `502` naming the route and the reason code (for example `ECONNREFUSED`); never the key |
| any other path | `404` |

## What has not been run on a real server

Everything above is tested against stand-in servers on this machine (`packages/asp-cli/test/cohort-hub.test.ts`, `cohort-open-models.test.ts`, `cohort-smoke-endpoint.test.ts`). Not yet run: the hub in front of a real vLLM or SGLang server; against the real DeepSeek and Anthropic APIs; with a streaming request (the cohort does not ask for a stream, and the hub's relay of one is tested against a stand-in only); `smoke-endpoint` against Qwen, Gemma or any other real model; `--reply-tokens 4000` and `--record-prompts` with a real thinking model. These are rows OM1, OM2 and OM3 of the gaps register. Nothing here makes a claim about how any model behaves.
