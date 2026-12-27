/**
 * One possible season as a thing you can stand in at any moment: after n results, or
 * in the middle of the matches that kicked off together. Everything here is arithmetic
 * on the scores; the chances are the ones the season file gives after each day.
 */
import type { Walk, WalkMatch } from "../lib/data.ts";

export type Now = { pts: number[]; gf: number[]; ga: number[]; place: number[] };
/** Matches [n, to) are being played and stand at minute `m`. */
export type Live = { to: number; m: number };
export type Run = ReturnType<typeof createRun>;

export function createRun(W: Walk) {
  const M = W.matches,
    ix = new Map(W.slugs.map((s, i) => [s, i])),
    D = W.days.length - 1,
    league = new Map<string, 0 | 1>();
  for (const m of M) {
    league.set(m.h, m.c);
    league.set(m.a, m.c);
  }
  const leagues = [0, 1].map((c) => W.slugs.map((_, i) => i).filter((i) => league.get(W.slugs[i]!) === c));
  /** The last day that is over once n results are in. */ const dayOf = (n: number) => {
    let d = 0;
    while (d < D && W.days[d + 1]!.played <= n) d++;
    return d;
  };
  /** The day the next result belongs to. */ const nextDay = (n: number) => Math.min(D, dayOf(n) + 1);
  const span = (d: number): [number, number] => [d ? W.days[d - 1]!.played : 0, W.days[d]!.played];
  /** Where the matches end that kick off together with match n. */ const together = (n: number) => {
    let e = n;
    while (e < M.length && M[e]!.k === M[n]!.k) e++;
    return e;
  };
  const at = (m: WalkMatch, t: number): [number, number] => {
    let h = 0,
      a = 0;
    for (const g of m.g) if (g[0] <= t) g[1] ? a++ : h++;
    return [h, a];
  };
  const table = (n: number, live: Live | null): Now => {
    const d = dayOf(n),
      v = W.days[d]!.v,
      t: Now = {
        pts: v.map((x) => x[1]!),
        gf: v.map((x) => x[2]!),
        ga: v.map((x) => x[3]!),
        place: v.map((x) => x[0]!),
      },
      from = W.days[d]!.played,
      to = live ? live.to : n;
    if (to <= from) return t;
    for (let i = from; i < to; i++) {
      const m = M[i]!,
        [h, a] = i < n ? m.s : at(m, live!.m),
        x = ix.get(m.h)!,
        y = ix.get(m.a)!;
      t.gf[x]! += h;
      t.ga[x]! += a;
      t.gf[y]! += a;
      t.ga[y]! += h;
      t.pts[x]! += h > a ? 3 : h === a ? 1 : 0;
      t.pts[y]! += a > h ? 3 : h === a ? 1 : 0;
    }
    // the league's own order: points, goal difference, goals scored; level clubs keep yesterday's order
    for (const L of leagues)
      [...L]
        .sort(
          (x, y) =>
            t.pts[y]! - t.pts[x]! ||
            t.gf[y]! - t.ga[y]! - t.gf[x]! + t.ga[x]! ||
            t.gf[y]! - t.gf[x]! ||
            v[x]![0]! - v[y]![0]!,
        )
        .forEach((c, k) => {
          t.place[c] = k + 1;
        });
    return t;
  };
  const clubDays = (slug: string) =>
    W.days.flatMap((_, d) => {
      if (!d) return [];
      const [a, b] = span(d);
      for (let i = a; i < b; i++) if (M[i]!.h === slug || M[i]!.a === slug) return [{ d, i }];
      return [];
    });
  return { W, M, D, ix, league, dayOf, nextDay, span, together, at, table, clubDays };
}

/** The season that opens when nobody has chosen one: the most ordinary of them. An address without a season means this one. */
export const FIRST = 0;
/** The choice made at the start, as the address keeps it. */
export type Choice = {
  mode: "walk" | "end";
  season: number;
  club: string | null;
  at: number;
  /** The end of the season as the forecast sees it. Only an address that names a simulated season shows how that one ends. */ forecast?: boolean;
};
export const read = (path = location.pathname, q = new URLSearchParams(location.search)): Choice => ({
  mode: path.startsWith("/season/end") ? "end" : "walk",
  season: Math.max(0, Number(q.get("season") ?? FIRST) || 0),
  club: q.get("club"),
  at: Math.max(0, Number(q.get("at")) || 0),
  forecast: path.startsWith("/season/end") && !q.has("season"),
});
export const href = (c: Partial<Choice> & { mode: "walk" | "end" }) => {
  const q = new URLSearchParams();
  if (c.club) q.set("club", c.club);
  if (c.season != null && (c.mode === "end" ? !c.forecast : c.season !== FIRST)) q.set("season", String(c.season));
  if (c.mode === "walk" && c.at) q.set("at", String(c.at));
  const s = q.toString();
  return `/season/${c.mode}${s ? `?${s}` : ""}`;
};
export const matchHref = (id: string, c: Choice, view?: "2d" | "report") => {
  const q = new URLSearchParams({ season: String(c.season) });
  if (c.club) q.set("club", c.club);
  if (view) q.set("view", view);
  return `/match/${id}?${q}`;
};
