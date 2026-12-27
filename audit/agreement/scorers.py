"""Do the likeliest scorers score as often as stated in the simulated matches? python3 -I audit/agreement/scorers.py data/forecast/v2"""

import json, sys, statistics as st
from collections import defaultdict

root = sys.argv[1]
T = json.load(open(root + "/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
R = {r["fixture_id"]: r for r in json.load(open(root + "/reports.json"))}
D = defaultdict(lambda: [0, 0.0, 0, 0, 0.0, 0, 0.0, 0.0])
for t in T:
    for s in ("home", "away"):
        L = {m["player"] for m in t["lineups"][s]}
        ev = defaultdict(list)
        for e in t["events"]:
            if e["type"] in ("goal", "shot") and e["side"] == s and not e.get("own_goal"):
                ev[e["player"]].append(e)
        for p in R[t["fixture_id"]][s]["players"]:
            c = D[p["player"]]
            x = ev[p["player"]]
            c[0] += 1
            c[1] += p["score"]
            c[2] += any(e["type"] == "goal" for e in x)
            c[3] += p["player"] in L
            c[4] += p["plays"]
            c[5] += len(x)
            c[6] += (p.get("shots") or {"mean": 0})["mean"] * p["plays"]
            c[7] += sum(e.get("xg") or 0 for e in x)
for n, c in sorted(D.items(), key=lambda kv: -kv[1][1] / kv[1][0])[:14]:
    q = c[1] / c[0]
    print(
        f"{n:24s} {c[0]:3d} matches | scores: said {q:.3f} happened {c[2] / c[0]:.3f} (luck ±{2 * (q * (1 - q) / c[0]) ** 0.5:.3f}) | plays {c[4] / c[0]:.2f} {c[3] / c[0]:.2f} | shots {c[6] / c[0]:.2f} {c[5] / c[0]:.2f} | xG {c[7] / c[0]:.2f}"
    )
z = [(c[2] - c[1]) / (c[1] * (1 - c[1] / c[0])) ** 0.5 for c in D.values() if c[1] > 3]
a = [sum(c[i] for c in D.values()) for i in range(8)]
print(
    f"{len(z)} men: z mean {st.mean(z):.2f}, spread {st.pstdev(z):.2f} (1 is luck alone) | all men: scoring said {a[1]:.0f} happened {a[2]}, shots said {a[6]:.0f} happened {a[5]}, xG {a[7]:.0f}"
)
