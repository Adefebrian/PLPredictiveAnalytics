# Is it overfitted? All tables

Written 21:33 WIB on 26 December 2026. Every number here was printed by `engine unseen`, `unseen-dealt`, `unseen-men`, `unseen-men-dealt` and copied by a script from `data/processed/audit/unseen*.txt`.

The short version is `overfitting.md`.

## How it was done

| | Tuned on | Unseen |
|---|---|---|
| Leagues | England (two divisions), Spain, Germany, Italy, France | the nine above, from Transfermarkt files no model here had opened before 26 December 2026 |
| Seasons | 2014/15 to 2024/25 (2023/24 abroad): every setting was chosen looking at them | 2014/15 to 2025/26: nothing was chosen on them |
| Fitting | before each season, on earlier seasons only | the same recipe, unchanged, refitted before each season on all fourteen leagues |

- *Gain* is the loss with the layer less the loss without it. **Below zero is better.** The loss is that of the exact score unless it says otherwise. Intervals are 95% and let matches of one league and week go together.
- The spent exams (England 2025/26, the other four after 2023/24) were not opened. Their old results are in `exam-log.md`.
- **Unseen does not mean the same sport.** These leagues are smaller, have fewer clubs, and no shots on file. A layer can lose there for that reason and still be right for England.
- The proof chooses nothing. One look, no setting changed after it. Faults of the count found on the way are listed at the end.

## Goal model, layer by layer

| Layer | Tuned on: 5 leagues, 22,329 matches | Unseen: 9 leagues, 26,364 matches | Unseen, win-draw-loss | Unseen leagues, seasons with a gain |
|---|---|---|---|---|
| Everything against the average of each league | -0.13439 [-0.14235, -0.12643] | -0.15146 [-0.15925, -0.14366] | -0.10426 [-0.10960, -0.09892] | - |
| Everything against version 0 (Dixon-Coles) | -0.01794 [-0.02067, -0.01520] | -0.01381 [-0.01607, -0.01156] | -0.00735 [-0.00882, -0.00587] | - |
| Slow memory of goals | -0.00500 [-0.00650, -0.00351] | -0.00101 [-0.00181, -0.00021] | +0.00034 [-0.00014, +0.00082] | 6 of 9, 10 of 12 |
| Fast memory (shots on target; goals where there are none) | -0.00621 [-0.00774, -0.00467] | -0.00132 [-0.00220, -0.00044] | -0.00126 [-0.00192, -0.00061] | 8 of 9, 10 of 12 |
| Squad value | -0.00195 [-0.00285, -0.00106] | -0.00259 [-0.00343, -0.00174] | -0.00239 [-0.00300, -0.00178] | 8 of 9, 12 of 12 |
| Nothing left to play for | -0.00267 [-0.00384, -0.00151] | -0.00159 [-0.00225, -0.00093] | -0.00052 [-0.00085, -0.00019] | 7 of 9, 12 of 12 |
| Boosted trees | -0.00140 [-0.00226, -0.00053] | -0.00212 [-0.00286, -0.00138] | -0.00028 [-0.00068, +0.00011] | 8 of 9, 12 of 12 |
| Goal counts narrower than chance | -0.00063 [-0.00101, -0.00026] | -0.00046 [-0.00077, -0.00015] | -0.00008 [-0.00020, +0.00003] | 7 of 9, 8 of 12 |
| Team-sheet step (152, not in the published forecast) | -0.00321 [-0.00455, -0.00186] | -0.00363 [-0.00481, -0.00246] | -0.00213 [-0.00301, -0.00126] | 12 of 12 |

The first two rows compare the whole; each other row takes one layer out and refits. The team-sheet step is on the matches with both elevens on file: 17,730 and 24,813.

### Season by season, in thousandths of loss (2014/15 to 2025/26)

