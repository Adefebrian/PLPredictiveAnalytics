# Independent audit of engine-v2

26 December 2026. The auditor did not build the model and changed nothing in it. Data on disk ends on
20 December 2026. Nothing was downloaded and no later match was looked up.

## Verdict

The chances for win, draw and loss are honest: over 4,099 matches outside the seasons used for
settings, what the model says happens about as often as it says. No later information reaches a
forecast; that was tested by destroying the future. The published files add up. But honest is not
the same as sharp, and three claims are weaker than they look. **First, in England the model is not
shown to name winners better than the simple Dixon-Coles baseline** (1,355 matches: -0.0034
[-0.0113, +0.0048] log loss), and closing odds beat it. **Second, it expects too few goals in England**:
0.12 a match too few over two seasons, 0.27 in this season's Championship, so chances for over 2.5 goals,
both teams scoring and clean sheets are off by 2 to 8 points there. **Third, not every source is used.**
Nine of 21 raw folders move the match forecast, three move only player or match statistics, and nine
move no published number. Most of what is left out was tested fairly and is rightly left out. Two
statements about the sources in `coverage.md` are wrong, and one data fault sits inside the frozen
goal model.

## How to read the numbers

- Log loss, Brier, ranked probability score (RPS): lower is better. A difference is v2 minus the
  other, so **below zero means v2 is better**.
- Brackets are 95% intervals from 4,000 paired bootstrap draws of whole league weeks. Season tests
  draw whole league seasons.
- **Unseen** means England 2026/27 up to 20 December: 159 Premier League matches (21 August to 20
  December) and 264 Championship matches (14 August to 19 December). The exam log says these were
  never used for a choice. That is taken from the log; files cannot prove it.
- **Already used** means exam matches that were opened before: England 2025/26 (932) and Spain,
  Germany, Italy and France 2024/25 and 2025/26 (2,744).
- Every score was computed by scripts written for this audit in `audit/scripts/`, with their own
  score grid. That grid agrees with the engine's to 8e-10 on 43,696 matches.
- "Record" marks a number taken from the builder's files and not measured again here.

## Claims checked

| # | Claim | This audit's measurement | Finding |
|---|---|---|---|
| 1 | Later results cannot reach a forecast | Future destroyed at five dates: 0 of 173,893 earlier forecasts moved | Holds |
| 2 | v2 beats v0 abroad, 2,744 matches | Exact score -0.01850 [-0.02486, -0.01208], 1X2 -0.01224 [-0.01647, -0.00798]; same to five digits | Holds (already used) |
| 3 | v2 beats v0 on England's exact scores in 2025/26 | -0.01954 [-0.03487, -0.00378], n 932 | Holds (already used) |
| 4 | v2 names winners better than v0 in England | -0.00341 [-0.01130, +0.00484], n 1,355 | Not shown |
| 5 | Closing odds were better in 2025/26 | +0.01599 [+0.00358, +0.02886], n 380; both seasons +0.01158 [+0.00174, +0.02178], n 539 | Holds |
| 6 | Win, draw and loss chances are calibrated | Slopes 1.04, 1.03, 1.01 with intervals around 1, n 4,099 | Holds |
| 7 | Goal chances are calibrated in England | Over 2.5 said 0.483, happened 0.531 [0.503, 0.559], n 1,355 | Does not hold |
| 8 | The trees earn their place | Exact score -0.00209 [-0.00380, -0.00041]; 1X2 -0.00021 [-0.00104, +0.00058], n 4,099 | Holds for scorelines only |
| 9 | 90% ranges of final points hold about 90% | From 26 December: 91.1% [89.8, 92.4], 93 league seasons; England 90.0% [87.4, 92.9] | Holds |
| 10 | 90% ranges of match statistics hold | Premier League 92.5% to 97.9% as published | Holds, a little too wide |
| 11 | The leading scorer is given too little | On 26 December given 0.573, got 0.697, gap +0.123 [+0.031, +0.211], 50 league seasons | Holds, still open |
| 12 | Nightly match xG "is an estimate and is not used" (`coverage.md`) | Read at `data.rs:373`; switching it off moves the home chance by 2.3 points on average, 10.9 at most | Does not hold |
| 13 | Manager spells move only the manager award (`coverage.md`) | They also widen the doubt in the goal model (`dynamic.rs`, `manager`); forecasts move by up to 0.0015 in log rate on the day of a change | Does not hold, tiny |
| 14 | Weather, grounds, crowds and referees are "not tested" (`coverage.md`) | `data/processed/audit/ideas.txt` holds the tests: all rejected | Out of date |
| 15 | The count of shots on target before 2013/14 is no longer mixed in (`loopholes.md`) | Fixed for match statistics, not in the goal model (`dynamic.rs:270`, `:292`) | Holds in part |
| 16 | Odds are never an input | One reader, `exam.rs:75`, the yardstick | Holds |
| 17 | The published files are consistent, no chance is rounded to zero | See A6 | Holds |
| 18 | Goal model frozen, ledger untouched | 24 of 24 hashes and the ledger hash match, before and after | Holds |
| 19 | One million seasons are enough | Error at most 0.098 points of a hundred | Holds, but that is not the model's error |
| 20 | `docs/model/round-two-checkpoint.md` | No such file exists | Cannot be tested |

