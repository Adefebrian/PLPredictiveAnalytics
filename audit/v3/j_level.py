# goal level: this season so far against what v2 and v3 say about the rest; xG and shots-on-target rates recomputed
import json, csv, math, collections, datetime


def ms(x):
    m = sum(x) / len(x)
    return m, 1.96 * math.sqrt(sum((a - m) ** 2 for a in x) / (len(x) - 1) / len(x)), len(x)


F = {v: json.load(open("data/forecast/%s/fixtures.json" % v)) for v in ("v2", "v3")}
for c in ("Premier League", "Championship"):
    pl = [f["score"]["home"] + f["score"]["away"] for f in F["v3"] if f["status"] == "played" and f["competition"] == c]
    o25 = [x > 2 for x in pl]
    print(
        c,
        "real so far %.3f +-%.3f n %d" % ms(pl),
        "over 2.5 %.3f +-%.3f" % ms(o25)[:2],
        *[
            "%s rest: goals %.3f over2.5 %.3f"
            % (
                v,
                ms(
                    [
                        sum(f["forecast"]["expected_goals"].values())
                        for f in F[v]
                        if f["status"] != "played" and f["competition"] == c
                    ]
                )[0],
                ms(
                    [
                        sum(x for h, r in enumerate(f["forecast"]["grid"]) for a, x in enumerate(r) if h + a > 2)
                        for f in F[v]
                        if f["status"] != "played" and f["competition"] == c
                    ]
                )[0],
            )
            for v in F
        ],
    )
R = list(csv.DictReader(open("data/processed/round-four/rates.csv")))
for c in ("Premier League", "second division", "Championship"):
    for s in range(2019, 2025):
        x = [
            int(r["home_goals"]) + int(r["away_goals"]) - float(r["home_rate"]) - float(r["away_rate"])
            for r in R
            if r["country"] == "England" and r["division"] == c and int(r["season"]) == s
        ]
        if x:
            print("  ", c, s, "real less v3 %+.3f +-%.3f n %d" % ms(x))
X = list(csv.DictReader(open("data/raw/nightly/match-xg.csv")))
for c in ("Premier League", "Championship"):
    r = [x for x in X if x["competition"] == c and x["season"] == "2026" and x["home_model_xg"]]
    g = sum(int(x["home_score"]) + int(x["away_score"]) for x in r)
    q = sum(float(x["home_model_xg"]) + float(x["away_model_xg"]) for x in r)
    print(c, "goals per xG this season", round(g / q, 4), "n", len(r), "last", max(x["date_uk"] for x in r))
r = [x for x in X if x["season"] == "2026" and x["home_model_xg"]]
print(
    "both",
    sum(int(x["home_score"]) + int(x["away_score"]) for x in r)
    / sum(float(x["home_model_xg"]) + float(x["away_model_xg"]) for x in r),
    "seasons in file",
    collections.Counter(x["season"] for x in X),
)
