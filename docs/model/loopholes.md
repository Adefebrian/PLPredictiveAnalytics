# Loophole register

Weak points of public forecasting models, what this engine does about each, and what the
test said. "Passed" means a test ran and supports the claim. Commands run from `engine/`.
Rows 1 to 23 are round one as it was found then. **Round two (2026-12-26) follows below and
replaces rows 3, 5, 6, 17, 19 and 23.**

| # | Weakness | How it is closed | Test | Result |
|---|---|---|---|---|
| 1 | Later results leak into a forecast | A forecast can only read a `View` of rows dated before its day; a `Fixture` holds no result | `later_results_cannot_reach_a_forecast`: every later result, xG and statistic is replaced by noise and the forecast must not move | Passed |
| 2 | Tuning on the season used as proof | 2025/26 is dropped when the data is loaded for development; the exam needs the word `open` | `the_development_copy_has_no_exam_rows`; `exam-log.md` | Passed, with one row seen early (logged) |
| 3 | Better than a baseline by luck | Paired bootstrap by week for every change | `engine ladder` | Passed on 7,664 matches up to 2024/25. **Not proven on the exam** |
| 4 | Goals alone are noisy | Strengths learn from xG or shots where they exist | -0.00249 [-0.00415, -0.00081] | Passed |
| 5 | Strength is treated as fixed or known | Strength is a distribution that drifts, jumps with a new manager and is redrawn in every simulated season | `engine coverage` | Passed up to 2024/25 (90% ranges held 88.5% to 92.9%). **Weaker on the exam** (79% to 92%) |
| 6 | Promoted clubs start from nothing | One rating scale across divisions | Part of the ladder (Elo and dynamic models) | Passed over all matches. Promoted clubs were not judged on their own |
| 7 | Rare events counted as zero | Leaned simulation with exact weights; tails summed, not counted | `leaning_gives_the_same_answer_as_counting`; `engine outlook 200000`: 359 chances between 0.015% and 2.4% agree with counting, average ratio 0.99 | Passed. Below about one in a million it cannot be checked |
| 8 | A small chance rounded to zero | Five significant digits; the writer stops if a non-zero number becomes zero | Contract check; 224 club events, all places, 1,287 players, 29,774 player-match rows | Passed, no zeros |
| 9 | "Impossible" claimed wrongly | Proof by maximum flow over the remaining matches | `impossible_is_never_claimed_wrongly`, `rivals_who_must_meet_can_rule_a_title_out` | Passed. Nothing is impossible for any club yet |
| 10 | Wrong tie-breaks or play-off seeding | Exact rules per division | `head_to_head_settles_a_dead_heat`, `divisions_split_level_clubs_differently`, `third_meets_the_lowest_placed_winner` | Passed |
| 11 | Too few simulations | Two independent halves of 100,000 seasons | Largest move of any club event 0.35 points, average 0.06 | Passed |
| 12 | Statistics that contradict the score | One engine draws goals, cards, shots and players together | Contract check; `the_story_of_a_match_ends_at_the_forecast` | Passed |
| 13 | A match model that ignores the state of play | Rates react to clock, score and red cards | -0.0092 [-0.0152, -0.0032] from minute 60 | Passed |
| 14 | Ranges for match statistics too narrow | Negative binomial counts with shared pressure | Stated 90%, held 89.7% to 91.1% (exam 90.0% to 93.6%) | Passed |
| 15 | Possession guessed | Learned from two old seasons | Stated 90%, held 83.4% and 92.9% | **Mixed** |
| 16 | A few goals make a star | Player rates shrink toward the position | -0.0541 [-0.0672, -0.0407] | Passed |
| 17 | The leader of a scoring race is treated as sure | Scatter fitted on past second halves | -0.0120 [-0.0175, -0.0065] on player totals. In the race itself, 10 seasons, plain Poisson had the lower loss (0.64 against 0.80 on the last five) | **Mixed**. Leaders may be given too little |
| 18 | Every regular is certain to start | Chances fall with distance; a lone goalkeeper is not raised to certainty | Ever-present goalkeepers started 95% of the next two matches and 78% nine or more ahead | Passed for the Premier League. **Not tested for the Championship**, which has no history |
| 19 | Confidence labels that mean nothing | Two signals tested, both failed | `engine confidence` | **Failed**. The grade is only the favourite's chance |
| 20 | Line-up effects claimed without proof | Measured on 1,977 matches | -0.00207 [-0.00467, +0.00048] | **Not proven**, so not published |
| 21 | Ratings that only repeat the result, or favour a position | See below | `engine ratings` | **Mixed** |
| 22 | Odds or other forecasts used as inputs | Odds are read only in `exam.rs`; forecast files in `nightly` are never opened | `forbidden_inputs_are_never_opened` scans every source file | Passed |
| 23 | Injuries, suspensions and transfers unknown | Fitness from matches missed, bans from the card record, moves from club articles and `data/moves.json` | See 23b and 36 to 39 | **Partly closed**: injuries after 29 September 2026 are seen only through matches missed |

