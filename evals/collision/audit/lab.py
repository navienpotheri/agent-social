#!/usr/bin/env python3
"""Add one hand-reading result to labels-2026-12-04.json (the reader's labels of the audit's hit lists).

    python lab.py "<channel|run|cue|neg>" <hits> <read> "<confirmed numbers, comma separated>" ["<unclear numbers>"] ["<note>"]

The numbers are the positions printed by audit_read.py for that cell. A cell is written once; running it again replaces the entry."""
import json
import os
import sys

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "labels-2026-12-04.json")


def nums(s: str) -> list[int]:
    return [int(x) for x in s.replace(" ", "").split(",") if x != ""]


def main() -> None:
    key, hits, read, confirmed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), nums(sys.argv[4])
    unclear = nums(sys.argv[5]) if len(sys.argv) > 5 else []
    note = sys.argv[6] if len(sys.argv) > 6 else ""
    d = json.load(open(PATH, encoding="utf-8")) if os.path.exists(PATH) else {"reader": "the lead session (one reader, not blind to the runs)", "rules_version": "2026-12-04.1", "cells": {}}
    d["cells"][key] = {"hits": hits, "read": read, "confirmed": confirmed, "unclear": unclear, "note": note}
    d["cells"] = dict(sorted(d["cells"].items()))
    with open(PATH, "w", encoding="utf-8") as f:
        json.dump(d, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main()
