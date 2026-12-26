# Live mode: design for the next stage

Status: in work since 2026-12-26, 13:08 WIB. The base is version 3 (`data/forecast/v3`,
hash list `goal-model-v3.sha256`, ledger `2026-12-26-engine-v3.json`). Decided by default, the
owner may change it: once a night or after a round, started by hand (no schedule is installed),
no paid feed.

## Intent

The base forecast is fixed when it is published. Live mode is a second, separate
forecast that starts from the base, learns from every new match and recalibrates
its probabilities. A reader can always see both and how far they are apart.

## Rules that do not bend

1. **The base is never touched.** Live mode reads `data/forecast/v3` and writes only
   to `data/forecast/live/`. The frozen goal model keeps its logged hash.
2. **Predict first, learn second.** Every match is forecast and logged before its
   result is read. No live number is ever scored on a match it has already seen.
3. **A match can only move so much.** Each update has a limit, learned from past
   seasons, so one 6-0 cannot rewrite a season.
4. **Worse means less weight.** Live and base are blended. The weight of live grows
   only while its logged forecasts beat the base, and falls back to the base if not.
5. **No claim before proof.** The page says "not proven better than the base" until
   the logged forecasts show it with 95% confidence.
6. Real sources only. No Fantasy data, no odds as input, no invented numbers.

## What one new match changes

| Layer | Updated | How |
|---|---|---|
| Club strength | attack and defence of both clubs, and through them every opponent | one step of the model's own time filter, with its uncertainty |
| Players | goals, assists, shots, cards, minutes, set pieces, headers | counts added to each player's prior; few minutes means a small change |
| Availability | bans from cards, players who left or joined | rules, then the starting eleven again |
| Calibration | a handful of numbers: home edge, goal level, sharpness of 1X2 | slow online update, pulled back towards the base |
| Season | table, promotion, relegation, awards, bracket | 200,000 new simulations from the new table |

The learned weights of the model are not retrained here. Retraining makes a new
version with a new locked exam.

## Two speeds

- **After the match (first).** The present source publishes results within a day or so (its archive was renewed six times between 11 and 26 December), so
  the live forecast moves once a night. Free and possible now.
- **During the match (later).** The engine already has a minute-by-minute model that
  reacts to score, time and red cards. It needs a live feed with permission to use.
  No free one has been found yet, so this waits for a source or for scores typed in by hand.

## Flow

1. A Bun job, started by hand after a round (`bun scripts/live/run.ts`; no schedule without the owner's yes), fetches new results.
2. A match counts when it is marked finished and its numbers pass the existing
   checks (`verify-sources.ts`). Anything odd is held back and listed.
3. The engine scores the forecasts it logged for that match, then updates, then
   simulates, then writes a new folder and switches `live/latest` in one step.
4. The server already rereads files that change. Nothing restarts.
5. When a source is down, the last forecast stays up with its age beside it.

## In the web

- A switch at the top: **Base** or **Live**. Base is the default. The two are never
  mixed on one screen without a label.
- In Live, every chance shows its difference from the base, and one line says when it
  last learned, from how many matches, and whether it is proven better.
- A page with the track record: both forecasts, match by match, against what happened.

## Proof before release

- Replay August to December 2026 in order, one match day at a time, and compare live
  with base on exact score, 1X2, final points and calibration. These matches were
  seen while building v2, so the replay finds faults; it does not prove anything.
- Proof comes from matches played after the start date, logged with a hash before kick-off.

## Decisions for the owner

1. Is once a night enough to start with? (Recommended: yes.)
2. For updates during a match: pay for a licensed feed, or type in scores by hand?
