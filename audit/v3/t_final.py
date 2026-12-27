import json, math, collections, csv


def r_(X):
    A = sum(x[0] for x in X)
    B = sum(x[1] for x in X)
    m = A / B
    return "%.4f [%.4f, %.4f] of %d" % (
        m,
        m - 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / B,
        m + 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / B,
        B,
    )


for v in ("v2", "v3"):
    T = json.load(open("data/forecast/%s/timelines.json" % v))
    M = [[e for e in t["events"] if e["type"] == "shot"] for t in T]
    G = [[e for e in t["events"] if e["type"] == "goal"] for t in T]
    print(
        v,
        "missed shots after 75",
        r_([(sum(e["t"] >= 75 for e in m), len(m)) for m in M]),
        "| 45-60",
        r_([(sum(45 <= e["t"] < 60 for e in m), len(m)) for m in M]),
        "| first 15",
        r_([(sum(e["t"] < 15 for e in m), len(m)) for m in M]),
    )
    print(
        "  goals after 75",
        r_([(sum(e["t"] >= 75 for e in m), len(m)) for m in G]),
        "goals per shot after 75",
        r_([(sum(e["t"] >= 75 for e in g), sum(e["t"] >= 75 for e in g + m)) for g, m in zip(G, M)]),
        "before 75",
        r_([(sum(e["t"] < 75 for e in g), sum(e["t"] < 75 for e in g + m)) for g, m in zip(G, M)]),
    )
    K = [[e for e in m if e.get("origin") == "free kick cross"] for m in M]
    print(
        "  headed misses of free-kick crosses, both divisions",
        r_([(sum(e["contact"] == "header" for e in m), len(m)) for m in K if m]),
    )
real = collections.defaultdict(list)
for r in csv.DictReader(open("data/raw/shots-1421/shots_dataset_cleaned.csv")):
    if r["lega"] == "Premier League":
        real[r["match_id"]].append((int(r["minute"]), r["result"] == "1"))
V = list(real.values())
print(
    "real missed after 75",
    r_([(sum(m >= 75 for m, g in v if not g), sum(not g for m, g in v)) for v in V]),
    "first 15",
    r_([(sum(m < 15 for m, g in v if not g), sum(not g for m, g in v)) for v in V]),
    "45-60",
    r_([(sum(45 <= m < 60 for m, g in v if not g), sum(not g for m, g in v)) for v in V]),
)
print(
    "real goals per shot after 75",
    r_([(sum(m >= 75 for m, g in v if g), sum(m >= 75 for m, g in v)) for v in V]),
    "before 75",
    r_([(sum(m < 75 for m, g in v if g), sum(m < 75 for m, g in v)) for v in V]),
    "matches",
    len(V),
)
# is every match there? (matches with a last shot after 75)
print(
    "chance 6 winners all had 200+ minutes if half the chance belongs to men below: ",
    round((1 - 0.494) ** 6, 4),
    "upper 95%% for 0 of 6: %.3f" % (1 - 0.05 ** (1 / 6)),
)
