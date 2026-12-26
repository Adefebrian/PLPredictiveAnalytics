# Live mode: what it may do, fixed beforehand

Written 2026-12-26 13:23 WIB, before any replay of 2026/27 was run. Every size below comes from seasons
up to 2024/25: 33,285 matches of five countries, English Championship seasons 2015/16 and 2019/20 to 2024/25
among them. Code: `engine/src/live.rs`. Commands: `engine live-past` (27 seconds, writes the rows),
`engine live-sizes` (12 seconds, prints every number here).

## What learning is worth, on past seasons

Loss of a forecast that learns every match day less that of the same model standing still. Below 0 is better.
A season of a country counts once in the 95% intervals.

| Base stands still from | Matches | Exact score | Win, draw, loss | Over 2.5 |
|---|---|---|---|---|
| 26 December, all | 17,941 | -0.00915 [-0.01131, -0.00699] | -0.00709 [-0.00860, -0.00559] | -0.00090 [-0.00200, +0.00020] |
| 26 December, England | 5,564 | -0.01007 [-0.01427, -0.00587] | -0.00755 [-0.00961, -0.00548] | -0.00165 [-0.00397, +0.00067] |
| August, all | 33,285 | -0.02094 [-0.02473, -0.01715] | -0.01268 [-0.01480, -0.01056] | -0.00396 [-0.00526, -0.00265] |

In the first 30 days after 26 December nothing is proven (win, draw, loss -0.00063 [-0.00198, +0.00071]).
The gain grows with the age of the base.

## The sizes

| What | Size | Where it comes from |
|---|---|---|
| Step of one club's attack or defence after one match, in logs | at most 0.0531 in the goals filter, 0.1085 in the chances filter | the 99th percentile of 139,644 steps. With the cap against without: exact -0.00019 [-0.00044, +0.00005], so it costs nothing |
| Goal level of a division | spread 0.03, fades to 37% in 180 days, at most 0.0034 a match | best of 15 on 2008/09 to 2018/19. On 2019/20 to 2024/25: exact -0.00012 [-0.00048, +0.00024], not proven, so it has a weight of its own that starts at 0 |
| Home edge | off | none of 15 sizes gained on the choosing seasons |
| Sharpness of strong against weak | off | best of 15 on the choosing seasons, then worse on the judged ones: exact +0.00030 [+0.00016, +0.00044] |
| Care of the weight rule | 0.2 | the largest of nine that was not provably worse than no care on the choosing seasons |

## The weight

Log rates shown = base + weight x (live - base). The weight is the one that would have been best for the exact score
on all matches logged before kick-off so far, held back by care x weight squared. It is 0 without matches, stays 0
while live is worse, and falls when live turns worse. The goal level inside live follows the same rule against live
without it. On past seasons from 26 December the rule gained -0.00770 [-0.00957, -0.00582] on exact scores, where live
alone would have gained about -0.009: the caution has a price. In one season in ten the weight still ended at 0.

## Proof

The interval holds however often one looks (a normal-mixture confidence sequence), so nightly looks cannot make
proof out of luck; it is wider than an ordinary one. Nothing is called proven before 100 matches. Live being better on
average does not mean a season can show it: from 26 December, 1 of 7 past seasons with both English divisions, and 1 of
74 with one, would have reached proof from their own matches. Expect "not proven" at the end of this season even if live is better.

## How a run works (written 13:55 WIB, before the first run and the replay)

`bun scripts/live/run.ts`, started by hand. Order, and what each step may touch:

1. **Fetch.** Results, goals, cards, chances, squads, table and managers from Matchday Nightly's own open address
   (`matchdaynightly.com/api/open`, CC BY 4.0, allowed in its robots.txt; changed 14:52 WIB). It has the same tables and columns as the
   archive the base was made from. The archive was renewed only six times since 11 December, last on the 21st, and would leave live days behind.
   Also `season-2627`, `fbref-2627`, openfootball (its scores stop on 20 September) and, at most twice a day, the 44 squad articles
   (`--no-squads` leaves them). All go to `data/processed/live/fetched`. A source that is down keeps its last copy, and the folder says so.
2. **Pin the past.** Results, goals, cards, chances and changes of manager from before the morning of the base stay as the base had them, even
   when a source has revised them since. Both forecasts then start from the same past; what was revised is counted and named.
