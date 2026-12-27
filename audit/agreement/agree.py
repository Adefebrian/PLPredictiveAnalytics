"""Do the published numbers agree with each other? Written apart from the engine. python3 -I audit/agreement/agree.py data/forecast/v2"""

import json, sys, statistics as st
from collections import defaultdict

root = sys.argv[1]
load = lambda n: json.load(open(f"{root}/{n}.json"))
F, R, P, S = load("fixtures"), load("reports"), load("players"), load("season")
F = F if isinstance(F, list) else F["fixtures"]
P = P if isinstance(P, list) else P["players"]
fx = {f["id"]: f for f in F}
off = defaultdict(list)


def say(name, gap, where):
    off[name].append((abs(gap), gap, where))


ks = [
    "starts",
    "minutes",
    "score",
    "assist",
    "shots",
    "shots_on_target",
    "yellow_card",
    "red_card",
    "best_player",
    "offsides",
    "headed_shots",
    "fouls",
]
m = lambda v: v["mean"] if isinstance(v, dict) else (v or 0)
for r in R:
    f = fx[r["fixture_id"]]
    q = f["forecast"]
    g = q["grid"]
    n = len(g)
    w = f"{f['home']} v {f['away']} {f['id']}"
    T = sum(map(sum, g))
    say("grid sums to 1", T - 1, w)
    say("home win = grid", sum(g[i][j] for i in range(n) for j in range(n) if i > j) - q["home"], w)
    say("draw = grid", sum(g[i][i] for i in range(n)) - q["draw"], w)
    say("goals home = grid", sum(i * g[i][j] for i in range(n) for j in range(n)) - q["expected_goals"]["home"], w)
    say("clean sheet home = grid", sum(g[i][0] for i in range(n)) - r["clean_sheet"]["home"], w)
    say("both score = grid", sum(g[i][j] for i in range(1, n) for j in range(1, n)) - r["both_score"], w)
    say("first goal sums to 1", sum(r["first_goal"].values()) - 1, w)
    say("no goal = grid 0-0", r["first_goal"]["none"] - g[0][0], w)
    say(
        "over 2.5 = grid",
        sum(g[i][j] for i in range(n) for j in range(n) if i + j > 2) - r["total_goals_at_least"][2],
        w,
    )
    H = r["half_time_full_time"]
    say("half/full sums to 1", sum(H.values()) - 1, w)
    say("half/full home = home win", sum(v for k, v in H.items() if k.endswith("/home")) - q["home"], w)
    say("goal bands home = goals", sum(r["goal_bands"]["home"]) - q["expected_goals"]["home"], w)
    say(
        "best player sums to 1",
        sum(p.get("best_player") or 0 for s in ("home", "away") for p in r[s]["players"]) - 1,
        w,
    )
    for s in ("home", "away"):
        # a range is for a match he plays in, so it counts by his chance to play
        L = r[s]["players"]
        t = {k: sum(m(p.get(k)) * (p.get("plays", 1) if isinstance(p.get(k), dict) else 1) for p in L) for k in ks}
        A = q["stats"][s]
        say("starters = 11", t["starts"] - 11, w)
        say("minutes = 990", t["minutes"] - 990, w)
        for k, a in (
            ("shots", "shots"),
            ("shots_on_target", "shots_on_target"),
            ("offsides", "offsides"),
            ("headed_shots", "headed_shots"),
            ("fouls", "fouls"),
            ("yellow_card", "yellow_cards"),
        ):
            if A.get(a) and t[k]:
                say(f"men's {k} / side's", t[k] / A[a]["mean"] - 1, w)
        if t["red_card"]:
            say("men's red / side's", t["red_card"] / A["red_card"] - 1, w)
        say("formations sum to 1", sum(x["p"] for x in q["formations"][s]) - 1, w)
        say("scorers at least once <= goals", max(0, t["score"] - q["expected_goals"][s]), w)
        say("assisters <= goals", max(0, t["assist"] - q["expected_goals"][s]), w)
        for p in L:
            if (p.get("score_twice") or 0) > (p.get("score") or 0) or (p.get("score") or 0) > (
                p.get("plays") or 0
            ) + 1e-9:
                say("a man's chances nest", 1, w + " " + p["player"])
            for kind in ("score", "assist", "best_player", "plays"):
                if p.get(kind) == 0:
                    say("published as exactly zero: " + kind, 1, w + " " + p["player"])
need = {"Premier League": {"title": 1, "top4": 4, "relegation": 3}, "Championship": {}}
for comp in need:
    C = [c for c in S["clubs"] if c["competition"] == comp]
    events = {e: sum(c["events"][e]["p"] for c in C if e in c["events"]) for e in C[0]["events"]}
    print(comp, "events add up to", {k: round(v, 4) for k, v in events.items()})
    for i in range(len(C)):
        say(f"{comp} place shares sum to 1", sum(c["positions"][i] for c in C) - 1, f"place {i + 1}")
    pts = {c["slug"]: c["now"]["points"] for c in C}
    for f in F:
        if f["home"] in pts and f.get("forecast") and f["status"] != "finished":
            q = f["forecast"]
            pts[f["home"]] += 3 * q["home"] + q["draw"]
            pts[f["away"]] += 3 * q["away"] + q["draw"]
    for c in C:
        say(f"{comp} points = match by match", c["points"]["mean"] - pts[c["slug"]], c["slug"])
    top = [p for p in P if p["competition"] == comp and p.get("top_scorer")]
    print(
        comp,
        "top scorer adds up to",
        round(sum(p["top_scorer"]["p"] for p in top), 4),
        "| top assist",
        round(sum((p.get("top_assist") or {}).get("p", 0) for p in top), 4),
    )
print(f"{'check':44s} {'n':>6} {'mean gap':>10} {'largest':>10}  where")
for k, v in off.items():
    v.sort(reverse=True)
    print(f"{k:44s} {len(v):6d} {st.mean(x[1] for x in v):10.5f} {v[0][1]:10.5f}  {v[0][2][:60]}")
