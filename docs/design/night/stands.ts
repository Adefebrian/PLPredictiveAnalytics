/**
 * The stands and everyone in them.
 *
 * Fourteen bodies at four levels of detail, nineteen thousand seats. Each person has a
 * row of numbers (seat, build, temper, clothes) in a table; the graphics card works out
 * his pose from recorded movement, so a full house costs the processor next to nothing.
 * People are drawn block by block: blocks out of view are skipped, and how far away a
 * block is decides which bodies it gets.
 */
import * as THREE from "three/webgpu";
import {
  abs,
  atan,
  attribute,
  cos,
  cross,
  dot,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  int,
  ivec2,
  length,
  max,
  min,
  mix,
  normalize,
  select,
  sin,
  smoothstep,
  step,
  texture,
  textureLoad,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from "three/tsl";

type N = any; // TSL nodes chain at runtime; their static types add nothing here
type Column = { at: number; n: number; stride: number; type: "i16" | "u16" | "i8" | "u8" };
type Head = {
  people: { id: string; family: number; hat: boolean; skull: number[]; faces: number[][]; draws: [number, number][] }[];
  bones: string[];
  parent: number[];
  rest: number[][];
  rows: Record<"loop" | "track" | "neutral" | "sits" | "turns" | "cheers" | "groans" | "tracks" | "legs", number>;
} & Record<"pos" | "nor" | "uv" | "bone" | "ex" | "index" | "turns" | "hips", Column>;
export type Mood = {
  time: number;
  ball: { x: number; y: number; z: number };
  camera: THREE.PerspectiveCamera;
  /** 0 to 1, home and away supporters. */ cheer: [number, number];
  /** 0 to 1 while a chance builds. */ tension: number;
  /** 0 to 1, dismay of the side that just missed or conceded. */ groan: [number, number];
  still: boolean;
};

const ROWS = 26,
  RISE = 0.46,
  RUN = 0.84,
  FLOOR = 1.35,
  /** Where a seated person's hips are, from the front edge of his step. */ HIPS = -0.55,
  AWAY_FROM = 46;
/** A repeatable stream of chance. */
const lot = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Undoes what build-crowd.ts packed. */
const unpack = async (file: ArrayBuffer) => {
  const raw = await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
    text = new DataView(raw).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, text))) as Head,
    all = new Uint8Array(raw, 4 + text);
  const read = (c: Column) => {
    const wide = c.type.endsWith("16") ? 2 : 1,
      out = new { i16: Int16Array, u16: Uint16Array, i8: Int8Array, u8: Uint8Array }[c.type](c.n),
      n = c.n / c.stride,
      mask = wide === 2 ? 0xffff : 0xff;
    for (let k = 0; k < c.stride; k++) {
      let v = 0;
      for (let i = 0; i < n; i++) {
        const o = c.at + k * n * wide + i,
          z = wide === 2 ? all[o]! | (all[o + n]! << 8) : all[o]!;
        v = (v + ((z >> 1) ^ -(z & 1))) & mask;
        out[i * c.stride + k] = v;
      }
    }
    return out;
  };
  return { head, read };
};

/** Every pose as turns from rest (shared) and joint places (one set each for men, women and children). */
const poses = (head: Head, turns: Int16Array, hips: Int16Array) => {
  const B = head.bones.length,
    F = hips.length / 3,
    W = B * (1 + head.rest.length),
    px = new Uint16Array(W * (F + 1) * 4),
    half = THREE.DataUtils.toHalfFloat,
    all = new Float32Array(F * B * 4),
    P = new Float32Array(B * 3),
    R = head.rows,
    tall = head.rest.map((r) => r[1]! / head.rest[0]![1]!);
  const loops = (R.sits + R.cheers + R.groans) * R.loop,
    starts = (f: number) =>
      f < loops ? f % R.loop === 0 : f < loops + R.tracks * R.track ? (f - loops) % R.track === 0 : true;
  // A turn can be written in two ways, q and -q. An arm that hangs and an arm in the air are half a turn apart, so "the shorter way round" would flip in the middle of a movement; every joint therefore keeps to the side of its own average.
  for (let i = 0; i < F * B; i++) {
    const x = turns[i * 3]! / 32767,
      y = turns[i * 3 + 1]! / 32767,
      z = turns[i * 3 + 2]! / 32767;
    all.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], i * 4);
  }
  const facing = (o: number, m: ArrayLike<number>, k = 0) =>
    all[o]! * m[k]! + all[o + 1]! * m[k + 1]! + all[o + 2]! * m[k + 2]! + all[o + 3]! * m[k + 3]! < 0 ? -1 : 1;
  for (let b = 0; b < B; b++) {
    let mean = [0, 0, 0, 1];
    for (let pass = 0; pass < 6; pass++) {
      const s = [0, 0, 0, 0];
      for (let f = 0; f < F; f++) {
        const o = (f * B + b) * 4,
          k = facing(o, mean);
        for (let c = 0; c < 4; c++) s[c]! += all[o + c]! * k;
      }
      const l = Math.hypot(...s);
      mean = s.map((v) => v / l);
    }
    for (let f = 0; f < F; f++) {
      const o = (f * B + b) * 4,
        k = starts(f) ? facing(o, mean) : facing(o, all, o - B * 4);
      for (let c = 0; c < 4; c++) all[o + c]! *= k;
    }
  }
  for (let f = 0; f <= F; f++) {
    const q =
      f < F
        ? all.subarray(f * B * 4, (f + 1) * B * 4)
        : Float32Array.from({ length: B * 4 }, (_, i) => (i % 4 === 3 ? 1 : 0));
    for (let b = 0; b < B * 4; b++) px[f * W * 4 + b] = half(q[b]!);
    head.rest.forEach((rest, fam) => {
      // the last row holds the bodies at rest
      const t = tall[fam]!,
        seated = f < F ? 1 - THREE.MathUtils.smoothstep(hips[f * 3 + 1]! / 8192, 0.62, 0.76) : 0;
      for (let b = 0; b < B; b++) {
        const a = head.parent[b]!;
        if (f === F) for (let k = 0; k < 3; k++) P[b * 3 + k] = rest[b * 3 + k]!;
        else if (a < 0) {
          const x = hips[f * 3]! / 8192,
            y = hips[f * 3 + 1]! / 8192,
            z = hips[f * 3 + 2]! / 8192;
          P[0] = x * t;
          P[1] = y * t + seated * 0.45 * (1 - t);
          P[2] = z * t;
        } else {
          const X = rest[b * 3]! - rest[a * 3]!,
            Y = rest[b * 3 + 1]! - rest[a * 3 + 1]!,
            Z = rest[b * 3 + 2]! - rest[a * 3 + 2]!,
            x = q[a * 4]!,
            y = q[a * 4 + 1]!,
            z = q[a * 4 + 2]!,
            w = q[a * 4 + 3]!,
            u = 2 * (y * Z - z * Y),
            v = 2 * (z * X - x * Z),
            r = 2 * (x * Y - y * X);
          P[b * 3] = P[a * 3]! + X + w * u + y * r - z * v;
          P[b * 3 + 1] = P[a * 3 + 1]! + Y + w * v + z * u - x * r;
          P[b * 3 + 2] = P[a * 3 + 2]! + Z + w * r + x * v - y * u;
        }
        for (let k = 0; k < 3; k++) px[(f * W + B * (1 + fam) + b) * 4 + k] = half(P[b * 3 + k]!);
      }
    });
  }
  const t = new THREE.DataTexture(px, W, F + 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return { t, W, H: F + 1 };
};

