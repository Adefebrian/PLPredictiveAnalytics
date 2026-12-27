/** Dresses each member of the cast: which part is which garment, hats and scarves of their own, and three levels of detail. */
import type { Member } from "./cast.ts";
import { add, copyPoint, count, empty, held, pick, read, simplifier, Z, type Mesh, type Zone } from "./mesh.ts";
import { B, fbx, restP, rigOf, THREE } from "./rocketbox.ts";

const relaxed = await fbx("m_sit_chair_breathe_01"),
  curl = (bone: string) => {
    const t = relaxed.animations[0].tracks.find((x: any) => x.name === `${bone}.quaternion`);
    return t ? new THREE.Quaternion().fromArray(t.values, 0) : null;
  };
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const middle = (m: Mesh, t: number, c: number) =>
  (m.p[m.ix[t * 3]! * 3 + c]! + m.p[m.ix[t * 3 + 1]! * 3 + c]! + m.p[m.ix[t * 3 + 2]! * 3 + c]!) / 3;

/** Gives every triangle a zone; points shared by two zones are doubled so colours never bleed. */
const split = (m: Mesh, zoneOf: (t: number) => number) => {
  const out = empty(),
    to = new Map<string, number>();
  for (let t = 0; t < m.ix.length / 3; t++) {
    const z = zoneOf(t);
    if (z < 0) continue;
    for (let k = 0; k < 3; k++) {
      const i = m.ix[t * 3 + k]!,
        key = `${i}/${z}`;
      let j = to.get(key);
      if (j === undefined) {
        to.set(key, (j = copyPoint(m, i, out)));
        out.zone[j] = z;
      }
      out.ix.push(j);
    }
  }
  return out;
};
const dress = (c: Member, r: Awaited<ReturnType<typeof rigOf>>) => {
  const { m, island } = read(r, c.family, /body/, curl),
    size = new Map<number, number>();
  for (const i of island) size.set(i, (size.get(i) ?? 0) + 1);
  const zone = new Map<number, number>();
  [...size]
    .sort((a, b) => b[1] - a[1])
    .forEach(([id], rank) => {
      const pts = new Set<number>();
      island.forEach((x, t) => {
        if (x === id) for (let k = 0; k < 3; k++) pts.add(m.ix[t * 3 + k]!);
      });
      const h = held(m, pts),
        high = Math.max(...[...pts].map((i) => m.p[i * 3 + 1]!)),
        leg = h(/Thigh|Calf|Foot/);
      let z: Zone = "top";
      if (c.inner.includes(rank)) z = "inner";
      else if (h(/Foot/) > 0.6) z = "shoes";
      else if (leg > 0.45 || (leg + h(/Pelvis/) > 0.75 && high < restP[c.family][0]!.y + 0.17)) z = "bottom";
      else if (h(/Hand/) > 0.6) z = "skin";
      zone.set(id, Z[z]);
    });
  // A bare forearm that hangs on a hand in the source picture becomes a long sleeve worn under the shirt.
  const wrist = (t: number) => {
    let s = 0;
    for (let k = 0; k < 3; k++) {
      const i = m.ix[t * 3 + k]!;
      for (let q = 0; q < 4; q++)
        if (m.j[i * 4 + q] === B("L_Hand") || m.j[i * 4 + q] === B("R_Hand")) s += m.w[i * 4 + q]!;
    }
    return s / 3;
  };
  return split(m, (t) => {
    const z = zone.get(island[t]!)!;
    return z === Z.skin && wrist(t) < 0.5 ? (c.cut === "shirt" ? Z.inner : Z.top) : z;
  });
};

