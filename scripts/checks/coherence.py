"""Works the published forecast out again from its own parts, without the engine, and says where two files disagree.
python3 -I scripts/checks/coherence.py data/forecast/v3.1
"""

import json, math, sys
from collections import Counter, defaultdict

D = sys.argv[1].rstrip("/") + "/"
load = lambda f: json.load(open(D + f + ".json"))
S, F, P, R, A, B = (load(f) for f in ("season", "fixtures", "players", "reports", "awards", "bracket"))
bad = 0


def say(ok, what, more=""):
    global bad
    bad += not ok
    print(("ok   " if ok else "FAIL ") + what + (f": {more}" if more else ""))


clubs = {c["slug"]: c for c in S["clubs"]}
comp = lambda x: [c for c in S["clubs"] if c["competition"] == x]
PL, CH = "Premier League", "Championship"
todo = [f for f in F if f["status"] == "scheduled"]
done = [f for f in F if f.get("score")]
print(
    f"{S['model']}, {S['simulations']:,} seasons, results up to {S['data_through']}: {len(done)} played, {len(todo)} to play"
)


def numbers(v, path=""):
    if isinstance(v, dict):
        for k, x in v.items():
            yield from numbers(x, f"{path}.{k}")
    elif isinstance(v, list):
        for x in v:
            yield from numbers(x, path)
    elif isinstance(v, float):
        yield path, v


wrong = Counter(
    p
    for f in ("season", "fixtures", "players", "reports", "awards", "bracket")
    for p, x in numbers(load(f), f)
    if not math.isfinite(x)
)
say(not wrong, "every number is a number", str(dict(wrong)))

# the calendar: everybody meets everybody once at home and once away
for x, n in ((PL, 38), (CH, 46)):
    pairs = Counter((f["home"], f["away"]) for f in F if f["competition"] == x and not f.get("stage"))
    names = [c["slug"] for c in comp(x)]
    say(
        len(pairs) == len(names) * (len(names) - 1) and max(pairs.values()) == 1,
        f"{x}: each pair once at each ground",
        f"{len(pairs)} pairs, {n} matches a club",
    )

# the table of today, counted again from the results
table = defaultdict(lambda: [0] * 6)
for f in done:
    h, a = f["score"]["home"], f["score"]["away"]
    for c, g, o in ((f["home"], h, a), (f["away"], a, h)):
        t = table[c]
        t[0] += 1
        t[1] += g > o
        t[2] += g == o
        t[3] += g < o
        t[4] += g
        t[5] += o
off = [
    s
    for s, c in clubs.items()
    if [c["now"][k] for k in ("played", "won", "drawn", "lost", "goals_for", "goals_against")] != table[s]
    or c["now"]["points"] != 3 * table[s][1] + table[s][2] - c["now"]["points_deducted"]
]
say(not off, "today's table equals the results", ", ".join(off))

# places and events
for x in (PL, CH):
    C = comp(x)
    n = len(C)
    rows = max(abs(sum(c["positions"]) - 1) for c in C)
    cols = max(abs(sum(c["positions"][i] for c in C) - 1) for i in range(n))
    say(
        rows < 1e-3 and cols < 1e-3,
        f"{x}: every club has one place and every place one club",
        f"off by {max(rows, cols):.1e}",
    )
    ev = Counter()
    for c in C:
        for k, e in c["events"].items():
            ev[k] += e["p"]
    want = {
        "title": 1,
        "top4": 4,
        "top6": 6,
        "relegation": 3,
        "promotion": 3,
        "promoted": 3,
        "automatic": 2,
        "top2": 2,
        "champions": 1,
        "playoffs": 6,
    }
    say(
        all(abs(v - want.get(k, v)) < 5e-3 for k, v in ev.items()),
        f"{x}: chances of all clubs add up",
        ", ".join(f"{k} {v:.3f}" for k, v in ev.items()),
    )
    say(
        all(abs(c["events"]["title"]["p"] - c["positions"][0]) < 1e-3 for c in C if "title" in c["events"])
        and all(abs(c["events"]["relegation"]["p"] - sum(c["positions"][-3:])) < 1e-3 for c in C),
        f"{x}: events equal the places they are made of",
    )

# points at the end, worked out from the matches alone
exp = {s: float(c["now"]["points"]) for s, c in clubs.items()}
for f in todo:
    q = f["forecast"]
    exp[f["home"]] += 3 * q["home"] + q["draw"]
    exp[f["away"]] += 3 * q["away"] + q["draw"]
gap = sorted(((clubs[s]["points"]["mean"] - e), s) for s, e in exp.items())
say(
    max(abs(g) for g, _ in gap) < 0.6,
    "points at the end equal the matches added up",
    f"from {gap[0][0]:+.2f} ({gap[0][1]}) to {gap[-1][0]:+.2f} ({gap[-1][1]})",
)

# one match told by several files
rep = {r["fixture_id"]: r for r in R}
worst = defaultdict(float)
where = {}
alone = {}


def far(k, v, f):
    if abs(v) > worst[k]:
        worst[k] = abs(v)
        where[k] = f["id"]


