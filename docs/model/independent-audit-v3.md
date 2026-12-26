# Independent audit of version 3

26 December 2026, checked between 13:08 and 13:20 WIB. By the same auditor as `independent-audit.md`. Read only, no builds, no season simulations; plain Python on the files.
Brackets are 95% intervals with matches or match weeks as groups. "Already used" marks past matches that earlier tests have seen.

**Verdict.** Version 3 is a tidier version 2, not a better forecaster of matches. Of the nine old faults four are closed, four partly closed and one is open. Its files agree with each other much better than before, and all 1,527 drawn matches keep the laws I tested, apart from where penalties are struck.
But the statement that the data ends on 20 December is false: one file already holds the match of 21 December. The ledger is a sound record, yet its test of the two challengers cannot give an answer: even a challenger that is exactly right would pass about 3 or 4 times in 1,000.

**What I missed the first time.** Findings 1, 3, 5 and 7 below were already in version 2. My first audit said that no leak was found. That held for the goal model, which I tested, and not for the player totals, which I did not.

# Findings, by weight

**1. The data does not end on 20 December.** `data/raw/fbref-2627` (saved 23 December) covers 320 match sides in the Premier League; the results on file give 318. The extra match belongs to Chelsea and Aston Villa, the pair of 21 December.
I found it because the goalkeepers of both clubs have one clean sheet more in `awards.json` (5 and 4) than their clubs have on file (4 and 3). I then counted starts only, and did not read the score.
- *Who reads it:* `roster.rs:270` (assists, shots, tackles, fouls), `offside.rs:260`, `awards.rs:259` (clean sheets). The goal model does not.
- *Harm:* that match is forecast as unplayed and drawn again, so its clean sheets, and any assists, can count twice for the men of these two clubs. `data_through`, `CHECKPOINT.md` ("Data on disk ends on 20 December 2026") and the note on that match in `coverage.md` are wrong.
- *No harm to the ledger test:* the match is marked as not counting, and the file was saved before the first match that counts.
- *Repair:* take the match out of the totals, or say plainly that they run to 21 December.

**2. The ledger's test of the challengers cannot decide anything.** I computed the chance to pass from the ledger's own score grids.

| If this is the truth | Chance that any challenger passes at any of the three looks |
|---|---|
| Version 3 is right | 0.03% [0, 0.08] |
| "level" is exactly right | 0.3% [0.1, 0.4] |
| "level and pull" is exactly right | 0.4% [0.2, 0.6] |
| This season's gap goes on in full (+0.24 goals a match in the Championship, +0.10 in the Premier League) | 7.3% [6.5, 8.2] |

These are upper bounds, because I left out the guard on win, draw, loss. For an 80% chance to pass, over 2.5 goals alone needs about 65,000 matches for "level" and 85,000 for "level and pull". The ledger has 508. So `totals.md` is wrong to say that "new matches decide" and that matches after 20 December "settle it".
If the challengers stay out, that says nothing against them.

**3. Half of the Young Player award goes to men who hardly play.** Men with under 200 minutes so far hold 49.4% of it, and 48 men with none at all hold 18.4%. The favourite is Max Dowman with 19.2%, after 67 minutes and with 12% of the season expected; three Arsenal men with no minutes hold 13.5% between them.
Past winners had at least 504 minutes by 26 December (six awards, 2019/20 to 2024/25). If 49.4% were right, six such winners in a row would have a chance of 1.7%.
- *Cause:* `awards.rs:330-341` ranks young men by club and by goals plus assists, and gives each place a fixed chance. Minutes are not used.
- The Player of the Season award has the same flaw in small: 3.2% goes to 90 men without a minute. The files call this award "weak evidence", but nobody lists this flaw.

**4. Four old faults still reach the reader** (details in the table below): too few goals in the Championship, no proven gain at naming winners, a leading scorer given too little, and likely starters given too little.

**5. Missed shots come too early.** After minute 75 fall 17.3% [16.9, 17.7] of drawn missed shots, and 21.6% [21.1, 22.1] of real ones (72,120 misses, Premier League 2014/15 to 2021/22, 2,817 matches). In the first 15 minutes it is 14.9% against 13.2%, from minute 45 to 60 it is 16.5% against 18.5%. Goals do follow the real clock.
A drawn shot after minute 75 is therefore a goal 13.0% [12.2, 13.8] of the time, a real one 10.8% [10.0, 11.5]. Version 2 has the same fault (17.6%). It touches drawn matches only, no published chance. Not listed in `loopholes.md`.

**6. Slightly worse than version 2 at naming Championship winners.** On 3,864 past matches (2015/16 and 2019/20 to 2024/25, already used) the loss is higher by 0.00022 [0.00000, 0.00045]; since 2019/20 by 0.00025 [0.00001, 0.00050], 3,312 matches. This is very small, and one of about ten such comparisons here. It means "not better", not "proven worse".

