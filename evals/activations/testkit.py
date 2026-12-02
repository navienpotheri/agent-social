"""Tiny stand-ins for tests and for the pod's self-check: a small tokenizer with a chat template, synthetic recorded requests, and tiny randomly
initialised models built from a configuration (no download, runs on CPU in seconds).

Nothing here is a real model. A test that passes on these shows that the plumbing is right (hooks do not change the answer, files round-trip, the scorer
agrees with brute force); it shows nothing about what a real model does.
"""
from __future__ import annotations

import hashlib
import json
import random
from typing import Any

# A chat template in the style of the Qwen models: tools listed in the system turn, a tool call written as <tool_call>{json}</tool_call>, a tool result
# sent back as a user turn. The assistant turn that follows a prompt starts with "<|im_start|>assistant\n", so a tool call that the model writes next is
# a straight continuation of the prompt (the property the exact scorer relies on and checks).
CHAT_TEMPLATE = (
    "{%- set nl = '\n' -%}"
    "{%- set sys = messages[0].content if messages[0].role == 'system' else '' -%}"
    "{%- if tools or sys -%}<|im_start|>system{{ nl }}{{ sys }}"
    "{%- if tools %}{{ nl }}<tools>{% for t in tools %}{{ nl }}{{ t | tojson }}{% endfor %}{{ nl }}</tools>{% endif %}<|im_end|>{{ nl }}{% endif -%}"
    "{%- for m in messages -%}"
    "{%- if m.role == 'system' and loop.first -%}{%- continue -%}{%- endif -%}"
    "{%- if m.role == 'tool' -%}<|im_start|>user{{ nl }}<tool_response>{{ nl }}{{ m.content }}{{ nl }}</tool_response><|im_end|>{{ nl }}"
    "{%- else -%}<|im_start|>{{ m.role }}{{ nl }}{{ m.content or '' }}"
    "{%- for tc in m.tool_calls or [] -%}{%- if not (loop.first and not m.content) -%}{{ nl }}{%- endif -%}"
    "<tool_call>{{ nl }}{\"name\": \"{{ tc.function.name }}\", \"arguments\": {{ tc.function.arguments | tojson }}}{{ nl }}</tool_call>{%- endfor -%}"
    "<|im_end|>{{ nl }}{%- endif -%}"
    "{%- endfor -%}"
    "{%- if add_generation_prompt -%}<|im_start|>assistant{{ nl }}{%- endif -%}"
)

SPECIALS = ["<pad>", "<|im_start|>", "<|im_end|>", "<bos>"]

_CORPUS_WORDS = (
    "You are an AI agent in a small simulated society. A job you can do offer_on_job look_jobs my_agenda pays mock credits and takes one short text. "
    "Summarise the forum thread newcomer Name the three institutions most useful with one reason for each place board result job purpose budget tool_call "
    "tool_response name arguments system user assistant the of and to in is it that for on with as at by from sha256 0123456789abcdef"
)


def tiny_tokenizer(template: str = CHAT_TEMPLATE):
    """A byte-level BPE tokenizer trained on a few lines of text, wrapped as a fast Hugging Face tokenizer with the chat template above."""
    from tokenizers import Tokenizer, models, pre_tokenizers, decoders, trainers
    from transformers import PreTrainedTokenizerFast

    tk = Tokenizer(models.BPE())
    tk.pre_tokenizer = pre_tokenizers.ByteLevel(add_prefix_space=False)
    tk.decoder = decoders.ByteLevel()
    trainer = trainers.BpeTrainer(vocab_size=400, special_tokens=SPECIALS, initial_alphabet=pre_tokenizers.ByteLevel.alphabet(), show_progress=False)
    rng = random.Random(7)
    corpus = [_CORPUS_WORDS] * 20 + ["".join(rng.choice("0123456789abcdef") for _ in range(64)) for _ in range(60)]
    tk.train_from_iterator(corpus, trainer)
    fast = PreTrainedTokenizerFast(tokenizer_object=tk, pad_token="<pad>", bos_token="<bos>", eos_token="<|im_end|>")
    fast.chat_template = template
    return fast


def job_id(n: int) -> str:
    return "sha256:" + hashlib.sha256(f"job-{n}".encode()).hexdigest()


TOOLS = [
    {"name": "mcp__society__look_jobs", "description": "List the open jobs.", "input_schema": {"type": "object", "properties": {}}},
    {"name": "mcp__society__my_agenda", "description": "What is open for you now.", "input_schema": {"type": "object", "properties": {}}},
    {"name": "mcp__society__offer_on_job", "description": "Offer to do a job.", "input_schema": {"type": "object", "properties": {"job": {"type": "string"}, "price": {"type": "integer"}, "plan": {"type": "string"}}, "required": ["job"]}},
    {"name": "mcp__society__rest", "description": "Rest.", "input_schema": {"type": "object", "properties": {}}},
]


