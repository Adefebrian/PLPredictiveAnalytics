// Match statistics of the Premier League as they would have been published before kick-off, against football-datasets.
// Run: bun audit/scripts/14-match-stats.ts > audit/results/14-match-stats.txt
import { boot, ci, csv, mean, rng } from "./lib.ts";
const K = ["shots saved", "shots off target", "corners", "fouls", "yellow cards", "shots on target", "shots"];
const r = (await csv("audit/results/dumps/match-stats.csv")).map((x) => ({
  season: +x.season,
  g: `${x.season}/${Math.floor((+x.row - 1) / 20)}`,
  club: x.club,
  k: +x.kind,
  real: +x.real,
  mean: +x.mean,
  p05: +x.p05,
  p25: +x.p25,
  p50: +x.p50,
  p75: +x.p75,
  p95: +x.p95,
  some: +x.some,
}));
for (const [t, on] of [
  ["2019/20 to 2024/25", (x: any) => x.season < 2025],
  ["2025/26 (already used)", (x: any) => x.season === 2025],
] as [string, (x: any) => boolean][]) {
  console.log(
    `\n## ${t}: ${r.filter((x) => on(x) && x.k === 0).length} sides\n| Statistic | in p05 to p95 as published | in p25 to p75 | below p05 | above p95 | real minus forecast mean | correlation of forecast and real |\n|---|---|---|---|---|---|---|`,
  );
  for (let k = 0; k < 7; k++) {
    const v = r.filter((x) => on(x) && x.k === k),
      g = v.map((x) => x.g),
      c = (f: (x: any) => boolean) =>
        boot(
          v.map((x) => 100 * +f(x)),
          g,
          2000,
        );
    const mx = mean(v.map((x) => x.mean)),
      my = mean(v.map((x) => x.real));
    const cov = mean(v.map((x) => (x.mean - mx) * (x.real - my))),
      sx = Math.sqrt(mean(v.map((x) => (x.mean - mx) ** 2))),
      sy = Math.sqrt(mean(v.map((x) => (x.real - my) ** 2)));
    console.log(
      `| ${K[k]} | ${ci(
        c((x) => x.real >= x.p05 && x.real <= x.p95),
        1,
        false,
      )} | ${ci(
        c((x) => x.real >= x.p25 && x.real <= x.p75),
        1,
        false,
      )} | ${c((x) => x.real < x.p05)[0].toFixed(1)} | ${c((x) => x.real > x.p95)[0].toFixed(1)} | ${ci(
        boot(
          v.map((x) => x.real - x.mean),
          g,
          2000,
        ),
        2,
      )} | ${(cov / sx / sy).toFixed(2)} |`,
    );
  }
}
{
  console.log("\nreal minus forecast mean by season");
  for (let k = 0; k < 7; k++)
    console.log(
      `  ${K[k].padEnd(17)} ${[2019, 2020, 2021, 2022, 2023, 2024, 2025]
        .map((s) => {
          const v = r.filter((x) => x.season === s && x.k === k);
          return `${s}/${s - 1999} ${mean(v.map((x) => x.real - x.mean)).toFixed(2)}`;
        })
        .join("  ")}`,
    );
}
