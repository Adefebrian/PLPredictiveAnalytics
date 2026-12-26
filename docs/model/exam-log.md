# Exam log

The locked exam is season 2025/26, both divisions. Development, tuning and every
keep-or-reject decision used seasons up to 2024/25 only.

## Written before opening (2026-12-26 00:53 WIB)

**What had been seen before.** While looking at file headers I saw one 2025/26 row
(Liverpool 4-2 Bournemouth with its odds), the name and points of the 2025/26
Premier League champion in a club info file, and row counts. No score, loss or
other measure had been computed on 2025/26. The first 2026/27 odds row was also seen.

**What was already released.** `data/forecast/v1` had been written and had passed
`contracts/check.ts` before the exam. The 2025/26 results are part of the history
that the 2026/27 forecast learns from, as in v0.

**The question.** Does the released match model (dynamic strengths learned from
chances) have a lower 1X2 log loss than the reference (v0 Dixon-Coles) on 2025/26,
in each division and in both together? Paired bootstrap by week, 95% interval.

**Also reported, not used to choose anything.** The rejected candidates; market
opening and closing prices for the Premier League; coverage of season ranges and
match statistics; starting chances; 2026/27 matches so far.

**Rehearsal.** The same command was run on 2024/25 first. That run printed the
2026/27 matches so far, so those numbers were known before the exam: Premier League
+0.016 [-0.006, +0.040] against the reference (worse, not proven), Championship
-0.006 [-0.014, +0.004]. Nothing was changed because of them.

**Rule.** The command runs once. Whatever it prints is reported. The model is not
changed afterwards.

## Opened once: 2026-12-26 00:53 WIB

Command: `./target/release/engine exam 2025 open`. Full output is kept in
`data/processed/exam-2025.txt` (not committed).

Difference is against the reference; negative is better.

| 2025/26 | Matches | Reference | Released model | Difference in 1X2 log loss (95%) |
|---|---|---|---|---|
| Premier League | 380 | 1.03798 | 1.03039 | -0.00759 [-0.02400, +0.01014] |
| Championship | 552 | 1.06233 | 1.05922 | -0.00311 [-0.01296, +0.00722] |
| Both | 932 | 1.05240 | 1.04746 | -0.00494 [-0.01406, +0.00434] |

**Answer: better in both divisions, but not proven.** Every interval includes zero.
The gain is about 60% of what the earlier seasons showed (-0.0129 and -0.0052).

| Premier League 2025/26, 380 matches | Log loss | Released model minus market (95%) |
|---|---|---|
| Market, opening | 1.01437 | +0.01602 [-0.00048, +0.03289] |
| Market, closing | 1.01207 | +0.01832 [+0.00263, +0.03493] |

**The market's closing prices were clearly better than the model.**

| Rejected candidates on 2025/26 | Premier League | Championship |
|---|---|---|
| Dynamic strengths, goals only | +0.00247 | -0.00297 |
| Elo | -0.00024 | -0.00411 |
| Trees | -0.01063 | -0.00436 |
| Neural sequence | -0.00895 | -0.00411 |
| Plain average | -0.00724 | -0.00413 |
| Context gate | -0.00768 | -0.00421 |

No interval here excludes zero either. Trees were ahead of the released model on this
season, but were not proven better before the exam, so the release was not changed.

| Range of final points, 2025/26 | Premier League 90% / 50% | Championship 90% / 50% |
|---|---|---|
| Before the season | 85 / 50 | 83 / 54 |
| 1 November | 85 / 35 | 88 / 42 |
| 26 December | 85 / 60 | 79 / 33 |
| 1 March | 90 / 30 | 92 / 50 |

One season is 20 or 24 clubs, so these are rough. They lean narrow, most of all the
Championship on 26 December. Title and relegation losses were mixed: v0 had the lower
title loss at most dates and the lower Championship relegation loss at every date.

Ranges for shots, shots on target, corners, fouls and yellow cards held 90.0% to 93.6%
of the time where 90% was stated. Starting chances beat "share of starts so far" by
-0.0654 [-0.0857, -0.0471] for the next two matches.

## 2026/27 so far, each match forecast on its own morning

