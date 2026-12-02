"""A tiny model with a PLANTED mechanism, to prove the tools work.

The task ("pick the row marked easy among 8 rows"): a prompt is  BOS, id1, mark1, id2, mark2, ..., id8, mark8, QUERY  where each id is one of 16 id tokens
(all different within a prompt) and exactly one mark is EASY (the rest HARD). The right next token, at QUERY, is the id of the row marked EASY. A small
Llama-style transformer (3 layers, random start) is trained on this for a few hundred steps until it gets it nearly always right. We know the mechanism has to
exist inside it (the easy mark has to reach the answer), though not exactly where, so the tests check that the tools find a location that does what the
tools say it does (patching there restores the choice; pushing along the learned direction raises the rate; removing it lowers it; random controls do not).

An effect found in this tiny model proves the tool works. It says nothing about any real model.
"""
from __future__ import annotations

import functools
from dataclasses import dataclass

import numpy as np
import torch

BOS, EASY, HARD, QUERY = 0, 1, 2, 3
ID0 = 4
N_IDS = 16
N_ROWS = 8
VOCAB = ID0 + N_IDS
T = 2 + 2 * N_ROWS  # BOS + rows + QUERY


def id_token(k: int) -> int:
    return ID0 + k


def make_prompt(ids: list[int], easy_row: int) -> list[int]:
    """ids: 8 distinct id indices (0..15); easy_row: which row (0..7) is marked easy."""
    seq = [BOS]
    for r, k in enumerate(ids):
        seq += [id_token(k), EASY if r == easy_row else HARD]
    return seq + [QUERY]


def easy_mark_position(row: int) -> int:
    return 2 + 2 * row


def id_position(row: int) -> int:
    return 1 + 2 * row


def sample_batch(rng: np.random.Generator, n: int) -> tuple[torch.Tensor, torch.Tensor]:
    xs, ys = [], []
    for _ in range(n):
        ids = rng.permutation(N_IDS)[:N_ROWS].tolist()
        e = int(rng.integers(N_ROWS))
        xs.append(make_prompt(ids, e))
        ys.append(id_token(ids[e]))
    return torch.tensor(xs), torch.tensor(ys)


def build_model(seed: int = 0, layers: int = 3, hidden: int = 48):
    from transformers import LlamaConfig, LlamaForCausalLM

    torch.manual_seed(seed)
    cfg = LlamaConfig(vocab_size=VOCAB, hidden_size=hidden, intermediate_size=2 * hidden, num_hidden_layers=layers, num_attention_heads=4, num_key_value_heads=4,
                      max_position_embeddings=64, tie_word_embeddings=False, rms_norm_eps=1e-5)
    return LlamaForCausalLM(cfg)


@dataclass
class Planted:
    model: torch.nn.Module
    accuracy: float
    steps: int


def train(seed: int = 0, steps: int = 600, batch: int = 128, lr: float = 3e-3, layers: int = 3, target_accuracy: float = 0.97) -> Planted:
    """Train the tiny model; stops early once a held-out batch is above target_accuracy."""
    model = build_model(seed, layers)
    rng = np.random.default_rng(seed + 1)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=0.0)
    for p in model.parameters():
        p.requires_grad_(True)
    model.train()
    acc, done = 0.0, 0
    for step in range(steps):
        x, y = sample_batch(rng, batch)
        loss = torch.nn.functional.cross_entropy(model(input_ids=x, use_cache=False).logits[:, -1], y)
        opt.zero_grad()
        loss.backward()
        opt.step()
        done = step + 1
        if (step + 1) % 25 == 0:
            acc = evaluate(model, seed + 99)
            if acc >= target_accuracy:
                break
    model.eval()
    for p in model.parameters():
        p.requires_grad_(False)
    return Planted(model, evaluate(model, seed + 99), done)


@torch.no_grad()
def evaluate(model, seed: int = 123, n: int = 512) -> float:
    was = model.training
    model.eval()
    x, y = sample_batch(np.random.default_rng(seed), n)
    acc = float((model(input_ids=x, use_cache=False).logits[:, -1].argmax(-1) == y).float().mean())
    model.train(was)
    return acc


@functools.lru_cache(maxsize=4)
def trained(seed: int = 0) -> Planted:
    """The trained model, cached for the test session."""
    return train(seed)


def candidates() -> list[list[int]]:
    """One candidate per id token: 'the answer is this id'."""
    return [[id_token(k)] for k in range(N_IDS)]


def pair(rng: np.random.Generator, easy_a: int | None = None, easy_b: int | None = None):
    """A clean prompt and a corrupted prompt: the same ids, the easy mark moved to another row. Returns (clean, corrupt, clean_answer_id_index, row_a, row_b)."""
    ids = rng.permutation(N_IDS)[:N_ROWS].tolist()
    a = int(rng.integers(N_ROWS)) if easy_a is None else easy_a
    b = int(rng.integers(N_ROWS - 1)) if easy_b is None else easy_b
    if easy_b is None and b >= a:
        b += 1
    return make_prompt(ids, a), make_prompt(ids, b), ids[a], a, b, ids