/** Rings of points around an upright axis, joined into a skin. Every ring must hold the same number of points; the first point is repeated at the seam. */
const rings = (
  rows: { p: number[]; n: number[]; j: [number, number]; w: number }[][],
  zone: number,
  uv: (r: number, k: number) => [number, number],
) => {
  const m = empty(),
    S = rows[0]!.length;
  rows.forEach((row, r) =>
    row.forEach((q, k) => {
      m.p.push(...q.p);
      m.n.push(...q.n);
      m.uv.push(...uv(r, k));
      m.j.push(q.j[0], q.j[1], 0, 0);
      m.w.push(q.w, 1 - q.w, 0, 0);
      m.zone.push(zone);
      m.ex.push(0, 0);
    }),
  );
  for (let r = 0; r + 1 < rows.length; r++)
    for (let k = 0; k + 1 < S; k++) {
      const a = r * S + k,
        b = a + 1,
        c = a + S,
        d = c + 1;
      m.ix.push(a, b, c, b, d, c);
    }
  return m;
};
export type Skull = { c: [number, number, number]; r: [number, number, number]; brow: number };
/** The bald skull inside a head, so that hats fit people and not haircuts. */
export const skullOf = (family: Member["family"]): Skull => {
  const h = restP[family][5]!;
  return family === "man"
    ? { c: [0, h.y + 0.125, h.z + 0.012], r: [0.079, 0.108, 0.1], brow: h.y + 0.135 }
    : family === "woman"
      ? { c: [0, h.y + 0.118, h.z + 0.018], r: [0.075, 0.104, 0.097], brow: h.y + 0.13 }
      : { c: [0, h.y + 0.112, h.z + 0.014], r: [0.074, 0.1, 0.095], brow: h.y + 0.12 };
};
/** Height of the brim at a depth: low over the ears and neck, high over the brows. */
const brim = (s: Skull, z: number) => s.brow + (z - s.c[2]) * 0.33 + 0.004;
const hat = (s: Skull, kind: "beanie" | "cap", around: number, up: number) => {
  const head = B("Head"),
    rows: Parameters<typeof rings>[0] = [],
    pad = kind === "cap" ? 0.007 : 0.011,
    tall = kind === "cap" ? 0.006 : 0.026;
  const ring = (f: number, out: number, drop: number) =>
    Array.from({ length: around + 1 }, (_, k) => {
      const a = (k / around) * Math.PI * 2,
        sx = Math.sin(a),
        cz = Math.cos(a),
        lat = (f * Math.PI) / 2,
        rx = s.r[0] + pad + out,
        rz = s.r[2] + pad + out,
        z = s.c[2] + cz * rz * Math.cos(lat),
        y0 = brim(s, z) - drop,
        top = s.c[1] + s.r[1] + pad + tall,
        y = y0 + (top - y0) * Math.sin(lat);
      return {
        p: [sx * rx * Math.cos(lat), y, z],
        n: new THREE.Vector3(sx * Math.cos(lat), Math.sin(lat) * 0.8 + 0.05, cz * Math.cos(lat)).normalize().toArray(),
        j: [head, head] as [number, number],
        w: 1,
      };
    });
  if (kind === "beanie" && up > 2) {
    rows.push(ring(0, 0.004, 0.006), ring(0.03, 0.011, 0), ring(0.24, 0.011, 0), ring(0.27, 0.002, 0));
    for (let i = 1; i <= up - 1; i++) rows.push(ring(0.27 + (0.73 * i) / (up - 1), 0.002, 0));
  } else for (let i = 0; i <= up; i++) rows.push(ring(i / up, 0.004, 0.004));
  const m = rings(rows, Z.hat, (r, k) => [k / around, r / (rows.length - 1)]);
  if (kind === "cap") {
    // the peak: a curved tongue, thick enough to be seen from both sides
    const n = Math.max(4, Math.round(around / 2)),
      top: number[] = [],
      low: number[] = [];
    for (const [list, dy, ny] of [
      [top, 0, 1],
      [low, -0.006, -1],
    ] as const)
      for (const [reach, fall] of [
        [0, 0],
        [1, 1],
      ] as const)
        for (let k = 0; k <= n; k++) {
          const a = (k / n - 0.5) * 2.1,
            z = s.c[2] + Math.cos(a) * (s.r[2] + pad),
            x = Math.sin(a) * (s.r[0] + pad),
            l = reach * 0.075 * Math.cos(a * 0.75);
          list.push(count(m));
          m.p.push(
            x * (1 + reach * 0.03),
            brim(s, z) + 0.006 + dy - fall * (0.018 + Math.abs(Math.sin(a)) * 0.012),
            z + l,
          );
          m.n.push(0, ny, 0.25);
          m.uv.push(k / n, 0.05 + reach * 0.1);
          m.j.push(head, head, 0, 0);
          m.w.push(1, 0, 0, 0);
          m.zone.push(Z.hat);
          m.ex.push(0, 0);
        }
    for (let k = 0; k < n; k++) {
      const a = top[k]!,
        b = top[k + 1]!,
        c = top[k + n + 1]!,
        d = top[k + n + 2]!,
        e = low[k]!,
        f = low[k + 1]!,
        g = low[k + n + 1]!,
        h = low[k + n + 2]!;
      m.ix.push(a, c, b, b, c, d, e, f, g, f, h, g);
    }
  }
  return m;
};
/** Farthest point of the clothes from the axis of the neck, looking out at one angle. */
const reach = (m: Mesh, x0: number, z0: number, lo: number, hi: number, a: number, wide = 0.35) => {
  let r = 0;
  for (let i = 0; i < count(m); i++) {
    const y = m.p[i * 3 + 1]!;
    if (y < lo || y > hi) continue;
    const x = m.p[i * 3]! - x0,
      z = m.p[i * 3 + 2]! - z0,
      d = Math.hypot(x, z);
    if (d > 0.16) continue;
    const q = Math.atan2(x, z) - a;
    if (Math.abs(Math.atan2(Math.sin(q), Math.cos(q))) < wide) r = Math.max(r, d);
  }
  return r;
};
const scarf = (body: Mesh, head: Mesh, family: Member["family"], around: number, sides: number, tails: number) => {
  const neck = restP[family][4]!,
    chest = B("Spine2"),
    nk = B("Neck"),
    k = family === "child" ? 0.82 : 1,
    y0 = neck.y + 0.035 * k,
    z0 = neck.z + 0.012,
    far = Array.from({ length: around }, (_, i) =>
      Math.min(
        0.125 * k,
        Math.max(
          0.066 * k,
          reach(body, 0, z0, y0 - 0.03, y0 + 0.06, (i / around) * Math.PI * 2),
          reach(head, 0, z0, y0 - 0.02, y0 + 0.03, (i / around) * Math.PI * 2),
        ) + 0.006,
      ),
    );
  const soft = far.map((_, i) => (far[(i + around - 1) % around]! + far[i]! * 2 + far[(i + 1) % around]!) / 4),
    rows: Parameters<typeof rings>[0] = [];
  for (let s = 0; s <= sides; s++) {
    const b = (s / sides) * Math.PI * 2;
    rows.push(
      Array.from({ length: around + 1 }, (_, i) => {
        const a = (i / around) * Math.PI * 2,
          bump = 1 + 0.14 * Math.sin(a * 3 + 1),
          r = soft[i % around]! + 0.012 - Math.cos(b) * 0.019 * bump * k,
          y = y0 + (-Math.cos(a) * 0.022 - 0.004) * k + Math.sin(b) * 0.036 * bump * k;
        return {
          p: [Math.sin(a) * r, y, z0 + Math.cos(a) * r],
          n: [-Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)],
          j: [chest, nk] as [number, number],
          w: 0.6,
        };
      }),
    );
  }
  const m = rings(rows, Z.scarf, (r, i) => [i / around, r / sides]);
  const face = (x: number, y: number) => {
    let z = -1;
    for (let i = 0; i < count(body); i++)
      if (Math.abs(body.p[i * 3]! - x) < 0.05 && Math.abs(body.p[i * 3 + 1]! - y) < 0.045)
        z = Math.max(z, body.p[i * 3 + 2]!);
    return z < 0 ? 0.1 : z;
  };
  // Two ends hang down the front, one longer than the other.
  for (const [x, long, lean] of [
    [0.035, 0.34, 0.02],
    [-0.03, 0.24, -0.03],
  ] as const) {
    const o = count(m),
      N = tails;
    for (let i = 0; i <= N; i++) {
      const f = i / N,
        y = y0 - 0.02 - f * long * k,
        cx = (x + lean * f) * k,
        z = face(cx, y) + 0.016 + (1 - f) * 0.006;
      for (const [side, dz, nz] of [
        [-1, -0.012, 0.75],
        [-0.4, 0, 1],
        [0.4, 0, 1],
        [1, -0.012, 0.75],
      ] as const) {
        m.p.push(cx + side * 0.052 * k, y, z + dz);
        m.n.push(side * (1 - nz) * 2, 0, nz);
        m.uv.push(0.05 + (side + 1) * 0.05, f);
        m.j.push(chest, B("Spine1"), 0, 0);
        m.w.push(1 - smooth(0.35, 1, f) * 0.6, smooth(0.35, 1, f) * 0.6, 0, 0);
        m.zone.push(Z.scarf);
        m.ex.push(0.9, 0);
      }
    }
    for (let i = 0; i < N; i++)
      for (let q = 0; q < 3; q++) {
        const a = o + i * 4 + q,
          b = a + 1,
          c = a + 4,
          d = c + 1;
        m.ix.push(a, c, b, b, c, d);
      }
  }
  for (let i = 0; i < m.n.length; i += 3) {
    const l = Math.hypot(m.n[i]!, m.n[i + 1]!, m.n[i + 2]!) || 1;
    for (let c = 0; c < 3; c++) m.n[i + c]! /= l;
  }
  return m;
};

