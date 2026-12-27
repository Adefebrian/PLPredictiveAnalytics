# chance that a challenger passes if the Championship really scores 0.239 and the Premier League 0.099 goals a match more than v3 says; joint test, drawn 20,000 times per look on independent matches
import json, math, random

L = json.load(open("data/ledger/2026-12-26-engine-v3.json"))
cnt = sorted([m for m in L["matches"] if m["counts"]], key=lambda m: (m["kickoff_utc"], m["id"]))
ov = lambda q: sum(q["grid"][h][a] for h in range(8) for a in range(8) if h + a > 2)


def tilt(m, add):
    lo, hi = -1, 1
    base = [(h, a, m["grid"][h][a]) for h in range(8) for a in range(8)]
    Z = sum(x for *_, x in base)
    mu = sum((h + a) * x for h, a, x in base) / Z
    for _ in range(40):
        t = (lo + hi) / 2
        w = [x * math.exp(t * (h + a)) for h, a, x in base]
        z = sum(w)
        g = sum((h + a) * x for (h, a, _), x in zip(base, w)) / z
        if g < mu + add:
            lo = t
        else:
            hi = t
    return [x / z for x in w]


def prep(truth):
    out = []
    for m in cnt:
        if truth == "season":
            w = tilt(m, 0.239 if m["competition"] == "Championship" else 0.099)
        else:
            w = [(m if truth == "v3" else m["challengers"][truth])["grid"][h][a] for h in range(8) for a in range(8)]
            z = sum(w)
            w = [x / z for x in w]
        r = []
        for n in ("level", "level_and_pull"):
            q = m["challengers"][n]
            o1, o0 = ov(q), ov(m)
            r.append(
                [
                    (
                        -math.log(o1 / o0) if h + a > 2 else -math.log((1 - o1) / (1 - o0)),
                        -math.log(q["grid"][h][a] / m["grid"][h][a]),
                    )
                    for h in range(8)
                    for a in range(8)
                ]
            )
        out.append((w, r))
    return out


R = random.Random(7)
grp = lambda m: (
    m["competition"],
    (__import__("datetime").date.fromisoformat(m["kickoff_utc"][:10]) - __import__("datetime").date(1970, 1, 1)).days
    // 7,
)
G = [grp(m) for m in cnt]


def se(x, n):
    d = {}
    for v, g in zip(x[:n], G):
        e = d.setdefault(g, [0, 0])
        e[0] += v
        e[1] += 1
    N = n
    mu = sum(x[:n]) / n
    k = len(d)
    return mu, math.sqrt(sum((a - mu * c) ** 2 for a, c in d.values()) * k / (k - 1)) / n


for truth, B in (("v3", 4000), ("level", 4000), ("level_and_pull", 4000), ("season", 4000)):
    P = prep(truth)
    ps = 0
    any_ = 0
    one = 0
    dr = [R.choices(range(64), weights=w, k=B) for w, _ in P]
    for b in range(B):
        ok = False
        o1 = False
        for c in (0, 1):
            X = [P[i][1][c][dr[i][b]] for i in range(len(P))]
            for n in (200, 400, 508):
                t = [se([x[k] for x in X], n) for k in (0, 1)]
                z = [a / s for a, s in t]
                if all(q < -3.1427 for q in z):
                    ok = True
                if any(q < -3.1427 for q in z):
                    o1 = True
        any_ += ok
        one += o1
    print(
        truth,
        "some challenger passes (over 2.5 and exact, win-draw-loss guard left out): %.4f +-%.4f; one of the two measures alone %.4f"
        % (any_ / B, 1.96 * math.sqrt(max(any_, 1) / B / B), one / B),
        flush=True,
    )
