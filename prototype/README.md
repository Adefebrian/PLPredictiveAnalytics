# The ground: forecast prototype

One football ground at night shows the whole forecast: the season as chances and as a
story, every match still to play, the Championship play-offs, every club and the awards.

```bash
cd prototype && bun install && bun run build && bun run start
```

Open http://localhost:3417. `PORT` changes the port. The site shows the forecast that
`../data/forecast/published` points at. Switch that link and the next question is answered from
the new folder: no build, no restart, never two versions in one answer. An open page starts
again when it meets the new one, and a folder that is not whole is not taken over. `FORECAST`
names another link or folder:

```bash
FORECAST=../data/forecast/v1 bun run start
```

After a new forecast run `bun run stage` and `bun tools/posters.ts`: the first stages every match
beforehand, the second takes the still images. Until then matches are staged when they are
opened, and the start page stands on an empty ground while 3D loads. `bun tools/check-pages.ts`
opens every kind of page with a club of each league, uses it, and fails on anything broken. The server
reads `../data`, `../contracts`, `../assets`, `../rights` and `../docs/design/night` and
copies nothing: crests and photos are served from `data/crests` and `data/photos`.

| Route | What it shows |
|---|---|
| `/` | Title chances as crests to scale, the choice how to watch a season, then both tables with the seasons as threads and clubs changing division |
| `/season/walk` | One possible season, match by match: play, pause, next match, next match day, 1x 2x 3x, a calendar. `?club=<slug>` follows one club, `?season=<n>` is another season, `?at=<n>` a place in it |
| `/season/end` | The same season at its end: tables, play-offs, scorers |
| `/tables` | The forecast over all seasons as two plain tables: points now and expected, likeliest place, range of places, chances, and one sentence on how sure it is |
| `/fixtures` | All 932 matches of both divisions: to play with their chances, played with their real scores. `?show=played` or `all`, `?club=<slug>`, `?league=championship` |
| `/match/<id>` | A match still to play, in 3D, on a 2D board and as an analysis, on one clock. `?view=2d` or `report`, `?sample=<n>` is another drawing, `?season=<n>` the match as that season settles it |
| `/play-offs` | One simulated bracket with scores, beside the chances over all seasons; reached from Tables |
| `/club`, `/club/<slug>` | Points week by week, every final place, the matches that matter most, all players |
| `/awards`, `/awards/<award>` | Premier League awards: the counted ones as chances, the voted ones with what the chance rests on |
| `/credits` | Sources, licences and, by club, photo authors |
| `/record` | Base and live forecast, match by match, against what happened. Only while there is a live forecast |

For testing: `?gl=webgl` forces WebGL 2, `?scene-tier=static` turns 3D off, `?still`
skips opening motion and automatic play.

## Publishing

The public site is a folder of files on Cloudflare Pages. There is no server.

```bash
bun run build && bun tools/export.ts ../deploy/site
CRESTS=0 bun tools/export.ts ../deploy/site    # plain badges of our own instead of the club crests; works for the server too
```

- **One source.** `app.ts` answers every question and `server.ts` only listens with it. The export asks the same `app.ts`
  in its own process and writes the answers down. `src/lib/where.ts` says which file holds which answer; the pages read the same table.
- **Marks.** Answers lie under `/d/<mark>/`, figures and grass under `/a/<mark>/`, scripts and styles under `/js/`. A mark changes with the
  content, so these files are kept for ever. When a page was opened before a new publication and its files are gone, it reloads once; if that does not help it says so.
- **Matches.** The first three drawings of every match and the seasons to walk through. What `bun run stage` has stored goes out with
  its plan. The rest is planned in the reader's browser, in a worker, with the analysis open meanwhile (`src/match/plan.ts`, `waiting.ts`).
- **Limits.** The export stops above 15,000 files or 25 MiB for one file, when a script asks for a file that is not there, and when the source
  changed since the last build. It replaces a folder only if it wrote that folder itself (`written-by-export.txt`).
- **Try it** with Cloudflare's own server, then with the page checker:

```bash
npx --yes wrangler@4.177.0 pages dev ../deploy/site --port 8788 --ip 127.0.0.1
URL=http://127.0.0.1:8788 bun tools/check-pages.ts
```

`../deploy/README.md` says how it goes online.

## What comes from where

