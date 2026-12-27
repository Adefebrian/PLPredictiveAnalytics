/**
 * A fall. The skeleton is handed over with the pose and the speed it has at the
 * contact, and seventeen joints then obey gravity, the grass, the lengths of the
 * bones and what knees, hips and necks can do. He puts his hands out, as people do.
 *
 * Once he has stopped sliding he gathers himself: he rolls, still under the same
 * physics, into the pose a recorded person gets up from.
 *
 * The fall is kept as a tape, worked out only as far as it has been asked for, so
 * it plays back the same at any frame rate, can be scrubbed and never costs a frame.
 */
import { at, ease, fromTo, mul, turnBy } from "./maths.ts";
export type Tape = {
  frames: number;
  seconds: number;
  /** World turns, four numbers a bone. */ q: Float32Array;
  /** World positions, three numbers a bone. */ p: Float32Array;
  faceDown: boolean;
  /** Works the fall out up to this frame. */ need: (frame: number) => void;
};
/** A pose to get up from: seventeen joints around the hips, and which way the head lies. */
export type Bed = { joints: Float64Array; head: number };
export const JOINTS = [
  "Pelvis",
  "Neck",
  "Head",
  "L_UpperArm",
  "R_UpperArm",
  "L_Forearm",
  "R_Forearm",
  "L_Hand",
  "R_Hand",
  "L_Thigh",
  "R_Thigh",
  "L_Calf",
  "R_Calf",
  "L_Foot",
  "R_Foot",
  "L_Toe0",
  "R_Toe0",
];

const RATE = 60,
  SUB = 3,
  STEP = 1 / (RATE * SUB),
  SECONDS = 1.8,
  GATHER = 0.95;
