/**
 * What a man without the ball decides: whether to run, and which way. The weights are learned from 3,064 labelled runs in
 * six real matches (data/runs.json, scripts/data/runs.ts); this file holds what he looks at. Metres in his own measure: his
 * goal at x = 0, the other at 105, y from 0 to 68.
 */
import RUNS from "../../../data/runs.json";
import { freedom, looks, type Spot } from "./choose.ts";

/** Beyond the ball or the last line; out to the side or round a man; back towards the ball; into the box for a cross. */
export const KINDS = ["go", "wide", "short", "box"] as const;
export type Kind = (typeof KINDS)[number];
/** Roles that run alike. */
export const GROUPS = ["CB", "FB", "DM", "CM", "AM", "W", "CF"] as const;
export type Group = (typeof GROUPS)[number];
export const LOOKS = ["one", "ahead", "level", "far", "far squared", "to the last line", "ball upfield", "carrier's time", "carrier's time, ahead", "room ahead", "free", "wide", "ball on his side", "length of the spell", "just won"] as const;
export type Sight = { /** The man on the ball. */ ball: Spot; foes: readonly Spot[]; /** The last opponent but one. */ line: number; /** Metres to the opponent nearest the ball. */ time: number; /** Seconds the man on the ball will keep it. */ keeps: number; /** Seconds since his side won it. */ since: number };
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Metres straight ahead of him before an opponent is in the way. */
export const roomAhead = (m: Spot, foes: readonly Spot[]): number => { let d = 15; for (const f of foes) { const a = f.x - m.x; if (a > 0 && a < d && Math.abs(f.y - m.y) < 1.5 + a * 0.25) d = a; } return d; };
export const lastLine = (foes: readonly Spot[]): number => { let a = 0, b = 0; for (const f of foes) if (f.x > a) { b = a; a = f.x; } else if (f.x > b) b = f.x; return b; };
export function views(m: Spot, s: Sight, group: Group): Float64Array {
  const ahead = clamp((m.x - s.ball.x) / 10, -3, 4), d = Math.min(5, Math.hypot(m.x - s.ball.x, m.y - s.ball.y) / 10), time = Math.min(8, s.time) / 4, out = m.y >= 34 ? 1 : -1, v = new Float64Array(LOOKS.length + GROUPS.length);
  v.set([1, ahead, Math.exp(-((ahead / 0.8) ** 2)), d, d * d * 0.2, clamp((s.line - m.x) / 10, -0.5, 4), s.ball.x / 35, time, ahead > 0.3 ? time : 0, roomAhead(m, s.foes) / 10, Math.min(10, freedom(m, s.foes)) / 10, Math.abs(m.y - 34) / 10, (out * clamp(s.ball.y - 34, -30, 30)) / 10, Math.log(0.3 + Math.min(6, s.keeps)), s.since < 4 ? 1 : 0]); v[LOOKS.length + GROUPS.indexOf(group)] = 1; return v;
}

/** How a man differs from others in his place, in the forecast's own numbers (data/traits.json): 0.69 is twice as often, -0.69 half. */
export type Trait = { /** Goes beyond the line. */ run: number; /** Stays wide and crosses. */ wide: number; /** Is looked for and sets others up. */ hub: number; /** Takes men on. */ carry: number; /** Tackles. */ bite: number; /** Reads the pass. */ read: number };
export type Traits = Record<string, Trait>;
/** How much more his side looks for him: on the scale of the pass model, so 0.69 is twice as likely. The trait is drawn in towards the average by what is known of him, and half of what he does on the ball is settled by the forecast's own events, so it has to count for more here. */
export const sought = (he: Trait): number => 2.6 * he.hub;
/** Where he likes to be when his side has the ball, against others in his place: metres forward, metres outward. */
export const leans = (he: Trait): readonly [number, number] => [clamp(4 * he.run, -2.5, 2.5), clamp(6 * he.wide, -3.5, 3.5)];
export const CALM: Trait = { run: 0, wide: 0, hub: 0, carry: 0, bite: 0, read: 0 };
/** The places of our formations, in the groups the runs were learned for. */
export const GROUP_OF: Record<string, Group> = { LCB: "CB", CB: "CB", LB: "FB", LWB: "FB", DM: "DM", LDM: "DM", LM: "CM", AM: "AM", LW: "W", LF: "W", CF: "CF" };
const WEIGHTS = KINDS.map((k) => (RUNS.weights as Record<string, number[]>)[k]!), SHAPES = RUNS.runs as unknown as Record<string, [number, number, number, number][]>;
/** The chance that he sets off now, for each kind of run. */
export function chances(m: Spot, s: Sight, group: Group, he: Trait): number[] {
  const v = views(m, s, group), own = [1.15 * he.run, 1.15 * he.wide, he.hub, 1.15 * he.run]; return WEIGHTS.map((w, k) => { let u = own[k]!; for (let i = 0; i < v.length; i++) u += w[i]! * v[i]!; return 1 / (1 + Math.exp(-u)); });
}
export type Run = { x: number; y: number; /** Seconds. */ takes: number; waits: number };
/** Three runs that real men of his place made; he takes the one that ends with the most room. `r` holds three numbers from 0 to 1. */
export function runFrom(m: Spot, s: Sight, group: Group, kind: number, mates: readonly Spot[], r: readonly number[]): Run {
  const l = SHAPES[`${group}:${KINDS[kind]}`] ?? SHAPES[`CM:${KINDS[kind]}`]!, out = m.y >= 34 ? 1 : -1; let best: Run | null = null, top = -1e9;
  for (const u of r) { const q = l[Math.min(l.length - 1, Math.floor(u * l.length))]!, x = clamp(m.x + q[0], 3, 103), y = clamp(m.y + q[1] * out, 2, 66), e = { x, y }; let crowd = 99; for (const o of mates) crowd = Math.min(crowd, Math.hypot(o.x - x, o.y - y));
    const worth = Math.min(9, freedom(e, s.foes)) + 0.6 * Math.min(8, crowd) - 0.8 * Math.max(0, x - s.line - 3); if (worth > top) { top = worth; best = { x, y, takes: q[2], waits: clamp(q[3], 0, 1.2) }; } }
  return best!;
}
const STEPS: readonly (readonly [number, number])[] = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.cos((k * Math.PI) / 4) * 3.2, Math.sin((k * Math.PI) / 4) * 3.2] as const), [-5.5, 0], [0, 5.5], [0, -5.5]];
/** A few steps to where the man on the ball can see him: from his place in the side, never far from it. */
export function open(place: Spot, ball: Spot, foes: readonly Spot[], mates: readonly Spot[], had: readonly [number, number]): readonly [number, number] {
  let best = STEPS[0]!, top = -1e9; for (const q of STEPS) { const e = { x: clamp(place.x + q[0], 2, 103), y: clamp(place.y + q[1], 2, 66) }; let crowd = 0; for (const o of mates) crowd += Math.max(0, 7 - Math.hypot(o.x - e.x, o.y - e.y)) * 0.22;
    const worth = 0.8 * looks(ball, e, foes) - (q[0] ** 2 + q[1] ** 2) * 0.016 - crowd + (Math.hypot(q[0] - had[0], q[1] - had[1]) < 0.5 ? 0.3 : 0); if (worth > top) { top = worth; best = q; } } return best;
}
