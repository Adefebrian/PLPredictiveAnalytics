# What was tried

Rule: a change stays only if the 95% interval of its gain excludes zero, on forecasts
made each morning from earlier rows only. Matches are resampled in weekly blocks.
Premier League 2015/16 to 2024/25 and Championship 2015/16 and 2019/20 to 2024/25:
7,664 matches. Lower loss is better.

Repeat with `./target/release/engine ladder` and `./target/release/engine experts`.

## The match model, in the order tried

| Candidate | Champion it met | 1X2 log loss change (95%) | Exact-score change (95%) | Decision |
|---|---|---|---|---|
| cross-division Elo | reference (v0) | -0.00451 [-0.00737, -0.00156] | -0.00489 [-0.00990, +0.00040] | kept |
| dynamic strengths, goals | cross-division Elo | -0.00202 [-0.00406, -0.00003] | -0.00231 [-0.00710, +0.00255] | kept |
| dynamic strengths, chances | dynamic strengths, goals | -0.00249 [-0.00415, -0.00081] | -0.00617 [-0.00897, -0.00342] | kept |
| trees over context | dynamic strengths, chances | -0.00052 [-0.00185, +0.00082] | -0.00386 [-0.00677, -0.00096] | rejected |
| trees learning from chances too | dynamic strengths, chances | -0.00039 [-0.00144, +0.00062] | -0.00299 [-0.00556, -0.00058] | rejected |
| neural sequence ensemble | dynamic strengths, chances | +0.00025 [-0.00129, +0.00181] | -0.00275 [-0.00609, +0.00078] | rejected |
| chances, calibrated | dynamic strengths, chances | -0.00041 [-0.00139, +0.00054] | +0.00032 [-0.00118, +0.00177] | rejected |
| trees, calibrated | dynamic strengths, chances | -0.00026 [-0.00182, +0.00128] | -0.00314 [-0.00646, +0.00018] | rejected |
| fixed blend of five | dynamic strengths, chances | -0.00037 [-0.00178, +0.00111] | -0.00375 [-0.00646, -0.00098] | rejected |
| context gate over five | dynamic strengths, chances | -0.00036 [-0.00178, +0.00111] | -0.00380 [-0.00650, -0.00104] | rejected |
| context gate, loose | dynamic strengths, chances | -0.00041 [-0.00182, +0.00104] | -0.00391 [-0.00655, -0.00118] | rejected |
| red-card matches at half weight | dynamic strengths, chances | -0.00009 [-0.00044, +0.00025] | - | rejected, code removed |
| a home edge for each club | dynamic strengths, chances | +0.00022 [-0.00030, +0.00076] | - | rejected, code removed |

That is ten rejections in a row. The brief asks for a stop after five. The rest were run
because the brief also asks for trees, a neural model, a gate and calibration to be
measured. No setting was tuned after the fifth.

**Released: dynamic strengths learned from chances.** Trees, the blend and the gate
forecast exact scores better (the interval excludes zero), but not the primary measure,
so by the rule they are not used.

## The learned decision layer

It works, and it does not help. The gate learned nearly equal weights in every situation
it could tell apart. Against fixed weights it changed the loss by -0.00004
[-0.00010, +0.00002] in the Premier League and +0.00001 [-0.00005, +0.00007] in the
Championship.

## Other ideas

| Idea | Result (95%) | Decision |
|---|---|---|
| Match engine that reacts to score and red cards, outcome from minute 60 | -0.0092 [-0.0152, -0.0032] against a plain clock | kept |
| Player shares from chances and goals, naming the scorer | -0.0541 [-0.0672, -0.0407] against the position average | kept |
| Naming the assister | -0.0793 [-0.0951, -0.0631] | kept |
| Starting chances with last appearance, next two matches | -0.0664 [-0.0712, -0.0617] against share of starts | kept |
| Formation from the manager as well as the club | -0.0322 [-0.0469, -0.0180] | kept |
| Club heatmaps that follow the balance of a match | +0.0048 [+0.0039, +0.0056] and +0.0018 [+0.0009, +0.0028] log likelihood per touch | kept |
| Rest-of-season goals: scatter that shrinks for regular scorers | -0.0120 [-0.0175, -0.0065] | kept |
| The same, fitted on assists alone | -0.0030 [-0.0063, +0.0005] | rejected |
| Moving match chances when a stronger or weaker eleven is named | -0.00207 [-0.00467, +0.00048] | rejected, so no `impact` is published |
| Confidence from disagreement between models | wrong direction: -0.0237 [-0.0456, -0.0011] | rejected |
| Confidence from uncertainty of club strength | +0.0181 [-0.0030, +0.0391] | rejected |
| Dixon-Coles that also learns from League One | Premier League -0.00068, Championship +0.00385 | rejected |

# Round two

## Rules, written before any run (2026-12-26 01:09 WIB)

**Primary measure: exact-score log loss.** It covers the whole forecast (who wins, by
how much, how many goals), everything downstream uses the score grid, and it separates
models with fewer matches than 1X2 does. Its risk is that a model could win on total
goals alone, so four guards apply.

**A layer or setting is kept only if all of these hold on the outer matches:**

1. Exact-score log loss falls, with p below 0.05 / 40. Forty is the number of match-model
   candidates planned; if more are tried, every decision is judged again with the real number.
2. 1X2 log loss is not worse by more than 0.0005.
3. Calibration error is not above 0.010, or not above the champion's by more than 0.002.
4. On England alone (both divisions) exact-score log loss is not worse by more than 0.001.
   The product is about England; the other leagues are there to teach.

A layer already in the model must also survive removal: if the whole is not measurably
worse without it, it goes. A simpler model that ties wins.

**Outer matches.** Spain, Germany, Italy, France and the Premier League from 2008/09;
the four to 2023/24, the Premier League to 2024/25; Championship 2015/16 and 2019/20 to
2024/25. Earlier seasons are for learning and choosing.

**Nested.** For each outer season a setting is chosen only by its loss in the seasons
before it. Trees, networks and gates are refitted on earlier seasons only. All countries
share one setting; each league keeps its own scoring level and home edge.

**Uncertainty.** Matches are grouped by country and week; p-values use the spread of
those group sums.

**Season ranges.** Primary measure CRPS of final points, from four dates per season;
the 90% range should hold 88% to 92%. **Scoring race.** Log loss of the player who
finished top, from 26 December. **Confidence.** A signal must predict the loss beyond the
forecast's own entropy on matches it has not seen, or the grade is removed.

**Never used to choose:** England 2025/26 and 2026/27, the second exam, odds, other
people's forecasts.

**Stop** when every loophole on the list is tested and eight candidates in a row fail,
or when nothing sound is left.

### Added 2026-12-26 02:35 WIB: the level for removal tests

The rules above did not say how sure a removal test must be. Until now a 95% interval was
used. By that level "nothing left to play for" (p 0.0072) and the third strength channel
(p 0.0045) stayed, yet neither passes the bar corrected for the number of candidates. This
was noticed after seeing those two numbers and before opening the second exam.

From here the corrected bar counts for removals too, with 70 candidates: p below 0.05 / 70.
Procedure, written before running it: take out the layer with the weakest case, refit, and
test the rest again, until every layer left passes. Stop if the smaller model as a whole is
worse than the starting model at the same bar; then the last layer taken out goes back.

## Results (final runs, 2026-12-26)

Negative means better. 33,285 judged matches. 72 match-model candidates were tried, so the
corrected bar is p below 0.05 / 72 = 0.00069. Nothing kept would fail at 100 either.
The tables are in `data/processed/audit/`; each heading names the command.

### The released match model, step by step

| Step | Against | Exact-score log loss (95%) | p | 1X2 log loss (95%) |
|---|---|---|---|---|
| Level and spread learned from earlier seasons | nested settings | -0.00301 [-0.00406, -0.00196] | 1.8e-8 | -0.00190 [-0.00235, -0.00144] |
| Two memories: goals (slow), shots on target (fast) | level and spread | see removal tests | | |
| Squad value and "nothing left to play for", in one regression with the strengths | strengths alone | -0.00298 [-0.00391, -0.00204] | 4.9e-10 | -0.00220 [-0.00284, -0.00156] |
| Boosted trees on top, 4 copies | the layers above | -0.00150 [-0.00223, -0.00077] | 5.9e-5 | -0.00067 [-0.00103, -0.00031] |
| Goal counts slightly narrower than Poisson | trees | -0.00058 [-0.00088, -0.00028] | 1.8e-4 | -0.00019 [-0.00033, -0.00004] |

### The whole against the two references (`verdict`)

| Matches | n | Exact, v0 | 1X2, v0 | Exact, v1 | 1X2, v1 |
|---|---|---|---|---|---|
| All | 33,285 | -0.01672 [-0.01889, -0.01456] | -0.00910 [-0.01054, -0.00766] | -0.01240 [-0.01445, -0.01035] | -0.00757 [-0.00886, -0.00629] |
| Premier League from 2012/13 | 4,940 | -0.02421 [-0.03086, -0.01756] | -0.01751 [-0.02229, -0.01273] | -0.00928 [-0.01436, -0.00420] | -0.00664 [-0.01000, -0.00327] |
| Championship | 3,864 | -0.01536 [-0.02168, -0.00904] | -0.00662 [-0.01112, -0.00213] | -0.00870 [-0.01327, -0.00413] | -0.00141 [-0.00333, +0.00050] |
| Spain | 6,080 | -0.01224 [-0.01714, -0.00733] | -0.00852 [-0.01167, -0.00536] | -0.01627 [-0.02185, -0.01068] | -0.01312 [-0.01677, -0.00947] |
| Germany | 4,896 | -0.01237 [-0.01815, -0.00659] | -0.00334 [-0.00700, +0.00032] | -0.01150 [-0.01712, -0.00587] | -0.00105 [-0.00454, +0.00244] |
| Italy | 6,080 | -0.02136 [-0.02622, -0.01651] | -0.01146 [-0.01440, -0.00852] | -0.01308 [-0.01751, -0.00865] | -0.01118 [-0.01405, -0.00831] |
| France | 5,905 | -0.01556 [-0.02015, -0.01097] | -0.00762 [-0.01068, -0.00456] | -0.01240 [-0.01696, -0.00783] | -0.00824 [-0.01115, -0.00534] |
| A promoted club plays | 8,923 | -0.02203 [-0.02709, -0.01698] | -0.01410 [-0.01757, -0.01062] | -0.01062 [-0.01464, -0.00659] | -0.00717 [-0.00969, -0.00465] |
| ... in the first quarter of the season | 2,356 | -0.04174 [-0.05329, -0.03020] | -0.02582 [-0.03399, -0.01765] | -0.01771 [-0.02581, -0.00961] | -0.00858 [-0.01371, -0.00345] |

