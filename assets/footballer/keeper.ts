/**
 * How a goalkeeper stops a ball, worked out as one movement from the set position until he stands again.
 *
 * Nothing is played back here. The ball says where the hands or the boot have to be. The legs push,
 * and from the moment the boots leave the grass the centre of his mass follows gravity alone. The body
 * is stretched exactly as far as the ball asks, comes down hands first, slides, and gets up over one knee.
 * Hands travel round the body, never through it. No drawing and no skeleton in this file: it gives joint
 * positions, so the match can ask where the ball in his hands is and the rig can dress it.
 *
 * Which save he chooses comes from 2,265 real ones (scripts/data/saves-study.py).
 */
import { at, ease } from "./maths.ts";

export type SaveKind = /** Into the stomach or the chest. */ "chest" | /** In front of or over the head. */ "high" | /** Down on one knee behind a low ball. */ "scoop" | /** A leg shot out along the grass. */ "foot" | /** On his feet, a step and the arms to the side. */ "reach" | /** Off his feet to the side. */ "dive";
export type P3 = { x: number; y: number; z: number };
export type Save = {
  key: number; kind: SaveKind; /** Hands that go to the ball. */ hands: 1 | 2; /** He keeps it. */ held: boolean; /** Seconds before the ball is met at which the movement begins. */ begin: number;
  /** Where he stands and how he moves at that moment, and the way he faces throughout. */ x: number; z: number; vx: number; vz: number; face: number;
  /** +1 the ball is on his left, -1 on his right. */ side: 1 | -1; /** The middle of the ball as it is met, or the point he falls short at. */ to: P3; /** The way the ball travels, length one. */ into: P3; /** Longer on the grass than he needs, in seconds: he has let it in. */ stays?: number;
};
type V = [number, number, number];
/** Joints in metres on the pitch. Pairs are left, right. */
export type SavePose = { pelvis: V; up: V; front: V; up1: V; front1: V; up2: V; front2: V; spine: V; spine1: V; spine2: V; neck: V; head: V; look: V; clav: [V, V]; shoulder: [V, V]; elbow: [V, V]; wrist: [V, V]; /** The way an elbow points. */ out: [V, V]; fingers: [V, V]; /** The way a palm looks. */ palm: [V, V]; hip: [V, V]; knee: [V, V]; ankle: [V, V]; ahead: [V, V]; toe: [V, V]; sole: [V, V]; ball: V; com: V };
export type SavePlay = { held: boolean; /** Fastest he moves, m/s. */ top: number; /** Seconds from the first frame to the last. */ seconds: number; begin: number; /** Seconds after the meeting at which he touches the grass; 0 when he stays up. */ lands: number; /** Seconds before the meeting at which the boots leave it. */ off: number; /** Speed at which he leaves it. */ leaves: number; frames: SavePose[]; /** Where he stands at the end. */ end: { x: number; z: number } };

const G = 9.81, HZ = 60, BALL = 0.11, PALM = 0.03, HAND = 0.085, UPPER = 0.286, FORE = 0.271, THIGH = 0.399, CALF = 0.397, ANKLE = 0.1;
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], mix = (a: V, b: V, w: number): V => [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w];
/** What is left of a when its part along the unit vector n is taken out. */
const off = (a: V, n: V): V => add(a, n, -dot(a, n)), spin = (v: V, n: V, a: number): V => { const c = Math.cos(a), s = Math.sin(a), k = dot(v, n) * (1 - c), x = cross(n, v); return [v[0] * c + x[0] * s + n[0] * k, v[1] * c + x[1] * s + n[1] * k, v[2] * c + x[2] * s + n[2] * k]; };
/** A smooth line through points in time that never overshoots and rests at both ends. */
type Key = [number, ...number[]];
const line = (keys: Key[]) => {
  const K = keys.filter((k, i) => !i || k[0] > keys[i - 1]![0] + 1e-6), n = K.length, D = K[0]!.length - 1, M = K.map((k, i) => Array.from({ length: D }, (_, d) => { if (!i || i === n - 1) return 0; const p = K[i - 1]!, q = K[i + 1]!, a = (k[d + 1]! - p[d + 1]!) / (k[0] - p[0]), b = (q[d + 1]! - k[d + 1]!) / (q[0] - k[0]); return a * b <= 0 ? 0 : (2 * a * b) / (a + b); }));
  return (t: number): number[] => { if (t <= K[0]![0]) return K[0]!.slice(1) as number[]; if (t >= K[n - 1]![0]) return K[n - 1]!.slice(1) as number[]; let i = 0; while (K[i + 1]![0] < t) i++; const a = K[i]!, b = K[i + 1]!, h = b[0] - a[0], u = (t - a[0]) / h, u2 = u * u, u3 = u2 * u; return Array.from({ length: D }, (_, d) => a[d + 1]! * (2 * u3 - 3 * u2 + 1) + M[i]![d]! * h * (u3 - 2 * u2 + u) + b[d + 1]! * (3 * u2 - 2 * u3) + M[i + 1]![d]! * h * (u3 - u2)); };
};
/** Two bones from a to a target: where the joint between them goes and how far the end gets. */
const limb = (a: V, target: V, l1: number, l2: number, pole: V): [V, V] => { const w = sub(target, a), d0 = len(w) || 1e-6, u = unit(w), d = at(d0, Math.abs(l1 - l2) + 0.05, (l1 + l2) * 0.995), x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)); let p = off(pole, u); if (len(p) < 1e-3) p = off([0.3, 0.1, 1], u); return [add(add(a, u, x), unit(p), y), add(a, u, d)]; };

/** A joint between a and b that would be in the grass rolls round the line between them, just as far as it has to. */
const above = (a: V, b: V, m: V, least: number): V => {
  const n = unit(sub(b, a)), c = add(a, n, dot(sub(m, a), n)), e = sub(m, c), r = len(e); if (m[1] >= least || r < 1e-4) return m; const up = off([0, 1, 0], n), A = len(up) * r; if (A < 1e-4) return m;
  const top = unit(up), now = Math.atan2(dot(cross(top, scaleOf(e, 1 / r)), n), dot(top, scaleOf(e, 1 / r))), wide = Math.acos(at((least - c[1]) / A, -1, 1)); return add(c, spin(top, n, at(now, -wide, wide)), r);
};
/** What a pose is made of, seen by the man himself: x to the side of the ball, y up, z the way he faces. Near is the side of the ball. */
type Shape = { /** Trunk tipped to the ball, forwards, and turned chest down round its own length. */ roll: number; pitch: number; turn: number; /** The back bent to the ball, forwards, and twisted. */ side: number; curl: number; twist: number };
type Foot = { /** On the grass: the ankle. */ put: V; /** In the air: the ankle from the hip, along the side, the trunk and the chest. */ free: V; air: number; toe: V; knee: V };
type Arm = { /** The wrist from the shoulder when it does nothing with the ball: outwards, up the chest, in front. */ free: V; ball: number; /** A hand on the grass. */ put?: V | undefined; prop?: number };

