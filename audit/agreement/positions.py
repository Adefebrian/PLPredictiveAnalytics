"""Where do the goals go, by position: the men's own record this season, the stated chances, the simulated matches. python3 -I audit/agreement/positions.py data/forecast/v2"""

import json, sys, math
from collections import defaultdict

root = sys.argv[1]
T = json.load(open(root + "/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
F = {f["id"]: f for f in json.load(open(root + "/fixtures.json"))}
R = {r["fixture_id"]: r for r in json.load(open(root + "/reports.json"))}
P = ("Goalkeeper", "Defender", "Midfielder", "Forward")


def show(name, d):
    s = sum(d.values()) or 1
    print(f"   {name:46s}" + "  ".join(f"{p[:3]} {d[p] / s:6.1%}" for p in P) + f"   ({s:.0f})")


for comp in ("Premier League", "Championship"):
    print(comp)
    told, sim, origin, shots, told_a, sim_a, mins = (defaultdict(float) for _ in range(7))
    by = defaultdict(lambda: defaultdict(float))
    xg = defaultdict(float)
    for i, r in R.items():
        if F[i]["competition"] != comp:
            continue
        for s in ("home", "away"):
            for p in r[s]["players"]:
                told[p["position"]] += -math.log(1 - min(0.999, p["score"]))
                told_a[p["position"]] += -math.log(1 - min(0.999, p["assist"]))
    for t in T:
        if F[t["fixture_id"]]["competition"] != comp:
            continue
        pos = {(s, m["player"]): m["position"] for s in ("home", "away") for m in t["lineups"][s]}
        for s in ("home", "away"):
            for m in t["lineups"][s]:
                mins[m["position"]] += m["off"] - m["on"]
        for e in t["events"]:
            if e["type"] not in ("goal", "shot") or e.get("own_goal"):
                continue
            q = pos.get((e["side"], e["player"]))
            shots[q] += 1
            xg[q] += e.get("xg") or 0
            if e["type"] == "goal":
                sim[q] += 1
                by[e.get("origin")][q] += 1
                sim_a[pos.get((e["side"], e.get("assist")))] += bool(e.get("assist"))
    show("stated chances of a goal", told)
    show("goals in the simulated matches", sim)
    show("shots", shots)
    show("expected goals of the shots", xg)
    show("minutes", mins)
    show("stated chances of an assist", told_a)
    show("assists in the simulated matches", sim_a)
    for o, d in sorted(by.items(), key=lambda x: -sum(x[1].values())):
        show("  goals from " + str(o), d)