# Part A. Are the probabilities precise?

## A1. Leakage

**In the code.** Models read results only through `Dataset::as_of(day)`, rows strictly before the match day.
Refits happen per season on earlier seasons. Settings were chosen on seasons up to 2024/25 in England and
2023/24 abroad.

**Tested.** The whole history was forecast again five times. Each time every score, xG and shot from a cut day
on was replaced by noise, and every line-up, transfer, market value and manager from that day on was removed.

| Cut day | Forecasts before it | Moved | On the day | Moved | After it | Moved |
|---|---|---|---|---|---|---|
| 20 December 2014 | 20,800 | 0 | 25 | 0 | 22,871 | all |
| 6 April 2019 | 29,330 | 0 | 21 | 0 | 14,345 | all |
| 29 October 2022 | 37,479 | 0 | 33 | 2 | 6,184 | all |
| 27 December 2025 | 42,786 | 0 | 7 | 0 | 903 | all |
| 31 October 2026 | 43,498 | 0 | 19 | 1 | 179 | all |

The three that moved involve a manager whose spell starts that very day, which is known before kick-off.
**Control:** an engine made to see the match day itself failed the test on 33 of 33 matches, and its log loss
fell by 0.046 [0.044, 0.049]. A leak of one day would therefore have been seen.

Not covered: the xG files were made later by other people's shot models. Whether those models were fitted on later
shots cannot be seen from the files. Of this season's score only 0.0035 [-0.0040, +0.0106] 1X2 log loss
rests on that file. (`03-leak-runs.sh`, `08-leakage.ts`)

## A2. Accuracy

| Matches | n | Forecast | Exact score | 1X2 log loss | Brier | RPS |
|---|---|---|---|---|---|---|
| Premier League 2026/27, unseen | 159 | v2 | 2.98396 | 1.03036 | 0.61980 | 0.20643 |
| | | v0 | 2.97427 | 1.01896 | 0.61086 | 0.20236 |
| | | base rates | 3.03859 | 1.08647 | 0.65683 | 0.22270 |
| | | closing odds | | 1.02931 | 0.61811 | 0.20519 |
| Championship 2026/27, unseen | 264 | v2 | 2.95916 | 1.06368 | 0.64323 | 0.22066 |
| | | v0 | 2.97865 | 1.06648 | 0.64509 | 0.22147 |
| | | base rates | 3.00111 | 1.07684 | 0.65143 | 0.22556 |
| England 2025/26, already used | 932 | v2 | 2.84396 | 1.04629 | 0.63072 | 0.21700 |
| | | v0 | 2.86350 | 1.05240 | 0.63416 | 0.21883 |
| | | base rates | 2.89869 | 1.08346 | 0.65600 | 0.22943 |
| Four leagues abroad, already used | 2,744 | v2 | 2.88204 | 0.97479 | 0.57987 | 0.19759 |
| | | v0 | 2.90053 | 0.98703 | 0.58763 | 0.20118 |
| | | base rates | 3.02147 | 1.07278 | 0.64919 | 0.23078 |

"Plain Poisson" below is this audit's own: attack and defence of the last three years, newer matches weighing more.

| v2 against | Matches | n | Exact score | 1X2 log loss |
|---|---|---|---|---|
| v0 | England 2026/27, unseen | 423 | -0.00852 [-0.02490, +0.00976] | +0.00254 [-0.00765, +0.01371] |
| v0 | England, both seasons | 1,355 | -0.01610 [-0.02802, -0.00380] | -0.00341 [-0.01130, +0.00484] |
| plain Poisson | England, both seasons | 1,355 | -0.02653 [-0.03991, -0.01324] | -0.00689 [-0.01602, +0.00200] |
| plain Poisson | Premier League, both seasons | 539 | -0.01520 [-0.03986, +0.00982] | +0.00392 [-0.01462, +0.02240] |
| v1 | England 2026/27, unseen | 423 | +0.00907 [-0.00246, +0.02018] | +0.00016 [-0.00516, +0.00523] |
| base rates | England, both seasons | 1,355 | -0.05223 [-0.07150, -0.03365] | -0.03472 [-0.05060, -0.01975] |
| closing odds | Premier League, both seasons | 539 | | +0.01158 [+0.00174, +0.02178] |

