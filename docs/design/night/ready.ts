/** Makes a drawn match ready to be staged: which shape each side starts in, who stands where in it, and when it changes. */
import { course, known, placesOf, seat, stateOf, type About, type Chance, type Seat, type Shape } from "./forms.ts";
import type { Ev, Sub, Work } from "./match.ts";
export type Sheet = Seat & { on?: number; off?: number; tackles_won?: number; interceptions?: number };
/** The forecast gives a chance to every shape. The one drawn has to fit the men the same draw picked: five defenders do not play in a back four. */
const fitting = (men: Seat[], chances: Chance[]): Chance[] => {
  const D = men.filter((m) => m.position === "Defender").length,
    F = men.filter((m) => m.position === "Forward").length;
  return chances
    .filter((c) => known(c.formation))
    .map((c) => {
      const l = placesOf(c.formation),
        d = l.filter((s) => s.line === "D").length,
        f = l.filter((s) => s.line === "F").length;
      return { ...c, p: c.p * Math.exp(-1.6 * Math.abs(d - D) - 0.35 * Math.abs(f - F)) };
    });
};
export function ready(o: {
  events: Ev[];
  lineups: { home: Sheet[]; away: Sheet[] };
  formations: { home: Chance[]; away: Chance[] };
  about: (name: string) => About;
  seed: number;
}): { eleven: [Seat[], Seat[]]; forms: [Shape[], Shape[]] } {
  const side = (s: "home" | "away", k: number) => {
    const men = o.lineups[s]
        .filter((p) => !p.on)
        .slice(0, 11)
        .map((p) => ({ player: p.player, position: p.position })),
      forms = course(fitting(men, o.formations[s]), stateOf(o.events, s), o.seed * 2 + k);
    return { men: seat(men, forms[0]!.shape, o.about), forms };
  };
  const h = side("home", 0),
    a = side("away", 1);
  return { eleven: [h.men, a.men], forms: [h.forms, a.forms] };
}

/** Who replaces whom. The forecast says so itself where it can; otherwise a man who comes on takes the place of one who leaves at that minute, of his own position first. */
export function subsOf(
  lineups: { home: Sheet[]; away: Sheet[] },
  events: Ev[],
  drawn?: {
    home: { t: number; off: string; on: string; reason?: "tactical" | "injury" }[];
    away: { t: number; off: string; on: string; reason?: "tactical" | "injury" }[];
  },
): Sub[] {
  return (["home", "away"] as const)
    .flatMap((s, side): Sub[] => {
      if (drawn?.[s]) return drawn[s].map((q) => ({ ...q, side: side as 0 | 1 }));
      const sent = new Set(events.filter((e) => e.type === "red" && e.side === s).map((e) => e.player)),
        left = lineups[s].filter((p) => (p.off ?? 90) < 90 && !sent.has(p.player));
      return lineups[s]
        .filter((p) => p.on)
        .map((p): Sub | null => {
          const at = left.filter((q) => Math.abs((q.off ?? 90) - p.on!) < 0.01),
            q = at.find((x) => x.position === p.position) ?? at[0];
          if (!q) return null;
          left.splice(left.indexOf(q), 1);
          return { t: p.on!, side: side as 0 | 1, off: q.player, on: p.player };
        })
        .filter((x) => x !== null);
    })
    .sort((a, b) => a.t - b.t);
}

/** Tackles won and passes cut out in 90 minutes by position, over the 1,527 drawn matches that count them. */
const USUAL: Record<string, [number, number]> = {
  Goalkeeper: [0, 0],
  Defender: [0.95, 1.1],
  Midfielder: [1.1, 0.87],
  Forward: [0.6, 0.43],
};
/** Every tackle won and every pass cut out in this match, man by man, as the forecast drew them. A match drawn without those counts gets the usual number, and says so. */
export function worksOf(lineups: { home: Sheet[]; away: Sheet[] }, seed = 7): Work[] {
  const counted = [...lineups.home, ...lineups.away].some(
    (p) => p.tackles_won !== undefined || p.interceptions !== undefined,
  );
  let a = (seed * 9301 + 49297) | 0;
  const roll = () => {
    a = (Math.imul(a, 1103515245) + 12345) & 0x7fffffff;
    return a / 0x7fffffff;
  };
  const often = (mean: number) => {
    let n = 0,
      p = Math.exp(-mean),
      u = roll(),
      c = p;
    while (u > c && n < 9) {
      n++;
      p *= mean / n;
      c += p;
    }
    return n;
  };
  return (["home", "away"] as const).flatMap((s, side) =>
    lineups[s].flatMap((p) =>
      (["tackle", "cut"] as const).flatMap((kind, j) =>
        Array.from(
          {
            length: Math.round(
              counted
                ? ((kind === "tackle" ? p.tackles_won : p.interceptions) ?? 0)
                : often((USUAL[p.position]?.[j] ?? 0) * (((p.off ?? 90) - (p.on ?? 0)) / 90)),
            ),
          },
          (): Work => ({ side: side as 0 | 1, player: p.player, kind, counted }),
        ),
      ),
    ),
  );
}

/** Take-ons drawn for one match, from data/takeons.json: who tries to go past a man, how often, and how often it comes off. */
export type TakeOns = {
  matches: Record<
    string,
    Record<
      "home" | "away",
      Record<
        string,
        { mean: number; low: number; high: number; any: number; success: number; tried: number; won: number }
      >
    >
  >;
};
export const takeonsOf = (
  file: TakeOns,
  id: string | number,
): { side: 0 | 1; player: string; tried: number; won: number }[] =>
  (["home", "away"] as const).flatMap((s, side) =>
    Object.entries(file.matches[String(id)]?.[s] ?? {})
      .filter(([, v]) => v.tried > 0)
      .map(([player, v]) => ({ side: side as 0 | 1, player, tried: v.tried, won: v.won })),
  );
