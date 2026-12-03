"""Adapters, hooks, loops, attention and router capture, on tiny randomly initialised models built from configurations (no download).

An architecture that this transformers version cannot build offline is skipped with a message, and listed as untested in STATUS.md.
"""
import warnings

import pytest
import torch
from torch import nn

from . import testkit
from .adapters import GenericDecoderAdapter, GptOssAdapter, NemotronHAdapter, QwenHybridAdapter, adapter_for
from .attention import AttentionProbe, attention_row, span_mass
from .hooks import Hooker
from .loops import ExecutionTracker, is_looped, parse_layers, probe_schedule, virtual_table
from .router import extract_topk

ARCHS = {  # model_type -> expected adapter class
    "llama": GenericDecoderAdapter, "qwen2": GenericDecoderAdapter, "qwen3": GenericDecoderAdapter, "qwen3_moe": GenericDecoderAdapter, "mistral": GenericDecoderAdapter,
    "ministral3": GenericDecoderAdapter, "gemma2": GenericDecoderAdapter, "gemma3_text": GenericDecoderAdapter, "gemma4_text": GenericDecoderAdapter, "olmo2": GenericDecoderAdapter,
    "olmo3": GenericDecoderAdapter, "deepseek_v3": GenericDecoderAdapter, "gpt_oss": GptOssAdapter, "qwen3_5_text": QwenHybridAdapter, "qwen3_5_moe_text": QwenHybridAdapter,
    "nemotron_h": NemotronHAdapter,
}
VOCAB = 64
_cache: dict[str, nn.Module] = {}


def build(arch: str, seed: int = 0):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            return testkit.tiny_model(arch, VOCAB, seed=seed)
    except Exception as e:  # noqa: BLE001
        pytest.skip(f"this transformers cannot build {arch} offline: {type(e).__name__}: {str(e)[:100]}")


def ids_for(T: int = 12):
    g = torch.Generator().manual_seed(1)
    return torch.randint(4, VOCAB, (1, T), generator=g)


@pytest.mark.parametrize("arch", list(ARCHS))
def test_adapter_finds_the_right_modules(arch):
    m = build(arch)
    ad = adapter_for(m)
    assert type(ad) is ARCHS[arch] and ad.known
    assert ad.n_layers == 3 and ad.d_model == 32 and ad.vocab_size == VOCAB
    assert all(a is b for a, b in zip(ad.blocks, m.model.layers))
    assert ad.final_norm() is not None and ad.final_norm() in list(m.model.children()) + list(m.modules())
    assert ad.embedding() is m.get_input_embeddings() and ad.unembedding() is m.get_output_embeddings()
    kinds = ad.available_kinds()
    assert "resid_post" in kinds and "resid_pre" in kinds
    d = ad.describe()
    assert d["n_layers"] == 3 and d["tested_on_real_model"] is False
    if arch in ("qwen3_moe", "gpt_oss", "qwen3_5_moe_text"):
        assert ad.is_moe() and "router" in kinds and ad.top_k() == 2 and ad.n_experts() == 4
        assert all(ad.router_module(i) is not None for i in range(3))
        assert ad.router_module(0) is (m.model.layers[0].mlp.router if arch == "gpt_oss" else m.model.layers[0].mlp.gate)
    elif arch != "nemotron_h":
        assert not ad.is_moe() and "router" not in kinds
    if arch == "nemotron_h":
        assert "mixer_out" in kinds and "attn_out" not in kinds and ad.layer_types == ["mamba", "attention", "mlp"]
        assert [ad.has_attention_matrix(i) for i in range(3)] == [False, True, False]
    if arch.startswith("qwen3_5"):
        assert ad.layer_types == ["linear_attention", "full_attention", "linear_attention"]
        assert [ad.has_attention_matrix(i) for i in range(3)] == [False, True, False]
        assert ad.attn_module(0) is m.model.layers[0].linear_attn and ad.attn_module(1) is m.model.layers[1].self_attn
    if arch == "gpt_oss":
        assert ad.layer_types == ["sliding_attention", "full_attention", "full_attention"]


