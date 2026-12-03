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
