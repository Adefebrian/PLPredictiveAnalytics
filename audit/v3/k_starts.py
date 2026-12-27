# start chances: v3 against v2 and against what men with the same recent record really did (Premier League, line-ups 2019/20 to 2024/25 on disk)
import csv, json, collections, math, datetime

D = collections.defaultdict(lambda: collections.defaultdict(dict))
for r in csv.DictReader(open("data/processed/premier-squads.csv")):
    if int(r["season"]) >= 2019:
        D[(r["season"], r["club"])][r["date"]][r["player"]] = (int(r["started"]), int(r["role"]))
seas = collections.Counter(k[0] for k in D)
print("club seasons", dict(seas))
T = collections.defaultdict(lambda: [0, 0, 0])
C = collections.defaultdict(lambda: collections.defaultdict(lambda: [0, 0]))
for (s, c), ds in D.items():
    dd = sorted(ds)
    for i in range(16, len(dd) - 1):
        men = {p for d in dd[:i] for p in ds[d]}
        for p in men:
            l = [ds[d].get(p, (0, 0))[0] for d in dd[:i]]
            role = [ds[d][p][1] for d in dd[:i] if p in ds[d]][-1]
            if role == 0:
                pass
            k = (sum(l[-5:]),)
            y = ds[dd[i]].get(p, (0, 0))[0]
            q = C[k][(s, c)]
            q[0] += y
            q[1] += 1
            k2 = ("season share", min(int(sum(l) / len(l) * 5), 4), sum(l[-5:]))
            q = C[k2][(s, c)]
            q[0] += y
            q[1] += 1


def r_(d):
    X = list(d.values())
    A = sum(x[0] for x in X)
    B = sum(x[1] for x in X)
    m = A / B
    return m, 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / B, B


# this season's line-ups per match: do we have them?
for k in sorted(C, key=str):
    if len(k) == 1:
        print("started %d of last 5: starts next %.3f +-%.3f (n %d)" % (k[0], *r_(C[k])))
