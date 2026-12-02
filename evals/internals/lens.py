"""The logit lens: read a stored state through the model's own final norm and output table.

Rules for the verdict: READING.md section C (written first). Shows what is PRESENT at a layer, not what the model USES.
Never runs a model: the final norm and the unembedding are arrays (given, or read from safetensors one tensor at a time).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

import numpy as np

from .store_api import PRESENT_NOT_USED, ActivationStore, label_of, three_in_a_row, wilson

MIN_PROMPTS = 20
MARGIN = 0.10
N_CONTROL = 50
FINAL_NORM_NAMES = ("model.norm.weight", "transformer.ln_f.weight", "gpt_neox.final_layer_norm.weight", "model.final_layernorm.weight", "norm.weight", "ln_f.weight")


@dataclass
class LensWeights:
    unembed: np.ndarray                    # [vocab, d_model]
    norm_weight: np.ndarray | None = None  # [d_model]
    norm_bias: np.ndarray | None = None
    norm_type: str = "rms"                 # "rms" | "layer" | "none"
    eps: float = 1e-6

    def apply_norm(self, X: np.ndarray) -> np.ndarray:
        X = np.asarray(X, dtype=np.float32)
        if self.norm_type == "none":
            return X
        if self.norm_type == "layer":
            X = X - X.mean(-1, keepdims=True)
            Y = X / np.sqrt((X ** 2).mean(-1, keepdims=True) + self.eps)
        else:
            Y = X / np.sqrt((X ** 2).mean(-1, keepdims=True) + self.eps)
        if self.norm_weight is not None:
            Y = Y * self.norm_weight
        if self.norm_bias is not None:
            Y = Y + self.norm_bias
        return Y

    def logits(self, X: np.ndarray) -> np.ndarray:
        return self.apply_norm(X) @ self.unembed.T.astype(np.float32)


def load_lens_weights(path, *, norm_name: str | None = None, unembed_name: str | None = None, eps: float = 1e-6) -> LensWeights:
    """From a safetensors file or folder: only the final norm and the unembedding are read (the rest of a 50 GB checkpoint is not)."""
    from .weights import UNEMBED_NAMES, open_checkpoint
    ck = open_checkpoint(path)
    un = unembed_name or next((n for n in UNEMBED_NAMES if n in ck.map), None)
    if un is None:
        raise KeyError("no unembedding tensor found; give unembed_name")
    nn_ = norm_name or next((n for n in FINAL_NORM_NAMES if n in ck.map), None)
    w = ck.tensor(nn_) if nn_ else None
    bias_name = nn_[:-len("weight")] + "bias" if nn_ else None
    b = ck.tensor(bias_name) if bias_name and bias_name in ck.map else None
    return LensWeights(unembed=ck.tensor(un), norm_weight=w, norm_bias=b, norm_type="layer" if b is not None else ("rms" if w is not None else "none"), eps=eps)


def targets_from_tokenizer(store: ActivationStore, tokenize: Callable[[str], list[int]], pids: list[str] | None = None, label: str = "chosen_job") -> dict[str, int]:
    """The first token of each prompt's chosen job (its id or its key, as the label holds it). `tokenize` is the model's own tokenizer."""
    out = {}
    for p in pids or store.prompt_ids():
        v = label_of(store, p, label)
        if v:
            ids = tokenize(str(v))
            if ids:
                out[p] = int(ids[0])
    return out


def rank_and_prob(logits: np.ndarray, target: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Rank (1 = top) and probability of each row's target token."""
    t = logits[np.arange(len(target)), target]
    rank = 1 + (logits > t[:, None]).sum(1)
    m = logits.max(1, keepdims=True)
    lse = (m[:, 0] + np.log(np.exp(logits - m).sum(1)))
    return rank, np.exp(t - lse)


@dataclass
class LensResult:
    kind: str
    position: str
    n: int
    rows: list[dict]
    verdict: str
    first_layer: int | None
    median_first_top1_layer: float | None
    notes: list[str] = field(default_factory=list)

    def markdown(self) -> str:
        v = self.verdict + (f" at layer {self.first_layer}" if self.first_layer is not None else "")
        L = ["### Logit lens", "", f"**Verdict: {v}.** {self.n} prompts with a chosen token ({self.kind}, position {self.position}). Median over prompts of the first layer at which the chosen token is top-1: "
             + (f"{self.median_first_top1_layer:g}" if self.median_first_top1_layer is not None else "never reached") + ". " + " ".join(self.notes), "",
             "| Layer | Top-1 share (95% interval) | Control share | Median rank | Mean probability |", "|---|---|---|---|---|"]
        for r in self.rows:
            L.append(f"| {r['layer']} | {r['top1']:.2f} ({r['lo']:.2f} to {r['hi']:.2f}) | {r['control']:.3f} | {r['median_rank']:g} | {r['mean_prob']:.3f} |")
        L += ["", "The lens reads early layers badly, so a NOT FOUND there says little.", f"*{PRESENT_NOT_USED}*", ""]
        return "\n".join(L)


def run_lens(store: ActivationStore, lens: LensWeights, targets: dict[str, int], *, kind: str = "resid_post", position: str = "last",
             layers: list[int] | None = None, n_control: int = N_CONTROL, seed: int = 0, chunk: int = 256) -> LensResult:
    pids = [p for p in store.prompt_ids() if p in targets]
    layers = layers if layers is not None else store.layers(kind)
    n = len(pids)
    if n < MIN_PROMPTS or not layers:
        return LensResult(kind, position, n, [], "TOO FEW", None, None)
    tgt = np.array([targets[p] for p in pids])
    rng = np.random.default_rng(seed)
    ctrl = [rng.permutation(tgt) for _ in range(n_control)]
    rows, ranks = [], np.zeros((n, len(layers)), dtype=np.int64)
    for j, L in enumerate(layers):
        X = store.matrix(kind, L, pids, position)
        rk, pr = np.zeros(n, dtype=np.int64), np.zeros(n)
        cs = np.zeros(n_control)
        for lo in range(0, n, chunk):
            lg = lens.logits(X[lo:lo + chunk])
            rk[lo:lo + chunk], pr[lo:lo + chunk] = rank_and_prob(lg, tgt[lo:lo + chunk])
            top = lg.argmax(1)
            for c in range(n_control):
                cs[c] += (top == ctrl[c][lo:lo + chunk]).sum()
        ranks[:, j] = rk
        k1 = int((rk == 1).sum())
        lo_, hi_ = wilson(k1, n)
        control = float(cs.mean() / n)
        rows.append({"layer": L, "top1": k1 / n, "lo": lo_, "hi": hi_, "control": control, "median_rank": float(np.median(rk)), "mean_prob": float(pr.mean()),
                     "passes": bool(lo_ >= control + MARGIN)})
    flags = [r["passes"] for r in rows]
    i = three_in_a_row(flags)
    if i is not None:
        v, k = "FOUND", rows[i]["layer"]
    elif not any(flags) and all(r["top1"] < r["control"] + MARGIN for r in rows):
        v, k = "NOT FOUND", None
    else:
        v, k = "UNCLEAR", None
    first = [layers[int(np.argmax(r == 1))] for r in ranks if (r == 1).any()]
    return LensResult(kind, position, n, rows, v, k, float(np.median(first)) if first else None)