| | Matches | Reference | Released model | Difference (95%) |
|---|---|---|---|---|
| Premier League | 159 | 1.01896 | 1.03478 | +0.01583 [-0.00630, +0.04021] |
| Championship | 264 | 1.06648 | 1.06076 | -0.00572 [-0.01375, +0.00391] |

Market on the same 159 matches: opening 1.03601, closing 1.02931. The reference is ahead
of the released model in the Premier League this season. It is not proven, and it is not
hidden here.

## Changes after the exam

The match model, its settings and the season engine were not changed. What did change:

- Three sentences in `limits`, to state the results above.
- Hash maps now keep one order, so two runs write the same bytes. The 2024/25 rehearsal
  gave the same output before and after.
- One idea was tried on seasons up to 2024/25 and rejected: a separate scatter for
  assists (see `candidates.md`).

# Second exam: Spain, Germany, Italy and France, 2024/25 and 2025/26

**Status: plan final, 2026-12-26 03:07 WIB. The exam was still closed.**

**The candidate.** The goal model as frozen that minute. SHA-256 of the list of its source
files, `data/processed/goal-model-v2.sha256`:
`54045001830cba96b87ab2be23d65770ce91659b5e1d389dad80ac2f5a01246a`. The whole engine source is
kept in `data/processed/frozen/engine-v2-source.tar.gz`
(`c60177d1992f4dc6daabb831edb63067d6d05c3817a1c0820d762b193e5b4d94`). The layers: strengths with
two memories, squad value and what is left to play for, trees, goal counts.

**What may still be added later.** Set pieces, cards and awards were asked for before the
exam was opened. They divide goals the model already gives and may not change a scoreline
or a table; the ledger shows whether that held.

**The single question.** Does the released match model (v2) have a lower exact-score log
loss than the reference (v0 Dixon-Coles) on these 2,744 matches?

**Answer rule.** Matches are grouped by country and week. Better: the 95% interval lies
below zero. Worse: it lies above zero. Otherwise: not proven.

**Procedure.** The same walk-forward run as in development. Every match is forecast on
its own morning. Before each season the model is refitted on all earlier seasons, so
2024/25 results teach the 2025/26 forecasts. No setting is chosen on these matches.

**Also reported, not used to choose anything.** v1 as reference; 1X2 log loss; RPS; Brier;
calibration error; the model without its trees; each league, each season, promoted clubs
and the first quarter of the season; season ranges, title and relegation loss from four
dates. No odds are held for these leagues.

**What to expect.** On the rehearsal seasons 2022/23 and 2023/24 (2,818 matches, already
used in development) the difference was -0.01450 with a standard error of 0.0032. With the
same spread, 2,744 matches detect a true gain of 0.0065 half of the time and 0.0092 with 80%
chance. A gain a third as large as in development would probably not be proven.

**What had been seen before.** File names in the exam folder. In round one, two parts of
the engine read rows of these leagues: `history.rs` read minutes, goals and assists of
players in all top divisions since July 2023 to build career rates, and `shape.rs` read
formations and managers of all matches. No team result, loss or other measure was
computed on them. In round two all such rows are dropped as the files are read, and
`sealed_matches_never_come_back` and `forbidden_inputs_are_never_opened` test that.

**Rule.** The command runs once. Whatever it prints is reported. The model is not changed
afterwards.

## Opened once: 2026-12-26 03:06 WIB

Command `./target/release/engine exam2 open`, output kept in `data/processed/exam-2-result.txt`.
The source files matched their hash the minute before.

**Answer: better.** On 2,744 matches v2 has a lower exact-score log loss than v0:
**-0.01850 [-0.02490, -0.01209]**, p 1.5e-8.

| Model | Exact-score log loss | 1X2 log loss | RPS | Brier | Calibration error |
|---|---|---|---|---|---|
| v0 | 2.90053 | 0.98703 | 0.20118 | 0.58763 | 0.0236 |
| v1 | 2.89969 | 0.98668 | 0.20106 | 0.58757 | 0.0269 |
| v2 without its trees | 2.88462 | 0.97483 | 0.19756 | 0.57979 | 0.0142 |
| **v2** | **2.88204** | **0.97479** | **0.19759** | **0.57987** | **0.0140** |

