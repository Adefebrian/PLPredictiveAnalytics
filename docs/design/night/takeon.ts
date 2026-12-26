/**
 * Taking a man on: how a man with the ball goes past the one in front of him.
 *
 * The figures come from 52 real ones in SkillCorner's open tracking data: the man on the ball comes
 * in at 4.8 metres a second and slows to 4.2, the other backs off and comes to 2.2 metres, they are
 * 1.6 metres apart when he goes past, and a second later he runs 5.3 with 4.3 metres between them.
 * Who tries it, how often, and how often it comes off is the forecast's (data/takeons.json).
 */
type V2 = { x: number; z: number };
/** How he does it: a drop of the shoulder, a sharp cut, a foot round the ball, or the ball knocked past and a race. */
export type Trick = "feint" | "cut" | "step" | "push";
export const TRICKS: readonly Trick[] = ["feint", "cut", "step", "push"];
/** One of them, in one spell on the ball. `far`: metres he runs with it. `after`: seconds between going past and playing it. `out`: the side he goes past, +1 to the left of his run. */
export type Past = { trick: Trick; far: number; after: number; out: 1 | -1 };
/** How often a man tries it in this match, and how often it comes off. */
export type Take = { side: 0 | 1; player: string; tried: number; won: number };
/** What a man is like at it, in standard deviations from others in his place. */
export type Gift = { take?: number; past?: number; hold?: number; cross?: number; long?: number; box?: number; air?: number; press?: number; /** Keepers. */ sweep?: number; launch?: number; throws?: number; claim?: number; punch?: number };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v)), ease = (t: number) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); }, bump = (t: number, w: number) => Math.exp(-((t / w) ** 2));
/** Metres to the side he ends up from the line he came in on. */
export const ASIDE: Record<Trick, number> = { feint: 0.95, cut: 1.25, step: 0.95, push: 1.05 };
/** Seconds before he is level with the other man that the ball is played past him. */
export const TOUCH = 0.36;
const PACE = 4.35;

/** Where the spell has to begin, and how long it takes, so that he can go past somebody in it. */
export function ghost(B: Past, from: [number, number], to: [number, number], keep: number): { from: [number, number]; s: number; bend: number; once: boolean } {
  let dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy); if (l < 1.2) { dx = 1; dy = to[1] > 34 ? -0.25 : 0.25; l = Math.hypot(dx, dy); }
  const far = Math.min(15, B.far + keep * 3), w = ASIDE[B.trick], ux = dx / l, uy = dy / l, x = to[0] - ux * far - uy * w * B.out, y = to[1] - uy * far + ux * w * B.out; // the side is seen along the run
  return { from: [clamp(x, 3, 102), clamp(y, 2.5, 65.5)], s: Math.max(1.5, B.far / PACE + 0.12), bend: 0, once: false };
}