function trunk(pelvis: V, s: Shape) {
  let up: V = [Math.sin(s.roll) * Math.cos(s.pitch), Math.cos(s.roll) * Math.cos(s.pitch), Math.sin(s.pitch)]; up = unit(up); const front0 = unit(off([0, Math.abs(up[2]) > 0.9 ? -1 : 0, 1], up)), front = spin(front0, up, s.turn), right = (u: V, f: V) => cross(u, f);
  const lean = (u: V, f: V, k: number): [V, V] => { let a = u, b = f; const r0 = right(a, b); a = spin(a, r0, s.curl * k); b = spin(b, r0, s.curl * k); a = spin(a, b, -s.side * k); return [unit(a), unit(off(spin(b, a, s.twist * k), unit(a)))]; };
  const [up1, front1] = lean(up, front, 0.5), [up2, front2] = lean(up1, front1, 0.5), spine = add(pelvis, up, 0.12), spine1 = add(spine, up, 0.153), spine2 = add(spine1, up1, 0.153), neck = add(spine2, up2, 0.2);
  return { pelvis, up, front, up1, front1, up2, front2, spine, spine1, spine2, neck, r: right(up, front), r2: right(up2, front2) };
}
type Trunk = ReturnType<typeof trunk>;
/** Shares of the body's weight, and where in each part it sits. */
const weigh = (T: Trunk, head: V, S: [V, V], E: [V, V], W: [V, V], H: [V, V], K: [V, V], A: [V, V]): V => { let c: V = [0, 0, 0]; const put = (p: V, m: number) => { c = add(c, p, m); }; put(mix(T.pelvis, T.neck, 0.44), 0.43); put(head, 0.075); for (let i = 0; i < 2; i++) { put(mix(S[i]!, E[i]!, 0.45), 0.027); put(mix(E[i]!, W[i]!, 0.5), 0.022); put(mix(H[i]!, K[i]!, 0.42), 0.142); put(mix(K[i]!, A[i]!, 0.45), 0.0565); } return c; };

