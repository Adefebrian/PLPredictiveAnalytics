import json, math, collections

L = {
    v: json.load(open("data/ledger/" + f)) for v, f in (("v2", "2026-12-25.json"), ("v3", "2026-12-26-engine-v3.json"))
}
B = {m["id"]: m for m in L["v2"]["matches"]}
for c in ("Premier League", "Championship"):
    M = [m for m in L["v3"]["matches"] if m["counts"] and m["competition"] == c]
    d = [max(abs(a - b) for a, b in zip(m["p"], B[m["id"]]["p"])) for m in M]
    ds = sorted(d)
    kl = [sum(a * math.log(a / b) for a, b in zip(m["p"], B[m["id"]]["p"])) for m in M]
    v = [sum(a * math.log(a / b) ** 2 for a, b in zip(m["p"], B[m["id"]]["p"])) for m in M]
    e = sum(kl) / len(kl)
    s = math.sqrt(sum(v) / len(v))
    print(
        c,
        len(M),
        "largest move of win, draw or loss: median %.4f max %.4f" % (ds[len(ds) // 2], ds[-1]),
        "if v3 is right it gains %.6f a match; matches for 80%% power at p 0.05: %d" % (e, (2.8 * s / e) ** 2),
    )
P = {v: {c["slug"]: c for c in json.load(open("data/forecast/%s/season.json" % v))["clubs"]} for v in ("v2", "v3")}
q = sorted(
    (
        (
            abs(P["v3"][c]["events"][e]["p"] - P["v2"][c]["events"][e]["p"]),
            c,
            e,
            P["v2"][c]["events"][e]["p"],
            P["v3"][c]["events"][e]["p"],
        )
        for c in P["v3"]
        for e in P["v3"][c]["events"]
    ),
    reverse=True,
)
print(q[:5])
print("mean move", sum(x[0] for x in q) / len(q))
T = json.load(open("data/forecast/v3/timelines.json"))
for t in T:
    for s in ("home", "away"):
        g = [m for m in t["lineups"][s] if m["position"] == "Goalkeeper"]
        e = max(m["off"] for m in g)
        if e < 90:
            print(
                "no keeper after",
                e,
                t["fixture_id"],
                s,
                g[0]["player"],
                "changes made",
                len(t["subs"][s]),
                [(x["t"], x["off"]) for x in t["subs"][s]],
                [(x["type"], x["player"], x.get("card")) for x in t["events"] if x["type"] == "red" and x["side"] == s],
            )
# drawn first shot and expected count
R = json.load(open("data/forecast/v3/reports.json"))
bad = []
for r in R:
    for s in ("home", "away"):
        for p in r[s]["players"]:
            if p.get("starts", 0) > p.get("plays", 1) + 1e-9:
                bad.append("starts>plays")
            if p.get("score_twice", 0) > p["score"]:
                bad.append("twice>once")
            if abs(p.get("second_yellow", 0) + p.get("straight_red", 0) - p["red_card"]) > 1e-4:
                bad.append("red parts")
            if p.get("comes_on", 0) + p.get("starts", 0) > p.get("plays", 1) + 2e-3:
                bad.append("comes on + starts > plays")
            sb = p.get("scores_by")
            if sb and max(sb.values()) > p["score"] + 1e-6:
                bad.append("one way above any way")
            if p.get("position") == "Goalkeeper" and p["score"] > 0.005:
                bad.append("keeper scores")
            if p.get("shots") and p["score"] > 0 and p["shots"]["mean"] * p.get("plays", 1) < p["score"] * 0.98:
                bad.append("fewer shots than goals")
print(collections.Counter(bad))
