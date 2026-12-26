/**
 * The decision of the man on the ball: whom to pass to. The weights are learned from real passes (data/choices.json,
 * scripts/data/choices.ts); this file holds what he looks at and how he chooses. Metres in his own measure: his goal at
 * x = 0, the other at 105, y from 0 to 68.
 */
import CHOICES from "../../../data/choices.json";

export type Spot = { x: number; y: number; keeper?: boolean; /** How fast he moves, metres a second, where it is known. */ vx?: number; vy?: number; /** The man the ball has just come from. */ gave?: boolean };
export const NAMES = ["distance", "distance squared", "very near", "forward", "far forward", "back", "back under pressure", "lane to 1 m", "lane to 3 m", "lane to 6 m", "long over the top", "free to 2 m", "free to 5 m", "free to 10 m", "keeper", "across", "running on", "coming for it", "gave it"] as const;
/** How far the nearest opponent is from the straight way between two men. Those behind the passer or at the receiver's back do not count. */
export function lane(a: Spot, b: Spot, foes: readonly Spot[]): number {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1; let best = 99;
  for (const f of foes) { const u = ((f.x - a.x) * dx + (f.y - a.y) * dy) / l2; if (u < 0.06 || u > 0.96) continue; best = Math.min(best, Math.hypot(f.x - a.x - u * dx, f.y - a.y - u * dy)); }
  return best;
}
export const freedom = (b: Spot, foes: readonly Spot[]): number => { let d = 99; for (const f of foes) d = Math.min(d, Math.hypot(f.x - b.x, f.y - b.y)); return d; };
export function features(me: Spot, to: Spot, foes: readonly Spot[]): number[] {
  const d = Math.hypot(to.x - me.x, to.y - me.y), f = to.x - me.x, c = lane(me, to, foes), o = freedom(to, foes), close = freedom(me, foes) < 2.5 ? 1 : 0;
  return [d / 10, (d / 10) ** 2 / 10, d < 5 ? 1 : 0, Math.max(0, Math.min(f, 12)) / 10, Math.max(0, f - 12) / 10, Math.max(0, -f) / 10, (Math.max(0, -f) / 10) * close, Math.min(c, 1), Math.min(c, 3), Math.min(c, 6), d > 24 && c < 2 ? 1 : 0, Math.min(o, 2), Math.min(o, 5), Math.min(o, 10) / 10, to.keeper ? 1 : 0, Math.abs(to.y - me.y) / 10, Math.max(0, Math.min(8, to.vx ?? 0)) / 4, Math.max(-6, Math.min(6, -((to.vx ?? 0) * (to.x - me.x) + (to.vy ?? 0) * (to.y - me.y)) / Math.max(1, d))) / 4, to.gave ? 1 : 0];
}
const W = NAMES.map((n) => (CHOICES.weights as Record<string, number>)[n]!);
/** How good a pass looks to a real player, on the scale the model was fitted on: a difference of 1 makes it e times as likely. */
export const looks = (me: Spot, to: Spot, foes: readonly Spot[]): number => features(me, to, foes).reduce((s, v, i) => s + v * W[i]!, 0);

export type Link = Spot & { i: number };
/** How many men the ball goes through on its way, for a near end and for one far up the pitch. */
const LENGTHS = [[0.3, 0.4, 0.2, 0.1, 0], [0.06, 0.24, 0.34, 0.24, 0.12]] as const, LEAD = 0.9;
/**
 * The way from one man to another through the rest of the side. Whole moves are drawn pass by pass from the learned
 * choices, leaning towards the end of the move; the lean is taken out again when one of them is kept (importance
 * sampling), in proportion to how likely its last man was to find that end. So every pass is one a real player would
 * look for, and the ball still arrives where the forecast needs it.
 */
export function route(from: Link, end: Link, most: number, around: (x: number, y: number) => { mates: Link[]; foes: Spot[] }, not: (i: number) => boolean, /** Ways that proved to be closed. */ shut: (a: number, b: number) => boolean, rand: () => number, /** How much more, or less, his side looks for this man than for others in his place. */ like: (i: number) => number = () => 0): Link[] {
  const pickOf = (w: number[]) => { const m = Math.max(...w), e = w.map((v) => Math.exp(v - m)); let r = rand() * e.reduce((a, b) => a + b, 0); for (let i = 0; i < e.length; i++) { r -= e[i]!; if (r <= 0) return i; } return e.length - 1; };
  const sum = (w: number[]) => { const m = Math.max(...w); return m + Math.log(w.reduce((a, v) => a + Math.exp(v - m), 0)); }, gap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y), far = Math.min(1, Math.max(0, (gap(from, end) - 18) / 22)), often = LENGTHS[0].map((v, i) => v * (1 - far) + LENGTHS[1][i]! * far).slice(0, most);
  const moves: Link[][] = [], worth: number[] = [];
  for (let k = 0; k < 48; k++) {
    let me = from, r = rand() * often.reduce((a, b) => a + b, 0), n = 0, w = 0; while (n < most - 1 && (r -= often[n]!) > 0) n++; const move: Link[] = [];
    for (let s = 0; s <= n; s++) { const v = around(me.x, me.y), l = v.mates.filter((m) => m.i !== me.i && m.i !== end.i && !not(m.i) && !shut(me.i, m.i)); if (!l.length) break;
      const u = l.map((m) => looks(me, m, v.foes) + like(m.i)), lean = l.map((m, j) => u[j]! + (LEAD * (gap(me, end) - gap(m, end))) / 10), j = pickOf(lean); w += u[j]! - sum(u) - (lean[j]! - sum(lean)); me = l[j]!; move.push(me); }
    if (!move.length || (shut(me.i, end.i) && k < 40)) continue; const v = around(me.x, me.y), u = looks(me, end, v.foes) + like(end.i), rest = v.mates.filter((m) => m.i !== me.i && m.i !== end.i).map((m) => looks(me, m, v.foes) + like(m.i)); moves.push(move); worth.push(w + u - sum([...rest, u]));
  }
  return moves.length ? moves[pickOf(worth)]! : [];
}