Calibration error 0.0048 (v0 0.0119, v1 0.0197). These seasons also built the model, so the
gains here are too kind. The second exam is the test. Who wins (1X2) is not proven better
than v1 in Germany and the Championship, nor better than v0 in Germany.

### Removal tests (`strict`), at the corrected bar

The starting model had a third memory, all shots. It had the weakest case and went first.

| Taken out | From | Exact-score log loss (95%) | p | Outcome |
|---|---|---|---|---|
| All shots | starting model | +0.00065 [+0.00005, +0.00125] | 0.035 | not needed, removed |
| Goals | two memories | +0.00735 [+0.00587, +0.00883] | 1.7e-22 | needed |
| Shots on target | two memories | +0.00555 [+0.00441, +0.00669] | 1.5e-21 | needed |
| Squad value | two memories | +0.00153 [+0.00087, +0.00220] | 5.4e-6 | needed |
| Trees | two memories | +0.00150 [+0.00077, +0.00223] | 5.9e-5 | needed |
| Nothing left to play for | two memories | +0.00096 [+0.00040, +0.00153] | 8.7e-4 | just misses the bar |
| Nothing left to play for and all shots | starting model | +0.00161 [+0.00081, +0.00242] | 8.3e-5 | the whole gets worse, so it went back |

"Nothing left to play for" is therefore the weakest layer in the model: it stays only
because of the last line. Two memories instead of six lose 0.00098 [+0.00030, +0.00165],
p 0.0045, which also misses the bar; the simpler set was kept.

### Rejected

| Idea | Against | Exact-score log loss (95%) | p |
|---|---|---|---|
| v1 with settings chosen on all countries | v1 | -0.00182 [-0.00257, -0.00108], England worse | 1.4e-6 |
| v0 as an extra opinion | two memories | no gain (-0.00268 with, -0.00272 without) | |
| Banned players | strengths | -0.00016 [-0.00046, +0.00013] | 0.27 |
| Likely missing players | strengths | -0.00085 [-0.00142, -0.00027] | 0.0038 |
| Goals of likely missing players | strengths | -0.00078 [-0.00134, -0.00021] | 0.0068 |
| Short rest | strengths | -0.00012 [-0.00041, +0.00017] | 0.42 |
| European match just before or after | strengths | +0.00008 [-0.00019, +0.00034] | 0.58 |
| Matches in the last 28 days | strengths | -0.00001 [-0.00028, +0.00027] | 0.96 |
| New manager | strengths | -0.00001 [-0.00029, +0.00027] | 0.94 |
| Promoted club early in the season | strengths | -0.00022 [-0.00051, +0.00007] | 0.14 |
| All facts together | the chosen three facts | worse (-0.00196 against -0.00224) | |
| Deeper, slower trees | layers without trees | -0.00069 [-0.00169, +0.00032] | 0.18 |
| Recurrent network, 3 copies | layers without trees | +0.00016 [-0.00030, +0.00063] | 0.50 |
| Average of layers and trees | layers without trees | -0.00128, but trees alone give -0.00146 | |
| Average of trees and network | layers without trees | -0.00115, same | |
| Gate that weighs the three by situation | layers without trees | -0.00116, same | |
| Ten changes to the regression and low-score link | layers without trees | none below p 0.14 | |
| Shared tempo of a match | trees | +0.00018 [-0.00000, +0.00036] | 0.056 |

Squad value alone (-0.00091, p 0.0065) and "nothing left to play for" alone (-0.00082,
p 0.0092) also miss the bar. They passed together with the strengths reweighed.

### Season ranges (`seasons`): 87 past seasons, four dates each

| | CRPS of final points | title loss | relegation loss |
|---|---|---|---|
| v2 against v0 | -0.3194 [-0.3874, -0.2515] | -0.0494 [-0.1177, +0.0188] | -0.0209 [-0.0303, -0.0115] |
| v2 against v1 | -0.2607 [-0.3200, -0.2014] | -0.0796 [-0.1429, -0.0163] | -0.0021 [-0.0056, +0.0015] |
| extra doubt about strengths against none | -0.0277 [-0.0424, -0.0129] | -0.0238 [-0.0747, +0.0270] | -0.0055 [-0.0084, -0.0026] |

The 90% range held 88.6%, 90.6%, 89.2% and 89.2% on the four dates (England 88.1% to 89.3%).

### Scoring race (`races`): 50 league seasons, 35 judged

- **Assists: changed.** Steadier luck: race loss -0.0455 [-0.0775, -0.0136], error on the
  leading men -0.0096 [-0.0160, -0.0031].
- **Goals: not changed.** A steadier version won the race measure, but understated the
  chance of very high totals (said 0.038, happened 0.078). The weakness is still open: on
  26 December the leader was given 0.58 on average and finished top in 0.80 of 35 seasons.

### Absences and bans (`players`)

Kept in the line-up model: chance to start the next two matches -0.0100 [-0.0113, -0.0085];
regulars who missed the last match -0.0527 [-0.0643, -0.0411]. The same facts did not help
the match model, so a ban moves the line-up and scorers but not the result.

### Confidence grade (`verdict`): removed

None of the eight signals, alone or together, predicted extra loss clearly: all together
+0.0147 [-0.0021, +0.0316]. Only the forecast's own entropy came near (+0.0175 [+0.0002, +0.0349]).

## How goals and cards come about (`craft`), added after the exam

This layer divides goals, shots and cards the frozen model already gives. It cannot move a
score, a table or anything the exam judged. Walk-forward, Premier League 2016/17 to 2024/25
unless said. "More" means on top of the line before.

| Family | Cases | Against the league average | Then | Kept |
|---|---|---|---|---|
| Goal was a header | 7,563 goals | position -0.0542 | own record and height, total -0.0633; own record alone -0.0057 [-0.0085, -0.0028] more, height 0.0034 more | all three |
| Goal straight from a corner or free kick | 8,521 goals | position -0.0523 | own record -0.0018 [-0.0031, -0.0006] more; with height -0.0566 in total | all three |
| Who takes a penalty | 717 | loss 2.30 to 1.45 by scoring rate | 0.94 with career penalties, 0.82 with recent ones | all |
| Who takes a corner | 3,995 | 2.30 to 2.04 by position | 1.35 by crosses; adding shots +0.0205, worse | crosses |
| Who strikes a direct free kick | 385 | 2.30 to 1.74 by crosses | shots -0.1035 [-0.1520, -0.0549] more | both |
| Who assists from a set piece | 80 | 2.30 to 1.34 by crosses | shots not proven | crosses |
| Shot from outside the area | shots to 2021 | position | own old record -0.0024 [-0.0027, -0.0020] more | both |
| Technique | 9,416 | head or foot -0.0549 | position -0.0017 [-0.0039, +0.0005] | **league average**, head or foot |
| Penalties per side | 6,840 sides | a fixed share of goals -0.0057 [-0.0084, -0.0030] | a curve and the club's own record did not help | fixed share |
| Player booked | 96,974 | position -0.0067 | own record -0.0051 more, opponent -0.0014 more, referee -0.0002 more | all but the referee |
| Second yellow or straight red | 2,804 reds | position -0.0125 [-0.0183, -0.0067] | own bookings not proven | position |
| Yellow cards of a side | 6,840 sides | own habit and opponent -0.0065 [-0.0094, -0.0036] | referee -0.0062 [-0.0089, -0.0036], but none is named ahead; course of the match +0.0017 | habit and opponent |

Overhead kicks were 0.52% of foot goals in the one season that records them. Players' chances
of one are therefore his goal chance times that rate, nothing personal.

Ranges stated at 90% held 88.4% for headed shots, 90.5% for struck free kicks, and 90.8% and
94.1% for free kicks won in the two seasons that record them.

## Awards by vote (`awards`), added after the exam

Rule fixed before the run: the small model is used only if it gives past winners a better
chance than the plain rule and names them no less often in its first one, three and five.
Each season was left out in turn. 2025/26 joined only the final fit.

| Award | Seasons judged | Model: first 1, 3, 5 | Plain rule: first 1, 3, 5 | Chance given to the winner, model and rule | Used |
|---|---|---|---|---|---|
| Player of the Season | 13 | 5, 7, 7 | 5, 6, 6 | 0.049, 0.013 | model |
| Young Player of the Season | 6 | 2, 5, 5 | 4, 5, 5 | 0.161, 0.156 | **rule** |
| Manager of the Season | 31 | 25, 30, 30 | 26, 27, 30 | 0.450, 0.413 | **rule** |

The plain rule ranks goals plus assists at the champions, or for managers the final place, and
gets its chances from how often past winners stood at each place. The first run counted a man
who changed clubs in September for the wrong club; it was corrected before anything was used.

## Offsides and video decisions (`offside`), added after the exam

Learned from the first half of each season with names (2015/16, 2017/18) and the other season,
judged on second halves: 760 sides, 1,523 men caught.

| Question | Result | Used |
|---|---|---|
| Offsides of a side | expected goals and home -0.0075 [-0.0143, -0.0006] against the season average | yes |
| and the club's own record | -0.0107 [-0.0240, +0.0025] more, **not proven** | no |
| and the opponent's record | -0.0315 [-0.0464, -0.0166] more | helps, but nobody records it this season, so it cannot be used |
| Which man | position -0.5484 [-0.5969, -0.4999]; own record -0.0810 [-0.1028, -0.0592] more | both |

Ranges stated at 90% held 97.1% for sides and 97.7% for men: counts this small are whole numbers.

Video decisions are averages of the Premier League, not a model: ESPN's kinds for 2024/25 at the
BBC's average total for 2022/23 to 2025/26. Per match, in 44,200 fresh timelines:

| Decision | Timelines | Real |
|---|---|---|
| Goal struck off | 0.127 | 0.126 |
| Goal given | 0.032 | 0.032 |
| Penalty given | 0.068 | 0.067 |
| Penalty taken back | 0.028 | 0.029 |
| Red card given | 0.030 | 0.029 |
| Red card taken back | 0.0024 | 0.0027 |
| Any change | 0.287 | 0.286 |
| Offsides, both sides | 3.71 | 3.68 this season |

The three exported timelines per match are too few to show these rates.

## Free kicks (`deadball`), added after the exam

5,990 free kicks from 60 metres on (2015/16 and 2017/18), each season judged from the other, and
16,905 shots straight from a free kick (six leagues, 2014 to 2021).

