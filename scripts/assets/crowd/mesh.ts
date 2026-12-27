/** Small geometry tools for the crowd build: a mesh in plain arrays, joining, simplifying, and a depth buffer that measures how much sky each point sees. */
import { BONES, parts, restP, restQ, at, THREE, type Family, type M4, type Rig } from "./rocketbox.ts";
const { MeshoptSimplifier } = (await import(
  Bun.resolveSync("meshoptimizer", import.meta.dir + "/../../../prototype")
)) as typeof import("../../../prototype/node_modules/meshoptimizer/index.d.ts");
await MeshoptSimplifier.ready;
export const simplifier = MeshoptSimplifier;

/** What a point belongs to. The page gives every person one colour per zone. */
export const ZONES = ["skin", "hair", "top", "inner", "bottom", "shoes", "scarf", "hat"] as const;
export type Zone = (typeof ZONES)[number];
export const Z = Object.fromEntries(ZONES.map((z, i) => [z, i])) as Record<Zone, number>;
/** `j` and `w`: up to four bones per point. `uv`: place in the picture. `ex`: how far the point goes out on a broader person, and how far it is tucked in under a hat. */
export type Mesh = {
  p: number[];
  n: number[];
  uv: number[];
  j: number[];
  w: number[];
  zone: number[];
  ex: number[];
  ix: number[];
};
export const empty = (): Mesh => ({ p: [], n: [], uv: [], j: [], w: [], zone: [], ex: [], ix: [] });
export const count = (m: Mesh) => m.p.length / 3;
export const add = (into: Mesh, m: Mesh) => {
  const o = count(into);
  for (const k of ["p", "n", "uv", "j", "w", "zone", "ex"] as const) for (const v of m[k]) into[k].push(v);
  for (const i of m.ix) into.ix.push(i + o);
  return into;
};
export const copyPoint = (from: Mesh, i: number, to: Mesh) => {
  const o = count(to);
  to.p.push(...from.p.slice(i * 3, i * 3 + 3));
  to.n.push(...from.n.slice(i * 3, i * 3 + 3));
  to.uv.push(...from.uv.slice(i * 2, i * 2 + 2));
  to.j.push(...from.j.slice(i * 4, i * 4 + 4));
  to.w.push(...from.w.slice(i * 4, i * 4 + 4));
  to.zone.push(from.zone[i]!);
  to.ex.push(...from.ex.slice(i * 2, i * 2 + 2));
  return o;
};
/** Keeps only the triangles that pass, and the points they use. */
export const pick = (m: Mesh, keep: (t: number) => boolean) => {
  const out = empty(),
    to = new Map<number, number>();
  for (let t = 0; t < m.ix.length; t += 3)
    if (keep(t / 3))
      for (let k = 0; k < 3; k++) {
        const i = m.ix[t + k]!;
        let j = to.get(i);
        if (j === undefined) to.set(i, (j = copyPoint(m, i, out)));
        out.ix.push(j);
      }
  return out;
};