type Run = { d: V2; n: V2; L: number; W: number; at: number; span: number; sum: Float64Array };
const runs = new WeakMap<object, Run>(), N = 64;
type Spell = { from: V2; to: V2; recv: number; free: number; past?: Past };
/** His run, worked out once: which way, how far, and when he is level with the other man. */
function run(q: Spell): Run {
  const had = runs.get(q); if (had && had.span === q.free - q.recv) return had; const B = q.past!, cx = q.to.x - q.from.x, cz = q.to.z - q.from.z, c = Math.hypot(cx, cz) || 1, W = Math.min(ASIDE[B.trick], c * 0.4), a = Math.asin(W / c) * B.out, cs = Math.cos(a), sn = Math.sin(a), ux = cx / c, uz = cz / c;
  const d = { x: ux * cs - uz * sn, z: uz * cs + ux * sn }, n = { x: d.z * B.out, z: -d.x * B.out }, span = Math.max(0.6, q.free - q.recv), at = Math.max(span * 0.45, span - B.after), sum = new Float64Array(N + 1);
  const v = (t: number) => (0.72 + 0.28 * ease(t / 0.55)) * (1 - 0.09 * bump(t - at + 0.45, 0.24) + 0.24 * ease((t - at + 0.2) / 0.5)); for (let i = 0; i < N; i++) sum[i + 1] = sum[i]! + v(((i + 0.5) / N) * span); const all = sum[N]!; for (let i = 0; i <= N; i++) sum[i]! /= all;
  const r = { d, n, L: Math.sqrt(Math.max(0.01, c * c - W * W)), W, at, span, sum }; runs.set(q, r); return r;
}
/** When he is level with the other man. */
export const levelAt = (q: Spell) => q.recv + run(q).at;
const along = (r: Run, t: number) => { const f = clamp(t / r.span, 0, 1) * N, i = Math.min(N - 1, Math.floor(f)); return r.L * (r.sum[i]! + (r.sum[i + 1]! - r.sum[i]!) * (f - i)); };
/** To the side: a little the wrong way first, then past. */
const aside = (r: Run, trick: Trick, t: number) => r.W * ease((t - r.at + 0.62) / 0.88) - (trick === "feint" ? 0.2 : trick === "push" ? 0.12 : trick === "step" ? 0.08 : 0) * bump(t - r.at + 0.72, 0.2);
/** Where he is at a moment of that spell. */
export function manAt(q: Spell, time: number): V2 { const r = run(q), t = time - q.recv, s = along(r, t), o = aside(r, q.past!.trick, t); return { x: q.from.x + r.d.x * s + r.n.x * o, z: q.from.z + r.d.z * s + r.n.z * o }; }
/** Metres the other man is in front of him, by seconds before (-) and after he is level; and how far he is on the side the ball goes. */
const GAP: [number, number, number][] = [[-2.6, 5, 0], [-1.5, 3, -0.05], [-1, 2.4, -0.08], [-0.6, 1.95, -0.22], [-0.3, 1.3, -0.45], [0, 0.12, -0.68], [0.4, -1.65, -1.15], [0.9, -2.95, -1.2]];
/** Where the man he takes on is: he backs off in front of him, goes the wrong way, and is passed. */
export function foeAt(q: Spell, time: number): V2 {
  const r = run(q), t = time - q.recv - r.at, k = Math.max(0, Math.min(GAP.length - 2, GAP.findLastIndex((g) => t >= g[0]))), a = GAP[k]!, b = GAP[k + 1]!, u = ease((t - a[0]) / (b[0] - a[0])) * 0.4 + clamp((t - a[0]) / (b[0] - a[0]), 0, 1) * 0.6, s = along(r, time - q.recv) + a[1] + (b[1] - a[1]) * u + Math.min(0, time - q.recv) * PACE * 0.6, o = a[2] + (b[2] - a[2]) * u;
  return { x: q.from.x + r.d.x * s + r.n.x * o, z: q.from.z + r.d.z * s + r.n.z * o };
}
/** When the ball is touched in it, as shares of the spell: short touches on the way in, the one that goes past him, and then after it. */
export function touchesOf(q: Spell): number[] {
  const r = run(q), key = r.at - TOUCH, out = [0], first = key - (q.past!.trick === "step" ? 0.78 : 0.5), n = Math.max(0, Math.round(first / 0.46)); for (let i = 1; i <= n; i++) out.push((first * i) / n); if (n && first < 0.2) out.pop();
  out.push(key); let t = key + (q.past!.trick === "push" ? 0.92 : 0.6); while (t < r.span - 0.28) { out.push(t); t += 0.5; } out.push(r.span); return out.filter((v, i) => !i || v - out[i - 1]! > 0.12 || i === out.length - 1).map((v) => clamp(v / r.span, 0, 1));
}
export const keyTouch = (q: Spell) => levelAt(q) - TOUCH;
/** The way the ball goes past the other man, and the way he is sent first. */
export const sidesOf = (q: Spell) => { const r = run(q); return { go: Math.atan2(r.d.x * 0.8 + r.n.x * 0.6, r.d.z * 0.8 + r.n.z * 0.6), out: r.n, way: r.d }; };

/** One that suits the man, the place and the grass in front of him. `u`: three draws. */
export function pickPast(role: string, gift: Gift, open: number, wide: number, u: readonly [number, number, number], out: 1 | -1): Past {
  const flank = role === "W" || role === "FB", like: [Trick, number][] = [["feint", 1.1 + 0.2 * (gift.hold ?? 0)], ["cut", (flank ? 1.1 : 0.8) + 0.25 * (gift.past ?? 0)], ["step", (role === "W" ? 0.9 : role === "CF" || role === "AM" ? 0.5 : 0.15) * (1 + 0.6 * Math.max(0, gift.take ?? 0))], ["push", open > 11 ? (flank ? 1.1 : 0.45) + 0.35 * Math.max(0, gift.take ?? 0) : 0]];
  let a = u[0] * like.reduce((s, l) => s + Math.max(0, l[1]), 0), trick: Trick = "feint"; for (const [t, w] of like) { a -= Math.max(0, w); if (a <= 0) { trick = t; break; } } void wide;
  return { trick, far: trick === "push" ? 11 + u[1] * 2 : 8.8 + u[1] * 2.4, after: trick === "push" ? 1.05 : 0.72 + u[2] * 0.2, out };
}
