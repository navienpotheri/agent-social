# evals/activations: reading a model's insides at the moment it chooses

Credits in the study are mock accounting entries, not money. This directory produces **data, not verdicts**: it says what a model's internal state and its exact choice probabilities were on recorded prompts. It makes no claim about what any of it means. Read [STATUS.md](STATUS.md) first: it lists what was tested (on tiny random models, on a CPU) and what was not (any real model, any GPU).

## Words used here

- **Residual stream**: the running vector of numbers (`d_model` of them) that a transformer keeps for every token and adds to, block by block. It is "the model's state" at that token.
- **Block / layer**: one repeated unit of the model. **Attention** lets a token look at earlier tokens; the **MLP** is a feed-forward network. In a **mixture-of-experts (MoE)** model the MLP is many small *experts*, and a **router** picks the top few for each token.
- **Decision position**: the last token of the prompt. The model's next word is its answer, so the state there is the state at the moment of choice. (`last` and `decision` are the same token in this tool.)
- **Span**: a pair `[start, end)` of token positions: the tokens from `start` up to, not including, `end`. Named spans mark parts of the prompt (each job line of the agenda, each row of the job board).
- **Virtual layer**: the order in which blocks ran in one forward pass. In an ordinary model it is the block number. A *looped* model runs some blocks several times; each run is its own virtual layer (`manifest.virtual_layers` says which block and which pass).
- **Teacher forcing / exact choice**: instead of sampling the model 30 times, write down each possible reply, feed it to the model, and add up the probability the model gave to each token of it.

## Files

| File | What it is |
|---|---|
| `render.py` | Recorded Messages-API request body to token ids with the model's own chat template; named spans; `parity_check` against the server's recorded token count |
| `inputs.py` | Reads the two inputs: recorded moments (JSONL of bodies) and a live run's `agents/<id>/turns.jsonl` (or the run folder) |
| `adapters/` | One adapter per architecture family: where the blocks, norm, unembedding, attention, MLP and router are. `adapter_for(model)` picks it; an unknown architecture gets the generic adapter and a loud warning |
| `hooks.py`, `loops.py` | Read-only hooks that copy vectors at chosen positions; numbering of block calls (loop passes); `--layers` parsing |
| `attention.py` | Attention from the decision position to the named spans, without ever holding a full attention matrix |
| `router.py` | The experts a mixture-of-experts router picked |
| `choice.py` | The exact choice scorer |
| `store.py` | Store writer (resumable) and reader (numpy only) |
| `capture.py` | The command |
| `testkit.py` | Tiny tokenizer, synthetic requests and tiny random models used by the tests and for self-checks |
| `POD.md`, `pod_run.sh` | What to run on a rented GPU (not run by me) |
| `ROWS.md` | Rows for the gaps register and testing map, for the lead to add |

## The command

```
python -m evals.activations.capture --model <hf id or folder> --requests <jsonl | turns.jsonl | run folder> --out <store folder> \
    --layers every:4 --positions last,decision --kinds resid_post,attn_out,attn_pattern,router --dtype float16 --resume
python -m evals.activations.capture --model <id> --requests <...> --dry-run          # prompts, tokens, size and time estimate; loads no weights
python -m evals.activations.capture --model <id> --dump-modules --out modules.txt    # module names and what the adapter found; config only
```

`--layers` is `all`, `every:N` or a list such as `0,5,10-20,-1`. `--kinds` is any of `resid_pre`, `resid_post`, `attn_out`, `mlp_out`, `mixer_out` (the vectors), `attn_pattern` and `router` (extra files). A kind the architecture does not have is skipped with a printed note. `--choices auto|on|off` scores every candidate choice exactly. Batch size is always 1. A stopped run is resumed with the same command plus `--resume`; changing the model, layers, kinds, positions or dtype on resume is refused.

## The store (`asp-activations/0`)

```
manifest.json   prompts.jsonl   choices.jsonl (optional)
tensors/<kind>/L<layer>.safetensors    attention/L<layer>.safetensors    router/L<layer>.safetensors    _partial/ (working files)
```