What this shows:

- v2 clearly beats knowing nothing, and gives better **scorelines** than Dixon-Coles in England over both seasons. On the 423 unseen matches alone neither is shown.
- On **who wins** in England, no gain over a simple model is shown. The gain abroad was -0.0122. England's
  is smaller by 0.0088, or 1.9 standard errors; this season alone is 2.5 standard errors away from it. That is a hint
  that the gain does not carry over in full, not a proof.
- If the true gain were as large as abroad, about 1,200 English matches would show it with 80% power. If it is as
  small as measured, about 15,500 are needed. The ledger's 508 matches alone will not settle it.
- Brier score split, 4,099 matches: 0.59706 = reliability 0.00127 (about zero after correcting for bin noise)
  minus resolution 0.05378 plus uncertainty 0.65095, minus 0.00138 inside bins. So **being wrong about its own
  certainty costs almost nothing; what limits the model is how much it can tell matches apart**. It
  removes 8.3% of the base-rate Brier score overall, 3.3% in England.

(`04-score.ts`, `05-calibration.ts`, `16-power.ts`; all sets are in `audit/results/04-score.txt`)

## A3. Calibration

4,099 matches: England 2025/26 (already used) and 2026/27 (unseen), and four leagues abroad (already used),
15 August 2024 to 20 December 2026.

| Event | Said | Happened | Slope (1 is right) | Shift in log-odds (0 is right) | Gap over ten bins | Same gap for an honest forecast |
|---|---|---|---|---|---|---|
| Home win | 0.432 | 0.431 [0.416, 0.446] | 1.04 [0.95, 1.15] | -0.007 [-0.074, +0.058] | 0.023 | 0.018 (p 0.12) |
| Draw | 0.253 | 0.258 [0.244, 0.272] | 1.03 [0.71, 1.39] | +0.027 [-0.046, +0.104] | 0.014 | 0.017 (p 0.76) |
| Away win | 0.315 | 0.312 [0.298, 0.326] | 1.01 [0.91, 1.12] | -0.019 [-0.085, +0.053] | 0.015 | 0.017 (p 0.72) |
| Over 2.5 goals | 0.510 | 0.527 [0.511, 0.543] | 0.84 [0.66, 1.03] | +0.069 [+0.002, +0.135] | 0.029 | 0.019 (p 0.02) |
| Both teams score | 0.529 | 0.549 [0.532, 0.566] | 0.81 [0.55, 1.07] | +0.079 [+0.011, +0.149] | 0.021 | 0.020 (p 0.36) |
| Home clean sheet | 0.305 | 0.287 [0.273, 0.301] | 0.96 [0.82, 1.10] | -0.091 [-0.159, -0.019] | 0.033 | 0.018 (p 0.001) |
| Away clean sheet | 0.236 | 0.227 [0.213, 0.240] | 1.16 [0.99, 1.32] | -0.054 [-0.129, +0.023] | 0.023 | 0.016 (p 0.04) |

Reliability in eight equal groups, said and happened, 513 matches each:

- Home win: 0.175/0.173, 0.279/0.271, 0.346/0.341, 0.399/0.407, 0.449/0.446, 0.506/0.481, 0.585/0.579, 0.722/0.750
- Draw: 0.166/0.164, 0.223/0.212, 0.244/0.261, 0.257/0.285, 0.267/0.287, 0.277/0.263, 0.286/0.279, 0.301/0.311
- Away win: 0.102/0.088, 0.178/0.168, 0.232/0.255, 0.275/0.279, 0.318/0.287, 0.372/0.380, 0.450/0.450, 0.597/0.589

All 24 lie inside their own intervals, which are about 4 points either way. Intervals of every group and event are in
`audit/results/05-calibration.txt`.

**England alone, 1,355 matches:** win, draw and loss still pass, but goals do not.

| Event in England | Said | Happened |
|---|---|---|
| Over 2.5 goals | 0.483 | 0.531 [0.503, 0.559] |
| Both teams score | 0.522 | 0.568 [0.540, 0.595] |
| Home clean sheet | 0.316 | 0.276 [0.253, 0.300] |
| Away clean sheet | 0.239 | 0.219 [0.196, 0.242] |

Draws in England: slope 0.28 [-0.44, 1.12]. The model has not shown that it can tell a likely draw from an unlikely one there.

