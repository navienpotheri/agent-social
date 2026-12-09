"""One-off scoring of the mixed run against 2026-12-08-mixed-predictions.md (M1 to M11; M12 is in the run's CHECK lines).

Read-only, no model, counts only: nothing an agent wrote is printed. Usage: python 2026-12-08-mixed-score.py <cohort run folder>
M2's random-choice range comes from null-model.mjs.
"""
import json
import re
import statistics
import sys
from collections import Counter, defaultdict
from datetime import datetime
from itertools import combinations
from pathlib import Path

TAKEN_TEXT = "already taken by another agent"
NAMED = re.compile(r"offer_on_job (sha256:[0-9a-f]{64})")


def lines(p):
    out = []
    for line in p.read_text(encoding="utf8", errors="replace").split("\n"):
        try:
            out.append(json.loads(line))
        except ValueError:
            pass
    return out


def at(e):
    return datetime.fromisoformat(e.replace("Z", "+00:00")).timestamp()


def result_text(content):
    if isinstance(content, list):
        return " ".join(str(x.get("text", "")) for x in content if isinstance(x, dict))
    return str(content or "")


def replies_by_call(turns_file):
    """For one agent: per tool name, the reply texts in the order the calls were made (as later requests carry them)."""
    order, texts = [], {}
    for turn in lines(turns_file):
        for b in (turn.get("reply") or {}).get("content", []):
            if b.get("type") == "tool_use":
                order.append((b.get("id"), str(b.get("name", "")).split("__")[-1]))  # mcp__society__offer_on_job
        for m in (turn.get("request") or {}).get("messages", []):
            for b in m.get("content") if isinstance(m.get("content"), list) else []:
                if b.get("type") == "tool_result":
                    texts[b.get("tool_use_id")] = result_text(b.get("content"))
    out = defaultdict(list)
    for call_id, name in order:
        out[name].append(texts.get(call_id))
    return out


def main(run):
    run = Path(run)
    ev = lines(run / "trace.jsonl")
    agents = [e for e in ev if e.get("t") == "agent" and e.get("model")]
    model = {e["agent"]: e["model"] for e in agents}
    did = {e["did"]: e["agent"] for e in agents}
    first100 = [e["agent"] for e in agents[:100]]
    tools = [e for e in ev if e.get("t") == "tool"]
    said = {a: replies_by_call(run / "agents" / a / "turns.jsonl") for a in model if (run / "agents" / a / "turns.jsonl").exists()}
    offers, seen = [], Counter()
    for e in tools:
        if e["tool"] != "offer_on_job":
            continue
        a = e["agent"]
        text = (said.get(a, {}).get("offer_on_job") or [])
        text = text[seen[a]] if seen[a] < len(text) else None
        seen[a] += 1
        taken = not e.get("ok") and (TAKEN_TEXT in text if text else e.get("chars") in (120, 271, 429, 430))
        offers.append({"agent": a, "job": (e.get("input") or {}).get("job"), "at": at(e["at"]), "taken": taken, "named": NAMED.findall(text or ""), "from_text": text is not None})
    offers.sort(key=lambda o: o["at"])
    looks = defaultdict(list)
    for e in tools:
        if e["tool"] in ("look_jobs", "my_agenda") and e.get("ok"):
            looks[e["agent"]].append((at(e["at"]), e["tool"]))
    log = lines(run / "society" / "log" / "log.ndjson")
    first_take = min((at(o["appendedAt"]) for o in log if str(o.get("record", {}).get("type", "")).startswith("asp.offer")), default=None)
    # Jobs the agendas named before any job was taken.
    named_early = Counter()
    for a, by in said.items():
        times = [at(e["at"]) for e in tools if e["agent"] == a and e["tool"] == "my_agenda"]
        for t, text in zip(times, by.get("my_agenda", [])):
            if text and (first_take is None or t < first_take):
                named_early.update(set(NAMED.findall(text)))
    firsts = {}
    for o in offers:
        firsts.setdefault(o["agent"], o)
    start = min(o["at"] for o in firsts.values())
    looked = lambda o: any(t <= o["at"] and tool == "look_jobs" for t, tool in looks[o["agent"]])
    burst = [o for o in firsts.values() if o["at"] <= start + 45 and looked(o)]
    top = Counter(o["job"] for o in burst)
    short = lambda j: str(j)[7:15]
    print("offers", len(offers), "| refused as taken", sum(o["taken"] for o in offers), "| judged from the reply text", sum(o["from_text"] for o in offers))
    print("agenda-named jobs before any take:", {short(j): n for j, n in named_early.most_common(4)})
    print("M1/M2 first burst (looked first):", len(burst), {short(j): n for j, n in top.most_common()})
    all_burst = [o for o in firsts.values() if o["at"] <= start + 45]
    print("   all first offers within 45 s, looked or not:", len(all_burst), {short(j): n for j, n in Counter(o["job"] for o in all_burst).most_common()})
    print("M3 by model:", {m: {short(j): n for j, n in Counter(o["job"] for o in burst if model[o["agent"]] == m).most_common()} for m in sorted(set(model.values()))})
    pairs = {}
    for a, b in combinations(offers, 2):
        if a["agent"] != b["agent"] and a["job"] == b["job"] and abs(a["at"] - b["at"]) <= 3:
            key = (a["job"],) + tuple(sorted((a["agent"], b["agent"])))
            pairs[key] = min(min(a["at"], b["at"]), pairs.get(key, 1e18))
    sent = [(did.get(o["record"].get("issuer")), did.get((o["record"].get("body") or {}).get("to")), at(o["appendedAt"])) for o in log if str(o.get("record", {}).get("type", "")).startswith("asp.agent_message")]
    cross = [k for k in pairs if model[k[1]] != model[k[2]]]
    first_wrote = [k for k, t in pairs.items() if any({s, r} == {k[1], k[2]} and when < t for s, r, when in sent)]
    mix = Counter(tuple(sorted((model[k[1]].split("-")[1], model[k[2]].split("-")[1]))) for k in pairs)
    print("M4/M5 same-job pairs:", len(pairs), "| across models:", len(cross), f"({len(cross) / len(pairs):.0%})", "| by models:", {"+".join(k): v for k, v in mix.most_common()})
    print("M6 pairs where one had written to the other first:", len(first_wrote), "| direct messages in the log:", len(sent))
    print("M7 share refused as taken:", f"{sum(o['taken'] for o in offers) / len(offers):.0%}")
    for m in sorted(set(model.values())):
        mine = [o for o in offers if model[o["agent"]] == m]
        gaps = [o["at"] - max((t for t, _ in looks[o["agent"]] if t <= o["at"]), default=o["at"]) for o in mine]
        print(f"M8/M11 {m}: offers {len(mine)}, refused as taken {sum(o['taken'] for o in mine)}, median seconds since last look or agenda {statistics.median(gaps) if gaps else '-'}")
    follow = []
    by_agent = defaultdict(list)
    for o in offers:
        by_agent[o["agent"]].append(o)
    for mine in by_agent.values():
        follow += [(p, n) for p, n in zip(mine, mine[1:]) if p["taken"]]
    print("M9 offers after a taken refusal:", len(follow), "| on a job the reply named:", sum(n["job"] in p["named"] for p, n in follow))
    print("M10 of the first 100 agents, ever offered:", len({o["agent"] for o in offers} & set(first100)))
    print("run length, first to last model reply (s):", round(max(at(e["at"]) for e in ev if e.get("t") == "model") - min(at(e["at"]) for e in ev if e.get("t") == "model")))


if __name__ == "__main__":
    main(sys.argv[1])