3. **Check** each new result: goals listed must add up to the score, half-time must fit, kick-off must have passed, other sources must not
   disagree; then `verify-sources.ts` on the whole. An odd match is held back: it counts as unplayed, its goals and cards leave the men's
   totals and the league table is rebuilt without it. Scores and tables must agree, or the run stops. Totals of men may lag; that is told.
   **Bring the men level.** Where a source covers fewer or more matches than count, starts, minutes, shots and tackles are scaled in
   proportion (an estimate); assists and clean sheets since are added from the match lists, and whoever cannot be matched is named.
4. **Judge** the matches played since, each on the last log hashed before its kick-off. This sets both weights.
5. **Learn**: the frozen filters take one step a match, held to the caps. The regression and the trees do not move inside a season.
   The layer starts from the state it reached over August to December (from the replay), as it did on past seasons.
6. **Log** the new forecasts of every match to come: base, live and the blend. The file is hashed the moment it is written; only
   matches that kick off after that second count.
7. **Forecast folder** from the blend, 200,000 seasons, made beside its target. Match chances must equal the log, the contract check must
   pass, every file of the base must be unchanged. Only then does `data/forecast/live/latest` point at it. Otherwise the last folder stays.

What is taken over at once, at any weight: results, tables, goals and minutes of the men, bans, who has left. Only the strength of clubs waits for
proof. At weight 0 the chance of each match equals the base exactly, and season chances differ by the new table alone.
Live folders have no `journeys.json`: those walk with the model's own strengths, not with the blend, and would not start from the
folder's chances. The engine is built inside the folder from sources that must match the hash list of the base.

## Replay of August to December 2026 (run once, 14:09 WIB; `engine live-replay`, 25 seconds; written 14:10 WIB)

Match day by match day, 423 matches from 14 August to 20 December. The base stands still since the first match day. Sizes and rules as above, nothing
changed after it was seen. Below 0 is better; errors by division and week.

| Compared | Matches | Exact score | Win, draw, loss | Over 2.5 |
|---|---|---|---|---|
| Live (filters) less base | 423 | -0.0371 [-0.0527, -0.0214] | -0.0213 [-0.0331, -0.0095] | -0.0085 [-0.0155, -0.0015] |
| the same, Premier League | 159 | -0.0389 [-0.0610, -0.0169] | -0.0235 [-0.0426, -0.0044] | -0.0073 [-0.0197, +0.0050] |
| the same, Championship | 264 | -0.0359 [-0.0576, -0.0143] | -0.0200 [-0.0353, -0.0047] | -0.0093 [-0.0179, -0.0007] |
| The blend the page would have shown, less base | 423 | -0.0345 [-0.0518, -0.0171] | -0.0188 [-0.0303, -0.0072] | -0.0076 [-0.0154, +0.0003] |
| Goal level inside live, less live without it | 423 | -0.0015 [-0.0046, +0.0016] | +0.0002 [-0.0003, +0.0006] | -0.0007 [-0.0033, +0.0018] |

- **When:** the gain in win, draw, loss is -0.004 in August, -0.008 in September, -0.021 in October, -0.043 in November and -0.023 in December.
- **Weight:** 0.76 at the end of August, 1 from September on. The caution cost 0.0024 [0.0002, 0.0046] against live alone.
- **What the page would have said:** "not proven" after 100, 200 and 300 matches; proven after 400 (gain 0.0209 [0.0013, 0.0406]).
- **Calibration** (1 is right): slope of the base 0.63 [0.44, 0.83], of live 0.81 [0.59, 1.03], of the blend 0.78 [0.57, 1.00]. Goals a match above
  what was said: base +0.198 [+0.047, +0.348], live +0.175 [+0.028, +0.322]. The layer mends little of it, as its small steps intend.
- **Points up to 20 December**, mean miss per club: from September 5.34 for the base and 5.07 for live as it stood on the first of the month,
  -0.27 [-0.54, +0.00]; from October -0.09 [-0.43, +0.25]; from November -0.13 [-0.39, +0.13]; from December -0.14 [-0.31, +0.03]. **Not proven.**
  Points at the end of the season cannot be judged yet.

**What this shows.** The machinery runs in the right order and learning helps against a base that is four months old, by more than on past seasons (exact
-0.021, win, draw, loss -0.013 for a base of August).
**What it does not show.** It is no proof. These matches were seen while the model was built. The base of August is not the one that is published: the published
one knows everything up to 20 December, and there past seasons give about -0.007 by May and nothing provable in the first month. Expect the
weight to stay near 0 for weeks.

## Rehearsals and first runs, 26 December 2026 (written 15:30 WIB)

