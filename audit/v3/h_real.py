import csv, json, collections, math

out = json.load(open("audit/v3/draws.json"))


def ratio(d):
    X = list(d.values())
    A = sum(x[0] for x in X)
    B = sum(x[1] for x in X)
    m = A / B
    n = len(X)
    return m, 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X) * n / (n - 1)) / B, B


G = collections.defaultdict(lambda: collections.defaultdict(dict))
first = {}
res = collections.Counter()
import unicodedata

for r in csv.DictReader(open("data/raw/shots-1421/shots_dataset_cleaned.csv")):
    lg = r["lega"]
    if lg != "Premier League":
        grp = "abroad"
    else:
        grp = "PL"
    s = int(r["season"])
    m = r["match_id"]
    hd = r["shotType"] == "Head"
    sit = r["situation"]
    res[r["result"]] += 1
    if r["result"] in ("1", "Goal", "TRUE"):
        lab = "goals"
    else:
        lab = "misses"
    x = float(r["X"]) * 105
    y = float(r["Y"]) * 68
    mn = int(r["minute"])
    for per in (grp, grp + " %d" % s, grp + " 19-20" if s in (2019, 2020) else None):
        if not per:
            continue
        H = G[per]

        def add(k, a, b=1):
            e = H[k].setdefault(m, [0, 0])
            e[0] += a
            e[1] += b

        for og, nm in (
            ("OpenPlay", "open play+throw+counter"),
            ("FromCorner", "corner"),
            ("SetPiece", "free kick cross"),
            ("DirectFreekick", "direct free kick"),
            ("Penalty", "penalty"),
        ):
            add(lab + ": " + nm, sit == og)
        add(lab + ": header", hd)
        add(lab + ": outside box", not (x >= 88.5 and 13.84 <= y <= 54.16))
        add(lab + ": mean xg", float(r["xG Understat"] or 0))
        if sit == "SetPiece":
            add(lab + ": header of free kick cross", hd)
        if sit == "FromCorner":
            add(lab + ": header of corner", hd)
        if sit == "OpenPlay":
            add(lab + ": header of open play", hd)
        add(lab + ": before 15", mn < 15)
        add(lab + ": after 75", mn >= 75)
    if s in (2019, 2020, 2021) or True:
        first[(grp, m)] = min(first.get((grp, m), 99), mn)
print(res)
for k in sorted(G["PL"]):
    n = k
    a = out.get("Pr" + k)
    if k.endswith("open play+throw+counter"):
        l = k.split(":")[0]
        a = [sum(out["Pr%s: %s" % (l, q)][i] for q in ("open play", "throw-in", "counter attack")) for i in (0, 1, 2)]
        a = [a[0], 0, a[2], 0]
    print(
        "%-38s real PL %.4f +-%.4f | PL 19-20 %.4f +-%.4f | v2 %s v3 %s"
        % (k, *ratio(G["PL"][k])[:2], *ratio(G["PL 19-20"][k])[:2], a and "%.4f" % a[0], a and "%.4f" % a[2])
    )
print(
    "headed misses from free-kick crosses by season",
    [
        (s,) + tuple(round(z, 3) for z in ratio(G["PL %d" % s]["misses: header of free kick cross"]))
        for s in range(2014, 2022)
    ],
)
print("all five leagues", [round(z, 4) for z in ratio(G["abroad"]["misses: header of free kick cross"])])
# cards
C = collections.defaultdict(dict)
for r in csv.DictReader(open("data/raw/nightly/cards.csv")):
    if r["card"] != "yellow" or not r["minute"]:
        continue
    m = int(float(r["minute"]))
    s = int(r["season"])
    for k in ((r["competition"], "since22" if 2022 <= s <= 2025 else str(s)),):
        for nm, t in (("after 75", m >= 76), ("before 30", m <= 30)):
            e = C[(k, nm)].setdefault(r["match_id"], [0, 0])
            e[0] += t
            e[1] += 1
for (k, nm), d in sorted(C.items()):
    if k[1] in ("since22", "2026"):
        print(
            "yellow",
            nm,
            k,
            "%.4f +-%.4f n %d" % ratio(d),
            "matches",
            len(d),
            "| v2 v3",
            [round(out[("Pr" if k[0][0] == "P" else "Ch") + ("yellow " + nm)][i], 4) for i in (0, 2)],
        )
