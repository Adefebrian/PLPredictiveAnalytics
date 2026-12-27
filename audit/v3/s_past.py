# v3 against v2 on exact score and over 2.5, and v3's own calibration; my own grid
import csv, math, collections

LF = [math.lgamma(k + 1) for k in range(11)]


def pmf(l, w):
    t = math.log(l)
    for _ in range(60):
        q = [math.exp(k * t - w * LF[k]) for k in range(11)]
        s = sum(q)
        q = [x / s for x in q]
        if w == 1:
            break
        m = sum(k * x for k, x in enumerate(q))
        v = sum((k - m) ** 2 * x for k, x in enumerate(q))
        d = (l - m) / v
        t += d
        if abs(d) < 1e-12:
            break
    return q


def grid(a, b, rho, w):
    rho = min(max(rho, -0.95 / max(a, b)), 0.95 / max(a * b, 1))
    h, g = pmf(a, w), pmf(b, w)
    M = [[x * y for y in g] for x in h]
    M[0][0] *= 1 - a * b * rho
    M[0][1] *= 1 + a * rho
    M[1][0] *= 1 + b * rho
    M[1][1] *= 1 - rho
    s = sum(map(sum, M))
    return [[x / s for x in r] for r in M]


B = {(r["date"], r["home"], r["away"]): r for r in csv.DictReader(open("audit/results/dumps/base.csv"))}
X = []
mx = 0
for r in csv.DictReader(open("data/processed/round-four/rates.csv")):
    if r["country"] != "England":
        continue
    b = B[(r["date"], r["home"], r["away"])]
    if b["outer"] != "1":
        continue
    a3 = grid(float(r["home_rate"]), float(r["away_rate"]), float(r["rho"]), float(r["width"]))
    a2 = grid(math.exp(float(b["v2h"])), math.exp(float(b["v2a"])), float(b["rho"]), float(b["width"]))
    h, g = min(int(r["home_goals"]), 10), min(int(r["away_goals"]), 10)
    f = lambda M: (
        sum(M[i][j] for i in range(11) for j in range(11) if i > j),
        sum(M[i][i] for i in range(11)),
        sum(M[i][j] for i in range(11) for j in range(11) if i + j > 2),
        sum(M[i][j] for i in range(1, 11) for j in range(1, 11)),
    )
    p3, p2 = f(a3), f(a2)
    mx = max(mx, abs(p3[0] - float(r["p_home"])), abs(p3[2] - float(r["p_over_2_5"])))
    X.append((r["division"], r["division"] + r["week_group"], h, g, a3[h][g], a2[h][g], p3, p2, int(r["season"])))
print("my grid against the file, largest gap", mx, "n", len(X))


def cl(rows):
    d = collections.defaultdict(lambda: [0, 0])
    for k, x in rows:
        d[k][0] += x
        d[k][1] += 1
    n = sum(c for _, c in d.values())
    m = sum(a for a, _ in d.values()) / n
    k = len(d)
    s = math.sqrt(sum((a - m * c) ** 2 for a, c in d.values()) * k / (k - 1)) / n
    return "%+.5f [%+.5f, %+.5f]" % (m, m - 1.96 * s, m + 1.96 * s)


def fit(P, Y, g):
    x = [math.log(p / (1 - p)) for p in P]
    a, b = 0.0, 1.0
    for _ in range(40):
        g0 = g1 = h0 = h1 = h2 = 0
        for u, y in zip(x, Y):
            m = 1 / (1 + math.exp(-a - b * u))
            w = m * (1 - m)
            d = y - m
            g0 += d
            g1 += d * u
            h0 += w
            h1 += w * u
            h2 += w * u * u
        D = h0 * h2 - h1 * h1
        da = (h2 * g0 - h1 * g1) / D
        db = (h0 * g1 - h1 * g0) / D
        a += da
        b += db
        if abs(da) + abs(db) < 1e-9:
            break
    S = collections.defaultdict(lambda: [0, 0])
    for u, y, k in zip(x, Y, g):
        d = y - 1 / (1 + math.exp(-a - b * u))
        S[k][0] += d
        S[k][1] += d * u
    return b, 1.96 * math.sqrt(sum(((h0 * s[1] - h1 * s[0]) / D) ** 2 for s in S.values()))


bl = lambda p, y: -math.log(p if y else 1 - p)
for c in sorted({x[0] for x in X}):
    Z = [x for x in X if x[0] == c]
    o = lambda x: x[2] + x[3] > 2
    print(
        c,
        len(Z),
        "v3 less v2: exact",
        cl([(x[1], math.log(x[5] / x[4])) for x in Z]),
        "over 2.5",
        cl([(x[1], bl(x[6][2], o(x)) - bl(x[7][2], o(x))) for x in Z]),
    )
    for n, i, y in (
        ("home", 0, lambda x: x[2] > x[3]),
        ("draw", 1, lambda x: x[2] == x[3]),
        ("over 2.5", 2, o),
        ("both score", 3, lambda x: x[2] > 0 and x[3] > 0),
    ):
        print(
            "   %-10s" % n,
            *[
                "%s slope %.2f +-%.2f" % ((v,) + fit([x[j][i] for x in Z], [y(x) for x in Z], [x[1] for x in Z]))
                for v, j in (("v3", 6), ("v2", 7))
            ],
        )