- **Rehearsal with invented results** in a scratch folder: 22 results for 26 and 27 December, two of them made wrong. Both were held back with the
  reason, 21 matches were learned (one real), 20 judged, weight 0.028, contract and all export checks passed, base unchanged. Two faults were
  found that way and mended: the league table came from the source and counted a match held back; Championship men looked as if they had missed
  a match when their article was a day behind.
- **The first real runs** found two more. The run said "nothing new" when only the log knew the new result. And one export check refused a sound
  folder by luck, as it would have done with 14% of them; it is now centred on the lean measured over 60 drawn seasons (`loopholes.md`).
- **First folder with a new result:** `20261226T082904Z`, one match learned, weight 0, all 508 match chances equal to the base. Nine of 224 club chances
  moved by more than the noise, through the new table alone: Chelsea's top six 38.9% to 30.5%, Aston Villa's 20.9% to 28.5%.
- **Forecasts sealed before the first kick-off:** `data/forecast/live/log/index.json` lists every log with its hash and time.
- **Chelsea 0-2 Aston Villa** (21 December) is learned by live and not judged: no live forecast was logged before it.
- **Not covered by a rehearsal with real data:** a full round learned from the source, a postponed match, a change of manager, January moves.
  The first real test is the run after the matches of 26 December.

## Version 3.2 is the base (written 22:40 WIB on 26 December 2026)

`BASE` in `scripts/live/run.ts` is `v3.2`, its log rates are in `data/forecast/live/base/v3.2.json` (`engine live-base v3.2`; largest gap to the published scores 5e-6, the rounding of the file).

- **Proof on the base's own day**, in a scratch folder with the base's own data: 0 matches learned, largest distance of a live rate from the base 0.0000. All 509 matches repeat version 3.2 in every field but
  `leverage`, which depends on the number of seasons. Against an ordinary export of version 3.2 with as many seasons (2,000) every file is the same: clubs, players, awards, play-offs, timelines, reports.
- **First run**, results as the source had them at 14:32 UTC on 26 December: four matches learned (Chelsea 0-2 Aston Villa of the 21st, Aston Villa 2-0 Leeds United, Bolton Wanderers 2-1 Burnley, Sheffield United 1-0
  Middlesbrough). The 14 matches of 15:00 UTC were being played and count as not played. Weight of live 0.04, match chances within 0.12 points of the base. Folder `20261226T153406Z`.
- **The three matches of 12:30 UTC were logged before kick-off while version 3.1 was the base**, so their record compares live with version 3.1. The folder says so (`olderBase`).
- **Team-sheet rehearsals on made-up elevens**: Middlesbrough v Bolton Wanderers on base v3.1 (goals stay, as they must in the Championship) and Crystal Palace v Arsenal on base v3.2 with Gabriel Magalhães, Ødegaard and Rice
  left out: 17.4 / 22.9 / 59.7 before, 18.0 / 23.3 / 58.7 after. In a third the published link was moved while it ran; the run saw it and wrote nothing.
- A run now makes a new forecast when the last one had another base, even without new results, and the team-sheet step refuses a live folder of another base.

## Running by itself (written 01:45 WIB on 27 December 2026)

`.github/workflows/live.yml` runs the same `run.ts` on a GitHub machine after the matches of a slot; `scripts/live/cloud.ts` brings the data and the state and takes the result away. Nothing about the learning differs: same base, same seal, same rule that only logs from before a kick-off count. The log is made after the results of one slot and before the next, so matches of one evening are judged on the log of that afternoon or earlier.

Before every run the files of the base are compared with `data/processed/base-data-v3.2.sha256`. One difference stops the run.

# After the team sheet: one match forecast again (written 21:09 WIB, 26 December 2026)

Elevens are named about 75 minutes before kick-off. This step forecasts that match again with them. It is **a second version beside the live forecast, never
the published one**: the live folder, its log, the base and every chance of the season stay as they are. Rules and tests: `candidates.md`, round five, number 152.

## How to use it

From the project folder, by hand. Nothing is scheduled.

    bun scripts/live/run.ts                                   # first, so that the live forecast knows the last results
    bun scripts/live/sheet.ts --new everton                   # a file to fill in, for the next match of a club (or a match number)
    bun scripts/live/sheet.ts data/forecast/live/sheets/in/2645358.txt [more files]     # about 6 minutes, for one match or for ten
    bun scripts/live/sheet.ts --judge                         # later: both versions on the matches played since

The file lists every man each club can name. Type eleven names after `home:` and eleven after `away:`, between commas or one to a line; a last name is enough
when only one man has it. Bench and formation may stay empty: then the bench is drawn, and the formation is worked out from the places of the eleven.
Matchday Nightly's open address carries no elevens,
before or after kick-off, so a person has to type them.

