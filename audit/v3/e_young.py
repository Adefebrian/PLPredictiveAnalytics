import json, collections

for v in ("v2", "v3"):
    AW = json.load(open("data/forecast/%s/awards.json" % v))
    P = {(p["club"], p["player"]): p for p in json.load(open("data/forecast/%s/players.json" % v))}
    for a in AW:
        if a["kind"] != "voted" or "manager" in a["id"]:
            continue
        b = collections.Counter()
        n = collections.Counter()
        for c in a["candidates"]:
            m = (P.get((c["club"], c["name"])) or {}).get("minutes") or 0
            k = "0 minutes" if m == 0 else "under 200" if m < 200 else "under 700" if m < 700 else "700 or more"
            b[k] += c["p"]
            n[k] += 1
        print(
            v,
            a["id"],
            {k: (n[k], round(b[k], 3)) for k in b},
            "first",
            a["candidates"][0]["name"],
            round(a["candidates"][0]["p"], 3),
        )
    a = [a for a in AW if a["id"] == "young-player-of-the-season"][0]
    print(a["basis"])
    print(a["rule"])
    by = collections.Counter()
    for c in a["candidates"]:
        by[c["club"]] += c["p"]
    print(by.most_common(4))
