/**
 * Falling. Gravity brings the hips down, the grass stops whatever touches it first
 * and friction ends the slide. What the joints do on the way comes from recorded
 * falls, so knees, hips and backs only ever bend the way a person's do.
 *
 * The fall is kept as a tape, worked out once, so it plays back the same at any
 * frame rate and speed and can be scrubbed.
 */
import { at, ease, mul } from "./maths.ts";
export type Tape = { frames: number; seconds: number; /** World turns, four numbers a bone. */ q: Float32Array; /** World positions, three numbers a bone. */ p: Float32Array; faceDown: boolean; /** When the body reaches the grass. */ lands: number };
/** What the rig lends: its joints, its recordings and its arms and legs. */
export type Body = {
  N: number; wq: Float64Array; wp: Float64Array; id: Record<string, number>;
  /** World turns to joint turns. */ toLocal: (o: Float64Array, w: Float64Array) => void;
  /** Joint turns to the whole body, hips at x, y, z. */ spread: (loc: Float64Array, x: number, y: number, z: number) => void;
  /** A recording's joint turns at a time. */ pose: (clip: "fallFront" | "fallBack" | "riseFront" | "riseBack", t: number) => Float64Array;
  /** Moves a hand (0, 1) or a boot (2, 3) up by so much, bending the limb. */ lift: (limb: number, y: number) => void;
};
export type Start = {
  /** Joint turns now and an instant ago, for the swing the limbs already have. */ local: Float64Array; before: Float64Array; dt: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  /** A shove, m/s. */ push: { x: number; z: number };
  /** In the air already, stretched out: a keeper. */ dive: boolean; /** In the air on his back: after an overhead kick. */ back?: boolean | undefined; key: number;
};
const RATE = 60, G = 9.81, /** Shirt and shorts on wet grass, and a body that rolls and digs in. */ SLIDE = 0.62, /** Still on his feet, stumbling. */ STUMBLE = 2.4;
/** Where a man who is knocked over at this speed comes to rest. The same sums as the fall itself, so others know where he will lie. */
export const restsAt = (x: number, z: number, vx: number, vz: number, scale = 1) => { const v = Math.hypot(vx, vz) / scale, T = 0.42, v1 = Math.max(0, v - STUMBLE * T), d = v ? ((v * T - (STUMBLE * T * T) / 2 + (v1 * v1) / (2 * SLIDE * G)) / v) : 0; return { x: x + vx * d, z: z + vz * d }; };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createFalls(b: Body) {
  const { N, wq, wp, id } = b, thick = new Float64Array(N);
  for (const [n, i] of Object.entries(id)) thick[i] = /Pelvis|Spine/.test(n) ? 0.115 : /Head/.test(n) ? 0.1 : /Neck/.test(n) ? 0.07 : /Clavicle|UpperArm/.test(n) ? 0.075 : /Thigh/.test(n) ? 0.09 : /Calf/.test(n) ? 0.055 : /Forearm/.test(n) ? 0.045 : /Hand/.test(n) ? 0.03 : /Foot/.test(n) ? 0.055 : /Toe/.test(n) ? 0.018 : -9;
  const mix = (o: Float64Array, i: number, a: ArrayLike<number>, c: ArrayLike<number>, w: number) => { const g = a[i]! * c[i]! + a[i + 1]! * c[i + 1]! + a[i + 2]! * c[i + 2]! + a[i + 3]! * c[i + 3]! < 0 ? -w : w; let l = 0; for (let k = 0; k < 4; k++) { o[i + k] = a[i + k]! * (1 - w) + c[i + k]! * g; l += o[i + k]! ** 2; } l = Math.sqrt(l) || 1; for (let k = 0; k < 4; k++) o[i + k]! /= l; };
  const spin = new Float64Array(4), tmp = new Float64Array(4);
  /** Turns the hips, and so the whole body, about an axis. */
  const turn = (loc: Float64Array, x: number, y: number, z: number, a: number) => { const s = Math.sin(a / 2); spin[0] = x * s; spin[1] = y * s; spin[2] = z * s; spin[3] = Math.cos(a / 2); mul(tmp, 0, spin, 0, loc, 0); loc.set(tmp, 0); };
  /** Two bones share the turn of the hips. This moves all of the difference between two poses into the second, so they mix as one turn. */
  const same = (loc: Float64Array, as: Float64Array) => { const w = [0, 0, 0, 1], inv = [-as[0]!, -as[1]!, -as[2]!, as[3]!], o = [0, 0, 0, 1]; mul(w, 0, loc, 0, loc, 4); mul(o, 0, inv, 0, w, 0); for (let k = 0; k < 4; k++) { loc[k] = as[k]!; loc[4 + k] = o[k]!; } };
  /** Arms go out first, the trunk tips over, the legs trail. */
  const part = Array.from({ length: N }, (_, i) => { const n = Object.keys(id).find((k) => id[k] === i) ?? ""; return /Arm|Forearm|Hand|Clavicle/.test(n) ? 0.95 : /Thigh|Calf|Foot|Toe/.test(n) ? 1.12 : /Head|Neck/.test(n) ? 0.85 : 1; });

  const legs = Object.entries(id).filter(([n]) => /Thigh|Calf|Foot|Toe/.test(n)).map(([, i]) => i);

  return (s: Start): Tape => {
    const vx0 = s.vx + s.push.x, vz0 = s.vz + s.push.z, v0 = Math.hypot(vx0, vz0);
    // Which way the chest and the head point now decides whether he ends on his front or his back.
    b.spread(s.local, 0, 0, 0); const n = id.Neck! * 3, l = id.L_Thigh! * 3, r = id.R_Thigh! * 3, up = [wp[n]!, wp[n + 1]!, wp[n + 2]!], left = [wp[l]! - wp[r]!, wp[l + 1]! - wp[r + 1]!, wp[l + 2]! - wp[r + 2]!], fy = left[2]! * up[0]! - left[0]! * up[2]!, face = Math.atan2(left[1]! * up[2]! - left[2]! * up[1]!, left[0]! * up[1]! - left[1]! * up[0]!), along = v0 > 0.8 ? Math.atan2(vx0, vz0) : face, back = !!s.back || (!s.dive && Math.abs(wrap(along - face)) > 1.9);
    const head = s.dive || s.back ? (Math.hypot(up[0]!, up[2]!) > 0.12 ? Math.atan2(up[0]!, up[2]!) : along) : back ? along : face + at(wrap(along - face), -0.9, 0.9), clip = back ? "fallBack" : "fallFront", rise = back ? "riseBack" : "riseFront";
    const tip = Math.sqrt((2 * Math.max(0.1, s.y - 0.16)) / G), T = Math.max(0.34, tip), /** The recording reaches the grass at this time. */ HIT = back ? 0.44 : 0.4, seconds = T + (s.dive ? 1.1 : 1.15), frames = Math.round(seconds * RATE) + 1;
    // Struck from one side, he lands a little on the other shoulder first.
    // A keeper lands on his side, chest towards the pitch, and rolls onto his front.
    const side = s.push.x * Math.cos(along) - s.push.z * Math.sin(along), roll = s.dive ? 1.3 * (Math.sign(Math.cos(head) * Math.sin(face) - Math.sin(head) * Math.cos(face)) || 1) : at(side * 0.5 + (s.key % 2 ? 0.3 : -0.3), -0.55, 0.55);
    const Q = new Float32Array(frames * N * 4), P = new Float32Array(frames * N * 3), loc = new Float64Array(N * 4), goal = new Float64Array(N * 4), from = new Float64Array(N * 4), y = new Float64Array(frames), floor = new Float64Array(frames), poses: Float64Array[] = [];
    let lands = seconds;
    for (let f = 0; f < frames; f++) {
      const t = f / RATE, x = t / T, tipped = at(x < 1 ? 0.42 * x + 0.58 * x * x : 1, 0, 1), rest = ease((t - (T + 0.35)) / 0.7);
      // The recording, with the head the way he falls, melting into the pose he will get up from.
      if (!s.dive) {
        // In the air the hips tip straight towards the way they will land; only the limbs follow the recording.
        goal.set(b.pose(clip, Math.max(0, HIT + (t - T)))); if (t < T) { const g = b.pose(clip, HIT); for (let k = 0; k < 8; k++) goal[k] = g[k]!; } turn(goal, 0, 1, 0, head);
        // The recorded man jumped before he fell, so his legs fly higher than a tripped man's do.
        const calm = back ? 0 : 0.62 * (1 - ease((t - T - 0.3) / 0.4)); if (calm) { const g = b.pose(rise, 0); for (const i of legs) mix(goal, i * 4, goal, g, calm); }
      }
      const w0 = s.dive ? 1 : rest;
      if (w0 > 0) { const g = b.pose(rise, 0).slice(); b.spread(g, 0, 0, 0); turn(g, 0, 1, 0, head - Math.atan2(wp[n]!, wp[n + 2]!)); same(goal, g); for (let i = 0; i < N * 4; i += 4) mix(goal, i, goal, g, w0); }
      from.set(s.local); same(from, goal);
      const dt = Math.max(s.dt, 1e-3), swing = s.dt > 0.004 ? (1 - Math.exp(-t * 9)) / 9 : 0;
      for (let i = 0; i < N; i++) {
        const o = i * 4, arm = s.dive && part[i] === 0.95, w = i < 2 ? tipped : arm ? ease((t - T * 0.8) / 0.55) : ease(t / (T * part[i]!));
        // Limbs carry on with the swing they had, which dies away.
        if (swing && i > 1 && !s.dive && w < 1) { const k = Math.min(4, swing / dt); let g = 0; for (let c = 0; c < 4; c++) g += s.local[o + c]! * s.before[o + c]!; g = g < 0 ? -1 : 1; let m = 0; for (let c = 0; c < 4; c++) { tmp[c] = s.local[o + c]! + (s.local[o + c]! - s.before[o + c]! * g) * k; m += tmp[c]! ** 2; } m = Math.sqrt(m) || 1; for (let c = 0; c < 4; c++) loc[o + c] = tmp[c]! / m; } else for (let c = 0; c < 4; c++) loc[o + c] = from[o + c]!;
        mix(loc, o, loc, goal, w);
      }
      if (roll) { b.spread(loc, 0, 0, 0); const m = Math.hypot(wp[n]!, wp[n + 1]!, wp[n + 2]!) || 1; turn(loc, wp[n]! / m, wp[n + 1]! / m, wp[n + 2]! / m, roll * tipped * (1 - ease((t - T - (s.dive ? 0.12 : 0)) / (s.dive ? 0.6 : 0.4)))); }
      b.spread(loc, 0, 0, 0); let low = -9; for (let i = 0; i < N; i++) if (!/_Hand|Forearm/.test(names[i]!)) low = Math.max(low, thick[i]! - wp[i * 3 + 1]!); floor[f] = low; poses.push(loc.slice());
    }
    // Down with gravity until the grass is in the way; nothing bounces.
    let h = s.y, hv = s.vy; for (let f = 0; f < frames; f++) { if (f) { hv -= G / RATE; const was = h; h += hv / RATE; if (h < floor[f]!) { h = floor[f]!; hv = Math.min(1.2, (h - was) * RATE); if (lands === seconds && f / RATE > T * 0.7) lands = f / RATE; } } y[f] = Math.max(h, f ? floor[f]! : h); }
    const soft = y.map((_, f) => { let a = 0, m = 0; for (let d = -2; d <= 2; d++) { const u = y[f + d]; if (u !== undefined && f + d >= 0) { a += u; m++; } } return f < 2 ? y[f]! : Math.max(a / m, floor[f]!); });
    let x = s.x, z = s.z, go = v0; const dx = v0 ? vx0 / v0 : 0, dz = v0 ? vz0 / v0 : 0;
    for (let f = 0; f < frames; f++) {
      const t = f / RATE; if (f) { const drag = t < T ? (s.dive ? 0 : STUMBLE) : SLIDE * G; go = Math.max(0, go - drag / RATE); x += (dx * go) / RATE; z += (dz * go) / RATE; }
      b.spread(poses[f]!, x, soft[f]!, z); // Lifting a hand moves its elbow too, but not by as much, so an arm gets a few goes until both are out of the grass.
      for (let k = 0; k < 4; k++) for (let go = 0; go < (k < 2 ? 6 : 1); go++) { const j = id[["L_Hand", "R_Hand", "L_Toe0", "R_Toe0"][k]!]!, deep = thick[j]! - wp[j * 3 + 1]!, el = k < 2 ? id[["L_Forearm", "R_Forearm"][k]!]! : -1, sunk = el < 0 ? 0 : thick[el]! - wp[el * 3 + 1]!, by = Math.max(deep, sunk * (go ? 1.6 : 1)); if (by <= 0.002) break; b.lift(k, by); }
      Q.set(wq, f * N * 4); P.set(wp, f * N * 3);
    }
    return { frames, seconds, q: Q, p: P, faceDown: !back, lands };
  };
}
const names: string[] = [];
export const nameBones = (n: string[]) => { names.length = 0; names.push(...n); };