const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
/** One material of an avatar, moved to the shared rest pose of its family. Returns the island (piece of the picture) of every triangle too. */
export const read = (
  r: Rig,
  family: Family,
  part: RegExp,
  curl: (bone: string) => import("three").Quaternion | null,
) => {
  const G = r.mesh.geometry,
    pos = G.attributes.position,
    nor = G.attributes.normal,
    uv = G.attributes.uv,
    si = G.attributes.skinIndex,
    sw = G.attributes.skinWeight,
    mats = [].concat(r.mesh.material) as any[],
    one = new THREE.Vector3(1, 1, 1),
    cm = new THREE.Vector3();
  const move = r.bones.map((b: any) => {
    let k = b;
    while (k && !at.has(k.name)) k = k.parent;
    const kept = k ? at.get(k.name)! : 0,
      src = r.world.get(b.name)!,
      mine = new THREE.Matrix4().compose(cm.copy(restP[family][kept]!).multiplyScalar(100), restQ[kept]!, one);
    let m: M4 = mine.clone().multiply(
      r.world
        .get(k ? k.name : "Bip01_Pelvis")!
        .clone()
        .invert(),
    );
    // Fingers half closed, as they rest on a knee.
    if (/Finger/.test(b.name)) {
      const chain: any[] = [];
      for (let x = b; x && x !== k; x = x.parent) chain.unshift(x);
      const w = mine.clone();
      for (const x of chain) {
        const l = parts(r.world.get(x.parent.name)!.clone().invert().multiply(r.world.get(x.name)!));
        w.multiply(new THREE.Matrix4().compose(l.p, curl(x.name) ?? l.q, one));
      }
      m = w.multiply(src.clone().invert());
    }
    return { kept, m };
  });
  const out = empty(),
    seen = new Map<string, number>(),
    v = new THREE.Vector3(),
    up: number[] = [],
    find = (i: number): number => {
      while (up[i] !== i) i = up[i] = up[up[i]!]!;
      return i;
    };
  for (const gr of G.groups.length ? G.groups : [{ start: 0, count: pos.count, materialIndex: 0 }]) {
    if (!part.test(mats[gr.materialIndex].name)) continue;
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const p = new THREE.Vector3(),
        n = new THREE.Vector3(),
        sum = new Map<number, number>();
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        const b = move[si.getComponent(i, k)]!;
        p.addScaledVector(v.fromBufferAttribute(pos, i).applyQuaternion(turn).applyMatrix4(b.m), w);
        n.addScaledVector(v.fromBufferAttribute(nor, i).applyQuaternion(turn).transformDirection(b.m), w);
        sum.set(b.kept, (sum.get(b.kept) ?? 0) + w);
      }
      p.multiplyScalar(0.01);
      n.normalize();
      const key =
        [p.x, p.y, p.z].map((x) => x.toFixed(4)).join() + "/" + uv.getX(i).toFixed(4) + "/" + uv.getY(i).toFixed(4);
      let id = seen.get(key);
      if (id === undefined) {
        id = count(out);
        seen.set(key, id);
        up.push(id);
        const ws = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4),
          tot = ws.reduce((s, x) => s + x[1], 0);
        out.p.push(p.x, p.y, p.z);
        out.n.push(n.x, n.y, n.z);
        out.uv.push(uv.getX(i), 1 - uv.getY(i));
        out.zone.push(0);
        out.ex.push(0, 0);
        for (let k = 0; k < 4; k++) {
          out.j.push(ws[k]?.[0] ?? 0);
          out.w.push((ws[k]?.[1] ?? 0) / tot);
        }
      } else {
        const o = id * 3;
        const l = v.set(out.n[o]! + n.x, out.n[o + 1]! + n.y, out.n[o + 2]! + n.z).normalize();
        out.n[o] = l.x;
        out.n[o + 1] = l.y;
        out.n[o + 2] = l.z;
      }
      out.ix.push(id);
      if ((i - gr.start) % 3 === 2) {
        const [a, b, c] = out.ix.slice(-3) as [number, number, number];
        if (a === b || b === c || a === c) out.ix.length -= 3;
        else {
          up[find(b)] = find(a);
          up[find(c)] = find(a);
        }
      }
    }
  }
  const island = new Int32Array(out.ix.length / 3);
  for (let t = 0; t < island.length; t++) island[t] = find(out.ix[t * 3]!);
  return { m: out, island };
};
/** Which bones hold a set of points, as shares of one. */
export const held = (m: Mesh, points: Iterable<number>) => {
  const s = new Float32Array(BONES.length);
  let t = 0;
  for (const i of points)
    for (let k = 0; k < 4; k++) {
      s[m.j[i * 4 + k]!]! += m.w[i * 4 + k]!;
      t += m.w[i * 4 + k]!;
    }
  return (re: RegExp) => {
    let x = 0;
    BONES.forEach((b, i) => {
      if (re.test(b)) x += s[i]!;
    });
    return x / t;
  };
};

