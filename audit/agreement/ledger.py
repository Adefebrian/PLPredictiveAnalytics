"""The ledger against a published folder, how far match chances moved from an older folder, and headed misses from free-kick crosses.
Run: python3 -I audit/agreement/ledger.py <ledger.json> <folder> <older folder>"""

import json, sys

L, new, old = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
fx = lambda d: {f["id"]: f for f in json.load(open(d + "/fixtures.json")) if f.get("forecast")}
N, O = fx(new), fx(old)


def p(f):
    q = f["forecast"]
    r = q.get("result", q)
    return [r[k]["p"] if isinstance(r[k], dict) else r[k] for k in ("home", "draw", "away")]


by = {(f["home"], f["away"], f["competition"]): f for f in N.values()}
gap, seen = 0, 0
for m in L["matches"]:
    f = next((g for (h, a, _), g in by.items() if h == m["home"] and a == m["away"]), None)
    if f:
        seen += 1
        gap = max(gap, max(abs(x - y) for x, y in zip(m["p"], p(f))))
print(
    f"ledger: {len(L['matches'])} matches, {seen} found, {sum(m['counts'] for m in L['matches'])} count, largest gap {gap:.7f}"
)
d = sorted(
    ((max(abs(x - y) for x, y in zip(p(N[k]), p(O[k]))), N[k]["home"], N[k]["away"]) for k in N if k in O), reverse=True
)
print(
    f"moved from the older folder: median {d[len(d) // 2][0]:.4f}, largest {d[0][0]:.4f} {d[0][1]} v {d[0][2]}; favourite changed in {sum(p(N[k]).index(max(p(N[k]))) != p(O[k]).index(max(p(O[k]))) for k in N if k in O)} matches"
)
for folder in (old, new):
    n = h = 0
    for t in json.load(open(folder + "/timelines.json")):
        for e in t["events"]:
            if e["type"] in ("shot", "save") and e.get("origin") == "free kick cross" and e.get("contact"):
                n += 1
                h += "head" in e["contact"]
    print(
        folder,
        f"headed share of misses from free-kick crosses: {h}/{n}"
        + (f" = {h / n:.3f}, luck +-{1.96 * (h / n * (1 - h / n) / n) ** 0.5:.3f}" if n else ""),
        "| real 0.446",
    )