**Spread of goals.** The rank histogram of goal difference is flat (9.3% to 10.6% in every tenth, 10% is right),
and real spread over stated spread is 0.972 [0.925, 1.020]. The shape is right. The level is not:

| Matches | n | Real minus expected goals a match |
|---|---|---|
| England, both seasons | 1,355 | +0.118 [+0.032, +0.205] |
| Championship 2026/27, unseen | 264 | +0.266 [+0.064, +0.457] |
| Premier League 2026/27, unseen | 159 | +0.099 [-0.141, +0.353] |
| Four leagues abroad and England | 4,099 | +0.039 [-0.015, +0.090] |

Over 64 league seasons since 2012/13, 19% of the yearly gaps lie outside their own 95% interval, where 5% should. The
number of goals drifts from year to year more than the model allows. The Championship matches still to play are published at
2.63 goals on average, against 2.85 a match so far. (`05-calibration.ts`, `06-goal-level.ts`)

## A4. Players and match statistics

**Match statistics, Premier League**, forecast as published against `football-datasets`. In brackets, 95% intervals.

| Statistic | In p05 to p95, 2019/20 to 2024/25 (4,560 sides) | 2025/26, already used (760 sides) | Real minus forecast, 2025/26 | Correlation, 2019/20 to 2024/25 |
|---|---|---|---|---|
| Shots | 92.9% [92.1, 93.6] | 95.1% [93.7, 96.4] | +0.32 [+0.02, +0.64] | 0.55 |
| Shots on target | 94.1% [93.4, 94.8] | 94.9% [93.4, 96.2] | +0.07 [-0.09, +0.22] | 0.45 |
| Corners | 93.9% [93.2, 94.6] | 94.1% [92.4, 95.8] | -0.03 [-0.18, +0.12] | 0.42 |
| Fouls | 92.5% [91.8, 93.4] | 93.8% [92.2, 95.4] | +0.13 [-0.13, +0.37] | 0.15 |
| Yellow cards | 97.9% [97.4, 98.3] | 97.0% [95.7, 98.2] | +0.10 [+0.00, +0.21] | 0.20 |

The ranges hold more than 90% because they are whole numbers. Split fairly at the edges they hold 89.7% to 91.1%
(record, `stats.txt`), so the width is right. Fouls and cards are barely told apart between matches.

**Start chances**, Premier League 2019/20 to 2025/26, learned on seasons before 2019, 116,464 cases:

| Case | Said and happened |
|---|---|
| Next two matches, to 2024/25 | 0.50/0.55, 0.69/0.78, 0.84/0.88: regulars start **more** than said |
| Next two matches, 2025/26 | 0.50/0.54, 0.69/0.79, 0.84/0.88: the same |
| Regulars absent last time | 0.30/0.24, 0.48/0.39: return **less** than said (0.331 said, 0.264 [0.246, 0.282] happened) |
| 4 to 15 matches ahead | within 3 points everywhere |

The published numbers are then scaled so that eleven men start, which may repair part of this. That last step cannot be tested on past seasons.

**Race for most goals and assists**, 50 league seasons in five countries, 2014 to 2024, shared tops split:

| Race | Date | Leader given | Got | Gap |
|---|---|---|---|---|
| Goals | 26 December | 0.573 | 0.697 | +0.123 [+0.031, +0.211] |
| Goals | 1 March | 0.717 | 0.800 | +0.083 [-0.003, +0.164] |
| Assists | 26 December | 0.404 | 0.557 | +0.153 [+0.041, +0.265] |

This tests the engine's formula, not the million-season draw that is published.

**Scorers, assists and cards** (record, `calib.txt`, 75,148 player matches, 2017/18 to 2023/24, minutes already known): scoring
said 0.087, happened 0.087, inside luck. Assists 0.068 against 0.064. Yellow cards are wrong at the low end: a man said to have
1.5% got one in 4.1% of matches. The released step that scales cards to the team's total is not in that test.

**Cannot be tested with what is on disk**

- A named man's chance to score, assist or be booked **before the line-up is known**, from start to finish. Squads exist only as today's
  snapshot, so no honest past version can be made. Only the parts were tested.
- Any published 2026/27 player forecast: all are for matches after 20 December.
- Shots, corners, fouls and possession of 2026/27, and of the Championship in any season: no match record. The Championship uses Premier League patterns.
- Ratings and best player against an outside judge. Records compare them with the model's own rating of recorded actions; the forecast
  rating correlates only 0.09 to 0.12 with that. No award list is on disk.
