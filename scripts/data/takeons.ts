// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * Take-ons, past a man with the ball: what to expect from every man in every match still to play, and one drawn match for the film.
 *
 *   python3 -I scripts/data/takeons-events.py && bun scripts/data/takeons-study.ts      the two open seasons and the test
 *   bun scripts/data/takeons.ts                                                          writes data/takeons.json
 *
 * It reads the published forecast and never changes it. The drawn numbers fit the first stored match of each fixture: the
 * minutes each man is on, and no side fails more often than the other side wins tackles. Same input, same file.
 */
import { join } from "node:path";
import { dice, nb, pick, range80 } from "./lib/takeons.ts";
import { known, type Fit } from "./styles.ts";
const ROOT = join(import.meta.dir, "../.."),
  json = async (p: string) => (await Bun.file(join(ROOT, p)).json()) as any;
export type Line = {
  mean: number;
  low: number;
  high: number;
  any: number;
  success: number;
  tried: number;
  won: number;
};
export type On = { player: string; minutes: number; rate: number; size: number; success: number };
type Report = { fixture_id: string } & Record<
  "home" | "away",
  {
    players: {
      player: string;
      position: string;
      plays: number;
      minutes: { mean: number; p05: number; p25: number; p50: number; p75: number; p95: number };
    }[];
  }
>;

/** Rate for ninety minutes, how much a man's match strays from it, and the chance that a try succeeds. */
export function rates(
  fit: Fit,
  men: { player: string; club: string; clubs: string[]; position: string; n90: number; tried: number }[],
  places: Map<string, string>,
) {
  const own = new Map(men.flatMap((m) => m.clubs.map((c) => [`${c}|${m.player}`, m] as const))),
    R = fit.styles.roles;
  return (club: string, player: string, position: string) => {
    if (position === "Goalkeeper") {
      const g = R.Goalkeeper!,
        n = g.nineties!;
      return { rate: g.take!, size: 1, success: (g.won! * n + 1) / (g.take! * n + 2), own: false };
    }
    const m = own.get(`${club}|${player}`),
      base = R[places.get(`${m?.club ?? club}|${player}`) ?? places.get(`${club}|${player}`) ?? ""] ?? R[position]!,
      k = m && fit.use.k[m.position];
    return {
      rate: m && k ? (m.tried * m.n90 + base.take! * k) / (m.n90 + k) : base.take!,
      size: (m && k ? fit.use.r : fit.use.r0)[m && k ? m.position : position]!,
      success: base.won! / base.take!,
      own: !!(m && k),
    };
  };
}
/** Chances of 0, 1, 2 ... tries when he plays, over the minutes the forecast gives him. */
export function spread(
  q: Report["home"]["players"][number]["minutes"],
  rate: number,
  size: number,
): { p: number[]; mean: number; parts: [number, number][] } {
  const v: [number, number][] = [
      [q.p05, 0.15],
      [q.p25, 0.2],
      [q.p50, 0.3],
      [q.p75, 0.2],
      [q.p95, 0.15],
    ],
    m = v.reduce((s, [x, w]) => s + x * w, 0) || 1,
    parts = v.map(([x, w]): [number, number] => [(rate * Math.min(90, (x * q.mean) / m)) / 90, w]),
    p: number[] = [];
  for (const [mu, w] of parts)
    nb(mu, size).forEach((x, i) => {
      p[i] = (p[i] ?? 0) + w * x;
    });
  return { p, mean: (rate * q.mean) / 90, parts };
}
/** One match for one side: every man by his own chances, drawn again until the failed tries fit the tackles the other side won. */
export function drawn(
  men: On[],
  tackles: number,
  u: () => number,
): { lines: { tried: number; won: number }[]; draws: number } {
  const P = men.map((m) => nb((m.rate * m.minutes) / 90, m.size));
  let last: { tried: number; won: number }[] = [];
  for (let draws = 1; draws <= 50000; draws++) {
    let failed = 0;
    last = P.map((p, i) => {
      const tried = pick(p, u());
      let won = 0;
      for (let k = 0; k < tried; k++) won += +(u() < men[i]!.success);
      failed += tried - won;
      return { tried, won };
    });
    if (failed <= tackles) return { lines: last, draws };
  }
  throw new Error("no draw fits the tackles");
}
const round = (v: number) => Number(v.toPrecision(4));

