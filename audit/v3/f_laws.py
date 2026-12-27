# laws of the game and internal agreement in every drawn match
import json, collections, math, sys

for v in sys.argv[1:]:
    F = {f["id"]: f for f in json.load(open("data/forecast/%s/fixtures.json" % v))}
    T = json.load(open("data/forecast/%s/timelines.json" % v))
    B = collections.defaultdict(list)

    def bad(k, *x):
        B[k].append(x)

    N = collections.Counter()
    for t in T:
        f = F[t["fixture_id"]]
        sc = {"home": 0, "away": 0}
        red = {"home": [], "away": []}
        L = {s: {m["player"]: m for m in t["lineups"][s]} for s in ("home", "away")}
        oth = {"home": "away", "away": "home"}
        cards = collections.defaultdict(list)
        prev = -1
        pen = collections.Counter()
        corners = collections.defaultdict(list)
        fk = collections.defaultdict(list)
        pens = collections.defaultdict(list)
        for e in t["events"]:
            N[e["type"]] += 1
            s = e["side"]
            p = e["player"]
            tm = e["t"]
            if tm < prev - 1e-9:
                bad("events out of order", t["fixture_id"], tm)
            prev = tm
            own = e.get("own_goal")
            sd = oth[s] if own else s
            m = L[sd].get(p)
            if e["type"] != "var":
                if m is None:
                    bad("actor not in line-up", t["fixture_id"], e["type"], p)
                elif not (m["on"] - 1e-6 <= tm <= m["off"] + 1e-6):
                    bad("actor off the pitch", t["fixture_id"], e["type"], p, tm, m["on"], m["off"])
            for k, z in (("assist", s), ("victim", oth[s])):
                if k in e:
                    w = L[z].get(e[k]) or (L[oth[z]].get(e[k]) if k == "victim" else None)
                    if w is None:
                        bad(k + " unknown", t["fixture_id"], e["type"], e[k])
                    elif not (w["on"] - 1e-6 <= tm <= w["off"] + 1e-6):
                        bad(k + " off the pitch", t["fixture_id"], e["type"], e[k], tm, w["on"], w["off"])
                    if k == "assist" and e[k] == p:
                        bad("assists himself", t["fixture_id"], p)
                    if k == "assist" and e.get("origin") in ("penalty", "direct free kick"):
                        bad("assist on penalty or direct free kick", t["fixture_id"], e["origin"])
            if e["type"] == "goal":
                sc[s] += 1
            if e["type"] == "corner":
                corners[s].append(tm)
            if e["type"] == "free kick":
                fk[s].append(tm)
            if e["type"] == "penalty":
                pens[s].append(tm)
            if e["type"] in ("goal", "shot", "save"):
                o = e.get("origin")
                if o == "penalty" and not any(0 <= tm - x < 4 for x in pens[s]):
                    bad(
                        "penalty shot without a penalty",
                        t["fixture_id"],
                        e["type"],
                        round(tm, 2),
                        [round(x, 2) for x in pens[s]],
                    )
                if o == "corner" and not any(-1e-6 <= tm - x < 1.5 for x in corners[s]):
                    bad("corner chance without a corner just before", t["fixture_id"], e["type"], tm)
                if o in ("free kick cross", "direct free kick") and not any(-1e-6 <= tm - x < 1.5 for x in fk[s]):
                    bad("free-kick chance without a free kick just before", t["fixture_id"], e["type"], tm)
                if o == "penalty" and "x" in e and (abs(e["x"] - 94) > 0.6 or abs(e["y"] - 34) > 0.6):
                    bad("penalty not from the spot", t["fixture_id"], e["x"], e["y"])
                if o == "direct free kick" and "x" in e and e["x"] > 88.5 and 13.84 < e["y"] < 54.16:
                    bad("direct free kick inside the area", t["fixture_id"], e["x"], e["y"])
                if o == "penalty" and e.get("contact") == "header":
                    bad("headed penalty")
                if o == "direct free kick" and e.get("contact") == "header":
                    bad("headed direct free kick")
                if "x" in e and not (0 <= e["x"] <= 105 and 0 <= e["y"] <= 68):
                    bad("shot off the pitch", e["x"], e["y"])
            if e["type"] in ("yellow", "red"):
                cards[(s, p)].append((tm, e["type"], e.get("card")))
            if e["type"] == "red":
                red[s].append((tm, p))
            if e["type"] in ("goal",) and m and m["position"] == "Goalkeeper" and not own:
                N["goal by a keeper"] += 1
        if sc != t["score"]:
            bad("score wrong", t["fixture_id"], sc, t["score"])
        for (s, p), c in cards.items():
            y = [x for x in c if x[1] == "yellow"]
            r = [x for x in c if x[1] == "red"]
            if len(y) > 2 or len(r) > 1:
                bad("too many cards", p, c)
            if len(y) == 2 and not r:
                bad("two yellows and no red", p, c)
            if r and r[0][2] == "second yellow" and len(y) != 2:
                bad("second yellow without two yellows", t["fixture_id"], p, c)
            if r and r[0][2] == "straight red" and len(y) > 1:
                bad("straight red after two yellows", p, c)
            if r and abs(L[s][p]["off"] - r[0][0]) > 1e-6:
                bad("stays on after red", p, c, L[s][p]["off"])
        for s in ("home", "away"):
            sub = t["subs"][s]
            ls = t["lineups"][s]
            if len(sub) > 5:
                bad("more than five changes", t["fixture_id"])
            if len({round(x["t"], 3) for x in sub if x["t"] != 45}) > 3:
                bad("more than three windows", t["fixture_id"], [x["t"] for x in sub])
            off = [x["off"] for x in sub]
            on = [x["on"] for x in sub]
            if len(set(off)) < len(off) or len(set(on)) < len(on):
                bad("same man changed twice", t["fixture_id"])
            if sum(m["on"] == 0 for m in ls) != 11:
                bad("not eleven starters", t["fixture_id"], sum(m["on"] == 0 for m in ls))
            if len({m["player"] for m in ls}) != len(ls):
                bad("man twice in line-up")
            # a keeper on the pitch at all times
            cp = sorted({0} | {m["on"] for m in ls} | {m["off"] for m in ls})
            for a, b in zip(cp, cp[1:]):
                mid = (a + b) / 2
                on_ = [m for m in ls if m["on"] <= mid < m["off"]]
                g = [m for m in on_ if m["position"] == "Goalkeeper"]
                nr = sum(r[0] <= a + 1e-6 for r in red[s])
                if len(on_) != 11 - nr and b <= 90:
                    bad("wrong number of men", t["fixture_id"], s, a, b, len(on_), nr)
                if len(g) != 1 and b - a > 0.05:
                    bad("keepers on the pitch: %d" % len(g), t["fixture_id"], s, round(a, 1), round(b, 1))
            sv = sum(m.get("saves", 0) for m in ls)
            es = sum(e["type"] == "save" and e["side"] == oth[s] for e in t["events"])
            es2 = sum(e["type"] == "save" and e["side"] == s for e in t["events"])
            N["saves diff"] += abs(sv - es) if abs(sv - es) < abs(sv - es2) else abs(sv - es2)
            fo = sum(m["fouls"] for m in ls)
            fd = sum(m["fouled"] for m in t["lineups"][oth[s]])
            if fo != fd:
                bad("fouls do not match fouled", t["fixture_id"], fo, fd)
            if any(r[0] for r in red[s]) and any(x["off"] in [r[1] for r in red[s]] for x in sub):
                bad("sent-off man replaced", t["fixture_id"])
        w = t["win_probability"]
        e = w[-1]
        res = "home" if sc["home"] > sc["away"] else "away" if sc["away"] > sc["home"] else "draw"
        if e[res] < 0.999:
            bad("last win chance is not the result", t["fixture_id"], e, sc)
        q = f["forecast"]
        N["wp0"] = max(N["wp0"], max(abs(w[0][k] - q[k]) for k in ("home", "draw", "away")))
        for a in w:
            if abs(a["home"] + a["draw"] + a["away"] - 1) > 2e-4:
                bad("win chances do not sum to 1", t["fixture_id"], a)
        if any(e["t"] > 90 for e in t["events"]):
            N["events after 90"] += 1
    print("=====", v, len(T), dict(N))
    for k, x in sorted(B.items(), key=lambda z: -len(z[1])):
        print("  ", len(x), k, x[:3])
