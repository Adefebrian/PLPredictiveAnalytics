import json, collections, datetime


def load(v):
    D = "data/forecast/%s/" % v
    J = lambda f: json.load(open(D + f))
    F = {f["id"]: f for f in J("fixtures.json")}
    R = J("reports.json")
    AV = J("availability.json")
    sched = sorted([f for f in F.values() if f["status"] != "played"], key=lambda f: f["kickoff_utc"])
    nx = collections.defaultdict(list)
    for f in sched:
        nx[f["home"]].append(f["id"])
        nx[f["away"]].append(f["id"])
    st = collections.defaultdict(dict)
    for r in R:
        f = F[r["fixture_id"]]
        for s in ("home", "away"):
            for p in r[s]["players"]:
                st[(f[s], p["player"])][nx[f[s]].index(f["id"])] = p
    return (
        F,
        R,
        {(a["club"], a["player"]): a for a in AV},
        nx,
        st,
        {(p["club"], p["player"]): p for p in J("players.json")},
        J("awards.json"),
    )


V = {v: load(v) for v in ("v2", "v3")}
F, R, A, nx, st, P, AW = V["v3"]
print("== sides with less than one keeper / 10.97 men")
low = collections.defaultdict(list)
for (c, p), m in st.items():
    pass
for c in nx:
    for i in range(len(nx[c])):
        ps = [(p, m[i]) for (cc, p), m in st.items() if cc == c and i in m]
        k = sum(x.get("starts", 0) for _, x in ps if x["position"] == "Goalkeeper")
        if k < 0.98:
            low[c].append((i, round(k, 3)))
for c, v in low.items():
    print(c, len(v), v[:3])
print("== awards")
for a in AW:
    if a["kind"] == "voted":
        print(a["id"], a["past_seasons"], a["basis"][:300])
        for c in a["candidates"][:10]:
            p = P.get((c["club"], c["name"]))
            print(
                "   ",
                c["name"],
                c["club"],
                round(c["p"], 3),
                "now",
                c.get("now"),
                c["measure"],
                "| goals",
                p and p["goals"],
                "assists",
                p and p.get("assists"),
                "minutes",
                p and p.get("minutes"),
                [(b["label"], b["value"]) for b in c.get("because", [])][:5],
            )
print("== Kitching")
for k in st:
    if k[1] == "Liam Kitching":
        print(
            k,
            [round(st[k][i]["starts"], 2) for i in sorted(st[k])][:6],
            P.get(k) and (P[k]["goals"], P[k].get("minutes"), P[k]["position"]),
            A[k],
        )
print("== banned or hurt, chance to start next match")
for k, a in A.items():
    s = st[k].get(0, {}).get("starts", 0)
    if a.get("banned") and s > 0.02:
        print(" ban", k, a["banned"], a.get("ban"), round(s, 3))
    if a.get("injury") and s > 0.3:
        print(" hurt", k, a["injury"], "missed", a["missed"], round(s, 3))
print(
    "bans",
    sum(1 for a in A.values() if a.get("banned")),
    [(k[1], a["banned"], [round(st[k][i]["starts"], 3) for i in range(3)]) for k, a in A.items() if a.get("banned")],
)
print("== missed 3+ and likely to start")
q = sorted(
    (
        (st[k][0]["starts"], a["missed"], k, (P.get(k) or {}).get("minutes"))
        for k, a in A.items()
        if a["missed"] >= 3 and 0 in st[k]
    ),
    reverse=True,
)
print(q[:12])