/* ---------- who sits where ---------- */
type Block = {
  box: THREE.Box3;
  near: boolean;
  /** First and last person of each body, then first and last seat. */ from: number[];
  seats: [number, number];
  level: number;
  seen: boolean;
};
type Row = { len: number; x: number; z: number; turn: number; near: boolean };
/** Three sides and four corners. The side behind the television camera only shows when the camera is down on the pitch. */
const SIDES: Row[] = [
  { len: 118, x: 0, z: -41.5, turn: 0, near: false },
  { len: 70, x: -61.5, z: 0, turn: Math.PI / 2, near: false },
  { len: 70, x: 61.5, z: 0, turn: -Math.PI / 2, near: false },
  { len: 15, x: -66.5, z: -44, turn: Math.PI / 4, near: false },
  { len: 15, x: 66.5, z: -44, turn: -Math.PI / 4, near: false },
  { len: 118, x: 0, z: 41.5, turn: Math.PI, near: true },
  { len: 15, x: -66.5, z: 44, turn: Math.PI * 0.75, near: true },
  { len: 15, x: 66.5, z: 44, turn: Math.PI * 1.25, near: true },
];
/** Half the height of the picture, in metres, at which people change to the next lighter body. */
const STEPS = [9, 28, 50];
const LOOKS = { homeShirt: 96, homeCoat: 288, awayShirt: 64, awayCoat: 64 },
  LOOK_ROWS = 512,
  TEXELS = 5;

const lin = (hex: string) => new THREE.Color(hex),
  skinOf = (light: number) => {
    const u = Math.min(1, Math.max(0, (light - 32) / 46)),
      c = [1.86 - 0.4 * u, 1, 0.56 + 0.19 * u],
      y = ((27 + (light - 30) * 0.85 + 16) / 116) ** 3,
      k = y / (0.2126 * c[0]! + 0.7152 + 0.0722 * c[2]!);
    return new THREE.Color(c[0]! * k, k, c[2]! * k);
  };

