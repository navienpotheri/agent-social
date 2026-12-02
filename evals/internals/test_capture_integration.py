"""The capture tool's store, read by the analysis report (the lead, 2 December 2026, after the two lanes were merged).

A tiny random model on a CPU: this shows that the two lanes' layouts meet, and that the report says TOO FEW where the data cannot support a verdict.
It says nothing about any real model."""
import warnings

import pytest

pytest.importorskip("torch")
pytest.importorskip("transformers")

from evals.activations import capture, testkit      # noqa: E402
from evals.internals import report                    # noqa: E402


def test_the_report_runs_on_a_store_the_capture_tool_wrote(tmp_path):
    tok = testkit.tiny_tokenizer()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        model = testkit.tiny_model("qwen3", len(tok), seed=3)
    model.save_pretrained(str(tmp_path / "model"))
    tok.save_pretrained(str(tmp_path / "model"))
    testkit.write_jsonl(str(tmp_path / "requests.jsonl"), testkit.synthetic_requests(24, n_jobs=3))
    code = capture.main(["--model", str(tmp_path / "model"), "--requests", str(tmp_path / "requests.jsonl"), "--out", str(tmp_path / "store"),
                         "--model-dtype", "float32", "--layers", "all", "--kinds", "resid_post", "--positions", "last", "--choices", "off"])
    assert code == 0
    out = tmp_path / "report.md"
    assert report.main(["--store", str(tmp_path / "store"), "--quick", "--out", str(out)]) == 0
    text = out.read_text(encoding="utf-8")
    assert "## Verdicts" in text
    table = text.split("## Verdicts", 1)[1].split("Verdict words:", 1)[0]
    assert "probes" in table and "topology" in table
    assert "ERROR" not in table                       # an adapter that fails is reported as ERROR; none may here
    assert "**TOO FEW**" in table                     # two moments of the same two prompts cannot support a probe verdict
