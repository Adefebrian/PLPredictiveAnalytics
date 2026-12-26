# Coverage

What the engine reads, what each source moves, and which parts of football are in it.
State of 26 December 2026, version 3. "Not tested" means exactly that. Effects are changes in log loss on
seasons the model had not seen, with 95% intervals; below zero is better.

## Sources on disk

| Source | What it holds | Read by | Published number it moves | Held-out effect | Why unused, if so |
|---|---|---|---|---|---|
| `nightly/results-archive`, `openfootball`, `transfermarkt/games` | Results and dates, England and four other leagues | goal model | every match, table and season chance | without the goals memory +0.00735 [+0.00587, +0.00883] | |
| `football-datasets` | Shots, shots on target, corners, fouls, cards, referee, half-time | goal model, match statistics | match chances, statistics ranges | without shots on target +0.00555 [+0.00441, +0.00669]. Corners, fouls and cards on the result (154, 155), half-time split and referee: tested, below | |
| `other-leagues` | The same for Spain, Germany, Italy, France, before the sealed seasons | goal model (settings), goal clock | match chances | settings chosen on all countries, v2 against v0 in each of them better, see candidates.md | |
| `transfermarkt/player_valuations`, `appearances`, `game_lineups` | Market value, minutes, line-ups | squad value in the goal model; scorers, minutes, line-ups | match chances, starts, scorers | without squad value +0.00153 [+0.00087, +0.00220] | |
| `nightly/table` | This season's table and points deductions | season engine, "nothing left to play for" | table chances | without that fact +0.00096 [+0.00040, +0.00153], weakest layer | |
| `nightly/matches`, `match-xg` | 2026/27 matches, shots, that project's xG | goal model: shots on target, and this season's xG at that file's own rate of goals (104) | match chances | shots on target counted under `football-datasets`; the units repair -0.00039 [-0.00070, -0.00008], p 0.013, kept as a repair, not as a proven gain | |
| `nightly/goals`, `cards`, `squads`, `player-match-xg` | 2026/27 goals, cards, squads, chances per man | scorers, bans, line-ups | player chances | bans: starts -0.0100 [-0.0113, -0.0085] | |
| `nightly/manager-spells` | Managers and dates | goal model (doubt after a change), formations, manager award | match chances, formation, manager award | as a term of its own in the goal model -0.00001 [-0.00029, +0.00027]: no effect | |
| `nightly/match-weather` | Weather of 14,882 English matches since 2010 | the test of match facts | none | +0.00013 [-0.00001, +0.00028] | tested, did not help |
| `nightly/grounds` | Coordinates of 61 English grounds | the test of match facts | none | distance +0.00009 [-0.00006, +0.00023], derby +0.00014 [-0.00000, +0.00028] | tested, did not help |
| `nightly/attendances` | Crowds | the test of match facts | none | empty grounds -0.00005 [-0.00035, +0.00025], how full +0.00024 [+0.00003, +0.00044] | tested, did not help |
| `nightly/referees`, `referee-clubs`, `touchline` | Referee profiles | the referee test (names from `football-datasets`) | none | bookings -0.0030 [-0.0064, +0.0004], fouls -0.0124 [-0.0177, -0.0071], reds +0.0001, penalties -0.0002 | no referee is named for coming matches |
| `nightly/predictions`, `season-simulation*`, `prediction-record*`, `fixture-difficulty`, `ratings*`, `match-elo`, `power-rankings` | Other people's forecasts and ratings | nothing | none | not tested | forbidden as an input |
| `nightly`, other tables | Totals and lists that repeat the files above | nothing | none | file by file below | |
| `transfermarkt/game_events` | Substitutions, how goals were made | substitutions, set pieces | comes on, taken off, ways of scoring | who goes off -0.5451 [-0.5706, -0.5197]; who comes on -0.6699 [-0.7062, -0.6335] | |
| `transfermarkt/transfers`, `data/moves.json` | Moves, and published January moves | January layer | who is there after January | -0.0213 [-0.0294, -0.0131] | |
| `transfermarkt/players` | Height, foot, date of birth | headers, takers, awards | headed goals, young player | with height: headed shots 0.4163 to 0.4071 | |
| `understat-rosters` | Chances per man per match, 2015/16 to 2023/24 | scoring and assist rates | scorers, assists | against the position's average, naming the scorer -0.0541 [-0.0672, -0.0407] | |
| `shots-1421` | 366,000 shots, five leagues, 2014/15 to 2021/22 | places of shots, ways of scoring, headers | places, headers | own shots for headers -0.0188 [-0.0198, -0.0179] | the value of a drawn shot no longer comes from here, see `worth.rs` |
| `statsbomb` (2015/16), `wyscout-1718` | Every action of two Premier League seasons | possession, tackles and fouls per man, places, event times, ratings | possession, ratings, best player, times | event times: corner -0.0225 [-0.0291, -0.0160], shot -0.0092 [-0.0127, -0.0058]; ratings: next section of loopholes.md | |
| `statsbomb/matches-44`, `placed-shots.json` | Arsenal 2003/04; ends of shots | the page only (`placement.json`) | none | tested by the coordinator | too old for rates |
| `wikipedia-2627` | Squads and appearances of all 44 clubs | squads, line-ups, one man for one club | starts, plays, scorers | not tested: no past seasons in this form | |
| `fbref-2627` | Player totals 2026/27 | scoring rates, offsides | scorers, offsides | not tested on its own | |
| `season-2627` | Results, goal events, added time of 2026/27 | `stop.rs`, one match | none | cross-checks only | repeats `nightly`; it names few assists |
| `injuries` | Two injury lists, no stated licence | measured only | chance to be available | fit for the next match -0.0135 [-0.0168, -0.0101], with the file -0.0158 [-0.0194, -0.0122] | no row is published |
| `odds-2526`, `odds-2627` | Closing and opening odds | the yardstick only | none | market better than v2 on 2025/26: +0.01599 [+0.00368, +0.02899] | forbidden as an input |
| `sealed-exam-2` | Four leagues, 2024/25 and 2025/26 | second exam, opened once | none | v2 against v0 -0.01850 [-0.02490, -0.01209] | spent |
| `data/formations.json`, `shapes.json` | 760 recorded team matches, tracked positions | the page only | none | hold two old seasons; `shape.rs` learns from 9,740 club matches | adds places on the pitch, no newer shapes |
| `data/substitutions.json` | Substitutions of recorded matches | the page only | none | not compared: `subs.rs` learns the same from far more matches | |
| `data/placement.json` | Where in the goal shots end | the page only | none | does not feed the forecast | |
| `tracking`, `data/handling.json`, `players3d`, `kits`, `models` | Movement, bodies, kits, face finder | the page only | none | no bearing on results | |

