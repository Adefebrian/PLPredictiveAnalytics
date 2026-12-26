# Premier League and Championship forecaster: design

Status: direction draft, 2026-12-25. Two workstreams run in parallel against one
data contract. The visual direction is still the owner's pick.

## Intent

An open-source, free, non-commercial research tool that forecasts the rest of
the 2026/27 season for both divisions, and lets people *watch* the forecast
instead of reading a spreadsheet. Everything on screen is real: clubs, crests,
players, results. Every forecast number traces back to a model run.

It must answer: who wins the league, who goes down, who comes up (including the
six-club play-off bracket with scores), who finishes top scorer and top
assister, and, for any match, who scores, who assists, who matters most, the
likely formation, heatmap, shots, possession and the rest of the match
statistics. One-club mode follows a single club to the last day.

An unplayed match is presented as completely as a finished one: score, half-time
score, goal timing, team statistics, both line-ups with real photographs, a 0-10
rating for every player and a predicted best player (`MatchReport`). The rating
is this project's own, learned from what actions were worth in real matches.

## Rules that do not bend

1. No Fantasy data, no invented data. Missing data is shown as missing.
2. Small chances are never hidden. "Less than 0.02%" and "impossible" are
   different statements (`Prob` in the contract).
3. Simulating more often only removes sampling noise. Accuracy is claimed only
   from tests on matches the model had not seen.
4. Season 2025/26, both divisions, is the locked exam. It is opened once per
   released model, and every opening is written down.
5. Other people's forecasts and market odds are opponents, never inputs.
6. Raw data, crests and photographs are never committed. No secrets, no trackers.
7. A photograph is shown only under a free licence, with its credit, and only
   when the person is confirmed by birth date or present club. Otherwise the
   player's initials are shown. Faces are never generated or altered.
8. A sampled match is always labelled as one possible match, never as a result.

## Contract

`contracts/forecast.ts` is the only interface between the two workstreams, and
`bun contracts/check.ts <folder>` must pass for any forecast. `data/forecast/v0`
is a real baseline (Dixon-Coles, 20,000 seasons) so the interface never needs
placeholder numbers. The engine writes `data/forecast/v1` in the same shape.
Contract changes go through the lead.

## Workstream A: forecasting engine (`engine/`, Rust)

Seven layers. Each closes a named weakness of public models.

| Layer | Work | Weakness it closes |
|---|---|---|
| 0 Data | Load, de-duplicate, date-stamp; a query "as of" a date can never see later rows | Leakage |
| 1 Experts | Dixon-Coles; dynamic Bayesian strengths; a model fed by shots and xG; cross-division Elo; boosted trees; a small neural sequence model trained as an ensemble | One model, one blind spot; strengths frozen in time |
| 2 Players | Hierarchical scoring and assisting rates, minutes, probable eleven, player impact | Injuries and rotation ignored; three goals treated as a true rate |
| 3 Decision layer | A gate that weighs experts by context (early season, promoted club, new manager, thin data), then calibration, then a confidence grade per forecast | Fixed ensemble weights; overconfidence |
| 4 Match engine | Minute-by-minute intensities that react to the score and red cards; produces scorers, assists, shots, possession, cards, formation and heatmap | Scores drawn in one go; statistics that contradict the score |
| 5 Season engine | Every simulated season draws its own strengths and lets them drift; exact tie-break rules; play-offs; importance sampling for rare events; leverage per match | Fixed strengths make every season forecast too certain; rare events shown as 0% |
| 6 Judge | Walk-forward tests, champion against challenger, loophole register | Tuning until the past looks good |

A change is kept only when it lowers walk-forward log loss by more than noise
(paired bootstrap interval excludes zero). Tuning stops when five consecutive
candidates fail. If nothing beats the baseline, that is the finding.

## Workstream B: experience prototype (`prototype/`)

Bun, Hono, TypeScript, Three.js on WebGPU with a WebGL 2 fallback, GSAP.

Three live opening scenes, each turning a different idea into the signature
moment, then the strongest one carried through the whole journey:

- **A. Twenty thousand seasons.** Each simulated season is a thread running from
  today to the final day. Bundles thicken where futures agree. Choosing a club
  pulls its threads out of the rest.
- **B. The ground.** One physical pitch is the stage for everything: table,
  bracket, heatmap and match all happen on the grass, and the camera travels.
- **C. The colours.** Full-bleed club colour, giant type and crests as layered
  cut-outs; the page changes owner as probabilities shift.

Journey: opening, both league tables with movement between divisions, one match
simulated in 3D (score, scorers, assists, key player, formation, heatmap,
statistics, live win probability), the play-off bracket, one-club mode.

Honesty on screen: scores, scorers and minutes come from the model; player
movement between events is an illustration and says so once, quietly.

Taste: no pill-everything, no beige or orange mud, no gradient text, glow, neon
or purple on black, no emoji, no decorative lines, no tracked small-caps labels.
Names are never cut. Works at 320 px, with reduced motion, and without a GPU.

## Approaches considered

| Choice | Alternatives | Why this one |
|---|---|---|
| Rust engine | Go; all TypeScript; Python | Fast enough for repeated backtests and compiles to WebAssembly for in-browser "what if". Go adds a language without adding a capability. Python would need its own runtime in the product |
| Layered ensemble with a learned gate | One large neural network | About 20,000 matches exist across both divisions, too few for one large network to beat structured models. Deep learning is used where data is plentiful: every recorded shot of six leagues over seven seasons, and 640,000 on-ball events |
| Sampled matches drive the 3D view | Hand-made animation | The match people watch is a real draw from the forecast |

## Left to the builders

Libraries inside each stack, file layout inside each folder, hyper-parameters,
shader technique, camera work.