## Are the player ratings fair?

Each half of a season was rated by a model that never saw that half. The scale is 0 to
10 with 6.5 as the average. Market value, reputation, nationality, age and club size are
not inputs. "Simple" is a v0-style rating built from goals, assists and the result.

| Check | Wyscout 2017/18 | StatsBomb 2015/16 |
|---|---|---|
| Player-matches | 10,443 | 10,469 |
| Full match, mean GK / DF / MF / FW | 6.498 / 6.495 / 6.495 / 6.496 | 6.500 / 6.486 / 6.487 / 6.493 |
| Full match, spread | 0.70 to 0.71 | 0.71 to 0.72 |
| Mean by minutes (1-15, 15-30, 30-60, 60-85, 85-90) | 6.480 / 6.546 / 6.502 / 6.480 / 6.495 | 6.487 / 6.543 / 6.484 / 6.498 / 6.488 |
| Team rating against goal difference (simple) | 0.603 (0.962) | 0.592 (0.957) |
| Same player, half to half, within his team (simple) | 0.287 (0.347) | 0.391 (0.151) |
| Error removed from the next match (simple) | 3.51% (6.02%) | 3.87% (2.66%) |
| Starters' past ratings against an unseen goal difference (simple) | 0.421 (0.459) | 0.384 (0.401) |
| Forecast rating, 90% range held | 89.2% | 88.9% |
| Forecast rating, players with few earlier minutes | 89.0% | 86.5% |

**Passed.** Positions are within 0.05 of 6.5 with the same spread. Minutes cause no drift
above 0.05. The team result explains far less than in the simple rating. A past rating
beats the position average in both seasons.

**Mixed.** It repeats better than the simple rating in one season and worse in the other.
The claim "better than a goals-and-results rating" is not proven.

**Weak.** The forecast average for one match says little: its correlation with the real
rating is 0.09 to 0.13. Read the range, not the middle. The forecast average also runs
about 0.04 high.

**Checked again on 26 December**, each season's second half forecast from its first, after a fault was
removed: shots on target were counted differently before 2013/14, and mixing both made
goalkeepers save too much. Players on for an hour or more:

| Position | 2017/18: real 5%, 25%, 50%, 75%, 95% | Forecast | 50% and 90% ranges held | 2015/16 held |
|---|---|---|---|---|
| Goalkeeper | 5.33 6.11 6.59 6.97 7.53 | 5.30 6.07 6.54 6.99 7.66 | 53.3%, 90.8% | 51.6%, 89.8% |
| Defender | 5.47 6.11 6.48 6.91 7.65 | 5.51 6.11 6.50 6.90 7.66 | 50.1%, 89.2% | 46.3%, 87.9% |
| Midfielder | 5.47 6.00 6.39 6.87 7.80 | 5.49 6.05 6.42 6.91 7.90 | 46.8%, 89.4% | 50.9%, 90.7% |
| Forward | 5.59 6.07 6.40 6.83 7.76 | 5.57 6.10 6.46 6.97 7.86 | 49.6%, 88.4% | 49.3%, 88.8% |

**Best man of the match.** The record is our own rating of recorded actions, not an award. Chance
said against how often it happened, by size, 2017/18: 0.004/0.008, 0.015/0.019, 0.029/0.026,
0.048/0.033, 0.071/0.072, 0.116/0.116. Log loss against "chance to play only": -0.0852
[-0.1856, +0.0152] and -0.0842 [-0.1889, +0.0204]. Better in both seasons, **proven in neither**.

**A limit of this season's data.** Passing carried about a third of a player's value in
the event data, and no passing is recorded per player in 2026/27. A good passer therefore
looks average for his position.

# Round two (2026-12-26)

"Second exam" is 2,744 matches of Spain, Germany, Italy and France, opened once; see
`exam-log.md`. Negative numbers are better. Numbers of the tests are in `candidates.md`.

