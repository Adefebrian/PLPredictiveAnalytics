"""Do the men's stated ranges and chances hold in the simulated matches? python3 -I audit/agreement/ratings.py data/forecast/v2"""

import json, sys, statistics as st
from collections import defaultdict

root = sys.argv[1]
T = json.load(open(f"{root}/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
R = {r["fixture_id"]: r for r in json.load(open(f"{root}/reports.json"))}
rows = []
bins = defaultdict(lambda: [0, 0.0, 0])
mvp = defaultdict(lambda: [0, 0.0, 0])
goals = defaultdict(lambda: [0, 0.0, 0])
started = defaultdict(lambda: [0, 0.0, 0])
E = (0, 0.005, 0.01, 0.02, 0.04, 0.08, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 1.01)
b = lambda p: max(e for e in E if e <= p)
for t in T:
    P = [dict(p, side=s) for s in ("home", "away") for p in R[t["fixture_id"]][s]["players"]]
    on = {(s, m["player"]): m for s in ("home", "away") for m in t["lineups"][s]}
    best = max(on, key=lambda k: on[k]["rating"] or 0)
    scored = {(e["side"], e["player"]) for e in t["events"] if e["type"] == "goal" and not e.get("own_goal")}
    for p in P:
        k = (p["side"], p["player"])
        m = on.get(k)
        if m and p.get("rating") and m["rating"] is not None:
            rows.append(
                (
                    m["rating"],
                    p["rating"]["p05"],
                    p["rating"]["mean"],
                    p["rating"]["p95"],
                    p["position"],
                    m["off"] - m["on"],
                )
            )
        for D, v, y in (
            (mvp, p.get("best_player"), k == best),
            (goals, p.get("score"), k in scored),
            (started, p.get("starts"), bool(m and m["on"] == 0)),
        ):
            if v is not None:
                c = D[b(v)]
                c[0] += 1
                c[1] += v
                c[2] += y
print(
    f"{len(rows)} ratings | mean stated {st.mean(r[2] for r in rows):.3f} simulated {st.mean(r[0] for r in rows):.3f} | spread of one match {st.pstdev(r[0] for r in rows):.3f} | below the 5% end {sum(r[0] < r[1] for r in rows) / len(rows):.1%}, above the 95% end {sum(r[0] > r[3] for r in rows) / len(rows):.1%}"
)
for q in ("Goalkeeper", "Defender", "Midfielder", "Forward"):
    x = [r for r in rows if r[4] == q]
    print(
        f"   {q:11s} stated {st.mean(r[2] for r in x):.2f} simulated {st.mean(r[0] for r in x):.2f}, 7 or better {sum(r[0] >= 7 for r in x) / len(x):.1%}, best {max(r[0] for r in x):.1f}, worst {min(r[0] for r in x):.1f}"
    )
for n, D in (("man of the match", mvp), ("scores", goals), ("starts", started)):
    print(n + ": " + "  ".join(f"{c[1] / c[0]:.4f}/{c[2] / c[0]:.4f} ({c[0]})" for _, c in sorted(D.items())))