def test_the_nemotron_adapter_finds_its_attention_blocks_under_either_name_the_config_can_give_them():
    # transformers 5.10 names a block "attention" (layers_block_type); 5.22 names it "full_attention" and a Mamba block "linear_attention" (layer_types). The adapter knew only the first, found no attention
    # block on the pod's library and stored no attention pattern for Nemotron-3-Nano (register row ACT8). Whatever library is installed, a block the config calls an attention block must be found.
    m = build("nemotron_h")
    ad = adapter_for(m)
    for names in (["mamba", "attention", "mlp"], ["linear_attention", "full_attention", "moe"]):
        ad.layer_types = list(names)
        assert [ad.has_attention_matrix(i) for i in range(3)] == [False, True, False], names
        assert ad.attn_module(0) is None and ad.attn_module(2) is None and ad.attn_module(1) is m.model.layers[1].mixer, names
        assert "attn_pattern" in ad.available_kinds(), names
    ad.layer_types = ["linear_attention", "moe", "moe"]
    assert not any(ad.has_attention_matrix(i) for i in range(3)) and "attn_pattern" not in ad.available_kinds()


def test_unknown_architecture_falls_back_loudly():
    class Odd(nn.Module):
        def __init__(self):
            super().__init__()
            self.config = type("C", (), {"model_type": "zorblax", "hidden_size": 8, "vocab_size": 10, "get_text_config": lambda self, decoder=True: self})()
            self.stack = nn.ModuleList([nn.Linear(8, 8) for _ in range(4)])
            self.emb = nn.Embedding(10, 8)

        def get_input_embeddings(self):
            return self.emb

        def get_output_embeddings(self):
            return None
    with pytest.warns(UserWarning, match="UNKNOWN ARCHITECTURE"):
        ad = adapter_for(Odd())
    assert type(ad) is GenericDecoderAdapter and not ad.known and ad.n_layers == 4 and ad.root_path == "stack"


@pytest.mark.parametrize("arch", list(ARCHS))
def test_hooks_do_not_change_the_answer_and_have_the_right_shape(arch):
    m = build(arch)
    ad = adapter_for(m)
    ids = ids_for()
    T = ids.shape[1]
    with torch.no_grad():
        base = m(ids).logits.clone()
    kinds = [k for k in ad.available_kinds() if k not in ("attn_pattern",)]
    hk = Hooker(ad, {k: [0, 1, 2] for k in kinds}).install()
    try:
        hk.begin([T - 1, 3], T)
        with torch.no_grad():
            out = m(ids).logits
        hk.end()
        recs, routers = hk.collect()
        with torch.no_grad():
            after_off = m(ids).logits
    finally:
        hk.remove()
    assert torch.equal(base, out), "hooked logits differ from unhooked (bit for bit)"
    assert torch.equal(base, after_off)
    for k in kinds:
        if k == "router":
            continue
        for v in range(3):
            if ad.module_for(k, v)[0] is not None:
                assert recs[(k, v)].shape == (2, 32), (k, v)
    # resid_post of block v equals resid_pre of block v+1 (the stream passes straight on); and the last equals what the final norm reads
    for v in range(2):
        assert torch.equal(recs[("resid_post", v)], recs[("resid_pre", v + 1)])
    if "router" in kinds:
        assert sorted(routers) == [0, 1, 2]
        ids_, w = routers[0]
        assert ids_.shape == (2, 2) and w.shape == (2, 2) and ((ids_ >= 0) & (ids_ < 4)).all()
    # no leftover hooks
    assert not any(len(mod._forward_hooks) or len(mod._forward_pre_hooks) for mod in m.modules())


def test_resid_post_last_layer_feeds_the_logits():
    m = build("llama")
    ad = adapter_for(m)
    ids = ids_for()
    T = ids.shape[1]
    hk = Hooker(ad, {"resid_post": [0, 1, 2]}).install()
    try:
        hk.begin([T - 1], T)
        with torch.no_grad():
            logits = m(ids).logits
        recs, _ = hk.collect()
    finally:
        hk.remove()
    with torch.no_grad():
        lens = ad.logits_from_hidden(recs[("resid_post", 2)])
    assert torch.allclose(lens[0], logits[0, -1], atol=1e-5)


