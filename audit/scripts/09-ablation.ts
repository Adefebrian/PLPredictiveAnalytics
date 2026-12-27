// What each source is worth to the goal model: the full walk-forward run again without it, everything refitted.
// Run: bun audit/scripts/09-ablation.ts > audit/results/09-ablation.txt
import { boot, ci, dump, forecast, loss, mean, name, week, type M } from "./lib.ts";
import { existsSync } from "node:fs";
const here = new URL("../results/dumps/", import.meta.url).pathname;
const base = (await dump("base")).filter((m) => m.outer),
  open = (await dump("open-base")).filter((m) => m.outer);
const f = (m: M) => forecast(m.v2h, m.v2a, m.rho, m.width);
const what: [string, string, M[]][] = [
  ["nxg", "nightly shot-model xG of 2026/27", base],
  ["usxg", "Understat xG 2014/15 to 2023/24 (PL)", base],
  ["sot", "football-datasets shots of the Premier League", base],
  ["nxg,usxg", "both xG sources", base],
  ["nxg,usxg,sot", "all English shot and xG data", base],
  ["value", "Transfermarkt squad value", base],
  ["left", "nothing left to play for (from the table)", base],
  ["openfootball", "openfootball results (Championship)", base],
  ["foreign", "Spain, Germany, Italy, France as teachers", base],
  ["england98", "England 1998 to 2011 as teacher", base],
  ["fshots", "shots of the four foreign leagues", open],
];
const sets: [string, (m: M) => boolean][] = [
  ["England 2026/27 (unseen)", (m) => m.land === 0 && m.season === 2026],
  ["PL 2026/27 (unseen)", (m) => m.land === 0 && m.comp === 0 && m.season === 2026],
  ["Championship 2026/27 (unseen)", (m) => m.land === 0 && m.comp === 1 && m.season === 2026],
  ["England 2025/26 (already used)", (m) => m.land === 0 && m.season === 2025],
  ["PL 2012/13 to 2025/26", (m) => m.land === 0 && m.comp === 0 && m.season <= 2025],
  ["Championship 2015/16, 2019/20 to 2025/26", (m) => m.land === 0 && m.comp === 1 && m.season <= 2025],
  ["Four foreign leagues 2024/25 and 2025/26 (already used)", (m) => m.land >= 2 && m.season >= 2024],
  ["Four foreign leagues to 2023/24", (m) => m.land >= 2 && m.season < 2024],
];
console.log(
  "Loss with everything minus loss without the source: below zero means the source helps. 95% interval by league week.\nmoved = mean absolute change of the home win chance, in points of a hundred, and the largest.",
);
for (const [k, title, full] of what) {
  const file = `${full === open ? "open-" : ""}off-${k.replaceAll(",", "+")}`;
  if (!existsSync(`${here}${file}.csv`)) {
    console.log(`\n${title}: not run`);
    continue;
  }
  const o = new Map((await dump(file)).map((m) => [name(m), m]));
  console.log(
    `\n## ${title} (switch ${k})\n| Matches | n | exact score | 1X2 log loss | moved |\n|---|---|---|---|---|`,
  );
  for (const [s, on] of sets) {
    const v = full.filter((m) => on(m) && o.has(name(m)));
    if (!v.length) continue;
    const a = v.map(f),
      b = v.map((m) => f(o.get(name(m))!)),
      g = v.map(week);
    const mv = v.map((_, i) => 100 * Math.abs(a[i].p[0] - b[i].p[0]));
    if (Math.max(...mv) === 0) {
      console.log(`| ${s} | ${v.length} | no match moves | | |`);
      continue;
    }
    console.log(
      `| ${s} | ${v.length} | ${ci(
        boot(
          v.map((m, i) => loss.exact(a[i], m) - loss.exact(b[i], m)),
          g,
        ),
      )} | ${ci(
        boot(
          v.map((m, i) => loss.log(a[i], m) - loss.log(b[i], m)),
          g,
        ),
      )} | ${mean(mv).toFixed(2)}, ${Math.max(...mv).toFixed(1)} |`,
    );
  }
}
