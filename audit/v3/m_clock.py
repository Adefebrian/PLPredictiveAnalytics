# when shots come: drawn (v2, v3) against 2014/15 to 2020/21 Premier League shots; and minute of first shot
import csv, json, collections, math


def r_(X):
    A = sum(x[0] for x in X)
    B = sum(x[1] for x in X)
    m = A / B
    return m, 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / B


real = collections.defaultdict(list)
for r in csv.DictReader(open("data/raw/shots-1421/shots_dataset_cleaned.csv")):
    if r["lega"] == "Premier League":
        real[r["match_id"], int(r["season"])].append((min(int(r["minute"]), 200), r["result"] == "1"))
sets = {"real PL 2014-21": list(real.values()), "real PL 2019-21": [v for k, v in real.items() if k[1] >= 2019]}
over = sum(m >= 90 for v in real.values() for m, _ in v) / sum(len(v) for v in real.values())
print("real shots stamped 90 or later %.4f" % over, "max", max(m for v in real.values() for m, _ in v))
for v in ("v2", "v3"):
    F = {f["id"]: f for f in json.load(open("data/forecast/%s/fixtures.json" % v))}
    for c in ("Premier League", "Championship"):
        sets[v + " " + c] = [
            [(e["t"], e["type"] == "goal") for e in t["events"] if e["type"] in ("shot", "goal")]
            for t in json.load(open("data/forecast/%s/timelines.json" % v))
            if F[t["fixture_id"]]["competition"] == c
        ]
for n, L in sets.items():
    for g in (False, True):
        print(
            "%-20s %s" % (n, "goals " if g else "misses"),
            " ".join(
                "%.3f+-%.3f"
                % r_(
                    [
                        (sum(lo <= m < (hi if hi < 90 else 999) for m, x in v if x == g), sum(x == g for m, x in v))
                        for v in L
                    ]
                )
                for lo, hi in ((0, 15), (15, 30), (30, 45), (45, 60), (60, 75), (75, 90))
            ),
        )