- Offsides and video decisions per match; possession after 2017/18 (it held 83% and 93% on two old seasons, record).

(`04b-extra-runs.sh`, `04c-player-runs.sh`, `14-match-stats.ts`, `15-players.ts`)

## A5. Season forecasts

**They add up.** Title 1.00001, top four 3.99999, top six 6.00000, relegation 3.00000; Championship title 1.00000, automatic promotion 1.99999, play-offs
6.00000, promotion 3.00001. Top scorer adds to 1.064 because a shared top counts for each man.

**They agree with the match forecasts.** The seasons were played again 400,000 times from nothing but the published score grids and the real
table. Mean points agree within 0.33 for every club. The chances differ, and in the expected direction:

| Club and event | Published | From fixed strengths |
|---|---|---|
| Arsenal, title | 65.4% | 71.5% |
| Manchester City, title | 21.3% | 19.8% |
| Coventry City, relegation | 63.5% | 68.6% |
| Middlesbrough, automatic promotion | 67.4% | 72.5% |
| Tottenham, top four | 2.7% | 1.4% |

**So doubt about club strength is carried into the season**, and it widens the 90% range of points from 19.3 to 22.2 in the Premier League and
from 20.0 to 23.0 in the Championship.

**Simulation error** at 1,000,000 seasons is at most 0.098 points of a hundred. The published `lo` and `hi` hold only this. They
are not a range for the model being wrong: Arsenal's title chance is shown as 65.26% to 65.45%, while leaving out the doubt
about strengths alone would move it by 6 points.

**Past seasons replayed**, 93 league seasons (England 22, abroad 71), final points:

| Forecast on | 90% range held, released | 90% range held, strengths fixed | 50% range held, released |
|---|---|---|---|
| Before the season | 90.1% [88.5, 91.5] | 80.2% [78.3, 82.0] | 56.6% |
| 1 November | 92.1% [90.9, 93.4] | 84.3% [82.5, 86.1] | 54.8% |
| 26 December | 91.1% [89.8, 92.4] | 86.0% [84.4, 87.6] | 55.4% |
| 1 March | 91.2% [90.1, 92.4] | 89.2% [88.0, 90.5] | 56.3% |

England from 26 December: 90.0% [87.4, 92.9]. Seasons after the settings were chosen, 10 league seasons, already used: 88.3% [84.3, 92.6].

| Event, from 26 December | Said and happened | Slope |
|---|---|---|
| Title | 0.05/0.04, 0.17/0.16, 0.38/0.43, 0.64/0.55, 0.83/0.91, 0.97/1.00 | 1.06 [0.88, 1.37] |
| Top four | 0.05/0.03, 0.16/0.18, 0.36/0.34, 0.63/0.66, 0.82/0.83, 0.98/0.99 | 1.18 [1.03, 1.37] |
| Relegation | 0.05/0.06, 0.17/0.16, 0.37/0.38, 0.62/0.57, 0.83/0.83, 0.95/0.94 | 0.93 [0.82, 1.08] |

This is the best supported part of the forecast. Limits: most of these seasons also helped choose the spread; automatic promotion rests on 8 league seasons;
play-offs under this season's rule of six clubs have no past season to test on; European places are league positions only, cups are not simulated.
(`10-season.ts`, `11-replays.ts`)

## A6. Consistency

509 matches to play. Grids sum to 1 within 1.4e-5. Win, draw, loss, both teams score, clean sheets, totals and half-time results equal the grid within 6e-5.
Expected goals equal the grid's mean within 0.0053, all of it from the last row, which means "seven or more". No zero in any grid or in 28,169 player lines;
the smallest score chance is 9e-9. The men's goals add to 0.966 of their club's over the season; the rest are own goals and unnamed men.
Eleven men start per side (10.99). Best-player chances add to 1. The ledger's 509 forecasts equal the published ones exactly. `contracts/check.ts` passes.
(`02-consistency.ts`)

# Part B. Is every source used?

**No.** Of 21 raw folders, **9 move the match forecast**, **3 move only player or match statistics**, **1 was the exam**, **2 are the odds yardstick**, **4 serve the
page only**, and **2 are not used**. Effects are losses with the source minus losses without it, everything refitted: **below zero, the source helps**.
"Moved" is the mean change of the home win chance in points. File names are in `engine/src/`.

## Sources that move the match forecast

