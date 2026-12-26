# Dataset catalogue

Real match, club and player data for the Premier League and the Championship.
No Fantasy data and no synthetic rows.

```bash
bun scripts/data/fetch-sources.ts    # download raw sources (about 1.3 GB on disk)
bun scripts/data/verify-sources.ts   # cross-check them, writes data/verification.json
bun scripts/data/fetch-crests.ts     # clubs.json and official crests
```

`data/raw/` and `data/crests/` are not committed. Every source keeps its own
licence; `data/raw/manifest.json` records the URL, size, SHA-256 and fetch time
of each download.

## Sources

| Folder | What it holds | Coverage | Licence |
|---|---|---|---|
| `nightly` | Fixtures, results, tables, goals, cards, xG per match and per player, squads, managers, referees, weather | PL and Championship 2026/27; PL results since 2010/11; Championship results for 6 past seasons | CC BY 4.0 |
| `season-2627` | Results, goal events, managers, stadiums | PL 2026/27 | CC0 |
| `fbref-2627` | Player totals: minutes, goals, assists, shots, tackles | PL 2026/27, 474 players | MIT (as labelled by the uploader) |
| `football-datasets` | Results, shots, corners, fouls, cards, referee | PL 1993/94 to 2025/26, 12,704 matches | PDDL |
| `openfootball` | Results and calendar | PL, Championship, League One since 2010/11 | CC0 |
| `transfermarkt` | Minutes, goals, assists, line-ups, market values, transfers | PL 2012/13 to 2025/26, 149,751 appearances | CC0 |
| `understat-rosters` | Player per match: xG, xA, shots, key passes, minutes | PL 2015/16 to 2023/24, 3,420 matches | ODbL |
| `shots-1421` | Every shot with position, body part, xG | PL 2014/15 to part of 2021/22 | ODbL |
| `statsbomb` | Full event data | PL 2015/16 (380 matches), Arsenal 2003/04 (38) | StatsBomb user agreement: credit and logo |
| `wyscout-1718` | Full event data | PL 2017/18 | CC BY 4.0 |
| `odds-2526`, `odds-2627` | Market opening and closing probabilities | PL 2025/26 and 2026/27 | CC BY 4.0 |
| `wikipedia-2627` | Squads for all 44 clubs: starts, substitute appearances, goals, position, who has left, and the article that identifies each player | PL and Championship 2026/27, about 1,250 players | CC BY-SA 4.0 |
| `touchline` | Referee profiles | PL 2026/27 | CC BY 4.0 |

`data/clubs.json` is derived from `nightly` (Matchday Nightly,
matchdaynightly.com, CC BY 4.0).
Live mode reads the same tables from the publisher's own open address,
matchdaynightly.com/api/open (CC BY 4.0, allowed by its robots.txt).

## Rules for anything that reads this data

1. **Drop repeated shot ids in `shots-1421`.** 10,401 of 80,479 PL rows are
   repeats. Left in, they inflate xG.
2. **Do not take assists from `season-2627`.** It names an assist for only 131
   of 435 goals. Use `fbref-2627`.
3. **Treat xG in `nightly` as an estimate.** It comes from that project's own
   shot model, not from the official provider.
4. **Never train on other people's forecasts.** `nightly` also ships
   `predictions`, `season-simulation*`, `prediction-record*`,
   `fixture-difficulty` and model ratings. They are for comparison only.
5. **Odds are a benchmark, not an input,** unless a model says so explicitly.
6. **Separate play-off ties from league matches.** Play-offs repeat a league
   pairing in both `nightly` and `openfootball`.
7. **Apply points deductions.** Southampton start from minus 4 this season.
8. **Join people with `same()` in `scripts/data/lib/people.ts`.** A shared
   surname is never enough: Lewis and Mason Miley, and Jordan and George
   Pickford, are at the same clubs.
