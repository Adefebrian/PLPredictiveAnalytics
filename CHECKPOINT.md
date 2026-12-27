# Where the project stands: 2026-12-26, 19:29 WIB

Both pages run on forecast v3.1 (`data/forecast/published` points to `v3.1`). The v2, v3 and v3.1 goal models are frozen, both ledgers are written. The newest notes are at the end of this file. Nothing has been committed or pushed.

The hash of the v3 ledger is public since 26 December, before the first counted match: https://gist.github.com/Adefebrian/2a4e2ccdd984313c95b138238362c19f (do not edit or delete).

Part notes: engine `docs/model/CHECKPOINT.md`, season app `prototype/CHECKPOINT.md`, audits `docs/model/independent-audit.md` (v2) and `docs/model/independent-audit-v3.md`, live mode design `docs/superpowers/specs/2026-12-26-live-mode-design.md`.

## Open the pages

```sh
cd docs/design/night && bun serve.ts                 # match page, http://localhost:3418
cd prototype && bun --watch run .built/server.js     # season app, http://localhost:3417
```

Rebuild: `bun docs/design/night/build.ts` for the match page, `bun run build` in `prototype/` for the season app. Checks: `bun contracts/check.ts data/forecast/v3`, and `scripts/checks/` (below).

## In work

1. **Season app** (3417): pages `/tables`, `/fixtures` and the Base/Live switch are built; it is being rebuilt on the movement of 16:12 and stores the nearest matches.
2. **Live mode**: the first real folder exists (`data/forecast/live/latest`, one match learned). After a round, by hand: `bun scripts/live/run.ts`; before a round, `--log-only`. No schedule is installed.
3. **Next model version**: join the names Belloumi (roster) and Bachir Belloumi (FBref) in `roster.rs`; in v3.1 he has no assists or shots.

## Not solved, and said so

- v3 is not proven better than v2 on match forecasts. The ledger decides, on matches after 20 December.
- Over 2.5 goals in the Championship is still too extreme; the leading scorer is given 0.583 where 0.738 came true; closing odds are still better than the model.
- `ui_audit` has never passed on the match page: compact 32 px controls on desktop (kept, a small HUD was asked for) and side panels of different height.

## Match movement, measured on the final code of 13:40

| | real match | before | now |
|---|---|---|---|
| boot at the ball on the first touch (within 6 cm) | | 48% | 93 to 100% |
| boot at the ball on a touch while running | | 43% | 70 to 90% |
| boot at the ball on a pass | | 68% | 93 to 97% |
| speed of a pass of 8 to 14 m, m/s | 9.7 | 6.9 | 9.5 |
| median speed of a pass, m/s | 9.46 | 7.50 | 9.52 |
| speed of the man as the ball arrives, m/s | 2.6 | 0.4 to 1.2 | 2.3 |
| speed with the ball, m/s | 2.90 | 2.16 | 2.49 |
| passes forward | 48% | 70% | 58 to 66% |
| high passes in open play | about 6% | 15% | 7 to 11% |
| opponent within 1 m of the pass line | 3.1% | 15.7% | 9.6 to 11.2% |
| ball at rest while watching | 6.8% | 14.4% | 20.8% |
| frames with the ball faster than any kick (over 37 m/s) | 0 | 2 to 11 a match | 0 in 3 matches |
| keeper's hand from the ball at a save | | | at most 7 cm, 18 saves in 4 matches |

"Before" is the version of this morning; the shares of touches come from one match before and three after. The real column is one half of one match (Bassek et al. 2025, CC BY 4.0), except high passes. Passed with the final code: no breach of the laws in 3 matches, right family of formation in every window read, 60 frames a second at 1440 x 900 on the real GPU (720 frames, slowest 18 ms).

Still off: the tackler's boot is about 40 cm from the ball in one of two loose touches; the ball grazes the carrier's own leg about six times a minute (at most 14 cm deep); the ball rests longer than in a real match, because fouls, corners and goal kicks follow each other quickly.