**7. Penalties are struck from the wrong place.** All 380 are given at x = 94.0, which is right, 11 metres out. The kick itself is then drawn at x = 92.925, 12.1 metres out. Two events of one kick disagree, in version 2 as well (344 of 344). `release.rs:796` has the right place; the shot keeps the place of the shot record.

**8. Smaller ones.**
- `players.json` lists 24 men who are no longer on their club's list in `availability.json`, with `possible: true` and chances to be top scorer down to 1e-122. In all 528 men are below 1e-9. Such figures have no meaning; "under one in a million" would be honest.
- `season.json` says it was made at 00:00 UTC. The ledger was written at 05:50 UTC, and the export finished after that.
- One rate for xG serves both divisions (1.075 goals each). I count 1.052 in the Premier League and 1.100 in the Championship. A small rest of old fault 4.

# 1. The nine faults of the first audit

| # | Fault | State | My measurement |
|---|---|---|---|
| 1 | Too few goals in England | **Partly.** Premier League: no gap left to see. Championship: open | Goals a match said for the rest of the season, v2 then v3: Premier League 2.792, 2.844, real so far 2.836 +-0.256 (159). Championship 2.627, 2.660, real so far 2.845 +-0.193 (264). Over 2.5 there: 48.9%, 49.8%, happened 55.7% +-6.0. These are different matches, so this alone does not prove the gap; the matched test of the first audit did |
| 2 | No gain at naming winners | **Open** | v3 less v2, already used: Premier League -0.00038 [-0.00082, +0.00007] (4,940), Championship +0.00022 [0.00000, 0.00045] (3,864), abroad -0.00008 [-0.00022, +0.00006] (24,481). On the matches to come v3 differs from v2 by 0.4 points in the middle and 1.6 at most |
| 3 | Shots on target mixed two meanings | **Closed** | v3 values one at 0.3195 goals. I count 0.320 over 2013/14 to 2025/26, and 0.19 to 0.21 before. Exact scores, Premier League: -0.00124 [-0.00238, -0.00010] against v2, already used |
| 4 | This season's xG at another provider's rate | **Closed**, small rest | v3 uses 1.075 goals per xG where v2 used 0.949. I count 1.081 over 423 matches |
| 5a | Start chances lean to the middle | **Partly** | Premier League, next match: men v2 gave 74.5% now get 76.1%, 85.4% became 87.5%. The first audit found men near 69% to be 8 points too low and near 84% 4 points. Men at 55 to 65%, 5 to 8 points too low then, moved by 0.2 to 0.7. What is left is inferred from the old test, not measured again |
| 5b | The leader of the goal race is given too little | **Open** | Unchanged: Haaland 79.7% then 79.8%, Lankshear 45.3% then 45.1%. The first audit: given 0.573, got 0.697 over 50 league seasons |
| 6 | Squad value tested one way, published another | **Partly** | Men lent or sold are now left out, and the engine agent scored the published way (109). The two ways still differ (`world.rs:131`, `model.rs`). I could not measure the gap again without a build |
| 7 | `coverage.md` wrong and out of date | **Closed** | match-xg, manager spells, weather, grounds, crowds are now right. Finding 1 is a new error in it |
| 8 | Tiny chances with simulation-only ranges | **Partly** | The limits now say so in words. The numbers stay: Arsenal relegated 3.0e-10 [1.2e-10, 7.8e-10]. Coventry's title went from 5.1e-8 to 9.1e-9 through repairs that move most matches by under half a point: more than either range allows for |
| 9 | Season test ordered tables by points only | **Closed** in the new test | `calib.rs:229-234` uses goal difference and goals. `coverage.rs:85` is frozen and unchanged |

# 2. Is anything worse than in version 2?

| What | v2 | v3 | Real | Judgement |
|---|---|---|---|---|
| Headed share of misses from free-kick crosses, both divisions | 0.439 [0.418, 0.459] | 0.402 [0.382, 0.423] | see below | your numbers are right |
| The same, Premier League | 0.420 [0.390, 0.450] | 0.368 [0.339, 0.397] | 0.443 [0.404, 0.482] in 2019/20 and 2020/21; **0.399 [0.376, 0.422] over 2014/15 to 2021/22** | worse against the recent seasons, within luck against all of them. The seasons chosen decide the answer |
| Slope of the chances at minute 85 | 0.955 [0.876, 1.034] | 0.915 [0.840, 0.991] | 1 | v3 is a little too sure, but the difference to v2 (-0.04 +-0.11) is luck. My interval is wider than yours (0.86 to 0.97) because the three chances of a match go together |
| Championship winners | | +0.00022 [0.00000, 0.00045] | 0 | finding 6 |