9. **`wikipedia-2627` is ShareAlike.** Anything published that is derived from
   it must credit Wikipedia contributors and carry CC BY-SA 4.0. The exact
   article versions are listed in `SOURCES.txt` in that folder.

### How the line-ups were checked

`bun scripts/data/verify-sources.ts` repeats these on every refresh:

- starts add up to eleven per match, within one match, for all 43 clubs that
  separate them; for 26 clubs the total is exact;
- all 472 matched Premier League players agree with the separate match record
  on starts and appearances, within one match;
- 248 of 253 Championship scorers have the same number of goals in both.

## Known gaps

- Championship players: goals, cards, shot-based xG and xA, starts and
  substitute appearances this season. No minutes, shots, tackles, fouls,
  crosses, official assists or earlier seasons.
- `wikipedia-2627` is written by volunteers and can lag by a match. Manchester
  City's article gives appearances without separating starts.
- Player xG for PL 2024/25 and 2025/26 is missing. Understat, the natural
  source, was offline on 2026-12-25.
- `openfootball` results for 2026/27 stop at 20 September 2026.
- `transfermarkt` has no 2026/27 league matches yet.
- In 48 of 2,437 checked matches the shot file is one goal short of the score.

## Sources that were ruled out

| Source | Reason |
|---|---|
| Fantasy Premier League API and archives | Excluded by project decision. Its assist rules differ from match records |
| premierleague.com | Terms forbid building a database from the site without written approval |
| FotMob | Terms forbid automated collection |
| FBref, FootyStats | Block automated access |
| 365Scores, football-data.co.uk | Blocked on the network used to build this |
| StatsUltra | Publishes its own forecasts and opts out of model training |

## Season rules the simulator must follow

- Premier League: 20 clubs, bottom three go down.
- Championship: 24 clubs, top two go up. From 2026/27 the play-offs take six
  clubs, third to eighth: fifth plays eighth and sixth plays seventh, then the
  winners meet third and fourth in the semi-finals.
  ([Sky Sports](https://www.skysports.com/football/news/13571710/championship-play-offs-change-explained-how-revamped-2026-27-format-from-top-six-to-top-eight-will-work))

## Player photographs

`bun scripts/data/fetch-photos.ts` collects real photographs from Wikimedia
Commons. Two outputs: `data/photos.json` (who, author, licence, source; safe to
publish) and `data/photos/` (the images; not committed).

- **Licence:** only free licences are accepted. The author and licence must be
  shown wherever a photo is used, and on a credits page.
- **Identity:** a matching name is not enough. In order of strength: the
  club's own season article links to that person; a Transfermarkt id whose
  birth date agrees; the exact name with the right birth year or present club.
  If two routes disagree, or two players share one person, neither is used.
- **Gaps:** players without a confirmed, licensed photo have no `file`. Show
  initials. Do not substitute another picture.
- **Not used:** club, league and agency photographs, which are not licensed for
  reuse.

## Ratings

No provider's player ratings are used. The baseline rating (`scripts/baseline/
report-v0.ts`) is learned from the 2017/18 Premier League event data. 6.5 is an
average player-match **in that position**, and 0.7 one standard deviation, so no
position is favoured by construction. Reputation, market value, nationality, age
and club size are not inputs.

It sees goals, assists, shots, saves, fouls, cards and the result. It does not
see passing, tackling or positioning, and it follows the team's result closely:
a team's average rating correlates 0.98 with goal difference. In forecasts,
likely forwards still average about 0.1 below the other positions.
Championship ratings have fewer inputs, so they are less reliable.

## The seal of a base

`data/processed/base-data-<base>.sha256` holds the hash of every file of the season folders (`nightly`, `season-2627`,
`fbref-2627`, `wikipedia-2627`) and of openfootball 2026/27 as the base read them. Live mode stops when one differs.
Write it for a new base with `bun scripts/live/run.ts --seal-data`, right after the export and before any download.
