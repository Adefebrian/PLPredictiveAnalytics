// Every number a drawn match shows against the forecast it was drawn from, over all fixtures.
import { createLive } from "../../docs/design/night/live.ts";
const R = Bun.fileURLToPath(new URL("../../data/", import.meta.url)),
  j = async (p: string) => JSON.parse(await Bun.file(R + p).text());
const [reports, fixtures, scale, maps, T] = (await Promise.all([
  j("forecast/published/reports.json"),
  j("forecast/published/fixtures.json"),
  j("forecast/published/rating-scale.json"),
  j("player-maps.json"),
  j("forecast/published/timelines.json"),
])) as any[];
const F = new Map(fixtures.map((f: any) => [String(f.fixture_id ?? f.id), f])),
  RR = new Map(reports.map((r: any) => [String(r.fixture_id), r])),
  pl = Object.fromEntries(maps.players.map((p: any) => [p.player, p]));
const keep = (p: any) => ({ ...p, best: p.best_player, on: p.comes_on, card: p.yellow_card, red: p.red_card });
const M = { scenes: [], acts: [], kicks: [], minuteAt: (x: number) => x, nameAt: () => "" };
const A: Record<string, { said: number; drawn: number; d2: number; n: number; in90: number; ranged: number }> = {};
const add = (k: string, said: number, drawn: number, r?: any) => {
  const a = (A[k] ??= { said: 0, drawn: 0, d2: 0, n: 0, in90: 0, ranged: 0 });
  a.said += said;
  a.drawn += drawn;
  a.d2 += (drawn - said) ** 2;
  a.n++;
  if (r && r.p05 !== undefined) {
    a.ranged++;
    if (drawn >= r.p05 - 1e-9 && drawn <= r.p95 + 1e-9) a.in90++;
  }
};
console.log(
  "team stats in forecast:",
  Object.keys(fixtures.find((f: any) => f.forecast).forecast.stats.home).join(", "),
);
const wp: [number, number][] = [];
let odd = 0;
for (const t of T) {
  const f: any = F.get(String(t.fixture_id)),
    r: any = RR.get(String(t.fixture_id));
  if (!f?.forecast || !r) continue;
  const D: any = {
    tl: t,
    players: { home: r.home.players.map(keep), away: r.away.players.map(keep) },
    scale,
    maps: { places: maps.places, players: pl, clubs: {} },
    stats: f.forecast.stats,
    xg: f.forecast.expected_goals,
    home: { name: "h" },
    away: { name: "a" },
    bands: r.goal_bands ?? { home: [1, 1, 1, 1, 1, 1], away: [1, 1, 1, 1, 1, 1] },
  };
  const b = D.bands;
  for (const s of ["home", "away"]) if (!Array.isArray(b[s])) b[s] = Object.values(b[s]);
  const L: any = createLive(D, M),
    goals = { home: 0, away: 0 } as any;
  t.events.forEach((e: any) => {
    if (e.type === "goal") goals[e.side]++;
  });
  if (goals.home !== t.score.home || goals.away !== t.score.away) odd++;
  for (const s of ["home", "away"] as const) {
    const c = L.tally(90, s),
      q = f.forecast.stats[s],
      k = s === "home" ? "home" : "away";
    add("goals", D.xg[s], c.goals);
    add("expected goals of shots", D.xg[s], c.xg);
    add("shots", q.shots.mean, c.shots, q.shots);
    add("on target", q.shots_on_target.mean, c.target, q.shots_on_target);
    add("corners", q.corners.mean, c.corners, q.corners);
    add("yellow cards", q.yellow_cards.mean, c.yellow, q.yellow_cards);
    add("offsides", q.offsides?.mean ?? 0, c.offsides, q.offsides);
    if (q.saves) add("saves", q.saves.mean, c.saves, q.saves);
    add("red card", q.red_card, c.red ? 1 : 0);
    const h = L.held(90);
    add("possession", q.possession.mean, s === "home" ? h : 100 - h, q.possession);
    add("touches", (602 * q.possession.mean) / 50, c.touches);
    add("fouls", q.fouls?.mean ?? 0, c.fouls, q.fouls);
    const men = t.lineups[s];
    add("men used", 11 + D.players[s].reduce((a: number, p: any) => a + (p.comes_on ?? 0), 0), men.length);
    let mins = 0;
    for (const p of D.players[s]) {
      const x = men.find((y: any) => y.player === p.player),
        v = x ? L.tally(90, s, p.player) : null;
      add("player plays", p.plays ?? 0, x ? 1 : 0);
      add("player starts", p.starts ?? 0, x && x.on === 0 ? 1 : 0);
      add("player scores", p.score, v && v.goals ? 1 : 0);
      add("player assists", p.assist, v && v.assists ? 1 : 0);
      add("player yellow", p.yellow_card, v && v.yellow ? 1 : 0);
      add("player red", p.red_card, v && v.red ? 1 : 0);
      if (v) {
        mins += v.minutes;
        if (p.shots) add("player shots when he plays", p.shots.mean, v.shots, p.shots);
        if (p.minutes) add("player minutes when he plays", p.minutes.mean, v.minutes, p.minutes);
        if (p.saves && p.position === "Goalkeeper") add("goalkeeper saves", p.saves.mean, v.saves, p.saves);
        const rt = L.player(90, s, p.player).rating;
        if (rt !== null && p.rating) add("player rating " + p.position, p.rating.mean, rt, p.rating);
      }
    }
    add("minutes shared by a side", 990, mins);
  }
  const w = t.win_probability[0],
    y = goals.home > goals.away;
  wp.push([w.home, +y]);
}
console.log("timelines whose events disagree with their score:", odd);
console.log("what".padEnd(32), "forecast  drawn   ratio  90% range holds");
for (const [k, a] of Object.entries(A)) {
  const s = a.said / a.n,
    d = a.drawn / a.n,
    se = Math.sqrt(a.d2 / a.n / a.n);
  console.log(
    k.padEnd(32),
    s.toFixed(3).padStart(8),
    d.toFixed(3).padStart(8),
    (d / s).toFixed(3).padStart(7),
    a.ranged ? (((a.in90 / a.ranged) * 100).toFixed(1) + "%").padStart(8) : "".padStart(8),
    Math.abs(d - s) > 3.5 * se && Math.abs(d / s - 1) > 0.03 ? "  <<<" : "",
  );
}
