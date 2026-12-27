"""Do the chances shown minute by minute come true in the simulated matches, and do they start and end where they must? python3 -I audit/agreement/minutes.py data/forecast/v2"""

import json, sys, math
from collections import defaultdict

root = sys.argv[1]
T = json.load(open(f"{root}/timelines.json"))
T = T if isinstance(T, list) else list(T.values())[0]
F = {f["id"]: f["forecast"] for f in json.load(open(f"{root}/fixtures.json")) if f.get("forecast")}
res = lambda s: "home" if s["home"] > s["away"] else "away" if s["home"] < s["away"] else "draw"
K = ("home", "draw", "away")
start = max(abs(t["win_probability"][0][k] - F[t["fixture_id"]][k]) for t in T for k in K)
end = [t for t in T if t["win_probability"][-1][res(t["score"])] < 0.999]
total = max(abs(sum(w[k] for k in K) - 1) for t in T for w in t["win_probability"])
print(
    f"{len(T)} matches | first minute against the forecast: at most {start:.4f} apart | last minute not certain of the result: {len(end)} | sums off by at most {total:.5f}"
)


def fit(x, y):
    a = b = 0.0
    b = 1.0
    for _ in range(30):
        g = [0, 0]
        h = [[1e-9, 0], [0, 1e-9]]
        for u, v in zip(x, y):
            p = 1 / (1 + math.exp(-max(-30, min(30, a + b * u))))
            w = p * (1 - p)
            g[0] += v - p
            g[1] += (v - p) * u
            h[0][0] += w
            h[0][1] += w * u
            h[1][1] += w * u * u
        d = h[0][0] * h[1][1] - h[0][1] ** 2
        da = (h[1][1] * g[0] - h[0][1] * g[1]) / d
        db = (h[0][0] * g[1] - h[0][1] * g[0]) / d
        a += da
        b += db
        if abs(da) + abs(db) < 1e-9:
            break
    return b, (h[0][0] / d) ** 0.5


for m in (0, 15, 30, 45, 60, 75, 85):
    x, y, P = [], [], defaultdict(lambda: [0, 0.0, 0])
    for t in T:
        w = min(t["win_probability"], key=lambda q: abs(q["t"] - m))
        r = res(t["score"])
        for k in K:
            p = min(1 - 1e-6, max(1e-6, w[k]))
            x.append(math.log(p / (1 - p)))
            y.append(1.0 if k == r else 0.0)
            c = P[(k,)]
            c[0] += 1
            c[1] += p
            c[2] += k == r
    b, se = fit(x, y)
    print(
        f"minute {m:2d}: slope {b:.2f} [{b - 1.96 * se:.2f}, {b + 1.96 * se:.2f}] | "
        + " | ".join(f"{k[0]} said {c[1] / c[0]:.3f} happened {c[2] / c[0]:.3f}" for k, c in P.items())
    )