How it works: `flight.ts` (ball), `match.ts` (who is where, `taps` = every touch), `orders.ts` (what a body is told to do), `rig.ts` (the body; the boot is brought to the ball's skin from where the body will be at the contact).

## Checks kept in `scripts/checks/`

`align.ts` (is a foot there when the ball changes speed), `through.ts` (ball through a body), `passes.ts`, `taking.ts`, `play.ts` (passing as a whole), `toofast.ts` and `jumps.ts` (impossible speeds), `gloves.ts` (keepers), `loose.ts`, `rest.ts`, `snap.ts`, `realpass.ts` (the real match), `subs.ts`, `wrong.ts` (laws), `onball.ts`, `cuts.ts`, `highs.ts`, `lanes.ts`, `moves.ts`, `body.ts`, `skate.ts`, `fall.ts`, `recog.ts` (formation), `kick.ts`, `keep.ts`, `walls.ts`, `replay.ts`, `fps.ts`, `uiaudit.ts`. Strips of pictures: `bun prototype/tools/touches.ts <out.jpg> carry|once|shot|high <rows> <from s>`.

## Set aside by the owner
- 2026-12-26: a projection of the 2027/28 season (title, top four, relegation of the Premier League, clubs only, carried on from each simulated season, tested on past seasons first). Later, not now.

## 2026-12-26 14:41 WIB: duels on the pitch, v3.1 published

- `data/forecast/published` points at **v3.1** (contract PASS, 70 of 70 hashes, all 509 match chances equal to v3, both ledger files unchanged).
- The tackles and interceptions of the forecast are played out on the pitch: `worksOf` in `docs/design/night/ready.ts`, 7th argument `works` of `stageMatch`. The panel count rises when a duel is seen (`scripts/checks/counts.ts`).
- Opponents press, put a leg out and stand ready (`ready` in `orders.ts` and the rig). Attack pace follows the real match (`scripts/checks/tempo.ts`, `react.ts`).
- No pass longer than 49 m; shots are timed from where they are struck (`patience.aside["<scene>:shot"]`).
- `scripts/checks/sweep.ts <id>` gives one line per match. 12 matches, 8 never used for tuning: 0 laws broken.
- Known gaps: a few duels a match find no place (29 of 34 in Newcastle v Man City, counted in the minutes the film skips); passes still go forward more often than in the real half (64% against 48%); first-touch shots can be struck up to 7 m from the drawn spot.
- Running: prototype agent wires this into 3417 and stores matches again; engine agent does the first live run (own folder, by hand, no schedule).


### 2026-12-26 15:10 WIB: Manchester United, asked by Brian
Relegation 12.9% (v3.1). Checked on the walk-forward dump (audit/results/dumps/base.csv, 2,266 club seasons): 46 clubs 8+ points under forecast after 16 matches and still rated 1.3+ a match then took +0.030 [-0.045, +0.105] a match against forecast, so no bias shown. United are 14.7 under; only four clubs were 13+ under (Dortmund 2014, Monaco 2018, Chelsea 2015, Stuttgart 2010): -0.35, -0.57, -0.23, +0.25 a match. Too few to fit anything on. Not a candidate, only a limit to say out loud.

## 2026-12-26 16:15 WIB: decisions from where men really stand, traits of each player

- **How it works.** The match is walked once, then every pass is chosen again from where everybody really stood, up to six rounds, and the best way per scene is kept (`stageMatch`, `doubts`, `snapsOf`). What a good pass, run and support step is was learned from real tracking (`brain.ts`, `choose.ts`, `data/runs.json`, `data/choices.json`). Each man's own statistics tilt it: how often he is looked for, runs beyond the line, stays wide, carries, tackles (`data/traits.json`, last argument `traits` of `stageMatch`). `patience` is now `{wait, beds, ways, lift, aside, made}`.
- **Twelve matches** (`sweep.ts`): 0 laws broken, fastest man 9.2 to 9.4 m/s, longest pass 44 to 49 m. The page's replay equals the plan exactly.

| decide.ts, on two matches | real | before | now |
|---|---|---|---|
| plays the pass a real player would (log likelihood) | -1.52 | -1.91 / -1.70 | -1.51 / -1.51 |
| finds the best man | 52% | 31 / 37% | 44 / 47% |
| one of the best three | 78% | 67 / 76% | 78 / 78% |
| men running forward for the ball | 0.90 | 1.63 / 1.94 | 0.96 / 1.19 |

  Two more matches are weaker: -1.80 / -1.67, best man 36 / 43%, best three 67 / 70%. The film chooses with the same weights the check judges by, so this shows that it follows real choices, not that it is a real match.
- **Statistics seen on the pitch** (`likeness.ts pool`, 325 men, 12 matches): upper half against lower half in the same position: 18% more on the ball, 16% longer carries, 76% more runs, 11% wider, 13% nearer the ball. One match is a small sample, so the correlations are 0.11 to 0.35.
- **Faults closed today:** a tackle played in two scenes (men ended with one too many); a keeper late in fast attacks (hand up to 139 cm from the ball, now at most 12 cm in 76 saves, `gloves.ts`); the last save of a half was never held; a dead ball struck while the taker was up to 6.2 m away (`contact.ts`: 2 of 7,161 moments left, at most 1.4 m); cards named the wrong club.
- **Chances** are written one way on the match page: one decimal, `<0.1%`, never `1 in N` in a column; the exact figure on hover, focus or tap (`text.ts`).
- **Still weaker than real:** too few defenders behind the ball in the last third (26 to 37% against 51%), and the ball stays longer in the middle third.

## 2026-12-26 19:29 WIB: keepers, reflexes, solid bodies

- **Keepers** (`assets/footballer/keeper.ts`, shares of each kind of save in `data/processed/saves.json`, from 2,265 real saves): catch high or at the chest, scoop, go down on it, dive with one or two hands, block with the legs. `gloves.ts` and `keep.ts` are retired.
- **Reflexes:** anybody near a ball he did not expect flinches, leaps, lets it run or puts a leg out, 0.17 s after it is struck (`M.brushes`, `reflex.ts` against real tracking).
- **Bodies are solid:** men look ahead and give way, and `solid` in `match.ts` parts whoever still shares the same grass (`apart.ts`). An opponent who is dribbled past keeps 0.8 m.
- **Two new laws in `laws.ts`:** nobody strikes a ball he has not reached ("not at the ball yet", also first time), and a foul needs contact (1.15 m or less).
- **Crosses:** the target man of a free kick starts 3.1 m behind the line and goes 1.02 s before the kick. A long ball hangs up to 55% longer when the runner has far to go. That time travels in `patience.wait` under negative keys.
- **Recordings** are squared once when read, so mixing two of them never twists the hips. The overhead kick's run-up plays at 0.61 of its recorded pace, because the recording falls faster than gravity.

| Twelve matches, final code | Before | Now |
|---|---|---|
| laws broken | 8 | 2 (2645359 a ball met 2.8 m late, 2647617 a foul 0.1 m too far) |
| two men on the same spot | 2,571 moments | 8 |
| man too far from the ball he plays | 0 | 0 of 7,097 |
| dribbles that really go past the man | 86 of 116 | 97 of 126 |
| sharpest change of a falling joint | 10,592 m/s2 | 1,503 m/s2 |
| sudden snaps in 40 man-minutes, three stretches | 50 in the first | 30, 19, 19; none in an arm, the head or the trunk |
| frames over 25 ms on the match page, 1x and 3x | | 0 of 718 each, p99 16.8 ms |

- **Still weaker than real:** keepers hold 64% of what they save (real 52%); one leg save leaves 4.7 cm between boot and ball; about one dribble in four does not show the man being beaten; StatsBomb asks for its logo beside its data and the page only names it.
- **Running at 19:29:** the prototype agent brings port 3417 up to this engine (stored matches, page checks, frame times, `ui_audit`). The engine agent works on a forecast after the team sheet, the overfitting proof (`docs/model/overfitting.md`), a full list of sources (`docs/model/coverage.md`) and the goal race, Championship goals and Belloumi gaps. Nothing of it is published without a report first.

## 2026-12-26 21:40 WIB: laws clean on unseen matches, keepers hold as often as real ones

Engine final (match.ts, laws.ts, orders.ts, assets/footballer/keeper.ts, bearing.json), live on 3418. 3417 is being rebuilt by the prototype agent.

| Check | 19:29 | Now | Real |
|---|---|---|---|
| Matches without a breach of the laws | 10 of 12 | 31 of 32, 16 of them drawn at random and never tuned on (first draw 6 of 8, second 7 of 8, both causes then fixed) | |
| Keepers hold what they save | 64% | 46% of 112 | 48% of 2,258 |
| Boot from the ball in a leg save | 4.7 cm, 11.3 cm at worst | 0 cm; every possible one within 4.2 cm | |
| Sharpest change of a keeper's joint | 2,378 m/s2 (an elbow jumped 36 cm) | 1,290 | |
| Dribbles shown as coming off | 97 of 126 | 92 of 122 | |

- **Causes, not patches:** a runner counted only the way up the pitch and not across it; the correction round stopped learning once the runs were fixed; the pass that moves men off the ball's path also pushed the two men of a foul apart; the keeper closed his hands on the ball just before the save itself began.
- **The test helper reused old plans** when only keeper.ts had changed; its key now counts that file. body.ts no longer counts falls (fall.ts does).
- **Left:** 2645397 minute 20, one man 0.3 m too near at a free kick. A first-time shot now and then reaches 39 m/s for a frame or four. In 2645474 the boot of the overhead kick moves at 32.8 m/s.
- **ui_audit on 3418, profile app: INCOMPLETE** (software graphics too slow for the time limit); findings: the 32 px controls, and the two side panels of unequal height.
- **Model:** the engine agent closes candidate 152 (team sheet), the known faults, overfitting.md, coverage.md and exports data/forecast/v3.2. Nothing is published before it has been checked. No new candidates after 166.

## 2026-12-26 22:20 WIB: v3.2 published locally, last 3D breach closed, release still to be built

- **Forecast.** `data/forecast/published` -> `v3.2` (1,000,000 seasons, results to 20 December). Way back: point the link to `v3.1` and put `takeons.json` and `traits.json` back by running `bun scripts/data/takeons.ts` and `bun scripts/data/traits.ts`; both must be made again for every base.
- **What v3.2 changes.** The number of a man's shots helps to name the scorer (164, Premier League only) and 16 men got their market value back (`docs/model/names-joined.md`). The second one moves 85 Premier League matches by more than 0.1 points, at most 0.5. It is a repair; no gain is claimed. Championship match chances are the same.
- **Overfitting.** `docs/model/overfitting.md`: nine leagues nobody had read, 26,364 matches. The whole holds; the two memories keep a fifth of their gain there; away wins are told 0.8 points too often. The goal race is closed: 0.544 told, 0.545 happened on 88 unseen races.
- **Checks to run on any new base:** `bun contracts/check.ts <folder>` and `python3 -I scripts/checks/coherence.py <folder>`.
- **3D.** The earlier "31 of 32 clean" was too kind: 2 of 24 other matches broke a law. `stageMatch` now draws such a match again, up to three times, and keeps the cleanest. 16 of 16 fresh matches on v3.1 and 12 of 12 on v3.2 are clean; a kept plan replays to 0.0000 m (`scripts/checks/again.ts <id>`).
- **Running.** Plans of all 509 matches (drawing 0 first, then 1 and 2), the static export `prototype/tools/export.ts`, the credits page, live mode on the v3.2 base, a ledger for v3.2.
- **Release.** Brian deploys to Cloudflare Pages, pl.adefebrian.com: `deploy/README.md`. Nothing is uploaded yet.

## 2026-12-26 22:50 WIB: paused by Brian, go on tomorrow

**Done.** v3.2 published locally, frozen, folder read-only, ledger `2026-12-26-engine-v3.2.json` (SHA-256 `95a726188e4422633896eb1331b7b4d1ac0f86fe4d7cd8ed390aaa022ec26e83`, 491 of 509 count). Live mode on the v3.2 base, 4 new results. Credits page. Model search closed.

**First thing tomorrow: two stored matches still break a law, 2 of 141.** Drawing such a match again up to three times did not cure them (each took over 300 s):
- 2647525 Wolves v Swansea, 90': foul without contact, 0.77 m too far, Josh Tymon.
- 2645392 Man United v Newcastle, 43': not at the ball yet, 0.27 m, Lewis Hall.

Find the cause of each (`scripts/checks/sweep.ts <id>`, `docs/design/night/laws.ts` lines 19 and 24, the last-word loop in `stageMatch`), work in a copy. **Any change to `docs/design/night/match.ts` voids all 141 stored plans**, so mend this before the run goes on. If the change can be kept so that a clean match stays the same to the last digit, prove it and carry the stored plans over instead of planning them again.

**Then, in order**
1. Go on with the run: `cd prototype && bun run stage --workers 4` (drawing 0 of 509 first, about 50 s a match with four workers, then the season the home page opens, then drawings 1 and 2). Read the list of unclean matches at the end of `prototype/.cache/staged/launch.log`; an unclean line says "1 law broken", not "0 laws broken".
2. Static export to `deploy/site`, `bun deploy/scan.ts deploy/site`, Cloudflare's local server, `bun deploy/check.ts http://127.0.0.1:8788`, pages at 1440 and 390, frame time, `ui_audit`.
3. Steps for Brian, who deploys: `deploy/README.md`.
4. Live run after the Boxing Day round is complete: `bun scripts/live/run.ts`.
5. Ask Brian: put the v3.2 ledger hash in a public gist as well? The one there holds v3.
6. About 680 MB of trial forecasts in `data/processed/trial*`: check that no note needs them, then clear them.

## 2026-12-27 01:10, after the pause
- **The two open breaches are closed at their cause.** A man far away paced his run to arrive on the dot, so more waiting time only made him run slower. One who is shown to come late now gets seconds in hand (`HURRY` in `docs/design/night/match.ts`, only where a law is still broken). 12 of 12 freshly drawn matches clean, 8 of 8 clean matches planned from scratch gave the same plan to the last digit (`same.ts`, in the scratch copy).
- Because of that proof, 137 clean stored plans were carried to the new code: `prototype/tools/carry.ts <old version> --write`. `scripts/checks/carried.ts` plays stored plans again and counts broken laws: 6 of 6 clean. Code of now: `17n3hadxgqutm`.
- The hundred boxes in the analysis now agree with the three chances above them (`scripts/checks/hundred.ts`: 509 matches, never a whole match apart; before, 55.0% could stand over 54 boxes).
- `tools/check-pages.ts` on v3.2: 50 pages at 1440 and 390 px, nothing wrong.
- `ui_audit` of the analysis at 320 px: from 57 to 84 and 68. What is left appears only with forced wide letter spacing: chart labels up to 4 px outside their box.
- Match files are not packed with gzip: Cloudflare packs on the way, and `deploy/scan.ts` must be able to read them.
- Storing goes on: `cd prototype && bun run stage --workers 4`, log `.cache/staged/launch.log`.

## 2026-12-27 01:45, predictions that update themselves

- **Decision (Brian): the engine runs by itself on GitHub, private repository.** Base stays locked; Live is what changes. Per finished match, not per goal.
- **Chain.** `.github/workflows/live.yml` looks at 18:10, 23:20 and 06:40 UTC (`scripts/live/cloud.ts due`, against `deploy/calendar.json`), and only when a match has been played: `cloud.ts pull` (engine data and state from the closed R2 store `pl-adefebrian-engine`), `scripts/live/run.ts`, movements of the next 22 matches for at most ten minutes, `prototype/tools/live-pack.ts`, `cloud.ts push` (pack, state, and last the switch `live/now.json` in `pl-adefebrian-live`). A run that breaks off leaves the last forecast standing.
- **Site.** Cloudflare Workers with static files, not Pages: `deploy/wrangler.jsonc`, the Hono worker `prototype/edge/worker.ts` only for `/live/*`. The export holds the base alone. An open page notices a new pack by itself (`src/lib/live.ts`, `watch`).
- **Raw data stays out of git.** It lies in the closed store as three packed files, their hashes in `deploy/engine-data.json`.
- **Checks:** `deploy/check.ts <address>`, `prototype/tools/check-live.ts` (moves the switch under an open page; this machine only).
- **Data accident and repair, 01:23.** A rehearsal in a copy of the project followed links and wrote new downloads over `data/raw/nightly`, `season-2627`, `fbref-2627` and `wikipedia-2627`. The three Kaggle archives were fetched again in the versions of the base and match the hashes in `data/raw/manifest.json`; the 44 Wikipedia articles were taken in the revision of 25 December. Not all are byte for byte proven: of the 20 Premier League files 19 have the recorded size and Arsenal's is 8 bytes off; the Championship ones carry a longer navigation box, about 1,650 bytes each. The squads made from them are the same size and count as recorded. Proof: the frozen engine on the repaired data repeats all 509 chances of v3.2 (furthest 0.000005). Published forecasts, ledgers and frozen files were never touched.
- **Against a repeat:** `data/processed/base-data-v3.2.sha256` seals the 99 files; `run.ts` stops when one differs, copies real files and not links, and refuses a shadow folder that leads back here. `--seal-data` writes the list for a new base. Rehearsals use real copies, never links.
- **The laptop and the store must not both learn.** After the first automatic run: `bun scripts/live/cloud.ts pull --state-only` before running live mode here.

## 2026-12-27 02:10, rehearsed and ready to publish

- **All 509 matches are stored** (drawing 0, code `17n3hadxgqutm`): 508 break no law. One does by the letter: 2645533 Man City v Brentford, 73', Rúben Dias heads a free kick about 10 m further from goal than planned. He is at the ball (20 cm), so nothing looks wrong; mending it would void every stored plan.
- **The whole automatic run was rehearsed** in a fresh clone with folders instead of Cloudflare: 18 results of 26 December read and learned, none held back, 200,000 seasons in 8.4 minutes with five threads, movements of 22 matches (0 laws broken), pack of 57 MB read back, sent, switched. 15 minutes in all. Two threads: 1,475 s of processor time, 3.8 GB.
- **Live** is `20261226T185046Z`, learned from 18, weight 0.043, not proven better than the base.
- **Release folder:** 9,375 files, 397 MiB, `deploy/check.ts` all hold on Cloudflare's local server, all 25 kinds of page at 1440 and 390 px without a fault, 60 fps at 1x and 3x (718 frames, none late, 1440x900).
- **Not tried yet:** the run on a real GitHub machine (whether every source answers there, how long it takes), and the real Cloudflare.
- **Left for Brian:** the steps under "Once" in `deploy/README.md`. The schedule is switched off in the repository until the key is in.

## 2026-12-27 03:55, published at https://pl.adefebrian.com

- **Public:** Worker `pl-adefebrian` (version `80a6a8ee`), 9,354 files, custom domain connected. `deploy/check.ts` holds on the public address except the AI crawler switch, which only the dashboard has. For the first minute some addresses answered 500 "Script not found" while the new Worker spread; after that 150 of 150 requests were good.
- **Stores:** `pl-adefebrian-live` holds the pack `20261226T185046Z-b642db51ed` (18 results); `pl-adefebrian-engine` holds the engine's data for v3.2 and the state. Neither is open to the internet.
- **Tables:** `/tables?table=now` shows the real standings, `/tables` the forecast for the end of the season with a "Place now" column; both name the matches whose result is not in yet. Owner was confused by one page before.
- **Pull test:** a fresh clone took data, base and state back from the closed store and got the identical forecast.
- **Labels:** every match says "Real result", "Forecast" or "Simulated" (`prototype/src/ui/parts.ts`).
- **Cloudflare's own visitor counter** is added to the page by the zone and refused by our content policy: one line in the console, nothing else. Allowing it is a choice for the owner.
- **Left for Brian:** key for GitHub (R2 edit only), then switch the schedule on; AI crawler switch. Until then new results come in only by a run on the laptop.
- `.claudflare` in the project folder is the owner's key file: ignored by git, not needed by any script (wrangler is signed in).

## 2026-12-27 05:00, every match opens in 3D and 2D at once

- Fault: the site opens with the latest forecast, and only 22 of its 491 matches had their movement stored. The others showed a grey 3D button and an empty 2D board until the visitor's device had worked it out (30 to 80 s).
- Fix: `prototype/carry.ts`. Matches that were played out once stay in `data/forecast/live/pool/<match>.json` and are shown for as long as they still fit the newest forecast (score let through with new chance over old chance; same squad and positions; nobody more than 20 points less likely to play). Travels to GitHub inside the state of live mode, so it holds after every update.
- `bun .built/stage.js --pool` puts what the base has staged into the pool (once per base). `--live --minutes 10` stages what no longer fits; matches with nothing left to show come first and are not bound by the minutes.
- Public check: 491 of 491 carry their movement, four picked at random opened in 3 to 7 s. Pack `20261226T185046Z-fbe3a32a76`.
- Trial on GitHub (branch deleted again): the Linux build has the same code mark `17n3hadxgqutm`, the engine builds there in 2 min 53 s. Its maths differ in the last digit, which is why the pool goes by match and not by content.
- Still worked out on the visitor's device: "Simulate again" (drawing 1 has 3 of 491, drawing 2 none) and most matches inside a simulated season. To prepare drawing 1: `bun .built/stage.js --sample 1 --workers 6` (about an hour), then `--pool`, live-pack, `cloud.ts push`.
- The end of a simulated season now says who wins it beside the title chances of the forecast ("Man City win this one. Title chances in the forecast: Arsenal 65.1%, Man City 20.8%."), because one simulated season and the tables looked like a contradiction.
- ui_audit of /season/end ran out of time (INCOMPLETE). Left to fix there: on phones the link in the last note can hide under the control bar when reached by keyboard.
- 27 Dec: the 3D picture went from 2880 to 1440 pixels wide within 11 s, local and public alike, whenever the browser itself draws 30 pictures a second (low battery). `prototype/src/gpu/sharp.ts` now tries fewer pixels for under a second and takes them back when they do not help. Public version c5b0144e. Not measured again with a charged battery.
- 27 Dec 05:25: `/season/end` without a season in its address is the forecast's own final table (order, points, chances and range as under `/tables`); `?season=N` shows how example N ends. `tools/check-pages.ts` compares the two pages ("end"). ONLY takes one word; a list with | works only after "!". Public version 0e70a6db.
- 27 Dec 05:19: live learned Hull 1-1 Liverpool (19 results). Newcastle v Man City was not in the source yet (its results were as of 21:14 UTC).

### Every forecast match opens at once, 27 December
- **What was wrong:** the example seasons of the latest forecast drew scores of their own (`prototype/standin.ts`), so almost none of their matches was one whose movement was stored. The page then worked it out on the visitor's device for 30 to 80 seconds.
- **Now:** an example season is put together from the matches that are ready to watch (`ready()` in `prototype/forecast.ts`): score, minutes, scorers and movement are those of the match's own page. `walk.matches[].d` names the drawing. The page loads that drawing; there are no files of their own for matches of a season any more. The locked forecast works the same way, from its first drawing.
- **How many seasons:** with one drawing of each match there is one season and no button "New simulation"; from two on there are six. The first ones share no match, later ones mix the drawings. "Simulate again" is offered only for a match with a second drawing that is ready.
- **Schedule on GitHub, three faults found by running it:** several first calls of `npx wrangler` at once left it broken (one installs, the rest wait); the Mac's file notes hid the real message of tar (packed without them now); GNU tar closed the read-only folders of v3.2 before they were full (`--delay-directory-restore`).
- **A pull keeps what the laptop has played out** (`cloud.ts pull` merges the pool). Always `bun scripts/live/cloud.ts pull --state-only` before a live run or a push from the laptop, because the schedule may have been there first.
- **State on 27 December, 11:30 WIB:** run 52020282507 on GitHub went from the results to the public site in 42 minutes, so the schedule is proven end to end. The second drawing of all 489 matches is stored; six example seasons, 2,934 of 2,934 matches in them ready on the public site; "Simulate again" for 481 of 489. In 7 matches of the second drawing somebody still breaks a law; such a drawing is shown only while the match has no other.