| Layer | Leagues | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 | 22 | 23 | 24 | 25 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Slow memory of goals | tuned | -10.4 | -6.5 | -5.2 | -8.7 | -3.4 | -5.3 | -2.9 | -1.8 | -1.1 | -6.4 | -5.4 | - |
| Slow memory of goals | unseen | -0.9 | -1.1 | -2.7 | -3.5 | -1.5 | -0.7 | -1.4 | -0.6 | -0.3 | +2.2 | -1.8 | +0.1 |
| Fast memory | tuned | -2.5 | -4.3 | -7.9 | -5.8 | -12.3 | -5.7 | -4.0 | -6.8 | -9.1 | -3.9 | -7.3 | - |
| Fast memory | unseen | -3.2 | -2.5 | -0.7 | -0.6 | -1.2 | -0.8 | +1.7 | -2.6 | -3.7 | -2.4 | +2.7 | -2.4 |
| Squad value | tuned | +1.4 | +0.0 | -3.8 | -2.3 | +1.1 | -1.9 | -4.3 | -2.0 | -2.3 | -3.7 | -3.7 | - |
| Squad value | unseen | -2.1 | -2.9 | -1.9 | -2.1 | -4.3 | -1.5 | -2.1 | -1.8 | -4.4 | -3.4 | -3.3 | -1.1 |
| Nothing left to play for | tuned | -6.2 | -3.4 | -6.0 | -3.6 | -2.6 | -1.8 | -2.4 | -1.7 | +0.9 | -1.7 | -2.4 | - |
| Nothing left to play for | unseen | -1.5 | -2.8 | -1.9 | -0.5 | -1.3 | -0.2 | -0.6 | -2.6 | -2.7 | -2.0 | -1.7 | -1.2 |
| Boosted trees | tuned | +1.4 | -0.9 | -2.0 | -2.8 | -3.7 | -2.2 | -1.4 | -1.1 | -1.7 | -0.3 | -1.0 | - |
| Boosted trees | unseen | -1.3 | -1.6 | -1.9 | -0.4 | -3.1 | -2.9 | -2.0 | -3.1 | -3.4 | -0.6 | -2.3 | -3.0 |
| Goal counts narrower than chance | tuned | +0.0 | -1.1 | -0.7 | -0.1 | -0.8 | -0.7 | -0.7 | -0.2 | -0.0 | -1.3 | -2.5 | - |
| Goal counts narrower than chance | unseen | +0.4 | +0.5 | +0.2 | -0.4 | -0.8 | -0.8 | -0.4 | -1.1 | +0.2 | -0.9 | -1.1 | -1.4 |
| Team-sheet step | tuned | -1.5 | -4.5 | -1.8 | -5.0 | -3.7 | -0.0 | -3.4 | -1.7 | -6.5 | -2.1 | -10.9 | - |
| Team-sheet step | unseen | -1.7 | -2.2 | -8.8 | -5.1 | -3.3 | -6.6 | -4.4 | -0.5 | -0.9 | -3.9 | -1.9 | -4.6 |

Unseen, all six layers together have 72 season cells; 64 are below zero. Squad value, nothing left to play for, the trees and the team-sheet step gain in every one of the twelve seasons.

### Several seeds

Only two parts use chance numbers. Five sets of copies each:

| Part | Copies | Tuned | Unseen |
|---|---|---|---|
| Boosted trees | as used | -0.00140 [-0.00226, -0.00053] | -0.00212 [-0.00286, -0.00138] |
| | seed set 1 | -0.00140 [-0.00226, -0.00054] | -0.00208 [-0.00281, -0.00135] |
| | seed set 2 | -0.00142 [-0.00229, -0.00055] | -0.00209 [-0.00283, -0.00136] |
| | seed set 3 | -0.00150 [-0.00237, -0.00063] | -0.00209 [-0.00282, -0.00136] |
| | seed set 4 | -0.00152 [-0.00239, -0.00065] | -0.00208 [-0.00282, -0.00135] |
| Team-sheet step | as used | -0.00321 [-0.00455, -0.00186] | -0.00363 [-0.00481, -0.00246] |
|  | seed set 1 | -0.00295 [-0.00427, -0.00162] | -0.00337 [-0.00454, -0.00219] |
|  | seed set 2 | -0.00298 [-0.00429, -0.00168] | -0.00346 [-0.00462, -0.00230] |
|  | seed set 3 | -0.00292 [-0.00427, -0.00158] | -0.00347 [-0.00464, -0.00230] |
|  | seed set 4 | -0.00276 [-0.00410, -0.00142] | -0.00340 [-0.00457, -0.00222] |

## Players

