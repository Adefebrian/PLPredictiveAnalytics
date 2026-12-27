/**
 * Draws many matches for fixtures and compares them with the forecast they came from.
 *   bun tools/check-samples.ts [draws per fixture]
 */
import { join } from "node:path";
import type { FixtureForecast, Heatmap, MatchReport } from "../../contracts/forecast.ts";
import { drawMatch } from "../src/match/sample.ts";
const D = join(import.meta.dir, "..", process.env.FORECAST ?? "../data/forecast/published"),
  j = (f: string) => Bun.file(join(D, f)).json();
const [fx, rep, maps] = (await Promise.all([j("fixtures.json"), j("reports.json"), j("heatmaps.json")])) as [
  FixtureForecast[],
  MatchReport[],
  Heatmap[],
];
const by = new Map(rep.map((r) => [r.fixture_id, r])),
  list = fx.filter((f) => f.forecast && by.has(f.id)),
  N = +(process.argv[2] ?? 60);
let n = 0;
const want = [0, 0, 0, 0, 0, 0, 0, 0],
  got = [0, 0, 0, 0, 0, 0, 0, 0],
  names = ["home win", "draw", "away win", "goals", "shots", "on target", "yellows", "assists"];
for (const [i, f] of list.entries()) {
  const R = by.get(f.id)!,
    c = f.forecast!;
  for (let k = 0; k < N; k++) {
    const t = drawMatch(f, R, maps, i * 1000 + k),
      d = t.score.home - t.score.away;
    n++;
    got[d > 0 ? 0 : d < 0 ? 2 : 1]!++;
    got[3]! += t.score.home + t.score.away;
    for (const e of t.events) {
      if (e.type === "shot" || e.type === "goal") got[4]!++;
      if (e.type === "save" || e.type === "goal") got[5]!++;
      if (e.type === "yellow") got[6]!++;
      if (e.assist) got[7]!++;
    }
    want[0]! += c.home;
    want[1]! += c.draw;
    want[2]! += c.away;
    want[3]! += c.expected_goals.home + c.expected_goals.away;
    want[4]! += c.stats.home.shots.mean + c.stats.away.shots.mean;
    want[5]! += c.stats.home.shots_on_target.mean + c.stats.away.shots_on_target.mean;
    want[6]! += c.stats.home.yellow_cards.mean + c.stats.away.yellow_cards.mean;
    want[7]! += [...R.home.players, ...R.away.players].reduce((a, p) => a - Math.log(1 - p.assist), 0);
  }
}
console.log(`${list.length} fixtures, ${n} matches drawn`);
names.forEach((s, i) =>
  console.log(s.padEnd(10), "forecast", (want[i]! / n).toFixed(3), "drawn", (got[i]! / n).toFixed(3)),
);