export function solveSave(s: Save, scale = 1): SavePlay {
  /* Everything below is seen by the man himself, the ball always on his near side. */
  const sn = Math.sin(s.face), cs = Math.cos(s.face), lat: V = [cs * s.side, 0, -sn * s.side], fwd: V = [sn, 0, cs], mine = (x: number, y: number, z: number): V => { const dx = x - s.x, dz = z - s.z; return [(dx * lat[0] + dz * lat[2]) / scale, y / scale, (dx * fwd[0] + dz * fwd[2]) / scale]; };
  const B = mine(s.to.x, s.to.y, s.to.z), I: V = unit([s.into.x * lat[0] + s.into.z * lat[2], s.into.y, s.into.x * fwd[0] + s.into.z * fwd[2]]), v0: V = [(s.vx * lat[0] + s.vz * lat[2]) / scale, 0, (s.vx * fwd[0] + s.vz * fwd[2]) / scale], h = B[1], bx = Math.max(0, B[0]), t0 = -s.begin, STAND = 0.3;
  const high = at((h - 0.3) / 1.6, 0, 1), diving = s.kind === "dive";

  /* 1. The plan: when he leaves the grass, how he lies in the air when he meets the ball, where he lands. */
  let drops = false, F = 0, alpha = 0, step = 0, meet: V = [0, 0.8, 0], leave: V = [0, 0.8, 0], rise = 0, jump = 0, reach = 0.6;
  const theta = 0.86 - 0.38 * high;
  if (diving) {
    const level = 0.31 + 0.4 * h, want = h - level, H = (a: number, r: number) => 0.63 * Math.cos(a) + r * Math.cos(a + 0.17), tilt = (r: number) => { let lo = 0.15, hi = 1.95; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (H(m, r) > want) lo = m; else hi = m; } return lo; }, room = (r: number) => bx - 0.63 * Math.sin(tilt(r)) - r * Math.sin(tilt(r) + 0.17);
    reach = s.hands === 1 ? 0.63 : 0.59; const total = room(reach) - STAND - 0.76 * Math.sin(theta); drops = total < 0.12;
    // A ball close to him is not dived for: he takes his own legs away and falls beside it, the arms bent as much as it asks.
    if (drops) while (reach > 0.3 && room(reach) < 0.16) reach -= 0.02;
    alpha = tilt(reach); meet = [room(reach), level, B[2] - 0.24]; const from = drops ? 0.66 : 0.12 + 0.76 * Math.cos(theta), dy = level - from, Fy = dy > 0 ? 0.85 * Math.sqrt((2 * dy) / G) : (Math.sqrt(0.36 - 2 * G * dy) - 0.6) / G;
    step = drops ? 0 : at((total - 0.55) * 0.6, 0, 0.42); F = at(Math.max(drops ? 0.17 : (total - step) / 2.9, Fy), 0.15, Math.max(0.15, Math.min(0.42, s.begin - 0.16)));
    leave = [drops ? meet[0] - at(meet[0] * 0.75, 0.05, 1.6 * F) : STAND + step + 0.76 * Math.sin(theta), from, meet[2] * 0.45];
  } else if (s.kind === "high" || s.kind === "reach") { jump = Math.max(0, h - 1.24 - 0.9); rise = Math.sqrt((2 * jump) / G); }

  /* 2. Lines in time. */
  const T = (k: number) => t0 + (-F - t0) * k, fall = diving ? (() => { const c = meet[1], v = (meet[1] - leave[1]) / F - (G * F) / 2; return at((v + Math.sqrt(Math.max(0, v * v + 2 * G * (c - 0.19)))) / G, 0.1, 0.8); })() : 0;
  const rest = diving ? fall + (s.held ? 1.05 : 0.5) + (s.stays ?? 0) : 0, end = diving ? rest + 1.3 : s.kind === "scoop" ? (s.held ? 1.45 : 1) : s.kind === "foot" ? 0.85 : 0.8 + rise;
  const lean = at((bx - 0.3) * 0.7, 0, 0.55), low = at((1 - h) / 0.7, 0, 1);
  const shape: Record<SaveKind, Key[]> = { // roll, pitch, turn, side, curl, twist
    dive: [[t0, 0, 0.2, 0, 0, 0.12, 0], [T(0.5), 0.12, 0.38, 0, 0.06, 0.2, 0], [-F, alpha * 0.46, 0.2, 0, 0.14, 0.05, 0.05], [0, alpha, 0.03, 0.12, 0.1, -0.02, 0.1], [fall, 1.5, 0, s.held ? 0.3 : 0.4, 0, s.held ? 0.3 : 0.14, 0], [rest, 1.5, 0, s.held ? 0.35 : 0.5, 0, s.held ? 0.42 : 0.2, 0], [rest + 0.34, 0.95, 0.3, 0.45, 0, 0.35, 0], [rest + 0.62, 0.26, 0.5, 0.1, 0, 0.25, 0], [rest + 0.95, 0, 0.3, 0, 0, 0.14, 0], [end, 0, 0.12, 0, 0, 0.05, 0]],
    chest: [[t0, 0, 0.2, 0, 0, 0.12, 0], [-0.05, lean * 0.4, 0.24, 0, 0, 0.16, 0], [0.16, lean * 0.3, 0.34, 0, 0, 0.34, 0], [end, 0, 0.1, 0, 0, 0.08, 0]],
    high: [[t0, 0, 0.2, 0, 0, 0.12, 0], [-rise - 0.02, lean * 0.3, 0.1, 0, 0, 0, 0], [0, lean * 0.5, 0.02, 0, 0.05, -0.06, 0], [rise + 0.2, 0, 0.2, 0, 0, 0.16, 0], [end, 0, 0.1, 0, 0, 0.06, 0]],
    scoop: [[t0, 0, 0.2, 0, 0, 0.12, 0], [0, 0.1, 0.78, 0, 0, 0.5, 0], [0.3, 0.06, 0.62, 0, 0, 0.55, 0], [end - 0.45, 0, 0.34, 0, 0, 0.25, 0], [end, 0, 0.1, 0, 0, 0.06, 0]],
    foot: [[t0, 0, 0.2, 0, 0, 0.12, 0], [0, 0.26, 0.4, 0, 0.12, 0.22, 0], [0.16, 0.24, 0.4, 0, 0.1, 0.2, 0], [end, 0, 0.2, 0, 0, 0.1, 0]],
    reach: [[t0, 0, 0.2, 0, 0, 0.12, 0], [-0.03, lean, 0.14 + 0.25 * low, 0, 0.16, 0.02 + 0.2 * low, 0.15 + 0.7 * lean], [0.12, lean * 0.95, 0.16 + 0.25 * low, 0, 0.12, 0.1 + 0.2 * low, 0.1 + 0.6 * lean], [end, 0, 0.12, 0, 0, 0.07, 0]],
  };
  const shapeAt = line(shape[s.kind]), formed = (t: number): Shape => { const [roll, pitch, turn, side, curl, twist] = shapeAt(t) as [number, number, number, number, number, number]; return { roll, pitch, turn, side, curl, twist }; };

  /* 3. Where the hips go while a boot carries them. */
  const footTo = at(bx - 0.03, 0.05, 1.22), sway = s.kind === "reach" ? Math.max(0, bx - 0.63 * Math.sin(lean) - 0.2 * Math.cos(lean) - 0.47) : s.kind === "foot" ? at(footTo - 0.78, -0.26, 0.4) /* his weight goes away from it, so that the leg can shoot out */ : at(bx, 0, 0.35), side = s.kind === "reach" ? at(sway + 0.36 - STAND, 0, 0.5) : 0;
  const sink = { dive: 0.8, chest: 0.8, high: 0.86, scoop: 0.5, foot: 0.5, reach: 0.82 - 0.26 * low }[s.kind];
  const tall = s.held ? 0.86 : 0.79; // with the ball in his arms he straightens up; without it he is set for the next one at once
  const hips = line(diving ? [[t0, 0, 0.79, 0]] : s.kind === "high" || s.kind === "reach" ? [[t0, 0, 0.79, 0], [-rise - 0.14, sway * 0.7, jump ? 0.7 : (0.79 + sink) / 2, 0.02], [-rise, sway * 0.9, jump ? 0.9 : sink, 0.05], [rise, sway, jump ? 0.9 : sink, 0.05], [rise + 0.16, sway, 0.78, 0.05], [end, sway, tall, 0.05]] : s.kind === "scoop" ? [[t0, 0, 0.79, 0], [-0.02, sway * 0.9, sink, 0.02], [0.34, sway, sink + 0.02, 0.05], [end - 0.4, sway, 0.72, 0.1], [end, sway, 0.86, 0.12]] : s.kind === "foot" ? [[t0, 0, 0.79, 0], [-0.01, sway, sink, 0], [0.1, sway, sink, 0], [end, sway + 0.05, tall, 0]] : [[t0, 0, 0.79, 0], [-0.03, sway, sink, 0.02], [0.14, sway, sink - 0.05, -0.05], [end, sway, tall, 0]]);

  /* 4. Boots. */
  let touched = 99, lie: V = [0, 0, 0]; // where the hips come to rest, known once he has landed
  const stood = (x: number, z: number): V => [x, ANKLE, z], swing = (t: number, a: number, b: number, from: V, to: V, lift: number): V => { const u = ease((t - a) / (b - a)), p = mix(from, to, u); return [p[0], p[1] + lift * Math.sin(Math.PI * at((t - a) / (b - a), 0, 1)), p[2]]; };
  const boots = (t: number): [Foot, Foot] => {
    const flat: V = [0.22, 0, 1], bent: V = [0.28, 0, 1], near: Foot = { put: stood(STAND, 0), free: [0.02, -0.76, 0], air: 0, toe: flat, knee: bent }, far: Foot = { put: stood(-STAND, 0), free: [0, -0.7, 0.1], air: 0, toe: [-0.22, 0, 1], knee: [-0.28, 0, 1] };
    if (diving) {
      const a = -F - 0.29 * at((s.begin - F) / 0.36, 0.5, 1), b = -F - 0.13 * at((s.begin - F) / 0.36, 0.5, 1); near.put = swing(t, a, b, stood(STAND, 0), stood(STAND + step, 0.1 + 0.1 * step), 0.05 + 0.08 * step); near.toe = [0.22 + 0.5 * ease((t - a) / (b - a)), 0, 1]; near.knee = [0.5, 0, 1]; if (drops) { near.put = mix(stood(STAND, 0), [leave[0] - 0.42, 0.075, 0.16], ease((t + F + 0.13) / 0.2)); near.toe = [0.5, 0, 1]; } else near.put[1] += 0.09 * ease((t + F + 0.08) / 0.08);
      far.put = [far.put[0], ANKLE + 0.09 * ease((t + F + 0.14) / 0.1), far.put[2]]; near.air = ease((t + F) / 0.1); far.air = ease((t + F + 0.05) / 0.16);
      // The leg he pushed off with stays long behind him; the other knee drives up and across, then lies in front.
      const f = line([[-F, 0, -0.74, 0.02], [0, -0.03, -0.44 - 0.12 * high, 0.24], [fall, -0.02, -0.52, 0.3], [rest, -0.05, -0.55, 0.32]])(t), n = line([[-F, 0.02, -0.78, -0.02], [0, 0, -0.77, -0.1], [fall, 0, -0.75, -0.02], [rest, 0, -0.72, 0]])(t); far.free = f as V; near.free = n as V;
      if (t > rest) { // the far boot first, then the knee under him, then the other boot
        const u = t - rest, X = lie[0] - 0.15, Z = lie[2]; if (u > 0) { far.put = stood(X - 0.24, Z + 0.56); far.air = 1 - ease((u - 0.02) / 0.3); far.toe = [-0.2, 0, 1]; far.knee = [-0.25, 0.3, 1]; const kneel: V = [X + 0.05, 0.075, Z - 0.08], up: V = stood(X + 0.24, Z + 0.4); near.put = u < 0.72 ? kneel : swing(u, 0.72, 1.02, kneel, up, 0.07); near.air = 1 - ease((u - 0.1) / 0.36); near.toe = mix([0.1, -0.9, 0.35], flat, ease((u - 0.74) / 0.24)); near.knee = mix([-0.8, 0.15, 1], [0.1, 0, 1], ease((u - 0.42) / 0.36)); }
      }
    } else if (s.kind === "foot") { // along the grass, the inside of the boot to the ball
      const w = ease((t + 0.24) / 0.22) * (1 - ease((t - 0.1) / 0.45)), goal: V = [footTo - 0.05, Math.max(0.09, h - 0.02), Math.max(-0.04, B[2] - 0.18)]; near.put = mix(stood(STAND, 0), goal, w); near.put[1] += 0.03 * Math.sin(Math.PI * w); near.toe = [0.22 + 1.6 * w, 0.25 * w, 1]; near.knee = [0.28 + 0.5 * w, 0.5 * w, 1]; far.knee = [-0.55, 0, 1]; far.put = swing(t, -0.26, -0.05, stood(-STAND, 0), stood(Math.min(-STAND, sway - 0.24), -0.06), 0.03);
      if (t > 0.1) { const back = stood(sway + 0.05 + STAND, 0); near.put = mix(goal, back, ease((t - 0.1) / 0.45)); far.put = swing(t, 0.45, 0.78, stood(Math.min(-STAND, sway - 0.24), -0.06), stood(sway + 0.05 - STAND, 0), 0.05); }
    } else {
      const go = s.kind === "reach" ? side : at(sway, 0, 0.4), a = Math.max(t0, -rise - 0.34), b = -rise - 0.12, x1 = STAND + go; near.put = go > 0.05 ? swing(t, a, b, stood(STAND, 0), stood(x1, 0.05), 0.05 + 0.06 * go) : stood(STAND, 0); if (go > 0.05) far.put = swing(t, rise + 0.22, rise + 0.52, stood(-STAND, 0), stood(sway - STAND, 0.02), 0.05);
      if (jump) { const w = ease((t + rise) / 0.08) * (1 - ease((t - rise + 0.05) / 0.08)); near.air = far.air = w; near.free = [0, -0.52, 0.3]; far.free = [0, -0.78, -0.02]; for (const q of [near, far]) q.put[1] += 0.1 * ease((t + rise + 0.09) / 0.09) * (1 - ease((t - rise) / 0.1)); if (go > 0.05) far.put = [t > 0 ? sway - STAND : far.put[0], far.put[1], far.put[2]]; }
      if (s.kind === "scoop") { const w = ease((t - t0) / Math.max(0.16, s.begin - 0.02)) * (1 - ease((t - end + 0.75) / 0.4)); near.put = mix(near.put, [near.put[0] - 0.08, 0.13, -0.34], w); near.toe = mix(flat, [0.25, -0.75, 0.6], w); near.knee = mix(bent, [-0.35, -0.5, 1], w); far.knee = [-0.5, 0, 1]; }
    }
    return [near, far];
  };

  /* 5. The ball once he has it, and the arms. */
  const REST: [V, V] = [[0.12, -0.33, 0.29], [0.12, -0.33, 0.29]], brow = s.kind === "high" || h > 1.22;
  const hold = (K: Trunk): V => add(add(K.neck, K.up2, -0.33), K.front2, 0.25), given = (K: Trunk, base: V, t: number): V => { // it gives way with the ball for a moment, then folds it in
    if (!s.held) return B; const u = at(t, 0, 0.12) / 0.12, soft = 0.17 * (2 * u - u * u), p = add(add(B, sub(K.pelvis, base)), I, diving ? soft * 0.35 : soft), w = ease((t - 0.05) / (diving ? fall + 0.24 : brow ? 0.5 : 0.34)), q = add(mix(p, hold(K), w), K.front2, (brow || diving ? 0.2 : 0) * Math.sin(Math.PI * w)) /* round the face, not through it */; return [q[0], Math.max(BALL, q[1]), q[2]]; };
  const oneFar = s.hands === 1 && h > 1.45, grab = (i: number, t: number) => { if (s.kind === "foot" || (s.hands === 1 && i !== (oneFar ? 1 : 0))) return 0; const on = ease((t + Math.min(s.begin - 0.03, diving ? F + 0.1 : 0.32)) / Math.min(s.begin - 0.05, diving ? F + 0.05 : 0.27)); return s.held ? on * (diving ? 1 : 1) : on * (1 - ease((t - 0.07) / (diving ? 0.42 : 0.4))); };
  const free = diving ? (i: number) => line(i ? [[t0, 0.12, -0.33, 0.29], [-F, 0.2, -0.1, 0.42], [0, 0.22, 0.05, 0.4], [fall, 0.05, 0.05, 0.44], [rest, 0.02, -0.08, 0.42], [end, 0.12, -0.4, 0.2]] : [[t0, 0.12, -0.33, 0.29], [-F, 0.3, 0.05, 0.38], [0, 0.1, 0.2, 0.36], [fall + 0.1, 0.05, 0.42, 0.2], [rest, 0.05, 0.36, 0.26], [end, 0.12, -0.4, 0.2]]) : (i: number) => line(s.kind === "foot" ? [[t0, 0.12, -0.33, 0.29], [0, i ? 0.44 : 0.36, i ? -0.1 : -0.3, i ? 0.2 : 0.26], [0.15, i ? 0.42 : 0.36, i ? -0.12 : -0.3, 0.24], [end, 0.12, -0.38, 0.22]] : [[t0, 0.12, -0.33, 0.29], [0, 0.22, -0.2, 0.34], [end, 0.12, -0.38, 0.22]]);
  const loose = [free(0), free(1)] as const;

  /** The bend of every limb and where each hand is from its shoulder, once evened out over a few frames: nobody's elbow changes its mind sixty times a second. */
  type Even = { arm: [V, V]; hand: [V, V]; leg: [V, V]; /** From the hip to the ankle. */ boot: [V, V] };
  const pose = (t: number, pelvis: V, base: V, even?: Even): SavePose & { low: number; even: Even } => {
    const drop = ease((t - touched) / 0.16), K = trunk(pelvis, formed(t)), F2 = boots(t), hip: V[] = [], knee: V[] = [], ankle: V[] = [], toe: V[] = [], sole: V[] = [], ahead: V[] = [];
    F2.forEach((q, i) => {
      const g = i ? -1 : 1, H = add(add(K.pelvis, K.r, 0.09 * g), K.up, 0), inAir = add(add(add(H, K.r, q.free[0] * g), K.up, q.free[1]), K.front, q.free[2]); if (q.air > 0) inAir[1] = Math.max(0.065, inAir[1]) * (1 - drop) + 0.065 * drop; const loosed = even && diving ? ease((t + F + 0.13) / 0.1) * (1 - ease((t - rest) / 0.1)) : 0, plain = mix(q.put, inAir, q.air), eased = loosed ? mix(plain, add(H, even!.boot[i]!), loosed) : plain, target: V = [eased[0], Math.max(eased[1], Math.min(plain[1], ANKLE + 0.02)), eased[2]], pole = unit(mix(q.knee, add(K.front, K.r, 0.12 * g), diving ? q.air * (1 - ease((t - rest + 0.2) / 0.2)) : q.air)); let [k, a] = limb(H, target, THIGH, CALF, even ? even.leg[i]! : pole);
      k = above(H, a, k, even ? 0.055 : 0.075); // a knee rolls over the grass, not into it
      const shin = unit(sub(a, k)), long = unit(add(add(off(K.front, shin), shin, 0.75), K.r, 0.05 * g)), up0 = at((a[1] - ANKLE) / 0.15, 0, 0.75) * (1 - q.air) * (q.toe[1] < -0.2 || q.toe[1] > 0.1 ? 0 : 1), toe0 = unit(q.toe), way = unit(mix([toe0[0], toe0[1] - up0, toe0[2]] as V, long, q.air)), flat = unit(off([0, 1, 0], way)), up = unit(mix(flat, unit(off(scaleOf(shin, -1), way)), Math.max(q.air, way[1] < -0.4 ? 1 : 0))); hip.push(H); knee.push(k); ankle.push(a); ahead.push(way); sole.push(up);
      toe.push(add(add(a, way, 0.135), up, -0.075));
    });
    const ball = given(K, base, t), clav: V[] = [], shoulder: V[] = [], elbow: V[] = [], wrist: V[] = [], out: V[] = [], fingers: V[] = [], palm: V[] = [], face = add(add(K.neck, K.up2, 0.16), K.front2, 0.035), w1 = s.held ? ease((t - 0.03) / (diving ? fall + 0.2 : 0.3)) : 0;
    for (let i = 0; i < 2; i++) {
      const g = i ? -1 : 1, R = scaleOf(K.r2, g), C = add(add(add(K.neck, K.up2, -0.06), R, 0.07), K.front2, -0.01), w = grab(i, t), f0 = loose[i]!(t) as V, high0 = at(dot(unit(sub(ball, C)), K.up2), -1, 1), lift = -0.2 + 0.72 * w * at((high0 + 0.15) / 1, 0, 1), Sh = add(add(add(C, R, 0.141 * Math.cos(lift)), K.up2, 0.141 * Math.sin(lift)), K.front2, 0.03 * w);
      const world = (v: V): V => add(add(scaleOf(R, v[0]), K.up2, v[1]), K.front2, v[2]), idle = world(f0);
      // Where on the ball this hand goes: behind it as it arrives, on both sides of it once it is held.
      const two = s.hands === 2 ? 1 : 0, wide = unit(off(brow || diving ? (diving ? unit(add(cross(unit(sub(ball, C)), I), [0, 0, 0])) : R) : R, I)), sgn = diving ? Math.sign(dot(wide, R)) || g : 1, cup: V = brow || diving ? [0, 0, 0] : [0, -0.75, 0], met = unit(add(add(I, wide, two * 0.72 * (diving ? sgn : 1)), cup)), kept = unit(add(add(scaleOf(R, 0.8), K.up2, i ? -0.1 : -0.45), K.front2, 0.4)), k = unit(mix(met, kept, w1));
      const touch = add(ball, k, BALL + PALM), aim = unit(sub(touch, Sh)), n = scaleOf(k, -1), f1 = off(add(aim, unit(mix(brow || diving ? K.up2 : [0, 0, 0], add(scaleOf(R, -0.55), K.up2, 0.25), w1)), 0.7), n), grip = len(f1) < 0.05 ? off(K.up2, n) : f1, fg = unit(grip), goal = sub(add(touch, fg, -HAND), Sh);
      // From one place to the other round the shoulder, by way of in front of the chest, never through it.
      const d0 = unit(idle), d1 = unit(goal), dm = unit(world([0.42, 0.12, 0.9])), bow = 2 * w * (1 - w) * (1 - at(dot(d0, d1), -1, 1)) * 0.75, dir = unit(add(add(scaleOf(d0, (1 - w) ** 2 + w * (1 - w)), d1, w * w + w * (1 - w)), dm, bow)), l = len(idle) * (1 - w) + Math.min(len(goal), 0.555) * w; let target = add(Sh, dir, l);
      const push = i === 0 && diving && !s.held ? ease((t - rest + 0.25) / 0.25) * (1 - ease((t - rest - 0.42) / 0.3)) : i === 1 && diving && !s.held ? ease((t - fall) / 0.25) * (1 - ease((t - rest - 0.2) / 0.25)) : 0;
      if (push) { const p: V = i ? [lie[0] + 0.42, 0.05, lie[2] + 0.36] : [lie[0] + 0.3, 0.05, lie[2] + 0.2]; target = mix(target, p, push); }
      target = [target[0], Math.max(0.045, target[1]), target[2]];
      let pole: V; const el = at(dot(unit(sub(target, Sh)), K.up2), -1, 1), lies = i ? 0 : ease((Math.atan2(K.up2[0], K.up2[1]) - 0.75) / 0.5), pole0 = unit(world(el > 0 ? mix([0.85, -0.5, -0.05] as V, [0.95, 0.1, 0.3] as V, el) : mix([0.85, -0.5, -0.05] as V, [0.5, 0, -0.85] as V, -el))), /* the arm he lies on is folded along the grass, elbow to the hip */ poleA = unit(mix(pole0, add(add(scaleOf(K.up2, t > 0 && s.held ? -0.9 : -0.55), K.front2, 0.5), [0, 1, 0], 0.35), lies)), lift1 = unit(mix([i ? -0.35 : 0.35, 1, -0.45] as V, [i ? -0.8 : 0.8, 0.15, 0.3] as V, ease((t - rest) / 0.3))); /* a hand on the grass: the elbow stands above it */ pole = push ? unit(mix(poleA, lift1, push)) : poleA;
      // Skull and ribs are solid: whatever part of the arm would be inside is carried out sideways or in front.
      if (even) target = add(Sh, even.hand[i]!); let e: V, a: V, pl = even ? even.arm[i]! : pole; [e, a] = limb(Sh, target, UPPER, FORE, pl); const firm = ease((w - 0.55) / 0.4) * (s.held ? 1 - 0.7 * ease((t - 0.05) / 0.2) : 1);
      for (let j = 0; j < (even ? 0 : 8); j++) { let hit = 0, away: V = [0, 0, 0]; for (const [p, r] of [[a, 0.05], [add(a, sub(a, e), 0.3), 0.05], [mix(e, a, 0.5), 0.05], [e, 0.045]] as [V, number][]) { const dh = sub(p, face), deep = 0.135 + r - len(dh); if (deep > hit) { hit = deep; away = unit(add(dh, K.front2, 0.06)); } const y = at(dot(sub(p, K.pelvis), K.up2), 0.05, 0.5), q = sub(p, add(K.pelvis, K.up2, y)), qx = dot(q, K.r2) / 1.45, qz = dot(q, K.front2), rad = Math.hypot(qx, qz), in2 = 0.105 + r * 0.8 - rad; if (in2 > hit) { hit = in2; away = unit(add(scaleOf(K.r2, qx + 0.03 * g), K.front2, qz + 0.05)); } } if (hit < 0.004) break; pl = unit(add(pl, away, 0.35 + hit * 4)); target = add(target, away, hit * 0.7 * (1 - firm)); [e, a] = limb(Sh, target, UPPER, FORE, pl); }
      e = above(Sh, a, e, even ? 0.042 : 0.05);
      const fore = unit(sub(a, e)), lazy = unit(add(fore, K.front2, 0.15)), soft = unit(off(add(scaleOf(R, -1), K.front2, -0.15), lazy)), flat = push, ff = unit(mix(mix(lazy, fg, w), unit([0.5, 0, 0.8]), flat)), pn = unit(off(mix(mix(soft, n, w), [0, -1, 0], flat), ff));
      clav.push(C); shoulder.push(Sh); elbow.push(e); wrist.push(a); out.push(unit(off(sub(e, Sh), unit(sub(a, Sh))))); fingers.push(ff); palm.push(pn);
    }
    const eyes = unit(sub(t < 0.25 || s.held ? ball : add(B, [0.8, -0.4, 1.4] as V, at(t - 0.25, 0, 1)), face)), ahead0 = K.front2, turn = Math.acos(at(dot(eyes, ahead0), -1, 1)), look = unit(turn > 0.95 ? mix(ahead0, eyes, 0.95 / turn) : eyes), head = add(K.neck, K.up2, 0.069);
    const S2 = shoulder as [V, V], com = weigh(K, face, S2, elbow as [V, V], wrist as [V, V], hip as [V, V], knee as [V, V], ankle as [V, V]);
    let deep = -9; const under = (p: V, r: number) => { deep = Math.max(deep, r - p[1]); }; under(K.pelvis, 0.12); for (const i of [0, 1]) { under(hip[i]!, 0.1); under(shoulder[i]!, 0.075); under(knee[i]!, 0.06); under(ankle[i]!, 0.06); } under(face, 0.12); const bent = (a: V, b: V, m: V) => unit(off(sub(m, a), unit(sub(b, a))));
    return { even: { arm: [bent(S2[0], wrist[0]!, elbow[0]!), bent(S2[1], wrist[1]!, elbow[1]!)], hand: [sub(wrist[0]!, S2[0]), sub(wrist[1]!, S2[1])], leg: [bent(hip[0]!, ankle[0]!, knee[0]!), bent(hip[1]!, ankle[1]!, knee[1]!)], boot: [sub(ankle[0]!, hip[0]!), sub(ankle[1]!, hip[1]!)] }, pelvis: K.pelvis, up: K.up, front: K.front, up1: K.up1, front1: K.front1, up2: K.up2, front2: K.front2, spine: K.spine, spine1: K.spine1, spine2: K.spine2, neck: K.neck, head, look, clav: clav as [V, V], shoulder: S2, elbow: elbow as [V, V], wrist: wrist as [V, V], out: out as [V, V], fingers: fingers as [V, V], palm: palm as [V, V], hip: hip as [V, V], knee: knee as [V, V], ankle: ankle as [V, V], ahead: ahead as [V, V], toe: toe as [V, V], sole: sole as [V, V], ball, com, low: deep };
  };

  /* 6. Put together, sixty times a second. In the air only gravity moves him. */
  const n = Math.ceil((end - t0) * HZ) + 1, P: V[] = []; let lands = 0, leaves = 0;
  if (diving) {
    // The mass, not the hips, flies: so the hips give way to whatever arms and legs do.
    const heart = (t: number, p: V): V => sub(pose(t, p, meet).com, p), cOff = add(leave, heart(-F, leave)), cMeet = add(meet, heart(0, meet)), vx = (cMeet[0] - cOff[0]) / F, vz = (cMeet[2] - cOff[2]) / F, vy = (cMeet[1] - cOff[1]) / F + (G * F) / 2, first: V = [0, 0.79, 0], c0 = add(first, heart(t0, first)), L = -F - t0; leaves = Math.hypot(vx, vy, vz) * scale;
    const quint = (a: number, va: number, b: number, vb: number, ab: number, t: number) => { const u = t / L, d = b - a, A = va * L, E = vb * L, H = ab * L * L, c3 = 10 * d - 6 * A - 4 * E + H / 2, c4 = -15 * d + 8 * A + 7 * E - H, c5 = 6 * d - 3 * A - 3 * E + H / 2; return a + A * u + c3 * u ** 3 + c4 * u ** 4 + c5 * u ** 5; };
    let y = 0, vyN = 0, x = 0, z = 0, gx = vx, gz = vz, down = false;
    for (let i = 0; i < n; i++) {
      const t = t0 + i / HZ, u = t + F; let p: V = P[i - 1] ?? first;
      if (u <= 0) { const q = t - t0, c: V = [quint(c0[0], v0[0], cOff[0], vx, 0, q), quint(c0[1], 0, cOff[1], vy, -G, q), quint(c0[2], v0[2], cOff[2], vz, 0, q)]; for (let j = 0; j < 3; j++) p = sub(c, heart(t, p)); }
      else if (!down) { const c: V = [cOff[0] + vx * u, cOff[1] + vy * u - (G * u * u) / 2, cOff[2] + vz * u]; for (let j = 0; j < 3; j++) p = sub(c, heart(t, p)); const deep = pose(t, p, meet).low; if (deep > 0 && u > F * 0.6) { down = true; lands = touched = t; vyN = vy - G * u; const drag = Math.min(1, (0.55 * Math.abs(vyN)) / (Math.hypot(gx, gz) || 1)); gx *= 1 - drag; gz *= 1 - drag; p = [p[0], p[1] + deep, p[2]]; } [x, y, z] = p; }
      else { const v = Math.hypot(gx, gz), k = v ? Math.max(0, v - 6.1 / HZ) / v : 0; gx *= k; gz *= k; x += gx / HZ; z += gz / HZ; vyN = Math.min(0, vyN * 0.5) - G / HZ; y += vyN / HZ; const deep = pose(t, [x, y, z], meet).low; if (deep > 0) { y += deep; vyN = 0; } p = [x, y, z];
        if (t <= rest) lie = p; else { const w = t - rest, X = lie[0] - 0.15, Z = lie[2], g = line([[0, lie[0], lie[1], Z], [0.34, X + 0.08, 0.34, Z + 0.14], [0.62, X, 0.52, Z + 0.27], [0.95, X, 0.74, Z + 0.38], [end - rest, X, 0.86, Z + 0.4]])(w) as V; p = g; } }
      P.push(p);
    }
  } else for (let i = 0; i < n; i++) { const t = t0 + i / HZ, p = hips(t) as V; p[0] += v0[0] * 0.12 * (1 - Math.exp(-(t - t0) / 0.12)) * (1 - ease((t - t0) / 0.5)); if (jump && Math.abs(t) < rise) p[1] = 0.9 + jump - (G * t * t) / 2; P.push(p); }
  // A landing takes a few hundredths, not one frame.
  const Y = P.map((p, i) => { if (!diving || t0 + i / HZ < lands - 0.03) return p[1]; let a = 0, m = 0; for (let d = -2; d <= 2; d++) { const q = P[i + d]; if (q) { a += q[1]; m++; } } return a / m; }), base = P[Math.min(n - 1, Math.round(-t0 * HZ))]!;
  const raw = P.map((p, i) => pose(t0 + i / HZ, [p[0], Y[i]!, p[2]], base).even), BELL = [0.2, 0.18, 0.13, 0.07, 0.02], evened: Even[] = raw.map((q, i) => {
    const t = t0 + i / HZ, met = ease((t + 0.1) / 0.05) * (1 - ease((t - 0.05) / 0.06)), run = (get: (e: Even) => V): V => { let v: V = [0, 0, 0]; for (let d = -4; d <= 4; d++) v = add(v, get(raw[Math.min(n - 1, Math.max(0, i + d))]!), BELL[Math.abs(d)]!); return v; };
    return { arm: [unit(run((e) => e.arm[0])), unit(run((e) => e.arm[1]))], hand: [mix(run((e) => e.hand[0]), q.hand[0], met), mix(run((e) => e.hand[1]), q.hand[1], met)], leg: [unit(run((e) => e.leg[0])), unit(run((e) => e.leg[1]))], boot: [run((e) => e.boot[0]), run((e) => e.boot[1])] }; });
  // A knee or an elbow that points another way a moment later gets there by turning round the limb evenly, not all at once as the limb is straight.
  { const Q = P.map((p, i) => pose(t0 + i / HZ, [p[0], Y[i]!, p[2]], base, evened[i])), WAY = 6, bell = Array.from({ length: 2 * WAY + 1 }, (_, i) => Math.exp(-(((i - WAY) / 3) ** 2))); for (const limb of ["leg", "arm"] as const) for (const k of [0, 1] as const) {
    let ref: V = [0, 0, 1], last = 0; const seen = Q.map((q, i) => { const n = limb === "leg" ? unit(sub(q.ankle[k], q.hip[k])) : unit(sub(q.wrist[k], q.shoulder[k])); ref = unit(off(ref, n)); const d = unit(off(evened[i]![limb][k], n)); let now = Math.atan2(dot(cross(ref, d), n), dot(ref, d)); now += 2 * Math.PI * Math.round((last - now) / (2 * Math.PI)); last = now; return { n, ref, now }; });
    seen.forEach((q, i) => { let v = 0, m = 0; bell.forEach((g, j) => { const w = seen[Math.min(n - 1, Math.max(0, i + j - WAY))]!; v += w.now * g; m += g; }); evened[i]![limb][k] = spin(q.ref, q.n, v / m); });
  } }
  // An elbow the grass is in the way of stays on the side it is on. When it has to change sides it goes round over the arm, never through the ground.
  if (diving) { const Q = P.map((p, i) => pose(t0 + i / HZ, [p[0], Y[i]!, p[2]], base, evened[i])), WAY = 7, bell = Array.from({ length: 2 * WAY + 1 }, (_, i) => Math.exp(-(((i - WAY) / 3.2) ** 2))); for (const k of [0, 1] as const) {
    let last = 0, turned = 0; const seen = Q.map((q, i) => { const a = q.shoulder[k], b = q.wrist[k], n = unit(sub(b, a)), up = off([0, 1, 0], n), A = len(up), [m] = limb(a, b, UPPER, FORE, evened[i]!.arm[k]), c = add(a, n, dot(sub(m, a), n)), e = sub(m, c), r = len(e); if (A < 0.2 || r < 0.004) return { n, top: up, wide: Math.PI, to: last, ok: false };
      const top = unit(up), d = scaleOf(e, 1 / r), wide = Math.acos(at((0.05 - c[1]) / (A * r), -1, 1)); let now = Math.atan2(dot(cross(top, d), n), dot(top, d)) + turned; now += 2 * Math.PI * Math.round((last - now) / (2 * Math.PI)); if (Math.abs(now) > 2 * Math.PI - Math.min(wide, 2.9) + 0.12) { const s = 2 * Math.PI * Math.sign(now); now -= s; turned -= s; } last = now; return { n, top, wide, to: at(now, -wide, wide), ok: true }; });
    seen.forEach((q, i) => { if (!q.ok) return; let v = 0, m = 0, tight = 0; bell.forEach((g, j) => { const w = seen[i + j - WAY]; if (!w || !w.ok) return; v += w.to * g; m += g; if (w.wide < 2.9) tight += g; }); if (tight) evened[i]!.arm[k] = unit(mix(evened[i]!.arm[k], spin(q.top, q.n, at(v / m, -q.wide, q.wide)), ease((tight / m) * 2.5))); });
  } }
  // The evened limbs weigh a little differently: the hips are set once more so that the mass still falls freely.
  if (diving) { const at0 = Math.ceil((-F - t0) * HZ), hit = Math.floor((lands - t0) * HZ) - 1, go = (i: number): V => [P[i]![0], Y[i]!, P[i]![2]], A = pose(t0 + at0 / HZ, go(at0), base, evened[at0]).com, Z = pose(t0 + hit / HZ, go(hit), base, evened[hit]).com, span = (hit - at0) / HZ; for (let i = at0; i <= hit; i++) for (let j = 0; j < 3; j++) { const u = (i - at0) / HZ, w = u / span, c = pose(t0 + i / HZ, go(i), base, evened[i]).com, want: V = [A[0] + (Z[0] - A[0]) * w, A[1] + (Z[1] - A[1]) * w + (G / 2) * u * (span - u), A[2] + (Z[2] - A[2]) * w]; P[i] = [P[i]![0] + want[0] - c[0], 0, P[i]![2] + want[2] - c[2]]; Y[i]! += want[1] - c[1]; } }
  const W = (v: V): V => [v[0] * lat[0] + v[2] * fwd[0], v[1], v[0] * lat[2] + v[2] * fwd[2]], G3 = (v: V): V => { const q = W(v); return [s.x + q[0] * scale, q[1] * scale, s.z + q[2] * scale]; }, pair = (f: (v: V) => V, v: [V, V]): [V, V] => (s.side > 0 ? [f(v[0]), f(v[1])] : [f(v[1]), f(v[0])]);
  const frames = P.map((p, i): SavePose => { const q = pose(t0 + i / HZ, [p[0], Y[i]!, p[2]], base, evened[i]); return { pelvis: G3(q.pelvis), up: W(q.up), front: W(q.front), up1: W(q.up1), front1: W(q.front1), up2: W(q.up2), front2: W(q.front2), spine: G3(q.spine), spine1: G3(q.spine1), spine2: G3(q.spine2), neck: G3(q.neck), head: G3(q.head), look: W(q.look), clav: pair(G3, q.clav), shoulder: pair(G3, q.shoulder), elbow: pair(G3, q.elbow), wrist: pair(G3, q.wrist), out: pair(W, q.out), fingers: pair(W, q.fingers), palm: pair(W, q.palm), hip: pair(G3, q.hip), knee: pair(G3, q.knee), ankle: pair(G3, q.ankle), ahead: pair(W, q.ahead), toe: pair(G3, q.toe), sole: pair(W, q.sole), ball: G3(q.ball), com: G3(q.com) }; });
  const last = frames.at(-1)!.pelvis; let top = 0; for (let i = 3; i < frames.length; i++) { const a = frames[i - 3]!.com, b = frames[i]!.com; top = Math.max(top, (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * HZ) / 3); }
  return { seconds: (n - 1) / HZ, begin: s.begin, held: s.held, top, lands, off: F || rise, leaves, frames, end: { x: last[0], z: last[2] } };
}
function scaleOf(a: V, k: number): V { return [a[0] * k, a[1] * k, a[2] * k]; }

