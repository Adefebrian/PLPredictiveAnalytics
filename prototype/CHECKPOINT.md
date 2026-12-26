# Where the prototype stands, 2026-12-26 22:55, work paused until tomorrow

## Commands
```sh
cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics/prototype
bun install          # once
bun run build        # builds pages, server and staging worker together, then swaps them in; 3417 keeps answering. TO=<prototype> builds from a copy of the source into another prototype folder
bun run stage --workers 4           # stores matches beforehand, see "Going on". --limit 10, --sample 1, --season 0, --live; --battery 20 on battery; Ctrl-C or kill ends it after the matches in hand
bun tools/export.ts ../deploy/site  # the public site as files; CRESTS=0 in front for plain badges. Needs a build of the same source
bun tools/small-photos.ts           # makes the 360 px copies that data/photos/small does not have, into .cache/photos
bun tools/posters.ts                # still images of the published forecast; needs the server
bun tools/check-pages.ts            # both leagues in every kind of page, used like a reader does; about 6 minutes, ends with 1 when anything is wrong
bun --watch run .built/server.js   # what serves http://localhost:3417 now; it restarts itself when a build changed the server
bun run live:test    # writes made-up live numbers to .cache/LIVE-TEST-NOT-A-FORECAST, never to data/
LIVE=.cache/LIVE-TEST-NOT-A-FORECAST PORT=3421 bun .built/server.js   # the only way to see them; every page says "Test data, not a forecast"
bun run typecheck    # no errors in this folder; two in ../assets and ../docs, see "Types"
```
Reads the folder `data/forecast/published` leads to. The link is read again for every question; nothing is built or restarted when it is switched.

## When `published` is switched to another forecast
1. `bun run build` if shared code changed, then `scripts/data/takeons.ts` and `traits.ts` for the new forecast, then `bun run stage` and `bun tools/posters.ts`.
2. `bun tools/check-pages.ts`, then look at the pages at 1440 and 390 px.

Proven with a second link of my own (`FORECAST=<link>`), v2 to `v2-before` and back while questions kept coming: every answer came whole from one folder, and followed within the next question. An open page starts again when it meets the other forecast. A link to a folder that is not whole is not followed. Of 509 matches none has the same staging key in both versions.

## Going on
Nothing runs any more except the server on 3417. In this order:

1. **Go on storing.** What is there is passed over. From this folder:
   ```sh
   mv .cache/staged/launch.log .cache/staged/launch-2.log
   nohup caffeinate -i nice -n 10 bun .built/stage.js --workers 4 --battery 20 > .cache/staged/launch.log 2>&1 &
   grep -- '--- ' .cache/staged/launch.log      # one line for each part that is complete, with the matches that break a law
   ```
   The order the coordinator asked for: drawing 0 of all 509, season 1 of 12 (the one "Match by match" opens, `FIRST` in `src/season/run.ts`), drawings 1 and 2, then the other seasons until it is stopped. Stop with `kill <pid of stage.js>`; it finishes the matches in hand. After a stop the log still lists every match that is stored already, of any part; that is no new work.
2. **When drawing 0 is complete, export** (about two to three minutes), and again after season 1:
   ```sh
   bun run build                                  # only when the source changed since the last build
   bun tools/export.ts ../deploy/site             # prints forecast, what is stored, files, size, what fills it
   cd .. && bun deploy/scan.ts deploy/site
   npx --yes wrangler@4.177.0 pages dev deploy/site --port 8788 --ip 127.0.0.1     # in a second window
   bun deploy/check.ts http://127.0.0.1:8788
   cd prototype && URL=http://127.0.0.1:8788 bun tools/check-pages.ts
   ```
   `../deploy/site` has never been written so far. Report files, size, what falls back to the browser, and the time it takes there.
3. **Check 3417 on v3.2**, not done yet: `bun tools/check-pages.ts` (50 pages), the new stills in `public/posters` (taken, not looked at), frame time (`__match.stats()` in the console after 25 s of play), and `ui_audit` of `/match/2645349` after tonight's last fixes.
4. **A question for the coordinator:** pack the match files with gzip? See "The public site".

