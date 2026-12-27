/**
 * Who tries to go past a man in one drawing of a match, how often, and how often it comes off.
 *
 * data/takeons.json gives every man a rate and one draw per match. That draw fits the line-ups of the first stored
 * drawing alone: in another drawing, in a season somebody walks through or in Live, other men are on the pitch, and
 * their tries would go to men on the bench. Those drawings get their own numbers here, by the rule the file was made
 * with: each man at his own rate for the minutes he plays, again until the tries that fail fit the tackles the other
 * side wins.
 */
import { dice, range80 } from "../scripts/data/lib/takeons.ts";
import { drawn, spread, type On } from "../scripts/data/takeons.ts";
import type { MatchReport } from "../contracts/forecast.ts";
import { takeonsOf, type Sheet, type TakeOns } from "../docs/design/night/ready.ts";
import type { Take } from "../docs/design/night/takeon.ts";
import type { Work } from "../docs/design/night/match.ts";

const SIDES = ["home", "away"] as const,
  WEIGHT = [0.15, 0.2, 0.3, 0.2, 0.15];
type Rate = TakeOns["matches"][string]["home"][string];
/** How far a man strays from his rate from match to match. The file does not say it, but his chance of one completed or more follows from it. */
export function strays(
  q: Rate,
  plays: number,
  m: { p05: number; p25: number; p50: number; p75: number; p95: number; mean: number },
): number {
  const v = [m.p05, m.p25, m.p50, m.p75, m.p95],
    usual = v.reduce((a, x, i) => a + x * WEIGHT[i]!, 0) || 1,
    rate = (q.mean * 90) / (m.mean || 1),
    mu = v.map((x) => ((rate * Math.min(90, (x * m.mean) / usual)) / 90) * q.success);
  const none = 1 - q.any / plays,
    miss = (size: number) => mu.reduce((a, x, i) => a + WEIGHT[i]! * (size / (size + x)) ** size, 0);
  let lo = Math.log(0.05),
    hi = Math.log(500);
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (miss(Math.exp(mid)) > none) lo = mid;
    else hi = mid;
  }
  return Math.exp((lo + hi) / 2);
}
/** Tries and completed ones of one man in one match, as average and the range that covers nine matches in ten. For a match in which he plays, like every range of the forecast. */
export type Tries = { tried: Few; won: Few };
type Few = { mean: number; p05: number; p95: number };
export function triesOf(q: Rate | undefined, p: MatchReport["home"]["players"][number]): Tries | null {
  if (!q || !p.minutes || !p.plays) return null;
  const size = strays(q, p.plays, p.minutes),
    rate = (q.mean * 90) / (p.minutes.mean || 1);
  const few = (r: number): Few => {
    const x = spread(p.minutes!, r, size),
      at = (c: number) => {
        let s = 0;
        const i = x.p.findIndex((v) => (s += v) >= c);
        return i < 0 ? x.p.length - 1 : i;
      };
    return { mean: x.mean, p05: at(0.05), p95: at(0.95) };
  };
  return { tried: few(rate), won: few(rate * q.success) };
}
/**
 * The figures of the file for another forecast of the same matches. The file rests on the base forecast; Live gives the men
 * other minutes. Each man keeps his rate and his spread, and the rest follows from Live's own minutes, as the file works it out.
 * The one draw in the file is left out: it belongs to a line-up of the base forecast.
 */
export function carried(file: TakeOns, from: MatchReport[], to: MatchReport[]): TakeOns {
  const base = new Map(from.map((r) => [r.fixture_id, r])),
    side = (r: MatchReport, s: (typeof SIDES)[number]) =>
      Object.fromEntries(
        r[s].players.flatMap((p) => {
          const q = file.matches[r.fixture_id]?.[s][p.player],
            b = base.get(r.fixture_id)?.[s].players.find((x) => x.player === p.player);
          if (!q || !b?.minutes || !b.plays || !p.minutes) return [];
          const size = strays(q, b.plays, b.minutes),
            x = spread(p.minutes, (q.mean * 90) / (b.minutes.mean || 1), size),
            [low, high] = range80(x.p),
            none = x.parts.reduce((n, [mu, w]) => n + w * (size / (size + mu * q.success)) ** size, 0);
          return [
            [
              p.player,
              { mean: x.mean, low, high, any: (1 - none) * (p.plays ?? 0), success: q.success, tried: 0, won: 0 },
            ],
          ];
        }),
      );
  return {
    matches: Object.fromEntries(to.map((r) => [r.fixture_id, { home: side(r, "home"), away: side(r, "away") }])),
  };
}
export function takesOf(o: {
  file: TakeOns;
  id: string;
  /** The first drawing the model has stored for this match: the one the file was drawn for. */ first: boolean;
  seed: number;
  lineups: { home: Sheet[]; away: Sheet[] };
  report: MatchReport;
  works: Work[];
}): Take[] {
  const M = o.file.matches[o.id];
  if (!M) return [];
  const won = (side: 0 | 1) => o.works.filter((w) => w.side === side && w.kind === "tackle").length;
  if (o.first) {
    const all = takeonsOf(o.file, o.id),
      on = SIDES.map((s) => new Set(o.lineups[s].map((p) => p.player)));
    if (
      all.every((q) => on[q.side]!.has(q.player)) &&
      ([0, 1] as const).every(
        (k) => all.reduce((n, q) => n + (q.side === k ? q.tried - q.won : 0), 0) <= won(k ? 0 : 1),
      )
    )
      return all;
  }
  return SIDES.flatMap((s, side): Take[] => {
    const men = o.lineups[s].flatMap((p): On[] => {
      const q = M[s][p.player],
        r = o.report[s].players.find((x) => x.player === p.player),
        plays = r?.plays ?? 0,
        minutes = Math.max(0, (p.off ?? 90) - (p.on ?? 0));
      return q && r?.minutes && plays > 0
        ? [
            {
              player: p.player,
              minutes,
              rate: (q.mean * 90) / (r.minutes.mean || 1),
              size: strays(q, plays, r.minutes),
              success: q.success,
            },
          ]
        : [];
    });
    for (let tackles = won(side ? 0 : 1); ; tackles++)
      try {
        return drawn(men, tackles, dice(o.seed * 2 + side)).lines.flatMap((l, i) =>
          l.tried ? [{ side: side as 0 | 1, player: men[i]!.player, ...l }] : [],
        );
      } catch {
        /* no draw fits so few tackles: allow one more try that fails */
      }
  });
}
