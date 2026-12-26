# Total goals: chances for over 1.5, 2.5 and 3.5 are too far apart

Written 2026-12-26, 11:53 WIB, before the test was run. Counted with the other ideas in `candidates.md` as number 133.

**Fault.** Over 2.5 goals in England: slope 0.853 [0.705, 1.000] on 6,460 Premier League matches and 0.66 [0.40, 0.92] in the
Championship. A match given 60% comes true less often than 60%, one given 40% more often. Number 118 used one slope for each division on
its own, only where its interval excluded 1. That is a jump from nothing to all of a noisy number, and it lost.

**133, one slope shared by all divisions, each allowed to lean its own way.** The logarithm of a match's expected total is pulled towards the
average of its division. The pull of a division is the average of all divisions, moved towards its own record as far as that record is
sure (normal prior, its width estimated from the divisions). Learned on seasons before each judged one, at least 5 of them. Both sides' rates
are moved by the same factor, so who wins changes as little as possible. Nothing else is chosen.

**Judged on** the outer matches of all seven divisions (seasons after the ones the model was chosen on), errors grouped by match week.

**Kept as a repair when all hold:**
1. log loss of over 2.5 improves on all outer matches (mean below zero), and is not worse in either English division (mean at most +0.0001);
2. the slope of over 2.5 on all outer matches after the change has 1 inside its interval, and is nearer to 1 in both English divisions;
3. the loss of the exact score is not worse (upper end of its interval at most +0.0003);
4. the loss of home win, draw, away win is not worse (upper end at most +0.0003).

**Called a proven gain** only with p below 0.05/133 = 0.00038 on the exact score.

## Result of 133: rejected (11:54 WIB)

33,285 matches. Over 2.5: +0.00013 [-0.00019, +0.00045], slope 0.95 [0.89, 1.01] to 1.10 [1.02, 1.17]: rules 1 and 2 broken. It helps in England
(exact score Premier League -0.00054 [-0.00153, +0.00045], Championship -0.00083 [-0.00165, -0.00002]) and harms Spain (+0.00136 [+0.00022,
+0.00249]). So the fault is not shared: over all divisions totals are nearly right (0.95), the Championship is not (0.67).

## 134, each division starts from "nothing is wrong" (written 11:54 WIB, before it was run)

The same pull, but a division's slope starts at 1 and moves towards its own record as far as that record is sure (normal prior around 1, its width
estimated from all divisions, seasons before the judged one only). A division whose totals are right stays as it is; the Championship moves. It
differs from 118 in that nothing jumps from none to all. The results of 133 were known when this was written, which is why it counts as a further
idea: the bar for a proven gain is 0.05/134 = 0.00037. The rules for keeping it are the four above, unchanged.

## Result of 134: rejected (11:55 WIB)

Over 2.5 on all matches +0.00011 [-0.00016, +0.00038]: rule 1 broken (the mean had to be below zero). Exact score +0.00013 [-0.00023, +0.00049], Premier
League -0.00020 [-0.00082, +0.00042], Championship -0.00027 [-0.00084, +0.00031].

## 135, the published divisions only: level and pull together (written 11:56 WIB, before it was run)

**What is known when this is written.** Two faults act on the chances for over 2.5 goals in the divisions we publish. (1) The level: this season's Championship
has 0.24 goals a match more than forecast [+0.05, +0.43], worth about six points on over 2.5. Whole seasons have missed by up to 0.2 either way before
(Premier League 2023/24 +0.23, Championship 2020/21 -0.16). (2) The pull: slope 0.67 in the Championship, worth about two points for a match one
standard deviation from the average. 103 (level) was not proven and not worse on all divisions, -0.00012 [-0.00035, +0.00011]. 134 (pull) broke its rule on all
divisions and was slightly better in both English ones. **Limiting it to England is a choice made after seeing those numbers**, so the past seasons cannot
prove it. It has to pass matches that played no part in the choice.

**Rule.** (a) The level filter of 103 with the settings it chose itself, (b) the pull of 134, both only in the Premier League and the Championship.

**Must hold on 2012/13 to 2024/25, both divisions together (8,804 matches):** exact score and win-draw-loss with a mean at most zero and an upper end at most
+0.0003.

