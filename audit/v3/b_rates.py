# v3's stored past forecasts against v2's (my own dump of the frozen v2) and the results
import csv, math, collections, random

R = [r for r in csv.DictReader(open("data/processed/round-four/rates.csv"))]
B = {}
for r in csv.DictReader(open("audit/results/dumps/base.csv")):
    B[(r["date"], r["home"], r["away"])] = r
import itertools

fact = [math.factorial(k) for k in range(16)]
miss = 0
D = []
for r in R:
    b = B.get((r["date"], r["home"], r["away"]))
    if not b:
        miss += 1
        continue
    D.append((r, b))
print("v3 rows", len(R), "matched", len(D), "missing", miss)
n = 0
mx = 0
for r, b in D[:]:
    pass


def boot(rows, B=2000, seed=1):
    g = collections.defaultdict(lambda: [0.0, 0])
    for k, x in rows:
        g[k][0] += x
        g[k][1] += 1
    G = list(g.values())
    m = sum(a for a, _ in G) / sum(c for _, c in G)
    k = len(G)
    N = sum(c for _, c in G)
    se = math.sqrt(sum((a - m * c) ** 2 for a, c in G) * k / (k - 1)) / N
    return m, m - 1.96 * se, m + 1.96 * se


def lab(r):
    return 0 if int(r["home_goals"]) > int(r["away_goals"]) else 1 if r["home_goals"] == r["away_goals"] else 2


sel = {
    "PL": lambda r: r["division"] == "Premier League" and r["country"] == "England",
    "CH": lambda r: r["division"] != "Premier League" and r["country"] == "England",
    "abroad": lambda r: r["country"] != "England",
}
for name, f in sel.items():
    for lo in (2008, 2013, 2019):
        X = [(r, b) for r, b in D if f(r) and int(r["season"]) >= lo and b["outer"] == "1"]
        if not X:
            continue
        d = [
            (
                r["country"] + r["division"] + r["week_group"],
                -math.log(float((r["p_home"], r["p_draw"], r["p_away"])[lab(r)]))
                + math.log(float((b["p1"], b["px"], b["p2"])[lab(r)])),
            )
            for r, b in X
        ]
        mv = sum(abs(float(r["p_home"]) - float(b["p1"])) for r, b in X) / len(X)
        gg = sum(float(r["home_rate"]) + float(r["away_rate"]) for r, b in X) / len(X)
        g2 = sum(math.exp(float(b["v2h"])) + math.exp(float(b["v2a"])) for r, b in X) / len(X)
        act = sum(int(r["home_goals"]) + int(r["away_goals"]) for r, b in X) / len(X)
        print(
            name,
            lo,
            "+ n",
            len(X),
            "1X2 loss v3-v2 %+.5f [%+.5f,%+.5f]" % boot(d),
            "mean move of home chance %.4f" % mv,
            "rates sum v3 %.3f v2 %.3f real %.3f" % (gg, g2, act),
        )