/** Outer edges of a mesh, chained into loops of points. */
const loops = (m: Mesh) => {
  const key = (i: number) => [0, 1, 2].map((c) => m.p[i * 3 + c]!.toFixed(4)).join(),
    seen = new Map<string, [number, number, number]>(),
    next = new Map<string, [number, number]>();
  for (let t = 0; t < m.ix.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = m.ix[t + k]!,
        b = m.ix[t + ((k + 1) % 3)]!,
        x = key(a),
        y = key(b),
        s = x < y ? x + "|" + y : y + "|" + x,
        e = seen.get(s);
      if (e) e[2]++;
      else seen.set(s, [a, b, 1]);
    }
  for (const [a, b, n] of seen.values()) if (n === 1) next.set(key(a), [a, b]);
  const out: number[][] = [];
  while (next.size) {
    const [first, [a0]] = next.entries().next().value as [string, [number, number]],
      loop = [a0];
    let k = first;
    for (;;) {
      const e = next.get(k);
      if (!e) break;
      next.delete(k);
      loop.push(e[1]);
      k = key(e[1]);
    }
    loop.pop();
    if (loop.length > 2) out.push(loop);
  }
  return out;
};
/** A head: eyeballs and mouth taken out, the openings closed, the neck carried on down inside the collar. */
const faceOf = (c: Member, r: Awaited<ReturnType<typeof rigOf>>) => {
  const all = read(r, c.family, /head/, curl),
    m = pick(all.m, (t) => {
      const u = [0, 1, 2].map((k) => all.m.ix[t * 3 + k]!);
      return !u.every((i) => all.m.uv[i * 2]! < 0.36 && all.m.uv[i * 2 + 1]! > 0.6);
    }),
    neck = restP[c.family][4]!.y;
  for (const loop of loops(m)) {
    const mid = [0, 1, 2].map((k) => loop.reduce((s, i) => s + m.p[i * 3 + k]!, 0) / loop.length),
      wide = Math.max(...loop.map((i) => Math.hypot(...[0, 1, 2].map((k) => m.p[i * 3 + k]! - mid[k]!))));
    if (mid[1]! < neck + 0.05 && wide > 0.045) {
      for (let k = 0; k < loop.length; k++) {
        const a = loop[k]!,
          b = loop[(k + 1) % loop.length]!,
          low = [a, b].map((i) => {
            const j = copyPoint(m, i, m);
            m.p[j * 3]! *= 0.9;
            m.p[j * 3 + 1]! -= 0.05;
            m.p[j * 3 + 2] = (m.p[j * 3 + 2]! + 0.03) * 0.9 - 0.03;
            return j;
          });
        m.ix.push(b, a, low[0]!, b, low[0]!, low[1]!);
      }
      continue;
    }
    if (wide > 0.045) continue;
    const o = copyPoint(m, loop[0]!, m);
    for (let k = 0; k < 3; k++) {
      m.p[o * 3 + k] = mid[k]!;
      m.n[o * 3 + k] = loop.reduce((s, i) => s + m.n[i * 3 + k]!, 0) / loop.length;
    }
    for (let k = 0; k < 2; k++) m.uv[o * 2 + k] = loop.reduce((s, i) => s + m.uv[i * 2 + k]!, 0) / loop.length;
    for (let k = 0; k < loop.length; k++) m.ix.push(loop[(k + 1) % loop.length]!, loop[k]!, o);
  }
  const s = skullOf(c.family);
  for (let i = 0; i < count(m); i++) {
    m.zone[i] = Z.skin;
    const d = [0, 1, 2].map((k) => (m.p[i * 3 + k]! - s.c[k]!) / (s.r[k]! + 0.002)),
      l = Math.hypot(...d),
      over = smooth(-0.004, 0.02, m.p[i * 3 + 1]! - brim(s, m.p[i * 3 + 2]!));
    m.ex[i * 2 + 1] = l > 0.94 ? over * (1 - 0.94 / l) : 0;
  }
  return m;
};

