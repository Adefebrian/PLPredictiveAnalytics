"""Measures how real sides use their substitutes: how many, when, why, for whom, and how the score changes it.

Reads the Transfermarkt open dataset (CC0) already in data/raw. Premier League only, seasons with five
substitutes (2022/23 on). Writes data/substitutions.json: measurements, no copied rows.
"""

import csv, json, sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data/raw/transfermarkt"
csv.field_size_limit(10**7)
games = {
    g["game_id"]: g
    for g in csv.DictReader(open(RAW / "games.csv"))
    if g["competition_id"] == "GB1" and g["season"] >= "2022"
}
role = {p["player_id"]: p["position"] for p in csv.DictReader(open(RAW / "players.csv"))}
SHORT = {"Goalkeeper": "Goalkeeper", "Defender": "Defender", "Midfield": "Midfielder", "Attack": "Forward"}
subs, goals, why = defaultdict(list), defaultdict(list), Counter()
for e in csv.DictReader(open(RAW / "game_events.csv")):
    if e["game_id"] not in games:
        continue
    m = int(e["minute"] or 0)
    if e["type"] == "Substitutions":
        subs[e["game_id"], e["club_id"]].append((m, e["player_id"], e["player_in_id"], e["description"]))
        why[e["description"].split(",")[-1].strip()] += 1
    elif e["type"] == "Goals":
        goals[e["game_id"]].append((m, e["club_id"]))
sides = [
    (g["game_id"], c)
    for g in games.values()
    for c in (g["home_club_id"], g["away_club_id"])
    if (g["game_id"], c) in subs or any(k[0] == g["game_id"] for k in subs)
]
n, when, first, swap, state = Counter(), Counter(), 0, Counter(), defaultdict(lambda: [0, 0])
half = Counter()
hurt = 0
windows = Counter()
for key in sides:
    L = sorted(subs[key])
    n[len(L)] += 1
    windows[len({m for m, *_ in L if m != 46})] += 1
    first += any(m <= 45 for m, *_ in L)
    for m, out, into, text in L:
        when[min(17, max(0, (m - 1) // 5))] += 1
        hurt += "njur" in text
        a, b = SHORT.get(role.get(out, "")), SHORT.get(role.get(into, ""))
        swap[a, b] += bool(a and b)
    for b in range(9, 18):  # 45 on: how many changes in five minutes, by the score at the start of them
        t = b * 5
        own = sum(1 for m, c in goals[key[0]] if m <= t and c == key[1])
        other = sum(1 for m, c in goals[key[0]] if m <= t and c != key[1])
        s = "behind" if own < other else "ahead" if own > other else "level"
        state[s, b][0] += 1
        state[s, b][1] += sum(1 for m, *_ in L if t < m <= t + 5)
total = sum(when.values())
out = {
    "source": "Transfermarkt open dataset (CC0), Premier League 2022/23 on",
    "sides": len(sides),
    "per_side": {str(k): round(v / len(sides), 4) for k, v in sorted(n.items())},
    "mean": round(total / len(sides), 3),
    "when": [round(when[b] / total, 4) for b in range(18)],
    "first_half_side": round(first / len(sides), 4),
    "injury_share": round(hurt / total, 4),
    "windows": {str(k): round(v / len(sides), 4) for k, v in sorted(windows.items())},
    "swap": {
        a: {b: round(swap[a, b] / max(1, sum(swap[a, x] for x in SHORT.values())), 3) for b in SHORT.values()}
        for a in SHORT.values()
    },
    "rate_by_score": {
        s: [round(state[s, b][1] / max(1, state[s, b][0]), 4) for b in range(9, 18)]
        for s in ("behind", "level", "ahead")
    },
    "reasons": dict(why.most_common(6)),
}
(ROOT / "data/substitutions.json").write_text(json.dumps(out, indent=1))
print(json.dumps(out, indent=0)[:2600])
