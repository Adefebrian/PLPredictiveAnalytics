/**
 * Movement for the footballers, without any drawing in it.
 *
 * Every pose comes from recorded people. This file chooses and mixes them so that
 * the stride follows the ground covered, a boot that is down stays down, the body
 * leans into turns, the head follows the ball and the kick meets the ball exactly.
 */
import { at, ease, fromTo, mul, turnBy, wrap } from "./maths.ts";
import { bearing, openTo, stanceOf, type Bearing, type Job } from "./bearing.ts";
import { createFalls, nameBones, type Tape } from "./fall.ts";
import { above, poseAt, twoBones, type SavePlay } from "./keeper.ts";

type V = [number, number, number];
export type Clip = {
  name: string;
  frames: number;
  seconds: number;
  loop: boolean;
  stride: number;
  hit: number;
  q: Int16Array;
  root: Float32Array;
  ground: Uint8Array;
};
export type Part = {
  name: string;
  verts: number;
  index: Uint16Array;
  position: Float32Array;
  normal: Int8Array;
  tangent: Int8Array;
  uv: Float32Array;
  /** On a head, what each bone of the face moves; on the kit, which cloth points pull. */ extra: Float32Array;
  joints: Uint8Array;
  weights: Uint8Array;
};
export type Bone = { name: string; parent: number; p: number[]; q: number[]; rp: number[]; rq: number[] };
export type Kick = {
  kind: "pass" | "shot";
  /** How hard it is struck, 0 a tap to 1 with everything: a short pass needs hardly any backswing. */ power?: number;
  /** Seconds until the boot meets the ball; negative after. */ until: number;
  /** Where the ball is sent, as a heading. */ aim: number;
  ball: { x: number; y: number; z: number };
};
/** A touch with the ball at his feet. `dx, dz` is the way the ball goes from there; the first one of a spell brings it under control. */
export type Touch = {
  /** The same number for the same touch. */ key: number;
  /** Seconds until the boot is at the ball; negative after. */ until: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  first: boolean;
};
export type Dive = {
  /** Seconds since take-off; from COIL before it he loads his legs. */ t: number;
  /** +1 is a full dive to the keeper's left, -1 to the right, near 0 stays on his feet. */ side: number;
  /** 0 along the grass, 1 under the bar. */ high: number;
  /** How much the hands go to the ball, 0 to 1. */ hands: number;
  /** Where the ball will be met. */ to: { x: number; y: number; z: number };
  /** The way he faced at take-off; in the air nobody turns round. */ face: number;
};
/** Meeting the ball off the ground: a header, a diving header, an overhead kick. */
export type Leap = {
  kind: "head" | "dive" | "flip";
  /** Seconds until he meets it; negative after. */ until: number;
  ball: { x: number; y: number; z: number };
  /** Where he sends it, as a heading. */ aim: number;
};
/** Losing his feet. The body is handed to physics at the contact, then a recorded person gets up. */
export type Fall = {
  /** Seconds since the contact. */ t: number;
  /** The same number for the same fall. */ key: number;
  /** Where he was and how he was moving at the contact. */ x: number;
  z: number;
  vx: number;
  vz: number;
  /** Speed the contact adds to the upper body. */ push: { x: number; z: number };
  /** Where the other man's leg is, for a trip. */ from?: { x: number; z: number } | undefined;
  /** Pose of a keeper who lands from a dive. */ dive?: Dive | undefined;
  /** Or of a man coming down from a leap. */ leap?: Leap | undefined;
};
/** The ball in his hands. Each hand holds on with its own firmness, so one can let go before the other. */
export type Grip = {
  left: number;
  right: number;
  /** Where the ball is, or is about to arrive. */ to: { x: number; y: number; z: number };
  /** The way he means to send it, and how far he has turned to it, 0 to 1. */ face: number;
  turn: number;
  /** Seconds until an overarm throw leaves his hand; negative after. */ throwing?: number | undefined;
  /** Metres from the middle to each palm, when they hold no ball. */ wide?: number;
};
/** A man in the wall: how far his hands have come down in front of him, and metres he is off the ground (below zero he crouches). */
export type Guard = { hands: number; rise: number };
/** The trunk thrown to one side, and which way: a drop of the shoulder. Negative to the other side. */
export type Sway = { to: number; w: number };
/** A ball too close for comfort: the way he shrinks from it, how far, and how much his hands come in front of him, 0 to 1. */
export type Flinch = { to: number; w: number; tuck: number };
/** A boot taken round the front of the ball without touching it. `u` 0 to 1 through the circle; `out`: the side it ends on; `way`: how the ball runs. */
export type Round = { u: number; w: number; out: { x: number; z: number }; way: { x: number; z: number } };
/** How he stands as the ball comes to him and while a man is at his back: the way his hips face, how firmly, and how much he keeps his body between the man and the ball. */
export type Stand = { face: number; w: number; shield: number };
/** A keeper set for a shot, against how he stands otherwise: hips lower, boots wider, chest over them, hands out in front. Fitted to 30 real shots (scripts/checks/keeper.ts). */
const BRACE = [0.085, 0.11, 0.33, 0, 0.16];
/** Seconds before take-off at which a dive begins, seconds after it at which the ball is met, and how high shoulder and stretched arm reach from the boots. */
export const COIL = 0.42;
const MEETS = 0.34,
  SHOULDER = 1.45,
  ARM = 0.52;
/** Seconds a boot takes to come onto the ball, and off it. */
const ONTO = 0.19;
/** What a man at his back adds to his stance: lower, wider, chest forward, arms out to feel him. */
const SHIELD = [0.045, 0.045, 0.16, 0.42, 0.25];
/** A keeper's save, worked out beforehand: the whole movement, the seconds since its first frame and the way he faces in it. */
export type Saving = { play: SavePlay; t: number; face: number };
export type Input = {
  save?: Saving | undefined;
  stand?: Stand | undefined;
  sway?: Sway | undefined;
  round?: Round | undefined;
  flinch?: Flinch | undefined;
  x: number;
  z: number;
  vx: number;
  vz: number;
  ball: { x: number; y: number; z: number };
  kick?: Kick | undefined;
  touch?: Touch | undefined;
  dive?: Dive | undefined;
  fall?: Fall | undefined;
  leap?: Leap | undefined;
  grip?: Grip | undefined;
  guard?: Guard | undefined;
  /** On his toes for the ball, 0 to 1: low hips, chest over his boots, arms out, short quick steps. */ ready?:
    number | undefined;
  /** What he is doing at this moment, his place in the side, and how firmly he holds the stance, 0 to 1. */ manner?:
    { job: Job; place: string; band: string } | undefined;
  /** A look away from the ball: the way he looks and how far he has got there, 0 to 1. */ glance?:
    { to: number; w: number } | undefined;
  /** A keeper waiting for the shot, 0 to 1. */ brace?: number | undefined;
  cheer?: number;
  dt: number;
  snap: boolean;
};

export function readFootballer(buffer: ArrayBuffer) {
  const n = new Uint32Array(buffer, 0, 1)[0]!,
    base = 4 + n,
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const u8 = ([o, l]: [number, number]) => new Uint8Array(buffer, base + o, l),
    s8 = ([o, l]: [number, number]) => new Int8Array(buffer, base + o, l),
    f32 = ([o, l]: [number, number]) => new Float32Array(buffer, base + o, l / 4);
  const made = {
    bones: head.bones as Bone[],
    parts: head.meshes.map((m: any): Part => ({
      name: m.name,
      verts: m.verts,
      index: new Uint16Array(buffer, base + m.index[0], m.index[1] / 2),
      position: f32(m.position),
      normal: s8(m.normal),
      tangent: s8(m.tangent),
      uv: f32(m.uv),
      extra: f32(m.extra),
      joints: u8(m.joints),
      weights: u8(m.weights),
    })) as Part[],
    clips: Object.fromEntries(
      head.clips.map((c: any) => [
        c.name,
        { ...c, q: new Int16Array(buffer, base + c.q[0], c.q[1] / 2), root: f32(c.root), ground: u8(c.ground) },
      ]),
    ) as Record<string, Clip>,
  };
  for (const c of Object.values(made.clips)) square(c, made.bones);
  return made;
}
/** The first two bones share one place, and some recordings keep the hips turned half round against the body with the body turned back: the same man, but mixed with another recording he spins. Here every recording says it one way: the hips stay as at rest and the body carries the whole turn. */
function square(c: Clip, bones: Bone[]) {
  const [x, y, z, w] = bones[1]!.q as [number, number, number, number],
    N = bones.length;
  if (bones[1]!.name !== "Pelvis" || bones[1]!.parent !== 0 || bones.some((b, i) => i > 1 && b.parent === 0)) return;
  for (let i = 0; i < c.frames; i++) {
    const a = i * N * 4,
      q = c.q,
      mul = (A: number[], B: number[]) => [
        A[3]! * B[0]! + A[0]! * B[3]! + A[1]! * B[2]! - A[2]! * B[1]!,
        A[3]! * B[1]! - A[0]! * B[2]! + A[1]! * B[3]! + A[2]! * B[0]!,
        A[3]! * B[2]! + A[0]! * B[1]! - A[1]! * B[0]! + A[2]! * B[3]!,
        A[3]! * B[3]! - A[0]! * B[0]! - A[1]! * B[1]! - A[2]! * B[2]!,
      ];
    const world = mul([q[a]!, q[a + 1]!, q[a + 2]!, q[a + 3]!], [q[a + 4]!, q[a + 5]!, q[a + 6]!, q[a + 7]!]),
      root = mul(world, [-x, -y, -z, w]),
      l = Math.hypot(...root) || 1;
    for (let k = 0; k < 4; k++) {
      q[a + k] = Math.round((root[k]! / l) * 32767);
      q[a + 4 + k] = Math.round([x, y, z, w][k]! * 32767);
    }
  }
}
export type Footballer = ReturnType<typeof readFootballer>;