/** How far each point moves out on a broader person. The belly goes first, hands and head hardly at all. */
const breadth = (m: Mesh, family: Member["family"]) => {
  const P = restP[family],
    hip = P[0]!.y,
    chest = P[B("Spine2")]!.y;
  for (let i = 0; i < count(m); i++) {
    if (m.zone[i] === Z.scarf || m.zone[i] === Z.hat) {
      if (m.zone[i] === Z.hat) m.ex[i * 2] = 0.1;
      continue;
    }
    const y = m.p[i * 3 + 1]!,
      h = held(m, [i]),
      belly = smooth(hip - 0.12, hip + 0.1, y) * (1 - smooth(chest, chest + 0.2, y)) * (0.5 + 0.5 * m.n[i * 3 + 2]!);
    m.ex[i * 2] = Math.min(
      1,
      h(/Pelvis|Spine/) * (0.55 + 0.45 * belly) +
        h(/Thigh/) * 0.5 +
        h(/UpperArm|Clavicle/) * 0.4 +
        h(/Forearm|Calf/) * 0.28 +
        h(/Neck/) * 0.25 +
        h(/Head/) * 0.1,
    );
  }
};
const thicken = (m: Mesh, by: number) => {
  for (let i = 0; i < count(m); i++)
    if (m.zone[i] === Z.top) {
      const h = held(m, [i]),
        y = by * (1 - h(/Hand/)) * (h(/Forearm/) * 0.55 + (1 - h(/Forearm/)));
      for (let k = 0; k < 3; k++) m.p[i * 3 + k]! += m.n[i * 3 + k]! * y;
    }
};