## What 3417 serves now
Forecast v3.2 (published 26 December, about 22:15) with the engine of 21:47. The server answers with the code `3ubb0khls1wny` (header `x-code`); as long as that stays, every stored match stays valid. The build of 22:47 holds everything described here; types are clean.

**Stored for v3.2:** 141 when the run was stopped at 22:51: 135 of 509 in drawing 0 (by date), 4 in season 1, 2 in drawing 1. About 82 minutes are left for drawing 0. Two of them break a law, both in drawing 0: 2647525 Wolves v Swansea, 90', foul without contact, 0.77 m, Josh Tymon (it also took longest, 308 s); 2645392 Manchester United v Newcastle, 43', not at the ball yet, 0.27 m, Lewis Hall. With four workers the matches took 30 to 94 s, 52 s on average (the first 20), beside the engine agent's work; single ones 210 and 308 s.

`app.ts` holds every answer and page and opens no port; `server.ts` listens with it, `tools/export.ts` asks it in process.

## The public site
A folder of files for Cloudflare Pages, written by `bun tools/export.ts <folder>` in about three minutes. How it is laid out stands in `README.md` under "Publishing"; how it goes online in `../deploy/README.md`. **`../deploy/site` has not been written yet**; so far there were only trials outside the project.

**Trial with v3.2 at 22:32, 64 matches stored:** 9,374 files, 384 MB, 103 s. Without a live forecast, because the one there still starts from v3.1.

| What | Files | Size |
|---|---|---|
| Drawings and matches of the seasons (509 matches, 3 drawings and 12 seasons each) | 7,635 | 189 MB |
| Analyses, one per match | 509 | 145 MB |
| Photos | 916 | 28 MB |
| Season, clubs, awards and the rest of the forecast | 74 | 9 MB |
| Figures, grass, ball and sky | 74 | 8 MB |
| Scripts, crests, stills, pages | 166 | 4 MB |

- The 647 MB and 14,519 files named before were a trial of v3.1 **with** its live forecast, which adds a second set of analyses and three drawings of every match (5,143 files, about 280 MB on disk). A stored plan adds about 30 KB per match.
- **Packed with gzip** a match file is a quarter and an analysis a fifth of its size (measured on 1,273 and 128 files). The base would then be about 125 MB instead of 384. The visitor would download as much as now, because Cloudflare packs on the way anyway. Against it: `deploy/scan.ts` could not read inside them, and a browser without `DecompressionStream` (before Safari 16.4) would lose the analysis too, not only the 3D. Not done.
- The trial with v3.1 passed `deploy/scan.ts` and every line of `deploy/check.ts`. The one with v3.2 was only used for the pages below, not scanned.

- **Matches nobody stored** are planned in the reader's browser, by the same worker as on the server (`staging-worker.ts`). On this laptop, 13 matches of the seasons, headless Chrome, one or two at a time beside other work: median 36 s, mean 53 s, 27 to 149 s; one of 13 above 90 s. The analysis stands after 0.1 to 0.5 s and the page never paused longer than 19 ms. Four more on v3.2: 31, 33, 44 and 55 s. No phone was measured.
- **What the reader sees meanwhile** (`src/match/waiting.ts`, `figures.ts`; pictures `shots/preparing-*.jpg`): the analysis first, never an empty 3D stage, with one line: "The movement is being worked out on this device. Usually 30 to 80 seconds on a laptop, longer on a phone." After the first match of a visit it says how long the last one took here. The 2D board is open too, with score, chances, shots on the pitch, counts, goals and cards from the timeline; possession, touches and take-ons are left out until the movement is there. Compared at three minutes in two matches: every figure is the same afterwards. The match opens by itself only on a wide screen, in under two minutes, for a reader at the top of the analysis; otherwise a button waits. Leaving the page ends the worker (counted: 1, then 0), and what was worked out is kept for the visit.
- On 3417 this page is not seen: there the server works the match out.
- **An open page after a new publication**: tried by taking its answers, scripts or figures away. It reloads once and goes on; when they stay away it says "This page could not be loaded" and does not loop.
- **15,000 files are nearly reached** with a live forecast: about 8,300 for the base, 5,100 for a live forecast with six seasons, 1,100 for the rest. A live forecast with twelve seasons would be 3,000 more; the export then stops. Fewer seasons in the files (`tools/export.ts`) or fewer drawings (`DRAWINGS` in `src/lib/where.ts`) would be the way out.
- **All matches share one page** (`shell/match.html`), so a link to a match has the preview of "Match" and not of the two clubs. Pages of their own would be 509 files more.
- **AI readers cannot be refused by name** without a server. That is a switch in Cloudflare.
- **Never tried on Cloudflare itself**, only with its own local server.

