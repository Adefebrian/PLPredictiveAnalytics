# the drawn matches of v2 and v3 side by side, many features; differences beyond luck, per division
import json, collections, math


def feats(v):
    F = {f["id"]: f for f in json.load(open("data/forecast/%s/fixtures.json" % v))}
    T = json.load(open("data/forecast/%s/timelines.json" % v))
    O = collections.defaultdict(dict)
    for t in T:
        f = F[t["fixture_id"]]
        c = f["competition"][:2]
        o = collections.defaultdict(lambda: [0, 0])
        pos = {(s, m["player"]): m for s in ("home", "away") for m in t["lineups"][s]}
        ev = t["events"]
        k = (t["fixture_id"], t["seed"])
        sh = [e for e in ev if e["type"] in ("goal", "shot")]
        ms = [e for e in sh if e["type"] != "goal"]
        g = [e for e in sh if e["type"] == "goal" and not e.get("own_goal")]

        def r(n, a, b):
            o[n] = [a, b]

        def s_(n, L, fn):
            r(n, sum(bool(fn(e)) for e in L), len(L))

        for lab, L in (("goals", g), ("misses", ms)):
            for og in (
                "open play",
                "corner",
                "free kick cross",
                "direct free kick",
                "penalty",
                "throw-in",
                "counter attack",
            ):
                s_(lab + ": " + og, L, lambda e: e.get("origin") == og)
            s_(lab + ": header", L, lambda e: e.get("contact") == "header")
            s_(lab + ": left foot", L, lambda e: e.get("contact") == "left foot")
            s_(lab + ": outside box", L, lambda e: not (e["x"] >= 88.5 and 13.84 <= e["y"] <= 54.16))
            for og in ("free kick cross", "corner", "open play"):
                s_(
                    lab + ": header of " + og,
                    [e for e in L if e.get("origin") == og],
                    lambda e: e.get("contact") == "header",
                )
            for tq in ("volley", "half volley", "overhead kick", "diving header", "lob", "backheel"):
                s_(lab + ": " + tq, L, lambda e: e.get("technique") == tq)
            r(lab + ": mean xg", sum(e.get("xg", 0) for e in L), len(L))
            for w in (15, 75):
                s_(
                    lab + ": before %d" % w if w == 15 else lab + ": after 75",
                    L,
                    lambda e: e["t"] < 15 if w == 15 else e["t"] >= 75,
                )
            for q in ("Goalkeeper", "Defender", "Midfielder", "Forward"):
                s_(lab + ": by " + q, L, lambda e: (pos.get((e["side"], e["player"])) or {}).get("position") == q)
        s_("goals: assisted", g, lambda e: "assist" in e)
        n = 1
        for ty in ("goal", "shot", "save", "corner", "free kick", "offside", "yellow", "red", "penalty", "var"):
            r(ty + " a match", sum(e["type"] == ty for e in ev), 1)
        r("own goals a match", sum(bool(e.get("own_goal")) for e in ev), 1)
        r(
            "struck off a match",
            sum(bool(e.get("goal_struck_off")) or e.get("decision") == "goal struck off" for e in ev),
            1,
        )
        y = [e for e in ev if e["type"] == "yellow"]
        s_("yellow after 75", y, lambda e: e["t"] >= 75)
        s_("yellow before 30", y, lambda e: e["t"] < 30)
        sb = [x for q in ("home", "away") for x in t["subs"][q]]
        r("changes a match", len(sb), 1)
        s_("changes after 75", sb, lambda x: x["t"] >= 75)
        s_("changes at half-time", sb, lambda x: abs(x["t"] - 45) < 1e-6)
        s_("changes for injury", sb, lambda x: x["reason"] == "injury")
        r("first shot minute", min([e["t"] for e in sh] + [90]), 1)
        r("rating mean", sum(m.get("rating", 0) for m in pos.values()), len(pos))
        r("rating sq", sum((m.get("rating", 6.5) - 6.5) ** 2 for m in pos.values()), len(pos))
        r("home wins", t["score"]["home"] > t["score"]["away"], 1)
        r("draws", t["score"]["home"] == t["score"]["away"], 1)
        for q, z in (("fouls", 1), ("tackles_won", 1), ("interceptions", 1), ("crosses", 1)):
            r(q + " a match", sum(m.get(q, 0) for m in pos.values()), 1)
        O[c][k] = o
    return O


import sys

a, b = feats("v2"), feats("v3")
out = {}


def ratio(X):
    A = sum(x[0] for x in X)
    B = sum(x[1] for x in X)
    if not B:
        return 0, 0, 0
    m = A / B
    n = len(X)
    return m, math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X) * n / (n - 1)) / B, B


for c in ("Pr", "Ch"):
    ks = list(next(iter(a[c].values())).keys())
    print("=====", c, len(a[c]), len(b[c]))
    for k in ks:
        m, s, _ = ratio([o[k] for o in a[c].values()])
        m2, s2, n2 = ratio([o[k] for o in b[c].values()])
        z = (m2 - m) / math.sqrt(s * s + s2 * s2 + 1e-18)
        out[c + k] = (m, s, m2, s2, n2)
        if abs(z) > 2:
            print("%-34s v2 %.4f  v3 %.4f (+-%.4f)  z %+.1f" % (k, m, m2, 1.96 * s2, z))
json.dump(out, open("audit/v3/draws.json", "w"))