/** Seconds from the ball in his gloves until he stands again: what the match has to leave him. */
export const upAfter = (kind: SaveKind, held: boolean, h: number) => (kind === "dive" ? 0.02 + 0.24 * h + (held ? 1.05 : 0.5) + 1.3 : kind === "scoop" ? (held ? 1.45 : 1) : 0.95);
/** How often a shot that is stopped is also held, at once or at the second try: rises with the time he has, falls with height. Fitted on 2,258 real saves (`data/processed/saves.json`, 48% held) and tested on fifths left out. */
export const keeps = (h: number, air: number) => 1 / (1 + Math.exp(-(1.003 + 1.983 * Math.log(Math.max(0.08, air)) - 1.041 * Math.max(0, h - 1))));
/** Below his knees: he goes down behind it. */ const LOW = 0.62;
/** Whether a man on his feet gets both gloves to a ball this far to his side and this high. */
const stands = (off: number, h: number) => (h < LOW ? off < 0.44 : Math.hypot(Math.max(0, h - 1.45), Math.max(0, off - 0.28)) < 0.68);
/** Which save he makes, from what real ones look like for this height, this far to his side, and this long in the air. The three numbers are lots between 0 and 1. */
export function chooseSave(h: number, off: number, air: number, held: boolean, lots: readonly [number, number, number]): { kind: SaveKind; hands: 1 | 2; /** How far to his side it still is once he has stepped across. */ rest: number } {
  const rest = Math.max(0, off - Math.min(1.1, 2.6 * Math.max(0, air - 0.5) ** 2)); // his feet first: he gets as much of himself behind it as the flight allows, a tenth of a second to see it and then a push off at 5 m/s2
  const low = h < LOW, foot = held || h > 0.5 || off > 1.2 ? 0 : (air < 0.45 ? 0.92 : air < 0.65 ? 0.55 : air < 0.85 ? 0.22 : 0.05) * (off < 0.7 ? 1 : 0.6);
  if (lots[0] < foot) return { kind: "foot", hands: 2, rest: Math.min(off, 0.9) };
  // Out of reach of a man on his feet he has to go down for it; a low ball beside him is safer lying behind it as well.
  const dive = !stands(rest, h) ? 1 : 0.14 + 0.44 * ease((off - 0.35) / 1.1), one = held ? 0 : h > 1.85 ? 0.6 : 0.12 + 0.11 * Math.min(2.4, off);
  if (lots[1] < dive && off > 0.1) return { kind: "dive", hands: lots[2] < one ? 1 : 2, rest: off };
  if (rest < 0.38 || low) return { kind: low ? "scoop" : h < 1.36 ? "chest" : "high", hands: 2, rest: rest < 0.25 ? 0 : rest };
  return { kind: "reach", hands: lots[2] < one ? 1 : 2, rest };
}
/** He never stands exactly where he meant to: the save that was planned, or the one that this distance to his side leaves him. */
export function fits(kind: SaveKind, off: number, h: number): SaveKind {
  if (kind === "foot" ? off > 1.3 : !stands(off, h)) return "dive"; if (kind === "dive" && off > 0.16) return kind; if (kind === "foot") return kind;
  if (off < 0.42) return h < LOW ? "scoop" : h < 1.36 ? "chest" : "high"; return kind === "reach" ? kind : h < LOW ? "dive" : "reach";
}
/** The pose at a moment, in seconds from the first frame. */
export function poseAt(P: SavePlay, t: number): SavePose {
  const x = at(t * HZ, 0, P.frames.length - 1.0001), i = Math.floor(x), k = x - i, a = P.frames[i]! as unknown as Record<string, V | [V, V]>, b = P.frames[i + 1]! as unknown as Record<string, V | [V, V]>, out: Record<string, V | [V, V]> = {};
  for (const n in a) { const p = a[n]!, q = b[n]!; out[n] = typeof p[0] === "number" ? mix(p as V, q as V, k) : [mix(p[0] as V, (q as [V, V])[0], k), mix(p[1] as V, (q as [V, V])[1], k)]; }
  return out as unknown as SavePose;
}
export { limb as twoBones, above };
