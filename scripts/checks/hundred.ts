// bun scripts/checks/hundred.ts: in every match the hundred boxes must agree with the three chances printed above them
import { hundredOf } from "../../docs/design/night/charts.ts";
const F = (await Bun.file(import.meta.dir + "/../../data/forecast/published/fixtures.json").json()) as any[];
let n = 0,
  off = 0,
  not = 0,
  worst = 0;
for (const f of F) {
  const p = f.forecast;
  if (!p) continue;
  const g = p.score_grid ?? p.scoreline_grid ?? p.scores?.grid ?? p.grid;
  if (!g) {
    console.log(Object.keys(p));
    break;
  }
  n++;
  const T = hundredOf(g),
    c = [T.filter((t) => t.h > t.a).length, T.filter((t) => t.h === t.a).length, T.filter((t) => t.h < t.a).length],
    o = p.outcome ?? p.result ?? p,
    q = [o.home ?? o.home_win, o.draw, o.away ?? o.away_win].map((x: number) => x * 100);
  if (T.length !== 100) not++;
  const d = Math.max(...c.map((x, i) => Math.abs(x - q[i]!)));
  worst = Math.max(worst, d);
  if (!(d < 1)) off++;
}
console.log(
  `${n} matches, ${not} without exactly 100 boxes, ${off} a whole match away from the chances, furthest ${worst.toFixed(2)}`,
);
process.exit(off || not ? 1 : 0);
