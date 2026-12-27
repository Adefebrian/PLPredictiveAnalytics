import json, csv, collections, math

P = json.load(open("data/forecast/v3/players.json"))
A = {(a["club"], a["player"]) for a in json.load(open("data/forecast/v3/availability.json"))}
g = [p for p in P if (p["club"], p["player"]) not in A]
print(
    "in players, not in availability",
    len(g),
    [(p["player"], p["club"], p["goals"], p["top_scorer"]) for p in g if p["top_scorer"]["p"] > 0][:6],
)
print(
    "smallest non-zero top scorer chances",
    sorted(p["top_scorer"]["p"] for p in P if p["top_scorer"]["p"] > 0)[:4],
    "below 1e-9:",
    sum(0 < p["top_scorer"]["p"] < 1e-9 for p in P),
)
# goals per shot on target, Premier League
for s in range(2010, 2026):
    fn = "data/raw/football-datasets/season-%02d%02d.csv" % (s % 100, (s + 1) % 100)
    G = T = N = 0
    for r in csv.DictReader(open(fn, encoding="utf-8-sig")):
        try:
            G += int(r["FTHG"]) + int(r["FTAG"])
            T += int(r["HST"]) + int(r["AST"])
            N += 1
        except Exception:
            pass
    if T:
        print(s, "matches", N, "on target %.2f" % (T / N), "goals each %.4f" % (G / T))
# goals by position this season against what is to come
for v in ("v2", "v3"):
    Q = json.load(open("data/forecast/%s/players.json" % v))
    for c in ("Premier League", "Championship"):
        n = collections.Counter()
        e = collections.Counter()
        for p in Q:
            if p["competition"] == c:
                n[p.get("position")] += p["goals"]
                e[p.get("position")] += p["final_goals"]["mean"] - p["goals"]
        a, b = sum(n.values()), sum(e.values())
        print(
            v,
            c,
            {
                k: (
                    "now %.3f +-%.3f" % (n[k] / a, 1.96 * math.sqrt(n[k] / a * (1 - n[k] / a) / a)),
                    "to come %.3f" % (e[k] / b),
                )
                for k in ("Defender", "Midfielder", "Forward")
            },
        )
