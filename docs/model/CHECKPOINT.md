# Checkpoint, 26 December 2026, 21:37 WIB

**Newest: round five is closed. Version 3.2 is published (by the coordinator, 26 December) and frozen: `goal-model-v3.2.sha256`, `frozen/engine-v3.2-source.tar.gz`. Nothing in `data/forecast/v3.2` or `engine/src` changes any more. Version 3.1 stays frozen beside it.**

- **v3.2 = v3.1 + 17 men joined across files + a man's number of shots in his scoring rate.** The goal model is the same, but one of its inputs was wrong: seven of the 17 men were missing from squad values, so 85 Premier League matches move by 0.1 to 0.5 points (table at the end of `candidates.md`). A repair, not a proven gain. What changed and why: `candidates.md` (164), `coverage.md` (names).
- **The working `engine/` is now v3.2.** With `ENGINE_BASE=v3.1` it repeats v3.1 to the last digit (`release.rs as_v31`). Live mode and anybody who wants v3.1 itself unpack
  `data/processed/frozen/engine-v3.1-source.tar.gz`, checked against `goal-model-v3.1.sha256`. **A plain `engine forecast` would write over the published `data/forecast/v3.2`: always name another folder**, such as `engine forecast 2000 data/processed/trial`.
- **Live mode starts from v3.2** (`live.md`). First run with four results: `data/forecast/live/20261226T153406Z`.
- **Ledger of v3.2**: `data/ledger/2026-12-26-engine-v3.2.json`, written 15:25:22 UTC, 491 of 509 matches count, SHA-256 `95a726188e4422633896eb1331b7b4d1ac0f86fe4d7cd8ed390aaa022ec26e83`. The program names the v3 hash list in its source, so it was run unchanged in a scratch folder where that path led to the v3.2 list.
- **Team sheets**: `bun scripts/live/sheet.ts`, see the second half of `live.md`.
- **Overfitting**: `overfitting.md` (one page), `overfitting-tables.md`. **Sources**: `coverage.md`.
- **166 candidates counted, bar 0.00030. No new one is to be added** (coordinator, 26 December).
- Settled by measurement: the leader of the goal race is not told too little (88 unseen races), the Championship's goal level stays (such gaps fade to about a fifth).
- Audit files of this round: `data/processed/audit/unseen*.txt`, `untested*.txt`, `elsewhere*.txt`. Weights of the team-sheet step: `data/processed/goal-model-v3.2-lineup.json` (holds market values: never publish).

Below is the state as it was when version 3.1 was finished.


Results on file end on 20 December 2026. Two other files also hold the match Chelsea v Aston Villa of 21 December: `fbref-2627` and
`season-2627` (`coverage.md`). Version 3 counted its assists and clean sheets by mistake. The goal model never read either file. The score of
that match was seen while repairing this; it does not count in the ledger. No result after it has been looked up.

- **Version 3.1 is the published forecast** (`data/forecast/published` points at it). Exported in full on 26 December, 1,000,000 seasons, finished
  14:05 WIB: contract passed, 85 of 85 tests passed on the exported matches, all 509 match chances, score grids and expected goals and every
  season chance equal version 3, the 508 counted ones equal the ledger. It repairs the seven findings of `independent-audit-v3.md`: season
  totals stop with the results, the Young Player award looks at minutes, missed shots fall when real ones do, penalties are struck from 11 metres,
  and headed misses are judged by the eight seasons they are learned from. **The goal model is unchanged**: all 24 files of version 2 and `goal3.rs`,
  `centre.rs` and the state file are the same, both ledgers are the same, and in the trial all 509 match chances, score grids and
  expected goals equal version 3 and the ledger to the last digit. Six of the 69 files of version 3 differ (`awards`, `craft`, `offside`, `release`,
  `roster`, `tempo`) and one is new (`stop.rs`). New list `data/processed/goal-model-v3.1.sha256` (70 files, itself `6356cc22cb29bb60e17862a0a5a35a47bcf6aa3020d1111597b79f47a63056b6`).
  The sources of version 3 are kept in `data/processed/frozen/engine-v3-source.tar.gz` (`8b3ea3c4515e1ffb50d42e83294cb9cd602bfe6854c7a4d90646ed0e28990280`);
  unpacked, they match `goal-model-v3.sha256`. Command for the full export below.

