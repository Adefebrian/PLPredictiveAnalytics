"""
Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.

One row per man and match from the two open event sets: StatsBomb, Premier League 2015/16, and Wyscout, 2017/18.
Minutes, place on the pitch, take-ons tried and completed, and the actions the styles are made of.

  python3 -I scripts/data/takeons-events.py      writes data/processed/takeons-events.json (about 20 seconds)

A take-on is StatsBomb's "Dribble" and, in Wyscout, a ground attacking duel marked as a take-on to the left or right.
Wyscout's mark is narrower, so its level is lower. The two are only compared after scaling.
"""

import json, gzip, re, collections, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")
R = os.path.join(ROOT, "data/raw/")
OUT = os.path.join(ROOT, "data/processed/takeons-events.json")
PL = [
    ("GK", r"^Goalkeeper$"),
    ("CB", r"Center Back$"),
    ("FB", r"^(Left|Right) (Wing )?Back$"),
    ("DM", r"Defensive Midfield$"),
    ("CM", r"Center Midfield$"),
    ("AM", r"Attacking Midfield$|^Secondary Striker$"),
    ("W", r"^(Left|Right) (Wing|Midfield)$"),
    ("CF", r"Center Forward$|^Striker$"),
]
at = lambda e: (
    e["period"] * 1e5 + int(e["timestamp"][:2]) * 3600 + int(e["timestamp"][3:5]) * 60 + float(e["timestamp"][6:])
)
memo = {}


def place(p):
    if p not in memo:
        memo[p] = next((k for k, r in PL if re.search(r, p)), None)
    return memo[p]


