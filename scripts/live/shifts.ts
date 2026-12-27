// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/** How far a live forecast is from its base, for live.json. */
import type { Award, Bracket, FixtureForecast, Prob, SeasonForecast } from "../../contracts/forecast.ts";
import type { ClubEvent, LiveShifts, Shift } from "../../contracts/live.ts";

export type Folder = { season: SeasonForecast; fixtures: FixtureForecast[]; awards: Award[]; bracket: Bracket };

/**
 * A difference worth telling: beyond four standard errors of two simulations of `n` seasons, and 0.3 points or a quarter
 * of the chance. The first live folder had learned nothing; without the first part 204 of its 4,003 chances looked moved.
 */
export const clear = (x: number, y: number, n: [number, number]) => {
  const p = (x + y) / 2,
    d = Math.abs(x - y);
  if (d <= 4 * Math.sqrt(p * (1 - p) * (1 / n[0] + 1 / n[1]))) return false;
  return d > 0.003 || (Math.min(x, y) > 1e-5 && Math.abs(Math.log(x / y)) > 0.25);
};
/** Match chances are worked out, not drawn, so any difference the reader can see counts. */
const exact = (x: number, y: number) => Math.abs(x - y) >= 0.0005;

export function shifts(base: Folder, live: Folder): LiveShifts {
  const n: [number, number] = [base.season.simulations, live.season.simulations];
  const shift = (b: number, l: number, by = (x: number, y: number) => clear(x, y, n)): Shift => ({
    base: b,
    live: l,
    clear: by(b, l),
  });
  const out: LiveShifts = { clubs: {}, fixtures: {}, awards: {}, bracket: {} };
  const clubs = new Map(base.season.clubs.map((c) => [c.slug, c]));
  for (const c of live.season.clubs) {
    const b = clubs.get(c.slug)!;
    const events = (Object.entries(c.events) as [ClubEvent, Prob][]).map(
      ([k, q]) => [k, shift(b.events[k]?.p ?? 0, q.p)] as const,
    );
    out.clubs[c.slug] = { ...Object.fromEntries(events), points: { base: b.points.mean, live: c.points.mean } };
  }
  const was = new Map(base.fixtures.map((f) => [f.id, f.forecast]));
  for (const f of live.fixtures) {
    const b = was.get(f.id);
    if (f.forecast && b)
      out.fixtures[f.id] = {
        home: shift(b.home, f.forecast.home, exact),
        draw: shift(b.draw, f.forecast.draw, exact),
        away: shift(b.away, f.forecast.away, exact),
      };
  }
  for (const w of live.awards) {
    const b = new Map(base.awards.find((x) => x.id === w.id)?.candidates.map((c) => [`${c.club}|${c.name}`, c.p]));
    out.awards[w.id] = Object.fromEntries(
      w.candidates.map((c) => [`${c.club}|${c.name}`, shift(b.get(`${c.club}|${c.name}`) ?? 0, c.p)]),
    );
  }
  for (const t of live.bracket.ties) {
    // A club can reach a tie on either side, never on both in one season: its chance to be in the tie is the sum.
    const whole = (sides: typeof t.sides | undefined) => {
      const m = new Map<string, { reach: number; win: number }>();
      for (const q of sides?.flat() ?? []) {
        const x = m.get(q.club);
        m.set(q.club, { reach: (x?.reach ?? 0) + q.reach, win: (x?.win ?? 0) + q.win });
      }
      return m;
    };
    const b = whole(base.bracket.ties.find((x) => x.id === t.id)?.sides);
    // Small play-off chances come from few weighted seasons and carry more noise than their size says.
    const tie = (x: number, y: number) => clear(x, y, n) && Math.abs(x - y) > 0.003;
    out.bracket[t.id] = Object.fromEntries(
      [...whole(t.sides)].map(([slug, q]) => [
        slug,
        { reach: shift(b.get(slug)?.reach ?? 0, q.reach, tie), win: shift(b.get(slug)?.win ?? 0, q.win, tie) },
      ]),
    );
  }
  return out;
}