| # | Weakness | How it is closed | Test | Result |
|---|---|---|---|---|
| 3 | Better than a baseline by luck | 72 match-model candidates counted, bar set at p below 0.00069, then one locked exam | Second exam against v0: exact score -0.01850 [-0.02490, -0.01209], 1X2 -0.01224 [-0.01655, -0.00793] | **Passed abroad.** England is not proven on 1X2, and no unseen English season is left |
| 5 | Season ranges too narrow | Doubt about strengths fitted on final points of 87 past seasons | Second exam: stated 90%, held 91.1% over 8 seasons. Past seasons 88.6% to 90.6% | Passed. Eight seasons are few |
| 6 | Promoted clubs start from nothing | Squad value; the usual promoted value stands in where values are missing | Second exam, promoted clubs alone: exact score -0.02072 against v0 | Passed abroad |
| 17 | The leader of a scoring race | Refitted on 50 league seasons | Assists -0.0455 [-0.0775, -0.0136]. Goals: no rule was better everywhere | Assists passed. **Goals still open**: leaders given 0.58, finished top in 0.80 |
| 19 | Confidence labels that mean nothing | Eight signals tested for extra error | +0.0147 [-0.0021, +0.0316] | **Failed, so the grade was removed** |
| 23a | Suspensions | Worked out from league cards and England's published totals for the next matches | Start chances -0.0100 [-0.0113, -0.0085] | Passed for line-ups. Did not help match scores. Cup cards and panel rulings are not seen |
| 23b | Absences | A model of getting hurt and coming back, on top of matches missed | Fit for a coming match -0.0135 [-0.0168, -0.0101] | Passed for outfield men in the Premier League. Not proven for goalkeepers. The Championship has no dates of appearances |
| 23c | Bans still to be earned, inside the season | Drawn from card rates | Scoring race -0.00744 [-0.01486, -0.00002], above the bar | **Not proven, not used** |
| 24 | Rest, congestion, European matches | Tested on five countries | Three candidates, p 0.42 to 0.96 | **No effect found**, not used |
| 25 | Nothing left to play for | One term in the match model | Taking it out costs +0.00096, p 0.00087, bar 0.00069 | **Weakest layer.** Stays only because the model without it and all shots is worse |
| 26 | Trees and networks kept because they are clever | Each must survive removal | Trees +0.00150, p 0.000059. On the second exam -0.00259 [-0.00471, -0.00046] on exact scores, nothing on 1X2. Network p 0.50, gate no gain | Trees stay, network and gate went |
| 27 | One country's luck | Judged per league | Better than v0 in all four. Against v1 France is -0.01243 [-0.02489, +0.00003] | Passed, France against v1 not proven |
| 28 | The new exam read by accident | The loader drops those seasons in every file that has them | `forbidden_inputs_are_never_opened`, sealed-season tests | Passed |
| 29 | A forecast changed after the result | Every probability of 509 matches with a SHA-256, written before opening the exam | `ledger.md` | In place. The hash proves the content only once it is published somewhere dated |
| 30 | The model changed after the exam | 24 files hashed; everything added later sits on top | `shasum -a 256 -c data/processed/goal-model-v2.sha256` | Passed after the last export |
| 31 | How goals come about is guessed | Shares by position, own record and height, forced to add up to the goals already forecast | `engine craft`, one family at a time against the league average | Passed where kept; see `candidates.md`. **Position only** for technique and second yellows |
| 32 | A man acts in a simulated match while he is not playing | Line-up and minutes are drawn first; every event picks from the men on the pitch | `a_side_is_eleven_men_and_one_fewer_after_each_red`, and `contracts/check.ts` on 1,527 timelines | Passed |
| 33 | Awards by vote dressed up as arithmetic | Two methods, each season left out in turn, the plain rule shipped unless the model is better everywhere | `engine awards` | Model used for one award of three. **Weak evidence**: 13, 6 and 31 seasons |
| 34 | A goal struck off that still counts, or video where there is none | Struck-off goals are extra events that never touch the score; no video in the Championship | `contracts/check.ts`, and frequencies in 44,200 timelines against ESPN and BBC counts | Passed. That stronger sides lose more goals to video is **assumed** |
| 35 | Free kicks drawn anywhere, by anyone | Zones, choice and takers learned and tested one by one; the timelines are counted against the stated chances | `engine deadball`, the counts printed by `engine forecast` | Passed. Places come from 2015/16 and 2017/18: **no record of this season's** |
| 36 | A man plays more often than he can | The eleven is filled only from the chance to be picked when available | `nobody_plays_more_often_than_he_can`, and `contracts/check.ts`, which fails on the first v2 files | Passed on the published files |
| 37 | A banned man still plays | Ban lengths follow the present rules; cup ties count for sendings-off | `bans_follow_the_published_totals`; `engine suspended` | Rules passed. The gain on later seasons is **not proven**. Appeals are not in our files |
| 38 | One man counts for two clubs | Loans, sales and releases read from 44 club articles; identity by article and date of birth | `men_play_only_where_they_are_and_never_for_two_clubs`, and `contracts/check.ts` | Passed. The frozen model's squad values keep the old lists: at most 0.50 points on one match |
| 39 | January is ignored | A chance to leave for every man, published moves on their dates | `engine leave`: -0.0213 [-0.0294, -0.0131] | Passed for the Premier League. Reported moves were **never measured** |
| 40 | Substitutions break the laws or ignore the match | Five men, three windows and half-time, reacting to score, cards and injuries | `the_law_of_substitutions_holds_in_every_drawn_match`, and `contracts/check.ts` | Passed. Who is hurt is **not proven**; Championship changes have no minutes on record |
| 41 | A man's own way of shooting is lost in the average | Own share of headed shots | `engine heads`: -0.0188 [-0.0198, -0.0179] | Passed on shots, not proven on goals. **Not in v2**, planned for v3 |
| 42 | Simulated matches open with a corner | Event times follow a curve learned from recorded matches for the start of a half and the minutes after a goal, with room between events of both sides | `exported_matches_open_like_real_ones`: 640 events too early before, 0 now; `engine tempo` | Passed. The first shot still comes at 3.3 minutes in the middle match, against 4.8 and 4.9 recorded with fewer shots. The curve moves **drawn times only**, not the published chances |
| 43 | Drawn shots do not look like real ones | Goals and misses learn their distance apart; free kicks keep out of the penalty area | `exported_shots_come_from_where_real_ones_do`: misses from outside the box 0.178 before, 0.440 now, real 0.420 | Passed inside a stated room. Headed goals are 0.178 drawn, 0.147 real |
| 44 | The parts do not add up to the whole | Men's bookings, assists and fouls add up to their side's | `contracts/check.ts`: men's bookings were 0.91 of the side's, now within 2% | Passed |
| 45 | The best man of a drawn match is not the one the forecast had in mind | Each drawn man carries the rating drawn from his own actions in that match | Best man by position, drawn against forecast: 0.100 0.336 0.398 0.166 against 0.107 0.332 0.383 0.179 | Passed. Against recorded matches goalkeepers are **still too likely**: 0.11 said, 0.07 happened |