## Every folder and every field (written 21:20 WIB on 26 December 2026)

**How this list was made.** The columns of every file in `data/raw` were compared with every column name in the engine's source. What is not named there stands below. "Never tested"
means exactly that, with the reason. Twelve fields were tested today for the first time; their numbers are in `candidates.md` (154 to 166). **One was kept**: the number of a man's shots, for who scores, in version 3.2. Nothing new was found for the result of a match. The team-sheet step uses `appearances`, `game_lineups` and `player_valuations` of nine further countries, which nothing had read before.

### Every folder, one line

| Folder | Files | In the forecast | Used for, or why not |
|---|---|---|---|
| `football-datasets` | 33 | yes | match, table and season chances; shots, corners, fouls and cards of a match |
| `other-leagues` | 124 | yes | settings of the goal model; when goals fall |
| `openfootball` | 43 | yes | results and fixtures of England, postponed dates |
| `transfermarkt` | 12 | yes | squad value, starts, scorers, helpers, changes, January, formations, takers; nine unseen leagues for the proof and the team-sheet step |
| `nightly` | 42 | yes, 9 of 42 files | 2026/27: results, table, goals, cards, squads, chances per man and match, managers; the other 33 files below |
| `understat-rosters` | 1 | yes | scorers and helpers |
| `shots-1421` | 1 | yes | where shots are taken, headers, ways of scoring |
| `statsbomb` | 839 | yes | possession, ratings, tackles, event times (season 2015/16; the Arsenal matches of 2003/04 are too old for rates and serve the page) |
| `wyscout-1718` | 4 | yes | possession, ratings, event times: the second season |
| `wikipedia-2627` | 46 | yes | squads of 44 clubs, who has left, Championship starts |
| `fbref-2627` | 2 | yes | assists, shots, tackles, fouls, offsides and clean sheets per man, 2026/27 |
| `injuries` | 4 | yes, one of two lists | chance to be available; the second list holds nothing the first does not |
| `season-2627` | 7 | one file of 7 | `match_events`: who set up the goals of a match without a result yet, so that it is not counted twice (`stop.rs`); the rest repeats `nightly` |
| `odds-2526` | 1 | no | the yardstick only; forbidden as an input |
| `odds-2627` | 1 | no | the yardstick only; forbidden as an input |
| `sealed-exam-2` | 8 | no | the second exam, opened once and spent |
| `touchline` | 3 | no | referees of 2026/27: no coming match names one; its table repeats `nightly` |
| `tracking` | 38 | no | movement of men in recorded matches, for the page; no bearing on results |
| `players3d` | 140 | no | bodies, for the page |
| `kits` | 113 | no | shirts, for the page |
| `models` | 1 | no | a face finder, for the page |
| `manifest.json` | 1 | no | the list of all these files with their hashes, for checking |

