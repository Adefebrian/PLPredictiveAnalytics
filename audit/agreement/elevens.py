"""How many defenders, midfielders and forwards start, by back line of the formation: real matches against the simulated ones. python3 -I audit/agreement/elevens.py data/forecast/v2"""

import csv, json, sys, re, unicodedata
from collections import Counter, defaultdict

root = sys.argv[1]
back = lambda f: int(m.group(1)) if (m := re.match(r"\s*(\d)-", f or "")) else 0
raw = "data/raw/transfermarkt/"
coarse = {p["player_id"]: p["position"] for p in csv.DictReader(open(raw + "players.csv", encoding="utf8"))}
games = {
    g["game_id"]: g
    for g in csv.DictReader(open(raw + "games.csv", encoding="utf8"))
    if g["competition_id"] in ("GB1", "GB2") and int(g["season"]) >= 2019
}
men = defaultdict(list)
for r in csv.DictReader(open(raw + "game_lineups.csv", encoding="utf8")):
    if r["game_id"] in games and r["type"].startswith("starting"):
        men[(r["game_id"], r["club_id"])].append((r["player_id"], r["position"]))


def table(rows, name):
    n = Counter(b for b, _ in rows)
    print(
        f"{name}: {len(rows)} sides, back line "
        + ", ".join(f"{b}: {n[b] / len(rows):.1%}" for b in sorted(n) if n[b] > 5)
    )
    for b in (3, 4, 5):
        c = Counter(d for q, d in rows if q == b)
        t = sum(c.values()) or 1
        print(
            f"   back {b}: defenders named "
            + "  ".join(f"{d}: {c[d] / t:.1%}" for d in range(1, 8))
            + f"   mean {sum(d * v for d, v in c.items()) / t:.2f}"
        )


real = []
out = Counter()
hb = 0
cb_mid = 0
sides = 0
for (g, club), L in men.items():
    G = games[g]
    f = G["home_club_formation"] if club == G["home_club_id"] else G["away_club_formation"]
    pos = [coarse.get(p) for p, _ in L]
    if len(L) == 11 and back(f):
        real.append((back(f), pos.count("Defender")))
table(real, "real, English divisions on file since 2019/20")
T = json.load(open(f"{root}/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
F = {f["id"]: f for f in json.load(open(f"{root}/fixtures.json"))}
plain = lambda x: (
    "".join(c for c in unicodedata.normalize("NFKD", x or "") if not unicodedata.combining(c))
    .lower()
    .replace("-", " ")
    .strip()
)
names = defaultdict(set)
for p in csv.DictReader(open(raw + "players.csv", encoding="utf8")):
    if int(p["last_season"] or 0) >= 2024 and p["position"]:
        names[plain(p["name"])].add(p["position"])
known = {k: next(iter(v)) for k, v in names.items() if len(v) == 1}
same = []
sim = []
per = defaultdict(list)
for t in T:
    comp = F[t["fixture_id"]]["competition"]
    for s in ("home", "away"):
        L = [m for m in t["lineups"][s] if m["on"] == 0]
        d = sum(m["position"] == "Defender" for m in L)
        f = (t.get("formations") or {}).get(s) or max(
            F[t["fixture_id"]]["forecast"]["formations"][s], key=lambda x: x["p"]
        )["formation"]
        f = f if isinstance(f, str) else f[0]["formation"] if isinstance(f, list) else f.get("formation", "")
        k = [known.get(plain(m["player"])) for m in L]
        if len(L) == 11 and sum(x is not None for x in k) >= 10:
            same.append((back(f), sum((x or m["position"]) == "Defender" for x, m in zip(k, L))))
        if len(L) == 11:
            sim.append((back(f), d))
            per[comp].append((back(f), d))
table(sim, "simulated")
table(same, "simulated, sides with at least ten men found by name, Transfermarkt positions as in the real column")
[table(v, "   " + k) for k, v in per.items()]
