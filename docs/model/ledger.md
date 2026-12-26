# Forward ledger

The released chances of every match still unplayed in the data, written before those matches
are played and never overwritten. A later reader can check the hash, then judge the model on
the results with no possible leak.

| File | Written (UTC) | Model | Data through | Matches | Counting | SHA-256 |
|---|---|---|---|---|---|---|
| `data/ledger/2026-12-25.json` | 2026-12-25T20:06:34Z | engine-v2 | 2026-12-20 | 509 | 508 | `2e299c1bd2d9c45f9079f1a4072ca27f5400124ed89bd89e7c88e7b9f3c5a855` |
| `data/ledger/2026-12-26-engine-v3.json` | 2026-12-26T05:50:56Z | engine-v3, published since 26 December on the owner's decision, no proven gain on match forecasts | 2026-12-20 | 509 | 508 | `b453d3461d2f77b67d641626d84149ef897e935f8f18b3eaf43fc135d667e0f5` |

- **Counting** means the match kicked off after the file was written. The data ends some days
  earlier, so matches played in between are in the file but marked `counts: false`.
- Check with `shasum -a 256 data/ledger/<file>`.
- To judge later: exact-score log loss from `grid`, 1X2 log loss from `p`, against v0 and
  against closing odds, on matches with `counts: true` only.
- The hash proves the file did not change after it was noted here. It does not prove when it
  was written; for that, publish the hash somewhere with a public date.

## The two challengers beside version 3

Written 12:03 WIB on 26 December 2026, before the first match after 20 December was looked at. From version 3 on, the ledger holds
two more forecasts of every match, used in no published file:

- **level**: version 3 with the goal level of the division (candidate 103), as it stood after the last match on file;
- **level_and_pull**: the same with the pull of the totals towards the division's average (candidates 134 and 135).

Neither was proven on past seasons (`totals.md`). Their numbers are fixed in `data/processed/goal-model-v3-state.json`, which is in
the hash list, and repeated in the ledger file. They do not learn from later matches.

**The test, fixed now.** Counted matches of both divisions together, in order of kick-off.

- Looks after 200 and 400 matches and after the last one of the season: three looks, two challengers.
- A challenger replaces the totals only when, at one look, its log loss of over 2.5 goals **and** its exact-score loss are both lower, each
  with a two-sided p below **0.01/6 = 0.00167**. That is 0.01 spread evenly over the six chances to pass. It is stricter than needed,
  because the looks share matches, and it needs no other assumption.
- And the 95% upper end of its win-draw-loss change is at most +0.002.
- Errors go by division and calendar week. If both pass at the same look, the one with the lower exact-score loss is taken.
- Command: `engine ledger-test data/ledger/<file>`. It judges only the looks that have been reached.

## Notes after the independent audit (26 December 2026, 13:32 WIB, before the first counted kick-off)

The ledger files and the rule above are unchanged. These are limits of the test that a reader should know.

- **The test can almost never pass.** A challenger that is exactly right passes it in 0.3 to 0.4% of seasons (`totals.md`, `audit/v3/p_pow.py`).
  No passing challenger is the expected outcome whatever is true, and it does not support version 3.
- **The judge is not frozen.** The test is worked out by `engine/src/ledger.rs`, which is not in the hash list. The rule in words is part of the
  hashed ledger file; if the code and the words ever differ, the words count.
- **A postponed match can change a look.** "After 200 matches" means the first 200, in order of kick-off, that have a result on the day the command
  is run. When a postponed match is played later it can enter that set, so running the command again can be a second look at other matches. The rule
  inside the hashed file stays. What can be done outside it: run each look once, as soon as it is reached, and write down here the date, the output
  and the matches it used; that first run is the one that counts. The last look needs a result for all 508, so one match that is never played
  means it never comes.
- **No rule says when version 3 beats version 2.** Both ledgers cover the same 508 matches, so the two can be compared, but no size, look or
  level was fixed before. Any such comparison is a description with an interval, not a decision.

| Look | Date run | Matches used | Output |
|---|---|---|---|
| 200 | not reached | | |
| 400 | not reached | | |
| Last | not reached | | |

## Proposal for the next freeze (not in force)

Nothing here changes the test above.

- **Ask a question the matches can answer.** Judge the level of goals itself instead of two finished forecasts: the mean of goals scored less goals
  said, per division, with its interval. The gap is what a season can show; the gain in log loss is far too small to show.
- **One main measure, few looks.** Over 2.5 goals and exact score at the same time, at three looks with an evenly spread 0.01, costs most of the
  power. One measure and an interval that stays valid at every look (as in `live.md`) needs no fixed looks at all.
- **Work out the power before the freeze** and write it beside the rule. If a challenger that is right passes less than, say, half of the time, call the
  comparison a record, not a test.
- **Fix the matches by name.** The list of matches of each look belongs in the hashed file; a match without a result by the end of the season is
  dropped by a rule written there, not by the day the command is run.
- **Freeze the judge too:** put `ledger.rs` in the hash list.
- **Say how the versions are compared:** new against old, same matches, one measure, one interval, and what follows from each outcome.

## Public proof of the v3 record

The SHA-256 of `data/ledger/2026-12-26-engine-v3.json` was put in a public gist on 26 December 2026 at the owner's request, before the first counted kick-off (12:30 UTC): https://gist.github.com/Adefebrian/2a4e2ccdd984313c95b138238362c19f . Do not edit or delete that gist. The record itself stays private.
