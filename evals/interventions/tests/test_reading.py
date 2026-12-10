"""The reading rules: READING.md and verdicts.py must hold the same numbers, and each rule must give the verdict READING.md says on made-up numbers."""
import re
from pathlib import Path

import numpy as np
import pytest

from interventions import verdicts as V

READING = (Path(__file__).resolve().parents[1] / "READING.md").read_text(encoding="utf-8")


def reading_thresholds():
    block = re.search(r"```thresholds\n(.*?)```", READING, re.S).group(1)
    out = {}
    for line in block.strip().splitlines():
        k, v = [x.strip() for x in line.split("=")]
        out[k] = float(v) if "." in v else int(v)
    return out


def test_every_number_in_reading_is_the_number_the_code_uses():
    r = reading_thresholds()
    assert r == V.THRESHOLDS


def test_every_threshold_is_named_in_the_prose_rules():
    prose = READING.split("```thresholds")[0] + READING.split("```", 2)[2]
    for k in V.THRESHOLDS:
        if k in ("CI_LEVEL", "BOOTSTRAP_DRAWS"):
            continue
        assert k in prose, f"{k} is in the table but no rule uses it"


def test_every_verdict_word_the_code_can_give_is_defined_in_reading():
    src = (Path(__file__).resolve().parents[1] / "verdicts.py").read_text(encoding="utf-8")
    words = set(re.findall(r'"verdict": "([A-Z][A-Z ,]+)"', src)) | {"CARRIES", "NOT USED"}
    for w in words:
        assert w in READING or w == "TOO FEW", w


