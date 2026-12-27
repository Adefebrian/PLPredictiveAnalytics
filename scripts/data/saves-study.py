"""
Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.

How real keepers save shots: with which part of the body, on their feet or off them, and whether the ball is held.
StatsBomb open data, Premier League 2015/16. One row per saved shot: height, how far to his side, seconds in the air.

  python3 -I scripts/data/saves-study.py      writes data/processed/saves.json (about 20 seconds)
"""

import json, gzip, os, collections

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../..")
R = os.path.join(ROOT, "data/raw/statsbomb/")
rows = []
seen = collections.Counter()
for m in json.load(open(R + "matches-27.json")):
    ev = json.load(gzip.open(R + "events/%d.json.gz" % m["match_id"]))
    by = {e["id"]: e for e in ev}
    for e in ev:
        g = e.get("goalkeeper")
        if not g:
            continue
        kind = g.get("type", {}).get("name")
        seen[kind] += 1
        if kind not in (
            "Shot Saved",
            "Penalty Saved",
            "Shot Saved Off Target",
            "Shot Saved to Post",
            "Shot Saved To Post",
            "Saved to Post",
        ):
            continue
        shot = next((by[i] for i in e.get("related_events", []) if i in by and "shot" in by[i]), None)
        if not shot:
            continue
        s = shot["shot"]
        end = s["end_location"]
        keeper = next(
            (
                q["location"]
                for q in s.get("freeze_frame", [])
                if not q["teammate"] and q["position"]["name"] == "Goalkeeper"
            ),
            None,
        )
        if len(end) < 3 or not keeper:
            continue
        yard = 0.9144
        a = shot["location"]
        run = end[0] - a[0]
        # Where the ball crosses his line, seen from where he stood when it was struck.
        at = a[1] + (end[1] - a[1]) * ((keeper[0] - a[0]) / run) if run > 0.5 and keeper[0] > a[0] else end[1]
        rows.append(
            dict(
                h=round(end[2] * yard, 2),
                off=round(abs(at - keeper[1]) * yard, 2),
                wide=round(abs(end[1] - keeper[1]) * yard, 2),
                s=round(shot.get("duration", 0), 2),
                far=round(((120 - a[0]) ** 2 + (40 - a[1]) ** 2) ** 0.5 * yard, 1),
                part=(g.get("body_part") or {}).get("name"),
                tech=(g.get("technique") or {}).get("name"),
                out=(g.get("outcome") or {}).get("name"),
                kind=kind,
                pen=s["type"]["name"] == "Penalty",
            )
        )
json.dump(rows, open(os.path.join(ROOT, "data/processed/saves.json"), "w"))
print(len(rows), "saves;", dict(seen.most_common(12)))
for k in ("part", "tech", "out"):
    print(k, dict(collections.Counter(r[k] for r in rows).most_common(12)))


def table(rows, name, key, cuts, get):
    print("\n" + name)
    parts = ["Both Hands", "one hand", "foot", "Chest", "other"]
    print(" " * 14, "n".rjust(5), *[p.rjust(11) for p in parts], "diving".rjust(8), "held".rjust(6))
    for lo, hi in cuts:
        q = [r for r in rows if lo <= get(r) < hi]
        n = len(q) or 1
        c = collections.Counter(
            "one hand"
            if r["part"] in ("Left Hand", "Right Hand")
            else "foot"
            if r["part"] in ("Left Foot", "Right Foot")
            else r["part"]
            if r["part"] in ("Both Hands", "Chest")
            else "other"
            for r in q
        )
        print(
            f"{lo:5}-{hi:<7}",
            str(len(q)).rjust(5),
            *[f"{100 * c[p] / n:.0f}%".rjust(11) for p in parts],
            f"{100 * sum(r['tech'] == 'Diving' for r in q) / n:.0f}%".rjust(8),
            f"{100 * sum(r['out'] in ('Success', 'In Play Safe', 'Claim', 'Collected Twice') for r in q) / n:.0f}%".rjust(
                6
            ),
        )


table(
    rows,
    "height of the ball, m",
    "h",
    [(0, 0.25), (0.25, 0.5), (0.5, 0.9), (0.9, 1.4), (1.4, 1.9), (1.9, 3)],
    lambda r: r["h"],
)
table(
    rows,
    "metres to his side",
    "wide",
    [(0, 0.3), (0.3, 0.7), (0.7, 1.2), (1.2, 1.8), (1.8, 2.5), (2.5, 5)],
    lambda r: r["wide"],
)
low = [r for r in rows if r["h"] < 0.5]
table(
    low,
    "low balls (under 0.5 m), seconds in the air",
    "s",
    [(0, 0.25), (0.25, 0.4), (0.4, 0.6), (0.6, 0.9), (0.9, 3)],
    lambda r: r["s"],
)
table(
    low,
    "low balls, metres to his side",
    "wide",
    [(0, 0.3), (0.3, 0.7), (0.7, 1.2), (1.2, 1.8), (1.8, 5)],
    lambda r: r["wide"],
)
