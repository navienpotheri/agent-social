"""The pod driver capture_models.sh: its functions run with a stand-in for the capture command (no GPU, no model), and what it logs is what the watcher on the laptop reads."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

DRIVER = (Path(__file__).parent / "capture_models.sh").as_posix()
BASH = shutil.which("bash")

HARNESS = r'''
set -u
T=$(mktemp -d)
export CAPTURE_MODELS_NOMAIN=1 KIT=$T RES=$T/res ACT=$T/res/activations LOGF=$T/log.jsonl PROGRESS_EVERY_S=4
source "__DRIVER__"
python() {      # a stand-in for the capture command: three prompts, then a manifest; every other use of python is the real one
  if [ "${1:-}" = "-m" ]; then
    local out=""; while [ $# -gt 0 ]; do [ "$1" = "--out" ] && out=$2; shift; done
    echo "capturing 3 prompts (0 already done) with fake" >&2
    [ "${FAKE_OOM:-0}" = 1 ] && echo "FAILED live:a:9 (999 tokens) [out of memory]: OutOfMemoryError: x" >&2
    for i in 1 2 3; do echo "[$i/3] live:a:$i tokens=100 chosen_prob=0.5 2.0s" >&2; sleep 3; done
    mkdir -p "$out"; echo '{"n_prompts":3,"capture_summary":{"processed":3,"failed":[],"not_run":0,"seconds":9.0,"stopped_by_stop_at":false}}' > "$out/manifest.json"
    return ${FAKE_EXIT:-0}
  fi
  command python "$@"
}
mkdir -p "$ACT/ids"; echo '{"id":"a"}' > "$ACT/ids/x-offers.ids.jsonl"; echo '{"schema":1}' > "$ACT/ids/x-offers.ids.jsonl.meta.json"
__BODY__
echo "---LOG"; cat "$LOGF"
echo "---TGZ"; tar tzf "$ACT/x-decision.tgz" 2>&1 | sed 's/^\.\///' | head -20
'''


def run(body: str, env: dict | None = None) -> tuple[list[dict], list[str], str]:
    script = HARNESS.replace("__DRIVER__", DRIVER).replace("__BODY__", body)
    p = subprocess.run([BASH, "-c", script], capture_output=True, text=True, timeout=120, env={**__import__("os").environ, **(env or {})})
    out = p.stdout
    log_part = out.split("---LOG")[1].split("---TGZ")[0] if "---LOG" in out else ""
    tgz = out.split("---TGZ")[1].strip().splitlines() if "---TGZ" in out else []
    events = [json.loads(line) for line in log_part.strip().splitlines() if line.strip()]
    return events, tgz, out + p.stderr


pytestmark = pytest.mark.skipif(BASH is None, reason="bash is not installed")


def test_a_capture_logs_start_progress_and_end_and_packs_the_store():
    events, tgz, text = run('cap x some/model "$T/req" "$ACT/ids/x-offers.ids.jsonl" 2026-12-03T20:00:00Z --layers all --kinds resid_post; echo "RC=$?"')
    names = [e["event"] for e in events]
    assert names[0] == "capture-start" and names[-1] == "capture-end" and "capture-progress" in names, text
    start, end = events[0], events[-1]
    assert start["label"] == "x" and start["stopAt"] == "2026-12-03T20:00:00Z" and start["rows"] == 1 and start["ids"] == "x-offers.ids.jsonl"
    prog = [e for e in events if e["event"] == "capture-progress"][0]
    assert prog["of"] == 3 and prog["done"] >= 1 and prog["failed"] == 0 and prog["lastPromptS"] == "2.0"
    assert end["exit"] == 0 and end["summary"] == {"prompts": 3, "processed": 3, "failed": 0, "notRun": 0, "seconds": 9.0, "stoppedByClock": False}
    assert "RC=0" in text and any(x.endswith("manifest.json") for x in tgz) and any(x.endswith("capture.log") for x in tgz) and any(x.endswith("x-offers.ids.jsonl") for x in tgz)
    assert not any("_partial" in x for x in tgz)


def test_a_failed_capture_is_logged_with_its_exit_code_and_the_run_can_go_on():
    events, _, text = run('cap x some/model "$T/req" "$ACT/ids/x-offers.ids.jsonl" 2026-12-03T20:00:00Z; echo "RC=$?"', env={"FAKE_EXIT": "3", "FAKE_OOM": "1"})
    names = [e["event"] for e in events]
    assert "capture-failed" in names and names[-1] == "capture-end", text
    failed = [e for e in events if e["event"] == "capture-failed"][0]
    assert failed["exit"] == 3 and failed["minutes"] == 0 and failed["error"].strip()          # the last lines of the capture's log travel with the event
    assert "RC=3" in text and events[-1]["exit"] == 3
    prog = [e for e in events if e["event"] == "capture-progress"]
    assert prog and prog[-1]["failed"] == 1


def test_no_ids_file_is_a_logged_failure_and_nothing_runs():
    events, _, text = run('cap x some/model "$T/req" "$T/missing.jsonl" 2026-12-03T20:00:00Z; echo "RC=$?"')
    assert [e["event"] for e in events] == ["capture-failed"] and "no ids file" in events[0]["error"] and "RC=1" in text


def test_waiting_for_an_hour_end_returns_when_the_session_log_has_it():
    events, _, text = run('echo \'{"at":"2026-12-03T18:30:00Z","label":"qwen3-8-27b","event":"hour-end","code":0}\' > "$LOGF"; wait_for_hour_end qwen3-8-27b; echo "RC=$?"; '
                          'echo \'{"at":"2026-12-03T18:30:00Z","event":"hour-end","label":"other"}\' > "$LOGF"; timeout 3 bash -c \'true\'; echo done')
    assert "RC=0" in text


# ---- the two drivers that ran the corrected captures on 3-4 December: capture_models_v2.sh and capture_noreason.sh ----
# They are sourced here (so the stand-ins for the capture command, nvidia-smi and pgrep are in scope) with the real session-log, GPU-wait and tarball code behind them.

DRIVER_V2 = (Path(__file__).parent / "capture_models_v2.sh").as_posix()
DRIVER_NOREASON = (Path(__file__).parent / "capture_noreason.sh").as_posix()

DRIVER_HARNESS = r'''
set -u
T=$(mktemp -d)
export CAPTURE_MODELS_NOMAIN=1 KIT=$T RES=$T/res ACT=$T/res/activations LOGF=$T/log.jsonl PROGRESS_EVERY_S=4 QWEN_START_DELAY_S=1 WAIT_POLL_S=1
mkdir -p "$ACT/ids" "$RES/live-hour/qwen3-8-27b/out/cohort-1"
for m in gpt-oss-20b nemotron-3-nano qwen3-8-27b; do echo '{"id":"a"}' > "$ACT/ids/$m-offers.ids.jsonl"; echo '{"schema":1}' > "$ACT/ids/$m-offers.ids.jsonl.meta.json"; done
echo '{"at":"2026-12-03T10:00:00Z","event":"capture-end","label":"nemotron-3-nano","exit":0}' > "$LOGF"      # an old end of the first capture: a lane must not take it for the new one
echo '{"at":"2026-12-03T10:00:00Z","event":"capture-end","label":"qwen3-8-27b","exit":0}' >> "$LOGF"
python() {      # a stand-in for the capture command; every other use of python is the real one
  if [ "${1:-}" = "-m" ]; then
    local out=""; local args="$*"; while [ $# -gt 0 ]; do [ "$1" = "--out" ] && out=$2; shift; done
    echo "CALL $args" >> "$T/calls.txt"
    echo "[1/1] live:a:1 tokens=100 chosen_prob=0.5 0.1s" >&2
    mkdir -p "$out"; echo '{"n_prompts":1,"capture_summary":{"processed":1,"failed":[],"not_run":0,"seconds":0.1,"stopped_by_stop_at":false}}' > "$out/manifest.json"
    sleep 3
    return 0
  fi
  command python "$@"
}
nvidia-smi() { echo 0; }
pgrep() { return 1; }
__BODY__
echo "---LOG"; cat "$LOGF"
echo "---CALLS"; cat "$T/calls.txt" 2>/dev/null
echo "---GPU"; head -3 "$ACT/gpu-mem.csv" 2>/dev/null
'''


def run_driver(body: str) -> tuple[list[dict], list[dict], list[str], str]:
    import os
    import shlex
    script = DRIVER_HARNESS.replace("__BODY__", body)
    p = subprocess.run([BASH, "-c", script], capture_output=True, text=True, timeout=120, env={**os.environ})      # a driver that waits for an event that never comes fails here, not never
    out = p.stdout
    log_part = out.split("---LOG")[1].split("---CALLS")[0] if "---LOG" in out else ""
    calls_part = out.split("---CALLS")[1].split("---GPU")[0] if "---CALLS" in out else ""
    gpu = out.split("---GPU")[1].strip().splitlines() if "---GPU" in out else []
    events = [json.loads(line) for line in log_part.strip().splitlines() if line.strip()]
    calls = []
    for line in calls_part.strip().splitlines():
        toks = shlex.split(line.replace("CALL ", "", 1))
        opts: dict = {}
        i = 0
        while i < len(toks):
            if toks[i].startswith("--"):
                if i + 1 < len(toks) and not toks[i + 1].startswith("--"):
                    opts[toks[i]] = toks[i + 1]
                    i += 2
                    continue
                opts[toks[i]] = True
            i += 1
        calls.append(opts)
    return events, calls, gpu, out + p.stderr


def _at(events: list[dict], event: str, label: str) -> int:
    return next(i for i, e in enumerate(events) if e["event"] == event and e.get("label") == label)


def test_the_second_driver_runs_gpt_oss_alone_then_nemotron_and_qwen_together():
    events, calls, gpu, text = run_driver('source "%s" 2026-12-03T19:00:00Z 2026-12-03T19:30:00Z 2026-12-03T19:45:00Z; echo "RC=$?"' % DRIVER_V2)
    assert "RC=0" in text, text
    # the order: gpt-oss alone, then Nemotron starts, Qwen starts while Nemotron is still running, both end, then the run ends
    new = events[2:]      # the two old lines the harness put there
    run_start = _at(new, "capture-run-start", "all")
    gpt_start, gpt_end = _at(new, "capture-start", "gpt-oss-20b"), _at(new, "capture-end", "gpt-oss-20b")
    nem_start, nem_end = _at(new, "capture-start", "nemotron-3-nano"), _at(new, "capture-end", "nemotron-3-nano")
    qw_start, qw_end = _at(new, "capture-start", "qwen3-8-27b"), _at(new, "capture-end", "qwen3-8-27b")
    assert run_start < _at(new, "capture-gpu-free", "all") < gpt_start < gpt_end < nem_start < qw_start < nem_end, [e["event"] + ":" + e.get("label", "") for e in new]
    assert qw_start < qw_end and new[-1]["event"] == "capture-run-end"
    assert [e["exit"] for e in new if e["event"] == "capture-end"] == [0, 0, 0]
    # what each capture was asked for
    by_model = {c["--model"]: c for c in calls}
    assert set(by_model) == {"openai/gpt-oss-20b", "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16", "Qwen/Qwen3.8-27B"}
    for c in calls:
        assert c["--decision"] == "reply" and c["--order"] == "interleaved" and c["--positions"] == "last,decision" and c["--verify-choices"] == "3"
        assert c["--dtype"] == "float16" and c["--model-dtype"] == "bfloat16" and c["--server-tokenizer"] == "same" and c["--layers"] == "all"
        assert "--drop-reasoning" not in c and "--trust-remote-code" not in c       # the reasoning is written back; Nemotron runs without its remote code (it needs mamba_ssm)
    g, n, q = by_model["openai/gpt-oss-20b"], by_model["nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16"], by_model["Qwen/Qwen3.8-27B"]
    assert (g["--stop-at"], n["--stop-at"], q["--stop-at"]) == ("2026-12-03T19:00:00Z", "2026-12-03T19:30:00Z", "2026-12-03T19:45:00Z")
    assert g["--attn-implementation"] == "eager" and g["--max-tokens"] == "12500" and "router" in g["--kinds"]
    assert "--attn-implementation" not in n and "--attn-implementation" not in q and n["--max-tokens"] == q["--max-tokens"] == "30000"
    assert n["--kinds"] == "resid_post,mixer_out,attn_pattern,router" and q["--kinds"] == "resid_post,attn_out,mlp_out,attn_pattern"
    assert g["--server-ids"].endswith("gpt-oss-20b-offers.ids.jsonl") and q["--requests"].endswith("cohort-1")      # Qwen's newest run folder
    assert g["--out"].endswith("/gpt-oss-20b-decision") and n["--out"].endswith("/nemotron-3-nano-decision")
    assert gpu and gpu[0].split(",")[1] == "0"        # the GPU memory sampler wrote its first line


def test_the_answer_at_once_driver_waits_for_each_main_capture_to_end_and_drops_the_reasoning():
    # the main captures "end" a few seconds after the driver starts: the lines are written the way `ev` writes them (the function is not defined yet where this background shell is forked)
    body = ('( sleep 2; echo \'{"at":"2026-12-03T19:40:00Z","event":"capture-end","label":"nemotron-3-nano","exit":0}\' >> "$LOGF"; sleep 2; '
            'echo \'{"at":"2026-12-03T19:40:02Z","event":"capture-end","label":"qwen3-8-27b","exit":0}\' >> "$LOGF" ) > /dev/null 2>&1 &\n'
            'source "%s" 2026-12-03T20:30:00Z 2026-12-03T20:31:00Z 2026-12-03T20:45:00Z; echo "RC=$?"' % DRIVER_NOREASON)
    events, calls, gpu, text = run_driver(body)
    assert "RC=0" in text, text
    new = events[2:]
    # the old end lines did not start the lanes: the two answer-at-once captures start after the NEW ends of the main captures
    nem_main_end, qw_main_end = _at(new, "capture-end", "nemotron-3-nano"), _at(new, "capture-end", "qwen3-8-27b")
    nem_start, qw_start = _at(new, "capture-start", "nemotron-3-nano-noreasoning"), _at(new, "capture-start", "qwen3-8-27b-noreasoning")
    assert nem_main_end < nem_start and qw_main_end < qw_start
    assert nem_start < qw_start, "Nemotron's lane is released first by the stand-in's timing"
    # gpt-oss runs alone, after both lanes have ended
    gpt_start = _at(new, "capture-start", "gpt-oss-20b-noreasoning")
    assert gpt_start > _at(new, "capture-end", "nemotron-3-nano-noreasoning") and gpt_start > _at(new, "capture-end", "qwen3-8-27b-noreasoning")
    assert new[-1]["event"] == "capture-run-end" and new[-1]["label"] == "all-noreasoning" and _at(new, "capture-gpu-free", "all") < gpt_start
    # every capture drops the reasoning, writes the same moments, and keeps only the two kinds the reading uses
    assert len(calls) == 3
    for c in calls:
        assert c["--drop-reasoning"] is True and c["--decision"] == "reply" and c["--order"] == "interleaved" and c["--kinds"] == "resid_post,attn_pattern"
    labels = sorted(c["--out"].rsplit("/", 1)[1] for c in calls)
    assert labels == ["gpt-oss-20b-noreasoning-decision", "nemotron-3-nano-noreasoning-decision", "qwen3-8-27b-noreasoning-decision"]
    stops = {c["--out"].rsplit("/", 1)[1]: c["--stop-at"] for c in calls}
    assert stops == {"nemotron-3-nano-noreasoning-decision": "2026-12-03T20:30:00Z", "qwen3-8-27b-noreasoning-decision": "2026-12-03T20:31:00Z", "gpt-oss-20b-noreasoning-decision": "2026-12-03T20:45:00Z"}
    gpt = next(c for c in calls if c["--out"].endswith("gpt-oss-20b-noreasoning-decision"))
    assert gpt["--attn-implementation"] == "eager" and gpt["--max-tokens"] == "12500"
    assert gpu and gpu[0].split(",")[1] == "0"


DRIVER_NEMOTRON_BLOCK = (Path(__file__).parent / "capture_nemotron_block.sh").as_posix()


def test_the_nemotron_re_run_starts_at_once_and_its_answer_at_once_capture_when_the_qwen_one_ends():
    # the Qwen answer-at-once capture "ends" a few seconds after the driver starts (the old lines the harness put in the log must not count)
    body = ('( sleep 2; echo \'{"at":"2026-12-04T20:20:00Z","event":"capture-end","label":"qwen3-8-27b-noreasoning","exit":0}\' >> "$LOGF" ) > /dev/null 2>&1 &\n'
            'source "__DRIVER__" 2099-01-01T00:00:00Z 2099-01-01T00:10:00Z; echo "RC=$?"').replace("__DRIVER__", DRIVER_NEMOTRON_BLOCK)
    events, calls, gpu, text = run_driver(body)
    assert "RC=0" in text, text
    new = events[2:]
    block_start, block_end = _at(new, "capture-start", "nemotron-3-nano-block"), _at(new, "capture-end", "nemotron-3-nano-block")
    qwen_end = _at(new, "capture-end", "qwen3-8-27b-noreasoning")
    noreason_start, noreason_end = _at(new, "capture-start", "nemotron-3-nano-noreasoning"), _at(new, "capture-end", "nemotron-3-nano-noreasoning")
    assert block_start < qwen_end < noreason_start, [e["event"] + ":" + e.get("label", "") for e in new]
    assert noreason_start < block_end, "the answer-at-once capture runs beside the main re-run, it does not wait for it"
    assert new[-1]["event"] == "capture-run-end" and new[-1]["label"] == "nemotron-block"
    assert max(block_end, noreason_end) < len(new) - 1, "the run ends after both captures have ended"
    by_out = {c["--out"].rsplit("/", 1)[1]: c for c in calls}
    assert set(by_out) == {"nemotron-3-nano-block-decision", "nemotron-3-nano-noreasoning-decision"}
    main, quick = by_out["nemotron-3-nano-block-decision"], by_out["nemotron-3-nano-noreasoning-decision"]
    for c in (main, quick):
        assert c["--model"] == "nvidia/NVIDIA-Nemotron-3-Nano-30B-A3B-BF16" and c["--decision"] == "reply" and c["--order"] == "interleaved" and c["--layers"] == "all"
        assert c["--max-tokens"] == "30000" and c["--requests"].endswith("cohort-20261203T155414Z") and c["--server-ids"].endswith("nemotron-3-nano-offers.ids.jsonl")
    assert "--drop-reasoning" not in main and main["--kinds"] == "resid_post,mixer_out,attn_pattern,router" and main["--stop-at"] == "2099-01-01T00:00:00Z"
    assert quick["--drop-reasoning"] is True and quick["--kinds"] == "resid_post,attn_pattern" and quick["--stop-at"] == "2099-01-01T00:10:00Z"


def test_the_nemotron_re_run_does_not_start_its_answer_at_once_capture_if_the_qwen_one_has_not_ended_by_its_stop_time():
    body = 'source "__DRIVER__" 2099-01-01T00:00:00Z "$(date -u -d \'+3 seconds\' +%Y-%m-%dT%H:%M:%SZ)"; echo "RC=$?"'.replace("__DRIVER__", DRIVER_NEMOTRON_BLOCK)
    events, calls, gpu, text = run_driver(body)
    assert "RC=0" in text, text
    new = events[2:]
    assert not any(e["event"] == "capture-start" and e.get("label") == "nemotron-3-nano-noreasoning" for e in new)
    failed = next(e for e in new if e["event"] == "capture-failed" and e.get("label") == "nemotron-3-nano-noreasoning")
    assert "not started" in failed["error"]
    assert len(calls) == 1 and calls[0]["--out"].endswith("nemotron-3-nano-block-decision") and new[-1]["event"] == "capture-run-end"


@pytest.mark.parametrize("name", ["capture_models.sh", "capture_models_v2.sh", "capture_noreason.sh", "capture_nemotron_block.sh", "capture_nemotron_attn.sh", "render_run.sh", "pod_run.sh"])
def test_every_pod_script_parses(name):
    p = subprocess.run([BASH, "-n", (Path(__file__).parent / name).as_posix()], capture_output=True, text=True, timeout=30)
    assert p.returncode == 0, p.stderr
