"""Is the expected-goals value of each simulated shot honest: do shots of 0.1 go in once in ten? python3 -I audit/agreement/xg.py data/forecast/v2"""

import json, sys
from collections import defaultdict

root = sys.argv[1]
T = json.load(open(root + "/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
F = {f["id"]: f for f in json.load(open(root + "/fixtures.json")) if f.get("forecast")}
E = (0, 0.02, 0.04, 0.07, 0.1, 0.15, 0.2, 0.3, 0.45, 0.7, 1.1)
B, W, C = (defaultdict(lambda: [0, 0.0, 0]) for _ in range(3))
none = 0
for t in T:
    for e in t["events"]:
        if e["type"] not in ("shot", "goal") or e.get("own_goal"):
            continue
        if e.get("xg") is None:
            none += 1
            continue
        for D, k in (
            (B, max(x for x in E if x <= e["xg"])),
            (W, (e.get("origin"), e.get("contact"))),
            (C, F[t["fixture_id"]]["competition"]),
        ):
            c = D[k]
            c[0] += 1
            c[1] += e["xg"]
            c[2] += e["type"] == "goal"
tell = lambda c: (
    f"{c[0]:6d} shots  said {c[1] / c[0]:.3f}  went in {c[2] / c[0]:.3f}  goals {c[2]:5d} for {c[1]:7.1f} xG  ratio {c[2] / c[1]:.2f} ±{2 * c[2] ** 0.5 / c[1]:.2f}"
)
print("without a value:", none)
[print(f"xG from {k:<4}", tell(c)) for k, c in sorted(B.items())]
[print(f"{str(k):34s}", tell(c)) for k, c in sorted(W.items(), key=lambda x: -x[1][0])]
[print(f"{k:34s}", tell(c)) for k, c in C.items()]
g = [t["score"]["home"] + t["score"]["away"] for t in T]
x = [F[t["fixture_id"]]["forecast"] for t in T]
k = "expected_goals" if "expected_goals" in x[0] else None
print(
    "goals a match",
    sum(g) / len(g),
    "| forecast",
    (sum(q[k]["home"] + q[k]["away"] for q in x) / len(x)) if k else list(x[0]),
)
s = [q["stats"] for q in x]
print(
    "expected goals in the match statistics",
    sum(q[a]["xg"]["mean"] for q in s for a in ("home", "away")) / len(s)
    if "xg" in s[0]["home"]
    else list(s[0]["home"]),
)