### `nightly`, all 42 files

| Files | Use |
|---|---|
| `results-archive`, `matches`, `match-xg`, `player-match-xg`, `goals`, `cards`, `squads`, `table`, `manager-spells` | read by the engine |
| `match-weather`, `grounds` | read for tests; rejected (temperature, rain, wind, distance, derby) |
| `player-percentiles`, `clubs` | `styles.json`, `takeons.json`; not the forecast |
| `all-time-table`, `club-season-splits`, `final-tables`, `form`, `game-state`, `goal-times`, `half-time-full-time`, `head-to-head`, `milestones`, `season-outcomes`, `table-history`, `attendances`, `player-xg`, `shot-model`, `squad-profiles`, `referee-clubs` | not read. They are sums of matches, goals and squads the engine reads one by one. Where the sum carries an idea, the idea was tested from the single matches: meetings of two clubs (159), crowd, form, age, goals by minute, half-time split |
| `referees` | not read. Referees were tested with the names in `football-datasets`: fouls only, and nobody is named before a match |
| `player-similarity`, `desk-index` | not read: likeness of men, and a list of articles. **Never tested**, no idea why they should move a match |
| `predictions`, `season-simulation`, `season-simulation-history`, `prediction-record-*` (2), `fixture-difficulty`, `ratings`, `ratings-by-season`, `match-elo`, `power-rankings` | **forbidden**: other people's forecasts and ratings |

### Fields nothing uses