An example, filled in:

    match 2645358
    home: Pickford, O'Brien, Tarkowski, Branthwaite, Mykolenko, Dewsbury-Hall, Armstrong, Rohl, Grealish, Dibling, T. Barry
    home bench:
    home formation: 4-2-3-1
    away: Roefs, Mukiele, Hume, ...

**When a name is not found** nothing is forecast and nothing is written. The run stops before the engine starts, within a second, and says why:

| Typed | What it says |
|---|---|
| `Aylin` | "Aylin" is not on this club's list; near it: Luke Ayling. |
| `Erling Haaland` at the wrong club, or a man signed this week | not on this club's list. A man who is new to the club comes with the next run of `scripts/live/run.ts` |
| `Barry`, when a club has two | "Barry" can be Thierno Barry or Harry Barry; write more of the name |
| a man twice, ten names, two goalkeepers, an unknown formation | the same: the side and what is wrong |

It never guesses. Accents, capitals, shirt numbers and "(c)" do not matter. If a man really is missing from the list, run `scripts/live/run.ts` again; when he is still missing, leave the match with its live forecast:
a made-up stand-in would move the goals by a man who is not there.

**Its place in live mode.** `run.ts` reads results, learns, and writes the live forecast of every match and of the season. `sheet.ts` comes after it, about an hour before kick-off, for the matches you
choose, and reads the last live folder. It is optional; live mode never waits for it, never learns from it, and the season never uses it.

## What changes, and what does not

- **Goals of both sides**, in the Premier League only. A small network looks at who starts against who usually plays: place, value in July, minutes, goals, assists,
  age, days since he last played. Its weights come from seasons before 2026/27 and were stored once (`engine sheet-weights`). In the Championship there are no past
  elevens to learn from, so the goals stay and only the men change. The output says which (`rates.moved`).
- **Everything that hangs on it**: win, draw, loss, score grid, scorers, assists, cards, shots, ratings, best player, formation, changes and the drawn matches of that
  fixture are made once more from the new rates and the named men, by the same code as the live forecast. A named man starts with 0.998, not 1: about one man in
  500 is hurt in the warm-up. **That number is an assumption**, not a measurement.
- **Not** the season, the table, other matches or `leverage`.

## Checks before anything is written

1. Run without a sheet, the engine must give the live forecast of that match again, every number of it. Then only the sheet can have moved anything.
2. The live folder with this match exchanged must pass `contracts/check.ts`, and `engine agree-sheet` checks that the goals of the men add up to those of the side,
   that eleven start, and that the drawn matches use the named men.
3. Every file of the base must be the same as before the run.

Each forecast goes to `data/forecast/live/sheets/<match>/<time>/forecast.json`, with the chances before and after, the sheet, and `counts`: true only when it was made
before kick-off. `index.json` beside it holds a hash of each. `--judge` uses only those that count, the last one of each match, and refuses a changed file.

## What it is worth

| Where | Matches | Exact score (95%) | Win, draw, loss (95%) |
|---|---|---|---|
| Nine leagues no model here had read | 24,813 | -0.00363 [-0.00481, -0.00246] | -0.00213 [-0.00301, -0.00126] |
| The same, 2022 to 2025 | 8,354 | -0.00280 [-0.00503, -0.00056] | -0.00136 [-0.00298, +0.00025] |
| England, seasons it was developed on | 4,014 | -0.00611 [-0.00888, -0.00335] | -0.00322 [-0.00540, -0.00104] |

**Expect about -0.003 in the Premier League**, against the forecast before the team sheet. This is not a gain of the published forecast, and one season cannot prove it: 380 matches
are far too few for so small a number.

**Rehearsed** with made-up elevens for Everton v Sunderland, 26 December, 20:46 WIB, 5 minutes 49 seconds: 40.5 / 29.1 / 30.4% became 42.7 / 29.2 / 28.2%, goals 1.30 and 1.09 became
1.32 and 1.03, all checks passed. That folder is in `data/processed/live/rehearsal` and counts for nothing.

**Not known:** whether the gain is as large with shots in the model (England alone says so, and England was looked at often); what the bench adds; anything about the
Championship's goals; how well the 0.998 fits.

## For the page

`contracts/` is not changed here. Proposed: read `data/forecast/live/sheets/index.json`; where a match has an entry with `counts: true`, offer its `fixture` and `report` as a second view named
"after the team sheet", with the time it was made and the chances before it. `fixture` and `report` have the types they have in `contracts/forecast.ts`.