/** Draws triangles seen along -z into a depth picture. `put` receives the pixel, the triangle and the shares of its corners. */
export const raster = (
  n: number,
  ix: ArrayLike<number>,
  x: ArrayLike<number>,
  y: ArrayLike<number>,
  w: number,
  h: number,
  put: (px: number, t: number, a: number, b: number, c: number) => void,
) => {
  for (let t = 0; t < n; t++) {
    const i = ix[t * 3]!,
      j = ix[t * 3 + 1]!,
      k = ix[t * 3 + 2]!,
      x0 = x[i]!,
      y0 = y[i]!,
      x1 = x[j]!,
      y1 = y[j]!,
      x2 = x[k]!,
      y2 = y[k]!,
      d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(d) < 1e-9) continue;
    const ax = Math.max(0, Math.floor(Math.min(x0, x1, x2))),
      bx = Math.min(w - 1, Math.ceil(Math.max(x0, x1, x2))),
      ay = Math.max(0, Math.floor(Math.min(y0, y1, y2))),
      by = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2)));
    for (let r = ay; r <= by; r++)
      for (let c = ax; c <= bx; c++) {
        const X = c + 0.5,
          Y = r + 0.5,
          b = ((X - x0) * (y2 - y0) - (x2 - x0) * (Y - y0)) / d,
          e = ((x1 - x0) * (Y - y0) - (X - x0) * (y1 - y0)) / d,
          a = 1 - b - e;
        if (a >= -1e-4 && b >= -1e-4 && e >= -1e-4) put(r * w + c, t, a, b, e);
      }
  }
};
/** Share of an evenly lit sky (and a little ground) that reaches each point past the rest of the body. */
export const openness = (solid: Mesh, p: Float32Array, n: Float32Array) => {
  const D = 72,
    S = 200,
    SCALE = S / 2.3,
    N = p.length / 3,
    sum = new Float32Array(N),
    tot = new Float32Array(N),
    V = count(solid),
    X = new Float32Array(V),
    Y = new Float32Array(V),
    W = new Float32Array(V),
    depth = new Float32Array(S * S);
  for (let d = 0; d < D; d++) {
    const u = (d + 0.5) / D,
      y = 1 - u * 1.5,
      r = Math.sqrt(1 - y * y),
      a = d * 2.399963,
      dir = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r),
      side = new THREE.Vector3(-dir.z, 0, dir.x).normalize(),
      top = new THREE.Vector3().crossVectors(dir, side),
      sky = y > 0 ? 1 : 0.55;
    const proj = (P: ArrayLike<number>, i: number) => {
      const a0 = P[i * 3]!,
        b0 = P[i * 3 + 1]! - 0.95,
        c0 = P[i * 3 + 2]!;
      return [
        (a0 * side.x + b0 * side.y + c0 * side.z) * SCALE + S / 2,
        (a0 * top.x + b0 * top.y + c0 * top.z) * SCALE + S / 2,
        a0 * dir.x + b0 * dir.y + c0 * dir.z,
      ] as const;
    };
    for (let i = 0; i < V; i++) {
      const [a1, b1, c1] = proj(solid.p, i);
      X[i] = a1;
      Y[i] = b1;
      W[i] = c1;
    }
    depth.fill(-9);
    raster(solid.ix.length / 3, solid.ix, X, Y, S, S, (px, t, a1, b1, c1) => {
      const z = a1 * W[solid.ix[t * 3]!]! + b1 * W[solid.ix[t * 3 + 1]!]! + c1 * W[solid.ix[t * 3 + 2]!]!;
      if (z > depth[px]!) depth[px] = z;
    });
    for (let i = 0; i < N; i++) {
      const c = n[i * 3]! * dir.x + n[i * 3 + 1]! * dir.y + n[i * 3 + 2]! * dir.z;
      if (c <= 0) continue;
      const [x, y1, z] = proj(p, i),
        px = Math.floor(y1) * S + Math.floor(x);
      tot[i]! += c * sky;
      if (!(depth[px]! > z + 0.022)) sum[i]! += c * sky;
    }
  }
  return sum.map((s, i) => (tot[i]! ? s / tot[i]! : 0.5));
};