**What a man won and blocked** (`works`) **and how he differs from others in his place** (`traits`, `data/traits.json`, only the men of the match) go into the plan. What `stageMatch` gets is put together in one place: `src/match/played.ts` says what it is, `src/match/play.ts` hands it over, `seated()` in `match-data.ts` makes it. The worker, the page and `tools/check-matches.ts` all use these. For one more input: make it in `seated()`, name it in `Played` and `playedOf()`, pass it on in `play()`. Plan of the worker against plan of the page, with `match.ts` of 16:02: 0 m apart for men and ball in 2645349, 2647515 and a second run of 2645349, with the same duels. The key of a stored match holds all of it: `runs.json` and `choices.json` are in the built worker, the traits in what it is given.

**Take-ons** (`takes`) **and what each man is like** (`gifts`, `data/styles.json`) go into the plan since 18:50. `data/takeons.json` holds a rate for every man and one draw per match, and that draw fits the first stored drawing only. `takes.ts` uses it there. For every other drawing, a walked season and Live it draws with the functions the file was made with (`scripts/data/takeons.ts`), so no man on the bench tries anything. In Live the figures are first carried over to Live's own minutes (`carried()`). The file does not say which forecast it was made from: when a new base is published, run `scripts/data/takeons.ts` for it. Tests: `bun test takes.test.ts`.

**The sheet of a player** (`openPlayer()`, `src/ui/parts.ts`) shows his season and then his club's next match that is not over yet: chances, rating, "If he plays" with average and range, how he scores, his set pieces. The server adds it to `/api/club/:slug` as `next`. It opens from the club page and the awards; in a walked season it shows the season only.

**One way to write a chance** (`src/lib/format.ts`): one decimal, `<0.1%` below that, `>99.9%` above, never `0%`, never "1 in N" in a column; dim when it did not happen in any simulated season. The exact figure is a sentence on hover, focus and tap (`sentence()`, `src/lib/tips.ts`). The match page is written in `docs/design/night/text.ts` and follows from there.

**Pages of today:** `/tables`, `/fixtures`; the menu is Season, Tables, Fixtures, Clubs, Awards. The play-offs are inside Tables, behind the switch "League tables / Play-offs". `/match` without a number opens the fixtures. On the start page every column has a title, the bar at the foot covers no row (all 44 rows were found readable at 1440x900, 1211x908, 1024x768, 768x1024, 390x844 and 320x700), and "Today" shows the points the clubs have. Before, "Today" was the end of matchweek 17 for the Premier League and wrong for every Championship club, and the Championship stopped at week 38 of 46.

**Frame time** at 1440x900, DPR 2, Apple M4 Pro, ANGLE Metal: broadcast 1,500 frames, median 16.7 ms, p99 16.8 ms, none over 20 ms; bodycam 719 frames, the same (2645349, engine of 21:25, forecast v3.1). Not measured again on v3.2 and the engine of 21:47. The season pages were last measured with the code of 14:36 to 16:02: start page, walk, `/tables` and `/fixtures`, 0 of 4,978 frames over 20 ms.

**A build or a staging run may be cut off at any moment.** A build writes everything beside its place, flushes it, and then only renames; cut off with kill -9 at 15 moments, the site went on answering with the last whole build. Cut off between the two renames of `dist`, the server reads `dist.last` (tried on a copy) and the next build puts it back. A staged match is written beside its place and renamed; a file that cannot be read is staged again. Script files of older builds stay for a day, for pages that are still open.

**Last whole runs of `tools/check-pages.ts`:** 3417 on v3.1 with the engine of 21:45, 50 pages at 1440 and 390 px, nothing wrong. The exported site (v3.1): 25 pages at 1440 px and those at 390 px up to "Ch in a season", nothing wrong, then stopped by me; ten live pages at both widths, nothing wrong. **Not run on v3.2.**