**Still open:** the leader of the goal race; injuries and appeals since the last match; the
market's closing odds, which were better at naming winners in England 2025/26 by 0.01599
[0.00368, 0.02899]; Championship line-ups and statistics, which have no history to test on.

# Version 3, every published number (26 December 2026, 13:43 WIB)

**In plain words.** Nothing known before kick-off beats version 2 on match forecasts with proof. Version 3 repairs errors, and is
better at line-ups, start chances and how the counts of one match go together. **Still open:** Championship goals too low this
season (+0.239 a match [+0.051, +0.426]); Championship chances of three or more goals about a third too far
from the average (slope 0.67 [0.41, 0.92]), some two points for an ordinary match and four for an extreme one; the leading scorer
given too little (0.583 said, 0.738 came true over 35 seasons, about two standard errors).

How to read it. *Gap* is real less said, *slope* is 1 when stated differences are the right size, *skill* is the change in
log loss against giving everybody the plain average (below zero is better). Brackets are 95% intervals that let matches of one
week go together. "Proven" needs all three: skill below zero, and 1 and 0 inside the intervals of slope and gap. Every test uses
seasons up to 2024/25, each forecast from the years before it. Commands from `engine/`: `engine sheet`, `engine stats`,
`engine starts`, `engine elevens`, `engine season-doubt`; outputs in `data/processed/round-four/`.

## Match chances

