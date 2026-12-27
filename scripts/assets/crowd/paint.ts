/**
 * One picture for the whole crowd: fourteen sets of clothes, knitted wool, thirteen faces.
 *
 * Clothes are painted in grey from the shape itself (what light reaches, folds, seams, zips,
 * ribbing), because their colour comes from the person. Faces are evened out to one middle
 * tone for the same reason. The alpha channel says how much of a point is hair.
 */
import { join } from "node:path";
import type { Dressed } from "./bodies.ts";
import { count, openness, raster, Z, type Mesh } from "./mesh.ts";
import { B, restP, sharp, tga } from "./rocketbox.ts";

export const SIZE = 1024,
  UNIT = 0.42,
  CELL = [256, 192] as const,
  FACE = 128,
  WOOL = 14,
  SCARF = 15;
const figure = join(import.meta.dir, "../../../assets/footballer");
const toS = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055),
  toL = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  LIN = Float32Array.from({ length: 256 }, (_, i) => toL(i / 255));
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
  ease = (a: number, b: number, x: number) => {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  near = (d: number, w: number) => 1 - ease(w * 0.5, w * 1.5, Math.abs(d));
export const FACES = ["a04", "a20", "a12", "a11", "a16", "m01", "b05", "b04", "p07", "a08", "a01", "w01", "w05"];
/** Where a point of an avatar's own picture lies in the shared one. */
export const cellUv = (cell: number, u: number, v: number) =>
  [
    ((cell % 4) * CELL[0] + 2 + u * (CELL[0] - 4)) / SIZE,
    (Math.floor(cell / 4) * CELL[1] + 2 + v * (CELL[1] - 4)) / SIZE,
  ] as [number, number];
/** The features get most of the room: eyes and mouth are what one looks for in a face, the back of the head can do with less. */
const bendBy = (from: number[], to: number[]) => (t: number) => {
  let i = 1;
  while (i < from.length - 1 && t > from[i]!) i++;
  return to[i - 1]! + ((t - from[i - 1]!) / (from[i]! - from[i - 1]!)) * (to[i]! - to[i - 1]!);
};
const AX = [0, 0.36, 0.65, 1],
  BX = [0, 0.18, 0.82, 1],
  AY = [0, 0.19, 0.46, 1],
  BY = [0, 0.13, 0.73, 1],
  wideU = bendBy(AX, BX),
  wideV = bendBy(AY, BY),
  backU = bendBy(BX, AX),
  backV = bendBy(BY, AY);
export const faceUv = (face: number, u: number, v: number) =>
  [
    ((face % 8) * FACE + 1 + wideU(u) * (FACE - 2)) / SIZE,
    (CELL[1] * 4 + Math.floor(face / 8) * FACE + 1 + wideV(v) * (FACE - 2)) / SIZE,
  ] as [number, number];

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const noise = (x: number, y: number, z: number) => {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Zz = Math.floor(z),
    f = [x - X, y - Y, z - Zz].map((t) => t * t * (3 - 2 * t)) as [number, number, number],
    l = (a: number, b: number, t: number) => a + (b - a) * t,
    h = (i: number, j: number, k: number) => hash(X + i, Y + j, Zz + k);
  return (
    l(
      l(l(h(0, 0, 0), h(1, 0, 0), f[0]), l(h(0, 1, 0), h(1, 1, 0), f[0]), f[1]),
      l(l(h(0, 0, 1), h(1, 0, 1), f[0]), l(h(0, 1, 1), h(1, 1, 1), f[0]), f[1]),
      f[2],
    ) *
      2 -
    1
  );
};
/** Folds: thin dark valleys between soft ridges, running across the limb. */
const folds = (x: number, y: number, z: number, s: number) => {
  const w = noise(x * 5 + s, y * 5, z * 5) * 0.8,
    a = 1 - Math.abs(noise(x * 9 + w + s, y * 26 + w * 2.2, z * 9));
  return a ** 5;
};

/** Hollow or ridge at each point of a mesh, in one over metres. */
const bent = (m: Mesh) => {
  const N = count(m),
    s = new Float32Array(N),
    c = new Float32Array(N);
  for (let t = 0; t < m.ix.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = m.ix[t + k]!,
        b = m.ix[t + ((k + 1) % 3)]!;
      let d = 0,
        e = 0;
      for (let q = 0; q < 3; q++) {
        const p = m.p[b * 3 + q]! - m.p[a * 3 + q]!;
        d += p * p;
        e += p * (m.n[b * 3 + q]! - m.n[a * 3 + q]!);
      }
      if (d < 1e-7) continue;
      const v = clamp(e / d, -120, 120);
      s[a]! += v;
      s[b]! += v;
      c[a]!++;
      c[b]!++;
    }
  return s.map((v, i) => (c[i] ? v / c[i]! : 0));
};

export const paint = async (people: Dressed[]) => {
  const S = 2,
    W = SIZE,
    out = Buffer.alloc(W * W * 4);
  people.forEach((d, cell) => {
    const m = d.body,
      P = restP[d.member.family],
      k = P[5]!.y / restP.man[5]!.y,
      n = count(m),
      all: Mesh = {
        ...m,
        p: [...m.p, ...d.head.p],
        n: [...m.n, ...d.head.n],
        ix: [...m.ix, ...d.head.ix.map((i) => i + n)],
      } as Mesh,
      light = openness(all, Float32Array.from(m.p), Float32Array.from(m.n)),
      curve = bent(m),
      w = CELL[0] * S,
      h = CELL[1] * S,
      X = new Float32Array(n),
      Y = new Float32Array(n),
      cut = d.member.cut;
    for (let i = 0; i < n; i++) {
      const [u, v] = cellUv(0, m.uv[i * 2]!, m.uv[i * 2 + 1]!);
      X[i] = u * SIZE * S;
      Y[i] = v * SIZE * S;
    }
    let hem = 9;
    for (let i = 0; i < n; i++) if (m.zone[i] === Z.top) hem = Math.min(hem, m.p[i * 3 + 1]!);
    const grey = new Float32Array(w * h).fill(-1),
      chest = P[B("Spine2")]!.y,
      knee = P[B("L_Calf")]!.y;
    /** How far along the sleeve, 0 at the elbow and 1 at the wrist, negative above it. */
    const sleeve = (x: number, y: number, z: number) => {
      const e = P[B("L_Forearm")]!,
        q = P[B("L_Hand")]!,
        ax = Math.abs(x) - e.x,
        ay = y - e.y,
        az = z - e.z,
        dx = q.x - e.x,
        dy = q.y - e.y,
        dz = q.z - e.z;
      return (ax * dx + ay * dy + az * dz) / (dx * dx + dy * dy + dz * dz);
    };
    raster(m.ix.length / 3, m.ix, X, Y, w, h, (px, t, a, b, c) => {
      const i = m.ix[t * 3]!,
        j = m.ix[t * 3 + 1]!,
        q = m.ix[t * 3 + 2]!,
        mix = (A: ArrayLike<number>, s = 1, o = 0) => a * A[i * s + o]! + b * A[j * s + o]! + c * A[q * s + o]!,
        x = mix(m.p, 3, 0),
        y = mix(m.p, 3, 1),
        z = mix(m.p, 3, 2),
        nz = mix(m.n, 3, 2),
        zone = m.zone[i]!,
        arm = Math.abs(x) > P[B("L_UpperArm")]!.x + 0.035 && y > hem - 0.1;
      let v = 0.5 + 0.62 * mix(light) ** 1.25;
      v *= 1 + clamp((mix(curve) - 12) / 260, -0.32, 0.16);
      const s = arm ? sleeve(x, y, z) : -9,
        front = nz > 0.2 && z > 0,
        fine = noise(x * 160, y * 160, z * 160) * 0.035;
      if (zone === Z.top || zone === Z.inner) {
        const low = (y - hem) / k,
          open = cut === "zip" || cut === "jacket" || cut === "coat" || cut === "puffer" || cut === "work";
        v *=
          1.05 -
          0.2 * folds(x, y, z, cell) * (arm ? 0.8 + ease(0.5, 0, Math.abs(s)) : 0.45 + 0.8 * ease(0.32, 0.05, low)) +
          fine;
        if (zone === Z.top) {
          if (cut === "puffer") {
            const u = (arm ? s * 3.1 : y / (0.078 * k)) % 1,
              r = Math.abs(Math.sin(Math.PI * u));
            v *= 0.62 + 0.46 * r ** 0.45;
          }
          if (open && !arm && front) v *= 1 - 0.5 * near(x, 0.004) - 0.2 * near(Math.abs(x) - 0.03, 0.003);
          if (cut === "coat" && !arm && front && x > 0.012 && x < 0.034 && low > 0.12 && y < chest + 0.02) {
            const u = ((y / 0.105) % 1) - 0.5;
            v *= 1 - 0.5 * near(Math.hypot(x - 0.022, u * 0.105), 0.008);
          }
          if (cut !== "coat" && cut !== "shirt" && !arm && low < 0.05)
            v *= 0.9 + 0.09 * Math.sin(Math.atan2(x, z) * 120) - 0.25 * near(low - 0.05, 0.004);
          if (cut === "work" && !arm && front) {
            const u = Math.abs(Math.abs(x) - 0.092),
              r = y - chest - 0.03;
            if (u < 0.05 && Math.abs(r) < 0.062)
              v *= 1 - 0.4 * Math.max(near(u - 0.047, 0.004), near(Math.abs(r) - 0.058, 0.004), near(r - 0.03, 0.004));
          }
          if (arm && cut !== "shirt" && s > 0.86)
            v *= 0.92 + 0.06 * Math.sin(Math.atan2(y - 1, z) * 60) - 0.25 * near(s - 0.87, 0.018);
          if (arm) v *= 1 - 0.16 * near(Math.abs(x) - P[B("L_UpperArm")]!.x - 0.045, 0.004);
        } else v *= 0.98;
      } else if (zone === Z.bottom) {
        const leg = (x > 0 ? 1 : -1) * x - 0.1;
        v *=
          1.02 +
          0.2 * Math.exp(-((leg / 0.05) ** 2)) * Math.max(0, nz) * ease(0.12, 0.4, y) -
          0.24 * folds(x, y, z, cell + 7) * (0.35 + ease(0.16, 0.02, Math.abs(y - knee)) + ease(0.25, 0.05, y)) +
          fine;
        v *= 1 - 0.16 * near(z - P[0]!.z, 0.004);
        if (cut === "zip" || cut === "jacket" || cut === ("polo" as string))
          v *= 0.97 + 0.05 * noise(x * 40, y * 7, z * 40);
      } else if (zone === Z.shoes) v *= y < 0.022 ? 1.9 : 0.95 + 0.1 * noise(x * 60, y * 60, z * 60);
      else v *= 0.98;
      grey[px] = clamp(v * UNIT, 0.05, 0.95);
    });
    put(out, (cell % 4) * CELL[0], Math.floor(cell / 4) * CELL[1], CELL[0], CELL[1], S, fill(grey, w, h), null);
  });
  // Wool for hats and scarves: ribs that catch the light.
  for (const [cell, ribs] of [
    [WOOL, 34],
    [SCARF, 10],
  ] as const) {
    const w = CELL[0] * S,
      h = CELL[1] * S,
      g = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = x / w,
          v = y / h,
          r = Math.sin((cell === WOOL ? u : v) * ribs * Math.PI * 2),
          q = Math.sin((cell === WOOL ? v * 40 : u * 90) * Math.PI * 2 + r);
        g[y * w + x] =
          UNIT *
          (0.98 +
            0.13 * r +
            0.05 * q +
            0.06 * noise(u * 60, v * 60, cell) -
            (cell === WOOL ? 0.3 * near(v - 0.32, 0.012) : 0));
      }
    put(out, (cell % 4) * CELL[0], Math.floor(cell / 4) * CELL[1], CELL[0], CELL[1], S, g, null);
  }

  for (const [f, id] of FACES.entries()) {
    const F = 512,
      rgb = new Float32Array(F * F * 3),
      hair = new Float32Array(F * F),
      solid = new Uint8Array(F * F);
    if (id.startsWith("w")) {
      const t = await tga(`${id}_head_color`),
        px: Buffer = await sharp(t.data, { raw: { width: t.w, height: t.h, channels: 3 } })
          .resize(F, F)
          .raw()
          .toBuffer(),
        tone = [0, 0, 0];
      let n = 0;
      for (let y = 0; y < F; y++)
        for (let x = 0; x < F; x++) {
          const u = x / F,
            v = y / F;
          if (Math.abs(Math.abs(u - 0.505) - 0.09) < 0.025 && v > 0.33 && v < 0.4) {
            n++;
            for (let c = 0; c < 3; c++) tone[c]! += LIN[px[(y * F + x) * 3 + c]!]!;
          }
        }
      for (let i = 0; i < F * F; i++) {
        const x = (i % F) / F - 0.505,
          y = Math.floor(i / F) / F,
          l = 0.3 * px[i * 3]! + 0.59 * px[i * 3 + 1]! + 0.11 * px[i * 3 + 2]!;
        for (let c = 0; c < 3; c++) rgb[i * 3 + c] = (LIN[px[i * 3 + c]!]! / (tone[c]! / n)) * UNIT;
        solid[i] = l > 5 ? 1 : 0;
        // Fair hair is told by its place, dark hair by its darkness.
        const ear = Math.abs(Math.abs(x) - 0.265),
          line = 0.118 + 0.9 * Math.max(0, Math.abs(x) - 0.075) ** 1.15,
          fair =
            Math.max(
              ease(line + 0.012, line - 0.012, y) * (y < 0.3 ? 1 : 0),
              Math.abs(x) > 0.3 ? ease(0.45, 0.42, y) : 0,
              y > 0.6 && x > 0 ? 1 : 0,
            ) * (ear < 0.035 && y > 0.29 && y < 0.42 ? 0 : 1),
          brow = near(y - 0.247, 0.008) * ease(0.115, 0.09, Math.abs(x)) * ease(0.02, 0.035, Math.abs(x)) * 0.4;
        hair[i] = Math.max(
          id === "w01" ? fair : y < 0.62 ? ease(72, 42, l) * (Math.abs(x) < 0.13 && y > 0.19 && y < 0.5 ? 0 : 1) : 0,
          brow,
        );
      }
    } else {
      const px: Buffer = await sharp(join(figure, `${id}.webp`))
          .resize(F, F)
          .removeAlpha()
          .raw()
          .toBuffer(),
        mk: Buffer = await sharp(join(figure, `${id}-mask.webp`))
          .resize(F, F)
          .removeAlpha()
          .raw()
          .toBuffer();
      for (let i = 0; i < F * F; i++) {
        let l = 0;
        for (let c = 0; c < 3; c++) {
          rgb[i * 3 + c] = LIN[px[i * 3 + c]!]!;
          l += px[i * 3 + c]!;
        }
        solid[i] = l > 15 && mk[i * 3 + 1]! < 128 ? 1 : 0;
        hair[i] = clamp(mk[i * 3]! / 255);
      }
    }
    // Hair keeps its strands but not its shade.
    let hs = 0,
      hn = 0;
    for (let i = 0; i < F * F; i++)
      if (hair[i]! > 0.8 && solid[i]) {
        hs += Math.cbrt(rgb[i * 3 + 1]!);
        hn++;
      }
    const mean = (hs / Math.max(1, hn)) ** 3;
    const ch = [0, 1, 2].map((c) => {
      const g = new Float32Array(F * F);
      for (let i = 0; i < F * F; i++) {
        const l = clamp((rgb[i * 3 + 1]! / Math.max(0.004, mean)) ** 0.6 * UNIT, UNIT * 0.35, UNIT * 1.9);
        g[i] = solid[i] ? clamp(rgb[i * 3 + c]! * (1 - hair[i]!) + l * hair[i]!, 0.012, 0.95) : -1;
      }
      return g;
    });
    // Eyes: the openings were closed, so white, iris and lashes are painted where the eyeballs were.
    for (let y = 0; y < F; y++)
      for (let x = 0; x < F; x++)
        for (const side of [-1, 1]) {
          const u = (x + 0.5) / F - (0.505 + side * 0.0665),
            v = (y + 0.5) / F - 0.279,
            r = Math.hypot(u / 0.031, v / 0.0135),
            i = y * F + x;
          if (r > 1.35) continue;
          const white = ease(1.05, 0.85, r),
            iris = ease(0.0125, 0.0095, Math.hypot(u, v * 1.05)),
            lash = near(v + 0.0135 * Math.sqrt(Math.max(0, 1 - (u / 0.033) ** 2)), 0.0042) * ease(1.35, 1.1, r);
          for (let c = 0; c < 3; c++) {
            const skin = Math.max(ch[c]![i]!, 0.17);
            ch[c]![i] = (skin * (1 - white) + white * (0.5 * (1 - iris) + 0.03 * iris)) * (1 - 0.5 * lash);
          }
          hair[i]! *= 1 - white;
        }
    const x0 = (f % 8) * FACE,
      y0 = CELL[1] * 4 + Math.floor(f / 8) * FACE,
      Q = 4;
    ch.forEach((g, c) => {
      ch[c] = fill(g, F, F);
    });
    for (let y = 0; y < FACE; y++)
      for (let x = 0; x < FACE; x++) {
        const o = ((y0 + y) * W + x0 + x) * 4,
          s = [0, 0, 0];
        let a = 0;
        for (let j = 0; j < Q; j++)
          for (let i = 0; i < Q; i++) {
            const sx = Math.min(F - 1, Math.floor(clamp(backU(clamp((x - 1 + (i + 0.5) / Q) / (FACE - 2)))) * F)),
              sy = Math.min(F - 1, Math.floor(clamp(backV(clamp((y - 1 + (j + 0.5) / Q) / (FACE - 2)))) * F)),
              k = sy * F + sx;
            for (let c = 0; c < 3; c++) s[c]! += ch[c]![k]!;
            a += solid[k] ? hair[k]! : (sy > F * 0.55 && sx > F * 0.32) || sy < F * 0.46 ? 1 : 0;
          }
        for (let c = 0; c < 3; c++) out[o + c] = Math.round(toS(s[c]! / Q / Q) * 255);
        out[o + 3] = 128 + Math.round((a / Q / Q) * 15) * 8;
      }
  }
  return out;
};
/** Averages a cell painted at twice the size into the picture. */
const put = (out: Buffer, x0: number, y0: number, w: number, h: number, S: number, g: Float32Array, _: null) => {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) s += g[(y * S + j) * w * S + x * S + i]!;
      const v = Math.round(toS(s / S / S) * 255),
        o = ((y0 + y) * SIZE + x0 + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = 128;
    }
};
/** Carries colours out over the empty places between the pieces, so small versions of the picture stay clean. */
const fill = (g: Float32Array<ArrayBuffer>, w: number, h: number): Float32Array<ArrayBuffer> => {
  if (w < 2 || h < 2) {
    let s = 0,
      n = 0;
    for (const v of g)
      if (v >= 0) {
        s += v;
        n++;
      }
    return g.map((v) => (v >= 0 ? v : n ? s / n : UNIT));
  }
  const W = Math.ceil(w / 2),
    H = Math.ceil(h / 2),
    small = new Float32Array(W * H).fill(-1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let s = 0,
        n = 0;
      for (let j = 0; j < 2; j++)
        for (let i = 0; i < 2; i++) {
          const a = x * 2 + i,
            b = y * 2 + j;
          if (a < w && b < h && g[b * w + a]! >= 0) {
            s += g[b * w + a]!;
            n++;
          }
        }
      if (n) small[y * W + x] = s / n;
    }
  const up = fill(small, W, H);
  return g.map((v, i) => (v >= 0 ? v : up[Math.floor(Math.floor(i / w) / 2) * W + Math.floor((i % w) / 2)]!));
};
