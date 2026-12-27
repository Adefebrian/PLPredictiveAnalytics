# are the chances in play of the drawn matches right for the drawn results: slope by logistic fit, clusters = match
import json, math, collections


def fit(X, Y, g):
    a, b = 0.0, 1.0
    for _ in range(40):
        g0 = g1 = h0 = h1 = h2 = 0
        for x, y in zip(X, Y):
            m = 1 / (1 + math.exp(-a - b * x))
            w = m * (1 - m)
            d = y - m
            g0 += d
            g1 += d * x
            h0 += w
            h1 += w * x
            h2 += w * x * x
        D = h0 * h2 - h1 * h1
        da = (h2 * g0 - h1 * g1) / D
        db = (h0 * g1 - h1 * g0) / D
        a += da
        b += db
        if abs(da) + abs(db) < 1e-9:
            break
    S = collections.defaultdict(lambda: [0, 0])
    for x, y, k in zip(X, Y, g):
        d = y - 1 / (1 + math.exp(-a - b * x))
        S[k][0] += d
        S[k][1] += d * x
    v = sum(((h0 * s[1] - h1 * s[0]) / D) ** 2 for s in S.values())
    return b, math.sqrt(v)


for v in ("v2", "v3"):
    T = json.load(open("data/forecast/%s/timelines.json" % v))
    for t0 in (0, 30, 60, 75, 80, 85, 88):
        X = []
        Y = []
        g = []
        gl = 0
        for i, t in enumerate(T):
            w = [q for q in t["win_probability"] if q["t"] == t0][0]
            s = t["score"]
            r = "home" if s["home"] > s["away"] else "draw" if s["home"] == s["away"] else "away"
            for k in ("home", "draw", "away"):
                p = min(max(w[k], 1e-9), 1 - 1e-9)
                X.append(math.log(p / (1 - p)))
                Y.append(k == r)
                g.append(i)
        b, se = fit(X, Y, g)
        print(
            v,
            t0,
            "slope %.3f [%.3f, %.3f]" % (b, b - 1.96 * se, b + 1.96 * se),
            "loss %.4f" % (-sum(math.log(1 / (1 + math.exp(-x))) for x, y in zip(X, Y) if y) / len(T)),
        )