const [PE, NK, HD, SL, SR, EL, ER, WL, WR, HL, HR, KL, KR, AL, AR, TL, TR] = Array.from(
  { length: 17 },
  (_, i) => i,
) as [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
/** How easily each joint is moved by the others, and how thick the body is around it. */
const LIGHT = [0.5, 0.7, 1, 0.6, 0.6, 1.3, 1.3, 1.9, 1.9, 0.5, 0.5, 0.9, 0.9, 1.3, 1.3, 2.4, 2.4],
  THICK = [
    0.115, 0.09, 0.115, 0.115, 0.115, 0.05, 0.05, 0.035, 0.035, 0.115, 0.115, 0.062, 0.062, 0.055, 0.055, 0.03, 0.03,
  ];

export function createFalls(bones: { name: string; parent: number; rq: number[] }[], id: Record<string, number>) {
  const N = bones.length,
    J = JOINTS.map((n) => id[n]!);
  const v = (A: ArrayLike<number>, i: number): [number, number, number] => [A[i * 3]!, A[i * 3 + 1]!, A[i * 3 + 2]!],
    sub = (a: number[], b: number[]) => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!],
    dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!,
    cross = (a: number[], b: number[]) => [
      a[1]! * b[2]! - a[2]! * b[1]!,
      a[2]! * b[0]! - a[0]! * b[2]!,
      a[0]! * b[1]! - a[1]! * b[0]!,
    ],
    unit = (a: number[]) => {
      const l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
      return [a[0]! / l, a[1]! / l, a[2]! / l];
    };
  /** The turn whose left is x and whose up is close to u. */
  const frame = (x: number[], u: number[]): number[] => {
    const X = unit(x),
      k = dot(u, X),
      Y = unit([u[0]! - X[0]! * k, u[1]! - X[1]! * k, u[2]! - X[2]! * k]),
      Z = cross(X, Y),
      m = [X[0]!, Y[0]!, Z[0]!, X[1]!, Y[1]!, Z[1]!, X[2]!, Y[2]!, Z[2]!] as number[],
      tr = m[0]! + m[4]! + m[8]!;
    let q: number[];
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2;
      q = [(m[7]! - m[5]!) / s, (m[2]! - m[6]!) / s, (m[3]! - m[1]!) / s, s / 4];
    } else if (m[0]! > m[4]! && m[0]! > m[8]!) {
      const s = Math.sqrt(1 + m[0]! - m[4]! - m[8]!) * 2;
      q = [s / 4, (m[1]! + m[3]!) / s, (m[2]! + m[6]!) / s, (m[7]! - m[5]!) / s];
    } else if (m[4]! > m[8]!) {
      const s = Math.sqrt(1 + m[4]! - m[0]! - m[8]!) * 2;
      q = [(m[1]! + m[3]!) / s, s / 4, (m[5]! + m[7]!) / s, (m[2]! - m[6]!) / s];
    } else {
      const s = Math.sqrt(1 + m[8]! - m[0]! - m[4]!) * 2;
      q = [(m[2]! + m[6]!) / s, (m[5]! + m[7]!) / s, s / 4, (m[3]! - m[1]!) / s];
    }
    return q;
  };
  const times = (a: number[], b: number[]) => {
      const o = [0, 0, 0, 1];
      mul(o, 0, a, 0, b, 0);
      return o;
    },
    back = (q: number[]) => [-q[0]!, -q[1]!, -q[2]!, q[3]!],
    turned = (q: number[], a: number[]) => {
      const o = [0, 0, 0];
      turnBy(o, 0, q, 0, a[0]!, a[1]!, a[2]!);
      return o;
    },
    swing = (a: number[], b: number[]) => {
      const o = [0, 0, 0, 1];
      fromTo(o, a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!);
      return o;
    },
    between = (a: number[], b: number[], w: number) => {
      const g = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]! < 0 ? -w : w,
        o = a.map((x, i) => x * (1 - w) + b[i]! * g),
        l = Math.hypot(...o);
      return o.map((x) => x / l);
    };

  return (
    p0: Float64Array,
    q0: Float64Array,
    speed: Float64Array,
    push: { x: number; z: number },
    leg: { x: number; z: number } | null,
    beds: { front: Bed; back: Bed },
  ): Tape => {
    const x = new Float64Array(51),
      o = new Float64Array(51),
      at0 = J.map((b) => v(p0, b));
    const quat = (b: number) => [q0[b * 4]!, q0[b * 4 + 1]!, q0[b * 4 + 2]!, q0[b * 4 + 3]!],
      fromRest = (b: number) => times(quat(b), back(bones[b]!.rq)),
      crown = turned(fromRest(id.Head!), [0, 0.13, 0.03]);
    at0[HD] = at0[HD]!.map((c, i) => c + crown[i]!) as [number, number, number];
    const trip = leg
      ? Math.hypot(at0[AL]![0] - leg.x, at0[AL]![2] - leg.z) < Math.hypot(at0[AR]![0] - leg.x, at0[AR]![2] - leg.z)
        ? 0
        : 1
      : -1;
    at0.forEach((a, i) => {
      const s = v(speed, J[i]!),
        high = at((a[1] - 0.5) / 0.9, 0, 1);
      s[0] += push.x * high;
      s[2] += push.z * high;
      if (trip >= 0) {
        const f = i === AL + trip || i === TL + trip ? 0.08 : i === KL + trip ? 0.45 : 1;
        s[0] *= f;
        s[1] *= f;
        s[2] *= f;
      }
      for (let c = 0; c < 3; c++) {
        x[i * 3 + c] = a[c]!;
        o[i * 3 + c] = a[c]! - s[c]! * STEP;
      }
    });
    const len = (a: number, b: number) => Math.hypot(...sub(at0[a]!, at0[b]!));
    const sticks: [number, number, number, number][] = (
      [
        [HL, HR],
        [HL, PE],
        [HR, PE],
        [SL, SR],
        [SL, NK],
        [SR, NK],
        [SL, EL],
        [SR, ER],
        [EL, WL],
        [ER, WR],
        [HL, KL],
        [HR, KR],
        [KL, AL],
        [KR, AR],
        [AL, TL],
        [AR, TR],
        [NK, HD],
      ] as const
    ).map(([a, b]) => [a, b, len(a, b), len(a, b)] as [number, number, number, number]);
    // The trunk gives a little; the limbs fold but not flat, and nothing passes through anything else.
    const trunk = 0.62;
    for (const [a, b] of [
      [PE, NK],
      [HL, SL],
      [HR, SR],
      [HL, SR],
      [HR, SL],
    ] as const)
      sticks.push([a, b, len(a, b) * 0.95, len(a, b) * 1.03]);
    for (const [a, b, lo, hi] of [
      [HL, AL, 0.4, 9],
      [HR, AR, 0.4, 9],
      [SL, WL, 0.24, 9],
      [SR, WR, 0.24, 9],
      [KL, KR, 0.15, 0.7],
      [AL, AR, 0.13, 1.2],
      [KL, NK, trunk * 0.8, 9],
      [KR, NK, trunk * 0.8, 9],
      [EL, PE, 0.24, 9],
      [ER, PE, 0.24, 9],
      [WL, HD, 0.17, 9],
      [WR, HD, 0.17, 9],
      [WL, WR, 0.12, 9],
    ] as [number, number, number, number][])
      sticks.push([a, b, lo, hi]);
    const nudge = (i: number, a: number[], k: number) => {
        x[i * 3]! += a[0]! * k;
        x[i * 3 + 1]! += a[1]! * k;
        x[i * 3 + 2]! += a[2]! * k;
      },
      X = (i: number) => v(x, i);

    const frames = Math.round(SECONDS * RATE) + 1,
      Q = new Float32Array(frames * N * 4),
      P = new Float32Array(frames * N * 3);
    /* ---------- from joints back to bones ---------- */
    const trunkOf = () =>
        [frame(sub(X(HL), X(HR)), sub(X(NK), X(PE))), frame(sub(X(SL), X(SR)), sub(X(NK), X(PE)))] as const,
      first = trunkOf().map(back),
      limbs = [
        [EL, SL, WL, 3, 5],
        [ER, SR, WR, 4, 6],
        [KL, HL, AL, 9, 11],
        [KR, HR, AR, 10, 12],
      ] as const;
    let pelvis = [0, 0, 0, 1],
      chest = [0, 0, 0, 1],
      head = [0, 0, 0, 1],
      headDir = sub(at0[HD]!, at0[NK]!);
    const upper = limbs.map(([k, h]) => ({ d: [0, 0, 0, 1], dir: sub(at0[k]!, at0[h]!) })),
      lower = limbs.map(([k, , e]) => ({ d: [0, 0, 0, 1], dir: sub(at0[e]!, at0[k]!) })),
      feet = [0, 1].map((g) => ({ d: [0, 0, 0, 1], dir: sub(at0[TL + g]!, at0[AL + g]!) })),
      side = [2, 3].map((g) => turned(fromRest(J[limbs[g]![3]]!), [1, 0, 0]));
    /** Carries a bone along with its parent, then swings it to where its end went. No twist creeps in. */
    const carry = (b: { d: number[]; dir: number[] }, was: number[], now: number[], dir: number[]) => {
      const s = times(now, back(was));
      b.d = times(times(swing(turned(s, b.dir), dir), s), b.d);
      b.dir = dir;
    };
    const keep = (k: number) => {
      const [a, c] = trunkOf(),
        wasP = pelvis,
        wasC = chest;
      pelvis = times(a, first[0]!);
      chest = times(c, first[1]!);
      const D: number[][] = Array.from({ length: N }, () => pelvis),
        pos: number[][] = Array.from({ length: N }, () => [0, 0, 0]),
        rel = (b: number, q: number) => turned(D[q]!, sub(v(p0, b), v(p0, q))),
        set = (n: string, d: number[], p: number[]) => {
          D[id[n]!] = d;
          pos[id[n]!] = p;
        },
        add = (a: number[], b: number[]) => a.map((x, i) => x + b[i]!);
      const h = { d: head, dir: headDir };
      carry(h, wasC, chest, sub(X(HD), X(NK)));
      head = h.d;
      headDir = h.dir;
      const root = X(PE);
      set("Bip01", pelvis, root);
      set("Pelvis", pelvis, root);
      set("Spine", between(pelvis, chest, 0.25), add(root, rel(id.Spine!, id.Pelvis!)));
      set("Spine1", between(pelvis, chest, 0.6), add(pos[id.Spine!]!, rel(id.Spine1!, id.Spine!)));
      set("Spine2", chest, add(pos[id.Spine1!]!, rel(id.Spine2!, id.Spine1!)));
      const neck = add(pos[id.Spine2!]!, rel(id.Neck!, id.Spine2!)),
        miss = sub(X(NK), neck);
      ["Spine", "Spine1", "Spine2"].forEach((n, i) => {
        pos[id[n]!] = pos[id[n]!]!.map((x, c) => x + miss[c]! * ((i + 1) / 4));
      });
      set("Neck", between(chest, head, 0.45), X(NK));
      set("Head", head, add(X(NK), rel(id.Head!, id.Neck!)));
      for (const [g, S] of ["L", "R"].entries()) {
        const cl = id[`${S}_Clavicle`]!,
          cp = add(X(NK), turned(chest, sub(v(p0, cl), v(p0, id.Neck!)))),
          s = X(SL + g);
        set(`${S}_Clavicle`, times(swing(turned(chest, sub(at0[SL + g]!, v(p0, cl))), sub(s, cp)), chest), cp);
        const ua = upper[g]!,
          fa = lower[g]!,
          wu = ua.d;
        carry(ua, wasC, chest, sub(X(EL + g), s));
        carry(fa, wu, ua.d, sub(X(WL + g), X(EL + g)));
        set(`${S}_UpperArm`, ua.d, s);
        set(`${S}_Forearm`, fa.d, X(EL + g));
        set(`${S}_Hand`, fa.d, X(WL + g));
        const th = upper[g + 2]!,
          sh = lower[g + 2]!,
          wt = th.d,
          ws = sh.d;
        carry(th, wasP, pelvis, sub(X(KL + g), X(HL + g)));
        // The kneecap faces the way the knee bends.
        const d = unit(th.dir),
          bent = cross(d, unit(sub(X(AL + g), X(KL + g)))),
          much = Math.hypot(...bent),
          w = ease((much - 0.25) / 0.4) * 0.22;
        if (w) {
          const l = turned(th.d, side[g]!),
            k0 = dot(l, d),
            flat = unit([l[0]! - d[0]! * k0, l[1]! - d[1]! * k0, l[2]! - d[2]! * k0]),
            to = unit(bent),
            ang = at(Math.atan2(dot(cross(flat, to), d), dot(flat, to)), -1.2, 1.2) * w;
          th.d = times(
            [d[0]! * Math.sin(ang / 2), d[1]! * Math.sin(ang / 2), d[2]! * Math.sin(ang / 2), Math.cos(ang / 2)],
            th.d,
          );
        }
        carry(sh, wt, th.d, sub(X(AL + g), X(KL + g)));
        carry(feet[g]!, ws, sh.d, sub(X(TL + g), X(AL + g)));
        set(`${S}_Thigh`, th.d, X(HL + g));
        set(`${S}_Calf`, sh.d, X(KL + g));
        set(`${S}_Foot`, feet[g]!.d, X(AL + g));
        set(`${S}_Toe0`, feet[g]!.d, X(TL + g));
      }
      for (let b = 0; b < N; b++) {
        mul(Q, (k * N + b) * 4, D[b]!, 0, q0, b * 4);
        P.set(pos[b]!, (k * N + b) * 3);
      }
    };

    /* ---------- the fall ---------- */
    keep(0);
    let n = 0,
      bed: Bed | null = null,
      turn = 0,
      pace = 0;
    const lies = () => cross(sub(X(HL), X(HR)), sub(X(NK), X(PE)))[1]! < 0,
      was = new Float64Array(51),
      last = (frames - 1) * SUB;
    const step = () => {
      n++;
      const t = n * STEP;
      was.set(x);
      const calm = ease((t - 0.75) / 0.6),
        drag = 1 - STEP * (0.5 + calm * 9);
      for (let i = 0; i < 51; i++) {
        const y = x[i]!;
        x[i] = y + (y - o[i]!) * drag - (i % 3 === 1 ? 9.81 * STEP * STEP : 0);
        o[i] = y;
      }
      const left = unit(sub(X(HL), X(HR))),
        up = unit(sub(X(NK), X(PE))),
        front = cross(left, up),
        alert = ease(t / 0.12) * (1 - ease((t - 0.55) / 0.35)) * STEP * STEP;
      // Hands go down and ahead of the shoulders to meet the grass.
      const flat = Math.hypot(front[0]!, front[2]!) || 1,
        tip = at(1 - up[1]!, 0, 1);
      if (alert)
        for (let g = 0; g < 2; g++) {
          const s = X(SL + g),
            h = X(WL + g),
            w = g ? -1 : 1,
            aim = [
              s[0] + (front[0]! / flat) * 0.34 * Math.max(0.2, -front[1]! + 0.3) + left[0]! * 0.1 * w,
              Math.max(0.03, s[1] - 0.62),
              s[2] + (front[2]! / flat) * 0.34 * Math.max(0.2, -front[1]! + 0.3) + left[2]! * 0.1 * w,
            ];
          nudge(WL + g, sub(aim, h), alert * 95 * (0.3 + tip));
        }
      if (t > GATHER) {
        // no longer thrown about: he turns himself over, ready to get up
        if (!bed) {
          bed = lies() ? beds.front : beds.back;
          tape.faceDown = bed === beds.front;
          turn = Math.atan2(x[3]! - x[0]!, x[5]! - x[2]!) - bed.head;
        }
        const w = ease((t - GATHER) / 0.6) * 0.055,
          sn = Math.sin(turn),
          cs = Math.cos(turn),
          B = bed.joints;
        for (let i = 1; i < 17; i++) {
          const a = i * 3,
            bx = B[a]!,
            bz = B[a + 2]!,
            d = [
              x[0]! + bx * cs + bz * sn - x[a]!,
              Math.max(THICK[i]!, B[a + 1]!) - x[a + 1]!,
              x[2]! + bz * cs - bx * sn - x[a + 2]!,
            ];
          for (let c = 0; c < 3; c++) {
            x[a + c]! += d[c]! * w;
            o[a + c]! += d[c]! * w * 0.85;
          }
        }
        const up = (B[1]! - x[1]!) * w;
        x[1]! += up;
        o[1]! += up * 0.85;
      }
      for (let r = 0; r < 9; r++) {
        for (const [a, b, lo, hi] of sticks) {
          const A = a * 3,
            B = b * 3,
            dx = x[B]! - x[A]!,
            dy = x[B + 1]! - x[A + 1]!,
            dz = x[B + 2]! - x[A + 2]!,
            d = Math.hypot(dx, dy, dz) || 1e-6,
            want = d < lo ? lo : d > hi ? hi : d;
          if (want === d) continue;
          const k = (d - want) / d / (LIGHT[a]! + LIGHT[b]!),
            ka = k * LIGHT[a]!,
            kb = k * LIGHT[b]!;
          x[A]! += dx * ka;
          x[A + 1]! += dy * ka;
          x[A + 2]! += dz * ka;
          x[B]! -= dx * kb;
          x[B + 1]! -= dy * kb;
          x[B + 2]! -= dz * kb;
        }
        const L = unit(sub(X(HL), X(HR))),
          U = unit(sub(X(NK), X(PE))),
          F = cross(L, U);
        for (let g = 0; g < 2; g++) {
          const d = unit(sub(X(KL + g), X(HL + g))),
            k = dot(L, d),
            hinge = unit([L[0]! - d[0]! * k, L[1]! - d[1]! * k, L[2]! - d[2]! * k]),
            ahead = cross(d, hinge),
            over = dot(sub(X(AL + g), X(KL + g)), ahead) + 0.02;
          if (over > 0 && 1 - k * k > 0.12) {
            nudge(AL + g, ahead, -over * 0.5);
            nudge(TL + g, ahead, -over * 0.4);
            nudge(KL + g, ahead, over * 0.3);
          } // knees bend one way
          const behind = -0.3 - dot(d, F);
          if (behind > 0) nudge(KL + g, F, behind * 0.2); // hips open a little backwards
          const out = dot(d, L) * (g ? -1 : 1);
          if (out > 0.62) nudge(KL + g, L, (g ? 1 : -1) * (out - 0.62) * 0.2);
          else if (out < -0.3) nudge(KL + g, L, (g ? -1 : 1) * (-0.3 - out) * 0.2);
          const toe = unit(sub(X(TL + g), X(AL + g))),
            shin = unit(sub(X(AL + g), X(KL + g))),
            point = dot(toe, shin);
          if (point > 0.86) nudge(TL + g, shin, -(point - 0.86) * 0.1);
          else if (point < -0.25) nudge(TL + g, shin, (-0.25 - point) * 0.1);
          for (const i of [EL + g, WL + g]) {
            const a = X(PE),
              b = X(NK),
              ab = sub(b, a),
              c = X(i),
              s = at(dot(sub(c, a), ab) / dot(ab, ab), 0, 1),
              away = sub(c, [a[0] + ab[0]! * s, a[1] + ab[1]! * s, a[2] + ab[2]! * s]),
              l = Math.hypot(...away) || 1e-6;
            if (l < 0.17) nudge(i, away, ((0.17 - l) / l) * 0.7);
          }
        }
        // Nobody cartwheels out of a trip: the hips sink before they pass over the shoulders, and the legs trail low.
        const over = x[PE * 3 + 1]! - x[NK * 3 + 1]! - 0.1;
        if (over > 0) {
          for (const i of [PE, HL, HR]) x[i * 3 + 1]! -= over * 0.12;
          x[NK * 3 + 1]! += over * 0.05;
        }
        for (let g = 0; g < 2; g++)
          for (const [i, room] of [
            [KL + g, 0.12],
            [AL + g, 0.2],
            [TL + g, 0.26],
          ] as const) {
            const h = x[i * 3 + 1]! - Math.max(0.12, x[PE * 3 + 1]!) - room;
            if (h > 0 && t > 0.15) x[i * 3 + 1]! -= h * 0.12;
          }
        const nod = sub(X(HD), X(NK)),
          ln = Math.hypot(...nod),
          c = dot(nod, U) / ln;
        if (c < 0.78)
          nudge(
            HD,
            sub(
              U.map((y) => y * ln),
              nod,
            ),
            0.3 * (0.78 - c),
          );
        for (let i = 0; i < 17; i++) {
          // grass: nothing sinks in, and it grips
          const y = i * 3 + 1,
            deep = THICK[i]! - x[y]!;
          if (deep <= 0) continue;
          x[y] = THICK[i]!;
          const mx = x[y - 1]! - o[y - 1]!,
            mz = x[y + 1]! - o[y + 1]!,
            m = Math.hypot(mx, mz) || 1e-9,
            hold = Math.min(1, ((i < 9 ? 0.16 : 0.24) * (1 + calm * 8) * deep) / m);
          x[y - 1]! -= mx * hold;
          x[y + 1]! -= mz * hold;
          if (o[y]! < x[y]! - 0.02) o[y] = x[y]! - 0.02;
        }
      }
      // Muscles move limbs against each other; they cannot carry the whole body. Only the first speed and the grass decide where it goes.
      let gx = 0,
        gy = 0,
        gz = 0,
        all = 0;
      for (let i = 0; i < 17; i++) {
        const m = 1 / LIGHT[i]!;
        gx += (x[i * 3]! - was[i * 3]!) * m;
        gy += (x[i * 3 + 1]! - was[i * 3 + 1]!) * m;
        gz += (x[i * 3 + 2]! - was[i * 3 + 2]!) * m;
        all += m;
      }
      gx /= all;
      gy /= all;
      gz /= all;
      const go = Math.hypot(gx, gz),
        may = Math.max(pace, 0.4 * STEP),
        cut = go > may ? 1 - may / go : 0,
        lift = Math.max(0, gy - 0.9 * STEP);
      if (n > 1 && (cut || lift))
        for (let i = 0; i < 51; i += 3) {
          x[i]! -= gx * cut;
          x[i + 1]! -= lift;
          x[i + 2]! -= gz * cut;
        }
      pace = n > 1 ? Math.min(go, may) : go;
      const most = (15 - 8 * ease((t - 0.1) / 0.5)) * STEP; // a limb has a top speed too
      for (let i = 0; i < 51; i += 3) {
        const dx = x[i]! - was[i]!,
          dy = x[i + 1]! - was[i + 1]!,
          dz = x[i + 2]! - was[i + 2]!,
          d = Math.hypot(dx, dy, dz);
        if (d > most) {
          const f = most / d;
          x[i] = was[i]! + dx * f;
          x[i + 1] = was[i + 1]! + dy * f;
          x[i + 2] = was[i + 2]! + dz * f;
        }
      }
      if (n % SUB === 0) keep(n / SUB);
    };
    const tape: Tape = {
      frames,
      seconds: SECONDS,
      q: Q,
      p: P,
      faceDown: false,
      need: (frame) => {
        const to = Math.min(last, frame * SUB);
        while (n < to) step();
      },
    };
    return tape;
  };
}