Of 80 features of the drawn matches compared per division, nothing else got worse beyond luck. **Better in v3:** goals by defenders in the Premier League (18.1% to 13.5%, real 11.8% +-3.0), late bookings (27.9% to 32.1%, real 34.9%), value of missed shots (0.088 to 0.081, real 0.080), own goals (none to 0.10 a match).
Season and match chances now agree: the largest gap in points is 0.02, it was 0.32.

# 3. Searched for and not found

- **Laws of the game,** 1,527 drawn matches: always eleven starters; one man fewer after every red card; at most five changes in three windows and half-time; nobody acts, assists or is fouled while off the pitch (one save is stamped 90.004); no man replaced after a red card; every score adds up. Two sides end without a goalkeeper, both after his red card with no change or window left, which is lawful.
- **Files against each other:** scoring chances in reports and fixtures are the same; award and player files are the same; groups of three relegated or promoted clubs add up to the season's chances within 0.0001; 17 stated match numbers (goals, shots, corners, cards and so on) agree with the drawn ones within 2 standard errors; all 12 journeys add up.
- **Men at a club they have left:** none with a chance to play. Seven men are on two lists, and no two chances for one day exceed 1. The published moves of men I could find in the files are respected.
- **Banned men:** eight of the 12 start the next match with 1% or less. Three men after a straight red card are at 9 to 12% and goalkeeper Kelleher at 20%, with the reason (an appeal, or a shorter ban) written beside it. I count this as a choice, not a fault.
- **Absent men:** nobody who missed three or more matches is above 32%.

# 4. Is the ledger sound?

**As a record, yes.** Written 05:50:56 UTC on its own clock; the first counted kick-off is 12:30 UTC (Aston Villa v Leeds United and two others). All 509 matches and 44 clubs equal the export to the last digit. It counts the same 508 matches as version 2's file. The rule is inside the hashed file and agrees with `ledger.md`. All 69 and 24 frozen files match their hashes, and the contract check passes.

**As a test, not yet.**
1. It cannot decide about the challengers (finding 2).
2. **Nobody outside can confirm the time.** The files are not in git and the hash is not published anywhere with a date. This can still be repaired today: put `b453d3461d2f77b67d641626d84149ef897e935f8f18b3eaf43fc135d667e0f5` in a public, dated place **before 19:30 WIB**.
3. **The judge is not frozen.** `ledger.rs` holds the test and may be changed, as `CHECKPOINT.md` says. The rule in words is safe, its code is not.
4. **A look can be taken twice.** "After 200 matches" means the first 200 that have a result on the day the command is run (`ledger.rs`, `test`). A postponed match that is played later changes that set, so running again is a new look. The last look needs all 508 results, so one abandoned match means it never comes. Store the list of matches the first time.
5. **The main questions have no rule.** Nothing says when version 3 counts as better than version 2 or v0, and v0's chances are not in the ledger. Version 3 against 2 cannot be settled this way at all: if v3 is right, proof would need some 176,000 Premier League matches.
6. **What version 3 really improved is not in the ledger:** line-ups, start chances, counts, cards. The hashes below make them testable, if they too get a public date.

Two details do no harm: weeks run from Thursday to Wednesday, not by the calendar, and the first look has only 14 groups, for which the bar of 0.00167 is really about 0.008 on one measure. Both measures together still pass wrongly only 0.03% of the time.

```
a8015d573b00c79421ab69a4eb269a2e535d1cbe99e95ff9a0252a0f489b4c02  data/forecast/v3/fixtures.json
24bc5bc2fc5a54dc39afdc8159dfb2c3a0cf70381437e906ceb2dd38e9c11901  data/forecast/v3/reports.json
69b94edf19eef28773d8e76bb2afa64309b88b1177e4fda24d39bee57eeab08b  data/forecast/v3/players.json
9ee91494498879dfdaf7040c6dee493f8a03c7f2f56a8ccb5a634ff2e1807c7a  data/forecast/v3/availability.json
ec92884397a7380681abf884b0a7877af55c5d4eb2cf04db5f701f011a624e09  data/forecast/v3/season.json
```

# What I could not check

- **Any version 3 forecast against a result.** There is none yet. Past scores use `data/processed/round-four/rates.csv`, which the engine wrote at 11:52, before the freeze at 12:42. I recomputed its chances from its rates (they agree to 1e-6), but not the rates.
- **Leakage in the version 3 goal model.** My test of version 2 destroyed the future and ran the engine again. That needs a build, so it was not repeated.
- **Start chances, bookings, assists and joint counts of version 3 on past seasons.** Only the engine's own output exists.
- **How much finding 1 moves the men's chances,** and whether other season totals run past 20 December: I counted only this file.
- **Championship shots, corners, fouls and minutes:** no real record on file.
- **Whether later results were looked at before the rule was written.** I can only say that the rule stands in the hashed file.

# How to run it again