| v2 against | n | Exact-score log loss (95%) | 1X2 log loss (95%) |
|---|---|---|---|
| v0, all | 2,744 | -0.01850 [-0.02490, -0.01209] | -0.01224 [-0.01655, -0.00793] |
| v1, all | 2,744 | -0.01766 [-0.02344, -0.01187] | -0.01189 [-0.01603, -0.00775] |
| itself without trees, all | 2,744 | -0.00259 [-0.00471, -0.00046] | -0.00005 [-0.00113, +0.00103] |
| v0, Spain | 760 | -0.01586 [-0.02867, -0.00304] | -0.00873 [-0.01704, -0.00043] |
| v0, Germany | 612 | -0.01720 [-0.03141, -0.00299] | -0.01548 [-0.02503, -0.00593] |
| v0, Italy | 760 | -0.02308 [-0.03403, -0.01213] | -0.01358 [-0.02177, -0.00540] |
| v0, France | 612 | -0.01738 [-0.03113, -0.00362] | -0.01170 [-0.02037, -0.00302] |
| v0, 2024/25 | 1,372 | -0.01705 [-0.02578, -0.00833] | -0.01239 [-0.01834, -0.00644] |
| v0, 2025/26 | 1,372 | -0.01994 [-0.02935, -0.01053] | -0.01209 [-0.01836, -0.00583] |
| v0, a promoted club plays | 756 | -0.02072 [-0.03536, -0.00608] | -0.01685 [-0.02640, -0.00729] |
| v0, first quarter of the season | 724 | -0.01712 [-0.02971, -0.00452] | -0.01718 [-0.02556, -0.00880] |
| v1, France | 612 | -0.01243 [-0.02489, +0.00003] | -0.00808 [-0.01684, +0.00067] |

| Season ranges, 8 league seasons, four dates each | v0 | v1 | v2 |
|---|---|---|---|
| 90% range of final points holds | 83.7% | 90.8% | 91.1% |
| 50% range holds | 44.6% | 53.6% | 53.9% |

v2 against v0: CRPS of final points -0.2646 [-0.3814, -0.1479], title loss -0.0504
[-0.2882, +0.1874], relegation loss -0.0446 [-0.0667, -0.0224].

**What this does not show.**

- It is about Spain, Germany, Italy and France. England is the product, and no unseen
  English season was left; only the forward ledger can test it there.
- The trees help exact scores, not who wins: without them 1X2 is the same.
- Title chances are not proven better than v0's.
- Eight seasons are too few to judge range coverage closely.

## England, for the record (spent seasons, run after the exam, 2026-12-26 03:09 WIB)

Output in `data/processed/yardstick-v2.txt`. v2 against v0, negative is better.

| Matches | n | Exact-score log loss (95%) | 1X2 log loss (95%) |
|---|---|---|---|
| 2025/26, Premier League | 380 | -0.02588 [-0.04845, -0.00229] | -0.00992 [-0.02693, +0.00945] |
| 2025/26, Championship | 552 | -0.01517 [-0.03242, +0.00262] | -0.00350 [-0.01544, +0.00947] |
| 2025/26, both | 932 | -0.01954 [-0.03375, -0.00559] | -0.00611 [-0.01642, +0.00478] |
| 2026/27 so far, Premier League | 159 | +0.00969 [-0.01834, +0.04091] | +0.01140 [-0.01230, +0.03620] |
| 2026/27 so far, Championship | 264 | -0.01949 [-0.03891, +0.00300] | -0.00279 [-0.01303, +0.00826] |
| 2026/27 so far, both | 423 | -0.00852 [-0.02615, +0.01086] | +0.00254 [-0.00788, +0.01441] |

**Against betting odds, 1X2 log loss (positive means the market is better).** 2025/26, 380
matches: closing +0.01599 [+0.00368, +0.02899], opening +0.01369 [+0.00147, +0.02689]. This
season, 159 matches: closing +0.00105 [-0.01557, +0.01713], opening -0.00566 [-0.02244, +0.01245].

So in England the better scorelines of 2025/26 are not repeated, or ruled out, by the 423
matches of this season, and the market was clearly better at naming the winner in 2025/26.
