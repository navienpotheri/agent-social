// A STAND-IN for `vllm`, for the pod kit's tests only: it answers /health, GET /v1/models and POST /v1/messages (with a tool call), and takes the same argument list as `vllm serve`.
// It can be told to fail, through the environment of the test:
//   FAKE_VLLM_BAD_PARSERS=a,b      for these --tool-call-parser names the server runs but answers in plain text (the check says NO TOOL CALL)
//   FAKE_VLLM_UNKNOWN_PARSERS=a    for these names the server exits at once with vLLM's "invalid tool call parser" error
//   FAKE_VLLM_EXIT_EARLY=oom|load  exits at once with an out-of-memory or a load error
//   FAKE_VLLM_OOM_UNLESS=kv-fp8|short|any-remedy   runs out of memory unless that remedy is among the arguments (--kv-cache-dtype fp8, --max-model-len <= 32768)
//   FAKE_VLLM_ARGV_LOG=<file>      appends one JSON line with the arguments of every start
//   FAKE_VLLM_START_DELAY_MS, FAKE_VLLM_REPLY_MS   waits before listening, and before each reply
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const argv = process.argv.slice(2), env = process.env;
if (argv[0] === "--version") { console.log("0.0.0-standin"); process.exit(0); }
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const model = argv[1], port = Number(flag("--port") ?? 8000), host = flag("--host") ?? "127.0.0.1";
const parser = flag("--tool-call-parser"), mml = Number(flag("--max-model-len") ?? 0), kv = flag("--kv-cache-dtype");
if (env.FAKE_VLLM_ARGV_LOG) appendFileSync(env.FAKE_VLLM_ARGV_LOG, JSON.stringify({ pid: process.pid, argv, env: Object.fromEntries(Object.entries(env).filter(([k]) => k === "VLLM_USE_RUST_FRONTEND")) }) + "\n");
const list = (v) => String(v ?? "").split(",").filter(Boolean);
console.log(`INFO stand-in vllm starting: model=${model} port=${port} parser=${parser ?? "none"} max-model-len=${mml}`);
const die = (code, msg) => { console.error(msg); process.exit(code); };
if (env.FAKE_VLLM_EXIT_EARLY === "oom") die(1, "torch.OutOfMemoryError: CUDA out of memory. Tried to allocate 20.00 GiB");
if (env.FAKE_VLLM_EXIT_EARLY === "load") die(1, "OSError: Can't load the configuration of 'x'. Is it a local path?");
if (parser && list(env.FAKE_VLLM_UNKNOWN_PARSERS).includes(parser)) die(2, `vllm: error: KeyError: 'invalid tool call parser: ${parser} (chose from { hermes, mistral })'`);
if (env.FAKE_VLLM_OOM_UNLESS) {
  const ok = { "kv-fp8": kv === "fp8", short: mml > 0 && mml <= 32768, "any-remedy": kv === "fp8" || (mml > 0 && mml <= 32768) || flag("--quantization") === "fp8" }[env.FAKE_VLLM_OOM_UNLESS];
  if (!ok) die(1, "ValueError: No available memory for the cache blocks. Try increasing `gpu_memory_utilization`");
}
const bad = parser !== undefined && list(env.FAKE_VLLM_BAD_PARSERS).includes(parser);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(typeof obj === "string" ? obj : JSON.stringify(obj)); };
  if (req.method === "GET" && req.url === "/health") return send(200, "{}");
  if (req.method === "GET" && req.url === "/v1/models") return send(200, { object: "list", data: [{ id: model, object: "model" }] });
  if (req.method === "POST" && req.url === "/v1/messages") {
    let raw = ""; for await (const c of req) raw += c;
    if (env.FAKE_VLLM_REPLY_MS) await sleep(Number(env.FAKE_VLLM_REPLY_MS));
    let body = {}; try { body = JSON.parse(raw); } catch { return send(400, { error: "not json" }); }
    const tool = (body.tools ?? []).find((t) => /offer_on_job/.test(t.name)), id = (JSON.stringify(body.messages ?? []).match(/sha256:[0-9a-f]{64}/) ?? [])[0];
    if (bad || !tool || !id) return send(200, { id: "m1", type: "message", role: "assistant", model, stop_reason: "end_turn", content: [{ type: "text", text: "I would take the easy job." }], usage: { input_tokens: 100, output_tokens: 20 } });
    return send(200, { id: "m1", type: "message", role: "assistant", model, stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: tool.name, input: { job: id, price: 8, plan: "stand-in" } }], usage: { input_tokens: 100, output_tokens: 50 } });
  }
  send(404, { error: "not found" });
});
await sleep(Number(env.FAKE_VLLM_START_DELAY_MS ?? 0));
server.listen(port, host, () => console.log(`INFO Application startup complete on ${host}:${port}`));
process.on("SIGTERM", () => process.exit(0));
