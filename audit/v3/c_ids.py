# identities across files, places a man can be, bans, injuries
import json, collections, math, datetime

D = "data/forecast/v3/"
J = lambda f: json.load(open(D + f))
F = {f["id"]: f for f in J("fixtures.json")}
R = J("reports.json")
PL = J("players.json")
AV = J("availability.json")
SE = J("season.json")
AW = J("awards.json")
BR = J("bracket.json")
C = {c["slug"]: c for c in SE["clubs"]}
sched = sorted([f for f in F.values() if f["status"] != "played"], key=lambda f: f["kickoff_utc"])
nextn = collections.defaultdict(list)
for f in sched:
    nextn[f["home"]].append(f["id"])
    nextn[f["away"]].append(f["id"])
A = collections.defaultdict(list)
for a in AV:
    A[(a["club"], a["player"])].append(a)
dup = [k for k, v in A.items() if len(v) > 1]
print("same name twice in one club", dup[:5])
rep = {r["fixture_id"]: r for r in R}
# starts sums, starts<=available
bad = []
sumd = []
bans = []
ss = collections.defaultdict(float)
gs = 0
for r in R:
    f = F[r["fixture_id"]]
    for s in ("home", "away"):
        club = f[s]
        ps = r[s]["players"]
        i = nextn[club].index(f["id"])
        st = sum(p.get("starts", 0) for p in ps)
        sumd.append(st)
        gk = sum(p.get("starts", 0) for p in ps if p.get("position") == "Goalkeeper")
        gs = max(gs, abs(gk - 1))
        for p in ps:
            a = A.get((club, p["player"]))
            if not a:
                bad.append(("no availability", club, p["player"], round(p.get("starts", 0), 3)))
                continue
            nx = a[0]["next"][i]
            if p.get("starts", 0) > nx + 1e-3:
                bad.append(("starts above available", club, p["player"], f["id"], p["starts"], nx))
            if p.get("plays", 0) > nx + 1e-3:
                bad.append(("plays above available", club, p["player"], f["id"], p["plays"], nx))
print("starts sum", min(sumd), max(sumd), "keepers off one", gs)
c = collections.Counter(b[0] for b in bad)
print(c)
[print(" ", b) for b in bad[:8]]
# one man (name and birth) at two clubs
by = collections.defaultdict(list)
for a in AV:
    if a.get("born"):
        by[(a["player"], a["born"])].append(a)
two = [
    (
        k,
        [
            (x["club"], x.get("away", {}).get("to"), x.get("leaving", {}).get("status"), round(sum(x["next"]), 2))
            for x in v
        ],
    )
    for k, v in by.items()
    if len({x["club"] for x in v}) > 1
]
print("men on two lists", len(two))
for k, v in two[:20]:
    ov = 0
    n = [a for a in by[k]]
    # same date played for both
    for x in n:
        for y in n:
            if x["club"] < y["club"]:
                dx = {F[i]["kickoff_utc"][:10]: x["next"][j] for j, i in enumerate(nextn[x["club"]])}
                dy = {F[i]["kickoff_utc"][:10]: y["next"][j] for j, i in enumerate(nextn[y["club"]])}
                ov = max([ov] + [dx[d] + dy[d] for d in dx if d in dy])
    print("  ", k, v, "max same-day sum %.3f" % ov)
nob = collections.defaultdict(set)
for a in AV:
    nob[a["player"]].add((a["club"], a.get("born")))
print(
    "same name, two clubs, birth missing for one:",
    [(k, sorted(map(str, v))) for k, v in nob.items() if len(v) > 1 and any(b is None for _, b in v)][:12],
)
# cross-file: scoring chance, top scorer/awards, sums
mx = 0
for r in R:
    f = F[r["fixture_id"]]
    fp = {(p["club"], p["player"]): p for p in f["forecast"]["players"]}
    for s in ("home", "away"):
        for p in r[s]["players"]:
            q = fp.get((f[s], p["player"]))
            if q is None:
                if p["score"] > 1e-4:
                    print("in report not fixture", f["id"], p["player"], p["score"])
                continue
            mx = max(mx, abs(p["score"] - q["score"]) + abs(p["assist"] - q["assist"]))
print("report v fixture chance gap", mx)
P = {(p["club"], p["player"]): p for p in PL}
for a in AW:
    if a["id"] in ("golden-boot", "playmaker"):
        k = "top_scorer" if a["id"] == "golden-boot" else "top_assist"
        g = max(
            (abs(c["p"] - P[(c["club"], c["name"])][k]["p"]), c["name"])
            for c in a["candidates"]
            if (c["club"], c["name"]) in P
        )
        print(
            a["id"],
            "gap to players",
            g,
            "sum",
            sum(c["p"] for c in a["candidates"]),
            "not in players",
            [c["name"] for c in a["candidates"] if (c["club"], c["name"]) not in P][:5],
        )
    else:
        print(
            a["id"],
            "sum",
            round(sum(c["p"] for c in a["candidates"]), 4),
            [(c["name"], c["club"], round(c["p"], 3), c.get("now")) for c in a["candidates"][:4]],
        )
# bracket v season
for comp, ev in (("Premier League", "relegation"), ("Championship", "relegation")):
    q = collections.Counter()
    for t in BR["relegated_trios"]:
        if t["competition"] == comp:
            for c in t["clubs"]:
                q[c] += t["p"]
    print(
        comp,
        "relegation trio v season gap",
        max(abs(q[c] - C[c]["events"][ev]["p"]) for c in C if C[c]["competition"] == comp),
    )
q = collections.Counter()
for t in BR["promoted_trios"]:
    for c in t["clubs"]:
        q[c] += t["p"]
print(
    "promotion gap",
    max(abs(q[c] - C[c]["events"]["promotion"]["p"]) for c in C if C[c]["competition"] == "Championship"),
)
fin = [t for t in BR["ties"] if t["id"] == "final"][0]
w = collections.Counter()
for s in fin["sides"]:
    for x in s:
        w[x["club"]] += x["win"]
print(
    "final win v playoff_winner gap",
    max(abs(w[c] - C[c]["events"]["playoff_winner"]["p"]) for c in C if C[c]["competition"] == "Championship"),
)
# player season goals against the sum of his match goals; club goals
E = [m for m in sched]
exp = collections.Counter()
for f in E:
    for s in ("home", "away"):
        exp[f[s]] += f["forecast"]["expected_goals"][s]
tot = collections.Counter()
now = collections.Counter()
for p in PL:
    tot[p["club"]] += p["final_goals"]["mean"]
    now[p["club"]] += p["goals"]
z = sorted(((tot[c] - now[c]) / exp[c], c) for c in C)
print("men goals to come over club goals to come", z[:3], z[-3:])
z = sorted(((now[c] - C[c]["now"]["goals_for"]), c) for c in C)
print("men goals now less club goals now", z[:4], z[-4:])
sg = sorted(
    (
        C[c]["points"]["mean"]
        - C[c]["now"]["points"]
        - sum(
            3 * F[i]["forecast"]["home" if F[i]["home"] == c else "away"] + F[i]["forecast"]["draw"] for i in nextn[c]
        ),
        c,
    )
    for c in C
)
print("season mean less match by match", sg[:2], sg[-2:])