**Base and Live.** The contract is `contracts/live.ts`. The folder `data/forecast/live/latest` is a whole forecast folder plus `live.json` and `record.json`. The switch, the line under it, the small differences and `/record` appear only while that folder is whole and names the base that is shown. Live has learned from one match, Chelsea 0-2 Aston Villa of 21 December. The table and the season chances follow it, for instance Chelsea in the top six from 38.9% to 30.5%; the chances of single matches do not. Only a cell that clearly changed carries a small signed figure; what it means stands in the column title and the tooltip. All pages were opened with it at 1440 and 390 px. The contract has no differences for players, exact scores or the most common three to go up, so those pages show the live number without one.

**Phones:** the five sections are at the foot of the screen; the top belongs to the page. "So far" prints "-" for possession until somebody touched the ball. A link to the analysis or the board loads no 3D files. Under reduced motion nothing asks for frames once a page stands still.

**Dead time is left out** with `M.next` and `M.cuts`; what still stands still is in `match.ts` and meant to be there.

**Matches can be staged beforehand.** The store is `.cache/staged/<version>/`, where the version is the content of the staging worker as built: `match.ts` and all it brings in, code and tables. `players.ts`, `orders.ts`, `rig.ts` and `figures.ts` are not in it, because no plan is made from them. A stored match holds its plan and the laws it still breaks. Every answer of the server names the forecast and this version (`x-forecast`, `x-code`); a page opened before a change starts itself again when it next asks, so old code never plays a newer plan. While `bun run stage` runs, the server does not prepare matches of its own, and it prepares none on a battery at 25% or less. The file `.cache/staged/hold` stops both.

The loose `.json` files beside the version folders are from before the versions and are not read any more.

## Last ui_audit: never a PASS
Profile app, 900 s budget. INCOMPLETE is not a pass. Quick is the sweep from 320 to 1920 px; on long pages it always ends INCOMPLETE, because the tool gives its scroll walk 12 s. There the full run at 320, 375, 768, 1024 and 1440 px gives the verdict.

| Route | Run | Verdict | Score | What is left besides 32 px controls |
|---|---|---|---|---|
| `/tables` | quick, 16:31 | FAIL | 85 | nothing |
| `/fixtures?club=arsenal` | quick, 16:31 | FAIL | 79 | nothing |
| `/record` | quick, 16:31 | FAIL | 91 | nothing |
| `/` | quick, 11:26 | FAIL | 67 | no top header on phones, text over the still image, uneven section padding |
| `/play-offs?still` | quick, 16:18 | INCOMPLETE | 70 | nothing among what it reached in 110 s |
| `/awards` | quick, 11:31 | FAIL | 85 | the same two |
| `/club/arsenal` | quick, 11:58 | FAIL | 36 | the same two, section padding, frames while the 3D loads |
| `/season/walk` | quick, 11:26 | FAIL | 47 | no top header on phones |
| `/season/walk?club=arsenal` | quick, 11:57 | FAIL | 0 | no top header on phones, 3D window as an empty column |
| `/season/end` | quick, 11:31 | FAIL | 48 | the same two, section padding |
| `/credits` | quick, 12:21 | FAIL | 93 | no top header on phones |
| `/match` | full, 11:43 | FAIL | 93 | no top header on phones |
| `/match/2645363` | full, one width at a time, 11:50 to 12:02 | FAIL at 320, 375, 1024, 1440; INCOMPLETE at 768 | 95, 95, 89, 0; 97 | 12 to 14 frames a second while the 3D still loads under reduced motion (limit 10); side panels of different height |
| `/match/2645349` | quick, 22:43, 280 s | INCOMPLETE | 0 | side panels of different height (`frame.css`); the 3D went on running when less movement was asked for in the middle of it (fixed after this run, measured by hand: 120 calls for a frame a second before, 2 after); "no pinned top header" at 320 px, which I could not reproduce: the header is sticky at 0 there |
| `/tables` | quick, evening, engine of 21:25 | FAIL | 85 | nothing |
| `/match/2645363?view=2d` | full, one width at a time, 12:22 | PASS at 320, 375, 768; FAIL at 1024, 1440 | 98, 98, 97; 92, 15 | side panels of different height |
| `/match/2645363?view=report` | full, 12:30 | FAIL | 71 | one uneven tile row at 320 |
| `/match/2647515?view=report` | full, 12:34 | FAIL | 63 | the same, and at 375 a chart label 0.6 px outside its box with the widest text spacing |

