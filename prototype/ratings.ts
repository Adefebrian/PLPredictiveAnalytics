/**
 * Predicted ratings, for the season pages.
 *
 * A player's rating is the average of the ratings the forecast gives him in the matches his club has left, each counted by
 * his chance of playing in it. The man of the match is the highest rating at full time, worked out by the very code the
 * match page uses, from the same shots, goals, cards and minutes: open the match and it is the same man.
 */
import type { FixtureForecast, MatchReport, MatchTimeline, Range } from "../contracts/forecast.ts";
import { createLive } from "../docs/design/night/live.ts";
import { playersOf, type Lineups, type Sources } from "./match-data.ts";

/** Average, what nine in ten of his matches lie between, how likely he is to play in one, and to reach 7 when he does. */
export type Rated = [mean: number, low: number, high: number, plays: number, good: number];
/** The chance of 7 or better, read off his own range, the way docs/design/night/ratings.ts does it. */
const good = (r: Range) => {
  const q = [
    [r.p05, 0.05],
    [r.p25, 0.25],
    [r.p50, 0.5],
    [r.p75, 0.75],
    [r.p95, 0.95],
  ] as const;
  if (7 >= r.p95) return 0.05 * Math.exp((-(7 - r.p95) * 3) / Math.max(0.2, r.p95 - r.p75));
  if (7 <= r.p05) return 0.97;
  for (let i = 1; i < q.length; i++)
    if (7 <= q[i]![0]) {
      const [a, pa] = q[i - 1]!,
        [b, pb] = q[i]!;
      return 1 - (pa + ((7 - a) / Math.max(1e-6, b - a)) * (pb - pa));
    }
  return 0.05;
};
const kept = new WeakMap<MatchReport[], Map<string, Rated>>();
export function ratingsOf(reports: MatchReport[], fixtures: FixtureForecast[]): Map<string, Rated> {
  const had = kept.get(reports);
  if (had) return had;
  const at = new Map(fixtures.map((f) => [f.id, f])),
    sums = new Map<string, [number, number, number, number, number, number]>();
  for (const r of reports) {
    const f = at.get(r.fixture_id);
    if (!f || f.status !== "scheduled") continue;
    for (const s of ["home", "away"] as const)
      for (const p of r[s].players) {
        if (!p.rating) continue;
        const w = p.plays ?? 1,
          k = `${f[s]}|${p.player}`,
          v = sums.get(k) ?? [0, 0, 0, 0, 0, 0];
        v[4]++;
        v[5] += w * good(p.rating);
        v[0] += w;
        v[1] += w * p.rating.mean;
        v[2] += w * p.rating.p05;
        v[3] += w * p.rating.p95;
        sums.set(k, v);
      }
  }
  const out = new Map<string, Rated>();
  for (const [k, [w, m, a, b, n, g]] of sums)
    if (w > 0)
      out.set(k, [
        +(m / w).toFixed(3),
        +(a / w).toFixed(3),
        +(b / w).toFixed(3),
        +(w / n).toFixed(3),
        +(g / w).toFixed(4),
      ]);
  kept.set(reports, out);
  return out;
}

export type Best = { side: 0 | 1; player: string; rating: number };
/** The part of a staged match the rating asks for: nothing, since touches do not count toward it. */
const BLANK = { scenes: [], acts: [], minuteAt: (t: number) => t, nameAt: () => "" };
export function manOfTheMatch(
  f: FixtureForecast,
  r: MatchReport,
  tl: MatchTimeline & { lineups: Lineups },
  S: Pick<Sources, "maps" | "scale">,
): Best | null {
  if (!f.forecast || !S.scale) return null;
  const players = playersOf(r),
    names = new Set(S.maps.players.filter((p) => p.club === f.home || p.club === f.away).map((p) => p.player));
  const L = createLive(
    {
      tl,
      players,
      maps: {
        places: S.maps.places,
        players: Object.fromEntries(
          S.maps.players.filter((p) => names.has(p.player)).map((p) => [p.player, { place: p.place }]),
        ),
      },
      stats: f.forecast.stats,
      xg: f.forecast.expected_goals,
      bands: r.goal_bands,
      scale: S.scale,
    },
    BLANK,
  );
  const w = L.star(90);
  return w && { side: w.side === "home" ? 0 : 1, player: w.player, rating: +w.rating.toFixed(2) };
}
