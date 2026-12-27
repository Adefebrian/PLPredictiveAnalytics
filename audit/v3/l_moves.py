import json, csv, collections, unicodedata, datetime

nz = lambda s: "".join(
    c
    for c in unicodedata.normalize("NFKD", s.lower().replace("ø", "o").replace("ł", "l").replace("đ", "d"))
    if c.isalnum()
)
exec(open("audit/v3/d_men.py").read().split("V={")[0])
V = {v: load(v) for v in ("v2", "v3")}
F, R, A, nx, st, P, AW = V["v3"]
M = json.load(open("data/moves.json"))["moves"]
look = {(c, nz(p)): (c, p) for c, p in st}
print("== moves")
for m in M:
    k = look.get((m["club"], nz(m["player"])))
    to = look.get((m.get("to_club") or "", nz(m["player"])))

    def s(k, late):
        if not k:
            return None
        q = [(F[nx[k[0]][i]]["kickoff_utc"][:10], st[k][i].get("plays", 0)) for i in st[k]]
        return round(max([p for d, p in q if (d > late)] + [0]), 3), round(
            max([p for d, p in q if (d <= late)] + [0]), 3
        )

    print(
        "  ",
        m["player"],
        m["club"],
        "->",
        m["to"],
        m["status"],
        m["kind"],
        "last",
        m["last_day"],
        "first",
        m["first_day"],
        "| plays after/before last day here",
        s(k, m["last_day"] or "2027-02-01"),
        "| there after/before first day",
        s(to, (m["first_day"] or "2026-12-31")),
    )
print("== men the club articles say have left")
for r in csv.DictReader(open("data/raw/wikipedia-2627/squads.csv")):
    if r["left"] == "true":
        k = look.get((r["club"], nz(r["player"])))
        if k:
            mx = max(p.get("plays", 0) for p in st[k].values())
            if mx > 0:
                print("  ", k, round(mx, 3), A[k].get("away"), A[k].get("leaving"))
print("== most minutes this season but no chance, and starters with no minutes")
for k, p in P.items():
    if k not in st:
        if (p.get("minutes") or 0) > 300 or p["goals"] > 1:
            print(
                "  in players, in no report",
                k,
                p.get("minutes"),
                p["goals"],
                p["top_scorer"]["p"],
                p["final_goals"]["mean"],
            )
q = [
    (round(st[k][0].get("starts", 0), 3), k, A[k]["status"], A[k]["missed"])
    for k in st
    if 0 in st[k]
    and k in P
    and P[k]["competition"] == "Premier League"
    and (P[k].get("minutes") or 0) < 90
    and st[k][0].get("starts", 0) > 0.15
]
print(sorted(q, reverse=True)[:12])
print("== club twice within two days")
for v in (F,):
    for c in nx:
        d = sorted(datetime.datetime.fromisoformat(F[i]["kickoff_utc"].replace("Z", "+00:00")) for i in nx[c])
        z = [(a.isoformat()[:16], b.isoformat()[:16]) for a, b in zip(d, d[1:]) if (b - a).total_seconds() < 60 * 3600]
        if z:
            print("  ", c, z)
print("== starts v3 less v2 by band of v2, next match")
st2 = V["v2"][4]
for comp in ("Premier League", "Championship"):
    B = collections.defaultdict(list)
    for k in st:
        if k in st2 and P[k]["competition"] == comp and 0 in st[k] and 0 in st2[k]:
            a, b = st2[k][0].get("starts", 0), st[k][0].get("starts", 0)
            B[min(int(a * 10), 9)].append((a, b))
    print(
        comp,
        [
            (b / 10, len(x), round(sum(z[0] for z in x) / len(x), 3), round(sum(z[1] for z in x) / len(x), 3))
            for b, x in sorted(B.items())
        ],
    )
print("== goal race")
for v in V:
    PP = V[v][5]
    for comp in ("Premier League", "Championship"):
        t = sorted([p for p in PP.values() if p["competition"] == comp], key=lambda p: -p["top_scorer"]["p"])[:3]
        print(v, comp, [(p["player"], p["goals"], round(p["top_scorer"]["p"], 3), p["final_goals"]["mean"]) for p in t])
print(
    "== final goals under goals now",
    [k for k, p in P.items() if p["final_goals"]["p05"] < p["goals"] or p["final_goals"]["mean"] < p["goals"]][:5],
)
for v in ("v2", "v3"):
    s = json.load(open("data/forecast/%s/season.json" % v))
    for c in s["clubs"]:
        if c["slug"] in ("arsenal", "coventry-city", "southampton"):
            print(
                v,
                c["slug"],
                {k: (x["p"], x["lo"], x["hi"]) for k, x in c["events"].items()},
                c["points"]["mean"],
                c["now"]["points"],
            )