rows = []
STY = [
    "cross",
    "long",
    "through",
    "box",
    "aer",
    "aerw",
    "tack",
    "high",
    "lay",
    "pass",
    "touch",
    "sweep",
    "launch",
    "throws",
    "claim",
    "punch",
    "disp",
]
M = json.load(open(R + "statsbomb/matches-27.json"))
for m in M:
    ev = json.load(gzip.open(R + "statsbomb/events/%d.json.gz" % m["match_id"]))
    home = m["home_team"]["home_team_id"]
    away = m["away_team"]["away_team_id"]
    club = {home: m["home_team"]["home_team_name"], away: m["away_team"]["away_team_name"]}
    nick = {
        q["player_id"]: q.get("player_nickname")
        for l in json.load(gzip.open(R + "statsbomb/lineups/%d.json.gz" % m["match_id"]))
        for q in l["lineup"]
    }
    men = {}
    goals = []
    for e in ev:
        t = e["type"]["name"]
        if t == "Starting XI":
            for q in e["tactics"]["lineup"]:
                men[q["player"]["id"]] = dict(
                    n=q["player"]["name"],
                    team=e["team"]["id"],
                    on=0,
                    off=90,
                    start=1,
                    pl=collections.Counter({place(q["position"]["name"]): 1}),
                    c=collections.Counter(),
                    st=[0, 0, 0],
                    tk=[],
                )
        elif t == "Substitution":
            mi = min(90, e["minute"])
            if e["player"]["id"] in men:
                men[e["player"]["id"]]["off"] = mi
            q = e["substitution"]["replacement"]
            men[q["id"]] = dict(
                n=q["name"],
                team=e["team"]["id"],
                on=mi,
                off=90,
                start=0,
                pl=collections.Counter(),
                c=collections.Counter(),
                st=[0, 0, 0],
                tk=[],
            )
        cd = (e.get("foul_committed", {}).get("card") or e.get("bad_behaviour", {}).get("card") or {}).get("name", "")
        if ("Red" in cd or "Second" in cd) and e.get("player", {}).get("id") in men:
            men[e["player"]["id"]]["off"] = min(90, e["minute"])
        if (t == "Shot" and e["shot"]["outcome"]["name"] == "Goal") or t == "Own Goal For":
            goals.append((e["minute"], e["team"]["id"]))
    side = {home: collections.Counter(), away: collections.Counter()}
    poss = collections.Counter()
    got = None
    when = 0
    for e in ev:
        t = e["type"]["name"]
        p = e.get("player", {}).get("id")
        if t == "Pass":
            poss[e["team"]["id"]] += 1
        if p not in men:
            continue
        a = men[p]
        c = a["c"]
        x, y = e.get("location", [0, 0])[:2]
        if e.get("position"):
            a["pl"][place(e["position"]["name"])] += 1
        for k in ("pass", "clearance", "shot", "miscontrol"):
            if e.get(k, {}).get("aerial_won"):
                c["aer"] += 1
                c["aerw"] += 1
        if t == "Dribble":
            c["tried"] += 1
            w = e["dribble"]["outcome"]["name"] == "Complete"
            c["won"] += w
            c["over"] += bool(e["dribble"].get("overrun"))
            a["tk"].append((e["minute"], int(w)))
        elif t == "Duel":
            if e["duel"]["type"]["name"] == "Aerial Lost":
                c["aer"] += 1
            else:
                c["tack"] += 1
                o = e["duel"].get("outcome", {}).get("name", "")
                if o.startswith("Success") or o == "Won":
                    c["tackw"] += 1
                    c["high"] += x >= 80
        elif t == "Pass":
            q = e["pass"]
            c["pass"] += 1
            c["cross"] += bool(q.get("cross")) and q.get("type", {}).get("name") != "Corner"
            c["long"] += (
                q["length"] >= 35 and q.get("type", {}).get("name") not in ("Corner", "Throw-in") and not q.get("cross")
            )
            c["through"] += bool(q.get("through_ball")) or q.get("technique", {}).get("name") == "Through Ball"
            ex = q["end_location"][0]
            if ex < x and q["length"] < 18 and x >= 60 and got == p and at(e) - when <= 1.5:
                c["lay"] += 1  # taken and laid back within a second and a half, beyond halfway
            if a["pl"] and a["pl"].most_common(1)[0][0] == "GK":
                b = q.get("body_part", {}).get("name", "")
                c["throws"] += b == "Keeper Arm"
                c["launch"] += q["length"] >= 44 and b != "Keeper Arm"
        elif t == "Ball Recovery" and not e.get("ball_recovery", {}).get("recovery_failure"):
            c["high"] += x >= 80
            c["rec"] += 1
        elif t == "Interception":
            c["high"] += x >= 80
        elif t == "Goal Keeper":
            k = e["goalkeeper"]["type"]["name"]
            c["sweep"] += k == "Keeper Sweeper"
            c["claim"] += k == "Collected"
            c["punch"] += k == "Punch"
        elif t == "Dispossessed":
            c["disp"] += 1
        elif t == "Foul Won":
            c["fld"] += 1
        if (
            t in ("Ball Receipt*", "Dribble", "Shot")
            and x >= 102
            and 18 <= y <= 62
            and not e.get("ball_receipt", {}).get("outcome")
        ):
            c["box"] += t != "Dribble"
        if t == "Ball Receipt*" and not e.get("ball_receipt", {}).get("outcome"):
            got, when = p, at(e)
        elif t not in ("Carry", "Pressure"):
            got = None
    tot = sum(poss.values())
    for p, a in men.items():
        mn = a["off"] - a["on"]
        if mn <= 0:
            continue
        opp = away if a["team"] == home else home
        ex = [0, 0, 0]
        tr = [0, 0, 0]

        def state(t):
            d = sum(1 if g[1] == a["team"] else -1 for g in goals if g[0] <= t)
            return 2 if d > 0 else 0 if d < 0 else 1

        for t in range(a["on"], a["off"]):
            ex[state(t - 0.5)] += 1
        for t, w in a["tk"]:
            tr[state(t - 0.5)] += 1
        pl = next((k for k, _ in a["pl"].most_common() if k), None)
        rows.append(
            dict(
                src="sb",
                m=m["match_id"],
                w=m["match_week"],
                date=m["match_date"],
                p=p,
                n=a["n"],
                nick=nick.get(p),
                team=club[a["team"]],
                opp=club[opp],
                home=int(a["team"] == home),
                place=pl,
                start=a["start"],
                on=a["on"],
                min=mn,
                poss=poss[a["team"]] / tot,
                tried=a["c"]["tried"],
                won=a["c"]["won"],
                over=a["c"]["over"],
                tackw=a["c"]["tackw"],
                ex=ex,
                tr=tr,
                late=sum(1 for t, _ in a["tk"] if t >= 60),
                gd=(m["home_score"] - m["away_score"]) * (1 if a["team"] == home else -1),
                **{k: a["c"][k] for k in STY},
                rec=a["c"]["rec"],
                fld=a["c"]["fld"],
            )
        )
print("statsbomb rows", len(rows))
TN = {
    x["wyId"]: x["name"].encode().decode("unicode_escape") if "\\u" in x["name"] else x["name"]
    for x in json.load(open(R + "wyscout-1718/teams.json"))
}
W = json.load(open(R + "wyscout-1718/matches_England.json"))
P = {p["wyId"]: p for p in json.load(open(R + "wyscout-1718/players.json"))}
E = collections.defaultdict(list)
for e in json.load(open(R + "wyscout-1718/events_England.json")):
    E[e["matchId"]].append(e)