| File | Field | State |
|---|---|---|
| `football-datasets`, `other-leagues` | corners; fouls and yellow cards, on the result | tested today (154, 155), **rejected** |
| `football-datasets`, `other-leagues` | full-time and half-time result letters | repeats the score |
| `transfermarkt/player_valuations` | movement of the value over the summer | tested today (156), **rejected**; the value itself is used |
| `transfermarkt/transfers` | `transfer_fee`; share of last season's minutes still there | tested today (157, 158), **rejected** |
| `transfermarkt/games` | manager's record at other clubs; back three | tested today (160, 161), **rejected** |
| `transfermarkt/games` | `round`, `aggregate`, club positions, `url` | never tested: round and aggregate speak of cup ties, position repeats the table |
| `transfermarkt/players` | `contract_expiration_date`, `international_caps`, `international_goals`, `highest_market_value_in_eur`, `current_club_name`, citizenship, agent | **cannot be tested honestly**: the file holds only the value of the day it was made (summer 2026), so a past season would see its own future |
| `transfermarkt/clubs`, `competitions`, `countries`, `national_teams`, `club_games` | squad size, average age, stadium, net transfers, ranking | same: one snapshot. `club_games` repeats `games` |
| `transfermarkt/game_lineups` | shirt `number` | never tested, no reason to |
| `understat-rosters` | `shots`, `key_passes`, `xGChain` | tested today (164 to 166): shots help to name the scorer, -0.00225 [-0.00327, -0.00123], **kept** in version 3.2 (this season's shots from `fbref-2627`); key passes -0.00557 [-0.00878, -0.00237], short of the bar and not on file this season, **rejected**; the third **rejected** |
| `understat-rosters` | `xGBuildup`, `roster_in`, `roster_out`, `positionOrder` | never tested: ends in May 2024 and has no like this season; changes come from `game_events` |
| `shots-1421` | `lastAction`, `player_assisted`, preferred foot | never tested on the forecast; ends in 2022, ways of scoring come from `situation` |
| `nightly/match-weather` | `gust_kmh` | **cannot be tested**: the column is empty in all 14,882 rows (162) |
| `nightly/match-weather` | `weather_code` | never tested on its own; rain, wind and temperature were, and did not help |
| `nightly/squads` | `starts_as_captain`, `times_named`, `nationality` | captain missing was tested and rejected; the others never, `times_named` is this season's only and has no past to learn from |
| `nightly/matches`, `results-archive` | `attendance`, `last_event_utc`, sent-off counts, managers | crowd tested and rejected; the rest repeat `football-datasets`, `cards`, `manager-spells` |
| `fbref-2627` | keepers' columns, penalties, `Nation`, ratios per shot | never tested: one season of totals, nothing to learn from; penalties come from `goals` |
| `season-2627` | fixtures, table, managers, stadiums, player totals, TV channel | repeats `nightly` and `openfootball`; used to compare only |
| `injuries` | the second list (`europe`), days and games missed | the first list is used (168,290 spells, to 28 September 2026). The second holds five leagues of 2020/21 to 2024/25 from the same origin, so it can add nothing: **never tested** |
| `touchline` | table and referees of 2026/27 | repeats, and no referee is named for a coming match |
| `wyscout-1718` | `players`, `teams` | names for the events, nothing else in them |
| `statsbomb` | shot freeze frames, pressure, carries | pressure and carries were **never tested** for ratings; two old seasons |

**Names.** A source is only as good as its join. A check of every man nobody was found for (`NAMES=1 engine roster`) showed that version 3.1 loses 17 Premier League men between files:
16 whose past career was not found because another file spells them differently (Gabriel Magalhães, Alisson Becker, Andy Robertson, Vitalii Mykolenko, Oliver McBurnie, Yehor Yarmoliuk, Abdul Fatawu
Issahaku, Sávio, Charly Alcaraz, Kostas Tsimikas, Sindre Egeli, Mykhailo Mudryk, Tymur Tutierov, Talla Ndiaye, William Dennis, Kim Ji-Soo), and Mohamed Belloumi, whose shots and three
assists were lost. Their value was also missing from the value of their club, which the goal model reads. Version 3.2 joins all 17 (`roster.rs`): same birth date to the
tenth of a year, a fitting position, a name that holds the other or a near spelling, and only when exactly one man fits. In the Championship no source gives an age, so there the names still have to be equal.

## Parts of football

| Part | Data held | Tested | Result | In the model |
|---|---|---|---|---|
| Team strength from goals and shots on target | yes | yes | needed, both p below 1e-20 | yes |
| Squad value | yes | yes | needed | yes |
| Nothing left to play for | yes | yes | weakest layer, stays only with the others | yes |
| Rest, European matches, matches in 28 days | yes | yes | no effect found | no |
| New manager | yes | yes | no effect found (p 0.94), and the text says so | no |
| Promoted club early in the season | yes | yes | -0.00022 [-0.00051, +0.00007], not proven | no |
| Bans and absences on the result | yes | yes | not proven at the corrected bar | line-ups and scorers only |
| Line-up strength on the result | yes | yes | with the eleven named -0.00217 [-0.00294, -0.00139]; before the team sheet -0.00033 [-0.00095, +0.00029] | not in the published forecast; the team-sheet step of live mode uses it (`live.md`), on unseen leagues -0.00363 [-0.00481, -0.00246] |
| Bans by law, cup bans | yes | yes | -0.0094 [-0.0205, +0.0040] on the one season with cup data | yes, it is the rule |
| Injuries within a match and after | yes | yes | proven, see above | yes |
| January departures | yes | yes | proven | yes |
| Substitutions | yes | yes | proven, five men in three windows | yes |
| Quiet start of each half, restart after a goal | yes | yes | proven for shots, corners, free kicks and goals together; as a change of chances -0.0054 [-0.0108, +0.0000], not proven | drawn times only |
| Offsides, video assistant | yes | yes | matches published totals; none in the Championship | yes |
| Set pieces, free kicks, penalties, takers | yes | yes | see candidates.md | yes |
| Headed shots from own record | yes | yes | proven on shots, not on goals (-0.0019 [-0.0055, +0.0016]) | yes |
| Own goals | yes | yes | 336 own goals: by position -0.0013 [-0.0017, -0.0010]; drawn 3.2%, real 3.7% | yes, as events without a scorer |
| Referee on cards, fouls, penalties | yes | yes | fouls only | no: nobody is named for coming matches |
| Crowd, matches without a crowd | yes | yes | -0.00005 [-0.00035, +0.00025]; how full +0.00024, worse | no |
| Travel and derbies | yes | yes | +0.00009 [-0.00006, +0.00023]; +0.00014 [-0.00000, +0.00028] | no |
| Kick-off slot and day | yes | yes | +0.00014 [-0.00008, +0.00035]; +0.00014 [-0.00009, +0.00036] | no |
| Goal level of the division this season, spread of totals | yes | yes | 103 -0.00012 [-0.00035, +0.00011]; 133 to 135 rejected (`totals.md`); 103 again on nine unseen leagues: -0.00023 [-0.00045, -0.00000], p 0.045, not past the bar (163) | no; two challengers in the ledger, judged on new matches only |
| Weather | yes, since 2010 | yes | +0.00013 [-0.00001, +0.00028] | no |
| Added time, goals after 90, half-time scores | partly | yes | a better half-time split +0.0002 [-0.0005, +0.0009] | the goal clock holds late goals; nothing more |
| Goalkeeper against shots faced | yes | yes | +0.00005 [-0.00007, +0.00017] | no |
| Red card and score on shots | yes | yes | goals react to both, proven from minute 60; the ten counts of a match drawn together -0.0077 [-0.0111, -0.0043] | yes |
| Captain missing, age, minutes piled up, new signing, after an international break | yes | yes | -0.00006, +0.00011, -0.00015, +0.00021, +0.00008, every interval holds zero | no |
| Pressing and defensive line by club | no file | no | no data | no |
| Man on loan against his parent club | yes | by rule | to confirm: no official page found; loans outside the Premier League depend on the contract | yes |
| Points deductions | table only | by rule | Southampton -4, [stated by the club](https://www.southamptonfc.com/en/news/article/club-statement-20th-may-2026) | yes |
| European places through the cups | no cup model | no | league places only; the file says so | no |
| Postponed matches, and where each file ends | fixture list | by rule | Results, squads, goals, cards and line-ups end on 20 December 2026. Chelsea v Aston Villa of 21 December has no result there; it is forecast, but not counted in the ledger. Two files go one match further for these two clubs: `fbref-2627` (assists, clean sheets, shots, fouls, offsides), brought back to the results from version 3.1 on, and `season-2627`, used only to check sources. The Wikipedia articles of both clubs do too, but only names and transfers are read from them | yes |
| Counts of one match together (shots, corners, bookings of both sides) | yes | yes | proven, see loopholes.md | yes |
| Formation and eleven drawn together | yes | yes | start chances -0.00265 [-0.00370, -0.00160]; two in three back fours hold four defenders, real five in six | yes, not finished |
| Laws of 2026/27 on corners and added time | no file | no | no data | no |
| European matches, cup ties, minutes with ten men, xG without penalties | yes | yes | +0.00003 [-0.00012, +0.00017], +0.00004 [-0.00007, +0.00016], +0.00021 [+0.00005, +0.00037], +0.00004 [-0.00012, +0.00020] | no |

No row here is evidence for v3: both locked exams are spent, and v3 will be judged on matches
played after its forecasts are logged.
