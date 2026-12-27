# stated numbers of a match against what its drawn matches show; and other pairs of files
import json, collections, math

for v in ("v2", "v3"):
    J = lambda f: json.load(open("data/forecast/%s/%s.json" % (v, f)))
    F = {f["id"]: f for f in J("fixtures")}
    T = J("timelines")
    R = {r["fixture_id"]: r for r in J("reports")}
    D = collections.defaultdict(lambda: collections.defaultdict(list))
    for t in T:
        f = F[t["fixture_id"]]
        c = f["competition"][:2]
        q = f["forecast"]
        r = R[f["id"]]
        ev = t["events"]
        for s, o in (("home", "away"), ("away", "home")):
            st = q["stats"][s]
            mine = [e for e in ev if e["side"] == s]

            def add(n, seen, said):
                D[c][n].append((seen, said))

            sh = [e for e in mine if e["type"] in ("shot", "goal")]
            add("goals", t["score"][s], q["expected_goals"][s])
            add("shots", len([e for e in sh if not e.get("own_goal")]), st["shots"]["mean"])
            add("corners", sum(e["type"] == "corner" for e in mine), st["corners"]["mean"])
            add("fouls", sum(m["fouls"] for m in t["lineups"][s]), st["fouls"]["mean"])
            add("yellow cards", sum(e["type"] == "yellow" for e in mine), st["yellow_cards"]["mean"])
            add("any red card", any(e["type"] == "red" for e in mine), st["red_card"])
            add("any penalty", any(e["type"] == "penalty" for e in mine), st["penalty_won"])
            add(
                "any penalty scored",
                any(e["type"] == "goal" and e.get("origin") == "penalty" for e in mine),
                st["penalty_scored"],
            )
            add("offsides", sum(e["type"] == "offside" for e in mine), st["offsides"]["mean"])
            add(
                "direct free kicks struck",
                sum(e.get("origin") == "direct free kick" for e in sh),
                st["direct_free_kick_shots"]["mean"],
            )
            add("headed shots", sum(e.get("contact") == "header" for e in sh), st["headed_shots"]["mean"])
            add("saves", sum(m.get("saves", 0) for m in t["lineups"][s]), st["saves"]["mean"])
            add(
                "goal struck off",
                any(
                    e.get("goal_struck_off") or (e["type"] == "var" and e.get("decision") == "goal struck off")
                    for e in mine
                ),
                st.get("goal_struck_off", 0),
            )
            g = sum(e["t"] >= 75 for e in mine if e["type"] == "goal")
            add("goals 75-90", g, r["goal_bands"][s][5])
            add("goals 0-15", sum(e["t"] < 15 for e in mine if e["type"] == "goal"), r["goal_bands"][s][0])
            for m in r[s]["players"]:
                pass
            tk = collections.Counter(
                e["player"] for e in mine if e["type"] in ("goal", "shot") and e.get("origin") == "penalty"
            )
        fg = [e for e in ev if e["type"] == "goal"]
        D[c]["first goal home"].append((bool(fg) and fg[0]["side"] == "home", r["first_goal"]["home"]))
        ht = [sum(e["t"] < 45 for e in fg if e["side"] == s) for s in ("home", "away")]
        D[c]["ht level"].append(
            (ht[0] == ht[1], sum(x for k, x in r["half_time_full_time"].items() if k.startswith("draw/")))
        )
    for c in D:
        print("==", v, c)
        for n, x in D[c].items():
            d = [a - b for a, b in x]
            m = sum(d) / len(d)
            se = max(1e-9, math.sqrt(sum((a - m) ** 2 for a in d) / len(d)) / math.sqrt(len(d)))
            fl = "  <<<" if abs(m / se) > 3 else ""
            print(
                "  %-26s drawn %.3f stated %.3f z %+.1f%s"
                % (n, sum(a for a, _ in x) / len(x), sum(b for _, b in x) / len(x), m / se, fl)
            )
