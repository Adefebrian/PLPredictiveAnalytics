import pathlib

ROOT = str(pathlib.Path(__file__).resolve().parents[2]) + "/"
import json
from collections import Counter

T = json.load(open((ROOT + "data/forecast/published/timelines.json")))
T = T if isinstance(T, list) else T.get("timelines", T)
T = list(T.values()) if isinstance(T, dict) else T
rows = []
for m in T:
    runs = m.get("runs") or m.get("samples") or [m]
    for r in runs if isinstance(runs, list) else [m]:
        ev = r.get("events") if isinstance(r, dict) else None
        if ev:
            rows.append(ev)
print("timelines", len(rows), "keys", list(T[0])[:12])
n = len(rows)
for kind in ("corner", "shot", "goal", "free kick", "offside", "foul", "yellow card"):
    c = Counter(int(e["t"]) for ev in rows for e in ev if e["type"] == kind or (kind == "shot" and e["type"] == "goal"))
    print(
        f"{kind:12}",
        "per match by minute 0..9:",
        " ".join(f"{c[i] / n:.3f}" for i in range(10)),
        "| mean per minute 10..40",
        f"{sum(c[i] for i in range(10, 40)) / 30 / n:.3f}",
    )
f = Counter(ev[0]["type"] for ev in rows)
print("first event kind", f.most_common(8))
s = sorted(ev[0]["t"] for ev in rows)
print("first event time: 1%", s[n // 100], "10%", s[n // 10], "median", s[n // 2], "min", s[0])
print("corner before 0.25 min", sum(any(e["type"] == "corner" and e["t"] < 0.25 for e in ev) for ev in rows) / n)