| Layer | Tuned on | Unseen |
|---|---|---|
| Starts: when he last played, on top of season totals | -0.0300 [-0.0334, -0.0266] (81,517) | -0.0383 [-0.0396, -0.0371] (736,402) |
| Starts: injury model | -0.0027 [-0.0032, -0.0022] (81,517) | -0.0007 [-0.0009, -0.0005] (736,402) |
| Starts: injury file (Premier League only) | -0.0002 [-0.0002, -0.0001] (81,517) | -0.0000 [-0.0000, +0.0000] (736,402) |
| Starts: who may leave in January | -0.0003 [-0.0004, -0.0002] (81,517) | -0.0005 [-0.0006, -0.0005] (736,402) |
| Starts: next match told apart from later ones | -0.0022 [-0.0027, -0.0017] (81,517) | -0.0029 [-0.0031, -0.0027] (736,402) |
| Starts: a side adds up to ten outfield men | -0.0002 [-0.0005, +0.0002] (81,517) | +0.0015 [+0.0013, +0.0018] (736,402) |
| Starts: all steps against season totals | -0.0355 [-0.0394, -0.0316] (81,517) | -0.0410 [-0.0424, -0.0395] (736,402) |
| Leaves in January, against one rate for all | -0.0217 [-0.0299, -0.0135] (3,331) | -0.0057 [-0.0084, -0.0030] (35,673) |
| Changes: when, a side | -0.6123 [-0.6638, -0.5607] (1,491) | -0.6338 [-0.6491, -0.6185] (17,066) |
| Changes: how many at once, a side | -0.1665 [-0.1985, -0.1346] (1,491) | -0.2494 [-0.2608, -0.2380] (17,066) |
| Changes: who goes off, a side | -1.9454 [-2.0205, -1.8702] (1,491) | -2.0852 [-2.1122, -2.0583] (17,066) |
| Changes: who comes on, a side | -2.6532 [-2.8403, -2.4661] (1,491) | -2.2759 [-2.3254, -2.2264] (17,066) |
| Who scored: his record against his position | -0.0619 [-0.0681, -0.0557] (9,378) | -0.0604 [-0.0628, -0.0579] (56,913) |
| Who set it up: his record against his position | -0.0703 [-0.0780, -0.0626] (7,192) | -0.0579 [-0.0610, -0.0548] (44,657) |

In brackets the number of cases: men and matches, men, sides, or goals. Tuned is the Premier League 2019/20 to 2024/25 (changes 2023/24 on, goals 2016/17 on); unseen the nine leagues 2017/18 to 2025/26.

- **A side adds up to ten**: this rule makes the eleven of a forecast consistent. On the nine leagues it costs +0.0015, because their squad lists miss men and the rule hands their places to others. In England it was level.
  It stays: without it a side starts with ten or twelve men.
- **January**: the gain is real but a quarter of what England showed, and the law is too sure there (slope 0.62).
- The Premier League's own later correction of start chances by formation (121, 129) needs places the nine leagues do not have; it was judged in England only.

### By season