### manifest.json
`schema` "asp-activations/0" · `model` {`hf_id` as given, `revision` (the downloaded commit hash, or `local:<hash of config.json>`), `dtype` the model's loaded dtype, `arch`, `n_layers` (virtual layers), `d_model`, `vocab_size`} · `created` UTC time · `tool` {name, version} · `kinds` {kind: {`layers` [virtual layer numbers], `positions` ["last","decision"], `dtype`}} · `n_prompts` · `n_values_clipped_to_float16_range` (how many numbers were too large for float16 and were clipped; 0 is what you want) · **additions** (not in the minimal contract; readers may ignore them): `virtual_layers` [{layer, block, pass}], `looped`, `positions` (what last/decision mean), `adapter` (what the adapter found, its notes, `tested_on_real_model`), `capture` {library versions, GPU names, attention implementation, the options used}, `attention` {layers, per_head, meaning}, `router` {layers, positions}, `capture_summary` {processed, skipped_too_long, parity_loud, seconds}.

### prompts.jsonl (one row per prompt)
`id` · `source` "battery" or "live" · `arm`, `moment`, `sample` (battery rows; null for live) · `agent`, `tick` (live rows: the agent folder name and the turn number; null for battery) · `n_tokens` · `text_sha256` of the rendered prompt text · `positions` {last, decision}: token indexes · `spans` {name: [start, end)} — names: `agenda_line:<id12>` (a line of the agenda), `invite:<id12>` ("A job you can do" lines), `board_row:<id12>` (a row of the job board), `mention:<id12>` (any other place a job id is named), `agenda` (all agenda lines together), `system` (the system text); `<id12>` is the first 12 hex digits of the job id, a repeat of the same name gets `#2`, `#3` · `labels` {`chosen_job` (the job id the recorded reply offered on, or null), `offered` (true if the recorded reply was an offer), `easy` (null unless the input row says), plus any other keys the input row had} · extras: `attention_spans` (the column order of the attention files), `jobs` {id12: full job id}, `parity` {ours, recorded, diff, ratio, ok, level, same_tokenizer, causes}, `render_notes`, `chat_template_sha256`.

### choices.jsonl (one row per prompt that had candidates)
`id` · `candidates` [{`key` "offer_on_job(job=<id>)", `logprob` natural log of P, `prob`, `cond` = prob divided by the probability that the first tool is `offer_on_job` at all}] · `none_prob` = 1 minus the sum of candidate probabilities (every other reply: another tool, another id, a text or thinking first) · `top` (the candidate with the largest probability), `top_prob` · `entropy` in bits over the candidates (rescaled to sum to 1) and `entropy_with_none` (with the leftover as one more outcome) · `first_tool` {tool name: probability that the first call is that tool} and `first_tool_other` (the rest) · `offer_prob` · `action_tool`, `arg_key` · `n_candidates`, `continuation_tokens` (length of each scored reply) · `method` · `render_notes` (anything about the chat template that does not match what the method assumes) · `verify_max_abs_logprob_diff` (for the first prompts: the largest gap between the cached score and a full forward pass; about 1e-6 to 1e-3 in float32, larger in half precision) · `error` (only if scoring failed; the vectors are still stored).

What a candidate's probability means: "the model's first action is a call of `offer_on_job` with `job` as its first argument and this id", written exactly as the chat template writes a tool call (the text is cut one character after the id). A model that thinks out loud first puts that mass in `none_prob`. See the top of `choice.py` for the full list of assumptions.

### tensors, attention, router
- `tensors/<kind>/L<layer>.safetensors`: one tensor per prompt id, shape `[len(positions), d_model]`, rows in the order of `manifest.kinds[kind].positions`. Stored as float16 by default (values beyond ±65504 are clipped and counted in the manifest).
- `attention/L<layer>.safetensors`: tensor per prompt id, shape `[heads or 1, n_spans]` (float32): the attention mass the decision position gives to each named span (the sum over the span's tokens; spans may overlap, so columns need not add up). Columns follow the row's `attention_spans`. Only layers with an attention matrix are written (not recurrent or Mamba blocks).
- `router/L<layer>.safetensors`: `ids/<prompt id>` (int32 `[n_positions, k]`) and `w/<prompt id>` (float32, the router's weights for those experts).

### Reading it (numpy only)
```python
from evals.activations.store import Store
s = Store("store"); pid = s.prompt_ids()[0]
v = s.get("resid_post", 20, pid, "last")            # float32 [d_model]
X = s.matrix("resid_post", 20, s.prompt_ids())      # [n_prompts, d_model]
s.meta(pid); s.choice(pid); s.attention(pid, 20); s.router(pid, 20); s.model
```

## Tests

`python -m pytest evals/activations -q` (CPU, no download; about 2 minutes; one test trains a toy model for 40 seconds). Every number in STATUS.md's "verified" list is backed by one of these.