| Question | Result | Used |
|---|---|---|
| Where | smooth curve -0.0063 [-0.0113, -0.0013] against each zone's own count; adding the count +0.0107, worse | curve |
| Struck, swung in or short | curve and own share -0.0068 [-0.0118, -0.0018] against each zone's own share | both |
| Scored when struck | distance -0.0031 [-0.0059, -0.0003] against the average on 4,846 later shots; +0.0060 [-0.0010, +0.0131] on 746 shots of the event seasons | distance, **weak** |
| and the angle | +0.0005 [-0.0005, +0.0014] | no |
| How many per side | fouls against it -0.2208 [-0.2507, -0.1909]; strength and home -0.0169 [-0.0248, -0.0089] more | both |
| Who takes the corner | crosses -0.9545; earlier seasons -0.0299 [-0.0420, -0.0177] more; foot for that side -0.0202 [-0.0327, -0.0076] more; shots worse | crosses, earlier seasons, foot |
| Who swings one in | crosses -0.8789; earlier seasons -0.0960 [-0.1210, -0.0709] more; foot +0.0110, worse | crosses, earlier seasons |
| Who strikes at goal (384) | crosses -0.5580; earlier seasons -0.1308 more; shots -0.0741 more; foot -0.1474 [-0.1910, -0.1039] more | all |

Levels are moved per match so that shots and goals from free kicks add up to the match forecast.
In 44,200 fresh timelines, per match, stated and happened: struck at goal 1.087 and 1.084, scored
0.0619 and 0.0624, swung in and leading to a shot 1.673 and 1.700, penalties 0.260 and 0.254.
Takers stated at 0.55 to 0.75 took 0.73 of penalties (said 0.74), 0.63 of strikes (0.64), 0.53 of
corners (0.55) and 0.51 of swung-in free kicks (0.57). The last gap is there because the man who
shoots cannot be the man who swung it in.

## Who can play (`health`), added after the exam

Learned on five leagues 2014/15 to 2020/21, judged on the Premier League 2021/22 to 2024/25.

| Question | Log loss, simple rule to model | Difference |
|---|---|---|
| Gets hurt before the next match | 0.1121 to 0.1062 | -0.0059 [-0.0068, -0.0050] |
| Comes back for the next match | 0.4811 to 0.4191 | -0.0620 [-0.0693, -0.0547] |
| Fit for a coming match, from matches missed | 0.3719 to 0.3584 | -0.0135 [-0.0168, -0.0101] |
| The same, with the injury file | 0.3719 to 0.3561 | -0.0158 [-0.0194, -0.0122] |
| Outfield man comes on, injuries and January together | 0.4635 to 0.4615 | -0.0020 [-0.0027, -0.0014] |
| Goalkeeper starts | | -0.0012 [-0.0027, +0.0002], **not proven** |
| Scoring race | | +0.0049 [-0.0033, +0.0130], **not used** |

The injury file has no stated licence. It is only measured from; no row of it is published.

## Leaving in January (`leave`), added after the exam

3,331 Premier League men, 2019/20 to 2024/25, each season left out in turn. Log loss 0.2378 with one
rate for all, 0.2165 with the model: -0.0213 [-0.0294, -0.0131]. Said and happened by group: 0.013
and 0.022, 0.044 and 0.043, 0.078 and 0.093, 0.133 and 0.184, 0.238 and 0.237. Leavers go earlier
than the model says: by 11 January 0.22 against 0.15. A rate for England alone was worse.
Nobody has counted how often a reported move happens, so a reported move is never treated as sure.

## Substitutions (`subs`), added after the exam

Learned on 12,613 sides before 2024/25, judged on the Premier League 2024/25.

| Part | Difference against the simpler rule |
|---|---|
| A window opens in this minute | -0.0077 [-0.0084, -0.0070] |
| One more man in the same window | -0.0644 [-0.0787, -0.0501] |
| Somebody is hurt | -0.0013 [-0.0017, -0.0008] |
| Who goes off | -0.5451 [-0.5706, -0.5197] |
| Who comes on | -0.6699 [-0.7062, -0.6335] |
| Who is hurt | -0.0365 [-0.0766, +0.0036], **not proven** |

On whole matches after 26 December 2024/25, against the earlier rule: taken off -0.0246 [-0.0321,
-0.0172], comes on -0.0128 [-0.0175, -0.0080], minutes of starters 0.46 closer [0.31, 0.60]. The
squared error of starters' minutes did not improve: +0.28 [-2.02, +2.59].

## Bans, and one man for one club (`suspended`, `whereabouts`), added after the exam

Two faults in the first v2 player files, both found by the coordinator.

**Men played more often than they could.** The eleven was filled by moving everybody's chance up
until eleven started, and that also moved men who were banned or hurt. Now only the chance to be
picked when available moves, and the men on the bench are drawn from those who can play.

**Bans were too weak.** They were learned partly before 2018/19, when league bookings were not
counted apart from the cups. League Cup ties are on file only for 2023/24 and 2025/26, so a ban
served in that cup looked like no ban. Judged on 832 cases from 2024/25 on, the new lengths give
-0.0094 [-0.0205, +0.0040] over three matches and -0.0482 [-0.0858, +0.0290] in the first:
**not proven by the test**. They are used because the competition rules say so. After a straight red
with the cup record complete, some men do play the next match, mostly after a won appeal, so that
ban is not treated as certain.

**Men lent or sold still counted for the old club.** All 44 club articles are now read for loans,
sales and releases, with dates. People are told apart by their own article and date of birth.
Two men called Ben Davies are two men, born on 24 April 1993 and 11 August 1995. A man on loan
between Premier League clubs does not face his own club; the rule is **to confirm** from an official
page. For Championship clubs it depends on the loan contract, so nothing is assumed.

The frozen match model used the old squad lists for squad value. With the right ones its scoring
rates move 0.04% on average and 1.55% at most, and a win, draw or loss chance by 0.50 points at most
(Everton v Bournemouth). v2's match forecasts stay as published; v3 gets the right squads.

## Headed shots (`heads`), for v3

The released share of headed shots uses position, height and Premier League headed goals, never a
man's own shots. Men with a long record are therefore pulled too far to the average.

| Shots judged | Released rule | With his own shots | Difference |
|---|---|---|---|
| 189,549, seasons 2017/18 to 2021/22 | 0.4065 | 0.3877 | -0.0188 [-0.0198, -0.0179] |
| 102,569, own record at least four seasons old | 0.4055 | 0.3983 | -0.0072 [-0.0081, -0.0063] |
| 6,674 Premier League goals, 2017 to 2024 | 0.4306 | 0.4287 | -0.0019 [-0.0055, +0.0016], **not proven** |

## Where in the goal a shot goes (`data/placement.json`), display only

Made outside the engine (`scripts/data/placement.ts`). On 21,345 open-play shots in 898 matches,
whole matches left out: place and foot beat the average by -0.0673 [-0.0721, -0.0628]. A man's own
habit made it worse and is not used. It feeds no forecast.

## When things happen (`tempo`), drawn times only

Learned on 380 matches of 2015/16, judged on 380 of 2017/18. Change in log loss of the moment of an
event, against a flat clock:

| Event | Own curve for a half and after a goal |
|---|---|
| Shot | -0.0092 [-0.0127, -0.0058] |
| Corner | -0.0225 [-0.0291, -0.0160] |
| Free kick swung in | -0.0220 [-0.0278, -0.0162] |
| Free kick at goal | -0.0586 [-0.0750, -0.0422] |
| Offside | -0.0032 [-0.0151, +0.0087], not proven |
| Foul | -0.0028 [-0.0056, 0.0000], not proven |
| Goal, 22,117 matches of five leagues, judged from 2022/23 | -0.0321 [-0.0388, -0.0254] |
| Booking minute, Premier League 2024/25 | -0.2526 [-0.2957, -0.2094] |

Counts per match, scores and published chances do not move. Kick-off after a goal takes 57 s
(middle, 2015/16) and 66 s (2017/18).

Tried and dropped: goals on the clock of shots, +0.0131 [+0.0047, +0.0216]; spacing over 15
minutes instead of two, where effects of many pairs pile up and the drawn matches fall apart.

## Drawn matches against real ones

1,527 Premier League and Championship timelines, before and after the repair:

| | Before | After | Real or forecast |
|---|---|---|---|
| Misses from outside the area | 0.178 | 0.440 | 0.420 |
| Chance of a missed shot (xG) | 0.112 | 0.088 | 0.086 |
| xG per goal scored | 1.30 | 1.08 | 1.06 |
| Free kick at goal, xG of goals and misses | 0.092, 0.073 | 0.074, 0.068 | 0.071, 0.062 |
| Men booked against their stated chances | 1.098 | 0.994 | 1 |
| Assisting men against their stated chances | 0.941 | 0.987 | 1 |

Real chances add up to 1.06 per goal, so "xG equals goals" is not the target.

## How many seasons

One standard error at a chance of 50% and of 1 in 10,000: 0.11 points and 22% of the chance with
200,000 seasons, 0.07 and 14% with 500,000, 0.05 and 10% with 1,000,000. The release uses
1,000,000 (6.5 minutes with ten threads). More seasons remove randomness, not model error.

# Round three: candidates for v3

## Rules, written at 06:30 WIB on 26 December 2026, before any of the nine candidates below ran

The 15 match facts in the next section had already run a few minutes earlier; they are counted.

- v2 stays frozen. Every candidate is added to v2's own walk-forward rates and judged on the same
  development matches as in round two: past seasons only for fitting, the next season for judging.
  England 2025/26, the sealed seasons of the other leagues and all of 2026/27 are not loaded.
- Main measure: exact-score log loss, interval over league weeks. A candidate is kept when its 95%
  interval is below zero **and** its p-value beats 0.05 divided by all candidates counted so far:
  72 from round two, 15 match facts, and those listed below. Winners must also not harm 1X2,
  calibration or England.
- Anything random is trained three times; the average of the three is the candidate, and each one is shown.
- One honest try per idea with settings fixed in advance. No second version after seeing the result.
  A repair of a plain coding fault is allowed and written down.

| # | Candidate | What it is | Fixed in advance |
|---|---|---|---|
| 1 | Line-up, linear, before the team sheet | Expected eleven (recent minutes, bans, absences, departures, arrivals) against the club's usual side: change in value, scoring, and each man's own plus-minus | five numbers, ridge 20 |
| 2 | Line-up, linear, named eleven | The same with the eleven that started. Usable only once the team sheet is out | same |
| 3 | Line-up as a graph, before the team sheet | Every man is a node (value, goals, assists, plus-minus, age, position, minutes, weeks out), one exchange with team-mates and opponents, then pooled | 16 and 8 units, 5 passes |
| 4 | Line-up as a graph, named eleven | The same with the eleven that started | same |
| 5 | Attention over the last 16 matches with time gaps | Replaces the recurrent network that failed | 16 units, 2 heads, 4 passes |
| 6 | Memory speed by context | How fast strengths move depends on turnover of the squad, time of season and a summer break | six products, ridge 20 |
| 7 | Stack by context | Weighs v2 and the new learners; run only if one of 1, 3, 5 or 6 gains at least 0.0005 alone | gate of round two |
| 8 | Temperature on win, draw, loss | One number per division group, learned on earlier seasons | |
| 9 | Isotonic calibration on win, draw, loss | Learned on earlier seasons | |

That makes 96 candidates and a bar of p below 0.00052.