- Controls of 32 px on wide screens, 44 px up to 1024 px: decided by the owner. It is one variable per file: `--hit` in `style.css` and `match.css`, `--tap` in `frame.css`.
- Judged not to be faults: "no pinned top header" on phones (the sections are at the bottom), the 3D window counted as an empty column, side panels of different height, wrapped inline text counted as overlap.
- Under reduced motion a page that stands still asks for no frames (measured on the real GPU). The audit counts 1.5 s after the load, when its software GPU is still compiling the pitch.

## A fault of 26 December, 11:02 to 12:43
Opened directly, the walk, of all clubs or of one, kept the old figures on the grass when a chance tab was pressed: "Relegation" stood over the title chances. The page's clock was put to sleep while the 3D still waited for a frame (`doze` in `src/gpu/stage.ts`). `tools/check-pages.ts` compares the grass before and after each press and fails on that code. The start page was named here too at first; it was not affected.

## Checks for movement
Run from the project folder with one or more match numbers. They work the match out from the source, with the same orders and the same rig as the page.

| Check | Question |
|---|---|
| `bun scripts/checks/align.ts <id> [from] [to] [list]` | Is a foot, head, hand, post or bounce there whenever the ball changes its speed? |
| `bun scripts/checks/through.ts <id> [from] [to] [list]` | Does the ball run through a body? |
| `bun scripts/checks/passes.ts <id> [t ...]` | How fast does a pass leave and arrive, and how is it met? |
| `bun scripts/checks/taking.ts <ids>` | How hard does a man brake and turn when he takes the ball, against real matches? |
| `bun scripts/checks/play.ts <ids>` | The passing as a whole, and how long a match takes to work out |

To look closely: `bun prototype/tools/touches.ts <out.jpg> carry|once|shot|high <rows> <from s> [page]`. It opens `docs/design/night/index.html`, not 3417.

**Types:** use `bun run typecheck`. `tsc -p tsconfig.json` reports 16 errors, 14 of them "Cannot find module 'three/webgpu'" or 'three/tsl', and has always done so: the shared folders have no `node_modules`, and the paths to the types stand in `tsconfig.types.json` on purpose, because Bun reads `tsconfig.json` when it builds and would take the type files for the code. With the paths two real errors are left, both in shared files: `assets/footballer/figures.ts` line 117 and `docs/design/night/crew.ts` line 81.

## Championship and Premier League differ
Players of Championship clubs have no shots, shots on target, headed shots, fouls, fouled, crosses, tackles, interceptions, offsides or set-piece takers in `reports.json`, and no assists or minutes in the club files. The pages say so ("n/a", "not available"). A page can therefore be right for one league and broken for the other: always open both.

## Open
1. In the analysis (`docs/design/night/analysis.ts` and its css): `.hundred .tiles` has uneven row gaps at 320 px (18.5 and 2 px).
2. For the owner of `docs/design/night/frame.css`: `#hud > .left` and `#hud > .right` (lines 39 and 46, `align-self: start`) end at different heights: 542 and 696 px at 1920x1080, 666 at 1440x900, 650 at 1280x900, 612 at 1240x900, 567 at 1024x900.
3. `tooltips()` in `docs/design/night/analysis.ts` answers only a moving pointer. The season pages add focus and tap themselves (`src/lib/tips.ts`); the match page gets it from there too, because it is the same tooltip.
4. The first switch to the bodycam costs one frame of about 170 ms at 1440 px, under the cut.
5. `scripts/checks/stagelib.ts` looks a man up with `maps.players[m]`, but `players` is a list, so his place is never found and the checks seat the men differently from the page.
6. `data/forecast/live/latest` has no `journeys.json`. The seasons one can walk through in Live are therefore drawn by this server (`standin.ts`) from the live chances of each match, six of them instead of twelve, and the page says so.
7. No second person has criticised the pages. The one round so far was made by the agent that built them.
8. A live folder needs stored matches whose first `win_probability` equals the chances in its `fixtures.json`, or the board and the analysis disagree at the kick-off, as they do in the test folder.