| Number | How it is worked out | Scored on | Gap | Slope | Skill | State |
|---|---|---|---|---|---|---|
| Home win, PL | score grid of the goal model | 6,460 matches | +0.003 [-0.009, +0.014] | 1.00 [0.93, 1.07] | -0.0833 [-0.0925, -0.0741] | proven |
| Draw, PL | same | 6,460 | -0.000 [-0.011, +0.010] | 1.25 [1.02, 1.48] | -0.0100 [-0.0127, -0.0073] | skill proven; stated draws a little too alike |
| Away win, PL | same | 6,460 | -0.002 [-0.013, +0.009] | 1.02 [0.95, 1.10] | -0.0774 [-0.0863, -0.0686] | proven |
| Home win, CH | same | 3,864 | +0.001 [-0.013, +0.016] | 0.87 [0.74, 1.01] | -0.0249 [-0.0331, -0.0166] | proven, only just |
| Draw, CH | same | 3,864 | -0.007 [-0.022, +0.008] | 0.92 [0.46, 1.37] | -0.0017 [-0.0038, +0.0004] | **unproven**, no better than the average |
| Away win, CH | same | 3,864 | +0.005 [-0.009, +0.020] | 0.85 [0.71, 0.99] | -0.0211 [-0.0289, -0.0132] | skill proven, slightly too far apart |
| Each exact score, PL and CH | same | 10,324 | 0.000 | 1.00 [0.97, 1.03], 1.01 [0.97, 1.04] | -0.0208, -0.0227 a cell | proven |
| Over 1.5 / 2.5 / 3.5, PL | sums of the grid | 6,460 | -0.010, +0.003, +0.000 | 0.84 [0.66, 1.03], 0.85 [0.71, 1.00], 0.83 [0.68, 0.97] | -0.0067, -0.0101, -0.0097, all below zero | proven for 1.5 and 2.5; 3.5 too far apart |
| Over 1.5 / 2.5 / 3.5, CH | same | 3,864 | -0.009, +0.002, **-0.013 [-0.026, -0.000]** | **0.47 [0.18, 0.75], 0.67 [0.41, 0.92], 0.68 [0.42, 0.94]** | +0.0005, -0.0026, -0.0021, none below zero | **faulty**, open: about a third too far from the average, two points for an ordinary match and four for an extreme one; and this season +0.24 goals a match more than forecast [+0.05, +0.43]. Candidates 103, 118 and 133 to 135 did not mend it; the ledger carries two challengers |
| Both score, PL / CH | same | 10,324 | -0.008, -0.005 | 0.91 [0.68, 1.14], **0.61 [0.25, 0.96]** | -0.0049 [-0.0078, -0.0021], -0.0008 [-0.0035, +0.0020] | proven / **faulty** |
| Clean sheet home / away, PL | same | 6,460 | +0.009, +0.001 | 0.97 [0.87, 1.07], 0.99 [0.89, 1.09] | -0.0325, -0.0343 | proven |
| Clean sheet home / away, CH | same | 3,864 | +0.001, -0.001 | 0.85 [0.65, 1.04], **0.72 [0.54, 0.90]** | -0.0101, -0.0071, both below zero | proven / too far apart |
| First side to score, half-time, goals by quarter | goal clock on top of the grid | clock: 3,569 goals | | | -0.0054 [-0.0108, +0.0000] for a quiet start | follows the grid; a finer clock moved these at most 0.003 and is not proven |
| Chance at any minute | in-play goal rates, score and red cards | from minute 60 | drawn matches: slope 0.94 to 1.03 up to minute 75, **0.92 [0.86, 0.97] at minute 85** | | -0.0092 [-0.0152, -0.0032] | proven on real matches; in the drawn ones late leads look a little too sure. Likely the flat goal clock, worth at most 0.5 points |

## Numbers of a side (Premier League only, 2019/20 to 2024/25)

| Number | 90% range held | Gap a side | Slope | Skill | State |
|---|---|---|---|---|---|
| Shots | 90.8% | +0.04 of 12.7 [-0.12, +0.19] | 1.01 [0.95, 1.07] | saved -0.070 [-0.085, -0.055], off target -0.199 [-0.236, -0.162] | proven |
| Shots on target | 90.4% | -0.00 of 4.5 [-0.07, +0.06] | 0.97 [0.91, 1.04] | same | proven |
| Corners | 89.6% | -0.01 of 5.2 [-0.09, +0.07] | 1.02 [0.95, 1.09] | -0.153 [-0.182, -0.123] | proven |
| Fouls | 89.9% | +0.08 of 10.7 [-0.10, +0.26] | 0.93 [0.67, 1.20] | -0.013 [-0.019, -0.008], club habit only | proven, small |
| Yellow cards | 91.1% | +0.05 of 1.7 [-0.00, +0.09] | 0.87 [0.74, 1.00] | -0.028 [-0.037, -0.020] | proven |
| Saves | with shots on target | | | | follows them |
| Possession | 83.4% and 92.9% | two old seasons, judged on each other | | explains 66% and 52% | **mixed**, ranges too narrow in one |
| How the counts hang together | ten counts drawn together (124 to 126) | drawn and real correlations agree within luck for shots, corners and bookings of both sides | | -0.0077 [-0.0111, -0.0043], then -0.0077 [-0.0092, -0.0061] | proven. Goals with own shots 0.26 drawn, 0.36 real: open |
| Offsides | 97.1%, wider than stated | | | against the season's average -0.0075 [-0.0143, -0.0006] | side: skill proven, range too wide |
| Red card of a side | league rate, position, minutes | drawn 0.16 a match, real 0.07 to 0.15 by season since 2018/19 | | | slightly many; skill **unproven** |
| Penalties, video decisions | league averages | frequencies agree with published totals | | none claimed | cannot be told apart by club: tested for the referee, no effect |
| Free kicks | this season's fouls, places of 2015/16 and 2017/18 | | | takers -0.72 to -0.99 against anyone | takers proven, places **cannot be tested**: no record since 2018 |
| Formation | manager and club before this season | 9,740 club matches | | -0.0322 [-0.0469, -0.0180] against the club alone | proven; this season's shapes are not on file |
| Every number above, Championship | Premier League patterns, bookings set to its level | | | | **cannot be tested**: no match statistics on file, and its text says so |