| Layer | Leagues | By season |
|---|---|---|
| Starts, all steps | tuned | 2019: -0.0345  2020: -0.0329  2021: -0.0366  2022: -0.0333  2023: -0.0422  2024: -0.0329 |
| Starts, all steps | unseen | 2017: -0.0441  2018: -0.0439  2019: -0.0422  2020: -0.0436  2021: -0.0360  2022: -0.0406  2023: -0.0384  2024: -0.0392  2025: -0.0408 |
| Leaves in January | tuned | 2019: -0.0066  2020: -0.0188  2021: -0.0253  2022: -0.0016  2023: -0.0473  2024: -0.0273 |
| Leaves in January | unseen | 2017: -0.0050  2018: -0.0055  2019: -0.0111  2020: -0.0063  2021: -0.0118  2022: +0.0105  2023: -0.0146  2024: -0.0073  2025: -0.0007 |
| Changes: when | tuned | 2023: -0.5609  2024: -0.6651 |
| Changes: when | unseen | 2022: -0.5988  2023: -0.5936  2024: -0.6641  2025: -0.6810 |
| Changes: how many | tuned | 2023: -0.1148  2024: -0.2198 |
| Changes: how many | unseen | 2022: -0.1987  2023: -0.2181  2024: -0.2744  2025: -0.3090 |
| Who goes off | tuned | 2023: -1.8128  2024: -2.0817 |
| Who goes off | unseen | 2022: -2.0055  2023: -2.0387  2024: -2.1869  2025: -2.1128 |
| Who comes on | tuned | 2023: -2.5109  2024: -2.7996 |
| Who comes on | unseen | 2022: -2.1191  2023: -2.1484  2024: -2.3968  2025: -2.4479 |
| Who scored | Premier League | 2016: -0.0856  2017: -0.0670  2018: -0.0523  2019: -0.0640  2020: -0.0746  2021: -0.0517  2022: -0.0537  2023: -0.0411  2024: -0.0712 |
| Who scored | the other known leagues | 2016: -0.0720  2017: -0.0744  2018: -0.0639  2019: -0.0735  2020: -0.0736  2021: -0.0652  2022: -0.0623  2023: -0.0632 |
| Who scored | unseen | 2016: -0.0665  2017: -0.0674  2018: -0.0624  2019: -0.0625  2020: -0.0615  2021: -0.0617  2022: -0.0554  2023: -0.0528  2024: -0.0534  2025: -0.0616 |
| Who set it up | Premier League | 2016: -0.0703  2017: -0.0681  2018: -0.0758  2019: -0.0711  2020: -0.0854  2021: -0.0618  2022: -0.0560  2023: -0.0614  2024: -0.0820 |
| Who set it up | the other known leagues | 2016: -0.0677  2017: -0.0784  2018: -0.0604  2019: -0.0583  2020: -0.0759  2021: -0.0798  2022: -0.0692  2023: -0.0571 |
| Who set it up | unseen | 2016: -0.0716  2017: -0.0655  2018: -0.0598  2019: -0.0684  2020: -0.0610  2021: -0.0647  2022: -0.0501  2023: -0.0423  2024: -0.0451  2025: -0.0529 |

## Results dealt out at random

Every result of a league's season goes to another match of the same season, everything else stays; the whole model is learned and judged on that. Whatever gains here would be broken.

| Part | Leagues | Deal 1 | Deal 2 | Deal 3 |
|---|---|---|---|---|
| Everything against the running average of each league | tuned | +0.00325 [+0.00192, +0.00458] | +0.00292 [+0.00171, +0.00412] | +0.00300 [+0.00176, +0.00424] |
|  | unseen | +0.00383 [+0.00261, +0.00505] | +0.00166 [+0.00050, +0.00281] | +0.00209 [+0.00089, +0.00330] |
| Slow memory of goals | tuned | +0.00044 [-0.00039, +0.00127] | +0.00006 [-0.00074, +0.00085] | +0.00005 [-0.00069, +0.00079] |
|  | unseen | -0.00026 [-0.00086, +0.00033] | -0.00064 [-0.00123, -0.00004] | -0.00032 [-0.00090, +0.00026] |
| Fast memory | tuned | +0.00002 [-0.00049, +0.00053] | +0.00015 [-0.00026, +0.00055] | -0.00031 [-0.00071, +0.00009] |
|  | unseen | +0.00019 [-0.00011, +0.00049] | -0.00016 [-0.00043, +0.00012] | -0.00003 [-0.00027, +0.00021] |
| Squad value | tuned | +0.00020 [-0.00037, +0.00078] | +0.00016 [-0.00040, +0.00071] | +0.00008 [-0.00041, +0.00057] |
|  | unseen | +0.00044 [+0.00006, +0.00082] | +0.00006 [-0.00026, +0.00037] | -0.00005 [-0.00037, +0.00028] |
| Nothing left to play for | tuned | +0.00038 [-0.00001, +0.00076] | +0.00028 [+0.00003, +0.00053] | +0.00033 [-0.00002, +0.00068] |
|  | unseen | +0.00020 [-0.00012, +0.00052] | +0.00017 [-0.00008, +0.00042] | +0.00031 [+0.00008, +0.00055] |
| Goal counts narrower than chance | tuned | +0.00000 [+0.00000, +0.00000] | +0.00000 [+0.00000, +0.00000] | +0.00000 [+0.00000, +0.00000] |
|  | unseen | +0.00000 [+0.00000, +0.00000] | +0.00000 [+0.00000, +0.00000] | +0.00000 [+0.00000, +0.00000] |
| Boosted trees, see below | tuned | -0.00498 [-0.00640, -0.00355] | -0.00491 [-0.00629, -0.00354] | -0.00582 [-0.00723, -0.00442] |
|  | unseen | -0.00618 [-0.00752, -0.00483] | -0.00665 [-0.00798, -0.00532] | -0.00633 [-0.00765, -0.00501] |
| Team-sheet step | tuned | +0.00090 [+0.00026, +0.00154] | +0.00042 [-0.00019, +0.00103] | +0.00079 [+0.00030, +0.00127] |
|  | unseen | +0.00020 [-0.00030, +0.00070] | +0.00109 [+0.00049, +0.00169] | +0.00063 [+0.00013, +0.00114] |