**Blind part, decides:** 2025/26 and 2026/27 to 20 December, both divisions together (about 1,355 matches), everything learned on seasons (for the level: matches)
before. (a) stays only if the exact-score loss does not rise. (b) stays only if the over 2.5 log loss with (a) and (b) is below that with (a) alone. The effect of
the level on these matches can be guessed from what is known; the effect of the pull cannot. They were used as an exam for other questions, so this is
a check, not proof.

## Result of 135: rejected (11:59 WIB, run once in the engine, `engine totals`)

Past seasons, 8,804 matches, level and pull together against neither: exact score -0.00039 [-0.00093, +0.00016], but win-draw-loss
**+0.00008** [-0.00006, +0.00023]. The rule asked for a mean of at most zero, so it is broken, by little. The rule was strict and it was kept. **The blind part was not opened.**

| Against neither | Exact score | Win, draw, loss | Over 2.5 | Slope over 2.5 after |
|---|---|---|---|---|
| Level alone | -0.00012 [-0.00049, +0.00026] | +0.00001 [-0.00009, +0.00012] | -0.00002 [-0.00033, +0.00029] | 0.87 [0.74, 0.99] |
| Pull alone | -0.00023 [-0.00068, +0.00021] | +0.00007 [-0.00004, +0.00018] | -0.00002 [-0.00036, +0.00032] | 0.93 [0.80, 1.06] |
| Both | -0.00039 [-0.00093, +0.00016] | +0.00008 [-0.00006, +0.00023] | -0.00006 [-0.00051, +0.00038] | 0.92 [0.79, 1.05] |
| Both, Championship | -0.00036 [-0.00113, +0.00042] | -0.00001 [-0.00020, +0.00018] | -0.00014 [-0.00076, +0.00048] | 0.69 [0.43, 0.95] |

With five seasons needed before a division may lean, the Championship was pulled in 2023/24 and 2024/25 only (0.81 and 0.79), so its past could
hardly show an effect. The fault stays open in version 3: Championship chances of over 2.5 goals are too far apart, and this season's level is too low.
Version 3 goes out without any change to the totals. Its ledger entry carries level alone, and level and pull, beside every
match as challengers, with a test fixed in `ledger.md`. That test can almost never answer the question; see the correction at the end.

**No further try after this one.** Counted as 135. The version 3 ledger entry carries every match both with and without the change. Matches
after 20 December will show which way it leans; they will not settle it (corrected below).

## Correction of clock times (13:08 WIB)

The times above for 133 and 134 were typed by hand and were wrong by two to five minutes (133 said 11:58, 134 said 11:56 and 11:58). They now
follow the record of the working session: rules of 133 saved 11:53:30, the forecasts it is judged on finished 11:53:52, test run 11:54:21; rules
of 134 saved and run in one step at 11:54:40; rules of 135 saved 11:56:15, run by the engine at 11:59. No rule or result was changed.

## Correction: new matches will not settle it (26 December 2026, 13:32 WIB)

This file said that matches after 20 December decide between version 3 and its two challengers. The independent audit worked out how likely
that is, by drawing the 508 counted matches 4,000 times from each forecast (`audit/v3/p_pow.py`):

| If this is exactly right | Chance that a challenger passes the test |
|---|---|
| Version 3 | 0.03% |
| Level | 0.3% |
| Level and pull | 0.4% |
| Scoring stays as far above version 3 as it has been this season (+0.239 goals a match in the Championship, +0.099 in the Premier League) | 7.3% |

These are upper bounds, because the guard on win, draw and loss was left out. With over 2.5 goals alone, an 80% chance to pass would need
about 65,000 matches for the level and 85,000 for level and pull. The two differ too little from version 3 for one season to tell them apart.

So a season without a passing challenger says nothing about which is right. It must not be read as support for version 3. The question stays open,
and the rule in `ledger.md` stays as it was written. A rule that could answer more is proposed there for the next freeze.

## Later: how long such a gap lasts (163, written 21:23 WIB on 26 December 2026)

The level of 103, unchanged, was judged once on nine leagues nobody had looked at: exact score -0.00023 [-0.00045, -0.00000], p 0.045, not past the bar. In 94 of their
seasons 0.27 [0.08, 0.46] of the gap up to 26 December was still there afterwards; in 88 seasons of the known leagues 0.15 [-0.04, 0.34]. The Championship's +0.24 goals a match
should therefore shrink to about +0.04 to +0.06. No change to the forecast. Details: `candidates.md`.
