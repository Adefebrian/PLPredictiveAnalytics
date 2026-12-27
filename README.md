# PL Forecast Simulation

Forecasts the rest of the 2026/27 Premier League and Championship season, and lets you watch it being played in 3D.

**Live:** [pl.adefebrian.com](https://pl.adefebrian.com)

A Rust engine estimates how strong each club is, plays the remaining fixtures 200,000 times and reports title, top four, play-off and relegation chances. Any fixture can then be opened as a simulated match, on a 3D pitch, a 2D board or as an analysis.

## How it works

| Part | Folder | What it does |
|---|---|---|
| Engine | `engine/` | Rust. Bayesian club strengths, Dixon-Coles, Elo and boosted trees, weighed by context, then calibrated. Plays seasons by the exact tie-break rules |
| Contract | `contracts/` | The only interface between engine and site. A forecast that fails the check is not published |
| Site | `prototype/` | Bun, Hono, TypeScript and Three.js on WebGPU, with a WebGL 2 fallback |
| Match staging | `docs/design/night/`, `assets/footballer/` | Turns a sampled match into runs, passes, shots and saves |
| Live mode | `scripts/live/`, `.github/workflows/live.yml` | Reads new results three times a day, learns from them and publishes a new forecast |
| Deploy | `deploy/` | Cloudflare Workers and R2 |

Goals, scorers, cards and minutes come from the model. Player movement between those events is illustrated.

## How good is it?

- Forecasts are written down before kick-off and never edited. The files are in `data/ledger/`, with hashes in [docs/model/ledger.md](docs/model/ledger.md).
- Season 2025/26 is a locked exam. Every time it was opened is listed in [docs/model/exam-log.md](docs/model/exam-log.md).
- Closing betting odds are still better than this model. Version 3 has no proven gain over version 2 on single matches.
- Known weak points and their tests are in [docs/model/loopholes.md](docs/model/loopholes.md). Two audits, with scripts, are in `audit/`.

## Run it

You need [Bun](https://bun.sh) and Rust 1.99. Raw data is not in the repository. It is about 1.3 GB and every source keeps its own licence.

```bash
bun scripts/data/fetch-sources.ts
bun scripts/data/verify-sources.ts
```

```bash
cd engine && cargo build --release && cargo test --release
```

Tests that read match data fail until the sources are fetched. The site needs a forecast folder at `data/forecast/published`:

```bash
cd prototype && bun install && bun run build && bun run start
```

It opens on http://localhost:3417. More in [prototype/README.md](prototype/README.md), [data/README.md](data/README.md) and [deploy/README.md](deploy/README.md).

## Two things to know before changing code

- `match.ts` in `docs/design/night/` and the files it imports are hashed. Any change, even formatting, makes every staged match be worked out again.
- The engine sources behind each released model are hashed as well, so they are not reformatted.

## Credits and licence

Data sources are listed in [data/README.md](data/README.md), figures and motion capture in [assets/footballer/CREDITS.md](assets/footballer/CREDITS.md), other assets in [prototype/ASSETS.md](prototype/ASSETS.md). Club names and crests belong to the clubs. This project is not affiliated with any league or club.

The code is source available for non-commercial use with credit to [Adefebrian.com](https://adefebrian.com). See [LICENSE](LICENSE).