- **The whole gains nothing** against the plain running average of a league; it is a little worse, as it must be when there is nothing to learn.
- **The trees seem to gain.** They are measured against the same model without them. In a shuffled world the memories hold only noise, and the trees take that noise back out, which looks like a gain
  while the whole still loses. So part of what the trees do is tidying. A control was tried, two learned numbers that draw the rates to the average: on real results the trees beat it (tuned -0.00195 [-0.00282, -0.00108], unseen -0.00213 [-0.00290, -0.00135]), but in the
  shuffled world they beat it too, so it settles nothing. The gain on unseen matches is real; how much of it is football and how much is tidying is **not known**.
- **The slow memory** shows -0.0003 to -0.0006 on the unseen leagues with shuffled results, and -0.0010 with real ones. Its own gain there is thin.
- Goal counts narrower than chance come out as exactly nothing: with shuffled results the fit chooses no narrowing.
- Shuffled elevens instead of shuffled results give the team-sheet step -0.00046 [-0.00099, +0.00006]: not a gain, but up to a tenth of its number may be tidying too.

For the players, what happened is dealt out among the men of a side or a league day:

| Part | Leagues | Deal 1 | Deal 2 | Deal 3 |
|---|---|---|---|---|
| Leaves in January | tuned | -0.0003 [-0.0011, +0.0005] | +0.0012 [+0.0006, +0.0019] | +0.0011 [+0.0001, +0.0021] |
|  | unseen | +0.0003 [+0.0000, +0.0006] | +0.0001 [-0.0002, +0.0003] | +0.0003 [+0.0000, +0.0006] |
| Who goes off | tuned | +0.0007 [-0.0009, +0.0022] | +0.0016 [-0.0000, +0.0032] | +0.0012 [-0.0011, +0.0036] |
|  | unseen | +0.0003 [-0.0002, +0.0008] | +0.0010 [+0.0004, +0.0016] | +0.0011 [+0.0004, +0.0018] |
| Who comes on | tuned | +0.0019 [-0.0001, +0.0040] | +0.0015 [-0.0001, +0.0032] | +0.0023 [+0.0007, +0.0039] |
|  | unseen | +0.0009 [+0.0002, +0.0015] | +0.0007 [+0.0000, +0.0013] | +0.0012 [+0.0006, +0.0018] |
| Who scored | tuned | +0.0200 [+0.0157, +0.0242] | +0.0199 [+0.0160, +0.0238] | +0.0197 [+0.0153, +0.0240] |
|  | unseen | +0.0215 [+0.0198, +0.0232] | +0.0197 [+0.0181, +0.0214] | +0.0197 [+0.0180, +0.0214] |
| Who set it up | tuned | +0.0249 [+0.0196, +0.0301] | +0.0258 [+0.0209, +0.0307] | +0.0250 [+0.0198, +0.0302] |
|  | unseen | +0.0270 [+0.0248, +0.0291] | +0.0250 [+0.0229, +0.0270] | +0.0256 [+0.0235, +0.0278] |
| Starts, largest move of any step | tuned | +0.0000 [-0.0000, +0.0000] | +0.0000 [-0.0000, +0.0000] | -0.0000 [-0.0000, +0.0000] |
|  | unseen | +0.0000 [-0.0000, +0.0000] | +0.0000 [-0.0000, +0.0000] | +0.0000 [-0.0000, +0.0000] |

Records of goals even harm when goals are dealt out at random (+0.02), and gain 0.06 when they are real.

## Are the chances right?

All on matches or men the forecast had not seen on its morning. *More than luck*: the average miss is larger than in 95 of 100 drawn worlds where the chances are exactly right.

