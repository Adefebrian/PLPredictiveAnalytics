// Does the best man of simulated matches fall where the forecast says? Over every fixture and its drawn matches.
import { createLive } from "../../docs/design/night/live.ts";
const R = Bun.fileURLToPath(new URL("../../data/", import.meta.url)),
  j = async (p: string) => JSON.parse(await Bun.file(R + p).text());
const [reports, fixtures, scale, maps, tls] = await Promise.all([
  j("forecast/published/reports.json"),
  j("forecast/published/fixtures.json"),
  j("forecast/published/rating-scale.json"),
  j("player-maps.json"),
  j("forecast/published/timelines.json"),
]);
const T = (Array.isArray(tls) ? tls : (tls.timelines ?? Object.values(tls).flat())) as any[];
console.log("timelines", T.length, Object.keys(T[0]));
if (process.argv[2] === "old") delete scale.unexplained;
const F = new Map(fixtures.map((f: any) => [String(f.fixture_id ?? f.id), f])),
  RR = new Map(reports.map((r: any) => [String(r.fixture_id), r])),
  pl = Object.fromEntries(maps.players.map((p: any) => [p.player, p]));
const keep = (p: any) => ({
  player: p.player,
  position: p.position,
  score: p.score,
  assist: p.assist,
  best: p.best_player,
  rating: p.rating,
  starts: p.starts,
  plays: p.plays,
  on: p.comes_on,
  minutes: p.minutes,
  shots: p.shots,
  saves: p.saves,
  card: p.yellow_card,
  red: p.red_card,
});
const M = { scenes: [], acts: [], kicks: [], minuteAt: (x: number) => x, nameAt: () => "" };
const got: any = {},
  said: any = {};
let fair = 0,
  impl: any = {};
let n = 0,
  ll = 0,
  base = 0,
  top5 = 0,
  bins = [0, 0, 0, 0, 0, 0],
  men = 0,
  skip = 0;
const cal: [number, number][] = [];
const roleSpread: any = {};
for (const t of T) {
  const f: any = F.get(String(t.fixture_id)),
    r: any = RR.get(String(t.fixture_id));
  if (!f?.forecast || !r || !t.lineups) {
    skip++;
    continue;
  }
  const D: any = {
    tl: t,
    players: { home: r.home.players.map(keep), away: r.away.players.map(keep) },
    scale,
    maps: { places: maps.places, players: pl, clubs: {} },
    stats: f.forecast.stats,
    xg: f.forecast.expected_goals,
    home: { name: "h", slug: f.home },
    away: { name: "a", slug: f.away },
    chance: f.forecast.chance ?? {},
    grid: [],
    bands: { home: [0.17, 0.17, 0.17, 0.17, 0.16, 0.16], away: [0.17, 0.17, 0.17, 0.17, 0.16, 0.16] },
  };
  let L: any;
  try {
    L = createLive(D, M);
  } catch (e) {
    if (!skip) console.log(String(e));
    skip++;
    continue;
  }
  const w = L.star(90);
  if (!w) {
    skip++;
    continue;
  }
  n++;
  const all = [
    ...D.players.home.map((p: any) => ({ ...p, s: "home" })),
    ...D.players.away.map((p: any) => ({ ...p, s: "away" })),
  ];
  for (const p of all) {
    said[p.position] = (said[p.position] ?? 0) + (p.best ?? 0);
    cal.push([p.best ?? 0, +(p.player === w.player && p.s === w.side)]);
  }
  const p = all.find((p: any) => p.player === w.player && p.s === w.side);
  got[p.position] = (got[p.position] ?? 0) + 1;
  ll -= Math.log(Math.max(1e-6, p.best));
  const on = t.lineups.home.length + t.lineups.away.length;
  base += Math.log(on);
  {
    const tot = all.reduce((a: number, q: any) => a + (q.plays ?? 0), 0);
    fair -= Math.log(Math.max(1e-6, (p.plays ?? 0) / tot));
  }
  for (const s of ["home", "away"] as const)
    for (const x of t.lineups[s]) {
      const q = D.players[s].find((y: any) => y.player === x.player);
      if (!q?.rating || x.off - x.on < 60) continue;
      const v = L.player(90, s, x.player).rating;
      if (v === null) continue;
      men++;
      const g = q.rating;
      {
        const i = (impl[q.position] ??= [0, 0]);
        i[0]++;
        i[1] += (g.p95 - g.p05) / 3.29;
      }
      bins[v < g.p05 ? 0 : v < g.p25 ? 1 : v < g.p50 ? 2 : v < g.p75 ? 3 : v < g.p95 ? 4 : 5]++;
      const z = (roleSpread[q.position] ??= [0, 0, 0]);
      z[0]++;
      z[1] += v;
      z[2] += v * v;
    }
}
console.log("log loss when only the chance to play is known", (fair / n).toFixed(3));
for (const k in impl) console.log("forecast spread", k, (impl[k][1] / impl[k][0]).toFixed(2));
console.log({ n, skip, "log loss": +(ll / n).toFixed(3), "even chance for all who played": +(base / n).toFixed(3) });
for (const k in said) console.log(k, "forecast", (said[k] / n).toFixed(3), "drawn", ((got[k] ?? 0) / n).toFixed(3));
console.log(
  "rating against its own forecast range (should be .05 .20 .25 .25 .20 .05):",
  bins.map((b) => (b / men).toFixed(3)).join(" "),
  "men",
  men,
);
for (const k in roleSpread) {
  const z = roleSpread[k];
  const m = z[1] / z[0];
  console.log(k, "mean", m.toFixed(2), "spread", Math.sqrt(z[2] / z[0] - m * m).toFixed(2));
}
cal.sort((a, b) => a[0] - b[0]);
const q = [0, 0.5, 0.7, 0.8, 0.9, 0.95, 0.99, 1];
for (let i = 1; i < q.length; i++) {
  const c = cal.slice(Math.floor(q[i - 1]! * cal.length), Math.floor(q[i]! * cal.length));
  console.log(
    "said",
    ((c.reduce((a, x) => a + x[0], 0) / c.length) * 100).toFixed(2) + "%",
    "happened",
    ((c.reduce((a, x) => a + x[1], 0) / c.length) * 100).toFixed(2) + "%",
    "n",
    c.length,
  );
}