**Six repairs of stated chances, added at 06:53 WIB after the reliability tables of `engine calib` were
read and before any repair ran.** They do not touch the goal model. Each is chosen on earlier seasons
and judged on later ones; with them the count is 102 and the bar 0.00049.

| # | Repair | What the table showed | Fixed in advance |
|---|---|---|---|
| 97, 98 | Race for most goals, most assists: chances raised to one power and shared out again | leaders get 0.58 and finish top in 0.80 | power 0.5 to 2, learned on earlier seasons |
| 99, 100 | Scores, assists: added time for men on the pitch at the end | late substitutes were given too little | 0 to 20 minutes, chosen on 2017/18 to 2019/20 |
| 101 | Yellow card: the same, and the weight of the position's average | chances under 5% came true two to five times as often | the same, weight 4 to 64 matches |
| 102 | Red card: the same | men given over 1% were hardly ever sent off | the same, weight 40 matches to all |

Reading done first: Arntzen and Hvattum, *Predicting match outcomes in association football using team
ratings and player ratings* (Statistical Modelling 21, 2021): both kinds together beat either alone.
Hvattum, *Offensive and defensive plus-minus player ratings for soccer* (2020). Xenopoulos and Silva,
*Graph neural networks to predict sports outcomes* (arXiv 2207.14124). Maystre and others, *The player
kernel* (arXiv 1609.01176). No published test of a line-up graph against a strong goal model by log
loss was found. No new library is needed, so the frozen `Cargo.lock` keeps its hash.

**Results.** All have run except 7, whose own rule was not met. Of 1 to 9 only the two with named elevens passed (2 and 4);
of the repairs, 100, 101 and 102. Nothing known before the team sheet beats v2. Numbers: `CHECKPOINT.md`.

## Match facts on top of v2 (`ideas`)

42,341 matches, 15 facts, each alone. Bar 0.00057 when they ran. **None helped.**

| Fact | Exact-score log loss (95%) | p | Where it speaks |
|---|---|---|---|
| Referee's own record | +0.00012 [-0.00008, +0.00031] | 0.24 | 21,826 matches |
| No crowd, 2020 and 2021 | -0.00005 [-0.00035, +0.00025] | 0.74 | 2,833 |
| How full the ground was lately | +0.00024 [+0.00003, +0.00044] | 0.022, worse | 21,192 |
| Distance travelled (England) | +0.00009 [-0.00006, +0.00023] | 0.25 | 6,630 |
| Derby, under 25 km (England) | +0.00014 [-0.00000, +0.00028] | 0.058 | 628 |
| Midweek, or Sunday and Monday | +0.00014 [-0.00009, +0.00036] | 0.23 | 16,577 |
| Evening or lunchtime kick-off (England) | +0.00014 [-0.00008, +0.00035] | 0.21 | 2,996 |
| Rain, wind and cold (England) | +0.00013 [-0.00001, +0.00028] | 0.071 | 8,712; run twice, because missing weather was first read as rain |
| First match after an international break | +0.00008 [-0.00019, +0.00036] | 0.55 | 3,061 |
| Captain not in the last squad | -0.00006 [-0.00024, +0.00011] | 0.48 | 5,157 |
| Average age | +0.00011 [-0.00020, +0.00042] | 0.50 | 20,344 |
| Matches in the legs of the last eleven | -0.00015 [-0.00043, +0.00012] | 0.28 | 18,642 |
| Minutes by men signed in the last 90 days | +0.00021 [-0.00001, +0.00042] | 0.060 | 11,673 |
| Goalkeeper's record against shots on target | +0.00005 [-0.00007, +0.00017] | 0.39 | 22,857 |
| Goals in first halves lately | +0.00013 [-0.00004, +0.00031] | 0.14 | 33,102 |

Empty grounds did shrink home advantage while they lasted: the home side was better by 0.161 goals,
where the model said 0.290 (2,833 matches). With a crowd it was 0.311 against 0.297. The model could
only learn that afterwards, and no league plays to empty grounds now.

# Round four: the audit's findings and what precision is still to be had

## Rules, written at 10:12 WIB on 26 December 2026, before any of the fifteen candidates below ran

Same rules as round three: v2 stays frozen, development seasons only (England to 2024/25, the other
leagues to 2023/24), settings chosen on earlier seasons, one honest try each. 102 were counted before;
with these fifteen the count is 117 and the bar is p below 0.00043.

Two kinds of decision, fixed now:
- **Gain**: kept only when the 95% interval of the exact-score loss is below zero and p beats the bar.
- **Repair** of a plain error (marked R): the point is that one number must mean one thing. Kept when it is
  not worse: mean change no higher than +0.0003 and the interval not wholly above zero. Never quoted as a gain
  unless it also passes the bar.

| # | Candidate | What it is | Why it should help, said beforehand | Fixed in advance |
|---|---|---|---|---|
| 103 | Goal level by division | After the model, one number per division (real over forecast goals) moves with every match day; its doubt goes into the grid | 19% of yearly gaps lie outside their own interval; England 2026/27 is too low | start variance 0.0005 to 0.004, carried over 0.25 to 0.75, drift per day 0 to 2e-5, or off |
| 104 R | Shots on target, one meaning | Goals per shot on target counted apart before and from 2013/14 (England), and for 2006/07 (Germany) | the file changes its definition there | start weight as in v2 |
| 105 | xG without penalties | Where known (2014/15 to 2021): penalties taken out of xG, own goals-per-xG rate | a penalty says little about the next match | |
| 106 | Ten men and time ahead | Goals and chances divided by how many goals the match's own course was worth, multipliers learned on earlier seasons (Premier League) | a goal against ten men says less | |
| 107 | Domestic cups | FA Cup and League Cup, 90 minutes only, clubs of three divisions, half weight | the only matches between divisions within a season | weight 0.5 |
| 108 | European matches | Result against squad values, faded over 200 days, as one more fact | clubs are measured outside their league | half-life 200 days, weight of six matches at zero |
| 109 R | Squad value one way | Men named this season, values of mid June, promoted clubs at their usual level, in training and forecast alike | the test and the forecast fed different numbers | |
| 110 | Doubt of the strengths in the grid | Each side's rate is spread by the filter's own variance | small chances and over/under need it | factor 0, 0.25, 0.5 or 1 |
| 111 | Course of the match in the grid | Score grid from the minute-by-minute engine, whose rates answer to the score and to red cards | draws and big wins hang on it | share 0, 0.5 or 1 |
| 112 | v2 and the best new parts together | Average of the log rates | two views may beat one | weight 0 to 1 in quarters |
| 113 | Calibration by division and favourite | Only cells whose slope excludes 1 on earlier seasons | | three bands of the favourite's chance |
| 114 | Start chances, near and far apart | The next match gets its own intercept and slope | near chances come out too low, far ones too high: one curve is asked to serve both | the features of v2, three products added |
| 115, 116 | Race for goals, for assists | A man's scatter from his own record and his own minutes, not one rule for all | the leader's real scatter is smaller than stated (22.0 against 25.5) and his rivals' is not | two numbers, chosen on the men's own counts, not on the race |
| 117 | Home edge by division | The same filter as 103 on the difference between home and away | the edge vanished in 2020 and came back | same settings as 103 |

Not candidates, because no past season can judge them: the goals-per-xG rate of this season's file (a repair of
units, measured only by how far it moves the forecasts), and ranges on tiny chances.

**Added at 10:17 WIB**, after 103 to 107 and 117 had run and before any of the others. While judging 103 the reliability
of over 2.5 in v2 itself was printed: in the Championship its slope is 0.66 [0.40, 0.92], so totals are spread too widely there.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 118 | Spread of totals by division | A match's total goals are pulled towards the division's average | the slope above | one slope per division, learned on earlier seasons, used only where its interval excludes 1 |

The count is now 118 and the bar 0.00042. Candidates 108 to 113 and 118 are judged on top of v2 with repair 104, which was kept.

**Added at 10:37 WIB**, after 103 to 118 had run and before either of these two. The count is now 120 and the bar 0.00042 (0.05/120).

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 119 | The leader's own rate | The rate a man's record is pulled towards is no longer the average of his position, but that average times (his market value against the average of his position) to a power; how hard it pulls is chosen with it | the leading scorer is given 0.583 on 26 December and wins 0.738; scatter (115) and sharpening (97, 98) were not the cause; an established first striker is not an average forward | power 0, 0.1, 0.2, 0.3 or 0.45; prior weight 6, 12, 24 or 48 matches; both chosen on earlier seasons by the leading men's own counts, never by the race |
| 120 R | Season centred on the match forecast | The season draws strengths with their doubt, which pulls every win chance to the middle: strong clubs end up to 0.3 points low, weak ones 0.3 high against the sum of the match forecasts. Rates are moved until the average over the draws gives the match points back | one quantity, one number; 110 said the doubt does not belong in the grid | nothing to choose. Kept as a repair when the places' log loss is not worse: mean change no higher than +0.0003 a stated chance and the interval not wholly above zero |