| Chance | Leagues | Cases | Said | Happened | Gap, said less happened (95%) | Slope (1 is right) | Average miss of ten groups; by luck alone |
|---|---|---|---|---|---|---|---|
| Home win | tuned | 22,329 | 0.4388 | 0.4405 | -0.0017 [-0.0078, +0.0044] | 0.966 [0.927, 1.005] | 0.0054; 0.0029 to 0.0102 |
|  | unseen | 26,364 | 0.4383 | 0.4419 | -0.0036 [-0.0092, +0.0020] | 0.987 [0.952, 1.021] | 0.0065; 0.0032 to 0.0095 |
| Draw | tuned | 22,329 | 0.2509 | 0.2542 | -0.0033 [-0.0090, +0.0025] | 1.067 [0.944, 1.191] | 0.0048; 0.0011 to 0.0071 |
|  | unseen | 26,364 | 0.2452 | 0.2500 | -0.0048 [-0.0100, +0.0004] | 1.096 [0.992, 1.201] | 0.0079; 0.0012 to 0.0074 **more than luck** |
| Away win | tuned | 22,329 | 0.3103 | 0.3053 | +0.0049 [-0.0008, +0.0107] | 0.997 [0.956, 1.038] | 0.0054; 0.0031 to 0.0095 |
|  | unseen | 26,364 | 0.3165 | 0.3081 | +0.0084 [+0.0032, +0.0136] | 0.982 [0.947, 1.017] | 0.0118; 0.0031 to 0.0093 **more than luck** |
| Over 2.5 goals | tuned | 22,329 | 0.5118 | 0.5134 | -0.0015 [-0.0080, +0.0050] | 0.971 [0.895, 1.047] | 0.0042; 0.0023 to 0.0106 |
|  | unseen | 26,364 | 0.5056 | 0.5116 | -0.0060 [-0.0121, +0.0000] | 0.964 [0.893, 1.034] | 0.0064; 0.0019 to 0.0083 |
| Both score | tuned | 22,329 | 0.5192 | 0.5245 | -0.0054 [-0.0120, +0.0013] | 0.992 [0.872, 1.111] | 0.0058; 0.0015 to 0.0096 |
|  | unseen | 26,364 | 0.5018 | 0.5096 | -0.0077 [-0.0138, -0.0016] | 0.960 [0.863, 1.057] | 0.0089; 0.0018 to 0.0080 **more than luck** |
| Home clean sheet | tuned | 22,329 | 0.3161 | 0.3143 | +0.0018 [-0.0043, +0.0080] | 0.966 [0.908, 1.024] | 0.0054; 0.0024 to 0.0097 |
|  | unseen | 26,364 | 0.3246 | 0.3245 | +0.0000 [-0.0055, +0.0056] | 0.979 [0.931, 1.027] | 0.0066; 0.0025 to 0.0087 |
| Away clean sheet | tuned | 22,329 | 0.2387 | 0.2325 | +0.0062 [+0.0009, +0.0115] | 0.970 [0.911, 1.030] | 0.0076; 0.0020 to 0.0088 |
|  | unseen | 26,364 | 0.2482 | 0.2385 | +0.0097 [+0.0048, +0.0147] | 0.999 [0.949, 1.048] | 0.0099; 0.0023 to 0.0084 **more than luck** |
| Comes on | tuned | 17,387 | 0.1323 | 0.1358 | -0.0035 [-0.0071, +0.0001] | 1.074 [1.012, 1.136] | 0.0079; 0.0025 to 0.0079 **more than luck** |
|  | unseen | 177,922 | 0.1363 | 0.1437 | -0.0074 [-0.0086, -0.0062] | 1.028 [1.009, 1.047] | 0.0090; 0.0008 to 0.0026 **more than luck** |
| Leaves in January | tuned | 3,331 | 0.0514 | 0.0642 | -0.0128 [-0.0209, -0.0048] | 0.896 [0.717, 1.074] | 0.0134; 0.0031 to 0.0108 **more than luck** |
|  | unseen | 35,673 | 0.0523 | 0.0657 | -0.0134 [-0.0159, -0.0109] | 0.615 [0.568, 0.663] | 0.0142; 0.0009 to 0.0038 **more than luck** |
| Scores, said before the match | tuned | 17,387 | 0.0511 | 0.0484 | +0.0027 [-0.0004, +0.0057] | 1.071 [0.987, 1.155] | 0.0046; 0.0016 to 0.0054 |
|  | unseen | 177,922 | 0.0483 | 0.0468 | +0.0014 [+0.0005, +0.0024] | 1.064 [1.040, 1.088] | 0.0030; 0.0005 to 0.0016 **more than luck** |
| Sets one up, said before the match | tuned | 17,387 | 0.0404 | 0.0380 | +0.0023 [-0.0006, +0.0053] | 1.104 [0.995, 1.213] | 0.0049; 0.0010 to 0.0046 **more than luck** |
|  | unseen | 177,922 | 0.0394 | 0.0378 | +0.0016 [+0.0008, +0.0025] | 1.045 [1.014, 1.076] | 0.0019; 0.0004 to 0.0014 **more than luck** |
| Starts, 2 to 15 matches ahead | tuned | 64,587 | 0.4107 | 0.3965 | +0.0142 [+0.0117, +0.0168] | 1.012 [0.986, 1.039] | 0.0147; 0.0023 to 0.0059 **more than luck** |
|  | unseen | 564,444 | 0.4019 | 0.3749 | +0.0270 [+0.0255, +0.0285] | 0.955 [0.945, 0.965] | 0.0271; 0.0008 to 0.0019 **more than luck** |
| Starts, next match | tuned | 16,930 | 0.4121 | 0.4086 | +0.0035 [+0.0022, +0.0049] | 1.153 [1.094, 1.211] | 0.0263; 0.0044 to 0.0106 **more than luck** |
|  | unseen | 171,958 | 0.4000 | 0.3933 | +0.0067 [+0.0058, +0.0076] | 1.031 [1.014, 1.049] | 0.0120; 0.0012 to 0.0031 **more than luck** |