| Source | Holds, dates, licence | Read at | Moves | Effect on exact-score loss | Verdict |
|---|---|---|---|---|---|
| `nightly/results-archive`, `matches` | English results since 14 August 2010, 2026/27 fixtures; CC BY 4.0 | `data.rs:277`, `:311` | all | without the memory of goals +0.00735 [+0.00587, +0.00883] worse (record, `strict.txt`) | Changes the match forecast |
| `openfootball` | Three divisions since 2010/11; CC0 | `data.rs:294` | all, mostly Championship | Championship 2026/27 -0.00771 [-0.01362, -0.00236]; moved 1.3 | Changes it, helps |
| `football-datasets` | Premier League 1993/94 to 2025/26, shots, corners, cards; PDDL | `data.rs:353`, `lab.rs:52` | matches, statistics | shots and xG together, PL 2012/13 to 2025/26 -0.01199 [-0.01543, -0.00859]; PL shots alone -0.00269 [-0.00471, -0.00066]; seasons 1998 to 2011 as teacher -0.00071 [-0.00152, +0.00005] | Changes it, helps; the old seasons not shown |
| `other-leagues` | Spain, Germany, Italy, France to 2023/24 | `lab.rs:52` | matches, through learned weights | PL to 2025/26 -0.00402 [-0.00640, -0.00160]; Championship -0.00122 [-0.00333, +0.00079] | Changes it, helps the Premier League |
| `understat-rosters`, `shots-1421` | xG per man 2015/16 to 2023/24; 366,000 shots 2014/15 to 2021/22; ODbL | `data.rs:433`, `:397`; `history.rs:152`; `craft.rs:136`; `deadball.rs:125`; `pitch.rs:135` | matches, scorers, ways of scoring, places | both xG files, PL 2012/13 to 2025/26 -0.00238 [-0.00509, +0.00042]; moved 2.1 | Changes it; gain over plain shots not shown |
| `nightly/match-xg` | xG of 423 matches of 2026/27, another project's estimate | `data.rs:373` | matches, table | 2026/27, 423 matches -0.00567 [-0.01506, +0.00435]; moved 2.3, at most 10.9 | Changes it a lot; gain not shown |
| `nightly/manager-spells` | 436 spells since 2010 | `data.rs:385`, `awards.rs` | doubt about a club, manager award | as a fact of its own -0.00001 [-0.00029, +0.00027] (record) | Changes it, by almost nothing |
| `nightly/table` | This season's table and deductions | `outlook.rs:68` | season chances, "nothing left to play for" | England 2025/26 -0.00090 [-0.00324, +0.00133]; four leagues to 2023/24 -0.00107 [-0.00178, -0.00040]; that fact, not the file | Changes it; shown abroad, not in England |
| `transfermarkt`: `player_valuations`, `appearances`, `game_lineups`, `games`, `transfers` | Values to 12 June 2026, line-ups since 2012; CC0 | `facts.rs:49` to `:110`, `history.rs:71` to `:113`, `subs.rs:32`, `health.rs:59` | squad value in matches; starts, minutes, changes | squad value: Championship -0.00192 [-0.00302, -0.00086], PL -0.00153 [-0.00327, +0.00020]; moved 1.2 | Changes it, helps |
| `nightly/squads`, `player-match-xg`; `wikipedia-2627` (CC BY-SA); `fbref-2627` (MIT as labelled) | Squads and totals of 2026/27 | `roster.rs:149`, `:165`, `:184`, `:270` | squad value now; starts, scorers | the published way differs from the tested way by 0.78 points a match on average, 3.6 at most | Changes it; this path never tested |

## Sources that move only players, statistics or awards

| Source | Holds | Read at | Moves | Effect (record) |
|---|---|---|---|---|
| `nightly/goals`, `cards` | Goals and cards since 2010 with minutes | `roster.rs:173`, `:242`; `inplay.rs:68`; `hands.rs`; `world.rs:251` | scorers, bans, cards, match clock | bans on start chances -0.0100 [-0.0113, -0.0085] |
| `transfermarkt/game_events`, `players` | Substitutions, how goals came; birth, height | `subs.rs:45`, `craft.rs:52`, `awards.rs:99` | substitutions, headers, awards | who goes off -0.545 [-0.571, -0.520] |
| `statsbomb` (2015/16), `wyscout-1718` | Every action of two seasons; user agreement, CC BY 4.0 | `events.rs:80`, `:207` to `:250`; `offside.rs:27` | possession, ratings, best player, times | possession held 83% and 93% |
| `injuries` | Absences to 28 September 2026; **no licence stated** | `health.rs:49` (the folder `europe` has no reader in the engine) | chance to be available | with the file -0.0158 [-0.0194, -0.0122], without -0.0135 [-0.0168, -0.0101] |
| `data/moves.json` | Published January moves | `moves.rs:38` | who is there after January | leaving -0.0213 [-0.0294, -0.0131]; reported moves never measured |