for m in W:
    ids = list(map(int, m["teamsData"]))
    info = {}
    for t in ids:
        d = m["teamsData"][str(t)]
        f = d["formation"]
        for q in f["lineup"]:
            info[q["playerId"]] = dict(team=t, on=0, off=90, start=1, red=int(q["redCards"]))
        for s in f["substitutions"] if isinstance(f["substitutions"], list) else []:
            mi = min(90, s["minute"])
            if s["playerOut"] in info:
                info[s["playerOut"]]["off"] = mi
            info[s["playerIn"]] = dict(team=t, on=mi, off=90, start=0, red=0)
        for q in f["lineup"] + f["bench"]:
            if int(q["redCards"]) > 0 and q["playerId"] in info:
                info[q["playerId"]]["off"] = min(info[q["playerId"]]["off"], int(q["redCards"]))
    C = collections.defaultdict(collections.Counter)
    poss = collections.Counter()
    xs = collections.defaultdict(list)
    tk = collections.defaultdict(list)
    goals = []
    ev = sorted(E[m["wyId"]], key=lambda e: ({"1H": 0, "2H": 1}.get(e["matchPeriod"], 2), e["eventSec"]))
    for e in ev:
        g = {t["id"] for t in e["tags"]}
        p = e["playerId"]
        mi = e["eventSec"] / 60 + (45 if e["matchPeriod"] == "2H" else 0)
        if e["eventName"] == "Pass":
            poss[e["teamId"]] += 1
        if 101 in g and e["eventName"] in ("Shot", "Free Kick"):
            goals.append((mi, e["teamId"]))
        if 102 in g:
            goals.append((mi, [t for t in ids if t != e["teamId"]][0]))
        c = C[p]
        if e["positions"]:
            xs[p].append((e["positions"][0]["x"], e["positions"][0]["y"]))
        if e["subEventName"] == "Ground attacking duel":
            c["ga"] += 1
            if g & {503, 504}:
                c["tried"] += 1
                c["won"] += 703 in g
                c["neu"] += 702 in g
                tk[p].append((mi, int(703 in g)))
        elif e["subEventName"] == "Ground defending duel":
            if g & {503, 504} and 703 in g:
                c["dw"] += 1
        if e["subEventName"] == "Cross":
            c["cross"] += 1
        if e["subEventName"] == "Launch":
            c["launch"] += 1
        if e["subEventName"] == "Hand pass":
            c["throws"] += 1
        if 901 in g:
            c["through"] += 1
        if e["subEventName"] == "Air duel":
            c["aer"] += 1
            c["aerw"] += 703 in g
        if e["eventName"] == "Goalkeeper leaving line":
            c["sweep"] += 1
    tot = sum(poss.values())
    for p, a in info.items():
        mn = a["off"] - a["on"]
        if mn <= 0 or p not in P:
            continue
        opp = [t for t in ids if t != a["team"]][0]

        def state(t):
            d = sum(1 if g[1] == a["team"] else -1 for g in goals if g[0] <= t)
            return 2 if d > 0 else 0 if d < 0 else 1

        ex = [0, 0, 0]
        tr = [0, 0, 0]
        for t in range(a["on"], a["off"]):
            ex[state(t + 0.5)] += 1
        for t, _ in tk[p]:
            tr[state(t)] += 1
        rows.append(
            dict(
                src="wy",
                m=m["wyId"],
                w=m["gameweek"],
                date=m["dateutc"][:10],
                p=p,
                n=(P[p]["firstName"] + " " + P[p]["lastName"]).encode().decode("unicode_escape")
                if "\\u" in P[p]["firstName"] + P[p]["lastName"]
                else P[p]["firstName"] + " " + P[p]["lastName"],
                nick=None,
                team=TN[a["team"]],
                opp=TN[opp],
                home=int(m["teamsData"][str(a["team"])]["side"] == "home"),
                place=None,
                role=P[p]["role"]["name"],
                ys=round(sum(abs(y - 50) for _, y in xs[p]) / max(1, len(xs[p])), 1),
                xm=round(sum(x for x, _ in xs[p]) / max(1, len(xs[p])), 1),
                start=a["start"],
                on=a["on"],
                min=mn,
                poss=poss[a["team"]] / tot,
                tried=C[p]["tried"],
                won=C[p]["won"],
                neu=C[p]["neu"],
                ga=C[p]["ga"],
                tackw=C[p]["dw"],
                ex=ex,
                tr=tr,
                gd=0,
                cross=C[p]["cross"],
                through=C[p]["through"],
                aer=C[p]["aer"],
                aerw=C[p]["aerw"],
                launch=C[p]["launch"],
                throws=C[p]["throws"],
                sweep=C[p]["sweep"],
            )
        )
print("all rows", len(rows))
json.dump(rows, open(OUT, "w"))