if (import.meta.main) {
  const fit = (await json("data/processed/takeons-fit.json")) as Fit,
    { men, places } = await known(fit),
    of = rates(fit, men, places);
  const [reports, timelines, fixtures] = (await Promise.all(
    ["reports", "timelines", "fixtures"].map((f) => json(`data/forecast/published/${f}.json`)),
  )) as [Report[], any[], any[]];
  const film = new Map<string, any>();
  for (const t of timelines) if (!film.has(t.fixture_id)) film.set(t.fixture_id, t);
  const game = new Map(fixtures.map((f) => [f.id, f]));
  const matches: Record<string, Record<"home" | "away", Record<string, Line>>> = {},
    sum: Record<
      string,
      {
        sides: number;
        mean: number;
        tried: number;
        won: number;
        fails: number;
        tackles: number;
        again: number;
        ownShare: number;
      }
    > = {};
  let most = 0;
  for (const r of reports) {
    const f = game.get(r.fixture_id),
      t = film.get(r.fixture_id),
      one = { home: {}, away: {} } as (typeof matches)[string];
    if (!f || !t) throw new Error(`no match for ${r.fixture_id}`);
    for (const s of ["home", "away"] as const) {
      const o = (sum[f.competition] ??= {
          sides: 0,
          mean: 0,
          tried: 0,
          won: 0,
          fails: 0,
          tackles: 0,
          again: 0,
          ownShare: 0,
        }),
        other = s === "home" ? "away" : "home",
        tackles = t.lineups[other].reduce((n: number, l: any) => n + (l.tackles_won ?? 0), 0);
      const on: On[] = t.lineups[s].map((l: any) => ({
          player: l.player,
          minutes: Math.max(0, (l.off ?? 90) - (l.on ?? 0)),
          ...of(f[s], l.player, l.position),
        })),
        d = drawn(on, tackles, dice(Number(r.fixture_id) * 2 + +(s === "away"))),
        seen = new Map(on.map((m, i) => [m.player, d.lines[i]!]));
      for (const p of r[s].players) {
        const q = of(f[s], p.player, p.position),
          x = spread(p.minutes, q.rate, q.size),
          [low, high] = range80(x.p),
          none = x.parts.reduce((n, [mu, w]) => n + w * (q.size / (q.size + mu * q.success)) ** q.size, 0),
          w = seen.get(p.player) ?? { tried: 0, won: 0 };
        seen.delete(p.player);
        one[s][p.player] = {
          mean: round(x.mean),
          low,
          high,
          any: round((1 - none) * p.plays),
          success: round(q.success),
          ...w,
        };
        o.mean += x.mean * p.plays;
        if (q.own) o.ownShare += x.mean * p.plays;
      }
      if (seen.size) throw new Error(`${r.fixture_id}: ${[...seen.keys()]} not in the report`);
      const a = d.lines.reduce((n, l) => n + l.tried, 0),
        b = d.lines.reduce((n, l) => n + l.won, 0);
      o.sides++;
      o.tried += a;
      o.won += b;
      o.fails += a - b;
      o.tackles += tackles;
      o.again += +(d.draws > 1);
      most = Math.max(most, d.draws);
    }
    matches[r.fixture_id] = one;
  }
  const test = {
    how: "After 16 rounds each man's percentile among the men of his position was turned into a rate through the other season's men and the later 22 rounds were forecast, given his minutes. Gains are in log likelihood for a man and match, with the middle 95% when whole matches are drawn again. Settings were always fitted on the other season.",
    seasons: Object.fromEntries(
      (["sb", "wy"] as const).map((s) => [
        s === "sb" ? "StatsBomb 2015/16" : "Wyscout 2017/18",
        {
          place_over_position: fit[s].gains.place,
          own_percentile_over_place: fit[s].gains.percentile,
          own_counts_over_place: fit[s].gains.own,
          range_80_held: fit[s].range.all.held,
          range_80_should: fit[s].range.all.expected,
          side_range_80_held: fit[s].side.held,
        },
      ]),
    ),
    left_out: {
      own_success_share: { "StatsBomb 2015/16": fit.past.sb.percentile, "Wyscout 2017/18": fit.past.wy.percentile },
      ...Object.fromEntries(
        Object.entries(fit.effects as Record<string, any>).map(([k, v]) => [
          k,
          { "StatsBomb 2015/16": v.gain.sb, "Wyscout 2017/18": v.gain.wy },
        ]),
      ),
    },
  };
  const S = fit.sb.side.sides.all,
    basis = [
      "Take-ons are tries to go past a man with the ball. mean, low and high (80% range) are for a match in which the man plays, as every range in the forecast; any, the chance of at least one completed, already counts the chance that he does not play.",
      `${men.filter((m) => m.position !== "Goalkeeper").length} Premier League men have a rate of their own, from this season's percentiles (Matchday Nightly, CC BY 4.0) through the real spread of men in his position in 2015/16 (StatsBomb open data) and 2017/18 (Wyscout, CC BY 4.0), pulled towards the usual man in his place by his minutes. Everyone else has the average of his place, or of his position where the place is unknown. That is everyone in the Championship: it has no take-on data, and even its level is taken from the Premier League.`,
      `The level is that of 2015/16, ${S.tried.toFixed(1)} tried and ${S.won.toFixed(1)} completed a side in StatsBomb's count. This season's level is published nowhere. success is the average of the place, because a man's own share did not prove itself in both seasons.`,
      "tried and won are one draw that fits the first stored match of each fixture: the minutes on the pitch, and failed tries never above the tackles the other side won there. That limit makes the drawn numbers a little lower than the means.",
    ].join(" ");
  await Bun.write(join(ROOT, "data/takeons.json"), JSON.stringify({ basis, test, matches }));
  for (const [c, o] of Object.entries(sum))
    console.log(
      c,
      o.sides,
      "sides | expected",
      (o.mean / o.sides).toFixed(2),
      "| drawn: tried",
      (o.tried / o.sides).toFixed(2),
      "completed",
      (o.won / o.sides).toFixed(2),
      "failed",
      (o.fails / o.sides).toFixed(2),
      "| tackles won by the other side",
      (o.tackles / o.sides).toFixed(2),
      "| drawn again",
      (o.again / o.sides).toFixed(3),
      "| from own rates",
      (o.ownShare / o.mean).toFixed(2),
    );
  console.log("most draws for one side", most);
  const top = new Map<string, [number, number]>();
  for (const r of reports)
    for (const s of ["home", "away"] as const)
      for (const [n, l] of Object.entries(matches[r.fixture_id]![s])) {
        const k = `${n} (${game.get(r.fixture_id)[s]})`,
          o = top.get(k) ?? [0, 0];
        o[0] += l.mean;
        o[1]++;
        top.set(k, o);
      }
  console.log(
    [...top]
      .map(([n, [a, b]]) => [n, a / b] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([n, v]) => `${n} ${v.toFixed(2)}`)
      .join(", "),
  );
}