- **Version 3** was published first, on 26 December 2026, on the owner's decision: he wants it in every match and in the end result.
  **No proven gain on match forecasts**: they are level with version 2 (median move 0.4 points, largest 1.6). What happens inside a match
  is closer to real football.
- **Known gap in versions 3 and 3.1, mended in version 3.2 together with 16 men of the same kind** (found 15:10 WIB): Mohamed Belloumi of Hull is "Bachir Belloumi" in `fbref-2627`, and the name rule
  in `roster.rs` does not join them. He is told with 0 assists instead of 3 and without shots, fouls and offsides (38 shots). Match and season
  chances are not touched. Of twelve Premier League men written differently there he is the only one missed. Fix: join by club and surname when
  neither man fits anybody else, as `namesakes` in `scripts/live/prepare.ts` does. Live mode has it already.
- **Version 2** is kept and unchanged: 24 files match `data/processed/goal-model-v2.sha256`, and
  `data/ledger/2026-12-25.json` has SHA-256 `2e299c1bd2d9c45f9079f1a4072ca27f5400124ed89bd89e7c88e7b9f3c5a855`.
- **Version 3 is frozen, in the ledger and exported.** Hash list `data/processed/goal-model-v3.sha256` (69 files,
  itself `e610621c9cb46b37ec3dd76c8f768f1dfa0bc37f69bc353a123e300a7421c5e5`). Ledger `data/ledger/2026-12-26-engine-v3.json`,
  `b453d3461d2f77b67d641626d84149ef897e935f8f18b3eaf43fc135d667e0f5`, written 12:50 WIB, before the first kick-off that counts. Export
  `data/forecast/v3`, 1,000,000 seasons, finished 13:02 WIB, 9.7 minutes; its 509 match chances and all club chances equal the ledger's.
- The export passes the contract and its own checks. **Of 76 tests one fails on the final files**: headed misses from free-kick crosses are 36.8%,
  real 44.6%, and the test allows 7.7 points. Settled in version 3.1: the share is learned from eight seasons (39.9%) and was judged by two.
- Goals by position are closed: the outside yardstick was wrong, and version 2's 15.6% for defenders is
  repaired by 128. Chances of more than 2.5 goals stay as they are: 133 to 135 were rejected by their own rules. The ledger
  carries two challengers for the totals and a test fixed before any new match (`ledger.md`).
- `data/processed/trial` is the last trial, 2,000 seasons. It passes the contract and the checks inside the export.
- **Every published file follows the goal rates.** With every club's attack and the goal level moved a little (`ENGINE_NUDGE=0.05`, a switch for this
  check only), all 509 reports and coming fixtures, all 1,527 drawn matches, all 1,264 men, the 88 club heatmaps, the bracket, all six
  awards, all 12 journeys and both season tables changed. Unchanged were only things that do not depend on goals: availability, credits, the rating
  scale, the most used elevens, 7 heatmaps by position, chances to start and of a formation, and facts such as dates and
  results. Field by field: `data/processed/round-four/nudge.txt`. The same export on version 2's path fails ten checks and is refused.
- `data/processed/round-four/rates.csv`: the forecast of every judged match, 2008/09 to 2024/25 (`engine rates`).
- 135 candidates counted, bar p below 0.00037. Every one is in `candidates.md`; the state of every published number is in
  `loopholes.md`; sources and parts of football are in `coverage.md`.

## What version 3 changes against version 2

