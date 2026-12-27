import json, math, collections, datetime, random

P = "data/"
L = json.load(open(P + "ledger/2026-12-26-engine-v3.json"))
L2 = json.load(open(P + "ledger/2026-12-25.json"))
F = {f["id"]: f for f in json.load(open(P + "forecast/v3/fixtures.json"))}
S = {c["slug"]: c for c in json.load(open(P + "forecast/v3/season.json"))["clubs"]}
g = gg = gx = 0
for m in L["matches"]:
    f = F[m["id"]]["forecast"]
    g = max(g, *[abs(a - b) for a, b in zip(m["p"], (f["home"], f["draw"], f["away"]))])
    gg = max(gg, max(abs(m["grid"][i][j] - f["grid"][i][j]) for i in range(8) for j in range(8)))
    gx = max(gx, *[abs(m["expected_goals"][k] - f["expected_goals"][k]) for k in ("home", "away")])
print("ledger v export: p", g, "grid", gg, "xg", gx)
c = 0
ce = 0
for q in L["clubs"]:
    s = S[q["club"]]
    ce = max(ce, max(abs(q["events"][e]["p"] - s["events"][e]["p"]) for e in q["events"]))
    c = max(c, abs(q["points"]["mean"] - s["points"]["mean"]))
print("club events", ce, "points", c)
print(
    "hash lines",
    len(L["model_hashes"]),
    set(L["model_hashes"]) == set(open(P + "processed/goal-model-v3.sha256").read().split("\n")) - {""},
)
sch = [f for f in F.values() if f["status"] != "played"]
print("scheduled", len(sch), "in ledger", len(L["matches"]), {m["id"] for m in L["matches"]} == {f["id"] for f in sch})
cnt = sorted([m for m in L["matches"] if m["counts"]], key=lambda m: (m["kickoff_utc"], m["id"]))
print("not counting", [(m["home"], m["away"], m["kickoff_utc"]) for m in L["matches"] if not m["counts"]])
print(
    "written",
    L["written_at"],
    "first counted",
    [(m["home"], m["away"], m["kickoff_utc"]) for m in cnt[:3]],
    "last",
    cnt[-1]["kickoff_utc"],
)
print("ids same in v2 ledger", {m["id"] for m in L2["matches"] if m["counts"]} == {m["id"] for m in cnt})
print("hours of kickoff", collections.Counter(m["kickoff_utc"][11:16] for m in cnt).most_common(8))
day = lambda s: (datetime.date.fromisoformat(s[:10]) - datetime.date(1970, 1, 1)).days


def tcdf2(t, df):  # two-sided p of t by numeric integration
    f = lambda x: (
        math.gamma((df + 1) / 2) / math.sqrt(df * math.pi) / math.gamma(df / 2) * (1 + x * x / df) ** (-(df + 1) / 2)
    )
    n = 20000
    h = t / n
    s = f(0) + f(t) + sum((4 if i % 2 else 2) * f(i * h) for i in range(1, n))
    return 1 - 2 * s * h / 3


for n in (200, 400, 508):
    A = cnt[:n]
    G = collections.Counter((day(m["kickoff_utc"]) // 7, m["competition"]) for m in A)
    G2 = collections.Counter(
        (datetime.date.fromisoformat(m["kickoff_utc"][:10]).isocalendar()[:2], m["competition"]) for m in A
    )
    k = len(G)
    sizes = sorted(G.values(), reverse=True)
    eff = n * n / sum(x * x for x in sizes)
    z = 3.1427
    print(
        n,
        "last",
        A[-1]["kickoff_utc"],
        "PL",
        sum(m["competition"] == "Premier League" for m in A),
        "groups",
        k,
        "(Mon-Sun weeks",
        len(G2),
        ") sizes",
        sizes[:6],
        "effective",
        round(eff, 1),
        "true two-sided p of the bar by t(k-1)",
        round(tcdf2(z, k - 1), 5),
    )
json.dump([m["id"] for m in cnt], open("audit/v3/order.json", "w"))
print(
    "pull",
    [
        (
            c["competition"],
            round(c["level"]["mean"], 4),
            round(c["level"]["var"], 6),
            {k: round(v, 3) for k, v in c["pull"].items()},
        )
        for c in L["challengers"]["parameters"]
    ],
)
# what the challengers say, and power if a challenger were exactly right
import statistics as st


def cells(q):
    return [(h, a, q["grid"][h][a]) for h in range(8) for a in range(8)]


def over(q):
    return sum(x for h, a, x in cells(q) if h + a > 2)


def eg(q):
    x = q["expected_goals"]
    return sum(x) if isinstance(x, list) else x["home"] + x["away"]


for comp in ("Premier League", "Championship"):
    A = [m for m in cnt if m["competition"] == comp]
    print(
        comp,
        len(A),
        "goals a match v2 %.3f v3 %.3f level %.3f pull %.3f"
        % tuple(
            st.mean(map(eg, x))
            for x in (
                [m for m in L2["matches"] if m["counts"] and m["competition"] == comp],
                A,
                [m["challengers"]["level"] for m in A],
                [m["challengers"]["level_and_pull"] for m in A],
            )
        ),
        "over2.5 v2 %.4f v3 %.4f level %.4f pull %.4f"
        % tuple(
            st.mean(map(over, x))
            for x in (
                [m for m in L2["matches"] if m["counts"] and m["competition"] == comp],
                A,
                [m["challengers"]["level"] for m in A],
                [m["challengers"]["level_and_pull"] for m in A],
            )
        ),
    )


def moments(n, name, truth):
    # expected change and variance of loss change (challenger less v3) when `truth` is right; independent matches
    e = [0, 0]
    v = [0, 0]
    for m in cnt[:n]:
        q = m["challengers"][name]
        t = {"v3": m, "level": m["challengers"]["level"], "level_and_pull": m["challengers"]["level_and_pull"]}[truth]
        T = cells(t)
        Z = sum(x for *_, x in T)
        o1, o0, ot = over(q), over(m), over(t) / Z
        d1, d0 = -math.log(o1 / o0), -math.log((1 - o1) / (1 - o0))
        mu = ot * d1 + (1 - ot) * d0
        e[0] += mu
        v[0] += ot * d1 * d1 + (1 - ot) * d0 * d0 - mu * mu
        ds = [(x / Z, -math.log(q["grid"][h][a] / m["grid"][h][a])) for h, a, x in T]
        mu = sum(p * d for p, d in ds)
        e[1] += mu
        v[1] += sum(p * d * d for p, d in ds) - mu * mu
    return [(e[k] / n, math.sqrt(v[k]) / n) for k in (0, 1)]


ph = lambda z: 0.5 * (1 + math.erf(z / math.sqrt(2)))
for truth in ("v3", "level", "level_and_pull"):
    for name in ("level", "level_and_pull"):
        for n in (200, 400, 508):
            (a, s), (b, t) = moments(n, name, truth)
            print(
                "truth",
                truth,
                "| challenger",
                name,
                n,
                "over2.5 %+.5f se %.5f chance to pass alone %.4f" % (a, s, ph(-3.1427 - a / s)),
                "| exact %+.5f se %.5f chance %.4f" % (b, t, ph(-3.1427 - b / t)),
            )
