# Assets

## In this folder

| File | From | Made by | Licence |
|---|---|---|---|
| `public/assets/ball.bin`, `ball.webp` | [Football](https://polyhaven.com/a/football) | Poly Haven | CC0 1.0 |
| `public/assets/sky.hdr` | [Orlando Stadium](https://polyhaven.com/a/orlando_stadium), cut to 128 x 64 for fill light | Poly Haven | CC0 1.0 |
| `public/assets/seated.bin` | [Universal Animation Library](https://quaternius.com), seated pose cut to about 70 triangles, `tools/build-crowd.ts`. The crowd of the season pages | Quaternius | CC0 1.0 |
| `public/fonts/*.woff2` | [Chakra Petch](https://github.com/m4rc1e/Chakra-Petch) | The Chakra Petch Project Authors | SIL OFL 1.1, text in `public/fonts/OFL.txt` |
| `public/posters/*` | Stills of this page and pictures for link previews, `tools/posters.ts` | this project | as the project; `season-*` and `og-season.jpg` show club crests |
| `public/cc/*.svg` | [Licence buttons](https://mirrors.creativecommons.org/presskit/buttons/88x31/svg/), unchanged | Creative Commons | May be shown beside a work under that licence, with a link to it ([policy](https://creativecommons.org/policies/)) |
| `public/licences.txt` | The licence texts of three.js, Rocketbox and SkillCorner, as their makers wrote them | | MIT |

Pitch, stands, floodlights, goals, boards and nets of the season pages are built in code.

## Imported from this repository

| What | Where its sources are listed |
|---|---|
| Players, officials, crowd, movement (`assets/footballer`) | `assets/footballer/CREDITS.md`: Microsoft Rocketbox (MIT), Carnegie Mellon motion capture (credit asked), kit colours from Wikipedia (CC BY-SA 4.0) |
| Grass (`assets/pitch`), match stadium, ball, boards, side panel, analysis (`docs/design/night`) | Made by the code in this repository |
| Team shapes (`data/shapes.json`) | SkillCorner open data, six A-League matches 2024/25 (MIT) |
| Changes of shape, kinds of chance (`data/formations.json`, `data/chance-kinds.json`) | StatsBomb open data, under its user agreement; shots 2014 to 2021 as listed in `data/README.md` |
| Tracked positions: the shape of a team, its runs and speeds (checks of the movement) | [Bassek and others 2025](https://springernature.figshare.com/articles/dataset/An_integrated_dataset_of_spatiotemporal_and_event_data_in_elite_soccer/28196177), CC BY 4.0 |
| Take-ons and saves (`data/takeons.json`, `data/styles.json`) | StatsBomb open data 2015/16, under its user agreement; Wyscout 2017/18, Pappalardo and others, CC BY 4.0; this season's percentiles from Matchday Nightly, CC BY 4.0 |
| How a man carries himself (`data/manner.json`) | SkillCorner open data, one A-League match of body tracking (MIT) |

## Served from `data/`, never copied here

| What | Licence |
|---|---|
| `data/crests` | Trademarks of the clubs, shown only to name them. The page draws them without the white background some files have; the files stay as they are |
| `data/photos` | Wikimedia Commons. Author and licence of each are on `/credits` and beside the photo in the match. Shown as copies of at most 360 px (`data/photos/small`, or made by `tools/small-photos.ts`), cropped with CSS |
| `data/credits/statsbomb.png` | Hudl StatsBomb's logo, unchanged, on `/credits` and under every match, linked to their site. Their user agreement asks for it wherever analysis from their data is published. Terms in `data/credits/SOURCES.md` |
| Squads, line-ups, kit colours, and forecasts built on them | English Wikipedia contributors, CC BY-SA 4.0. Article versions in `data/raw/wikipedia-2627/SOURCES.txt` |
| Everything else | See `data/README.md` |

## Code

three.js (MIT), GSAP (standard no-charge licence), Hono (MIT).