def test_decoding_positions_other_than_last_and_wrong_length_forward_is_ignored():
    m = build("llama")
    ad = adapter_for(m)
    ids = ids_for(12)
    hk = Hooker(ad, {"resid_post": [1]}).install()
    try:
        hk.begin([11], 12)
        with torch.no_grad():
            m(ids[:, :5])            # a forward pass of another length (as with a cache step): nothing recorded
        assert hk.collect()[0] == {}
    finally:
        hk.remove()


# --------------------------------------------------------------------------- attention

ATTN_ARCHS = ["llama", "qwen3", "gemma2", "gemma3_text", "olmo3", "gpt_oss", "qwen3_5_text", "qwen3_moe", "nemotron_h", "mistral"]


@pytest.mark.parametrize("arch", ATTN_ARCHS)
def test_attention_row_matches_transformers_own_attention_weights(arch):
    ref_m = build(arch)
    ref_m.set_attn_implementation("eager") if ref_m.config._attn_implementation != "eager" else None
    ad = adapter_for(ref_m)
    ids = ids_for(12)
    T = 12
    with torch.no_grad():
        ref = ref_m(ids, output_attentions=True).attentions
    m = build(arch)                       # same seed: same weights; its own default attention implementation
    ad2 = adapter_for(m)
    impl = m.config._attn_implementation
    spans = [(0, 3), (3, 4), (6, 12)]
    tr = ExecutionTracker(ad2.blocks).install()
    tr.begin()
    with AttentionProbe(m, tr, {0, 1, 2}, T - 1, spans, T, per_head=True) as pr:
        with torch.no_grad():
            m(ids)
    tr.remove()
    checked = 0
    for layer in range(3):
        if not ad.has_attention_matrix(layer):
            assert layer not in pr.records or arch == "qwen3_5_text"
            continue
        want = ref[layer] if len(ref) == 3 else ref[sum(ad.has_attention_matrix(j) for j in range(layer))]   # a hybrid model returns weights only for its attention layers
        assert want is not None, (arch, layer)
        w = want[0, :, T - 1, :]
        exp = torch.stack([w[:, a:b].sum(-1) for a, b in spans], dim=-1)
        got = pr.records[layer]
        assert got.shape == exp.shape
        if impl == "sdpa" and arch == "gemma2":
            continue   # the model's sdpa path ignores the soft-cap that its eager path applies; the probe mirrors the path in use, so no comparison to eager
        assert torch.allclose(got, exp, atol=1e-5), (arch, layer, (got - exp).abs().max())
        checked += 1
    assert checked >= 1 or arch == "gemma2"


def test_sinks_and_sliding_window_change_the_row():
    q = torch.randn(1, 4, 10, 8)
    k = torch.randn(1, 2, 10, 8)
    plain = attention_row(q, k, 9, 0.35)
    assert torch.allclose(plain.sum(-1), torch.ones(4))
    win = attention_row(q, k, 9, 0.35, sliding_window=3)
    assert (win[:, :7] == 0).all() and torch.allclose(win.sum(-1), torch.ones(4))
    sink = attention_row(q, k, 9, 0.35, sinks=torch.full((4,), 3.0))
    assert (sink.sum(-1) < 0.9).all()
    mean = span_mass(plain, [(0, 5), (5, 10)], per_head=False)
    assert mean.shape == (1, 2) and torch.allclose(mean.sum(), torch.tensor(1.0))


def test_probe_restores_the_attention_registry():
    from transformers.modeling_utils import ALL_ATTENTION_FUNCTIONS
    m = build("gpt_oss")
    before = dict(ALL_ATTENTION_FUNCTIONS._global_mapping)
    ad = adapter_for(m)
    tr = ExecutionTracker(ad.blocks).install()
    with AttentionProbe(m, tr, {0}, 11, [(0, 2)], 12):
        pass
    tr.remove()
    assert dict(ALL_ATTENTION_FUNCTIONS._global_mapping) == before


# --------------------------------------------------------------------------- loops and router

class _Blk(nn.Module):
    def __init__(self):
        super().__init__()
        self.lin = nn.Linear(6, 6)

    def forward(self, x):
        return x + torch.tanh(self.lin(x))