## Sources that move no published number

| Source | Class | Evidence |
|---|---|---|
| `nightly/match-weather`, `grounds`, `attendances` | Tested and rejected | weather +0.00013 [-0.00001, +0.00028]; distance +0.00009 [-0.00006, +0.00023]; derby +0.00014 [-0.00000, +0.00028]; full ground +0.00024 [+0.00003, +0.00044], measured from `transfermarkt/games`; the file `attendances` itself has no reader (`ideas.txt`, readers `ideas.rs:23`, `:38`, `:88`). **Correctly left out** |
| Referee, from match reports and `football-datasets` | Tested and rejected for goals | +0.00012 [-0.00008, +0.00031]. For cards and penalties a test was being built during this audit (`officials.rs`) |
| `nightly/referees`, `referee-clubs`; `touchline` | Unused | no reader; no referee is named for coming matches |
| `odds-2526`, `odds-2627` | Yardstick only | `exam.rs:75`. Right as it is |
| `sealed-exam-2` | Exam, spent | read only through the sealed path in `data.rs` |
| `nightly/predictions`, `season-simulation*`, `prediction-record*`, `fixture-difficulty`, `ratings*`, `match-elo`, `power-rankings` | Unused on purpose | other people's forecasts; a test forbids them (`data.rs:576`) |
| Other `nightly` tables (`final-tables`, `form`, `head-to-head`, `goal-times`, `game-state`, `player-percentiles`, `player-similarity`, `player-xg`, `shot-model` and the like) | Unused | no reader; by their headers, summaries of files already read |
| `season-2627` | Cross-check only | `scripts/data/verify-sources.ts:112`, `:209` |
| `transfermarkt`: `club_games`, `competitions`, `countries`, `national_teams` | Unused | `club_games` appears in a test only |
| `tracking`, `players3d`, `kits`, `models` | Page only | scripts in `scripts/data` and `scripts/assets` |

**`data/processed`:** `premier-squads.csv`, `careers-2.csv` (`history.rs:70`, `:110`), `premier-goals.csv`, `big-shots.csv` (`craft.rs:101`, `:135`) and `offsides.csv` (`offside.rs:24`) are
stored extracts of the files above and move player and match output only. `own-shots.json` feeds the page. `engine-export`, `trial*`, `frozen`, `audit` and the run logs are outputs.
Of the lists in `data/`, `clubs.json` names the clubs for every file; `placement`, `player-maps`, `physique`, `photos`, `kits`, `looks`, `formations`, `shapes`, `handling` and `chance-kinds` are for the page.

## On disk, plausible, not tested, in the order to test

1. **How many goals this season has.** No new file is needed. The level of each division moves too slowly (fault 1).
2. **xG without penalties.** `match-xg` has it for 2026/27 and `shots-1421` for 2014/15 to 2021/22. Penalties say little about a side's next match.
3. **Minutes with ten men, and time spent ahead.** Red cards are in `football-datasets` and `nightly/cards` with minutes, goal times in `nightly/goals`. A 0-4 with ten men now counts in full against the side.
4. **Cup and European results** in `transfermarkt/games` as evidence of strength between divisions. Only their effect on tiredness was tested.
5. **The published way of valuing squads** (fault 6), from appearances of past seasons.

Already tested and waiting, not untested: the **named eleven** lowers exact-score loss by 0.0013 [0.0006, 0.0021], as a graph by 0.0022 [0.0014, 0.0029] (record, `nodes.txt`, development seasons).
It needs the team sheet an hour before kick-off, so it cannot improve a forecast made days ahead: the same idea before the sheet gave -0.00021 [-0.00077, +0.00035].

# Faults, by how much they hurt

**1. Too few goals expected in England, most in the Championship.** The level of a division gets extra room to move only once a season (`experts/dynamic.rs:214`, `league_drift` at `:37`), and the grid carries no doubt
about it. Measured: +0.118 goals a match [+0.032, +0.205] over 1,355 matches, +0.266 [+0.064, +0.457] in this season's Championship. Chances for over 2.5 goals there were 48%, 56% happened. Knowing
the right level would have saved 0.013 [-0.007, +0.033] exact-score loss a match there. That is an upper bound, because it uses the answer, and it is not proven by itself. Winners are not affected.
*Reproduce:* `06-goal-level.ts`, `16-power.ts`.

**2. No gain at naming winners is shown in England.** Not a coding fault, but the main limit of the claim. The good result comes from four other leagues. *Reproduce:* `04-score.ts`, `16-power.ts`.