export async function createStands(scene: THREE.Scene, load: (id: string) => ArrayBuffer) {
  const near = new THREE.Group();
  scene.add(near);
  const { head, read } = await unpack(load("crowd")),
    move = poses(head, read(head.turns) as Int16Array, read(head.hips) as Int16Array),
    R = head.rows,
    BODIES = head.people.length,
    BONES = head.bones.length,
    by = (s: string) => head.bones.indexOf(s);
  const picture = new THREE.Texture(
    await createImageBitmap(new Blob([load("crowd-looks")], { type: "image/webp" }), {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    }),
  );
  picture.flipY = false;
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.generateMipmaps = true;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.anisotropy = 4;
  picture.needsUpdate = true;

  /* ---------- concrete, roofs, lamps ---------- */
  const deck = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.95 }),
    roof = new THREE.MeshStandardMaterial({ color: 0x0d0f12, roughness: 0.8 }),
    strip = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, toneMapped: false, fog: false }),
    sheets = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
  const blocks: Block[] = [],
    folk: number[][] = [],
    places: number[] = [];
  /** Which bodies turn up, and how often. */
  const share = [9, 10, 10, 6, 12, 7, 9, 9, 9, 7, 6, 6, 4, 3],
    total = share.reduce((a, b) => a + b, 0),
    shirts = new Set(["shirt", "polo", "girl", "boy"].map((s) => head.people.findIndex((p) => p.id === s)));
  SIDES.forEach((side, si) => {
    const g = new THREE.Group(),
      depth = ROWS * RUN,
      { len } = side;
    g.position.set(side.x, 0, side.z);
    g.rotation.y = side.turn;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 1.7, 0.4), roof);
    wall.position.set(0, 0.85, 0.5);
    g.add(wall);
    const top = new THREE.Mesh(new THREE.BoxGeometry(len + 3, 0.7, depth + 5), roof);
    top.position.set(0, ROWS * RISE + 8.2, -depth / 2 - 0.5);
    g.add(top);
    // Under the roof: sheets and beams that catch what comes up from the lamps and the pitch, less and less towards the back.
    {
      const p: number[] = [],
        c: number[] = [],
        ix: number[] = [],
        y = ROWS * RISE + 7.84,
        z0 = 1.9,
        z1 = -depth - 2.9,
        box = (x0: number, x1: number, y0: number, za: number, zb: number, k: number) => {
          const f = (z: number, up: number) => k * up * (0.25 + 0.75 * ((z - z1) / (z0 - z1)) ** 2),
            v = (x: number, h: number, z: number, up: number) => {
              p.push(x, h, z);
              const s = f(z, up);
              c.push(s, s * 1.06, s * 1.12);
            },
            face = (a: number[][], up: number) => {
              const o = p.length / 3;
              for (const [x, h, z] of a) v(x!, h!, z!, up);
              ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
            };
          face(
            [
              [x0, y0, za],
              [x1, y0, za],
              [x1, y0, zb],
              [x0, y0, zb],
            ],
            1,
          );
          if (y0 < y) {
            face(
              [
                [x0, y, za],
                [x0, y0, za],
                [x0, y0, zb],
                [x0, y, zb],
              ],
              0.6,
            );
            face(
              [
                [x1, y0, za],
                [x1, y, za],
                [x1, y, zb],
                [x1, y0, zb],
              ],
              0.6,
            );
            face(
              [
                [x0, y0, za],
                [x0, y, za],
                [x1, y, za],
                [x1, y0, za],
              ],
              1.2,
            );
          }
        };
      box(-len / 2 - 1.5, len / 2 + 1.5, y, z0, z1, 0.02);
      for (let x = -len / 2; x <= len / 2 + 0.1; x += len / Math.round(len / 7.5))
        box(x - 0.16, x + 0.16, y - 0.75, z0 - 0.3, z1, 0.045);
      for (let z = z0 - 3; z > z1; z -= 3.4) box(-len / 2 - 1.5, len / 2 + 1.5, y - 0.24, z, z - 0.18, 0.034);
      {
        const o = p.length / 3;
        for (const [x, h, k] of [
          [-1, 12.8, 0.02],
          [1, 12.8, 0.02],
          [1, y, 0.009],
          [-1, y, 0.009],
        ] as const) {
          p.push((x * len) / 2, h, -depth + 0.1);
          c.push(k * 0.96, k, k * 1.08);
        }
        ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      const under = new THREE.BufferGeometry();
      under.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      under.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
      under.setIndex(ix);
      g.add(new THREE.Mesh(under, sheets));
    }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(len + 3, 0.34, 0.2), strip);
    lamp.position.set(0, ROWS * RISE + 8.05, 2.1);
    g.add(lamp);
    const parts = Math.round(len / 15),
      wide = len / parts,
      pos: number[] = [],
      nor: number[] = [],
      col: number[] = [],
      ix: number[] = [];
    const quad = (p: number[][], n: number[], c: number) => {
      const o = pos.length / 3;
      for (const v of p) {
        pos.push(...v);
        nor.push(...n);
        col.push(c * 0.94, c, c * 1.12);
      }
      ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    const step1 = (x0: number, x1: number, y0: number, y1: number, zf: number, zb: number, c: number) => {
      quad(
        [
          [x0, y0, zf],
          [x1, y0, zf],
          [x1, y1, zf],
          [x0, y1, zf],
        ],
        [0, 0, 1],
        c * 0.62,
      );
      quad(
        [
          [x0, y1, zf],
          [x1, y1, zf],
          [x1, y1, zb],
          [x0, y1, zb],
        ],
        [0, 1, 0],
        c,
      );
    };
    for (let i = 0; i < ROWS; i++) {
      const y = FLOOR + i * RISE,
        z = -i * RUN + 0.1,
        dim = 1 - 0.45 * (i / ROWS);
      step1(-len / 2, len / 2, i ? y - RISE : 0, y, z, z - RUN, 0.021 * dim);
      for (let b = 0; b <= parts; b++) {
        const x = Math.min(len / 2 - 0.55, Math.max(-len / 2 + 0.55, -len / 2 + b * wide));
        if (i) step1(x - 0.55, x + 0.55, y - RISE, y - RISE / 2, z + 0.3, z, 0.05 * dim);
        quad(
          [
            [x - 0.55, y + 0.004, z],
            [x + 0.55, y + 0.004, z],
            [x + 0.55, y + 0.004, z - 0.05],
            [x - 0.55, y + 0.004, z - 0.05],
          ],
          [0, 1, 0],
          0.07 * dim,
        );
      }
    }
    const topY = FLOOR + (ROWS - 1) * RISE,
      back = -ROWS * RUN + 0.1;
    for (const s of [-1, 1])
      quad(
        [
          [(s * len) / 2, 0, 0.1],
          [(s * len) / 2, 0, back],
          [(s * len) / 2, topY + 0.9, back],
          [(s * len) / 2, FLOOR + 0.9, 0.1],
        ],
        [s, 0, 0],
        0.012,
      );
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(ix);
    deck.side = THREE.DoubleSide;
    g.add(new THREE.Mesh(geo, deck));
    g.updateMatrixWorld(true);
    (side.near ? near : scene).add(g);

    /* People, block by block, sorted by body so that each block holds one run of each. */
    const rnd = lot(si * 977 + 13),
      at = new THREE.Vector3(),
      cos1 = Math.cos(side.turn),
      sin1 = Math.sin(side.turn);
    for (let b = 0; b < parts; b++)
      for (const [r0, r1] of [
        [0, 9],
        [9, 18],
        [18, ROWS],
      ] as const) {
        const here: number[][][] = Array.from({ length: BODIES }, () => []),
          box = new THREE.Box3(),
          firstSeat = places.length / 4,
          lo = -len / 2 + b * wide + 0.6,
          hi = lo + wide - 1.2;
        for (let i = r0; i < r1; i++) {
          let party = 0,
            club = false;
          for (let u = lo + 0.3; u < hi - 0.2; u += 0.56) {
            at.set(u, FLOOR + i * RISE, -i * RUN + HIPS).applyMatrix4(g.matrixWorld);
            box.expandByPoint(at);
            places.push(at.x, at.y, at.z, side.turn);
            if (rnd() < 0.045) {
              party = 0;
              continue;
            }
            // Friends come together, and dress for the match together.
            if (party-- <= 0) {
              party = Math.floor(rnd() * 4);
              club = rnd() < 0.62;
            }
            let w = rnd() * total,
              body = 0;
            while ((w -= share[body]!) > 0) body++;
            const p = head.people[body]!,
              away = at.x > AWAY_FROM && !side.near ? 1 : 0,
              shirt = shirts.has(body) && club,
              child = p.family === 2;
            const look = away
              ? shirt
                ? LOOKS.homeShirt + LOOKS.homeCoat + Math.floor(rnd() * LOOKS.awayShirt)
                : LOOKS.homeShirt + LOOKS.homeCoat + LOOKS.awayShirt + Math.floor(rnd() * LOOKS.awayCoat)
              : shirt
                ? Math.floor(rnd() * LOOKS.homeShirt)
                : LOOKS.homeShirt + Math.floor(rnd() * LOOKS.homeCoat);
            const face = p.faces[Math.floor(rnd() * p.faces.length)]!,
              tall = 0.94 + (rnd() + rnd()) * 0.065 - (child ? rnd() * 0.12 : 0),
              broad = child ? rnd() * 0.012 : -0.012 + rnd() ** 2.2 * 0.075,
              slide = (rnd() - 0.5) * 0.07,
              mode = rnd(),
              hold =
                mode < 0.17 ? R.turns : mode < 0.3 ? R.turns + (broad < 0.02 ? 1 : 2) : mode < 0.42 ? R.turns + 2 : -1;
            here[body]!.push([
              at.x + slide * cos1,
              at.y,
              at.z - slide * sin1,
              side.turn + (rnd() - 0.5) * 0.16,
              tall,
              broad,
              away,
              look,
              rnd(),
              rnd(),
              rnd(),
              rnd(),
              hold,
              Math.floor(rnd() * R.legs),
              Math.floor(rnd() ** 1.6 * R.cheers),
              Math.floor(rnd() * R.tracks),
              face[0]!,
              face[1]!,
              p.family,
              i / ROWS,
            ]);
          }
        }
        const from = [folk.length];
        for (const list of here) {
          folk.push(...list);
          from.push(folk.length);
        }
        box.min.y -= 0.2;
        box.max.y += 2.3;
        box.expandByVector(new THREE.Vector3(0.9, 0, 0.9));
        blocks.push({ box, near: side.near, from, seats: [firstSeat, places.length / 4], level: -1, seen: false });
      }
  });
  // Walls and roof close the gaps between a corner and its neighbours.
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const at = (x: number, z: number) => [sx * x, sz * z],
        y1 = ROWS * RISE + 7.84,
        pos: number[] = [],
        ix: number[] = [],
        col: number[] = [],
        add = (v: number[][], c: number) => {
          const o = pos.length / 3;
          for (const p of v) {
            pos.push(...p);
            col.push(c * 0.94, c, c * 1.12);
          }
          for (let i = 2; i < v.length; i++) ix.push(o, o + i - 1, o + i);
        },
        wall = (a: number[], b: number[]) =>
          add(
            [
              [a[0]!, 0, a[1]!],
              [b[0]!, 0, b[1]!],
              [b[0]!, y1, b[1]!],
              [a[0]!, y1, a[1]!],
            ],
            0.0125,
          ),
        top = (...p: number[][]) =>
          add(
            p.map((q) => [q[0]!, y1, q[1]!]),
            0.006,
          );
      const [a, b, c, d] = [at(59, 63.2), at(76.6, 64.8), at(87.3, 54.1), at(83.2, 35)] as [
        number[],
        number[],
        number[],
        number[],
      ];
      wall(a, b);
      wall(c, d);
      top(a, b, at(60, 46), at(59, 40));
      top(d, c, at(70, 38.5), at(60, 35));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(ix);
      (sz > 0 ? near : scene).add(new THREE.Mesh(geo, sheets));
    }
  const table = (rows: ArrayLike<number>, texels: number) => {
    const n = Math.ceil(rows.length / 4 / texels),
      per = 200,
      H = Math.ceil(n / per),
      d = new Float32Array(per * texels * H * 4);
    d.set(rows);
    const t = new THREE.DataTexture(d, per * texels, H, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    const at = (i: N, k: number): N =>
      textureLoad(t, ivec2(int(i.mod(per)).mul(texels).add(k), int(floor(i.div(per)))));
    return at;
  };
  const person = table(folk.flat(), TEXELS),
    seat = table(places, 1),
    looks = new THREE.DataTexture(
      new Float32Array(16 * LOOK_ROWS * 4),
      16,
      LOOK_ROWS,
      THREE.RGBAFormat,
      THREE.FloatType,
    );

  /* ---------- light: the same four banks as the pitch, a lit pitch in front, a roof above ---------- */
  const banks = (
    [
      [-52, 58, 46, 1.02],
      [56, 60, 40, 0.24],
      [-50, 52, -52, 0.16],
      [50, 52, -52, 0.16],
    ] as const
  ).map(([x, y, z, p]) => [new THREE.Vector3(x, y, z).normalize(), p] as const);
  /** Light on a point facing `n`, on row `row` (0 front, 1 back), `high` metres above its own step. */
  const lit = (n: N, front: N, row: N, high: N): N => {
    const cover: N = smoothstep(0.28, 0.85, row).mul(0.62).oneMinus(),
      low: N = smoothstep(0, 0.95, high).mul(0.6).add(0.4);
    let sum: N = vec3(0);
    for (const [d, p] of banks)
      sum = sum.add(vec3(1, 0.985, 0.95).mul(max(dot(n, vec3(d)).add(0.1).div(1.1), 0).mul(p)));
    const fill: N = vec3(0.92, 1, 0.9).mul(max(dot(n, front).mul(0.75).add(0.25), 0).mul(0.12)),
      sky: N = vec3(0.86, 0.93, 1).mul(n.y.mul(0.5).add(0.5).mul(0.13).add(0.035)),
      lamps: N = max(dot(n, normalize(front.add(vec3(0, 0.75, 0)))), 0).mul(0.14);
    return sum
      .mul(cover)
      .add(fill.mul(cover.mul(0.5).add(0.5)))
      .add(sky)
      .add(lamps)
      .mul(low);
  };

  /** The page's tone curve takes away the 4 % that a lit surface reflects of its own accord. Painted light has to bring it along, or dark coats turn black and dull colours loud. */
  const shown = (c: N): N => {
    const m: N = min(c.x, min(c.y, c.z)).max(0);
    return c.add(select(m.lessThan(0.04), m.sqrt().mul(0.4).sub(m), float(0.04)));
  };

  /* ---------- the pose of one person ---------- */
  const clock = uniform(0),
    cheer = [uniform(0), uniform(0)],
    groan = [uniform(0), uniform(0)],
    tense = uniform(0),
    ball = uniform(new THREE.Vector3()),
    weave = uniform(new THREE.Vector3(1, 0, 0));
  const unit = (q: N): N => (normalize as N)(q),
    mul4 = (a: N, b: N): N =>
      vec4(a.w.mul(b.xyz).add(b.w.mul(a.xyz)).add(cross(a.xyz, b.xyz)), a.w.mul(b.w).sub(dot(a.xyz, b.xyz))),
    spin = (q: N, v: N): N => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
  const at = (x: N, row: N): N =>
      (texture(move.t, vec2(x.add(0.5).div(move.W), row.add(0.5).div(move.H))) as N).level(0),
    chance = (a: N, b: N): N => fract(sin(a.mul(91.7).add(b.mul(37.13))).mul(4375.85));
  const vUv: N = varyingProperty("vec2", "crowdUv"),
    vA: N = varyingProperty("vec3", "crowdA"),
    vB: N = varyingProperty("vec3", "crowdB"),
    vLight: N = varyingProperty("vec3", "crowdLight"),
    vCloth: N = varyingProperty("vec3", "crowdCloth");
  const body = (close: boolean) =>
    Fn(() => {
      const who: N = attribute("who", "float"),
        a: N = person(who, 0).toVar(),
        b: N = person(who, 1).toVar(),
        r: N = person(who, 2).toVar(),
        c: N = person(who, 3).toVar(),
        e: N = person(who, 4).toVar();
      const bone: N = attribute("bone", "vec4"),
        ex: N = attribute("ex", "vec4"),
        pos: N = (attribute("pos", "vec4") as N).toVar(),
        nor: N = (attribute("nor", "vec4") as N).toVar(),
        zone: N = bone.w,
        side: N = b.z,
        fam: N = e.z;
      // Own timing: everyone waits a little, then takes about as long as a person needs.
      const own = (level: N, wait: N, takes: number): N =>
        smoothstep(wait.mul(1 - takes), wait.mul(1 - takes).add(takes), level);
      const glad: N = own(mix(cheer[0] as N, cheer[1] as N, side), r.x, 0.5).toVar(),
        sad: N = own(mix(groan[0] as N, groan[1] as N, side), r.z, 0.5).toVar(),
        hope: N = own(tense as N, r.y, 0.55).toVar();
      const up: N = max(glad, hope.mul(select(r.w.lessThan(0.3), float(1), r.w.mul(0.24)))).toVar(),
        deep: N = sad.mul(step(r.w, 0.64)).toVar(),
        low: N = deep.mul(smoothstep(0, 0.3, up).oneMinus()),
        way: N = up.sub(low);
      const trackRow: N = float((R.sits + R.cheers + R.groans) * R.loop)
        .add(c.w.mul(R.track))
        .add(select(way.lessThan(0), way.add(1).mul(R.neutral), way.mul(R.track - 1 - R.neutral).add(R.neutral)));
      // Quiet people string recorded gestures together; about four in ten keep to one way of sitting.
      const pace: N = r.y.mul(0.3).add(0.85),
        beat: N = clock.mul(pace).div(8).add(r.x.mul(97)),
        turn: N = chance(floor(beat), r.z).toVar(),
        pick: N = select(
          c.x.greaterThan(-0.5),
          c.x,
          select(
            turn.lessThan(0.42),
            float(0),
            select(
              turn.lessThan(0.58),
              float(1),
              select(turn.lessThan(0.74), float(7), floor(turn.sub(0.74).mul(19.2)).add(2)),
            ),
          ),
        );
      const quiet: N = pick.mul(R.loop).add(fract(beat).mul(R.loop - 1)),
        loud: N = c.z
          .add(R.sits)
          .mul(R.loop)
          .add(fract(clock.mul(pace.mul(0.6).add(0.45)).div(4).add(r.w.mul(13))).mul(R.loop - 1)),
        hurt: N = floor(r.y.mul(1.999))
          .add(R.sits + R.cheers)
          .mul(R.loop)
          .add(fract(clock.mul(pace).div(8).add(r.w)).mul(R.loop - 1));
      const sits: N = up.lessThan(0.42),
        w: N = select(
          sits,
          smoothstep(0, 0.22, up).oneMinus().mul(deep.oneMinus()),
          smoothstep(0.62, 1, up).mul(abs(glad.sub(sad))),
        ).toVar(),
        loopRow: N = select(sits, quiet, select(glad.greaterThan(sad), loud, hurt)).toVar(),
        legRow: N = select(
          sits,
          float((R.sits + R.cheers + R.groans) * R.loop + R.tracks * R.track).add(c.y),
          loopRow,
        ).toVar(),
        row: N = trackRow.toVar();
      const place: N = fam.add(1).mul(BONES).toVar();

      // Where to look: at the ball, or now and then at a neighbour.
      const ca: N = cos(a.w),
        sa: N = sin(a.w),
        to: N = vec3(ball as N)
          .sub(a.xyz)
          .sub(vec3(0, 1.15, 0)),
        ahead: N = vec3(to.x.mul(ca).sub(to.z.mul(sa)), to.y, to.x.mul(sa).add(to.z.mul(ca))).toVar(),
        drift: N = clock.mul(pace);
      const care: N = smoothstep(
          -0.75,
          -0.35,
          sin(drift.mul(0.23).add(r.z.mul(40)))
            .add(tense as N)
            .add(glad),
        ),
        wander: N = sin(drift.mul(0.31).add(r.x.mul(50)))
          .mul(0.9)
          .add(sin(drift.mul(0.83).add(r.y.mul(30))).mul(0.12));
      const yaw: N = mix(wander, atan(ahead.x, max(ahead.z, 0.5)).clamp(-1.15, 1.15), care).toVar(),
        pitch: N = mix(
          float(0.05),
          atan(ahead.y, max(length(ahead.xz), 1))
            .negate()
            .clamp(-0.5, 0.45),
          care,
        ).add(sin(drift.mul(1.1).add(r.w.mul(20))).mul(0.035));
      const half = (v: N): N => vec2(sin(v.mul(0.5)), cos(v.mul(0.5))),
        hy: N = half(yaw.mul(0.8)),
        hp: N = half(pitch),
        gaze: N = mul4(vec4(0, hy.x, 0, hy.y), vec4(hp.x, 0, 0, hp.y)).toVar();
      // The whole upper body goes along a little, and is never quite still. Those who neither stand up nor bury their heads lean forward and stare.
      const lean: N = vec3(
          sin(drift.mul(0.47).add(r.y.mul(60)))
            .mul(0.018)
            .add(0.008)
            .add(sad.sub(deep).mul(0.22))
            .add(hope.mul(up.oneMinus()).mul(0.1)),
          yaw.mul(0.13),
          sin(drift.mul(0.29).add(r.z.mul(70))).mul(0.026),
        ).toVar(),
        hip: N = mix(at(place, row).xyz, at(place, loopRow).xyz, w).toVar();

      const heavy: N = nor.xyz.mul(ex.x.mul(b.y)),
        rest: N = pos.xyz.mul(2.5).add(heavy).toVar(),
        hatOn: N = textureLoad(looks, ivec2(int(14), int(b.w))).a;
      const skull: N = at(place.add(by("Head")), float(move.H - 1)).xyz.add(vec3(0, 0.12, 0.014));
      rest.assign(mix(rest, skull, ex.y.mul(hatOn)));
      const joint = (i: N): [N, N] => {
        const loop: N = select(i.greaterThan(BONES - 6.5), legRow, loopRow),
          q0: N = at(i, row).toVar(),
          q1: N = at(i, loop).toVar(),
          q: N = unit(mix(q0, q1, w)).toVar(),
          p: N = mix(at(place.add(i), row).xyz, at(place.add(i), loop).xyz, w).toVar();
        const follow: N = step(0.5, i)
            .mul(step(i, BONES - 6.5))
            .mul(select(i.lessThan(1.5), float(0.35), select(i.lessThan(2.5), float(0.65), float(1)))),
          k: N = normalize(vec4(lean.mul(0.5).mul(follow), 1)).toVar();
        q.assign(mul4(k, q));
        p.assign(hip.add(spin(k, p.sub(hip))));
        const turnHead: N = select(i.equal(by("Head")), float(0.86), select(i.equal(by("Neck")), float(0.4), float(0)))
          .mul(glad.mul(0.55).oneMinus())
          .mul(deep.mul(0.8).oneMinus());
        q.assign(unit(mix(q, gaze.mul(select(dot(q, gaze).lessThan(0), float(-1), float(1))), turnHead)));
        return [spin(q, rest.sub(at(place.add(i), float(move.H - 1)).xyz)).add(p), spin(q, nor.xyz)];
      };
      // Far away each point follows its main joint only; nobody can see the difference, and it halves the work.
      const [p0, n0] = joint(bone.x),
        [p1, n1] = close ? joint(bone.y) : [p0, n0],
        hold: N = bone.z.div(255),
        here: N = (close ? mix(p1, p0, hold) : p0).mul(b.x).toVar(),
        n: N = close ? unit(mix(n1, n0, hold)) : n0;
      here.y.addAssign(
        b.x
          .oneMinus()
          .mul(0.45)
          .mul(smoothstep(0.1, 0.6, up).oneMinus()),
      ); // a taller person still sits on the same seat
      const world: N = vec3(here.x.mul(ca).add(here.z.mul(sa)), here.y, here.z.mul(ca).sub(here.x.mul(sa))).add(a.xyz),
        facing: N = vec3(n.x.mul(ca).add(n.z.mul(sa)), n.y, n.z.mul(ca).sub(n.x.mul(sa)));

      const wear: N = textureLoad(looks, ivec2(int(zone.mul(2)), int(b.w))).toVar(),
        other: N = textureLoad(looks, ivec2(int(zone.mul(2).add(1)), int(b.w))).toVar();
      vLight.assign(lit(facing, vec3(sa, 0, ca), e.w, here.y));
      vA.assign(wear.xyz);
      vB.assign(other.xyz);
      vCloth.assign(
        vec3(
          select(zone.greaterThan(5.5), pos.w.mul(8), vec3(pos.w.mul(8), nor.w.mul(4), 1).dot(weave as N)),
          other.a,
          ex.w,
        ),
      );
      vUv.assign(
        close ? (attribute("uv", "vec2") as N).add(select(zone.lessThan(0.5), e.xy, vec2(0))) : vec2(ex.z.mul(2), 0),
      );
      // Not everyone wears a scarf or a hat: what is not worn shrinks to nothing.
      return mix(a.xyz, world, step(0.5, wear.a));
    })();
  const material = (close: boolean) => {
    const m = new THREE.MeshBasicNodeMaterial();
    m.positionNode = body(close);
    const cloth: N = vCloth.x,
      soft: N = max(fwidth(cloth), 0.004),
      bar: N = smoothstep(soft.negate(), soft, abs(fract(cloth).sub(0.5)).sub(0.25)).mul(vCloth.y);
    if (close) {
      const t: N = texture(picture, vUv);
      m.colorNode = vec4(
        shown(
          t.rgb
            .div(0.42)
            .mul(mix(vA, vB, max(bar, t.a.sub(0.504).mul(2.016).clamp(0, 1))))
            .mul(vLight),
        ),
        1,
      );
    } else m.colorNode = vec4(shown(mix(vA, vB, max(bar, vCloth.z)).mul(vUv.x).mul(vLight)), 1);
    return m;
  };

  /* ---------- meshes: one per body and level, all reading the same points ---------- */
  const shared = {
      pos: new THREE.BufferAttribute(read(head.pos), 4, true),
      nor: new THREE.BufferAttribute(read(head.nor), 4, true),
      uv: new THREE.BufferAttribute(read(head.uv), 2, true),
      bone: new THREE.BufferAttribute(read(head.bone), 4),
      ex: new THREE.BufferAttribute(read(head.ex), 4, true),
    },
    triangles = read(head.index) as Uint16Array,
    mats = [material(true), material(false)];
  const crowd = new THREE.Group();
  crowd.name = "crowd";
  scene.add(crowd);
  const list = (geo: THREE.InstancedBufferGeometry, mat: THREE.Material, room: number) => {
    const who = new THREE.InstancedBufferAttribute(new Float32Array(room), 1);
    who.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("who", who);
    geo.instanceCount = 0;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.matrixAutoUpdate = false;
    crowd.add(mesh);
    return { mesh, geo, who, n: 0 };
  };
  const levels = [0, 1, 2, 3].map((l) =>
    head.people.map((p, i) => {
      const g = new THREE.InstancedBufferGeometry(),
        [from, n] = p.draws[l]!;
      for (const [k, v] of Object.entries(shared)) g.setAttribute(k, v);
      g.setAttribute("position", shared.pos);
      g.setIndex(new THREE.BufferAttribute(triangles.slice(from, from + n), 1));
      return list(
        g,
        mats[l > 1 ? 1 : 0]!,
        blocks.reduce((n, b) => n + b.from[i + 1]! - b.from[i]!, 0),
      );
    }),
  );

  /* Chairs: a pan and a back, bent like the real thing up close. */
  const chair = (fine: boolean) => {
    const pos: number[] = [],
      nor: number[] = [],
      ix: number[] = [],
      w = 0.235,
      line = fine
        ? [
            [0.24, 0.415],
            [0.2, 0.44],
            [0.02, 0.425],
            [-0.12, 0.43],
            [-0.17, 0.47],
            [-0.2, 0.6],
            [-0.235, 0.8],
            [-0.25, 0.815],
          ]
        : [
            [0.23, 0.435],
            [-0.15, 0.43],
            [-0.24, 0.81],
          ];
    const sheet = (flip: number) => {
      const o = pos.length / 3;
      line.forEach(([z, y], i) => {
        const [z0, y0] = line[Math.max(0, i - 1)]!,
          [z1, y1] = line[Math.min(line.length - 1, i + 1)]!,
          l = Math.hypot(z1! - z0!, y1! - y0!),
          ny = ((z0! - z1!) / l) * flip,
          nz = ((y1! - y0!) / l) * flip;
        for (const s of [-1, 1]) {
          pos.push(
            s * w * (fine && (i === 0 || i === line.length - 1) ? 0.88 : 1),
            y! - (flip < 0 ? 0.025 * Math.abs(ny) : 0),
            z! - (flip < 0 ? 0.025 * Math.abs(nz) : 0),
          );
          nor.push(s * 0.15, ny, nz);
        }
        if (i) {
          const a = o + i * 2 - 2;
          if (flip > 0) ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          else ix.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        }
      });
    };
    sheet(1);
    sheet(-1);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(ix);
    return g;
  };
  const chairMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }),
    vSeat: N = varyingProperty("vec3", "seatLight");
  chairMat.positionNode = Fn(() => {
    const s: N = seat(attribute("who", "float"), 0).toVar(),
      p: N = attribute("position", "vec3"),
      n: N = attribute("normal", "vec3"),
      c: N = cos(s.w),
      d: N = sin(s.w);
    vSeat.assign(
      lit(
        vec3(n.x.mul(c).add(n.z.mul(d)), n.y, n.z.mul(c).sub(n.x.mul(d))),
        vec3(d, 0, c),
        s.y.sub(FLOOR).div(ROWS * RISE),
        p.y,
      ).mul(vec3(0.014, 0.017, 0.021)),
    );
    return vec3(p.x.mul(c).add(p.z.mul(d)), p.y, p.z.mul(c).sub(p.x.mul(d))).add(s.xyz);
  })();
  chairMat.colorNode = vec4(shown(vSeat), 1);
  const chairs = [chair(true), chair(false)].map((g) => list(g, chairMat, places.length / 4));

  /* ---------- clothes ---------- */
  const muted = [
      "#1b1d21",
      "#1f252c",
      "#25303c",
      "#2d3a49",
      "#39424b",
      "#4b5157",
      "#5f6468",
      "#3b4036",
      "#4b493b",
      "#584a3d",
      "#75685a",
      "#4d3533",
      "#3a3036",
      "#85888a",
      "#34454d",
      "#687580",
    ].map(lin),
    trousers = ["#1a1c21", "#20262f", "#2a3445", "#36455a", "#3f4a57", "#4a463f", "#6b6455", "#22242a"].map(lin),
    hairs = [
      "#15110f",
      "#1a1512",
      "#231a14",
      "#33241a",
      "#473323",
      "#5d4530",
      "#7b6246",
      "#9c855f",
      "#6a4630",
      "#77726c",
      "#a9a59e",
    ].map(lin),
    boots = ["#141416", "#1d1a18", "#3a2a1e", "#8f9294", "#2a2f36"].map(lin),
    dark = lin("#15171a"),
    pale = lin("#a9aba9");
  /** Cloth is never pure white or pure black, and a coat in the club's colours is duller than its shirt. */
  const cloth = (hex: string, dull: number) => {
    const c = lin(hex),
      g = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    return c
      .lerp(new THREE.Color(g, g, g), dull * 0.35)
      .multiplyScalar(0.72 - dull * 0.24)
      .add(new THREE.Color(0.012, 0.012, 0.013));
  };
  const colours = (home: string, homeSecond: string, homePattern: string, away: string) => {
    const d = looks.image.data as Float32Array,
      rnd = lot(4242),
      of = <T>(l: T[]) => l[Math.floor(rnd() * l.length)]!,
      half = LOOKS.homeShirt + LOOKS.homeCoat,
      white = "#f2f3f3",
      light = (hex: string) => {
        const c = lin(hex);
        return c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722 > 0.4;
      },
      sets = [
        [home, homeSecond === home ? (light(home) ? "#1a1c20" : white) : homeSecond],
        [away, light(away) ? "#1a1c20" : white],
      ].map((k) => ({ shirt: k.map((h) => cloth(h, 0)), coat: k.map((h) => cloth(h, 1)) })),
      patterned = !["plain", "sleeves"].includes(homePattern);
    (weave.value as THREE.Vector3).set(
      ...((homePattern === "hoops"
        ? [0, 1, 0.5]
        : homePattern === "halves"
          ? [0.125, 0, 0.1875]
          : homePattern === "sash"
            ? [0.36, 0.36, -0.18]
            : [1, 0, 0]) as [number, number, number]),
    );
    for (let i = 0; i < LOOK_ROWS; i++) {
      const guest = i >= half,
        shirt = i < LOOKS.homeShirt || (guest && i < half + LOOKS.awayShirt),
        club = sets[guest ? 1 : 0]!,
        put = (zone: number, c: THREE.Color, worn = 1, second = c, barred = 0, vary = 0.16) => {
          const k = 1 + (rnd() - 0.5) * vary * 2,
            o = (i * 16 + zone * 2) * 4;
          d.set([c.r * k, c.g * k, c.b * k, worn, second.r * k, second.g * k, second.b * k, barred], o);
        };
      const t = rnd(),
        tone = t < 0.66 ? 64 + rnd() * 12 : t < 0.84 ? 51 + rnd() * 13 : 33 + rnd() * 16,
        skin = skinOf(tone),
        hair = tone < 50 ? of(hairs.slice(0, 3)) : of(hairs);
      put(0, skin, 1, hair, 0, 0.04);
      put(1, hair);
      // Coats are mostly dark and dull, with one in four in the club's colours.
      const proud = rnd(),
        coat =
          proud < (guest ? 0.42 : 0.16)
            ? club.coat[0]!
            : proud < 0.24
              ? club.coat[1]!
              : proud < 0.27
                ? pale
                : of(muted);
      if (shirt) put(2, club.shirt[0]!, 1, club.shirt[1]!, !guest && patterned ? 1 : 0, 0.08);
      else put(2, coat);
      const under = rnd(),
        bare = shirt && under < 0.42;
      put(
        3,
        bare ? skin : under < 0.62 ? dark : under < 0.8 ? pale : club.coat[rnd() < 0.5 ? 0 : 1]!,
        1,
        undefined,
        0,
        bare ? 0 : 0.1,
      );
      put(4, of(trousers));
      put(5, of(boots));
      const scarf = rnd() < (shirt ? 0.22 : 0.36),
        plain = rnd() < 0.3;
      put(
        6,
        plain ? of(muted) : club.coat[0]!,
        scarf ? 1 : 0,
        plain ? undefined : club.shirt[1]!,
        scarf && !plain ? 1 : 0,
        0.08,
      );
      const hat = rnd() < 0.34,
        own = rnd() < 0.55;
      put(
        7,
        own ? of(muted) : club.coat[rnd() < 0.7 ? 0 : 1]!,
        hat ? 1 : 0,
        own ? undefined : club.coat[rnd() < 0.5 ? 0 : 1]!,
        hat && !own ? 1 : 0,
        0.1,
      );
    }
    looks.needsUpdate = true;
  };
  colours("#d9dde0", "#d9dde0", "plain", "#6cb1e1");

  /* ---------- every frame ---------- */
  const view = new THREE.Frustum(),
    lens = new THREE.Matrix4(),
    level = { cheer: [0, 0], groan: [0, 0], tense: 0 };
  let last = -1,
    showing = "";
  /** Moods rise and settle at the pace of bodies, whatever the page asks for. */
  const towards = (now: number, want: number, dt: number, up: number, down: number) =>
    now + Math.max(-dt / down, Math.min(dt / up, want - now));
  const update = (s: Mood) => {
    const dt = last < 0 ? 1 : Math.min(0.1, Math.max(0, s.time - last));
    last = s.time;
    if (s.still) {
      clock.value = 3;
      tense.value = 0;
      for (let k = 0; k < 2; k++) cheer[k]!.value = groan[k]!.value = level.cheer[k] = level.groan[k] = 0;
      (ball.value as THREE.Vector3).set(0, 0, 0);
    } else {
      clock.value = s.time;
      for (let k = 0; k < 2; k++) {
        cheer[k]!.value = level.cheer[k] = towards(level.cheer[k]!, s.cheer[k]!, dt, 1.5, 4.2);
        groan[k]!.value = level.groan[k] = towards(level.groan[k]!, s.groan[k]!, dt, 1.9, 3.5);
      }
      tense.value = level.tense = towards(level.tense, s.tension, dt, 1.6, 3.2);
      const b = ball.value as THREE.Vector3,
        k = 1 - Math.exp(-dt * 5);
      b.set(b.x + (s.ball.x - b.x) * k, b.y + (Math.min(s.ball.y, 6) - b.y) * k, b.z + (s.ball.z - b.z) * k);
    }
    const c = s.camera;
    c.updateMatrixWorld();
    view.setFromProjectionMatrix(lens.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse), c.coordinateSystem);
    const zoom = Math.tan((c.fov * Math.PI) / 360);
    let sign = "";
    for (const b of blocks) {
      b.seen = (!b.near || near.visible) && view.intersectsBox(b.box);
      if (!b.seen) {
        sign += "-";
        continue;
      }
      // Half the height of the picture, in metres, at this distance. A little slack keeps blocks from flickering between two levels.
      const span = b.box.distanceToPoint(c.position) * zoom,
        want = span < STEPS[0]! ? 0 : span < STEPS[1]! ? 1 : span < STEPS[2]! ? 2 : 3,
        slack = b.level < 0 || Math.abs(want - b.level) > 1 || Math.abs(span - STEPS[Math.min(b.level, want)]!) > 0.8;
      if (b.level !== want && slack) b.level = want;
      sign += b.level;
    }
    if (sign === showing) return;
    showing = sign;
    for (const l of [...levels.flat(), ...chairs]) l.n = 0;
    for (const b of blocks) {
      if (!b.seen) continue;
      const set = levels[b.level]!;
      for (let i = 0; i < BODIES; i++) {
        const l = set[i]!,
          a = l.who.array as Float32Array;
        for (let k = b.from[i]!, end = b.from[i + 1]!; k < end; k++) a[l.n++] = k;
      }
      const h = chairs[b.level ? 1 : 0]!,
        a = h.who.array as Float32Array;
      for (let k = b.seats[0]; k < b.seats[1]; k++) a[h.n++] = k;
    }
    for (const l of [...levels.flat(), ...chairs]) {
      l.mesh.visible = l.n > 0;
      l.geo.instanceCount = l.n;
      if (l.n) {
        l.who.clearUpdateRanges();
        l.who.addUpdateRange(0, l.n);
        l.who.needsUpdate = true;
      }
    }
  };
  return { near, colours, update, /** For measuring. */ crowd, people: folk.length };
}
export type Stands = Awaited<ReturnType<typeof createStands>>;
