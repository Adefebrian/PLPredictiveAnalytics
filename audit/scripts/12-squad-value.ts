// Squad value is worked out one way for past matches (teaching and exams) and another way for the published fixtures.
// Run: bun audit/scripts/12-squad-value.ts > audit/results/12-squad-value.txt
import { csv, forecast, mean, ROOT } from "./lib.ts";
const v = await csv("audit/results/dumps/squad-values.csv"),
  r = await csv("audit/results/dumps/squad-value-rates.csv");
console.log(
  "log squad value against the division average: as published, as the walk-forward tests compute it for the same day",
);
const d = v.map((x) => ({ c: x.club, a: +x.release, b: +x.backtest }));
for (const x of d.sort((p, q) => (Math.abs(q.a - q.b) || 9) - (Math.abs(p.a - p.b) || 9)))
  console.log(`  ${x.c.padEnd(26)} ${x.a.toFixed(3)} ${x.b.toFixed(3)} gap ${(x.a - x.b).toFixed(3)}`);
const ok = d.filter((x) => !Number.isNaN(x.b)),
  shift = mean(ok.map((x) => x.a - x.b));
console.log(
  `mean absolute gap over ${ok.length} clubs ${mean(ok.map((x) => Math.abs(x.a - x.b))).toFixed(3)}; common shift ${shift.toFixed(3)} (the tested way averages only clubs it can value), mean absolute gap beyond it ${mean(ok.map((x) => Math.abs(x.a - x.b - shift))).toFixed(3)}`,
);
const mv = r
  .map((x) => {
    const a = forecast(Math.log(+x.relh), Math.log(+x.rela), +x.rho, +x.width).p,
      b = forecast(Math.log(+x.backh), Math.log(+x.backa), +x.rho, +x.width).p;
    return { m: `${x.date} ${x.home} v ${x.away}`, d: Math.max(...a.map((p, i) => Math.abs(p - b[i]))) * 100, a, b };
  })
  .sort((p, q) => q.d - p.d);
console.log(
  `home, draw or away chance moves by ${mean(mv.map((x) => x.d)).toFixed(2)} points on average over ${mv.length} fixtures; largest:`,
);
for (const x of mv.slice(0, 4))
  console.log(
    `  ${x.m}: published way ${x.a.map((p) => p.toFixed(3)).join("/")}, tested way ${x.b.map((p) => p.toFixed(3)).join("/")}`,
  );
const slug = (n: string) =>
  n
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z]+/g, "-");
const fx: any[] = JSON.parse(await Bun.file(ROOT + "data/forecast/v2/fixtures.json").text());
let hit = 0,
  gapA = 0,
  gapB = 0,
  n = 0;
const by = new Map(fx.filter((f) => f.status === "scheduled").map((f) => [`${f.home}|${f.away}`, f]));
for (const x of r) {
  const f = by.get(`${slug(x.home)}|${slug(x.away)}`);
  if (!f) continue;
  n++;
  const e = f.forecast.expected_goals;
  gapA += Math.abs(e.home - +x.relh) + Math.abs(e.away - +x.rela);
  gapB += Math.abs(e.home - +x.backh) + Math.abs(e.away - +x.backa);
}
console.log(
  `published expected goals against my rerun, ${n} fixtures: mean gap to the release way ${(gapA / 2 / n).toExponential(1)}, to the tested way ${(gapB / 2 / n).toExponential(1)}`,
);