class FakeLooped(nn.Module):
    """blocks 0, 1, 2, 3 run as 0, 1, 2, 1, 2, 1, 2, 3 (the middle two loop three times)."""

    def __init__(self):
        super().__init__()
        self.config = type("C", (), {"model_type": "inkling", "hidden_size": 6, "vocab_size": 9, "get_text_config": lambda self, decoder=True: self})()
        self.emb = nn.Embedding(9, 6)
        self.layers = nn.ModuleList([_Blk() for _ in range(4)])
        self.norm = nn.LayerNorm(6)
        self.head = nn.Linear(6, 9, bias=False)

    def get_input_embeddings(self):
        return self.emb

    def get_output_embeddings(self):
        return self.head

    def forward(self, input_ids=None, use_cache=False):
        x = self.emb(input_ids)
        for b in (0, 1, 2, 1, 2, 1, 2, 3):
            x = self.layers[b](x)
        return type("O", (), {"logits": self.head(self.norm(x))})()


def test_a_looped_block_gets_one_virtual_layer_per_pass_and_nothing_is_overwritten():
    m = FakeLooped().eval()
    ids = torch.randint(0, 9, (1, 5))
    sched = probe_schedule(m, list(m.layers), ids)
    assert sched == [0, 1, 2, 1, 2, 1, 2, 3] and is_looped(sched)
    table = virtual_table(sched)
    assert table[3] == {"layer": 3, "block": 1, "pass": 1} and table[6] == {"layer": 6, "block": 2, "pass": 2}
    ad = adapter_for(m)                     # model_type "inkling" -> the Inkling adapter, blocks found by searching
    from .adapters import InklingAdapter
    assert isinstance(ad, InklingAdapter) and ad.n_layers == 4 and ad.root_path == "layers"
    hk = Hooker(ad, {"resid_post": list(range(8))}, schedule=sched).install()
    try:
        hk.begin([4], 5)
        with torch.no_grad():
            m(input_ids=ids)
        recs, _ = hk.collect()
    finally:
        hk.remove()
    assert sorted(v for (_, v) in recs) == list(range(8))
    # the three passes of block 1 give three different vectors
    assert not torch.equal(recs[("resid_post", 1)], recs[("resid_post", 3)]) and not torch.equal(recs[("resid_post", 3)], recs[("resid_post", 5)])
    # and they are the true intermediate values: re-run by hand
    with torch.no_grad():
        x = m.emb(ids)
        outs = []
        for b in (0, 1, 2, 1, 2, 1, 2, 3):
            x = m.layers[b](x)
            outs.append(x[0, 4])
    for v in range(8):
        assert torch.allclose(recs[("resid_post", v)][0], outs[v])


def test_an_ordinary_model_has_the_identity_schedule():
    m = build("llama")
    ad = adapter_for(m)
    sched = probe_schedule(m, ad.blocks, ids_for())
    assert sched == [0, 1, 2] and not is_looped(sched)


def test_layer_specs():
    assert parse_layers("all", 4) == [0, 1, 2, 3]
    assert parse_layers("every:2", 5) == [0, 2, 4]
    assert parse_layers("every:3", 6) == [0, 3, 5]
    assert parse_layers("0,2-3,-1", 6) == [0, 2, 3, 5]
    with pytest.raises(ValueError):
        parse_layers("0,9", 4)


def test_router_output_forms():
    logits = torch.tensor([[0.1, 2.0, 0.3, 1.0]] * 3)
    ids, w = extract_topk(logits, 2, 4)
    assert ids.tolist() == [[1, 3]] * 3 and torch.allclose(w.sum(-1), torch.ones(3))
    ids2, w2 = extract_topk((logits, torch.tensor([[0.7, 0.3]] * 3), torch.tensor([[1, 3]] * 3)), 2, 4)
    assert ids2.tolist() == [[1, 3]] * 3 and torch.allclose(w2[0], torch.tensor([0.7, 0.3]))
    ids3, _ = extract_topk((torch.zeros(3, 2), torch.tensor([[1, 3]] * 3)), 2, 4)
    assert ids3.tolist() == [[1, 3]] * 3