for f in todo:
    q, r = f["forecast"], rep[f["id"]]
    g = q["grid"]
    n = len(g)
    tot = sum(map(sum, g))
    far("result adds to 1", q["home"] + q["draw"] + q["away"] - 1, f)
    rest = 1 - tot
    far("scores beyond the grid", rest, f)
    far("home win", q["home"] - sum(g[i][j] for i in range(n) for j in range(n) if i > j), f)
    far("draw", q["draw"] - sum(g[i][i] for i in range(n)), f)
    far("both score", r["both_score"] - sum(g[i][j] for i in range(1, n) for j in range(1, n)), f)
    far("home clean sheet", r["clean_sheet"]["home"] - sum(g[i][0] for i in range(n)), f)
    far("no goal", r["first_goal"]["none"] - g[0][0], f)
    far(
        "three goals or more",
        r["total_goals_at_least"][2] - (1 - sum(g[i][j] for i in range(n) for j in range(n) if i + j < 3)),
        f,
    )
    far("half time, full time", sum(r["half_time_full_time"].values()) - 1, f)
    far("best player adds to 1", sum(p["best_player"] for t in ("home", "away") for p in r[t]["players"]) - 1, f)
    l = q["likeliest"]
    far("likeliest score", l["p"] - max(map(max, g)), f)
    for t in ("home", "away"):
        keepers = [p for p in r[t]["players"] if p["position"] == "Goalkeeper"]
        if len(keepers) == 1:
            alone[f[t]] = max(alone.get(f[t], 0), 1 - keepers[0]["starts"])
        else:
            far("one keeper starts", sum(p["starts"] or 0 for p in keepers) - 1, f)
        if len(keepers) > 1:
            far("eleven start", sum(p["starts"] or 0 for p in r[t]["players"]) - 11, f)
        far(
            "goals of the men against the club, share",
            sum(-math.log(max(1e-9, 1 - p["score"])) for p in r[t]["players"]) / q["expected_goals"][t] - 0.968,
            f,
        )
limit = {
    "scores beyond the grid": 0.03,
    "eleven start": 0.05,
    "one keeper starts": 0.05,
    "goals of the men against the club, share": 0.08,
    "home win": 0.02,
    "draw": 0.005,
    "both score": 0.02,
    "three goals or more": 0.005,
    "best player adds to 1": 0.01,
}
for k, v in worst.items():
    say(v < limit.get(k, 0.003), f"all matches, {k}", f"at most {v:.4f} off, match {where.get(k, 'none')}")

if alone:
    print(
        "     clubs with one keeper on file, and the chance kept for another man: "
        + ", ".join(f"{c} {v:.3f}" for c, v in sorted(alone.items()))
    )
# men
goals = defaultdict(float)
assists = defaultdict(float)
left = defaultdict(float)
for f in todo:
    for t in ("home", "away"):
        left[f[t]] += f["forecast"]["expected_goals"][t]
mean = lambda p, k: (p.get(k) or {"mean": 0})["mean"]
for p in P:
    goals[p["club"]] += mean(p, "final_goals") - (p.get("goals") or 0)
    assists[p["club"]] += mean(p, "final_assists") - (p.get("assists") or 0)
none = Counter(clubs[p["club"]]["competition"] for p in P if not p.get("final_assists"))
print("     men without an assist forecast:", dict(none))
share = {s: goals[s] / left[s] for s in clubs}
lo, hi = min(share, key=share.get), max(share, key=share.get)
say(
    0.85 < share[lo] and share[hi] < 1.05,
    "goals of the men at the end against their club's",
    f"{share[lo]:.2f} ({lo}) to {share[hi]:.2f} ({hi})",
)
nothing = [
    f"{p['player']} ({p['club']})"
    for p in P
    if (p.get("minutes") or 0) > 700
    and p["position"] in ("Forward", "Midfielder")
    and p.get("final_assists")
    and mean(p, "final_assists") - (p.get("assists") or 0) < 0.02
]
say(not nothing, "no regular attacker without any chance of an assist", ", ".join(nothing[:8]))
twice = [k for k, n in Counter((p["player"], p["club"]) for p in P).items() if n > 1]
say(not twice, "nobody is listed twice", str(twice[:5]))
# the three awards that are counted can be shared by men who finish level, and then count for each of them
for a in A:
    s = sum(c["p"] for c in a["candidates"])
    say(
        0.5 < s < (1.4 if a.get("id") in ("golden-boot", "playmaker", "golden-glove") else 1.02),
        f"award {a['id']}",
        f"{s:.3f}, first {a['candidates'][0]['name']} {a['candidates'][0]['p']:.3f}",
    )
for k in ("relegated_trios", "promoted_trios"):
    by = defaultdict(float)
    for t in B[k]:
        by[t.get("competition", "")] += t["p"]
    say(all(0.9 < v <= 1.001 for v in by.values()), k, ", ".join(f"{x or CH} {v:.3f}" for x, v in by.items()))
print(f"{bad} do not hold" if bad else "all hold")
sys.exit(1 if bad else 0)
