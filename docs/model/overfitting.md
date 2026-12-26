# Is it overfitted?

Written 21:33 WIB on 26 December 2026. All tables, season by season: `overfitting-tables.md`. Rules, set before the run: `candidates.md`.

**Short answer: no, but two layers are worth less than their old numbers said.** Everything kept in the goal model still gains on nine leagues nothing here had ever read, and with shuffled results the model as a whole gains nothing.

**How it is kept honest**
- Every forecast of a past season uses earlier seasons only, settings included. Which layers to keep was decided on those seasons as a whole; that is why leagues nobody had looked at were needed.
- **166 candidates** were tried and counted. One is kept only if p is below 0.05/166 = **0.00030**; plain repairs are named as repairs.
- The nine leagues (Turkey, Netherlands, Portugal, Belgium, Russia, Greece, Scotland, Ukraine, Denmark, 2014/15 to 2025/26) chose nothing. The same recipe is refitted there before each season.

**Gain of each layer** (exact-score loss with it less without it; below zero is better; 95% intervals)

| Layer | Leagues it was tuned on, 22,329 matches | Nine unseen leagues, 26,364 matches | |
|---|---|---|---|
| Whole model against version 0 | -0.01794 [-0.02067, -0.01520] | -0.01381 [-0.01607, -0.01156] | holds |
| Squad value | -0.00195 [-0.00285, -0.00106] | -0.00259 [-0.00343, -0.00174] | holds, gains in 12 of 12 seasons |
| Nothing left to play for | -0.00267 [-0.00384, -0.00151] | -0.00159 [-0.00225, -0.00093] | holds, 12 of 12 |
| Boosted trees | -0.00140 [-0.00226, -0.00053] | -0.00212 [-0.00286, -0.00138] | holds, 12 of 12, the same with five sets of seeds |
| Goal counts narrower than chance | -0.00063 [-0.00101, -0.00026] | -0.00046 [-0.00077, -0.00015] | holds, small |
| Fast memory (shots on target) | -0.00621 [-0.00774, -0.00467] | -0.00132 [-0.00220, -0.00044] | **a fifth is left**: those leagues have no shots, so shots are not tested here |
| Slow memory (goals) | -0.00500 [-0.00650, -0.00351] | -0.00101 [-0.00181, -0.00021] | **a fifth is left**, none since 2022, win-draw-loss not better |
| Team-sheet step (not in the published forecast) | -0.00321 [-0.00455, -0.00186] | -0.00363 [-0.00481, -0.00246] | holds, 12 of 12, five sets of seeds |

**Results shuffled within each league's season, three times.** The whole model against the plain running average of a league: +0.00383 [+0.00261, +0.00505], +0.00166 [+0.00050, +0.00281], +0.00209 [+0.00089, +0.00330] on the unseen leagues. No gain, as it
should be. Single layers lie around zero, except the trees (-0.006): they take out noise the memories pick up, while the whole still loses. Shuffled players: no gain in any layer.

**Players on unseen leagues** (tuned, then unseen)
- Starts, all steps against season totals: -0.0355 [-0.0394, -0.0316], then -0.0410 [-0.0424, -0.0395].
- Who scored: -0.0619 [-0.0681, -0.0557], then -0.0604 [-0.0628, -0.0579]. Who set it up: -0.0703 [-0.0780, -0.0626], then -0.0579 [-0.0610, -0.0548].
- Who comes on, a side: -2.6532 [-2.8403, -2.4661], then -2.2759 [-2.3254, -2.2264].

**Are the chances right on unseen matches?**

| Chance | Told | Happened | Told less happened | Slope, 1 is right |
|---|---|---|---|---|
| Home win | 0.438 | 0.442 | -0.0036 [-0.0092, +0.0020] | 0.987 [0.952, 1.021] |
| Draw | 0.245 | 0.250 | -0.0048 [-0.0100, +0.0004] | 1.096 [0.992, 1.201] |
| Away win | 0.317 | 0.308 | +0.0084 [+0.0032, +0.0136] | 0.982 [0.947, 1.017] |
| Over 2.5 goals | 0.506 | 0.512 | -0.0060 [-0.0121, +0.0000] | 0.964 [0.893, 1.034] |
| Both score | 0.502 | 0.510 | -0.0077 [-0.0138, -0.0016] | 0.960 [0.863, 1.057] |
| Man starts, next match | 0.400 | 0.393 | +0.0067 [+0.0058, +0.0076] | 1.031 [1.014, 1.049] |
| Man scores | 0.048 | 0.047 | +0.0014 [+0.0005, +0.0024] | 1.064 [1.040, 1.088] |

Final points, 88 league seasons: 50% range holds 49.4%, 80% 79.4%, 90% 88.8%.

**What did not hold**
- **Away wins** are told 0.8 points too often and **both score** 0.8 too seldom: small, but more than luck.
- **Who leaves in January** keeps a quarter of its gain (-0.0217 [-0.0299, -0.0135], then -0.0057 [-0.0084, -0.0030]) and is told too far apart (slope 0.62).
- **"A side adds up to eleven"** costs +0.0015 [+0.0013, +0.0018] on single men there. It stays: without it a side has ten or twelve men.
- **Starts two to fifteen matches ahead** are told 2.7 points too often.
- **The gap of the goal race leader** (0.57 told, 0.69 happened on the leagues it was built on) is **not there on unseen leagues**: 0.544 told, 0.545 happened, 88 races. So it is not shown to be a fault, and nothing was changed.
- **Twelve new fields**: ten failed, one (gusts of wind) is empty in the file, one is kept: the number of a man's shots helps to name the scorer, -0.00225 [-0.00327, -0.00123], judged in England only.

**What this cannot show:** the Championship (no second division among the nine), shots, chances per man, counts of a match, possession, ratings, formations. And whether it holds in 2026/27: only the
matches to come can say that. Better loss than version 0 is not the same as beating the market, whose closing odds were better in 2025/26.