**Added at 10:45 WIB**, before it was written or run (from the coordinator's own check of the drawn line-ups). The count is now 121 and the bar 0.00041.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 121 | Formation and eleven drawn together | Eight places (centre-back, left back, right back, holding, central, attacking or side midfield, winger, striker). How many of each a formation holds comes from real line-ups; men compete within their own place; weights are raked until every man's start chance and every formation's chance are what they were | a back four today holds exactly four defenders in 35% of drawn sides, in real ones 84% | one model, nothing chosen on the judged seasons: line-ups before the season only. Judged on Premier League 2019/20 to 2024/25, next match, same start chances and formation chances for both ways. Kept when (a) the log chance of the real eleven improves with p below the bar, (b) start chances move by less than 0.5 points, (c) pairs of men starting together are predicted no worse, (d) the counts of defenders, midfielders and forwards by back line come near the real ones |

**Added at 10:57 WIB**, after 121 had run and before this one. The count is now 122.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 122 | Places correct the start chances | The same joint draw without raking the men: a man's chance is his own odds times what the formations leave room for (only the total and the formation chances are kept) | three centre-backs at 80% for two places cannot all be right; ten men who fit are likelier than ten who do not | nothing to choose. Kept when the log loss of single start chances (next match, Premier League 2019/20 to 2024/25) improves with p below 0.05/122 = 0.00041; otherwise the start chances stay and only the draw changes |

**Added at 11:01 WIB**, before it was written or run (from the coordinator's check of drawn matches against real ones). The count is now 123.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 123 | One match, one mood | Saved shots, other shots, corners, fouls and yellow cards of both sides drawn with one shared scatter (ten by ten, from past matches), possession leaning on it; and a side's goals in that match beyond its rate, and the other's, added to what its counts are expected to be | the two sides are drawn apart: own shots with the other side's shots -0.45 in real matches, -0.22 drawn; yellows with yellows +0.18 against 0.00; goals with own shots 0.36 against 0.20 | learned on the five seasons before, Premier League 2019/20 to 2024/25 judged from before kick-off (score, course and counts all drawn). Measure: average log score of five joint numbers (all shots, all corners, all yellows, shots less the other's, corners less the other's). Kept when it improves with p below 0.05/123 = 0.00041 and the single sides' own log score is not worse (mean at most +0.002, interval not wholly above zero) |

**Added at 11:05 WIB**, after 123 had run and failed (joint numbers -0.0020 [-0.0049, +0.0010]). It failed by its construction: a shared scatter of the rates cannot tie counts that scatter less than chance, as one side's yellow cards do, so the fit loosened every tie to nothing. The count is now 124 and the bar 0.00040.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 124 | One match, one mood, drawn by ranks | Every count keeps the spread it was released with; only the ranks of the ten counts are drawn together, with ties measured on past matches (a Gaussian copula). The goals of the match enter as in 123 | leaves the single sides alone and can tie any two counts | same seasons, same measures and same rule as 123 |

## Results of round four, written at 11:08 WIB on 26 December 2026

Goal-model candidates: 33,285 judged matches in seven divisions, seasons before 2025/26, each season forecast with settings
from earlier ones. Below zero is better. "Kept" for a gain needs the interval below zero and p below 0.05 divided by the
number tried; for a repair of a plain error it needs no proven harm.

| # | Candidate | Exact score, 95% interval | p | Win, draw, loss | England only, exact score | Decision |
|---|---|---|---|---|---|---|
| 103 | Goal level by division | -0.00012 [-0.00035, +0.00011] | 0.32 | +0.00000 [-0.00006, +0.00006] | -0.00013 [-0.00048, +0.00023] | not proven, left out |
| 104 | Shots on target, one meaning (repair) | -0.00039 [-0.00070, -0.00008] | 0.013 | -0.00009 [-0.00022, +0.00004] | -0.00060 [-0.00121, +0.00001] | kept as a repair, not a proven gain; calibration error 0.0048 to 0.0052 |
| 105 | xG without penalties (20,876 matches changed) | +0.00004 [-0.00012, +0.00020] | 0.64 | +0.00001 | +0.00016 [-0.00032, +0.00064] | rejected |
| 106 | Minutes with ten men, time ahead (22,702) | +0.00021 [+0.00005, +0.00037] | 0.008 | +0.00006 | +0.00073 [+0.00026, +0.00120] | rejected, worse |
| 107 | Domestic cups between divisions (24,439) | +0.00004 [-0.00007, +0.00016] | 0.46 | -0.00001 | +0.00014 [-0.00020, +0.00048] | rejected |
| 108 | European matches (24,155) | +0.00003 [-0.00012, +0.00017] | 0.73 | +0.00003 | +0.00022 [+0.00000, +0.00043] | rejected |
| 109 | Squad value one way, against the tested way | +0.00040 [+0.00013, +0.00067] | 0.004 | +0.00017 [-0.00003, +0.00038] | -0.00004 [-0.00038, +0.00031] | rejected, worse |
| 109 | the same, against what version 2 does | +0.00015 [+0.00000, +0.00030] | 0.044 | +0.00006 | +0.00021 [-0.00001, +0.00043] | rejected; practice of version 2 stays |
| 110 | Doubt about strength in the grid (9,438) | -0.00001 [-0.00009, +0.00007] | 0.74 | +0.00002 | +0.00005 [-0.00011, +0.00021] | rejected; no doubt was chosen in most seasons |
| 111 | Course of the match in the grid (10,370) | -0.00003 [-0.00021, +0.00014] | 0.70 | +0.00005 | -0.00062 [-0.00102, -0.00021] | rejected; England alone looks better but was not the measure |
| 112 | Version 2 and the new model mixed | nothing changed | | | | the new model was always chosen in full |
| 113 | Calibration by division and favourite (2,238) | +0.00020 [-0.00003, +0.00043] | 0.09 | +0.00020 | +0.00013 | rejected |
| 117 | Home edge by division (20,774) | +0.00003 [-0.00003, +0.00010] | 0.34 | +0.00000 | -0.00000 [-0.00012, +0.00012] | rejected |
| 118 | Spread of totals by division (14,202) | +0.00028 [-0.00012, +0.00069] | 0.17 | +0.00001 | -0.00007 | rejected |

**Cost of the squad values.** Version 2 was scored with squad values worked out one way and published with another. On past
seasons the published way scores +0.00025 [-0.00001, +0.00050] worse, so the quoted score of version 2 is too good by about that much.

**What 103 does show.** Goals from 26 December to the end of a season fell outside a 95% range that ignores the doubt about
the division's level in 6 of 88 league seasons (6.8%), and in 4 of 88 (4.5%) with it. The misses were 1.27 times as large as
stated without it and 1.03 with it. That is a truer range for a whole division, not a better match forecast, so the grid does
not use it.

**Goal bias, real less forecast a match, version 2.** Premier League (4,940 matches) -0.027 [-0.075, +0.021], over 2.5 goals
said 0.535, came 0.537, slope 0.91 [0.74, 1.07]. Championship (3,864) -0.027 [-0.074, +0.021], 0.460 against 0.463, slope 0.66
[0.40, 0.92]: over 2.5 chances in the Championship are too far apart, and neither 113 nor 118 repaired it. Germany +0.090
[+0.044, +0.135]. This season so far, which chooses nothing: Premier League (159) +0.099 [-0.133, +0.332], Championship (264)
+0.266 [+0.080, +0.452].

**This season's xG, a repair of units.** Goals per xG are now learned from this season's own file and pulled to one: 1.075
(own count 1.081 on 1,202 goals) in place of 0.987, which belongs to another source. One season cannot prove it. Bias this
season goes to +0.053 [-0.179, +0.286] and +0.239 [+0.051, +0.426]; the largest of the three chances moves 0.47 points in the
Premier League and 0.33 in the Championship on average.

Players and seasons:

| # | Candidate | Judged on | Change, 95% interval | Decision |
|---|---|---|---|---|
| 114 | Start chances: near and far matches spread apart | 81,517 outfield cases, Premier League 2019/20 to 2024/25 | -0.0013 [-0.0017, -0.0008]; next two matches -0.0022 [-0.0030, -0.0014], slope 1.124 to 1.087 [1.047, 1.128]; later -0.0006 [-0.0011, -0.0002], slope 0.974 to 1.006 | kept |
| 115 | Scoring race, own doubt for every man | 105 races in 35 league seasons | +0.0127 [-0.0083, +0.0337] | rejected |
| 116 | Assist race, own doubt for every man | 105 races | -0.0043 [-0.0371, +0.0285] | rejected (see below) |
| 119 | A leader's own rate, pulled to men of his value | 105 races each | goals +0.0097 [+0.0016, +0.0178]; assists -0.0031 [-0.0135, +0.0072] | rejected |
| 120 | Season draws centred on the match forecasts (repair) | 8,128 stated season chances, 24 seasons | -0.00021 [-0.00084, +0.00043] | kept as a repair |
| 121 | Formation and eleven drawn together | 687 sides, Premier League 2019/20 to 2024/25 | log chance of the real ten -7.825 to -7.381, -0.444 [-0.507, -0.381]; pairs of men -0.00020 [-0.00058, +0.00017] | kept |
| 122 | Places also correct the start chances | 17,387 men | +0.0106 [+0.0064, +0.0147] | rejected |
| 123 | One match, one mood: shared scatter | 2,280 matches | joint numbers -0.0020 [-0.0049, +0.0010] | rejected |
| 124 | One match, one mood: by ranks | 2,280 matches | joint numbers -0.0077 [-0.0111, -0.0043], p 0.00001; single sides -0.0026 [-0.0036, -0.0015] | kept |

**Correction to 116 and 98.** Both were first compared with the spread of the first release, not of version 2. Run again
against version 2, 116 gives the number above and stays rejected. 98 had been dropped before the mistake mattered.

**121 is better, not finished.** With a back four, exactly four defenders start in 83.2% of real line-ups, 41.0% as released
and 71.3% now. With a back three, five defenders start in 63.6%, 27.4% and 40.8%. What is left comes from start chances and
formation chances being two separate models.

**124 has one part that is worse.** The total of yellow cards scores +0.0143 [+0.0103, +0.0182] worse, while shots
(-0.0271 [-0.0366, -0.0175]) and corners (-0.0175 [-0.0245, -0.0105]) are better. The measure smooths every count by 1.2,
which favours narrow forecasts of small counts, so part of this may be the measure; it was fixed in advance and stands.

**Added at 11:09 WIB**, before it was written or run. The count is now 125 and the bar 0.00040.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 125 | Possession leans on the match | The scatter of possession is drawn together with the ranks of the ten counts (home less away) instead of apart from them; its spread stays | a side with far more shots and corners than expected had the ball more; drawn apart, the statistics of one match contradict each other | learned on 2015/16 and judged on 2017/18, and the other way round. Measure: log chance of the possession seen, given the counts of the same match. Kept when better with p below the bar |

**125, result.** Kept. Learned on 2015/16 and judged on 2017/18 the log chance improves by 0.0870 [0.0386, 0.1353], the other way
round by 0.0684 [0.0208, 0.1159]; both together (760 matches) 0.0777 [0.0438, 0.1116], p 0.000007. The scatter left over goes from
0.326 to 0.300 and from 0.348 to 0.313.

**Added at 11:13 WIB**, before either was written or run. The count is now 127 and the bar 0.00039.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 126 | Yellow cards of one side, narrower than chance | A man is booked once at most, so a side's yellow cards scatter less than a Poisson count. One number, the variance as a share of the mean, learned together with the tie between the sides; drawn as a binomial count | with 124 the total of both sides is a little too wide (variance over mean 1.22, real 1.12) | same seasons and matches as 124. Kept when the total of yellows and the single sides' yellows together (mean of the two log scores) improve with p below the bar |
| 127 | A scorer's rate by position | The average a man's record is pulled to, and his own expected goals (or expected assists), are multiplied by one number per position: goals per expected goal of that position in earlier seasons, shrunk to one | defenders are given 15.7% of goals and score 12.3%, forwards 54.1% and 59.3%; if defenders finish worse than their chances say, the blend, which trusts chances at 0.85, gives them too much | learned on seasons before each judged one, Understat 2016/17 to 2023/24, judged 2020/21 to 2023/24 with minutes known. Measure: log chance of the man who scored (and, apart, who assisted) |

**127, result.** Rejected. With minutes known the scorer model already gives defenders 12.3% of goals (real 11.6%), midfielders
21.7% (22.6%) and forwards 65.9% (65.7%) in 2020/21 to 2023/24. Log chance of the scorer -0.00003 [-0.00056, +0.00049] over 4,257
goals, of the helper -0.00022 [-0.00078, +0.00035] over 3,011. So the rates are not the fault on that source.

**Added at 11:15 WIB**, before it was written. The count is now 128 and the bar 0.00039.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 128 | This season's chances by position (repair) | The shot values of this season's file are multiplied by one number per position: goals over expected goals of that position in this file, both divisions, shrunk to one with the weight of 50 goals, as in 127 | the source is not the one the blend was tested on. In it defenders hold 19.3% of the expected goals without penalties and score 14.4% of the goals: 165 goals where 212 were expected at the file's own level, 3.2 standard errors. On the old source the same gap was 7% | cannot be scored on past seasons, the file has one season. It is a correction of units, like this season's xG rate, and is reported as unproven. 127 shows the step does no harm on the old source (interval includes zero) |

**126, result.** Kept. Yellows of both sides and of one side together -0.00765 [-0.00919, -0.00611], p below 1e-20, 2,280 matches; the
total alone -0.0064 [-0.0089, -0.0040], single sides -0.0089 [-0.0098, -0.0080]. Variance over mean of a side goes from 1.02 to 0.94,
real 0.96. Against the release before 124 the total stays +0.0079 worse on this measure, whose smoothing of 1.2 favours narrow counts.

**Shot values, a repair of two plain errors (no candidate, nothing to choose).** Goals and other shots of a drawn match come from
real ones apart, so the value a real shot carried is not its chance here. The value is now the chance that goal was drawn with,
by kind of shot, division and match, learned on 30 drawn matches a fixture and checked on 30 others: 40,345 expected goals for
40,335 goals over 390,387 shots. In the trial's 38,814 shown shots: Premier League 1.00 +-0.05, Championship 0.97 +-0.04; before 0.90 and
0.91. "Counter attack" was only ever written on goals; now missed shots carry it too, 0.60 times as often as goals, from 418
matches of open event data (73 of 589 goals, 419 of 5,655 other shots with the foot in open play).

**Added at 11:19 WIB**, before either was written or run. The count is now 130 and the bar 0.00038.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 129 | Places correct the start chances in part | 122 with a weight of 0, 0.25 or 0.5 on the corrected odds | defenders' start chances add up to 3.99 a side where the formations hold 4.12, and by club from -0.88 to +0.65 | the weight is chosen on the seasons before each judged one, from 2019/20; judged 2020/21 to 2024/25, log loss of single start chances. One try; if it fails the gap stays open |
| 130 | Men who really play at the back (repair) | A man filed as a midfielder or forward who was a back in more than half of his last season's starts (8 or more) takes that place | Keane Lewis-Potter is filed as a left midfielder and started 14 of 21 as left-back | nothing to choose; kept unless the log chance of the real ten gets worse |

**129 and 130, results (11:20 WIB).** 129 is kept: the weight 0.25 was chosen before every judged season, log loss of single start chances
-0.00265 [-0.00370, -0.00160], p 0.0000008, 14,742 men, Premier League 2020/21 to 2024/25, next match. It is tested on next matches
of the Premier League only and used for all. 130 is rejected: in the 46 sides where it changes a place, the real ten become less
likely, loss +0.56 [+0.03, +1.10]. So wrongly filed men are not the cause of the gap in the back line.

**Added at 11:22 WIB**, before either was written or run. The count is now 132 and the bar 0.00038. These are the last two of this round.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 131 | Booking minutes from recent seasons | The minutes of yellow cards are learned from the last 2, 3, 5 or all seasons since 2012/13 | added time grew: 30.9% of bookings came after minute 75 in 2012/13 and 32 to 35% since 2022/23; drawn 28.4% | the span is chosen on the seasons before each judged one, from 2015/16; judged 2018/19 to 2024/25, log chance of the minute |
| 132 | When English sides change men | Two more terms in the law for a window: England from minute 47 to 60, and England after minute 75 | drawn 18.9% of changes from 45 to 60 minutes and 40.0% after 75, real 15.0% and 45.9%; the law is learned on five leagues and England differs only at half-time | learned on the seasons before, judged on the Premier League 2023/24 and 2024/25, log chance that a window opens in a minute |

**131 and 132, results (11:23 WIB).** Both rejected. 131: 9,466 bookings, -0.00121 [-0.00236, -0.00007], p 0.04, not past the bar. 132: 1,491
sides, -0.0016 [-0.0035, +0.0003] a side, p 0.10. The gap in drawn bookings had another cause: events keep their distance from
each other, which pushed bookings out of the crowded last minutes, 28.4% after minute 75 where the learned clock says 32.3%. The
clock is now leaned until the drawn minutes are the learned ones; that changes no chance, only drawn times. Changes from
45 to 60 minutes stay too many in drawn matches (18.5% against 15.2% in 2024/25) and after 75 too few (40.4% against 45.6%): open.

**State of round four at 11:45 WIB with 132 candidates.** Repairs and measurements of the last hours; no new candidate among them. Two faults are being looked at again before version 3 is frozen: goals by position, and over 2.5 goals.

- **128, result.** Stated goals by defenders fell from 15.6% to 13.7% in the Premier League and from 17.8% to 15.7% in the Championship;
  this season they have scored 11.8% and 15.9%. It rests on one season, so it stays an unproven repair.
- **Helpers.** Nobody assists his own goal, and dividing the rest took assists from the men who score most. A man's drawn share
  now meets his stated one: over 1,527 drawn matches the assists of forwards are 0.2 standard errors off, of defenders 1.1.
- **Position labels.** Forwards score 50.8% of goals on this season's file and 59.3% on Transfermarkt. This season's file calls more wide
  men midfielders: 2.4 forwards start a side here, 2.8 there beside a back four. With Transfermarkt's positions given to our men by name (the coordinator's
  check, `audit/agreement/positions.py`), forwards have 52.4% of this season's real goals and the forecast says 53.2%; defenders 12.7% and 14.8%. The 59.3%
  that started the search was the wrong yardstick (the coordinator's mistake): older seasons, with more men called forwards. No fault left, nothing changed.
  Version 2's 15.6% for defenders was a fault, and 128 repaired it. The back four is not explained by labels: 69.7% have exactly four defenders on the
  same list of positions, against 84.4% in real matches. Still open.
- **Starters of the shown matches** (12:40 WIB, after a check of the export came close to its limit). A drawn season carries its own injuries and
  bans, but the stated chance to start already holds the chance of being out, so an absence counted twice. Over 60 drawn seasons men
  stated at 60 to 90% started 1.5 to 3.1 points too seldom. The chance of a man who is not out in that season is now the stated one
  divided by the share of seasons in which he is not out, measured on 60 other drawn seasons. Largest gap in any fifth of the scale
  now 0.8 points. Only drawn matches change, no stated chance.
- **Assists.** This season's official record has an assist on 305 of 433 Premier League goals, 70%; drawn 70%. Transfermarkt's 76%
  counts won penalties and rebounds. Left as it is.
- **Red cards were judged unfairly before.** Repair 102 was scored with a man's minutes known, but a man sent off has few minutes because of
  it. With the minutes unknown the repair still helps, -0.00118 [-0.00156, -0.00080], slope 0.30 to 0.65; against giving everybody the
  average it gains -0.00033 [-0.00070, +0.00004], **not proven**. Bookings the same way: -0.00176 [-0.00232, -0.00120], slope 0.67 to 0.75.
- **Shown seasons.** The three drawn versions of every match share three seasons of injuries, so one long absence could hide a man from a
  third of them. The three are now picked from 60 so that men take part as often as stated (squared gap 5.63 to 4.13). Only presence is
  looked at, never a score.
- **Season doubt again, with the season centred on the match forecasts:** 50% can mean 46.7 to 53.5%, 5% 2.9 to 7.7%, 1% 0.39 to 2.2%.

## 133 to 135: chances of more than 2.5 goals

Registered by the coordinator in `totals.md`, with the full rules. The count is now 135 and the bar 0.00037 (0.05/135).

| # | Candidate | What it is | Judged on | Result | Decision |
|---|---|---|---|---|---|
| 133 | One slope of totals shared by all divisions, each leaning its own way | run from outside, `audit/totals/test133.ts` | 33,285 matches | over 2.5 +0.00013 [-0.00019, +0.00045] | rejected by its rules 1 and 2 |
| 134 | The same pull, each division starting at 1 | same | 33,285 | over 2.5 +0.00011 [-0.00016, +0.00038]; exact +0.00013 [-0.00023, +0.00049] | rejected by its rule 1 |
| 135 | Level of 103 and pull of 134, in the two English divisions only | built in the engine, `engine totals`, run once | 8,804 matches, 2012/13 to 2024/25 | exact -0.00039 [-0.00093, +0.00016], p 0.16; win-draw-loss +0.00008 [-0.00006, +0.00023] | rejected: the second mean had to be at most zero. The rule was strict and was kept; the blind part was not opened and nobody tries a fourth version. Details in `totals.md`; both halves go into the ledger as challengers |

**135, details fixed at 11:57 WIB, before it was built or run** (`totals.md` leaves them open):

- The base is the present version 3 candidate, the forecasts of `rates.csv`.
- "The settings it chose itself" are the ones written down when 103 ran, season by season; from 2023/24 on: start variance 0.0005, half carried
  over the summer, no drift. They are not chosen again, so 2025/26 cannot choose them. The level learns from the unmended forecasts, match day by
  match day, and its doubt goes into the grid as in 103.
- The pull is learned as in the outside test: slope of a Poisson line with its own height, model error, prior around 1 with the width estimated from
  all divisions, at least 5 seasons, always from unmended forecasts of seasons before.
- Both move the two sides' rates by one factor. The level does not feed the pull, nor the pull the level.
- The blind part runs only if the past seasons pass. 2025/26 and 2026/27 have been seen in other questions, and the size of this season's level was known,
  so for the level the blind part says little.

## 136 and 137: minutes in the Young Player award (13:43 WIB)

A repair the audit asked for, not a goal-model idea. Judged on the six winners from 2019/20 to 2024/25, each season left out in turn, against the plain
rule (place by club and goals plus assists).

| # | Candidate | Winner's chance, plain and new | Better in | Decision |
|---|---|---|---|---|
| 136 | The chance of the place times the share of the season to a power, the power learned from past winners of both voted awards (4 to 6) | 15.6%, 15.5% | 4 of 6 | rejected. It favoured 90% over 60% of a season, which past votes did not: the winner of 2020/21 played 47% and fell from 44% to 6% |
| 137 | Full weight from the least share any past winner played (47% of the season), below it the square of what is missing | 15.6%, 18.5% | 5 of 6 | taken. Gain in log chance 0.170 a season, 95% interval 0.025 to 0.316 with six values |

The interval of 137 looks better than it is: the form was chosen after 136 had failed on the same six winners, and the least share comes from
one man. What is safe is the plain fact behind it: nobody who hardly played has won. Men with less than a tenth of the season held 12.8% under the plain
rule on average and 0.2% now. The Player of the Season award has the same fault in small (3.2% for men without a minute) and was left alone.

# Round five: the named eleven, unseen leagues, and the last untested fields

## Rules, written at 19:15 WIB on 26 December 2026, before any line of this round was written or run

**Count.** 137 stand above. The take-on study of today adds ten (place, own percentile, success by place, own success, opponent, share of the ball,
home, coming on, score, later rounds), so 147. The four below make 151 and the bar is p below 0.00033 (0.05/151). Whatever is added later in this
round is registered here first and raises the count.

**Are there seasons neither line-up candidate has touched?** Not in the leagues used so far. England to 2024/25 and Spain, Germany, Italy and France
to 2023/24 were the seasons 2 and 4 were judged on. England 2025/26 and the sealed seasons of the other four are spent exams of the goal model, and standing
orders forbid choosing anything on them; they are not opened here. **But nine leagues in the Transfermarkt files have never been read by any
model here**: Turkey, the Netherlands, Portugal, Belgium, Russia, Greece, Scotland, Ukraine and Denmark, 2012/13 to 2025/26, with results,
elevens, minutes and values. (Only counts of rows were looked at before this was written: how many matches have 22 starters.) They are the unseen test.

| # | Candidate | What it is | Fixed in advance |
|---|---|---|---|
| 148 | 2 again: linear, named eleven, inputs as when it was found | weights learned on the five known leagues only, seasons before the one judged; applied to the nine | five numbers, ridge 20 |
| 149 | 4 again: graph, named eleven, same inputs | same; average of three copies | 16 and 8 units, 5 passes |
| 150 | Linear with what live mode really knows | this season only totals per man are published, not match by match. So the usual share takes this season as one flat average before last season's matches, and a man's plus-minus stands still from the summer on. Goals, assists, minutes and the last day he played are known. Only the eleven is typed in, not the bench: the tenth of a match a starter usually misses goes to the men who usually play and do not start, by their usual share | as 148 |
| 151 | Graph with what live mode really knows | same | as 149 |

- **The model that is corrected** in the nine leagues is v2's own recipe refitted before each season on all fourteen leagues. There are no shots in the nine, so its
  strengths there rest on goals alone and it is weaker than in England. A correction can look larger against a weaker model. Therefore the same
  comparison is also run in the five known leagues with shots taken away, to show how much of the gain comes from that. The size quoted for England stays the
  one from English seasons.
- **Judged**: 2014/15 to 2025/26, every match of the nine leagues in which both clubs have twelve league matches behind them and both elevens are on file. Errors by league and week.
- **A candidate holds** when its 95% interval of the exact-score loss is below zero, p beats the bar, and win, draw, loss is not worse (mean at most +0.0005).
- **What is used**: only 150 or 151, because 148 and 149 need line-ups nobody publishes this season. The graph if it holds and its mean is not above the linear one's; else
  the linear one if it holds; else nothing, and the team-sheet step is not built. The one that is used must also have a mean below zero in the English development seasons with the
  same inputs.
- Where the elevens come from (looked up at 19:18 WIB, 12 minutes before Aston Villa v Leeds United, before any run): the open address of Matchday Nightly has 45 or so parts and none carries an eleven, before or
  after kick-off. So a person types them into a small file, and 150 and 151 were given the rule about the bench above.
- One run. No setting is changed after it. A repair of a plain coding fault is allowed and written down.
- **Shuffled test**: the same training with every league's results dealt out again at random within the season must show no gain on the nine leagues. A second one keeps the results and deals the elevens out at random
  among the matches of a league's season, in training and in judging: also no gain. If either gains, the test itself is broken.
- What it can never show: anything about the Championship. Transfermarkt has no elevens for it, so the step speaks for the Premier League only.

### What came out (19:21 WIB on 26 December 2026, `engine elsewhere`, one run, `data/processed/audit/elsewhere.txt`)

| # | Candidate | Nine unseen leagues, 24,813 matches: exact score (95%) | p | Win, draw, loss (95%) | England, known seasons, 4,014 matches | Verdict |
|---|---|---|---|---|---|---|
| 148 | linear, every match known | -0.00334 [-0.00437, -0.00231] | 2.0e-10 | -0.00299 [-0.00373, -0.00225] | -0.00349 [-0.00580, -0.00117] | holds, cannot be used: nobody publishes this season's elevens |
| 149 | graph, every match known | -0.00442 [-0.00573, -0.00311] | 3.4e-11 | -0.00311 [-0.00408, -0.00214] | -0.00612 [-0.00909, -0.00315] | holds, cannot be used either |
| 150 | linear, totals only | -0.00232 [-0.00335, -0.00128] | 1.1e-5 | -0.00250 [-0.00320, -0.00180] | -0.00315 [-0.00535, -0.00095] | holds, but the graph is better |
| 151 | graph, totals only | -0.00399 [-0.00525, -0.00273] | 5.6e-10 | -0.00255 [-0.00348, -0.00163] | -0.00590 [-0.00878, -0.00302] | **holds; this one is used** |

- Graph against linear with totals only: -0.00167 [-0.00271, -0.00063]. On win, draw, loss they are the same: -0.00006 [-0.00070, +0.00059].
- By league 151 is below zero in all nine, but in five of them the interval holds zero (Netherlands, Belgium, Russia, Scotland, Denmark).
  The gain is largest in Ukraine and Turkey (-0.0091, -0.0074).
- By time: 2014 to 2017 -0.00523, 2018 to 2021 -0.00435, 2022 to 2025 -0.00238 [-0.00477, +0.00000]. **It has been getting smaller**; for the
  coming matches count on the last number, not on the average.
- Taking shots away from the model in the five known leagues changes the gain from -0.00390 to -0.00393: the weaker model of the nine leagues does not blow it up.
- Shuffled results in training: +0.148, far worse, no gain. Shuffled elevens: -0.00046 [-0.00099, +0.00006], not a gain by the rule, but up to a tenth of the
  gain may be the network tidying the rates in general and not the elevens.
- The new description of a match agrees with the frozen one: the five numbers differ by 0.026 at most over 19,396 matches.
- The -0.0022 quoted before counts every match, also those of the Championship and of years without line-ups; where it speaks it was -0.0035.

### 152: the same graph with nothing the live step will not have (rules written at 19:28 WIB on 26 December 2026, before it was run)

While the step was being built, one gap showed: 151 was given market values as they were on each match day, and the values on file end in June 2026. So in live mode
they stand still from the summer on, and 151 had more to go on than the step will have.

- **152** is 151 with every value, and the average a value is held against, as they stood on 1 July before the season, in training and in judging. Nothing else changes. Count 152, bar
  0.00033 (0.05/152). Same matches, same measure, one run, same rule for holding.
- It looks at the nine leagues a second time. It can only know less than 151 did, so this look cannot flatter it by choice. **Whatever it gives is the number quoted for
  the step**, and 151 is no longer quoted for it.
- If it does not hold, the step is built without values or not at all; that would be a new candidate and would be registered first.

What came out (19:30 WIB, `engine elsewhere-summer`, one run, `data/processed/audit/elsewhere-summer.txt`):

| What is known | Where | Matches | Exact score (95%) | p | Win, draw, loss (95%) |
|---|---|---|---|---|---|
| 152 | nine unseen leagues | 24,813 | -0.00363 [-0.00481, -0.00246] | 1.4e-9 | -0.00213 [-0.00301, -0.00126] |
| 152 | the same, 2022 to 2025 only | 8,354 | -0.00280 [-0.00503, -0.00056] | 0.014 | -0.00136 [-0.00298, +0.00025] |
| 152 | five known leagues | 17,730 | -0.00321 [-0.00455, -0.00186] | 3.2e-6 | -0.00200 [-0.00305, -0.00095] |
| 152 | England, known seasons | 4,014 | -0.00611 [-0.00888, -0.00335] | 1.5e-5 | -0.00322 [-0.00540, -0.00104] |
| 152 less 151 | nine unseen leagues | 24,813 | +0.00035 [-0.00005, +0.00075] | 0.085 | +0.00042 [+0.00012, +0.00073] |

**Holds. The step uses 152.** For matches to come, expect about -0.003 (the recent years) in the Premier League, not the -0.006 of the English development seasons:
those were looked at many times.

### The proof against overfitting, and the leader of the goal race

**Added at 20:53 WIB on 26 December 2026**, before the player part was run. The count is now 153 and the bar 0.00033.

The proof chooses nothing, so it has no candidates: every kept layer is judged as it stands on nine leagues that no layer was
built on. One gap is decided there, because all 50 league seasons of the five known leagues were already used five times on it
(steadier luck, 97, 115, 119, bans to come).

First a measurement, fixed in advance: on the nine leagues, seasons 2014/15 to 2025/26 in which every club met every other
once at home and once away, what is the leader on 26 December given, and how often does he finish top? If the interval of the gap
includes zero there, the 0.58 against 0.74 to 0.80 is not shown to be a fault and the race stays as it is.

| # | Candidate | What it is | Why | Fixed in advance |
|---|---|---|---|---|
| 153 | Steadier luck in the goal race | The scatter of a man's goals to come, two numbers from a grid of 25 | on the known leagues it won the race and lost the high totals, so it was left out for want of data | chosen on all known seasons by the race loss, then judged once on the nine leagues, three dates a season. Kept when the race loss is below zero past the bar and the men's own counts are not worse |

**What came out** (`engine unseen-men`, one run; written 21:19 WIB on 26 December 2026). On the nine leagues 88 league seasons are plain double rounds.

Shared first places are split, as they are in the stated chance (two men level at the top count half each); the version without the split stands in brackets.

| Leader of the scoring race on | Known leagues, 45 races: given, finished top | Gap (95%) | Nine unseen leagues, 88 races: given, finished top | Gap (95%) |
|---|---|---|---|---|
| 1 November | 0.451, 0.563 (0.600) | -0.112 [-0.220, -0.004] | 0.412, 0.451 (0.489) | -0.039 [-0.127, +0.049] |
| **26 December** | 0.570, 0.685 (0.733) | -0.116 [-0.210, -0.021] | 0.544, 0.545 (0.591) | **-0.001 [-0.082, +0.079]** |
| 1 March | 0.721, 0.789 (0.822) | -0.068 [-0.157, +0.021] | 0.720, 0.761 (0.807) | -0.042 [-0.110, +0.026] |

By the rule fixed beforehand the gap on 26 December is **not shown to be a fault**, and the race stays as it is. Where nobody had looked, the leader finished top exactly as often as he was told. What
made us look was 35 races of the leagues the race was built on, and comparing without splitting shared tops made it larger. (The split was missing in the first run of this measurement; it was a fault of the count, corrected before this
was written. The rule gives the same answer either way: -0.047 [-0.133, +0.039] without it.)

| # | Race loss, nine unseen leagues (95%) | The leading men's own counts, same leagues | Decision |
|---|---|---|---|
| 153 | -0.019 [-0.072, +0.034], p 0.48 | **+0.109 [+0.087, +0.131]**, worse | **rejected**, no gain where nobody had looked, and it harms the men's own totals |

### Fields nobody had tested: 154 to 162

**Added at 20:59 WIB on 26 December 2026**, before any of them was run. The count is now 162 and the bar 0.00031 (0.05/162). A scan of every file in `data/raw`
against every column the engine reads left these. Each is one term (or a few numbers) on top of the frozen goal model, weights learned on earlier seasons,
judged on the same outer matches as every match fact before. One try each. **Kept only if** the exact-score interval is below zero past the bar **and**
the same term, with weights from the five known leagues, also gains on the nine unseen ones (where the field exists there). Nothing that fails is tuned.

| # | Field | What it is |
|---|---|---|
| 154 | corners (`football-datasets`, `other-leagues`) | corners won by a side and given away by the other, last 19 matches, against the league |
| 155 | fouls and yellow cards (same files) | fouls and yellow cards of both sides, last 19 matches, against the league |
| 156 | market value over the summer (`player_valuations`) | how far the squad's value has moved against the league since the last match of last season, fading as the season goes on |
| 157 | `transfer_fee` (`transfers`) | money paid less money received in the last 365 days, both sides |
| 158 | who stayed (`transfers`, `appearances`) | share of last season's minutes played by men still at the club, fading as the season goes on |
| 159 | earlier meetings of the two clubs (all result files) | goals over expectation in their last six meetings within five years |
| 160 | the manager's own record (`games.home_club_manager_name`) | goals for and against over expectation in his matches at other clubs, fading with his matches here |
| 161 | formations (`games.home_club_formation`) | back three lately, own, theirs, and both at once |
| 162 | `gust_kmh` (`match-weather`) | gusts, and gusts over 60 km/h, England only |

**What came out** (`engine untested`, one run, `data/processed/audit/untested.txt`; written 21:19 WIB on 26 December 2026). 33,285 matches of the known leagues; below zero is better.

| # | Field | Exact score (95%) | p | England only | Nine unseen leagues, where it speaks (matches) | Decision |
|---|---|---|---|---|---|---|
| 154 | corners | -0.00014 [-0.00076, +0.00048] | 6.6e-1 | +0.00006 [-0.00092, +0.00103] | not on file there | **rejected** |
| 155 | fouls and yellow cards | +0.00024 [-0.00009, +0.00057] | 1.6e-1 | +0.00039 [-0.00009, +0.00086] | not on file there | **rejected** |
| 156 | value over the summer | +0.00003 [-0.00021, +0.00027] | 8.2e-1 | +0.00028 [-0.00012, +0.00067] | -0.00012 [-0.00049, +0.00026] (25,977) | **rejected** |
| 157 | money paid and received | +0.00034 [-0.00015, +0.00083] | 1.8e-1 | +0.00053 [-0.00020, +0.00126] | -0.00030 [-0.00048, -0.00011] (23,875) | **rejected** |
| 158 | who stayed | +0.00016 [-0.00003, +0.00034] | 9.6e-2 | +0.00028 [-0.00006, +0.00062] | +0.00013 [-0.00009, +0.00036] (25,980) | **rejected** |
| 159 | earlier meetings | +0.00005 [-0.00014, +0.00023] | 6.1e-1 | +0.00005 [-0.00025, +0.00035] | +0.00013 [-0.00007, +0.00032] (24,319) | **rejected** |
| 160 | the manager's own record | +0.00133 [+0.00076, +0.00190] | 5.3e-6 | +0.00083 [+0.00004, +0.00162] | +0.00007 [-0.00020, +0.00033] (20,615) | **rejected** |
| 161 | formations | +0.00019 [+0.00002, +0.00036] | 2.9e-2 | +0.00023 [-0.00005, +0.00050] | +0.00038 [+0.00004, +0.00072] (13,287) | **rejected** |
| 162 | gusts | - | - | - | - | **could not be tested**: the column is empty in all 14,882 rows |

None is kept. Two are worth a word. Money paid and received (157) gains on the unseen leagues (-0.00030, p 0.002) and not on the known ones (+0.00034): that is neither past the bar nor
the same sign twice, so it stays out. The manager's own record (160) made the known leagues clearly worse: weights learned on few managers do not carry over.

### The goal level of a division, on matches nobody had looked at: 163

**Added at 21:03 WIB on 26 December 2026**, before it was run. Count 163, bar 0.00031 (0.05/163). Goals in this season's Championship run about 0.24 a match above the forecast. This is not a fourth
version of the totals: **163 is candidate 103 exactly as it was frozen** (start variance 0.0005, no drift, the carry-over it chose for each season; 2025/26 takes the last one), judged once on the
nine unseen leagues, 2014/15 to 2025/26. Holds when the exact-score interval is below zero past the bar and win-draw-loss is not worse (upper end at most +0.0003).

With it goes a measurement that chooses nothing: in every past league season, how much of the gap between goals and forecast up to 26 December was still there after it.

**What came out** (`engine untested-level`, one run, `data/processed/audit/untested-level.txt`; written 21:23 WIB on 26 December 2026).

| 163, the level of 103 | Exact score (95%) | p | Win, draw, loss (95%) |
|---|---|---|---|
| Nine unseen leagues, 26,364 matches | -0.00023 [-0.00045, -0.00000] | 0.045 | +0.00001 [-0.00005, +0.00007] |
| Known leagues, as before | -0.00012 [-0.00035, +0.00011] | 0.32 | +0.00000 [-0.00006, +0.00006] |

**Not kept**: far from the bar of 0.00031. It leans the right way on both, by an amount nobody would notice.

**How much of a gap lasts?** This matters more for the Championship.

| | Divisions' seasons | Share of the gap up to 26 December still there afterwards (95%) | Seasons that ran 0.15 or more above the forecast: gap before, gap after |
|---|---|---|---|
| Known leagues, seven divisions | 88 | 0.15 [-0.04, 0.34] | 16: +0.233, then +0.025 goals a match |
| Nine unseen leagues | 94 | 0.27 [0.08, 0.46] | 21: +0.225, then +0.055 |

So of the Championship's +0.24 goals a match one should expect about +0.04 to +0.06 for the rest of the season. **Most of that gap is what seasons do and then stop doing.** Correcting for all of it
would make the second half worse. The forecast stays as it is.

### Counts per man nobody had tested: 164 to 166

**Added at 21:20 WIB on 26 December 2026**, before any was run. Count 166, bar 0.00030 (0.05/166). `understat-rosters` holds three counts per man and match the engine never read. Each is mixed into his chances with one
weight out of 0, 0.15, 0.3, 0.5, 0.75, chosen on 2016/17 to 2019/20 by the loss of naming the man, then judged once on 2020/21 to 2023/24. There is no second set of leagues
with these counts, so passing the bar is all that can be asked; and only shots exist for this season, so 165 and 166 could at most say something about a man's past.

| # | Field | What it is |
|---|---|---|
| 164 | `shots` | who scores: his shots, each worth the usual chance of his position, beside his expected goals |
| 165 | `key_passes` | who sets goals up: his passes that led to a shot, each worth the usual, beside his expected assists |
| 166 | `xGChain` | who sets goals up: the chances he had a part in, each worth the usual, beside his expected assists |

**What came out** (`engine untested-men`, one run, `data/processed/audit/untested-men.txt`; written 21:31 WIB on 26 December 2026). Judged on 2020/21 to 2023/24.

| # | Field | Weight chosen | Naming the man, change in loss (95%) | p | Decision |
|---|---|---|---|---|---|
| 164 | shots, who scores | 0.15 | **-0.00225 [-0.00327, -0.00123]** over 4,257 goals | 1.6e-5 | **kept**, past the bar of 0.00030; in the v3.2 candidate |
| 165 | key passes, who sets up | 0.5 | -0.00557 [-0.00878, -0.00237] over 3,011 goals | 6.6e-4 | **rejected**: short of the bar, and no key passes are on file for this season |
| 166 | chances he had a part in | 0 | nothing to judge, every weight was worse on the choosing seasons | - | **rejected** |

164 is small next to what a man's record is worth (-0.0541). It holds for the Premier League only, is judged on one league, minutes known, and with Understat's shots, while this season's shots come from
FBref. The race for most goals was not tested with it. No match chance changes by it: it only divides a side's goals among its men.

**No candidate is added after 166** (order of the coordinator, 21:28 WIB). The round ends here: 166 candidates, bar 0.00030.

## The names repair in v3.2 does move match chances (written 21:56 WIB on 26 December 2026)

Not a candidate and not a gain: a wrong input put right. It was not tested on past seasons, because there the squads come from Transfermarkt's own numbers and no name has to be joined.

**The input.** `world.rs`, `squad_values()`: the log of the sixteen highest values of a club, less the division's average. A man without a Transfermarkt number (`Player.transfermarkt`) was left out, as if the club did not
have him. `roster.rs`, `second_look()`, now finds the number of 16 such men.

| Club | Men who enter the sixteen (million euro, raw file) | Sum of the sixteen | Input v3.1 | Input v3.2 |
|---|---|---|---|---|
| Everton | Mykolenko 25, Alcaraz 15 | 319 to 351 | -0.409 | -0.327 |
| Ipswich Town | Abdul Fatawu 20 | 244 to 256 | -0.677 | -0.642 |
| Brentford | Yarmoliuk 32 | 476 to 492 | -0.009 | +0.011 |
| Arsenal | Gabriel Magalhães 75 | 1075 to 1110 | +0.806 | +0.825 |
| Tottenham Hotspur | Sávio 35 | 612 to 627 | +0.242 | +0.254 |
| Liverpool | Alisson 15 | 826 to 828 | +0.637 | +0.624 |

The average of the division rises by 0.013 with them, so every other valued club falls by 0.013 (Sunderland -0.234 to -0.247) without anything new about itself. Hull and Coventry carry the usual value of a promoted club and do
not move. The other joined men are below their club's sixteen or have no value on file.

**Checked** outside the engine, from `players.csv` and `player_valuations.csv`: each man found again by date of birth and a shared word in his name, one fitting man each; the change of every valued club agrees with the engine to
within 0.002. The model had learned from squads that count these men (Mykolenko stands in 74 Everton line-ups since August 2024).

**Two runs that settle the cause** (2,000 seasons each; the chances of a match do not depend on that number):

| Run | Against | Win-draw-loss, score grid, expected goals of all 509 matches |
|---|---|---|
| the program of v3.2 told to be v3.1 (`ENGINE_BASE=v3.1`) | v3.1 | the same to the last digit |
| v3.2 with everything new, but the joined men kept out of the squad values | v3.1 | the same to the last digit |
| v3.2 a second time | v3.2 | the same to the last digit |

So the squad values are the only thing that moves a match, and 164 moves none. All joined men with both birth dates: `names-joined.md`.