export function createRig(f: Footballer) {
  const N = f.bones.length,
    id = Object.fromEntries(f.bones.map((b, i) => [b.name, i])) as Record<string, number>,
    parent = f.bones.map((b) => b.parent),
    offset = f.bones.map((b) => b.p);
  const rest = new Float64Array(N * 4),
    restInv = new Float64Array(N * 4),
    restP = new Float64Array(N * 3);
  f.bones.forEach((b, i) => {
    rest.set(b.rq, i * 4);
    restInv.set([-b.rq[0]!, -b.rq[1]!, -b.rq[2]!, b.rq[3]!], i * 4);
    restP.set(b.rp, i * 3);
  });
  const GAIT = ["walk", "brisk", "jog", "run", "sprint"].map((n) => ({
    c: f.clips[n]!,
    v: f.clips[n]!.stride / f.clips[n]!.seconds,
  }));
  const IDLE = [f.clips.stand!, f.clips.breathe!],
    CHEER = ["cheerA", "cheerB", "cheerC", "cheerD"].map((n) => f.clips[n]!);
  const hip = [id.L_Thigh!, id.R_Thigh!],
    knee = [id.L_Calf!, id.R_Calf!],
    ankle = [id.L_Foot!, id.R_Foot!],
    toe = [id.L_Toe0!, id.R_Toe0!],
    legs = [0, 1].map(
      (g) =>
        Math.hypot(...(offset[knee[g]!]! as unknown as number[])) +
        Math.hypot(...(offset[ankle[g]!]! as unknown as number[])),
    );
  const arms = [id.L_UpperArm!, id.R_UpperArm!];
  const fore = [id.L_Forearm!, id.R_Forearm!],
    palm = [id.L_Hand!, id.R_Hand!],
    wanted: Bearing = [0, 0, 0, 0, 0],
    NIL: Bearing = [0, 0, 0, 0, 0];
  const twistShare = new Float64Array(N),
    lookShare = new Float64Array(N);
  twistShare[id.Spine1!] = 0.45;
  twistShare[id.Spine2!] = 0.55;
  lookShare[id.Neck!] = 0.4;
  lookShare[id.Head!] = 0.6;

  /* One shared mixing table; every player is worked out in turn. */
  const acc = new Float64Array(N * 4),
    root = new Float64Array(3),
    down = new Float64Array(2),
    wq = new Float64Array(N * 4),
    wp = new Float64Array(N * 3),
    t4 = new Float64Array(4),
    u4 = new Float64Array(4),
    t3 = new Float64Array(3);
  const clear = () => {
    acc.fill(0);
    root.fill(0);
    down.fill(0);
  };
  /** Adds a clip at `u` (0..1 through a loop, or seconds for a single action). */
  /** Two turns can be mixed the short or the long way round. Which one is chosen when a mix begins stays chosen until it ends: with limbs nearly opposed, choosing anew every picture throws an arm or a leg across the body. */
  type Held = { on: boolean; base: Float64Array; clip: Float64Array };
  const add = (c: Clip, u: number, w: number, held?: Held) => {
    if (w < 1e-4) {
      if (held) held.on = false;
      return;
    }
    const x = c.loop ? (((u % 1) + 1) % 1) * c.frames : at((u / c.seconds) * (c.frames - 1), 0, c.frames - 1.0001),
      i = Math.floor(x),
      j = c.loop ? (i + 1) % c.frames : Math.min(c.frames - 1, i + 1),
      k = x - i;
    for (let b = 0; b < N; b++) {
      const a = (i * N + b) * 4,
        d = (j * N + b) * 4,
        o = b * 4,
        q = c.q;
      const s = q[a]! * q[d]! + q[a + 1]! * q[d + 1]! + q[a + 2]! * q[d + 2]! + q[a + 3]! * q[d + 3]! < 0 ? -1 : 1;
      const qx = q[a]! * (1 - k) + s * q[d]! * k,
        qy = q[a + 1]! * (1 - k) + s * q[d + 1]! * k,
        qz = q[a + 2]! * (1 - k) + s * q[d + 2]! * k,
        qw = q[a + 3]! * (1 - k) + s * q[d + 3]! * k;
      let way = acc[o]! * qx + acc[o + 1]! * qy + acc[o + 2]! * qz + acc[o + 3]! * qw < 0 ? -1 : 1;
      if (held) {
        const B = held.base,
          C = held.clip;
        let sb = 1,
          sc = way;
        if (held.on) {
          sb =
            acc[o]! * B[o]! + acc[o + 1]! * B[o + 1]! + acc[o + 2]! * B[o + 2]! + acc[o + 3]! * B[o + 3]! < 0 ? -1 : 1;
          sc = qx * C[o]! + qy * C[o + 1]! + qz * C[o + 2]! + qw * C[o + 3]! < 0 ? -1 : 1;
          way = sb * sc;
        }
        B[o] = sb * acc[o]!;
        B[o + 1] = sb * acc[o + 1]!;
        B[o + 2] = sb * acc[o + 2]!;
        B[o + 3] = sb * acc[o + 3]!;
        C[o] = sc * qx;
        C[o + 1] = sc * qy;
        C[o + 2] = sc * qz;
        C[o + 3] = sc * qw;
      }
      if (held) {
        /* along the arc at one speed: straight across, two nearly opposed turns pass the middle in a flash */
        const A0 = acc[o]!,
          A1 = acc[o + 1]!,
          A2 = acc[o + 2]!,
          A3 = acc[o + 3]!,
          had = Math.hypot(A0, A1, A2, A3);
        if (had > 1e-4) {
          const l = Math.hypot(qx, qy, qz, qw) || 1,
            c0 = (way * (A0 * qx + A1 * qy + A2 * qz + A3 * qw)) / had / l,
            th = Math.acos(at(c0, -0.9998, 1)),
            sn = Math.sin(th),
            part = w / (w + had);
          if (sn > 0.02) {
            const k1 = (Math.sin((1 - part) * th) / sn / had) * (w + had),
              k2 = ((way * Math.sin(part * th)) / sn / l) * (w + had);
            acc[o] = A0 * k1 + qx * k2;
            acc[o + 1] = A1 * k1 + qy * k2;
            acc[o + 2] = A2 * k1 + qz * k2;
            acc[o + 3] = A3 * k1 + qw * k2;
            continue;
          }
        }
      }
      const g = (way * w) / 32767;
      acc[o]! += qx * g;
      acc[o + 1]! += qy * g;
      acc[o + 2]! += qz * g;
      acc[o + 3]! += qw * g;
    }
    if (held) held.on = true;
    for (let a = 0; a < 3; a++) root[a]! += (c.root[i * 3 + a]! * (1 - k) + c.root[j * 3 + a]! * k) * w;
    for (let a = 0; a < 2; a++) down[a]! += ((c.ground[i * 2 + a]! * (1 - k) + c.ground[j * 2 + a]! * k) / 255) * w;
  };

  /* ---------- a body from its joints ---------- */
  /** The turn that lays the first axis along a and the second as near as it can along b. */
  const basis = (o: Float64Array, i: number, a: ArrayLike<number>, b: ArrayLike<number>) => {
    let l = Math.hypot(a[0]!, a[1]!, a[2]!) || 1;
    const x0 = a[0]! / l,
      x1 = a[1]! / l,
      x2 = a[2]! / l,
      d = b[0]! * x0 + b[1]! * x1 + b[2]! * x2;
    let y0 = b[0]! - x0 * d,
      y1 = b[1]! - x1 * d,
      y2 = b[2]! - x2 * d;
    l = Math.hypot(y0, y1, y2) || 1;
    y0 /= l;
    y1 /= l;
    y2 /= l;
    const z0 = x1 * y2 - x2 * y1,
      z1 = x2 * y0 - x0 * y2,
      z2 = x0 * y1 - x1 * y0,
      T = x0 + y1 + z2;
    let x, y, z, w;
    if (T > 0) {
      const q = Math.sqrt(T + 1) * 2;
      w = q / 4;
      x = (y2 - z1) / q;
      y = (z0 - x2) / q;
      z = (x1 - y0) / q;
    } else if (x0 > y1 && x0 > z2) {
      const q = Math.sqrt(1 + x0 - y1 - z2) * 2;
      w = (y2 - z1) / q;
      x = q / 4;
      y = (y0 + x1) / q;
      z = (z0 + x2) / q;
    } else if (y1 > z2) {
      const q = Math.sqrt(1 + y1 - x0 - z2) * 2;
      w = (z0 - x2) / q;
      x = (y0 + x1) / q;
      y = q / 4;
      z = (z1 + y2) / q;
    } else {
      const q = Math.sqrt(1 + z2 - x0 - y1) * 2;
      w = (x1 - y0) / q;
      x = (z0 + x2) / q;
      y = (z1 + y2) / q;
      z = q / 4;
    }
    o[i] = x;
    o[i + 1] = y;
    o[i + 2] = z;
    o[i + 3] = w;
  };
  const at3 = (i: number) => [restP[i * 3]!, restP[i * 3 + 1]!, restP[i * 3 + 2]!],
    from3 = (a: number[], b: number[]) => [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  /** For every bone, what is left of its rest turn once its two axes are laid along the world's: after that any pose is one basis and one product. */
  const tail = new Float64Array(N * 4),
    own = (i: number, a: number[], b: number[]) => {
      const q = new Float64Array(4);
      basis(q, 0, a, b);
      q[0] = -q[0]!;
      q[1] = -q[1]!;
      q[2] = -q[2]!;
      mul(tail, i * 4, q, 0, rest, i * 4);
    };
  for (const n of ["Bip01", "Pelvis", "Spine", "Spine1", "Spine2", "Neck", "Head"]) own(id[n]!, [0, 1, 0], [0, 0, 1]);
  /** Which way an elbow and a knee point at rest, as seen from the line between the ends of the limb. */
  const joint0 = (a: number[], b: number[], c: number[]) => {
    const u = from3(a, c),
      l = u[0]! ** 2 + u[1]! ** 2 + u[2]! ** 2,
      m = from3(a, b),
      k = (m[0]! * u[0]! + m[1]! * u[1]! + m[2]! * u[2]!) / l;
    return [m[0]! - u[0]! * k, m[1]! - u[1]! * k, m[2]! - u[2]! * k];
  };
  const LIMBS = [
    ["L", 1],
    ["R", -1],
  ].map(([S, g]) => {
    const b = (n: string) => id[`${S}_${n}`]!,
      side = g as number,
      A = at3(b("UpperArm")),
      E = at3(b("Forearm")),
      W = at3(b("Hand")),
      H = at3(b("Thigh")),
      K = at3(b("Calf")),
      F = at3(b("Foot")),
      T = at3(b("Toe0")),
      out = joint0(A, E, W),
      palm0 = [-0.85 * side, -0.49, -0.18],
      fingers0 = [0.43 * side, -0.85, 0.29],
      ahead = [T[0]! - F[0]!, 0, T[2]! - F[2]!],
      cap = [0, 0, 1];
    own(b("Clavicle"), from3(at3(b("Clavicle")), A), [0, 0, 1]);
    own(b("UpperArm"), from3(A, E), out);
    own(b("Forearm"), from3(E, W), out);
    own(b("Hand"), fingers0, palm0);
    own(b("Thigh"), from3(H, K), cap);
    own(b("Calf"), from3(K, F), cap);
    own(b("Foot"), ahead, [0, 1, 0]);
    own(b("Toe0"), ahead, [0, 1, 0]);
    const wrist = new Float64Array(4),
      q = new Float64Array(4);
    basis(q, 0, from3(E, W), palm0);
    q[0] = -q[0]!;
    q[1] = -q[1]!;
    q[2] = -q[2]!;
    mul(wrist, 0, q, 0, rest, b("Forearm") * 4);
    return {
      clav: b("Clavicle"),
      up: b("UpperArm"),
      fore: b("Forearm"),
      hand: b("Hand"),
      thigh: b("Thigh"),
      calf: b("Calf"),
      foot: b("Foot"),
      toe: b("Toe0"),
      wrist,
      arm: [
        Math.hypot(...(from3(A, E) as [number, number, number])),
        Math.hypot(...(from3(E, W) as [number, number, number])),
      ] as const,
      leg: [
        Math.hypot(...(from3(H, K) as [number, number, number])),
        Math.hypot(...(from3(K, F) as [number, number, number])),
      ] as const,
    };
  });

  /* ---------- falling and getting up ---------- */
  const RISE = { front: f.clips.riseFront!, back: f.clips.riseBack! };
  const local = new Float64Array(N * 4),
    mine = new Float64Array(N * 4),
    z4 = new Float64Array(4),
    v3 = new Float64Array(3);
  /** Turns from world to parent space, for mixing whole poses joint by joint. */
  const toLocal = (o: Float64Array, w: { [i: number]: number; length: number }, k = 0) => {
    for (let i = 0; i < N; i++) {
      const q = parent[i]!,
        a = k + i * 4;
      if (q < 0) {
        for (let c = 0; c < 4; c++) o[i * 4 + c] = w[a + c]!;
        continue;
      }
      const b = k + q * 4;
      z4[0] = -w[b]!;
      z4[1] = -w[b + 1]!;
      z4[2] = -w[b + 2]!;
      z4[3] = w[b + 3]!;
      mul(o, i * 4, z4, 0, w as Float64Array, a);
    }
  };
  const blend4 = (o: Float64Array, i: number, a: ArrayLike<number>, b: Float64Array, w: number, j = i, m = i) => {
    const g = a[j]! * b[m]! + a[j + 1]! * b[m + 1]! + a[j + 2]! * b[m + 2]! + a[j + 3]! * b[m + 3]! < 0 ? -w : w;
    let l = 0;
    for (let c = 0; c < 4; c++) {
      o[i + c] = a[j + c]! * (1 - w) + b[m + c]! * g;
      l += o[i + c]! ** 2;
    }
    l = Math.sqrt(l) || 1;
    for (let c = 0; c < 4; c++) o[i + c]! /= l;
  };
  /** Joint positions for a set of joint turns, from the hips outwards. */
  const spread = (loc: Float64Array, x: number, y: number, z: number) => {
    for (let i = 0; i < N; i++) {
      const o = i * 4,
        r = i * 3,
        q = parent[i]!;
      if (q < 0) {
        for (let c = 0; c < 4; c++) wq[o + c] = loc[o + c]!;
        wp[r] = x;
        wp[r + 1] = y;
        wp[r + 2] = z;
        continue;
      }
      mul(wq, o, wq, q * 4, loc, o);
      const f0 = offset[i]!;
      turnBy(wp, r, wq, q * 4, f0[0]!, f0[1]!, f0[2]!);
      wp[r]! += wp[q * 3]!;
      wp[r + 1]! += wp[q * 3 + 1]!;
      wp[r + 2]! += wp[q * 3 + 2]!;
    }
  };
  /** One clip on its own: joint turns into `local`, hips into `root`. */
  const only = (c: Clip, u: number) => {
    clear();
    add(c, u, 1);
    for (let i = 0; i < N * 4; i += 4) {
      const m = Math.hypot(acc[i]!, acc[i + 1]!, acc[i + 2]!, acc[i + 3]!) || 1;
      for (let k = 0; k < 4; k++) local[i + k] = acc[i + k]! / m;
    }
  };
  /** Which way the head lies from the hips at the start of a get-up, and where the hips are. */
  const lying = (c: Clip): { head: number; x: number; z: number; face: number } => {
    only(c, 1e6);
    spread(local, 0, 0, 0);
    const l = hip[0]! * 3,
      r = hip[1]! * 3,
      face = Math.atan2(-(wp[l + 2]! - wp[r + 2]!), wp[l]! - wp[r]!); // which way he faces once up
    only(c, 0);
    spread(local, root[0]!, root[1]!, root[2]!);
    const n = id.Neck! * 3;
    return { head: Math.atan2(wp[n]! - wp[0]!, wp[n + 2]! - wp[2]!), x: root[0]!, z: root[2]!, face };
  };
  const START = { front: lying(RISE.front), back: lying(RISE.back) };
  nameBones(f.bones.map((b) => b.name));
  const falls = createFalls({
    N,
    wq,
    wp,
    id,
    toLocal,
    spread,
    pose: (c, t) => (only(f.clips[c]!, t), local),
    lift: (k, y) => {
      const S = k % 2 ? "R" : "L";
      if (k < 2) bend(id[`${S}_UpperArm`]!, id[`${S}_Forearm`]!, id[`${S}_Hand`]!, -1, 0, y, 0);
      else bend(hip[k - 2]!, knee[k - 2]!, ankle[k - 2]!, toe[k - 2]!, 0, y, 0);
    },
  });
  /** A fall with the get-up that fits how he ended up. */
  type Down = {
    key: number;
    tape: Tape;
    /** Known once the fall is over. */ clip: Clip | null;
    turn: number;
    /** Which way he faces when he is up. */ face: number;
    /** Where he will stand, in metres on the pitch. */ x: number;
    z: number;
    /** How long after the contact the fall was first seen: its own clock starts there. */ late: number;
    /** How long before the end his own stance starts to come in. */ home: number;
    ox: number;
    oz: number;
    end: number;
  };
  const UP = 0.55,
    HOME = 1.5;

  /* ---------- off the ground ---------- */
  /**
   * The two recordings give the pose; how high he goes is worked out from the ball and
   * gravity. `off` and `down` are the moments the boots leave and touch the grass, `meets`
   * the moment of contact, and the hips are given the height at which the boots stand.
   */
  const air = (c: Clip, off: number, down: number, meets: number) => {
    const low: number[] = [];
    for (let i = 0; i < c.frames; i++) {
      c.root.fill(0, i * 3, i * 3 + 3);
      only(c, (i / (c.frames - 1)) * c.seconds);
      spread(local, 0, 0, 0);
      low.push(
        -Math.min(
          wp[toe[0]! * 3 + 1]! - 0.025,
          wp[toe[1]! * 3 + 1]! - 0.025,
          wp[ankle[0]! * 3 + 1]! - 0.085,
          wp[ankle[1]! * 3 + 1]! - 0.085,
        ),
      );
    }
    const at0 = (t: number) => low[Math.round((t / c.seconds) * (c.frames - 1))]!,
      a = at0(off),
      b = down < c.seconds ? at0(down) : a;
    for (let i = 0; i < c.frames; i++) {
      const t = (i / (c.frames - 1)) * c.seconds,
        fly = t > off && t < down;
      c.root[i * 3 + 1] = fly ? a + ((b - a) * (t - off)) / (down - off) : low[i]!;
      c.ground[i * 2] = c.ground[i * 2 + 1] = fly ? 0 : 255;
    }
    only(c, meets);
    spread(local, root[0]!, root[1]!, root[2]!);
    return {
      c,
      off,
      down,
      meets,
      head: wp[id.Head! * 3 + 1]!,
      toe: Math.max(wp[toe[0]! * 3 + 1]!, wp[toe[1]! * 3 + 1]!),
    };
  };
  /** The somersault was stored too fast: its centre of mass falls at 27 m/s2 instead of 9.81. This is its true pace. */
  const TRUE_PACE = 0.61;
  const JUMP = air(f.clips.jump!, 0.42, 0.97, 0.69),
    FLIP = air(f.clips.flip!, 0.22, 9, 0.335),
    BEND = Object.fromEntries(
      (["Spine1", "Spine2", "Neck", "Head"] as const).map((n, i) => [id[n]!, [0.32, 0.3, 0.23, 0.15][i]!]),
    ) as Record<number, number>;

  const create = (seed: number, scale = 1, left = false) => {
    const s = {
      leapt: { on: false, base: new Float64Array(N * 4), clip: new Float64Array(N * 4) } as Held,
      phase: (seed * 0.6180339) % 1,
      idle: (seed * 0.377) % 1,
      cheer: seed % CHEER.length,
      cheerT: (seed * 0.23) % 1,
      dir: 0,
      dirV: 0,
      back: false,
      twist: 0,
      look: 0,
      lookV: 0,
      nod: 0,
      leanX: 0,
      leanZ: 0,
      pvx: 0,
      pvz: 0,
      scale,
      left,
      /** Whether this kick is struck with the left: his better foot, unless the ball lies on the other side of him. */ strikes:
        left,
      /** On his toes, 0 to 1. */ ready: 0,
      lock: [new Float64Array(3), new Float64Array(3)],
      off: [new Float64Array(3), new Float64Array(3)],
      held: [false, false],
      /** Whether a step began while the boot should have been on the grass: only then is it lifted over, and for the whole step. */ over: [
        false,
        false,
      ],
      /** Where a boot's step set out from, and how long it has been on its way. */ from: [
        new Float64Array(3),
        new Float64Array(3),
      ],
      swing: [9, 9],
      sit: 0,
      /** How he carries himself at this moment, eased. */ bear: [0, 0, 0, 0, 0] as Bearing,
      /** Which side of him the ball is, kept while it is nearly behind him. */ flank: 1,
      /** Which way his boots swing, seen from his hips. */ veer: [1, 0] as [number, number],
      /** 1 stepping forwards, -1 backwards. */ stepping: 1,
      /** The speed his way of moving belongs to. */ gait: 0,
      /** How much of his weight each boot carries, from the recordings. */ load: [0, 0],
      /** Which boot makes this touch. */ tap: { key: 0, foot: 0 },
      /** How far each boot steps aside for the ball. */ aside: [new Float64Array(2), new Float64Array(2)],
      /** Per bone: turn (4) and shift (3) from rest, ready for the graphics card. */
      out: new Float32Array(N * 8),
      head: new Float32Array(3),
      speed: 0,
      /** Where he is drawn; differs from where he was sent while he is down. */ x: 0,
      z: 0,
      down: null as Down | null,
      was: new Float64Array(N * 3),
      now: new Float64Array(N * 3),
      /** World turns of the last two frames. */ wasTurn: new Float64Array(N * 4),
      nowTurn: new Float64Array(N * 4),
    };
    const follow = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);

    /** Hands the pose of this instant, and the swing it has, to the fall. */
    const drop = (g: Fall, ox: number, oz: number, dt: number, late: number) => {
      const now = new Float64Array(N * 4),
        before = new Float64Array(N * 4),
        y = s.now[1]! / scale;
      toLocal(now, wq);
      if (dt > 0.004) toLocal(before, s.wasTurn);
      else before.set(now);
      const tape = falls({
        local: now,
        before,
        dt: dt > 0.004 ? dt : 0,
        x: (s.now[0]! - ox) / scale,
        y,
        z: (s.now[2]! - oz) / scale,
        vx: g.vx / scale,
        vy: g.dive ? at(dt > 0.004 ? (s.now[1]! - s.was[1]!) / dt : 0, -6, 2) / scale : 0,
        vz: g.vz / scale,
        push: { x: g.push.x / scale, z: g.push.z / scale },
        dive: !!g.dive,
        back: g.leap?.kind === "flip",
        key: g.key,
      });
      s.down = {
        key: g.key,
        tape,
        clip: null,
        turn: s.dir,
        face: s.dir,
        x: ox,
        z: oz,
        late,
        ox,
        oz,
        end: 1e9,
        home: 0.5,
      };
    };
    /** The fall is over: find the get-up that starts where he lies. */
    const finish = (d: Down) => {
      const { tape, ox, oz } = d,
        e = (tape.frames - 1) * N;
      const c = tape.faceDown ? RISE.front : RISE.back,
        st = tape.faceDown ? START.front : START.back,
        P = tape.p,
        n = (e + id.Neck!) * 3,
        turn = wrap(Math.atan2(P[n]! - P[e * 3]!, P[n + 2]! - P[e * 3 + 2]!) - st.head),
        sn = Math.sin(turn),
        cs = Math.cos(turn);
      const wx = P[e * 3]! - (st.x * cs + st.z * sn),
        wz = P[e * 3 + 2]! - (st.z * cs - st.x * sn);
      d.clip = c;
      d.turn = turn;
      d.face = wrap(turn + st.face);
      d.x = ox + wx * scale;
      d.z = oz + wz * scale;
      d.end = tape.seconds + c.seconds;
      /* His own stance comes in at the end of the recording, from where every joint of it is already turned nearly as it will be: never while he still rolls over. */
      only(c, c.seconds);
      const last = local.slice(),
        prev = local.slice();
      d.home = 0.15;
      for (let u = 1 / 60; u <= 0.5; u += 1 / 60) {
        only(c, c.seconds - u);
        let low = 1;
        for (let i = 0; i < N * 4; i += 4) {
          const g =
            local[i]! * prev[i]! +
              local[i + 1]! * prev[i + 1]! +
              local[i + 2]! * prev[i + 2]! +
              local[i + 3]! * prev[i + 3]! <
            0
              ? -1
              : 1;
          let m = 0;
          for (let k = 0; k < 4; k++) {
            prev[i + k] = g * local[i + k]!;
            m += prev[i + k]! * last[i + k]!;
          }
          low = Math.min(low, m);
        }
        if (low < 0.5) break;
        d.home = Math.max(d.home, u);
      }
    };
    /** Replaces the pose with the fall, the lying body, the get-up, then the player's own stance again. */
    const lie = (d: Down, t: number, px: number, pz: number) => {
      const T = d.tape,
        sx = (d.ox - px) / scale,
        sz = (d.oz - pz) / scale;
      if (t < T.seconds) {
        const x = at((t / T.seconds) * (T.frames - 1), 0, T.frames - 1.0001),
          i = Math.floor(x),
          k = x - i;
        for (let b = 0; b < N; b++) {
          const a = (i * N + b) * 4,
            e = a + N * 4,
            o = b * 4,
            g =
              T.q[a]! * T.q[e]! + T.q[a + 1]! * T.q[e + 1]! + T.q[a + 2]! * T.q[e + 2]! + T.q[a + 3]! * T.q[e + 3]! < 0
                ? -k
                : k;
          let l = 0;
          for (let c = 0; c < 4; c++) {
            wq[o + c] = T.q[a + c]! * (1 - k) + T.q[e + c]! * g;
            l += wq[o + c]! ** 2;
          }
          l = Math.sqrt(l);
          for (let c = 0; c < 4; c++) wq[o + c]! /= l;
          for (let c = 0; c < 3; c++)
            wp[b * 3 + c] =
              T.p[(i * N + b) * 3 + c]! * (1 - k) +
              T.p[((i + 1) * N + b) * 3 + c]! * k +
              (c === 0 ? sx : c === 2 ? sz : 0);
        }
        return;
      }
      const u = t - T.seconds,
        w = ease(u / UP),
        home = ease((t - (d.end - d.home)) / d.home),
        e = (T.frames - 1) * N;
      if (home > 0) toLocal(mine, wq);
      const mx = wp[0]!,
        my = wp[1]!,
        mz = wp[2]!;
      only(d.clip!, u);
      const h = d.turn / 2;
      z4[0] = 0;
      z4[1] = Math.sin(h);
      z4[2] = 0;
      z4[3] = Math.cos(h);
      mul(u4, 0, z4, 0, local, 0);
      local.set(u4, 0);
      turnBy(v3, 0, z4, 0, root[0]!, root[1]!, root[2]!);
      const x = v3[0]! + (d.x - px) / scale,
        y = v3[1]!,
        z = v3[2]! + (d.z - pz) / scale;
      if (home > 0) for (let i = 0; i < N * 4; i += 4) blend4(local, i, local, mine, home);
      spread(local, x + (mx - x) * home, y + (my - y) * home, z + (mz - z) * home); // He already lies almost exactly where the recording starts, so joints travel straight there and nothing swings through the grass.
      if (w < 1)
        for (let i = 0; i < N; i++) {
          const r = i * 3,
            k = (e + i) * 3;
          wp[r] = (T.p[k]! + sx) * (1 - w) + wp[r]! * w;
          wp[r + 1] = T.p[k + 1]! * (1 - w) + wp[r + 1]! * w;
          wp[r + 2] = (T.p[k + 2]! + sz) * (1 - w) + wp[r + 2]! * w;
          blend4(wq, i * 4, T.q, wq, w, (e + i) * 4);
        }
      // Mixing two poses can press a hand or a boot into the grass; it is lifted back out.
      for (let k = 0; k < 2; k++) {
        const S = k ? "R" : "L",
          hand = id[`${S}_Hand`]!,
          foot = Math.min(wp[ankle[k]! * 3 + 1]! - 0.05, wp[toe[k]! * 3 + 1]! - 0.02),
          palm = wp[hand * 3 + 1]! - 0.035;
        if (foot < 0) {
          const e = ease(-foot / 0.06);
          /* the knee is told which way is forward only as far as the boot is really moved */ bend(
            hip[k]!,
            knee[k]!,
            ankle[k]!,
            toe[k]!,
            0,
            -foot,
            0,
            Math.sin(d.face) * e,
            Math.cos(d.face) * e,
          );
        }
        if (palm < 0) bend(id[`${S}_UpperArm`]!, id[`${S}_Forearm`]!, hand, -1, 0, -palm, 0);
      }
    };

    /** Puts his bones where the save has his joints. Hands and boots are met exactly; the spine follows from the hips up. */
    const wear = (v: Saving, px: number, pz: number, ball?: { x: number; y: number; z: number }) => {
      const S = poseAt(v.play, v.t),
        q0 = new Float64Array(4),
        R = (p: ArrayLike<number>): V => [(p[0]! - px) / scale, p[1]! / scale, (p[2]! - pz) / scale],
        lay = (i: number, a: ArrayLike<number>, b: ArrayLike<number>, t: Float64Array = tail, j = i * 4) => {
          basis(q0, 0, a, b);
          mul(wq, i * 4, q0, 0, t, j);
        };
      const hang = (i: number) => {
          const q = parent[i]!,
            o = offset[i]!;
          turnBy(wp, i * 3, wq, q * 4, o[0]!, o[1]!, o[2]!);
          for (let c = 0; c < 3; c++) wp[i * 3 + c]! += wp[q * 3 + c]!;
        },
        joint = (i: number): V => [wp[i * 3]!, wp[i * 3 + 1]!, wp[i * 3 + 2]!],
        put = (i: number, p: V) => {
          for (let c = 0; c < 3; c++) wp[i * 3 + c] = p[c]!;
        },
        less = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      put(id.Bip01!, R(S.pelvis));
      lay(id.Bip01!, S.up, S.front);
      for (const [n, a, b] of [
        ["Pelvis", S.up, S.front],
        ["Spine", S.up, S.front],
        ["Spine1", S.up1, S.front1],
        ["Spine2", S.up2, S.front2],
        ["Neck", S.up2, S.front2],
      ] as const) {
        hang(id[n]!);
        lay(id[n]!, a, b);
      }
      {
        const u = S.up2;
        let l = S.look;
        if (!v.play.held && ball) {
          const w = ease((v.t - v.play.begin - 0.04) / 0.22),
            h = S.head,
            d: V = [ball.x - h[0], ball.y - h[1], ball.z - h[2]],
            n = Math.hypot(d[0], d[1], d[2]) || 1,
            f = S.front2,
            side: V = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]],
            x = (d[0] * side[0] + d[1] * side[1] + d[2] * side[2]) / n,
            y = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / n,
            up = (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / n,
            a = at(Math.atan2(x, y), -1.3, 1.3),
            c = Math.cos(a),
            e = Math.sin(a),
            q: V = [
              f[0] * c + side[0] * e + u[0] * up * 0.7,
              f[1] * c + side[1] * e + u[1] * up * 0.7,
              f[2] * c + side[2] * e + u[2] * up * 0.7,
            ];
          /* his eyes stay on it */ l = [l[0] + (q[0] - l[0]) * w, l[1] + (q[1] - l[1]) * w, l[2] + (q[2] - l[2]) * w];
        }
        const d = l[0] * u[0] + l[1] * u[1] + l[2] * u[2];
        hang(id.Head!);
        lay(id.Head!, [u[0] - l[0] * d, u[1] - l[1] * d, u[2] - l[2] * d], l);
      }
      LIMBS.forEach((B, k) => {
        hang(B.clav);
        const sh = R(S.shoulder[k]!);
        lay(B.clav, less(sh, joint(B.clav)), S.front2);
        hang(B.up);
        const A = joint(B.up),
          bent = S.out[k]!,
          [E0, W] = twoBones(A, R(S.wrist[k]!), B.arm[0], B.arm[1], bent),
          E = above(A, W, E0, 0.045) as V,
          w = less(W, A),
          l = w[0] ** 2 + w[1] ** 2 + w[2] ** 2 || 1,
          m = less(E, A),
          u = (m[0] * w[0] + m[1] * w[1] + m[2] * w[2]) / l,
          out: V = [m[0] - w[0] * u, m[1] - w[1] * u, m[2] - w[2] * u];
        lay(B.up, m, out);
        put(B.fore, E);
        lay(B.fore, less(W, E), out);
        basis(q0, 0, less(W, E), S.palm[k]!);
        mul(t4, 0, q0, 0, B.wrist, 0);
        blend4(wq, B.fore * 4, wq, t4, 0.55, B.fore * 4, 0);
        /* half of the turn of the hand is made by the forearm */ put(B.hand, W);
        lay(B.hand, S.fingers[k]!, S.palm[k]!);
        hang(B.thigh);
        const H = joint(B.thigh),
          h0 = R(S.hip[k]!),
          k0 = R(S.knee[k]!),
          a0 = R(S.ankle[k]!),
          [K0, An] = twoBones(
            H,
            a0,
            B.leg[0],
            B.leg[1],
            (() => {
              const w = less(a0, h0),
                l = w[0] ** 2 + w[1] ** 2 + w[2] ** 2 || 1,
                m = less(k0, h0),
                u = (m[0] * w[0] + m[1] * w[1] + m[2] * w[2]) / l;
              return [m[0] - w[0] * u, m[1] - w[1] * u, m[2] - w[2] * u] as V;
            })(),
          ),
          Kn = above(H, An, K0, 0.055) as V,
          shin = less(An, H),
          l2 = shin[0] ** 2 + shin[1] ** 2 + shin[2] ** 2 || 1,
          m2 = less(Kn, H),
          u2 = (m2[0] * shin[0] + m2[1] * shin[1] + m2[2] * shin[2]) / l2,
          cap: V = [m2[0] - shin[0] * u2, m2[1] - shin[1] * u2, m2[2] - shin[2] * u2];
        lay(B.thigh, m2, cap);
        put(B.calf, Kn);
        lay(B.calf, less(An, Kn), cap);
        put(B.foot, An);
        lay(B.foot, S.ahead[k]!, S.sole[k]!);
        hang(B.toe);
        lay(B.toe, S.ahead[k]!, S.sole[k]!);
      });
    };
    /** The save takes over from his own stance in a moment and hands him back to it at the end. */
    const SEAM = 0.13,
      BACK = 0.36,
      saved = (v: Saving) => Math.min(ease(v.t / SEAM), 1 - ease((v.t - v.play.seconds + BACK) / BACK));

    const update = (given: Input) => {
      let p = given;
      const g = p.fall;
      const save = p.save && p.save.t >= 0 && p.save.t < p.save.play.seconds ? p.save : undefined,
        sw = save ? saved(save) : 0;
      if (save) {
        p = { ...p, vx: p.vx * (1 - ease(save.t / 0.08)), vz: p.vz * (1 - ease(save.t / 0.08)) };
        if (sw > 0.999) {
          s.dir = save.face;
          s.dirV = 0;
        }
      }
      if (g && s.down?.key !== g.key) {
        // first sight of this fall: the pose at the contact, then physics
        const live = g.t < 0.06 && !p.snap,
          w = live ? p : g;
        update({
          ...p,
          x: w.x,
          z: w.z,
          vx: g.vx,
          vz: g.vz,
          kick: undefined,
          cheer: 0,
          dive: g.dive,
          leap: g.leap && { ...g.leap, until: Math.max(g.leap.until, -0.02) },
          fall: undefined,
          dt: live ? p.dt : 0,
          snap: !live,
        });
        drop(g, w.x, w.z, live ? p.dt : 0, live ? g.t : 0);
        p = { ...p, dt: 0 };
      }
      if (!g) s.down = null;
      const d = s.down,
        lain = d && g ? g.t - d.late : 0;
      if (d && g && !d.clip && lain >= d.tape.seconds) finish(d);
      const off = d && g ? 1 - ease((lain - d.end) / HOME) : 0;
      if (d && g && off > 0) {
        // drawn where he fell; once up, the difference is walked off
        const e = at((lain - d.end) / HOME, 0, 1),
          rate = e > 0 ? (-6 * e * (1 - e)) / HOME : 0,
          dx = d.x - p.x,
          dz = d.z - p.z;
        p = {
          ...p,
          x: p.x + dx * off,
          z: p.z + dz * off,
          vx: lain < d.end ? 0 : p.vx * (1 - off) + dx * rate,
          vz: lain < d.end ? 0 : p.vz * (1 - off) + dz * rate,
        };
      }
      const prone = !!d && !!g && lain < d.end;
      s.x = p.x;
      s.z = p.z;
      const { dt, snap } = p,
        v = Math.hypot(p.vx, p.vz),
        toBall = Math.atan2(p.ball.x - p.x, p.ball.z - p.z),
        going = v > 0.12 ? Math.atan2(p.vx, p.vz) : s.dir;
      s.speed = v;
      const kick = p.kick,
        swing = 0.42 + 0.58 * (kick?.power ?? 1),
        kw = kick
          ? swing *
            (kick.until > 0
              ? ease(1 - (kick.until - 0.1) / (0.12 + 0.22 * swing))
              : ease(1 + (kick.until + 0.2 * swing) / (0.2 + 0.22 * swing)))
          : 0;
      if (!kick) s.strikes = s.left;
      else if (kw < 0.03 || snap) {
        const u = Math.max(0, kick.until),
          h = s.dir + wrap(kick.aim - s.dir) * 0.78,
          bx = kick.ball.x - p.x - p.vx * u,
          bz = kick.ball.z - p.z - p.vz * u,
          lies = bx * Math.cos(h) - bz * Math.sin(h);
        s.strikes = lies > (s.left ? -0.14 : 0.14);
      }
      const grip = p.grip,
        left = grip?.throwing,
        tw = left === undefined ? 0 : left > 0 ? ease((0.86 - left) / 0.26) : ease(1 + (left + 0.28) / 0.42);

      const flying = !!p.dive && p.dive.t > 0;
      /* A leap: how high he has to go for this ball, and so how long he is in the air. */
      const leap = prone ? undefined : p.leap,
        /* once he is down the fall holds him, not the leap */ J = leap ? (leap.kind === "flip" ? FLIP : JUMP) : null,
        headed = leap && leap.kind !== "flip",
        dip = leap?.kind === "dive" ? 1.05 : 0;
      const rise = leap
          ? at(
              headed
                ? (leap.ball.y - 0.08) / scale - (dip ? J!.head * Math.cos(dip) + 0.1 : J!.head)
                : (leap.ball.y - 0.02) / scale - J!.toe,
              0.05,
              0.85,
            )
          : 0,
        hang = leap ? Math.sqrt((2 * rise * scale) / 9.81) : 0;
      const lw = !leap
          ? 0
          : leap.until > 0
            ? ease(1 - (leap.until - hang - 0.03) / (leap.kind === "flip" ? 0.3 : 0.2))
            : leap.kind === "head"
              ? ease(1 + (leap.until + hang + 0.06) / 0.26)
              : 1,
        aloft = leap && Math.abs(leap.until) < hang ? rise - (4.905 * leap.until * leap.until) / scale : 0;

      /* Which way the hips face: along the run, opened toward the ball as far as real men in his place open them at this speed. */
      s.ready = snap ? (p.ready ?? 0) : follow(s.ready, p.ready ?? 0, 5, dt);
      const job = p.manner?.job ?? "support",
        place = p.manner?.place ?? "",
        toward = wrap(toBall - going);
      if (Math.abs(toward) < 2.6 || snap) s.flank = Math.sign(toward) || 1;
      const settle = ease((v - 0.2) / 0.55),
        run =
          job === "carry" && p.manner
            ? going
            : going + openTo(p.manner ? stanceOf(job, place) : "other", v, Math.abs(toward) * s.flank);
      let aim = toBall + wrap(run - toBall) * settle;
      if (p.stand) aim += wrap(p.stand.face - aim) * p.stand.w;
      if (kick)
        aim +=
          wrap(kick.aim - aim) *
          0.78 *
          (kick.until > 0 ? ease(1 - (kick.until - 0.08) / 0.55) : ease(1 + (kick.until + 0.12) / 0.4));
      /* he opens his body to where the ball is going before he plays it, however softly */ if (leap)
        aim +=
          wrap(leap.aim + (headed ? 0 : Math.PI) - aim) *
          ease(1 - (leap.until - 0.25) / 0.45) *
          (leap.until < 0 && leap.kind === "head" ? lw : 1) *
          (headed && !dip ? 0.8 : 1);
      if (p.dive) aim = p.dive.face;
      if (grip) aim += wrap(grip.face - aim) * grip.turn;
      if (prone) {
        s.dir = aim = d!.face;
        s.dirV = 0;
      }
      if (p.guard && p.guard.rise > 0.005 && !snap) {
        aim = s.dir;
        s.dirV *= Math.exp(-6 * dt);
      } // nobody turns round in the air
      if (snap) {
        s.dir = aim;
        s.dirV = 0;
      } else {
        const o = 8.5 + v * 0.5,
          e = wrap(s.dir - aim),
          x = o * dt,
          k = 1 / (1 + x + 0.48 * x * x + 0.235 * x ** 3),
          m = (s.dirV + o * e) * dt;
        s.dirV = at((s.dirV - o * m) * k, -8, 8);
        s.dir = wrap(aim + (e + m) * k);
      }

      /* Stride: moves on with the ground covered, plus small steps when turning on the spot. */
      s.speed = v;
      const along = v * Math.cos(wrap(going - s.dir)),
        spin = Math.abs(s.dirV) * 0.16,
        ahead = v > 0.05 ? along / v : 1,
        pace = v + spin * (1 - ease((v - 0.3) / 1.2));
      // Turning from backing off to running, the legs slow, cross over and go the other way: they never change direction at once.
      if (v > 0.35 && (s.back ? ahead > -0.26 : ahead < -0.5)) s.back = !s.back;
      const sense = s.back ? -1 : 1;
      s.stepping = snap ? sense : follow(s.stepping, sense, 11, dt);
      const veer = wrap(going - s.dir - (s.stepping < 0 ? Math.PI : 0)),
        turned =
          v < 0.3 ? 0 : Math.abs(s.stepping) * ease((v - 0.3) / 0.5) * (1 - kw) * (1 - lw) * (flying || prone ? 0 : 1);
      s.veer[0] = snap
        ? 1 + (Math.cos(veer) - 1) * turned
        : follow(s.veer[0], 1 + (Math.cos(veer) - 1) * turned, 14, dt);
      s.veer[1] = snap ? Math.sin(veer) * turned : follow(s.veer[1], Math.sin(veer) * turned, 14, dt);
      const gait = (s.gait = snap ? pace : follow(s.gait, pace, 9, dt)); // the way he moves changes over a step, not between two pictures
      let k = 0;
      while (k < GAIT.length - 2 && gait > GAIT[k + 1]!.v) k++;
      const a = GAIT[k]!,
        b = GAIT[k + 1]!,
        mix = gait <= a.v ? 0 : ease((gait - a.v) / (b.v - a.v)),
        still = 1 - ease(gait / (GAIT[0]!.v * 0.85)),
        over = Math.max(1, gait / GAIT[4]!.v),
        stride =
          (a.c.stride * (1 - mix) + b.c.stride * mix) *
          over ** 0.6 *
          scale *
          Math.max(0.5, 1 - still) *
          (1 - 0.28 * s.ready * (1 - ease((v - 2) / 2))) *
          (1 - 0.42 * Math.abs(s.veer[1]));
      s.phase = (s.phase + (s.stepping * pace * dt) / Math.max(0.5, stride) + 1) % 1;
      s.idle = (s.idle + dt / IDLE[0]!.seconds) % 1;
      const joy = p.cheer ?? 0,
        busy = 1 - Math.max(kw, tw, lw),
        hands = joy * busy * (1 - lw) * (0.35 + 0.65 * still);
      const set =
        s.ready * busy * (1 - joy) * (1 - 0.75 * ease((v - 2.6) / 2.6)) * (grip || p.guard || prone || flying ? 0 : 1); // a man at full speed runs upright
      const bare = busy * (1 - joy) * (p.guard || prone || flying ? 0 : grip ? (p.brace ?? 0) : 1),
        brace = p.brace ?? 0,
        want = p.manner ? bearing(p.manner.band, place, v, wanted) : NIL,
        wall = p.stand?.shield ?? 0;
      for (let i = 0; i < 5; i++) {
        const w = (want[i]! + SHIELD[i]! * wall + BRACE[i]! * brace) * bare;
        s.bear[i] = snap ? w : follow(s.bear[i]!, w, flying ? 12 : 5, dt);
      }
      clear();
      add(a.c, s.phase, (1 - still) * (1 - mix) * busy * (1 - hands));
      add(b.c, s.phase, (1 - still) * mix * busy * (1 - hands));
      add(IDLE[seed % 2]!, s.idle, still * busy * (1 - hands));
      if (hands) {
        s.cheerT = (s.cheerT + dt / CHEER[s.cheer]!.seconds) % 1;
        add(CHEER[s.cheer]!, s.cheerT, hands);
      }
      if (kw) {
        const c = f.clips[`${kick!.kind}${s.strikes ? "L" : ""}`]!;
        add(c, at(c.hit - kick!.until, 0, c.seconds), kw);
      }
      if (tw) {
        const c = f.clips.throw!;
        add(c, at(c.hit - left!, 0, c.seconds), tw);
      }

      if (lw) {
        const u = leap!.until,
          out = Math.max(0.05, hang),
          t =
            u >= out
              ? J!.off - (u - out) * (headed ? 1 : TRUE_PACE)
              : u > 0
                ? J!.meets - (u / out) * (J!.meets - J!.off)
                : headed
                  ? -u < out
                    ? J!.meets + (-u / out) * (J!.down - J!.meets)
                    : J!.down + (-u - out)
                  : J!.meets;
        add(J!.c, at(t, 0, J!.c.seconds), lw, s.leapt);
      } else s.leapt.on = false;

      /* Lean: into turns, forward when pushing off, back when braking. */
      const calm =
          snap || !dt || save
            ? 0
            : 1 - 0.85 * (p.brace ?? 0) /* set low on two feet he takes it with his legs, not his trunk */,
        gx = calm && (calm * (p.vx - s.pvx)) / dt,
        gz = calm && (calm * (p.vz - s.pvz)) / dt;
      s.pvx = p.vx;
      s.pvz = p.vz;
      // A body stays up only when it leans by atan(a / g) into whatever pushes it: forward off the mark, back when braking, inward in a turn. The clips already carry a little of it.
      const push = Math.hypot(gx, gz),
        tip = push > 0.01 ? Math.min(0.52, Math.atan(push / 9.81) * (0.5 + 0.42 * ease((v - 1) / 4))) / push : 0;
      /* at a walk he takes the load with a wide step instead */ s.leanX = snap ? 0 : follow(s.leanX, gx * tip, 9, dt);
      s.leanZ = snap ? 0 : follow(s.leanZ, gz * tip, 9, dt);
      s.sit = snap ? 0 : follow(s.sit, at((push - 1.2) * 0.013, 0, 0.065) * busy, 6, dt); // the hips drop to take the load
      /* The trunk turns a little toward the ball, the head the rest of the way; and he looks round him as real men do. */
      const look = p.glance && !kick && !leap && !p.dive ? p.glance.w * (1 - joy) : 0,
        seen = wrap(toBall - s.dir),
        see = seen * (1 - ease((Math.abs(seen) - 1.9) / 0.8)) * (leap?.kind === "flip" ? 1 - lw : 1),
        far = Math.hypot(p.ball.x - p.x, p.ball.z - p.z);
      const sold = p.sway && !prone && !p.dive ? p.sway.w * (1 - kw) * (1 - lw) : 0,
        turnT =
          at(see, -1, 1) * (0.42 - 0.17 * ease((v - 1) / 3)) * (1 - kw) * (1 - joy) +
          (sold ? at(wrap(p.sway!.to - s.dir), -1.2, 1.2) * 0.3 * sold : 0);
      s.twist = snap ? turnT : follow(s.twist, turnT, 5 + 9 * Math.abs(sold), dt);
      const shy = p.flinch && !prone && !p.dive && !save ? p.flinch.w * (1 - lw) * (1 - 0.6 * kw) : 0;
      const more =
        at(
          (see * (1 - 0.85 * shy) + at(wrap((p.flinch?.to ?? 0) - s.dir), -0.8, 0.8) * 0.7 * shy) * (1 - look) +
            at(wrap((p.glance?.to ?? 0) - s.dir), -1.6, 1.6) * look -
            s.twist,
          -1.3,
          1.3,
        ) *
        (1 - joy);
      if (snap) {
        s.look = more;
        s.lookV = 0;
      } else {
        const o = 9 + 7 * look + 7 * shy,
          m = at(o * o * (more - s.look) - 2 * o * s.lookV, -90, 90);
        s.lookV = at(s.lookV + m * dt, -8.5, 8.5);
        s.look += s.lookV * dt;
      } // a head has weight: it speeds up, turns and slows down
      const tilt =
        0.12 * set +
        (at(Math.atan2((p.ball.y - 1.7) * 1, Math.max(1.4, far)), -0.6, 0.5) * (1 - look) - 0.05 * look) *
          (1 - joy) *
          (1 - lw * 0.6);
      s.nod = snap ? tilt : follow(s.nod, tilt, 6, dt);

      /* Put the skeleton together in the player's own space, already turned to face the right way. */
      const h = s.dir / 2,
        d4 = [0, Math.sin(h), 0, Math.cos(h)];
      let lx = s.leanZ,
        lz = -s.leanX,
        dx = 0,
        dy =
          -s.sit -
          s.bear[0] / scale -
          0.045 * Math.abs(s.veer[1]) * ease((v - 1.4) / 1.6) -
          set * 0.012 * still * Math.sin(s.idle * 118),
        dz = 0;
      if (p.dive) {
        // off the ground sideways, arms first, then down onto the hip
        // He sinks and leans over his boots, pushes off, and is stretched just so far that his hands meet the ball; then he comes down on his side.
        const u = p.dive.t,
          full = Math.abs(p.dive.side),
          stays = full < 0.35,
          rise = (0.06 + 0.3 * p.dive.high) * full,
          hop = (q: number) => (q <= 0 || q >= 0.62 ? 0 : 4 * rise * (q / 0.62) * (1 - q / 0.62)),
          air = hop(u);
        const far = Math.hypot(p.dive.to.x - p.x, p.dive.to.z - p.z) / scale,
          up = Math.max(0.05, p.dive.to.y / scale - hop(MEETS) - 0.12),
          long = Math.max(0.2, Math.hypot(far, up)),
          spare = Math.acos(at((SHOULDER ** 2 + long ** 2 - ARM ** 2) / (2 * SHOULDER * long), -1, 1)),
          meet = at(Math.atan2(far, up) - spare, 0, 1.38) * ease(full / 0.3);
        const roll =
            (meet * ease((u + 0.2) / (MEETS + 0.2)) + (stays ? 0 : (1.4 - meet) * ease((u - MEETS) / 0.3))) *
            (stays ? 1 - ease((u - 1.15) / 0.8) : 1) *
            Math.sign(p.dive.side || 1),
          coil = 0.12 * ease((u + COIL) / 0.24) * (1 - ease((u + 0.14) / 0.16));
        // He falls towards the ball, not simply to his side: at most fifty degrees apart, so he never dives backwards.
        const flank = s.dir + (roll < 0 ? -1 : 1) * (Math.PI / 2),
          way = flank + at(wrap(Math.atan2(p.dive.to.x - p.x, p.dive.to.z - p.z) - flank), -0.87, 0.87) * full,
          fall = Math.abs(roll);
        lx += Math.cos(way) * fall;
        lz -= Math.sin(way) * fall;
        dy = dy * (1 - ease((u + 0.1) / 0.14)) - coil + air + 0.13 * Math.sin(fall) * ease(u / 0.12);
      }
      if (sold) {
        lx += Math.cos(p.sway!.to) * 0.11 * sold;
        lz -= Math.sin(p.sway!.to) * 0.11 * sold;
        dy -= (0.05 * Math.abs(sold)) / scale;
      }
      if (shy) {
        lx += Math.cos(p.flinch!.to) * 0.17 * shy;
        lz -= Math.sin(p.flinch!.to) * 0.17 * shy;
        dy -= (0.17 * shy) / scale;
      }
      let nodding = s.bear[2]! + 0.42 * shy;
      if (lw) {
        // arched back on the way up, then the whole trunk goes through the ball
        const u = leap!.until;
        dy += aloft;
        if (headed && !dip)
          nodding +=
            lw *
            (u > 0.09
              ? -0.32 * ease(1 - (u - 0.09) / 0.24)
              : u > -0.09
                ? -0.32 + 0.78 * ease((0.09 - u) / 0.18)
                : 0.46 * ease(1 + (u + 0.09) / 0.3));
        if (dip) {
          const a = dip * ease(1 - (u - 0.02) / Math.min(0.42, hang + 0.2));
          /* he tips over from the moment he leaves for it */ lx += Math.cos(s.dir) * a;
          lz -= Math.sin(s.dir) * a;
        }
      }
      if (p.guard) dy += p.guard.rise / scale;
      const la = Math.hypot(lx, lz),
        ls = la > 1e-5 ? Math.sin(la / 2) / la : 0,
        l4 = [lx * ls, 0, lz * ls, Math.cos(la / 2)];
      mul(t4, 0, l4, 0, d4, 0);
      for (let i = 0; i < N; i++) {
        const o = i * 4,
          r = i * 3,
          m = Math.hypot(acc[o]!, acc[o + 1]!, acc[o + 2]!, acc[o + 3]!) || 1;
        acc[o]! /= m;
        acc[o + 1]! /= m;
        acc[o + 2]! /= m;
        acc[o + 3]! /= m;
        const q = parent[i]!;
        if (q < 0) {
          mul(wq, o, t4, 0, acc, o);
          turnBy(wp, r, t4, 0, root[0]!, root[1]!, root[2]!);
          continue;
        }
        mul(wq, o, wq, q * 4, acc, o);
        const f0 = offset[i]!;
        turnBy(wp, r, wq, q * 4, f0[0]!, f0[1]!, f0[2]!);
        wp[r]! += wp[q * 3]!;
        wp[r + 1]! += wp[q * 3 + 1]!;
        wp[r + 2]! += wp[q * 3 + 2]!;
        const yaw = twistShare[i]! * s.twist + lookShare[i]! * s.look;
        if (yaw) {
          u4[0] = 0;
          u4[1] = Math.sin(yaw / 2);
          u4[2] = 0;
          u4[3] = Math.cos(yaw / 2);
          const c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          mul(wq, o, u4, 0, c, 0);
        }
        if (Math.abs(s.bear[3]) > 0.004 && (i === arms[0] || i === arms[1])) {
          const n = (i === arms[0] ? 1 : -1) * s.bear[3],
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = Math.sin(s.dir) * Math.sin(n / 2);
          u4[1] = 0;
          u4[2] = Math.cos(s.dir) * Math.sin(n / 2);
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
        if (Math.abs(s.bear[4]) > 0.004 && (i === fore[0] || i === fore[1])) {
          // the elbow bends a little more or less, in the plane it already bends in
          const U = q * 3,
            c0 = offset[palm[i === fore[0] ? 0 : 1]!]!;
          turnBy(v3, 0, wq, o, c0[0]!, c0[1]!, c0[2]!);
          const ax = wp[r]! - wp[U]!,
            ay = wp[r + 1]! - wp[U + 1]!,
            az = wp[r + 2]! - wp[U + 2]!,
            gx = v3[0]! + Math.sin(s.dir) * 0.04,
            gy = v3[1]!,
            gz = v3[2]! + Math.cos(s.dir) * 0.04,
            X = ay * gz - az * gy,
            Y = az * gx - ax * gz,
            Z = ax * gy - ay * gx,
            l = Math.hypot(X, Y, Z) || 1,
            n = s.bear[4],
            h = Math.sin(n / 2) / l,
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = X * h;
          u4[1] = Y * h;
          u4[2] = Z * h;
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
        if (nodding && BEND[i]) {
          const n = nodding * BEND[i]!,
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = Math.cos(s.dir) * Math.sin(n / 2);
          u4[1] = 0;
          u4[2] = -Math.sin(s.dir) * Math.sin(n / 2);
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
        if (shy && BEND[i]) {
          const n = 0.5 * shy * BEND[i]!,
            to = p.flinch!.to,
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = Math.cos(to) * Math.sin(n / 2);
          u4[1] = 0;
          u4[2] = -Math.sin(to) * Math.sin(n / 2);
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
        if (sold && BEND[i]) {
          const n = 0.36 * sold * BEND[i]!,
            to = p.sway!.to,
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = Math.cos(to) * Math.sin(n / 2);
          u4[1] = 0;
          u4[2] = -Math.sin(to) * Math.sin(n / 2);
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
        if (lookShare[i]) {
          const fy = s.dir + s.twist + s.look,
            n = -s.nod * lookShare[i]! * 0.8,
            c = [wq[o]!, wq[o + 1]!, wq[o + 2]!, wq[o + 3]!];
          u4[0] = Math.cos(fy) * Math.sin(n / 2);
          u4[1] = 0;
          u4[2] = -Math.sin(fy) * Math.sin(n / 2);
          u4[3] = Math.cos(n / 2);
          mul(wq, o, u4, 0, c, 0);
        }
      }
      if (headed) {
        // the forehead is exactly at the ball when he meets it
        const w = ease(1 - Math.abs(leap!.until) / Math.max(0.12, hang)),
          H = id.Head! * 3,
          f0 = Math.sin(leap!.aim),
          f1 = Math.cos(leap!.aim),
          on = w * 0.95;
        dx += on * at((leap!.ball.x - f0 * 0.19 - p.x) / scale - wp[H]!, -0.35, 0.35);
        dz += on * at((leap!.ball.z - f1 * 0.19 - p.z) / scale - wp[H + 2]!, -0.35, 0.35);
        dy += on * at((leap!.ball.y - 0.08) / scale - wp[H + 1]! - dy, -0.12, 0.12);
      }
      if (p.dive) reachFor(p, dx, dy, dz);
      if (grip) carry(p, grip, s.dir);
      if (p.guard && p.guard.hands > 0.002) shield(p.guard.hands, s.dir);
      else if (p.flinch && p.flinch.tuck * (1 - lw) > 0.002 && !prone && !grip && !save)
        shield(p.flinch.tuck * 0.9 * (1 - lw), s.dir);

      /* The touch: the boot on the ball's side makes it, and if the ball is straight ahead the one that is in the air by then. */
      const tap = p.touch && !prone ? p.touch : undefined;
      let tapW = 0;
      if (tap) {
        if (s.tap.key !== tap.key) {
          const u = Math.max(0, tap.until),
            rx = tap.x - p.x - p.vx * u,
            rz = tap.z - p.z - p.vz * u,
            left = rx * Math.cos(s.dir) - rz * Math.sin(s.dir),
            ph = (((s.phase + (s.stepping * pace * u) / Math.max(0.5, stride)) % 1) + 1) % 1,
            c = mix > 0.5 ? b.c : a.c,
            i = Math.min(c.frames - 1, Math.floor(ph * c.frames)) * 2,
            on = 1 - still,
            cost = [
              Math.max(0, -left) * 4 + (c.ground[i]! / 255) * on,
              Math.max(0, left) * 4 + (c.ground[i + 1]! / 255) * on,
            ];
          s.tap = { key: tap.key, foot: cost[0]! < cost[1]! ? 0 : 1 };
        }
        tapW = tap.until > 0 ? ease(1 - tap.until / 0.27) : ease(1 + tap.until / 0.2);
        tapW *= (1 - ease(kw * 1.6)) * (1 - lw);
      }
      const round = p.round && !prone && !kick && !leap ? p.round : undefined,
        circles = round ? (round.out.x * Math.cos(s.dir) - round.out.z * Math.sin(s.dir) > 0 ? 0 : 1) : -1;
      /** Where the middle of the boot has to be for its side to rest against the ball, seen from where his body is at that moment: the leg swings with him and is there exactly on time. */
      const REACH = 0.155,
        behind = (x: number, y: number, z: number, dx0: number, dz0: number, u: number): [number, number, number] => [
          (x - dx0 * REACH - p.x - p.vx * u) / scale - dx,
          y / scale - dy,
          (z - dz0 * REACH - p.z - p.vz * u) / scale - dz,
        ];
      /* Boots: one that is down stays where it landed. The ball of the foot is held, so the heel can still roll up over it. */
      for (let g = 0; g < 2; g++) {
        const A0 = ankle[g]! * 3,
          T0 = toe[g]! * 3,
          off = s.off[g]!,
          lock = s.lock[g]!,
          apart = (g ? -1 : 1) * (s.bear[1] / scale + 0.03 * Math.abs(s.veer[1])),
          sn = Math.sin(s.dir),
          cs = Math.cos(s.dir),
          F = wp[T0]! * sn + wp[T0 + 2]! * cs - 0.06,
          on = F * (s.veer[0] - 1),
          out = apart + 0.3 * Math.tanh((F * s.veer[1]) / 0.3),
          putX = on * sn + out * cs,
          putZ = on * cs - out * sn,
          fx = (wp[T0]! + putX) * scale + p.x,
          fy = wp[T0 + 1]! * scale,
          fz = (wp[T0 + 2]! + putZ) * scale + p.z; // the swing of the leg goes the way he moves, not the way his hips face
        const tapping = tapW > 0.02 && s.tap.foot === g,
          circling = round && g === circles ? round.w * (tapping ? 1 - tapW : 1) : 0,
          striking = (kick && g === (s.strikes ? 0 : 1) && Math.abs(kick.until) < 0.16) ?? false,
          grounded =
            !tapping &&
            !striking &&
            circling < 0.05 &&
            !flying &&
            !aloft &&
            !(p.guard && p.guard.rise > 0.005) &&
            down[g]! > (s.held[g] ? 0.18 : 0.42) &&
            dt > 0 &&
            !snap;
        /* A boot that has to move takes a step: it comes up, goes over and lands. It never jumps, and it does not come down again before the step is done. */
        const H0 = hip[g]! * 3,
          need = s.held[g]
            ? Math.hypot(
                (lock[0]! - p.x) / scale - wp[H0]! + wp[A0]! - wp[T0]!,
                wp[A0 + 1]! - wp[H0 + 1]! - s.sit,
                (lock[2]! - p.z) / scale - wp[H0 + 2]! + wp[A0 + 2]! - wp[T0 + 2]!,
              )
            : 0,
          span = legs[g]! * 0.995,
          other = s.held[1 - g] ? 0.24 : 0.36;
        s.load[g] = down[g]!;
        const from = s.from[g]!,
          T = at(0.27 - 0.028 * v, 0.13, 0.27);
        if (snap) {
          off.fill(0);
          from.fill(0);
          s.held[g] = false;
          s.swing[g] = 9;
        } else if (s.held[g] && grounded && Math.hypot(lock[0]! - fx, lock[2]! - fz) < other && need < span) {
          off[0] = lock[0]! - fx;
          off[2] = lock[2]! - fz;
          off[1] = 0;
        } else {
          if (s.held[g]) {
            s.held[g] = false;
            s.swing[g] = 0;
            s.over[g] = grounded;
            from[0] = off[0]!;
            from[2] = off[2]!;
          }
          s.swing[g]! += dt;
          const u = Math.min(1, s.swing[g]! / T),
            k = 1 - ease(u),
            size = Math.hypot(from[0]!, from[2]!);
          off[0] = from[0]! * k;
          off[2] = from[2]! * k;
          off[1] = s.over[g] ? Math.sin(Math.PI * u) * Math.min(0.07, size * 0.45) : 0;
          if (grounded && u >= 1) {
            lock[0] = fx + off[0]!;
            lock[1] = fy;
            lock[2] = fz + off[2]!;
            s.held[g] = true;
            off[1] = 0;
          }
        }
        let ox = off[0]! / scale + putX,
          oy = off[1]! / scale,
          oz = off[2]! / scale + putZ;
        const kicking = (kick ?? (leap && !headed ? leap : undefined)) && g === (s.strikes ? 0 : 1),
          meet = kick ?? leap;
        if (leap && !headed && !kicking) {
          const w = lw * ease(1 - (leap.until - 0.04) / 0.14);
          oy -= 0.5 * w;
        } // the other leg swings down against it
        if (kicking) {
          // the instep, not the ankle, meets the ball
          const w = ease(1 - Math.abs(meet!.until) / ONTO),
            T = toe[g]! * 3;
          if (w) {
            if (kick) {
              const c = behind(
                kick.ball.x,
                Math.max(0.085, kick.ball.y - 0.03),
                kick.ball.z,
                Math.sin(kick.aim),
                Math.cos(kick.aim),
                kick.until,
              );
              ox += w * (c[0] - (wp[A0]! + wp[T]!) / 2 - ox);
              oy += w * (c[1] - (wp[A0 + 1]! + wp[T + 1]!) / 2 - oy);
              oz += w * (c[2] - (wp[A0 + 2]! + wp[T + 2]!) / 2 - oz);
            } else {
              ox += w * ((meet!.ball.x - p.x) / scale - wp[T]!) * 0.9;
              oy += w * (Math.max(0.1, meet!.ball.y) / scale - wp[T + 1]! - dy) * 0.95;
              oz += w * ((meet!.ball.z - p.z) / scale - wp[T + 2]!) * 0.9;
            }
            const l = Math.hypot(ox, oy, oz);
            if (l > 0.5) {
              ox *= 0.5 / l;
              oy *= 0.5 / l;
              oz *= 0.5 / l;
            }
          }
        }
        if (tapping) {
          const T = toe[g]! * 3,
            c = behind(tap!.x, at(tap!.y - 0.02, 0.085, 0.75), tap!.z, tap!.dx, tap!.dz, tap!.until),
            mx = c[0] - (wp[A0]! + wp[T]!) / 2,
            my = c[1] - (wp[A0 + 1]! + wp[T + 1]!) / 2,
            mz = c[2] - (wp[A0 + 2]! + wp[T + 2]!) / 2,
            l = Math.hypot(mx, my, mz),
            k = tapW * Math.min(1, 0.55 / Math.max(0.01, l));
          ox += k * mx - tapW * ox;
          oy += k * my - tapW * oy;
          oz += k * mz - tapW * oz;
        }
        if (circling) {
          // from the inside, round the front, and down on the far side
          const T = toe[g]! * 3,
            a = 3.5 - 3.4 * round!.u,
            r = 0.31,
            f0 = r * Math.sin(a),
            f1 = r * Math.cos(a) * 1.05,
            x = p.ball.x + round!.way.x * f0 + round!.out.x * f1,
            z = p.ball.z + round!.way.z * f0 + round!.out.z * f1,
            mx = (x - p.x) / scale - dx - (wp[A0]! + wp[T]!) / 2,
            my = (0.1 + 0.13 * Math.sin(Math.PI * round!.u)) / scale - dy - (wp[A0 + 1]! + wp[T + 1]!) / 2,
            mz = (z - p.z) / scale - dz - (wp[A0 + 2]! + wp[T + 2]!) / 2,
            l = Math.hypot(mx, my, mz),
            k = circling * Math.min(1, 0.6 / Math.max(0.01, l));
          ox += k * mx - circling * ox;
          oy += k * my - circling * oy;
          oz += k * mz - circling * oz;
        }
        if (p.dive && p.dive.t > -0.04) {
          // in the air the leg on the side he falls to comes up, the one he pushed off with stays long
          const near = g === (p.dive.side > 0 ? 0 : 1),
            w = ease((p.dive.t + 0.04) / 0.26) * Math.abs(p.dive.side),
            H = hip[g]! * 3,
            ux = wp[H]! - wp[A0]!,
            uy = wp[H + 1]! - wp[A0 + 1]!,
            uz = wp[H + 2]! - wp[A0 + 2]!,
            l = Math.hypot(ux, uy, uz) || 1,
            up = near ? 0.24 : 0.03,
            on = near ? 0.16 : -0.1;
          ox += w * ((ux / l) * up + sn * on);
          oy += w * (uy / l) * up;
          oz += w * ((uz / l) * up + cs * on);
        }
        /* The ball is solid: a boot that is only passing goes round it. */
        const own =
          1 -
          Math.max(
            circling,
            tapping ? tapW : 0,
            kicking ? ease(1 - Math.abs(meet!.until) / ONTO) : 0,
            prone || p.dive || grip ? 1 : 0,
          );
        let wx = 0,
          wz = 0;
        const aside = s.aside[g]!;
        if (own > 0.01 && p.ball.y < 0.5 && far < 1.4) {
          const T = toe[g]! * 3,
            mx = ((wp[A0]! + wp[T]!) / 2 + ox + dx) * scale + p.x - p.ball.x,
            my = ((wp[A0 + 1]! + wp[T + 1]!) / 2 + oy + dy) * scale - p.ball.y,
            mz = ((wp[A0 + 2]! + wp[T + 2]!) / 2 + oz + dz) * scale + p.z - p.ball.z,
            l = Math.hypot(mx, my, mz);
          const D = 0.44,
            h = Math.hypot(mx, mz),
            want =
              l < D ? Math.sqrt(h * h + (0.21 * (1 - l / D) * (1 - at((my - 0.12) / 0.2, 0, 1))) ** 2 * 2.2) - h : 0,
            out = g ? -1 : 1,
            bx = mx + Math.cos(s.dir) * out * 0.09,
            bz = mz - Math.sin(s.dir) * out * 0.09,
            bl = Math.hypot(bx, bz) || 1,
            k = (own * want) / scale;
          wx = (bx / bl) * k;
          wz = (bz / bl) * k;
        }
        aside[0] = snap ? wx : follow(aside[0]!, wx, 26, dt);
        aside[1] = snap ? wz : follow(aside[1]!, wz, 26, dt);
        ox += aside[0]!;
        oz += aside[1]!;
        const sink = Math.min(wp[A0 + 1]! - 0.075, wp[toe[g]! * 3 + 1]! - 0.018) + oy + dy;
        if (sink < 0) oy -= sink; // never through the grass
        if (leap && !headed) {
          /* on his back in the air a knee bends the way his own hips face, not the way he ran */
          const L = hip[0]! * 3,
            R = hip[1]! * 3,
            U = id.Neck! * 3,
            B = id.Pelvis! * 3,
            ax = wp[L]! - wp[R]!,
            ay = wp[L + 1]! - wp[R + 1]!,
            az = wp[L + 2]! - wp[R + 2]!,
            bx = wp[U]! - wp[B]!,
            by = wp[U + 1]! - wp[B + 1]!,
            bz = wp[U + 2]! - wp[B + 2]!,
            nx = ay * bz - az * by,
            ny = az * bx - ax * bz,
            nz = ax * by - ay * bx,
            n = Math.hypot(nx, ny, nz) || 1;
          bend(hip[g]!, knee[g]!, ankle[g]!, toe[g]!, ox, oy, oz, nx / n, nz / n, ny / n);
        } else bend(hip[g]!, knee[g]!, ankle[g]!, toe[g]!, ox, oy, oz, Math.sin(s.dir), Math.cos(s.dir));
      }
      if (save && sw > 0) {
        if (sw < 0.999) toLocal(mine, wq);
        const mx = wp[0]! + dx,
          my = wp[1]! + dy,
          mz = wp[2]! + dz;
        wear(save, p.x, p.z, p.ball);
        dx = dy = dz = 0;
        if (sw > 0.999)
          for (let k = 0; k < 2; k++) {
            s.held[k] = false;
            s.off[k]!.fill(0);
            s.from[k]!.fill(0);
            s.swing[k] = 9;
          } /* until then his boots stay where they stood */
        if (sw < 0.999) {
          const x = wp[0]!,
            y = wp[1]!,
            z = wp[2]!;
          toLocal(local, wq);
          for (let i = 0; i < N * 4; i += 4) blend4(local, i, mine, local, sw);
          spread(local, mx + (x - mx) * sw, my + (y - my) * sw, mz + (z - mz) * sw);
          if (grip) carry(p, { ...grip, left: grip.left * (1 - sw), right: grip.right * (1 - sw) }, s.dir);
          for (let k = 0; k < 2; k++) {
            const foot = Math.min(wp[ankle[k]! * 3 + 1]! - 0.075, wp[toe[k]! * 3 + 1]! - 0.018);
            if (foot < 0) bend(hip[k]!, knee[k]!, ankle[k]!, toe[k]!, 0, -foot, 0, Math.sin(s.dir), Math.cos(s.dir));
          }
        }
      }
      if (prone) {
        lie(d!, lain, p.x, p.z);
        dx = dy = dz = 0;
        s.held[0] = s.held[1] = false;
        s.off[0]!.fill(0);
        s.off[1]!.fill(0);
      }
      if (dt > 0 || snap) {
        s.was.set(s.now);
        s.wasTurn.set(s.nowTurn);
        s.nowTurn.set(wq);
        for (let i = 0; i < N * 3; i += 3) {
          s.now[i] = p.x + (wp[i]! + dx) * scale;
          s.now[i + 1] = (wp[i + 1]! + dy) * scale;
          s.now[i + 2] = p.z + (wp[i + 2]! + dz) * scale;
        }
      }
      for (let i = 0; i < N; i++) {
        const o = i * 8,
          q = i * 4,
          r = i * 3;
        mul(t4, 0, wq, q, restInv, q);
        s.out[o] = t4[0]!;
        s.out[o + 1] = t4[1]!;
        s.out[o + 2] = t4[2]!;
        s.out[o + 3] = t4[3]!;
        turnBy(t3, 0, t4, 0, restP[r]!, restP[r + 1]!, restP[r + 2]!);
        s.out[o + 4] = wp[r]! + dx - t3[0]!;
        s.out[o + 5] = wp[r + 1]! + dy - t3[1]!;
        s.out[o + 6] = wp[r + 2]! + dz - t3[2]!;
      }
      const H = id.Head! * 3;
      s.head[0] = p.x + (wp[H]! + dx) * scale;
      s.head[1] = (wp[H + 1]! + dy) * scale;
      s.head[2] = p.z + (wp[H + 2]! + dz) * scale;
    };
    /** Both hands go to the ball while the keeper is in the air. */
    const reachFor = (p: Input, dx: number, dy: number, dz: number) => {
      const w = ease((p.dive!.t + 0.16) / 0.46) * p.dive!.hands,
        B0 = p.dive!.to,
        bx = (B0.x - p.x) / scale - dx,
        by = B0.y / scale - dy,
        bz = (B0.z - p.z) / scale - dz,
        fx = Math.sin(p.dive!.face),
        fz = Math.cos(p.dive!.face);
      if (w < 0.002) return;
      // Palms side by side behind the ball, across the line of the arms.
      const l0 = id.L_UpperArm! * 3,
        r0 = id.R_UpperArm! * 3,
        ax = bx - (wp[l0]! + wp[r0]!) / 2,
        ay = by - (wp[l0 + 1]! + wp[r0 + 1]!) / 2,
        az = bz - (wp[l0 + 2]! + wp[r0 + 2]!) / 2,
        nx = ay * fz,
        ny = az * fx - ax * fz,
        nz = -ay * fx,
        n = Math.hypot(nx, ny, nz) || 1,
        way =
          Math.sign(nx * (wp[l0]! - wp[r0]!) + ny * (wp[l0 + 1]! - wp[r0 + 1]!) + nz * (wp[l0 + 2]! - wp[r0 + 2]!)) ||
          1;
      for (const [S, k] of [
        ["L", way],
        ["R", -way],
      ] as const) {
        const A = id[`${S}_UpperArm`]!,
          B = id[`${S}_Forearm`]!,
          C = id[`${S}_Hand`]!,
          c = C * 3,
          o = (0.075 * k) / n;
        bend(
          A,
          B,
          C,
          -1,
          w * (bx + nx * o - fx * 0.05 - wp[c]!),
          w * (by + ny * o - wp[c + 1]!),
          w * (bz + nz * o - fz * 0.05 - wp[c + 2]!),
        );
      }
    };
    /** Palms on both sides of the ball, a little behind and under it; a throwing hand stays behind it until it goes. */
    const carry = (p: Input, g: Grip, dir: number) => {
      const sn = Math.sin(dir),
        cs = Math.cos(dir),
        high = ease((g.to.y - 1.35) / 0.35),
        alone = 1 - g.left;
      for (const [S, w, side] of [
        ["L", g.left, 1],
        ["R", g.right, -1],
      ] as const) {
        if (w < 0.002) continue;
        const A = id[`${S}_UpperArm`]!,
          B = id[`${S}_Forearm`]!,
          C = id[`${S}_Hand`]!,
          c = C * 3,
          out = side * (g.wide ?? 0.125) * (1 - alone * high * 0.8),
          back = 0.075 + 0.05 * high * alone,
          low = 0.05 + 0.05 * high * alone;
        const X = (g.to.x - p.x + cs * out - sn * back) / scale,
          Y = (g.to.y - low) / scale,
          Z = (g.to.z - p.z - sn * out - cs * back) / scale;
        bend(A, B, C, -1, w * (X - wp[c]!), w * (Y - wp[c + 1]!), w * (Z - wp[c + 2]!));
        mul(wq, C * 4, wq, B * 4, acc, C * 4);
      }
    };
    /** One hand over the other in front of the hips, elbows out a little. */
    const shield = (w: number, dir: number) => {
      const sn = Math.sin(dir),
        cs = Math.cos(dir),
        H = id.Pelvis! * 3,
        turn = ease(w * 2.5); // the elbows are told where to point only as far as the hands are raised
      for (const [S, side] of [
        ["L", 1],
        ["R", -1],
      ] as const) {
        const A = id[`${S}_UpperArm`]!,
          B = id[`${S}_Forearm`]!,
          C = id[`${S}_Hand`]!,
          c = C * 3,
          out = side * 0.045,
          front = 0.17 + (side > 0 ? 0.025 : 0);
        bend(
          A,
          B,
          C,
          -1,
          w * (wp[H]! + sn * front + cs * out - wp[c]!),
          w * (wp[H + 1]! + 0.02 - wp[c + 1]!),
          w * (wp[H + 2]! + cs * front - sn * out - wp[c + 2]!),
          cs * side * turn,
          -sn * side * turn,
        );
        mul(wq, C * 4, wq, B * 4, acc, C * 4);
      }
    };
    return { state: s, update };
  };

  /** Moves the end of a two-bone limb by (ox, oy, oz), bending it the way it already bends. */
  const c4 = new Float64Array(4),
    K = new Float64Array(3);
  const rotate = (b: number) => {
    const o = b * 4;
    u4.set(wq.subarray(o, o + 4));
    mul(wq, o, c4, 0, u4, 0);
  };
  const bend = (
    a: number,
    b: number,
    c: number,
    tip: number,
    ox: number,
    oy: number,
    oz: number,
    fx = 0,
    fz = 0,
    fy = 0,
  ) => {
    const A = a * 3,
      B = b * 3,
      C = c * 3,
      hx = wp[A]!,
      hy = wp[A + 1]!,
      hz = wp[A + 2]!,
      kx = wp[B]! - hx,
      ky = wp[B + 1]! - hy,
      kz = wp[B + 2]! - hz,
      ex = wp[C]! - wp[B]!,
      ey = wp[C + 1]! - wp[B + 1]!,
      ez = wp[C + 2]! - wp[B + 2]!;
    const l1 = Math.hypot(kx, ky, kz),
      l2 = Math.hypot(ex, ey, ez);
    let tx = wp[C]! + ox - hx,
      ty = wp[C + 1]! + oy - hy,
      tz = wp[C + 2]! + oz - hz,
      d = Math.hypot(tx, ty, tz) || 1e-6;
    const lim = at(d, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
    tx *= lim / d;
    ty *= lim / d;
    tz *= lim / d;
    d = lim;
    const ux = tx / d,
      uy = ty / d,
      uz = tz / d;
    /* The bend turns with the limb: which way the joint points is taken from the pose, carried along as the whole limb swings to its new place. So a knee never flips out sideways when the boot crosses under the hip. */
    const cx = kx + ex,
      cy = ky + ey,
      cz = kz + ez,
      cl = Math.hypot(cx, cy, cz) || 1e-6,
      ax = cx / cl,
      ay = cy / cl,
      az = cz / cl,
      on = kx * ax + ky * ay + kz * az,
      rx = kx - ax * on,
      ry = ky - ay * on,
      rz = kz - az * on,
      co = ax * ux + ay * uy + az * uz,
      vx = ay * uz - az * uy,
      vy = az * ux - ax * uz,
      vz = ax * uy - ay * ux,
      vr = (vx * rx + vy * ry + vz * rz) / Math.max(0.05, 1 + co);
    const qx = rx * co + (vy * rz - vz * ry) + vx * vr,
      qy = ry * co + (vz * rx - vx * rz) + vy * vr,
      qz = rz * co + (vx * ry - vy * rx) + vz * vr;
    const lead = fx * ux + fy * uy + fz * uz;
    const gx = fx - ux * lead,
      gy = fy - uy * lead,
      gz = fz - uz * lead,
      bent = qx * gx + qy * gy + qz * gz,
      lean = fx || fy || fz ? Math.max(0.05, 0.09 - bent) : 0; // a knee bends forwards only, and a nearly straight one still knows which way that is
    let px = qx + gx * lean,
      py = qy + gy * lean,
      pz = qz + gz * lean,
      pl = Math.hypot(px, py, pz);
    if (pl < 1e-4) {
      turnBy(K, 0, wq, a * 4, 0, 0, 1);
      px = K[0]!;
      py = K[1]!;
      pz = K[2]!;
      pl = Math.hypot(px, py, pz) || 1;
    }
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d),
      y = Math.sqrt(Math.max(0, l1 * l1 - x * x)),
      nx = ux * x + (px / pl) * y,
      ny = uy * x + (py / pl) * y,
      nz = uz * x + (pz / pl) * y;
    fromTo(c4, kx, ky, kz, nx, ny, nz);
    rotate(a);
    fromTo(c4, ex, ey, ez, tx - nx, ty - ny, tz - nz);
    rotate(b);
    const mx = hx + tx - wp[C]!,
      my = hy + ty - wp[C + 1]!,
      mz = hz + tz - wp[C + 2]!;
    wp[B] = hx + nx;
    wp[B + 1] = hy + ny;
    wp[B + 2] = hz + nz;
    wp[C] = hx + tx;
    wp[C + 1] = hy + ty;
    wp[C + 2] = hz + tz;
    if (tip >= 0) {
      wp[tip * 3]! += mx;
      wp[tip * 3 + 1]! += my;
      wp[tip * 3 + 2]! += mz;
    }
  };
  return { bones: N, id, create };
}