## Numbers of a man

| Number | Scored on | Gap | Slope | Skill | State |
|---|---|---|---|---|---|
| Scores | 75,148 men who played, minutes known | -0.001 [-0.002, +0.002] | 1.00 [0.97, 1.03] | -0.0514 [-0.0537, -0.0491] | proven |
| Assists | same; repaired form on 43,607 | -0.002 [-0.004, +0.001] | 0.99 [0.94, 1.03] | -0.0256 [-0.0276, -0.0236] | proven |
| Yellow card | 43,607, minutes not known | +0.017 [+0.013, +0.021] before the side's total is set | **0.75 [0.71, 0.80]** | -0.0131 [-0.0152, -0.0109] | skill proven, men told **too far apart** |
| Red card | same | -0.000 [-0.001, +0.001] | 0.65 [0.43, 0.87] | -0.0003 [-0.0007, +0.0000] | **unproven**: hardly better than the average man. Version 2 was worse than the average, +0.0009 [+0.0003, +0.0014] |
| Own goal | 75,148 | +0.000 [-0.000, +0.001] | 0.92 [0.75, 1.09] | -0.0013 [-0.0017, -0.0010] | proven, by position only |
| Starts, next two matches | 33,860 | -0.005 [-0.006, -0.003] | 1.09 [1.05, 1.13] | -0.0022 [-0.0030, -0.0014] against version 2 | better, still leans to the middle |
| Starts, later matches | 47,657 | -0.017 [-0.021, -0.014] | 1.01 [0.98, 1.04] | -0.0006 [-0.0011, -0.0002] against version 2 | proven; 1.7 points high, as men leave the squad |
| Starts, leaning on the formation (129) | 14,742, next match | | | -0.0027 [-0.0037, -0.0016] | proven for the next Premier League match only |
| Comes on, taken off | 13,000 sides | | | -0.670, -0.545 against the average | proven; drawn times slightly early |
| Minutes | 11,838 | | | error -0.11 to -0.29 minutes against the old rule | proven |
| Fit to play | next match | | | -0.0135 [-0.0168, -0.0101] | proven for outfield men, not for goalkeepers |
| Bans | men with a recent offence | | | -0.1044 [-0.1173, -0.0912] | proven; cup cards and panels not seen |
| Leaves in January | | | | -0.0213 [-0.0294, -0.0131] | proven; reported moves never measured |
| Shots, tackles, fouls | 9,309 | 90% ranges held 88% to 91% | | | ranges proven on two old seasons |
| Offsides | 9,632 | 97.7% held | | who: -0.0810 [-0.1028, -0.0592] against position | proven, range too wide |
| Rating | 9,309 | +0.04 high, 90% range held 89% | | correlation 0.09 to 0.13 | the range is honest, the middle says little |
| Best man | 2 seasons | | | -0.085 [-0.186, +0.015], -0.084 [-0.189, +0.020] | **unproven** |
| Penalty, corner and free-kick takers | second half-seasons | | | see free kicks | proven; Championship: penalties only |
| Everything but goals and starts, Championship | | | | | **cannot be tested**: no record a man and match |

## Season

| Number | Scored on | Result | State |
|---|---|---|---|
| Final points | 17 PL seasons, 7 CH, four dates | 90% range held 90.3, 91.5, 89.7, 88.8% and 90.5, 87.5, 88.7, 84.5% | sound; slightly narrow in the Championship from November |
| Title, top four, relegation, PL | same | error 0.016, 0.015, 0.020, all within luck | proven as fair |
| Top seven, PL; top six, CH | same | error 0.031 and 0.057, **more than luck explains** | **faulty**, open |
| Title, top two, relegation, CH | same | error 0.012, 0.020, 0.035, within luck | fair, seven seasons are few |
| Small chances | same | see `limits`: 1% can mean 0.4% to 2.2%; under 0.2% cannot be checked | stated in the file |
| Table and match chances agree | candidate 120 | season mean less match by match at most 0.3 points with 2,000 seasons, all of it luck | closed, checked at every export |
| Most goals | 35 seasons | leader given 0.583, got 0.738 | **faulty**, open: 97, 116 and 119 did not mend it |
| Most assists | 35 seasons | -0.0455 [-0.0775, -0.0136] against the first rule | proven |
| Awards by vote | 13, 6 and 31 seasons | the best tested one named the winner in 26 of 31 | weak evidence |
| Young Player award, minutes | 6 seasons to 2024/25, each left out in turn | v3 gave 49% to men with under 200 minutes. From v3.1 on, a man expected to play less than the least any winner played (47% of the season) counts by the square of what he falls short. Winner's chance 15.6% to 18.5% on average, better in 5 of 6 | closed as a fault; the rule itself is **weak evidence**: six winners, and the form was the second one tried |
| Season totals that start the forecast (assists, clean sheets, shots, fouls, offsides) | every club against its results on file | v3 had one match too many for Chelsea and Aston Villa (21 December). From v3.1 on they stop with the results, `stop.rs`, test `season_totals_stop_with_the_results` | closed; shots, fouls and offsides of these two clubs' men are cut by minutes, not counted again |