| Change | Where | Evidence |
|---|---|---|
| Shots on target before 2013/14, and this season's xG, in one unit (104) | `goal3.rs` | -0.00039 [-0.00070, -0.00008], p 0.013: a repair, not a proven gain |
| Season centred on the match forecasts (120) | `centre.rs` | -0.00021 [-0.00084, +0.00043]: closes a mismatch |
| Start chances told apart, joint eleven with a formation, places correct starts (114, 121, 129) | `world.rs`, `xi.rs` | proven, see `loopholes.md` |
| Ten counts of a match drawn together, bookings narrower, possession with them (124 to 126) | `matchstats.rs` | proven |
| Assists, bookings and red cards of a man (100 to 102) | `appear.rs`, `roster.rs` | proven against v2; red cards no better than the average |
| Headers from his own shots | `heads.rs`, `hands.rs` | proven on shots, not on goals |
| Shot value is the chance the goal was drawn with; counter attacks among misses | `worth.rs`, `release.rs` | closes a mismatch |
| This season's xG by position (128) | `roster.rs` | cannot be scored |
| Booking clock, helpers, shown seasons and their starters, keepers' assists, cards above fouls, own goals | `release.rs`, `hands.rs` | repairs of drawn matches |

Nothing here beats version 2 on match forecasts with proof.

## To go on

    cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics
    shasum -a 256 -c data/processed/goal-model-v2.sha256 --quiet
    cd engine && cargo build --release
    ENGINE_THREADS=8 nice ./target/release/engine forecast 2000 data/processed/trial   # about four minutes; ends with an error when the files disagree
    TIMELINES=../data/processed/trial/timelines.json RAYON_NUM_THREADS=5 cargo test --release -- --test-threads=1
    cd .. && bun contracts/check.ts data/processed/trial
    python3 -I data/processed/audit/faults.py processed/trial

A release goes to a folder beside its target, `engine forecast 1000000 data/forecast/<name>.partial`, and is renamed only after the contract
check. Files outside the hash list that may change: `main.rs`, `agree.rs` (checks, wording of the credits) and `ledger.rs`.

**Full export of version 3.1** (about ten minutes, some 15% of the battery; nothing else heavy beside it):

    cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics/engine && cargo build --release
    ENGINE_THREADS=8 caffeinate -i nice ./target/release/engine forecast 1000000 data/forecast/v3.1.partial && cd .. && \
      bun contracts/check.ts data/forecast/v3.1.partial && mv data/forecast/v3.1.partial data/forecast/v3.1
    cd engine && RAYON_NUM_THREADS=5 cargo test --release -- --test-threads=1   # reads data/forecast/v3.1

Threads: tests do not read `ENGINE_THREADS` and take every core unless `RAYON_NUM_THREADS=5` and `--test-threads=1` are set. One heavy job at a time.

**Live mode** (rules, sizes, replay: `live.md`; design: `docs/superpowers/specs/2026-12-26-live-mode-design.md`). By hand, after a round; nothing is scheduled:

    cd /Users/brianeedsleep/Documents/PLPredictiveAnalytics && bun scripts/live/run.ts      # 7 to 13 minutes, about 5 more when the squad articles are read
    bun scripts/live/run.ts --log-only                                                 # only the log, about 2 minutes, before a round begins
    bun test scripts/live

It can be run again at any time and does nothing without new results. Still open there: no real team sheet has gone through the team-sheet step yet.

**The ledger file exists, so later results may now be downloaded.** They never choose anything in versions 2 and 3. The outside scripts in `audit/agreement` belong to the coordinator.

## Take-ons and styles (extra, beside the forecast)

`python3 -I scripts/data/takeons-events.py`, `bun scripts/data/takeons-study.ts`, `bun scripts/data/styles.ts`, `bun scripts/data/takeons.ts`, in that order, under a minute in all; `bun test scripts/data/takeons.test.ts`. They read `data/forecast/published`, so after a new version the last two and the test must be run again. Results and open points are at the end of `loopholes.md`.
