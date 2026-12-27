"""Do the numbers of one simulated match hang together as in real matches? python3 -I audit/agreement/joint.py data/forecast/v2"""

import csv, json, sys, glob, random, statistics as st
from collections import defaultdict

root = sys.argv[1]
K = ["goals", "shots", "target", "corners", "yellow", "red", "fouls"]


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def corr(a, b):
    ma, mb = st.mean(a), st.mean(b)
    sa, sb = st.pstdev(a), st.pstdev(b)
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / len(a) / (sa * sb or 1)


def rows_real(paths):
    out = []
    for p in paths:
        for r in csv.DictReader(open(p, encoding="utf8", errors="replace")):
            v = [
                [num(r.get(c)) for c in cs]
                for cs in (("FTHG", "HS", "HST", "HC", "HY", "HR", "HF"), ("FTAG", "AS", "AST", "AC", "AY", "AR", "AF"))
            ]
            if None not in v[0] + v[1]:
                out.append(v)
    return out


T = json.load(open(f"{root}/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
comp = {f["id"]: f["competition"] for f in json.load(open(f"{root}/fixtures.json"))}


def rows_sim(which):
    out = []
    for t in T:
        if comp[t["fixture_id"]] != which:
            continue
        v = {s: dict.fromkeys(K, 0) for s in ("home", "away")}
        have = any(e["type"] in ("free kick",) for e in t["events"])
        for e in t["events"]:
            q = v[e["side"]] if e.get("side") in v else None
            if q is None:
                continue
            k = e["type"]
            if k in ("goal",):
                q["goals"] += 1
                q["shots"] += 1
                q["target"] += 1
            elif k == "shot":
                q["shots"] += 1
                q["target"] += 1 if e.get("outcome") in ("saved", "goal", "on target") else 0
            elif k == "save":
                pass
            elif k == "corner":
                q["corners"] += 1
            elif k == "yellow":
                q["yellow"] += 1
            elif k == "red":
                q["red"] += 1
        for s, o in (("home", "away"), ("away", "home")):
            v[s]["target"] = v[s]["goals"] + sum(e["type"] == "save" and e.get("side") == o for e in t["events"])
        for s in ("home", "away"):
            v[s]["goals"] = t["score"][s]
        out.append([[v[s][k] for k in K] for s in ("home", "away")])
    return out


pairs = [
    ("goals", "shots"),
    ("goals", "target"),
    ("shots", "target"),
    ("shots", "corners"),
    ("goals", "corners"),
    ("yellow", "goals"),
    ("red", "goals"),
]
cross = [
    ("goals", "goals"),
    ("shots", "shots"),
    ("corners", "corners"),
    ("yellow", "yellow"),
    ("red", "goals"),
    ("shots", "goals"),
    ("fouls", "fouls"),
]


def told(M):
    g = [s for m in M for s in m]
    o = [s for m in M for s in (m[1], m[0])]
    i = {k: j for j, k in enumerate(K)}
    d = {}
    for k in K[:6]:
        x = [s[i[k]] for s in g]
        d[f"mean {k}"] = st.mean(x)
        d[f"spread {k} (variance/mean)"] = st.pvariance(x) / (st.mean(x) or 1)
    for a, b in pairs:
        d[f"{a} with own {b}"] = corr([s[i[a]] for s in g], [s[i[b]] for s in g])
    for a, b in cross:
        if a != "fouls":
            d[f"{a} with other side's {b}"] = corr([s[i[a]] for s in g], [s[i[b]] for s in o])
    return d


def band(M, n=200):
    r = random.Random(1)
    D = [told([M[r.randrange(len(M))] for _ in M]) for _ in range(n)]
    return {k: (sorted(d[k] for d in D)[int(n * 0.025)], sorted(d[k] for d in D)[int(n * 0.975)]) for k in D[0]}


for which, folder in (("Premier League", "football-datasets"), ("Championship", "championship")):
    P = [
        p
        for y in ("2122", "2223", "2324", "2425")
        for p in glob.glob(f"data/raw/**/{folder}/season-{y}.csv", recursive=True)
        if "sealed" not in p
    ]
    R, S = rows_real(P), rows_sim(which)
    if not R:
        print(which, "no real file with match statistics", P[:2])
        continue
    a, b = told(R), told(S)
    ra, rb = band(R, 120), band(S, 120)
    print(
        f"\n{which}: {len(R)} real matches {len(P)} files, {len(S)} simulated\n{'':44s}{'real':>8} {'95%':>16}{'simulated':>11} {'95%':>16}"
    )
    for k in a:
        out = "  <<" if rb[k][0] > ra[k][1] or rb[k][1] < ra[k][0] else ""
        print(
            f"{k:44s}{a[k]:8.3f} [{ra[k][0]:6.3f},{ra[k][1]:6.3f}]{b[k]:11.3f} [{rb[k][0]:6.3f},{rb[k][1]:6.3f}]{out}"
        )
