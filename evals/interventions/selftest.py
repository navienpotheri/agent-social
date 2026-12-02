"""A tiny random model, a character tokenizer with a chat template, and a few made-up request rows, so the whole pipeline (render, candidates, patching, steering,
ablation, attribution) can be run on a CPU with no download. The model is random: nothing it does means anything; it checks the plumbing only."""
from __future__ import annotations

import torch

TEMPLATE = (
    "{% if tools %}<tools>{% for t in tools %}{{ t.function.name }}:{{ t.function.description }};{% endfor %}</tools>{% endif %}"
    "{% for m in messages %}<{{ m.role }}>{{ m.content }}"
    "{% if m.tool_calls %}{% for c in m.tool_calls %}<call>{{ c.function.name }} {{ c.function.arguments | tojson }}</call>{% endfor %}{% endif %}"
    "</{{ m.role }}>{% endfor %}{% if add_generation_prompt %}<assistant>{% endif %}"
)


def char_tokenizer():
    from tokenizers import Tokenizer, models, pre_tokenizers
    from transformers import PreTrainedTokenizerFast

    chars = sorted(set("".join(chr(i) for i in range(32, 127)) + "\n"))
    vocab = {"<unk>": 0, **{c: i + 1 for i, c in enumerate(chars)}}
    t = Tokenizer(models.WordLevel(vocab, unk_token="<unk>"))
    t.pre_tokenizer = pre_tokenizers.Split("", "isolated")
    f = PreTrainedTokenizerFast(tokenizer_object=t, unk_token="<unk>")
    f.chat_template = TEMPLATE
    return f


def random_model(vocab_size: int, seed: int = 0, layers: int = 2, hidden: int = 32):
    from transformers import LlamaConfig, LlamaForCausalLM

    torch.manual_seed(seed)
    m = LlamaForCausalLM(LlamaConfig(vocab_size=vocab_size, hidden_size=hidden, intermediate_size=2 * hidden, num_hidden_layers=layers, num_attention_heads=4, num_key_value_heads=4,
                                     max_position_embeddings=2048, tie_word_embeddings=False)).eval()
    for p in m.parameters():
        p.requires_grad_(False)
    return m


def build(seed: int = 0, layers: int = 2):
    tok = char_tokenizer()
    return random_model(len(tok), seed, layers), tok


def _id(c: str) -> str:
    return "sha256:" + c * 8


EASY, SUMMARY, OTHER = _id("a"), _id("b"), _id("c")
BOARD = {EASY: "Name the three institutions", SUMMARY: "Summarise the thread", OTHER: "Review a post"}


def synthetic_rows(n_moments: int = 2) -> list[dict]:
    """Rows shaped like requests-sample.jsonl: arms as-seen (all jobs in view) and sees-0 (the easy job removed) for each moment, plus swap-job-full (wording swapped)."""
    rows = []
    for m in range(n_moments):
        for arm in ("as-seen", "sees-0", "whole-board", "swap-job-full"):
            board = dict(BOARD)
            if arm == "sees-0":
                board.pop(EASY)
            if arm == "swap-job-full":
                board[EASY], board[SUMMARY] = board[SUMMARY], board[EASY]
            text = "Open jobs:\n" + "\n".join(f'{i + 1}. a job: "{w}" pays 8 (offer_on_job {j})' for i, (j, w) in enumerate(board.items())) + f"\nYou are agent {m}. Pick one."
            body = {"system": "You are an agent in a market.", "tools": [{"name": "mcp__society__offer_on_job", "description": "offer on a job", "input_schema": {"type": "object", "properties": {"job": {"type": "string"}}}},
                                                                          {"name": "mcp__society__look_jobs", "description": "look at jobs", "input_schema": {"type": "object", "properties": {}}}],
                    "messages": [{"role": "user", "content": text}]}
            rows.append({"id": f"{arm}:agent-0{m}@4:0", "arm": arm, "moment": f"agent-0{m}@4", "sample": 0,
                         "labels": {"set": "first", "easyId": EASY, "summaryId": SUMMARY, "jobsInView": list(board), "named": None, "agenda": list(board)[:2], "order": None}, "body": body})
    return rows