**3. Shots on target changed meaning in 2013/14, and the goal model mixes both.** The source counted 14.2 a match in 2012/13 and 8.9 in 2013/14, for the same goals. One running total turns them into
goals (`experts/dynamic.rs:270`, `:290-294`), so a shot on target was still valued at 0.284 goals in 2025/26 when it was worth 0.328. The builder found this and mended it in `matchstats.rs:141` but not here. Cost
in the three seasons that rely on it, 1,140 Premier League matches: exact score 0.0033 [-0.0002, +0.0069], 1X2 0.0015 [+0.0002, +0.0030]. In 2026/27 the xG file hides it. *Reproduce:* `07-shots-on-target.ts`, `13-target-break.ts`.

**4. This season's xG is scaled by another provider's rate.** `experts/dynamic.rs:265-268` multiplies `nightly` xG by the goals per xG of Understat (0.949 over 2015/16 to 2023/24). The new file needs 1.05 in the Premier League and 1.10 in the Championship.
The fast memory is therefore 0.19 goals a match too low in both; without the file the Championship gap there is -0.02. In the final forecast it explains about 0.04 of fault 1. `coverage.md` says this file is not used. *Reproduce:* `17-level-source.ts`, `09-ablation.ts`.

**5. Start chances and scoring races lean to the middle.** Likely starters start 4 to 9 points more often than said, returning regulars 3 to 10 points less, and the leading scorer wins 12 points more often. Source: `lineups.rs` (`start`), `race.rs:29`. *Reproduce:* `15-players.ts`.

**6. Squad value is tested one way and published another.** Tests use `model.rs:154`; the published Premier League chances use `world.rs:111`, with today's squads and a stand-in for promoted clubs. The difference moves a match by 0.78 points on average and 3.6 at most
(Coventry City v Leeds United). The published way was never scored on a past match. *Reproduce:* `12-squad-value.ts`.

**7. `coverage.md` is wrong on two sources and out of date on others** (weather, grounds, crowds, travel, kick-off time, goalkeeper, age, captain). Claims 12 to 14 above. A reader is told that an outside estimate is not used when it moves this season's chances by up to 11 points.

**8. Very small chances look more exact than they are.** `season.json` gives Arsenal's relegation as 2.25e-10 with a range of 8.6e-11 to 5.8e-10. That range is simulation error only. No history can check such a number; the file's own limits say so, the range does not.

**9. Level finals in the builder's season test.** `coverage.rs:85` orders final tables by points alone. Two of 93 titles and 12 relegation lines were level on points, so a wrong club may be credited there. It affects the test, not the forecast.
This audit ordered them by points, goal difference and goals. *Reproduce:* `11-replays.ts`.

**Not measured, seen in the code:** past points deductions are ignored when "nothing left to play for" is learned (`facts.rs:280`) but used when it is published; moves and long injuries do not change a club's strength, which the file's limits state.

# Measured and inferred

**Measured:** every number not marked "record". **Inferred:** that a slow goal level causes fault 1 (the size is measured, the cause is read from the code, and xG scaling explains only part); that the gain abroad does not fully carry over to England (1.9 to 2.5 standard errors);
that scaling start chances to eleven men repairs part of fault 5; that unread `nightly` tables hold nothing new (judged by their headers).
Many comparisons were made here, and none was corrected for their number. A single p of 0.02 to 0.04 should not be leaned on. Fault 1 rests on several events and on 64 league seasons, not on one test.

# How to run it again

The engine copy in `audit/engine-copy` equals the source of 06:44 on 26 December plus switches that remove a source or destroy the future. It writes only to `audit/results`. Line numbers above were read at about 07:00; other people were editing files outside the frozen model at the time.

```
cd audit/engine-copy && CARGO_TARGET_DIR=<own folder> cargo build --release --offline -j3 && cd ..
CARGO_TARGET_DIR=<own folder> zsh scripts/01-dumps.sh        # all forecasts, and one run without each source
CARGO_TARGET_DIR=<own folder> zsh scripts/03-leak-runs.sh    # destroyed futures, squad values, replayed seasons
CARGO_TARGET_DIR=<own folder> zsh scripts/04b-extra-runs.sh  # the shot count mended, match statistics
CARGO_TARGET_DIR=<own folder> zsh scripts/04c-player-runs.sh # start chances, scoring races
cd .. && bun audit/scripts/04-score.ts                       # and 02, 05 to 17 the same way
```

Results are in `audit/results/` under the script's number. `hash-check-start.txt` and `hash-check-end.txt` hold the checks of the frozen model. For a few minutes two of this audit's runs overlapped and used six threads instead of the agreed three; one was paused when it was noticed.