From the project folder with `python3 -I`, about two seconds. It gives findings 1, 2 (one measure at the last look), 3, 5 and 7 and the headed shares. The other scripts were not stored in the project, because only this report was to be written; they are in `/private/tmp/claude-501/s/512298988283/scratchpad/`, which is temporary, and can be copied to `audit/` on request.

```python
import csv, json, math, collections
J = lambda f, v="v3": json.load(open(f"data/forecast/{v}/{f}.json"))
F = {f["id"]: f for f in J("fixtures")}
def share(X):                       # X: (hits, tries) per match; share with a 95% interval, matches as groups
    a, b = sum(x[0] for x in X), sum(x[1] for x in X); m = a / b
    h = 1.96 * math.sqrt(sum((x[0] - m * x[1]) ** 2 for x in X)) / b; return f"{m:.4f} [{m-h:.4f}, {m+h:.4f}] of {b}"
# 1. the season totals hold one match more than the results (starts only, no scores read)
s = sum(float(r["Starts"] or 0) for r in csv.DictReader(open("data/raw/fbref-2627/players_data-2026_2027.csv")) if "Premier League" in r["Comp"])
print("1 sides in the totals", s / 11, "| sides with a result", 2 * sum(f["status"] == "played" and f["competition"] == "Premier League" for f in F.values()))
# 2. chance that a challenger clears the bar on one measure when it is exactly right, 508 matches
M = [m for m in json.load(open("data/ledger/2026-12-26-engine-v3.json"))["matches"] if m["counts"]]
C = [(h, a) for h in range(8) for a in range(8)]
over = lambda q: sum(q["grid"][h][a] for h, a in C if h + a > 2)
for name in ("level", "level_and_pull"):
    for what in ("over 2.5", "exact score"):
        e = v = 0
        for m in M:
            q = m["challengers"][name]; o1, o0 = over(q), over(m)
            d = [(q["grid"][h][a], -math.log((o1 / o0 if h + a > 2 else (1 - o1) / (1 - o0)) if what == "over 2.5" else q["grid"][h][a] / m["grid"][h][a])) for h, a in C]
            mu = sum(p * x for p, x in d); e += mu; v += sum(p * x * x for p, x in d) - mu * mu
        z = e / math.sqrt(v); print("2", name, what, f"expected gain a match {e/len(M):+.5f}, chance to pass {.5*(1+math.erf((-3.1427-z)/math.sqrt(2))):.4f}, matches for 80%: {int(len(M)*((3.1427+.8416)/z)**2)}")
# 3. the young player award by minutes played so far
P = {(p["club"], p["player"]): p.get("minutes") or 0 for p in J("players")}
for a in J("awards"):
    if a["id"] == "young-player-of-the-season":
        print("3 no minutes", round(sum(c["p"] for c in a["candidates"] if not P[c["club"], c["name"]]), 3), "| under 200", round(sum(c["p"] for c in a["candidates"] if P[c["club"], c["name"]] < 200), 3), "| first", a["candidates"][0]["name"], P[a["candidates"][0]["club"], a["candidates"][0]["name"]], "minutes")
# 4. missed shots after minute 75, headed misses from free-kick crosses, places of penalties
real = collections.defaultdict(list)
for r in csv.DictReader(open("data/raw/shots-1421/shots_dataset_cleaned.csv")):
    if r["lega"] == "Premier League" and r["result"] == "0": real[r["match_id"]].append((int(r["minute"]) >= 75, r["situation"] == "SetPiece", r["shotType"] == "Head", int(r["season"])))
print("4 real late", share([(sum(x[0] for x in m), len(m)) for m in real.values()]))
for y in ((2014, 2021), (2019, 2020)): print("4 real headed", y, share([(sum(x[1] and x[2] for x in m), sum(x[1] for x in m)) for m in real.values() if y[0] <= m[0][3] <= y[1]]))
for v in ("v2", "v3"):
    T = J("timelines", v); miss = [[e for e in t["events"] if e["type"] == "shot"] for t in T]
    print("4", v, "late", share([(sum(e["t"] >= 75 for e in m), len(m)) for m in miss]))
    for c in ("Premier League", "Championship"):
        k = [[e for e in m if e["origin"] == "free kick cross"] for t, m in zip(T, miss) if F[t["fixture_id"]]["competition"] == c]; print("4", v, c, "headed", share([(sum(e["contact"] == "header" for e in m), len(m)) for m in k]))
    print("4", v, "penalties", collections.Counter((e["type"], e["x"]) for t in T for e in t["events"] if e["type"] == "penalty" or e.get("origin") == "penalty"))
```

The joint chances in finding 2 come from 4,000 draws of all 508 results from the grid named as the truth, judged by the ledger's own rule. For "this season's gap" each grid is tilted by exp(t(h+a)) until its goals rise by the gap.