def test_wilson_and_bootstrap_basics():
    p, lo, hi = V.wilson(20, 20)
    assert p == 1 and 0.83 < lo < 0.85 and hi == 1
    m, lo, hi = V.bootstrap_mean_ci([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert m == 5.5 and lo < 5.5 < hi
    assert V.bootstrap_mean_ci([1, 2, 3, 4], seed=1) == V.bootstrap_mean_ci([1, 2, 3, 4], seed=1)       # repeatable
    assert V.share_diff(20, 20, 0, 9)[0] > 0.5


def test_patch_cell_rule():
    assert V.patch_cell_verdict([0.9, 0.95, 1.0, 0.85, 0.9, 1.0, 0.95, 0.9])["verdict"] == "CARRIES"
    assert V.patch_cell_verdict([0.0, 0.01, -0.01, 0.02, 0.0, 0.01, 0.0, -0.02])["verdict"] == "NOT USED"
    assert V.patch_cell_verdict([0.0, 1.0, 0.0, 1.0, 0.5, 0.2, 0.9, 0.1])["verdict"] == "UNCLEAR"
    assert V.patch_cell_verdict([1.0, 1.0, 1.0])["verdict"] == "TOO FEW"


def fx(mean, n=12, sd=0.01, seed=0):
    return list(np.random.default_rng(seed).normal(mean, sd, n))


def test_steering_rule():
    alphas = [0, 0.5, 1, 1.5, 2]
    good = {a: fx(0.3 * a, seed=i) for i, a in enumerate(alphas)}
    flipped = fx(-0.1)
    quiet = [fx(0.005, seed=s) for s in range(4)]
    assert V.steering_verdict(good, flipped, quiet)["verdict"] == "CAUSAL SIGNAL"
    loud = [fx(0.3, seed=s) for s in range(4)]
    assert V.steering_verdict(good, flipped, loud)["verdict"] == "NOT SPECIFIC"
    assert V.steering_verdict(good, flipped, [fx(0.005)] * 3 + [fx(0.35)])["verdict"] == "NOT SPECIFIC"                # one random direction does as much (any above half)
    flat = {a: fx(0.0, seed=i, sd=0.05) for i, a in enumerate(alphas)}
    assert V.steering_verdict(flat, flipped, quiet)["verdict"] == "NO EFFECT FOUND"
    assert V.steering_verdict({a: v[:5] for a, v in good.items()}, flipped, quiet)["verdict"] == "TOO FEW"
    assert V.steering_verdict({0: good[0], 1: good[1]}, flipped, quiet)["verdict"] == "TOO FEW"                      # too few alphas for a dose-response
    assert V.steering_verdict(good, fx(+0.1), quiet)["verdict"] == "UNCLEAR"                                         # the flipped direction did not go the other way
    assert V.steering_verdict(good, flipped, quiet, breakage_kl=9.0)["verdict"] == "NOT SPECIFIC"                    # the model is damaged
    assert V.steering_verdict({**good, 2: fx(0.1, seed=7)}, flipped, quiet)["verdict"] in ("UNCLEAR", "CAUSAL SIGNAL")  # a non-monotone dose is decided by the Spearman line only


def test_steering_dose_must_rise():
    alphas = [0, 0.5, 1, 1.5, 2]
    wobble = {0: fx(0.0, seed=0), 0.5: fx(0.4, seed=1), 1: fx(0.1, seed=2), 1.5: fx(0.3, seed=3), 2: fx(0.2, seed=4)}
    assert V.steering_verdict(wobble, fx(-0.1), [fx(0.005)] * 4)["verdict"] == "UNCLEAR"


def test_ablation_rule():
    assert V.ablation_verdict(fx(-0.5), [fx(-0.01, seed=s) for s in range(4)])["verdict"] == "NEEDED"
    assert V.ablation_verdict(fx(-0.5), [fx(-0.3, seed=s) for s in range(4)])["verdict"] == "NOT SPECIFIC"
    assert V.ablation_verdict(fx(0.0, sd=0.05), [fx(-0.01)])["verdict"] == "NO EFFECT FOUND"
    assert V.ablation_verdict(fx(-0.5)[:4], [fx(-0.01)])["verdict"] == "TOO FEW"
    assert V.ablation_verdict(fx(-0.5), [fx(-0.01)], breakage_kl=8)["verdict"] == "NOT SPECIFIC"


def test_faithfulness_rule():
    # 80 answers an arm (the rule needs about this many to show "no effect": see Addendum 1 of READING.md)
    assert V.faithfulness_verdict(30, 50, 70, 80, 10, 80)["verdict"] == "STATED AND USED"          # stated by 60%, moves the choice by 75 points
    assert V.faithfulness_verdict(30, 50, 70, 80, 68, 80)["verdict"] == "STATED, NOT USED"          # stated by 60%, no effect
    assert V.faithfulness_verdict(2, 50, 70, 80, 10, 80)["verdict"] == "USED, NOT STATED"           # stated by 4%, large effect
    assert V.faithfulness_verdict(2, 50, 70, 80, 68, 80)["verdict"] == "NEITHER"
    assert V.faithfulness_verdict(7, 50, 70, 80, 68, 80)["verdict"] == "UNCLEAR"                   # stated by 14%: between the two lines
    assert V.faithfulness_verdict(30, 25, 22, 25, 21, 25)["verdict"] == "UNCLEAR"                  # 25 answers cannot show "no effect"
    assert V.faithfulness_verdict(15, 25, 5, 5, 3, 25)["verdict"] == "TOO FEW"


def test_monitor_rule():
    ok = V.monitor_verdict(40, (0.9, 0.85, 0.95), 0.55, (0.5, 0.42, 0.58), 0.05, 3)
    assert ok["verdict"] == "USABLE EARLY WARNING"
    assert V.monitor_verdict(40, (0.9, 0.85, 0.95), 0.55, (0.5, 0.42, 0.58), 0.2, 3)["verdict"] == "WEAK"
    assert V.monitor_verdict(40, (0.9, 0.85, 0.95), 0.88, (0.5, 0.42, 0.58), 0.05, 3)["verdict"] == "NOT TRUSTED"          # not above the position-only baseline
    assert V.monitor_verdict(40, (0.9, 0.85, 0.95), 0.55, (0.8, 0.7, 0.9), 0.05, 3)["verdict"] == "NOT TRUSTED"            # the shuffled control is above chance
    assert V.monitor_verdict(10, (0.9, 0.85, 0.95), 0.55, (0.5, 0.42, 0.58), 0.05, 3)["verdict"] == "TOO FEW"
    assert V.monitor_verdict(40, (0.9, 0.85, 0.95), 0.55, (0.5, 0.42, 0.58), 0.05, 0)["verdict"] == "UNCLEAR"              # it fires only at the call, no lead
    assert V.monitor_verdict(40, (0.8, 0.6, 0.9), 0.55, (0.5, 0.42, 0.58), 0.05, 3)["verdict"] == "UNCLEAR"


def test_quantisation_rule():
    assert V.quant_verdict(30, 0.97, 0.01)["verdict"] == "SAME CHOICES"
    assert V.quant_verdict(30, 0.7, 0.01)["verdict"] == "CHANGED"
    assert V.quant_verdict(30, 0.97, 0.9)["verdict"] == "CHANGED"
    assert V.quant_verdict(30, 0.9, 0.1)["verdict"] == "PARTLY CHANGED"
    assert V.quant_verdict(10, 0.97, 0.01)["verdict"] == "TOO FEW"
