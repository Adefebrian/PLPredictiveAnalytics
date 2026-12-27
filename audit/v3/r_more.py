import json, collections, unicodedata, math

D = "data/forecast/v3/"
J = lambda f, v="v3": json.load(open("data/forecast/%s/%s.json" % (v, f)))
F = {f["id"]: f for f in J("fixtures")}
R = J("reports")
A = J("availability")
P = J("players")
T = J("timelines")
SE = J("season")
C = {c["slug"]: c for c in SE["clubs"]}
nz = lambda s: "".join(
    c
    for c in unicodedata.normalize("NFKD", s.lower().replace("ø", "o").replace("ł", "l").replace("đ", "d"))
    if c.isalnum()
)
nx = collections.defaultdict(list)
for f in sorted([f for f in F.values() if f["status"] != "played"], key=lambda f: f["kickoff_utc"]):
    nx[f["home"]].append(f["id"])
    nx[f["away"]].append(f["id"])
AV = {(a["club"], a["player"]): a for a in A}
# fewer shots than goals
q = []
for r in R:
    for s in ("home", "away"):
        for p in r[s]["players"]:
            if p.get("shots") and p["score"] > 0 and p["shots"]["mean"] * p.get("plays", 1) < p["score"] * 0.98:
                q.append(
                    (
                        round(p["score"], 4),
                        round(p["shots"]["mean"] * p["plays"], 4),
                        p["player"],
                        p["position"],
                        F[r["fixture_id"]]["competition"],
                    )
                )
print("goal chance above expected shots", len(q), sorted(q, reverse=True)[:5])
# line-ups of drawn matches against availability
b = []
for t in T:
    f = F[t["fixture_id"]]
    for s in ("home", "away"):
        c = f[s]
        i = nx[c].index(f["id"])
        for m in t["lineups"][s]:
            a = AV.get((c, m["player"]))
            if not a:
                b.append(("not on the list", c, m["player"]))
            elif a["next"][i] == 0:
                b.append(("cannot play", c, m["player"], f["id"]))
print("drawn line-ups with a man who cannot play", len(b), b[:4])
seen = collections.defaultdict(set)
for a in A:
    seen[nz(a["player"])].add((a["club"], a.get("born")))
print(
    "same man under two spellings?",
    [(k, v) for k, v in seen.items() if len(v) > 1 and len({x[1] for x in v}) < len(v)][:12],
)
# squads eleven
for q in J("squads"):
    for m in q["eleven"]:
        a = AV.get((q["club"], m["player"]))
        if not a or sum(a["next"]) == 0:
            print(
                "most used eleven, cannot play any more",
                q["club"],
                m["player"],
                a and (a.get("away") or a.get("leaving")),
            )
# golden glove now
cs = collections.Counter()
for f in F.values():
    if f["status"] == "played":
        if f["score"]["away"] == 0:
            cs[f["home"]] += 1
        if f["score"]["home"] == 0:
            cs[f["away"]] += 1
for a in J("awards"):
    if a["id"] == "golden-glove":
        by = collections.Counter()
        for c in a["candidates"]:
            by[c["club"]] += c.get("now", 0)
        print("clean sheets of keepers against their club", [(c, by[c], cs[c]) for c in by if by[c] != cs[c]][:8])
# journeys
for j in J("journeys")[:12]:
    pt = {c: C[c]["now"]["points"] for c in C}
    gf = {c: C[c]["now"]["goals_for"] for c in C}
    ga = {c: C[c]["now"]["goals_against"] for c in C}
    for x in j["results"]:
        f = F[x["fixture_id"]]
        h, a = f["home"], f["away"]
        pt[h] += 3 if x["home"] > x["away"] else x["home"] == x["away"]
        pt[a] += 3 if x["home"] < x["away"] else x["home"] == x["away"]
        gf[h] += x["home"]
        ga[h] += x["away"]
        gf[a] += x["away"]
        ga[a] += x["home"]
    l = j["days"][-1]["clubs"]
    bad = [c for c in l if l[c]["points"] != pt[c] or l[c]["goals_for"] != gf[c]]
    tb = {
        k: sorted([c for c in C if C[c]["competition"] == k], key=lambda c: (-pt[c], -(gf[c] - ga[c]), -gf[c]))
        for k in ("Premier League", "Championship")
    }
    o = j["outcome"]
    w = [k for k in tb if o["champion"][k] != tb[k][0] or set(o["relegated"][k]) != set(tb[k][-3:])]
    ts = [p for p in j["top_scorers"] if p["goals"] > gf[p["club"]]]
    low = [
        p
        for p in j["top_scorers"]
        if p["goals"] < next(q["goals"] for q in P if q["player"] == p["player"] and q["club"] == p["club"])
    ]
    if bad or w or ts or low:
        print("journey", j["id"], bad[:3], w, ts, low)
print("journeys checked", len(J("journeys")))
for v in ("v2", "v3"):
    S = {c["slug"]: c for c in J("season", v)["clubs"]}
    G = {f["id"]: f for f in J("fixtures", v)}
    d = [
        S[c]["points"]["mean"]
        - S[c]["now"]["points"]
        - sum(3 * G[i]["forecast"]["home" if G[i]["home"] == c else "away"] + G[i]["forecast"]["draw"] for i in nx[c])
        for c in S
    ]
    print(
        v, "season mean less match by match: largest %.3f mean abs %.3f" % (max(map(abs, d)), sum(map(abs, d)) / len(d))
    )
    print(
        "  sums title/top4/rel",
        [
            round(sum(S[c]["events"][e]["p"] for c in S if S[c]["competition"] == k and e in S[c]["events"]), 4)
            for k, e in (
                ("Premier League", "title"),
                ("Premier League", "top4"),
                ("Premier League", "relegation"),
                ("Championship", "title"),
                ("Championship", "promotion"),
                ("Championship", "relegation"),
            )
        ],
    )
