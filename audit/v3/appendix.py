import csv, json, math, collections

J = lambda f, v="v3": json.load(open(f"data/forecast/{v}/{f}.json"))
F = {f["id"]: f for f in J("fixtures")}


def share(X):  # X: (hits, tries) per match; share with a 95% interval, matches as groups
    a, b = sum(x[0] for x in X), sum(x[1] for x in X)
    m = a / b
    h = 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / b
    return f"{m:.4f} [{m - h:.4f}, {m + h:.4f}] of {b}"


# 1. the season totals hold one match more than the results (starts only, no scores read)
s = sum(
    float(r["Starts"] or 0)
    for r in csv.DictReader(open("data/raw/fbref-2627/players_data-2026_2027.csv"))
    if "Premier League" in r["Comp"]
)
print(
    "1 sides in the totals",
    s / 11,
    "| sides with a result",
    2 * sum(f["status"] == "played" and f["competition"] == "Premier League" for f in F.values()),
)
# 2. chance that a challenger clears the bar on one measure when it is exactly right, 508 matches
M = [m for m in json.load(open("data/ledger/2026-12-26-engine-v3.json"))["matches"] if m["counts"]]
C = [(h, a) for h in range(8) for a in range(8)]
over = lambda q: sum(q["grid"][h][a] for h, a in C if h + a > 2)
for name in ("level", "level_and_pull"):
    for what in ("over 2.5", "exact score"):
        e = v = 0
        for m in M:
            q = m["challengers"][name]
            o1, o0 = over(q), over(m)
            d = [
                (
                    q["grid"][h][a],
                    -math.log(
                        (o1 / o0 if h + a > 2 else (1 - o1) / (1 - o0))
                        if what == "over 2.5"
                        else q["grid"][h][a] / m["grid"][h][a]
                    ),
                )
                for h, a in C
            ]
            mu = sum(p * x for p, x in d)
            e += mu
            v += sum(p * x * x for p, x in d) - mu * mu
        z = e / math.sqrt(v)
        print(
            "2",
            name,
            what,
            f"expected gain a match {e / len(M):+.5f}, chance to pass {0.5 * (1 + math.erf((-3.1427 - z) / math.sqrt(2))):.4f}, matches for 80%: {int(len(M) * ((3.1427 + 0.8416) / z) ** 2)}",
        )
# 3. the young player award by minutes played so far
P = {(p["club"], p["player"]): p.get("minutes") or 0 for p in J("players")}
for a in J("awards"):
    if a["id"] == "young-player-of-the-season":
        print(
            "3 no minutes",
            round(sum(c["p"] for c in a["candidates"] if not P[c["club"], c["name"]]), 3),
            "| under 200",
            round(sum(c["p"] for c in a["candidates"] if P[c["club"], c["name"]] < 200), 3),
            "| first",
            a["candidates"][0]["name"],
            P[a["candidates"][0]["club"], a["candidates"][0]["name"]],
            "minutes",
        )
# 4. missed shots after minute 75, headed misses from free-kick crosses, places of penalties
real = collections.defaultdict(list)
for r in csv.DictReader(open("data/raw/shots-1421/shots_dataset_cleaned.csv")):
    if r["lega"] == "Premier League" and r["result"] == "0":
        real[r["match_id"]].append(
            (int(r["minute"]) >= 75, r["situation"] == "SetPiece", r["shotType"] == "Head", int(r["season"]))
        )
print("4 real late", share([(sum(x[0] for x in m), len(m)) for m in real.values()]))
for y in ((2014, 2021), (2019, 2020)):
    print(
        "4 real headed",
        y,
        share(
            [(sum(x[1] and x[2] for x in m), sum(x[1] for x in m)) for m in real.values() if y[0] <= m[0][3] <= y[1]]
        ),
    )
for v in ("v2", "v3"):
    T = J("timelines", v)
    miss = [[e for e in t["events"] if e["type"] == "shot"] for t in T]
    print("4", v, "late", share([(sum(e["t"] >= 75 for e in m), len(m)) for m in miss]))
    for c in ("Premier League", "Championship"):
        k = [
            [e for e in m if e["origin"] == "free kick cross"]
            for t, m in zip(T, miss)
            if F[t["fixture_id"]]["competition"] == c
        ]
        print("4", v, c, "headed", share([(sum(e["contact"] == "header" for e in m), len(m)) for m in k]))
    print(
        "4",
        v,
        "penalties",
        collections.Counter(
            (e["type"], e["x"])
            for t in T
            for e in t["events"]
            if e["type"] == "penalty" or e.get("origin") == "penalty"
        ),
    )