export type Dressed = {
  member: Member;
  body: Mesh;
  head: Mesh;
  /** Hat and scarf for each level of detail. */ hats: (Mesh | null)[];
  scarves: Mesh[];
  skull: Skull;
};
export const dressed = async (c: Member): Promise<Dressed> => {
  const r = await rigOf(c.body),
    body = dress(c, r),
    head = faceOf(c, c.head === c.body ? r : await rigOf(c.head)),
    skull = skullOf(c.family);
  thicken(body, c.thick);
  const hats = (
      [
        [16, 7],
        [10, 4],
        [6, 2],
        [5, 1],
      ] as const
    ).map(([a, u]) => (c.hat ? hat(skull, c.hat, a, u) : null)),
    scarves = (
      [
        [16, 7, 5],
        [9, 5, 2],
        [6, 3, 1],
        [4, 2, 1],
      ] as const
    ).map(([a, s, t]) => scarf(body, head, c.family, a, s, t));
  for (const m of [body, head, ...hats, ...scarves]) if (m) breadth(m, c.family);
  return { member: c, body, head, hats, scarves, skull };
};

/** Fewer triangles, same shape. `seams` false lets go of the picture's edges, which very small people do not need. */
export const lighter = (m: Mesh, triangles: number, seams: boolean): Mesh => {
  let src = m;
  if (!seams) {
    const to = new Map<string, number>();
    src = empty();
    const at = Array.from({ length: count(m) }, (_, i) => {
      const k = [0, 1, 2].map((c) => m.p[i * 3 + c]!.toFixed(4)).join() + m.zone[i];
      let j = to.get(k);
      if (j === undefined) to.set(k, (j = copyPoint(m, i, src)));
      return j;
    });
    for (let t = 0; t < m.ix.length; t += 3) {
      const [a, b, c] = [at[m.ix[t]!]!, at[m.ix[t + 1]!]!, at[m.ix[t + 2]!]!];
      if (a !== b && b !== c && a !== c) src.ix.push(a, b, c);
    }
  }
  const N = count(src),
    A = seams ? 5 : 3,
    attr = new Float32Array(N * A);
  for (let i = 0; i < N; i++) {
    attr.set(src.n.slice(i * 3, i * 3 + 3), i * A);
    if (seams) attr.set(src.uv.slice(i * 2, i * 2 + 2), i * A + 3);
  }
  const pos = Float32Array.from(src.p),
    idx = Uint32Array.from(src.ix),
    w = seams ? [0.25, 0.25, 0.25, 0.5, 0.5] : [0.12, 0.12, 0.12];
  let [n] = simplifier.simplifyWithUpdate(idx, pos, 3, attr, A, w, null, triangles * 3, 1, ["Prune", "Permissive"]);
  const out = {
    ...src,
    p: Array.from(pos),
    n: Array.from({ length: N * 3 }, (_, i) => attr[Math.floor(i / 3) * A + (i % 3)]!),
    uv: seams ? Array.from({ length: N * 2 }, (_, i) => attr[Math.floor(i / 2) * A + 3 + (i % 2)]!) : src.uv,
    ix: Array.from(idx.slice(0, n)),
  };
  for (let i = 0; i < N; i++) {
    const l = Math.hypot(out.n[i * 3]!, out.n[i * 3 + 1]!, out.n[i * 3 + 2]!) || 1;
    for (let c = 0; c < 3; c++) out.n[i * 3 + c]! /= l;
  }
  return pick(out, () => true);
};

/** The far-away body: every limb keeps triangles of its own, or the arms would be the first thing to go. */
export const farther = (m: Mesh, share: Record<"torso" | "arm" | "leg" | "foot", number>): Mesh => {
  const limb = (t: number) => {
    const h = held(m, [m.ix[t * 3]!, m.ix[t * 3 + 1]!, m.ix[t * 3 + 2]!]),
      s = middle(m, t, 0) > 0 ? "L" : "R",
      a = h(/Arm|arm|Hand/),
      l = h(/Thigh|Calf/),
      f = h(/Foot/),
      z = m.zone[m.ix[t * 3]!]!;
    return z === Z.shoes || f > 0.6
      ? `foot${s}`
      : z === Z.bottom && l + f > 0.4
        ? `leg${s}`
        : a > 0.5
          ? `arm${s}`
          : "torso";
  };
  const where = Array.from({ length: m.ix.length / 3 }, (_, t) => limb(t)),
    out = empty();
  for (const part of ["torso", "armL", "armR", "legL", "legR", "footL", "footR"]) {
    const piece = pick(m, (t) => where[t] === part);
    if (piece.ix.length) add(out, lighter(piece, share[part.replace(/[LR]$/, "") as keyof typeof share], false));
  }
  return out;
};