What the groups look like on unseen leagues, said / happened:

| Chance | Said / happened, in groups |
|---|---|
| Home win | 0.0414/0.0741, 0.0777/0.0957, 0.1529/0.1528, 0.2533/0.2638, 0.3525/0.3603, 0.4477/0.4488, 0.5459/0.5360, 0.6682/0.6718, 0.8147/0.8251, 0.9215/0.9231 |
| Draw | 0.0398/0.0488, 0.0820/0.0807, 0.1609/0.1515, 0.2611/0.2688, 0.3098/0.3172 |
| Away win | 0.0162/0.0179, 0.0365/0.0303, 0.0751/0.0722, 0.1535/0.1625, 0.2517/0.2367, 0.3460/0.3361, 0.4456/0.4250, 0.5470/0.5307, 0.6696/0.6720, 0.7948/0.7767 |
| Over 2.5 | 0.2874/0.2759, 0.3693/0.3762, 0.4541/0.4600, 0.5448/0.5527, 0.6474/0.6498, 0.7927/0.7764 |
| Both score | 0.2827/0.2500, 0.3714/0.3643, 0.4606/0.4735, 0.5410/0.5471, 0.6240/0.6205 |
| Starts, next match | 0.0016/0.0016, 0.0059/0.0093, 0.0145/0.0144, 0.0340/0.0305, 0.0725/0.0639, 0.1491/0.1222, 0.2462/0.2079, 0.3497/0.3240, 0.4521/0.4381, 0.5515/0.5552, 0.6768/0.6916, 0.8313/0.8309, 0.9215/0.8973 |
| Scores | 0.0009/0.0008, 0.0053/0.0040, 0.0148/0.0151, 0.0330/0.0299, 0.0710/0.0648, 0.1387/0.1380, 0.2375/0.2595, 0.3374/0.3668, 0.4361/0.3694, 0.5323/0.4091 |

- With 26,364 matches a miss of one point is already "more than luck". None of the match chances misses by more than 1.2 points on average.
- **Starts further ahead** are told 2.7 points too often on unseen leagues (1.4 in the Premier League): men leave a squad in ways no rule here sees.
- The start slope of 1.15 in the Premier League is from before correction 129, which is part of version 3 and cannot be run on the nine leagues.

## Final points

88 league seasons of the nine leagues in which every club met every other once at home and once away:

| Forecast | Made | Average miss, points | 90% range held |
|---|---|---|---|
| version 0 | before a ball is kicked | 5.322 | 77.4% |
| version 0 | on 1 November | 3.729 | 81.8% |
| version 0 | on 26 December | 2.941 | 84.3% |
| version 0 | on 1 March | 2.045 | 87.0% |
| version 3.1 | before a ball is kicked | 4.860 | 89.1% |
| version 3.1 | on 1 November | 3.518 | 89.1% |
| version 3.1 | on 26 December | 2.826 | 88.1% |
| version 3.1 | on 1 March | 1.986 | 88.9% |