- **The 3D match, the board, the side panel and the analysis** are imported from
  `docs/design/night` and `assets/footballer`. They are not copied and not edited here.
  `src/match/screen.ts` gives them a beginning and an end: any fixture, another drawing,
  no GPU, leaving the page.
- **The 3D is fetched when it is first wanted.** A link to the analysis or the board (`?view=report`, `?view=2d`)
  loads no 3D files; choosing "3D match" then brings them.
- **The bodycam** (`docs/design/night/bodycam.ts`) is made when it is first asked for and
  freed when the match closes. It opens on the player picked in the panel, on the player
  chosen in the match before, or, for a reader who follows one club, on that club's man on
  the pitch who is most likely to score. The side panels close for it on a wide screen.
- **A match** is one of the model's stored matches while there is one. Otherwise
  `src/match/sample.ts` draws one from the published chances of that match, or fills in
  the score a season gives it. `bun tools/check-samples.ts` draws 40 per match and
  compares the averages with the forecast.
- **Staging** (who runs where) takes half a minute to two and a half minutes per match the first time: a match that breaks a law is
  drawn again, up to three times. `bun run stage` does it beforehand, first one drawing of every match by date, then the season that "Match by match" opens, the second and third drawing, and the other seasons until it is stopped: `--limit 10`, `--workers 4`, `--sample 1`,
  `--season 0` for the matches of one season, `--live` for the live forecast. Every line says how many laws a match still breaks, and those that break any are listed at the end. It passes over what is there, so a stopped run goes on. On battery add `--battery 20`: it
  begins no new match at 20%. Ctrl-C or `kill` ends it after the matches in hand. The answers
  are in `.cache/staged/<version>/`; the version is the content of `match.ts` and all it brings
  in (`players.ts`, `orders.ts` and `rig.ts` are not part of it), so run it again after `bun run build` with changed staging code and after a new forecast.
  Without it the server works a match out when somebody opens it, and the page says how long
  that has taken. The next 24 matches are prepared when the server starts.
- **Base and Live.** While `../data/forecast/live/latest` is a whole forecast folder with a `live.json`
  (`contracts/live.ts`) that started from the base shown here, every page has a switch at the top. Base is
  the default. The choice is kept per tab and sent with every question, and the server answers each question from
  one folder alone. In Live a chance that clearly changed carries its change since the base, in percentage points: club chances, match odds,
  awards and the bracket; the contract gives none for players, exact scores and trios. `LIVE` points the server at another folder.
  `bun run live:test` writes one with made-up numbers to `.cache/LIVE-TEST-NOT-A-FORECAST`; the pages then say
  "Test data, not a forecast", and the server shows such a folder only when `LIVE` names it.
- **Rights.** Every answer carries the headers from `rights/rights.ts`; AI crawlers get 403,
  search engines do not. The server never sends engine files, model parameters or raw data.

## Layout

- `src/ground` the world of the season pages (pitch, stands, boards, camera), one file per page
- `src/match` the match screen, its assets, the drawing of a match
- `src/gpu` renderer, frame loop, crest cut-outs
- `src/ui`, `src/lib` panels, number formats, data access
- `bun run build` writes the pages to `dist/` and the server to `.built/`, from the same moment of the source, and swaps them in when both are done. The site keeps running on the old build until then; an edit in `docs/design/night` shows only after the next build. The build stops when a class name of the season pages also exists in `ink.css`.
- `ratings.ts` averages each player's predicted ratings over the matches left, and names the man of the match with the match page's own rating code
- `app.ts` every answer and page, `server.ts` listens with it; `bundle.ts` what a browser gets, used by the build and the export
- `forecast.ts`, `match-data.ts`, `walk.ts`, `awards.ts`, `staging.ts` what the server joins
- `tools` checks, posters, screenshots

## Checks

```bash
bun run typecheck                    # also reads the shared folders; errors there are theirs
bun tools/check-samples.ts           # drawn matches against the forecast
bun tools/check-matches.ts           # every twelfth fixture without a browser: laws of the game, counts against the forecast (server running); `3417 2645349,2647515` for single ones
bun tools/posters.ts                 # retakes the still images after a visual change
```

## Dependencies

| Package | Why |
|---|---|
| `three` | WebGPU renderer with a WebGL 2 fallback, loaded after the page |
| `gsap` | Interruptible timelines for the camera and the crests |
| `hono` | The answers, here and for the export |

The rest are build tools. There is no interface framework.
