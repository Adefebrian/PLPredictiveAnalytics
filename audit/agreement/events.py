"""When goals, cards and changes happen and who is behind them: real English matches since 2022/23 (five changes allowed) against the simulated ones. python3 -I audit/agreement/events.py data/forecast/v2"""

import csv, json, sys, unicodedata
from collections import Counter, defaultdict

root = sys.argv[1]
raw = "data/raw/transfermarkt/"
pos = {p["player_id"]: p["position"] for p in csv.DictReader(open(raw + "players.csv", encoding="utf8"))}
G = {
    g["game_id"]: g
    for g in csv.DictReader(open(raw + "games.csv", encoding="utf8"))
    if g["competition_id"] == "GB1" and int(g["season"]) >= 2022
}
plain = lambda x: (
    "".join(c for c in unicodedata.normalize("NFKD", x or "") if not unicodedata.combining(c))
    .lower()
    .replace("-", " ")
    .strip()
)
seen_names = defaultdict(set)
for p in csv.DictReader(open(raw + "players.csv", encoding="utf8")):
    if int(p["last_season"] or 0) >= 2024 and p["position"]:
        seen_names[plain(p["name"])].add(p["position"])
known = {k: next(iter(v)) for k, v in seen_names.items() if len(v) == 1}
matched = Counter()


def place(m):
    """The same source for both columns: Transfermarkt's position by name; the forecast's own only where the name is not found once."""
    if not m:
        return None
    k = known.get(plain(m["player"]))
    matched["by name" if k else "own position"] += 1
    return k or m["position"]


start = defaultdict(set)
for r in csv.DictReader(open(raw + "game_lineups.csv", encoding="utf8")):
    if r["game_id"] in G and r["type"].startswith("starting"):
        start[r["game_id"]].add(r["player_id"])
q = lambda t: min(5, int(max(0, t - 0.001) // 15))
R = defaultdict(Counter)
S = defaultdict(Counter)
nr = len(G)
seen = set()
for e in csv.DictReader(open(raw + "game_events.csv", encoding="utf8")):
    if e["game_id"] not in G:
        continue
    m = float(e["minute"] or 0)
    d = (e["description"] or "").lower()
    if e["type"] == "Goals":
        R["goals by quarter hour"][q(m)] += 1
        if "own-goal" in d or "own goal" in d:
            R["how"]["own goal"] += 1
            continue
        R["how"]["penalty" if "penalty" in d else "other"] += 1
        R["scorer's position"][pos.get(e["player_id"])] += 1
        R["scorer"]["started" if e["player_id"] in start[e["game_id"]] else "came on"] += 1
        R["assist"]["yes" if e["player_assist_id"] else "no"] += 1
        if e["player_assist_id"]:
            R["assist by position"][pos.get(e["player_assist_id"])] += 1
    elif e["type"] == "Cards":
        k = "red" if "red" in d or "second yellow" in d else "yellow"
        R[k + " by quarter hour"][q(m)] += 1
        R[k + " by position"][pos.get(e["player_id"])] += 1
    elif e["type"] == "Substitutions":
        R["changes by quarter hour"][q(m)] += 1
T = json.load(open(f"{root}/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
comp = {f["id"]: f["competition"] for f in json.load(open(f"{root}/fixtures.json"))}
T = [t for t in T if comp[t["fixture_id"]] == "Premier League"]
for t in T:
    M = {(s, m["player"]): m for s in ("home", "away") for m in t["lineups"][s]}
    for e in t["events"]:
        if e["type"] == "goal":
            S["goals by quarter hour"][q(e["t"])] += 1
            if e.get("own_goal"):
                S["how"]["own goal"] += 1
                continue
            S["how"]["penalty" if e.get("origin") == "penalty" else "other"] += 1
            m = M.get((e["side"], e["player"]), {})
            S["scorer's position"][place(m)] += 1
            S["scorer"]["started" if m.get("on") == 0 else "came on"] += 1
            S["assist"]["yes" if e.get("assist") else "no"] += 1
            if e.get("assist"):
                S["assist by position"][place(M.get((e["side"], e["assist"])))] += 1
        elif e["type"] in ("yellow", "red"):
            S[e["type"] + " by quarter hour"][q(e["t"])] += 1
            S[e["type"] + " by position"][place(M.get((e["side"], e["player"])))] += 1
    for s in ("home", "away"):
        for c in t["subs"][s]:
            S["changes by quarter hour"][q(c["t"] + (0.5 if 44.99 <= c["t"] <= 45.01 else 0))] += 1
names = {0: "0-15", 1: "15-30", 2: "30-45+", 3: "45-60", 4: "60-75", 5: "75-90+"}
fix = {"Attack": "Forward", "Midfield": "Midfielder"}
for k in S:
    for D in (R, S):
        D[k] = (
            Counter({})
            if not D[k]
            else sum((Counter({fix.get(a, names.get(a, a)): n}) for a, n in D[k].items()), Counter())
        )
    a, b = sum(R[k].values()) or 1, sum(S[k].values()) or 1
    print(f"{k} ({a / nr:.2f} a match real, {b / len(T):.2f} simulated)")
    for v in sorted(set(R[k]) | set(S[k]), key=lambda x: str(x)):
        x, y = R[k][v] / a, S[k][v] / b
        se = (x * (1 - x) / a + y * (1 - y) / b) ** 0.5
        print(
            f"   {str(v):12s} {x:7.1%} {y:7.1%}  {y - x:+.1%}{'  <<' if abs(y - x) > 2.6 * se and abs(y - x) > 0.015 else ''}"
        )
print(nr, "real matches,", len(T), "simulated")

print("positions:", dict(matched))