- All dates together, version 3.1: 50% range holds 49.4%, 80% 79.4%, 90% 88.8%. Version 0: 50% range holds 42.9%, 80% 71.6%, 90% 82.6%.
- Miss of version 3.1 less that of version 0 (CRPS, points): -0.2119 [-0.2603, -0.1634]; it is smaller in 11 of 12 seasons (2014: -0.4849  2015: -0.2271  2016: -0.1860  2017: -0.1969  2018: -0.2384  2019: +0.0026  2020: -0.1747  2021: -0.1361  2022: -0.3108  2023: -0.2910  2024: -0.1789  2025: -0.1583).
- Doubt about the strengths of clubs, against none: -0.0264 [-0.0378, -0.0150].

## The goal race

| Race | Leagues | On | Races | Leader given | Finished top, a shared top split | Gap (95%) |
|---|---|---|---|---|---|---|
| goals | known | 1 November | 45 | 0.451 | 0.563 | -0.1117 [-0.2198, -0.0036] |
| goals | known | 26 December | 45 | 0.570 | 0.685 | -0.1156 [-0.2101, -0.0211] |
| goals | known | 1 March | 45 | 0.721 | 0.789 | -0.0675 [-0.1565, +0.0214] |
| goals | unseen | 1 November | 88 | 0.412 | 0.451 | -0.0391 [-0.1273, +0.0491] |
| goals | unseen | 26 December | 88 | 0.544 | 0.545 | -0.0011 [-0.0817, +0.0794] |
| goals | unseen | 1 March | 88 | 0.720 | 0.761 | -0.0417 [-0.1095, +0.0261] |
| assists | known | 1 November | 45 | 0.322 | 0.441 | -0.1188 [-0.2436, +0.0060] |
| assists | known | 26 December | 45 | 0.421 | 0.530 | -0.1083 [-0.2321, +0.0156] |
| assists | known | 1 March | 45 | 0.611 | 0.685 | -0.0742 [-0.1894, +0.0409] |
| assists | unseen | 1 November | 88 | 0.384 | 0.372 | +0.0126 [-0.0711, +0.0964] |
| assists | unseen | 26 December | 88 | 0.500 | 0.480 | +0.0200 [-0.0623, +0.1023] |
| assists | unseen | 1 March | 88 | 0.683 | 0.709 | -0.0262 [-0.0947, +0.0423] |

On the leagues the race was built on, leaders finished top more often than told. **On 88 races nobody had looked at they did not**: the gap of 26 December is not shown to be a fault, and nothing was changed. A setting that gave leaders more (153) won nothing on those races, -0.019 [-0.072, +0.034], and made the men's own totals worse, +0.109 [+0.087, +0.131].

## What this cannot prove

| Part | Why |
|---|---|
| The Championship | no second division among the unseen leagues. Known faults there: `loopholes.md` |
| Shots on target in the fast memory | the nine leagues have none; removal costs +0.00555 [+0.00441, +0.00669] on leagues it was built on |
| Chances per man (expected goals), assists from expected assists | Premier League only, 2015/16 to 2023/24 |
| Counts of a match, possession, ratings, formation, places on the pitch | English or two old seasons only |
| Season chances such as the title | 88 seasons are too few to tell a better title chance from the plain one: -0.0127 [-0.0645, +0.0391] |
| That all this holds in 2026/27 | only the matches to come can say so: `ledger.md` |

## Faults of the proof itself, found and mended before this was written

1. Men in the list "scores before the match" were not sorted, so matches were cut in pieces and the chance came out as 0.41 instead of 0.05.
2. In the shuffled test of players the weights were learned on dealt outcomes but judged on real ones, which gave gains of 0.0005 to 0.02 from nothing. Now both are dealt.
3. Shared first places in the goal race were counted whole for the leader while his chance splits them.

## To run it again

From `engine/`, one at a time, two to six minutes each:

    export ENGINE_THREADS=5 RAYON_NUM_THREADS=5
    ./target/release/engine unseen 4                 # goal model, four further seed sets
    ./target/release/engine unseen-dealt 1           # results dealt out, any number as the deal
    ./target/release/engine unseen-men               # players, final points, race
    ./target/release/engine unseen-men-dealt 1