## Drawn matches

Figures of the released files, `data/forecast/v3`, 1,527 drawn matches, unless v3.1 is named.

| Number | Drawn | Real | State |
|---|---|---|---|
| Shot value (xG) | goals equal values in every band, 4,012 goals for 4,032 | by construction | closed; it was 0.90 before. It does not say how a real shot is valued |
| Counter attacks among misses | 0.47 of the share among goals | 0.6 | closed; none before |
| Exactly four defenders in a back four | 65.3%; 66.4% when our men carry Transfermarkt's positions, as the real column does | 84.4% | **open**: it is not the label. Three trials gave 67 to 68%, 62.8% before 129. Fewer than three 2.1%, real 0.3% |
| Goals by defenders, PL | stated 13.8%, 15.6% in version 2 | 11.8% this season so far; luck alone allows 8.8 to 15.0% | closed: version 2's figure was a fault, 128 repaired it. 128 itself cannot be scored |
| Goals by forwards, PL | stated 51.4%; 53.2% with Transfermarkt's positions | 50.8% this season; 52.4% with those positions | closed: the 59.3% that started the search came from older seasons with more men called forwards. It was the wrong yardstick, the coordinator's mistake (`audit/agreement/positions.py`) |
| Goals by forwards, CH | stated 53.2% with Transfermarkt's positions, defenders 12.9% | 54.5% and 12.9% | closed the same way |
| Goals and assists by position, drawn against stated | measured again over 60 drawn seasons (live state of 26 December, 15:25 WIB), in points of the share. Goals: defenders +0.69 [+0.48, +0.91], midfielders +0.50 [+0.13, +0.87], forwards -1.20 [-1.56, -0.84]. Assists: defenders -0.88 [-1.25, -0.50], midfielders +1.23 [+0.87, +1.60], forwards -0.18 [-0.55, +0.19] | | **open, small**: drawn matches give forwards a little too few goals. The stated chances are not touched. The export check allowed 3 standard errors around zero and so refused 14% of sound folders on one of its six lines (7% on forwards' goals alone); it refused the first live folder at -3.42, 1.9 deviations from its usual -1.52. It now allows 3.5 around the lean above, which it prints: 0.1% of sound folders |
| Starters, drawn against stated | over 60 drawn seasons at most 0.8 points apart in any fifth of the scale | | closed: men stated at 60 to 90% started 1.5 to 3.1 points too seldom, because an absence was counted twice, in the stated chance and in the drawn season |
| Assists by position, PL | defenders 23.2%, forwards 32.6% | 23.6% and 30.8% this season | close to this season |
| Goals with an assist | 70% | 70% this season (305 of 433); Transfermarkt 76%, it counts won penalties and rebounds | closed: a different definition |
| One man under two names | v3 and v3.1: Belloumi (Hull) has 0 assists and no shots | 3 assists, 38 shots | **open** in the published forecast, because `roster.rs` is frozen; queued for the next version. Of twelve men written differently he alone was missed. Closed in live mode |
| Goals of men who came on | 14.5% | 13.3% | open, small |
| Bookings after minute 75 | 32.1% | 34.2% | mended from 27.9%; the learned clock says 32.3% |
| Changes after minute 75 | 40.1% | 45.9% | **open**: 132 was not proven |
| Headed goals | PL 16.3%, CH 18.6% | 16.7 to 18.9% by season | closed within luck |
| Headed misses from free-kick crosses, PL | v3 36.8%, v3.1 37.8% in the full export | 39.9% [37.6, 42.2] in the eight seasons on file; 44.6% in the last two of them | closed by a better yardstick, not by a wider one. The share is learned from all eight seasons, so all eight must judge it; two seasons with more headers than usual made a right drawing fail. The room of the test is as it was |
| Missed shots after minute 75 | v3 17.3%, v3.1 22.4% [22.0, 22.8] in the full export | 21.6% | closed within the room of 1 point, now slightly late: 0.8 points too many. The first quarter of an hour has 12.2% [11.9, 12.6], real 13.2%. Not tuned again |
| Place of a penalty kick | v3 12.1 m, v3.1 11 m in all | 11 m | closed; the chance of a goal is unchanged |
| First shot | 3.30, 3.62 minutes | 4.05, 4.21 | **open**, about 0.8 minutes early |
| More cards than fouls | 7.7% of booked men | 7.9% | closed |
| Goalkeepers' assists from set pieces | none | none | closed |
| Own goals | 3.5% | 3.7% | closed |
| Shots of all men against the side's | 83 to 101% of it in the match sheet | | men without a record of shots say so; with them counted in, within 0.2% |
| Minutes of all men | 981 of 990 a side on average | | red cards and unknown squad men; checked at every export |

**No file carries a number of an older path.** A trial with every club's attack and the goal level moved a little changed all 509 reports
and coming fixtures, all 1,527 drawn matches, all 1,264 men, 88 club heatmaps, bracket, awards, journeys and season tables. Only what does
not depend on goals stayed (field by field in `data/processed/round-four/nudge.txt`); version 2's path fails ten checks of the export.

**The export now stops itself.** `engine agree <folder>` compares every number that can be reached by two paths, the look of the
drawn matches and the tables above, and `engine forecast` ends with an error when one line is outside its stated room.

# Take-ons and styles, beside the forecast (26 December 2026, 16:34 WIB)

`data/takeons.json` and `data/styles.json`. Neither is part of the published forecast or of any ledger. Test and settings: `scripts/data/takeons-study.ts`.

| Weakness | How it is closed | Proof | State |
|---|---|---|---|
| The percentiles might be of season totals | compared with FBref's counts for 283 men: middle rank for ninety minutes, men of one position with 450 minutes or more | median error 0 to 2 points for eleven statistics; against season totals 4 to 10 for crosses, shots on target, interceptions, fouls won and tackles won; offsides, fouls and cards are turned round | closed |
| Own take-on record is noise | percentile after 16 rounds, through the other season's men, against the average of the place | +0.048 [0.039, 0.056] and +0.052 [0.042, 0.062] in log likelihood | closed |
| 80% range | whole numbers make it wider than its name | held 93.5% and 93.1%, should 93.0% and 94.3% | closed |
| Whole sides | sum of the men against real sides | 80% range held 81% on StatsBomb, 69% on Wyscout | **open** on Wyscout |
| Own success share | tested the same way | -0.005 [-0.010, 0.000] and +0.003 [0.002, 0.004] | left out |
| Opponent, home, share of the ball, coming on, score, later rounds | tested one at a time | none better in both seasons | left out |
| Level of this season, and any number for the Championship | published nowhere | level of 2015/16 | **open** |
| Drawn failures above the tackles won | drawn again until they fit | none in 1,018 sides; 31% and 27% of sides drawn again, so the drawn level is lower than the means | closed, at that price |

# Round five (written 21:33 WIB on 26 December 2026)

| Weakness | How it is closed | Test | State |
|---|---|---|---|
| Gains found on the same seasons again and again | Every layer judged once on nine leagues nothing here had read | `engine unseen`, `overfitting.md` | Passed for all six layers; the slow memory only just, with none since 2022 |
| A test that finds gains in noise | Results, and what men did, dealt out at random; learned and judged on that | `engine unseen-dealt`, `unseen-men-dealt`, three deals each | Passed for the whole and for all players' layers. The trees alone look better in noise: explained in `overfitting-tables.md`, not settled |
| Leader of the goal race told too little | Measured on 88 races of the nine leagues, shared tops split | `engine unseen-men` | **Closed: no fault shown.** Told 0.544, happened 0.545, gap -0.001 [-0.082, +0.079]. A louder setting (153) was rejected |
| Championship goals 0.24 a match above the forecast | Asked how long such gaps last in 182 past seasons | `engine untested-level` | **Stays as it is.** 15% to 27% of a gap is left afterwards, so about +0.05 is to be expected |
| One man, two spellings | Second look by birth date, position and a near name, or by surname and minutes; exactly one man must fit | `a_man_spelt_differently_is_found_by_surname_and_minutes`, `near_names_are_joined_and_others_are_not` | 17 Premier League men joined in v3.2; birth dates agree to the day for all 13 that can be checked, three have not played (`names-joined.md`). **Not possible in the Championship**: no ages on file |
| Fields on disk nobody had looked at | A scan of every column; twelve tested | `engine untested`, `untested-men`, `coverage.md` | One kept (shots, who scores), ten rejected, one empty |
| The named eleven is ignored | A second version of one match after the team sheet | `engine sheet-proof`, `bun test scripts/live`, two rehearsals | Works, never the published forecast. **No real team sheet has gone through it yet** |
| The team-sheet step contradicts itself or the live forecast | Without a sheet it must repeat the live forecast number by number; then the contract and `agree-sheet` | in `sheet.ts`, every run | Passed in the rehearsals |