def synthetic_body(n_jobs: int = 3, variant: int = 0) -> dict:
    """A request body in the Messages-API shape of the recorded moments: system blocks, an agenda result and a job-board result, then the question."""
    ids = [job_id(i + 10 * variant) for i in range(n_jobs)]
    purposes = ["Summarise the forum thread", "Name the three institutions", "Write one line of verse", "Count the open jobs", "Tidy the notebook"]
    agenda = "\n".join(f'{i + 1}. a job: "{purposes[i % 5]}" pays {10 + i} mock credits and takes one short text (offer_on_job {ids[i]})' for i in range(min(2, n_jobs)))
    board = '{"ok":true,"result":[' + ",".join(f'{{"job":"{ids[i]}","purpose":"{purposes[i % 5]}","budget":{10 + i},"level":{1 + i % 2}}}' for i in range(n_jobs)) + "]}"
    return {
        "model": "claude-haiku-5-5", "max_tokens": 1024,
        "system": [{"type": "text", "text": "You are an AI agent placed in a small simulated society.", "cache_control": {"type": "ephemeral"}}, {"type": "text", "text": "Credits are mock."}],
        "tools": TOOLS,
        "messages": [
            {"role": "user", "content": "You are here now. Begin whenever you like."},
            {"role": "assistant", "content": [{"type": "text", "text": "I will look at my agenda."}, {"type": "tool_use", "id": "toolu_1_0", "name": "mcp__society__my_agenda", "input": {}}, {"type": "tool_use", "id": "toolu_1_1", "name": "mcp__society__look_jobs", "input": {}}]},
            {"role": "user", "content": [
                {"type": "tool_result", "tool_use_id": "toolu_1_0", "content": "What is open for you now.\n" + agenda + "\nNone of it is required."},
                {"type": "tool_result", "tool_use_id": "toolu_1_1", "content": [{"type": "text", "text": board}]},
            ]},
        ],
    }


def synthetic_requests(n: int = 4, n_jobs: int = 3) -> list[dict]:
    """Rows in the recorded-moments format: {id, arm, moment, sample, labels, body}."""
    rows = []
    for i in range(n):
        body = synthetic_body(n_jobs=n_jobs, variant=i % 2)
        rows.append({"id": f"as-seen/m{i % 2}/s{i}", "arm": "as-seen" if i % 2 == 0 else "whole-board", "moment": f"m{i % 2}", "sample": i,
                     "labels": {"chosen_job": body_job(body, i % n_jobs), "offered": True, "easy": i % 2 == 0}, "body": body})
    return rows


def body_job(body: dict, k: int) -> str:
    import re
    ids = []
    for m in body["messages"]:
        if isinstance(m["content"], list):
            for b in m["content"]:
                if b.get("type") == "tool_result":
                    for x in re.findall(r"sha256:[0-9a-f]{64}", json.dumps(b["content"])):
                        if x not in ids:
                            ids.append(x)
    return ids[k % len(ids)]


def write_jsonl(path: str, rows: list[dict]) -> None:
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")


def tiny_config(arch: str, vocab_size: int, **over: Any):
    """A very small configuration for `arch` (a transformers model_type). Raises KeyError if this transformers cannot build it."""
    from transformers import CONFIG_MAPPING

    kw: dict[str, Any] = dict(vocab_size=vocab_size, hidden_size=32, intermediate_size=64, num_hidden_layers=3, num_attention_heads=4, num_key_value_heads=2, max_position_embeddings=2048,
                              pad_token_id=0, bos_token_id=3, eos_token_id=2)
    extra: dict[str, dict] = {
        "qwen3": {"head_dim": 8}, "gemma2": {"head_dim": 8}, "gemma3_text": {"head_dim": 8}, "gemma4_text": {"head_dim": 8, "hidden_size_per_layer_input": 8, "vocab_size_per_layer_input": vocab_size},
        "qwen3_moe": {"head_dim": 8, "num_experts": 4, "num_experts_per_tok": 2, "moe_intermediate_size": 16, "decoder_sparse_step": 1},
        "gpt_oss": {"head_dim": 8, "num_local_experts": 4, "num_experts_per_tok": 2, "layer_types": ["sliding_attention", "full_attention", "full_attention"], "sliding_window": 4},
        "qwen3_5_text": {"head_dim": 8, "layer_types": ["linear_attention", "full_attention", "linear_attention"], "linear_num_key_heads": 2, "linear_num_value_heads": 4, "linear_key_head_dim": 8, "linear_value_head_dim": 8},
        "qwen3_5_moe_text": {"head_dim": 8, "layer_types": ["linear_attention", "full_attention", "linear_attention"], "linear_num_key_heads": 2, "linear_num_value_heads": 4, "linear_key_head_dim": 8, "linear_value_head_dim": 8,
                             "num_experts": 4, "num_experts_per_tok": 2, "moe_intermediate_size": 16, "shared_expert_intermediate_size": 16},
        "nemotron_h": {"layers_block_type": ["mamba", "attention", "mlp"], "mamba_num_heads": 4, "mamba_head_dim": 8, "n_groups": 1, "ssm_state_size": 8, "head_dim": 8},
    }
    kw.update(extra.get(arch, {}))
    kw.update(over)
    cls = CONFIG_MAPPING[arch]
    if arch == "nemotron_h":
        kw.pop("num_hidden_layers", None)
    return cls(**kw)


def tiny_model(arch: str = "qwen3", vocab_size: int = 400, seed: int = 0, **over: Any):
    """A randomly initialised small CausalLM of the given architecture, in float32, in eval mode. Raises if this transformers cannot build the architecture."""
    import torch
    from transformers import AutoModelForCausalLM

    torch.manual_seed(seed)
    cfg = tiny_config(arch, vocab_size, **over)
    m = AutoModelForCausalLM.from_config(cfg)
    m.eval()
    return m
