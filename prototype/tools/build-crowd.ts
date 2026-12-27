/**
 * Builds public/assets/seated.bin (a seated person in about 70 triangles, from the
 * CC0 Quaternius mannequin and its Sitting_Idle_Loop clip), public/assets/ball.bin
 * (one ball from Poly Haven "Football", CC0) and public/assets/sky.hdr (the CC0
 * "Orlando Stadium" light map cut to 128 x 64, enough for fill light).
 *   bun tools/build-crowd.ts <animation library dir> <polyhaven dir>
 */
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptSimplifier } from "meshoptimizer";
import * as THREE from "three";
import { join } from "node:path";

const [ual, ph] = process.argv.slice(2);
await MeshoptSimplifier.ready;
const out = join(import.meta.dir, "../public/assets");
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(ual!, "Unreal-Godot/UAL1_Standard.glb"));
const root = doc.getRoot(),
  skin = root.listSkins()[0]!,
  joints = skin.listJoints();

/* pose the skeleton at a moment of the sitting clip */
const local = new Map(
  root
    .listNodes()
    .map((n) => [
      n,
      {
        t: new THREE.Vector3(...n.getTranslation()),
        r: new THREE.Quaternion(...n.getRotation()),
        s: new THREE.Vector3(...n.getScale()),
      },
    ]),
);
const clip = root.listAnimations().find((a) => a.getName() === "Sitting_Idle_Loop")!;
for (const ch of clip.listChannels()) {
  const l = local.get(ch.getTargetNode()!);
  const o = ch.getSampler()!.getOutput()!;
  if (!l) continue;
  const v = o.getElement(0, [0, 0, 0, 0]);
  if (ch.getTargetPath() === "rotation") l.r.set(v[0]!, v[1]!, v[2]!, v[3]!);
  if (ch.getTargetPath() === "translation") l.t.set(v[0]!, v[1]!, v[2]!);
}
const world = new Map<any, THREE.Matrix4>();
const wm = (n: any): THREE.Matrix4 => {
  let m = world.get(n);
  if (m) return m;
  const l = local.get(n)!;
  m = new THREE.Matrix4().compose(l.t, l.r, l.s);
  const p = n.getParentNode?.();
  if (p && local.has(p)) m.premultiply(wm(p));
  world.set(n, m);
  return m;
};
const ibm = skin.getInverseBindMatrices()!;
const mats = joints.map((j, i) =>
  wm(j)
    .clone()
    .multiply(new THREE.Matrix4().fromArray(ibm.getElement(i, new Array(16).fill(0)))),
);
const pos: number[] = [],
  idx: number[] = [];
const seen = new Map<string, number>();
for (const m of root.listMeshes())
  for (const p of m.listPrimitives()) {
    const P = p.getAttribute("POSITION")!,
      J = p.getAttribute("JOINTS_0")!,
      WW = p.getAttribute("WEIGHTS_0")!,
      I = p.getIndices()!;
    const map: number[] = [];
    for (let i = 0; i < P.getCount(); i++) {
      const v = new THREE.Vector3(...(P.getElement(i, [0, 0, 0]) as [number, number, number])),
        j = J.getElement(i, [0, 0, 0, 0]),
        w = WW.getElement(i, [0, 0, 0, 0]),
        o = new THREE.Vector3();
      for (let k = 0; k < 4; k++) if (w[k]) o.addScaledVector(v.clone().applyMatrix4(mats[j[k]!]!), w[k]!);
      const key = [o.x, o.y, o.z].map((x) => Math.round(x * 90)).join();
      let id = seen.get(key);
      if (id === undefined) {
        id = pos.length / 3;
        seen.set(key, id);
        pos.push(o.x, o.y, o.z);
      }
      map.push(id);
    }
    for (let i = 0; i < I.getCount(); i += 3) {
      const t = [0, 1, 2].map((k) => map[I.getScalar(i + k)]!);
      if (new Set(t).size === 3) idx.push(...t);
    }
  }
const [simp, err] = MeshoptSimplifier.simplifySloppy(new Uint32Array(idx), new Float32Array(pos), 3, null, 78 * 3, 0.5);
const write = async (name: string, p: Float32Array, ix: Uint16Array, extra?: Float32Array) => {
  const head = new Uint32Array([p.length / 3, ix.length, extra ? extra.length / (p.length / 3) : 0, 0]);
  const b = new Uint8Array(16 + p.byteLength + (extra?.byteLength ?? 0) + ix.byteLength + (ix.byteLength % 4));
  b.set(new Uint8Array(head.buffer), 0);
  b.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), 16);
  if (extra) b.set(new Uint8Array(extra.buffer), 16 + p.byteLength);
  b.set(new Uint8Array(ix.buffer), 16 + p.byteLength + (extra?.byteLength ?? 0));
  await Bun.write(join(out, name), b);
  console.log(name, ix.length / 3, "tris", (b.length / 1024).toFixed(1), "KB");
};
{
  const used = new Map<number, number>(),
    p: number[] = [],
    ix: number[] = [];
  for (const i of simp) {
    let k = used.get(i);
    if (k === undefined) {
      k = p.length / 3;
      used.set(i, k);
      p.push(pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
    }
    ix.push(k);
  }
  const ys = p.filter((_, i) => i % 3 === 1),
    zs = p.filter((_, i) => i % 3 === 2);
  console.log(
    "seated y",
    Math.min(...ys).toFixed(2),
    Math.max(...ys).toFixed(2),
    "z",
    Math.min(...zs).toFixed(2),
    Math.max(...zs).toFixed(2),
    "err",
    err.toFixed(3),
  );
  await write("seated.bin", new Float32Array(p), new Uint16Array(ix));
}

/* the ball: Poly Haven ships a flat one and a full one; this is the full one */
{
  const b = await io.read(join(ph!, "football/football_1k.gltf"));
  const prim = b
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === "football_inflated")!
    .getMesh()!
    .listPrimitives()[0]!;
  const P = prim.getAttribute("POSITION")!,
    U = prim.getAttribute("TEXCOORD_0")!,
    p: number[] = [],
    uv: number[] = [],
    ix = [...prim.getIndices()!.getArray()!];
  for (let i = 0; i < P.getCount(); i++) {
    p.push(...P.getElement(i, [0, 0, 0]));
    uv.push(...U.getElement(i, [0, 0]));
  }
  const r = Math.max(...p.map(Math.abs)),
    pp = new Float32Array(p.map((v) => (v / r) * 0.11));
  await write("ball.bin", pp, new Uint16Array(ix), new Float32Array(uv));
}

/* the light map */
{
  const raw = new Uint8Array(await Bun.file(join(ph!, "orlando_stadium/orlando_stadium_1k.hdr")).arrayBuffer());
  const { HDRLoader } = await import("three/addons/loaders/HDRLoader.js");
  const l = new HDRLoader();
  l.setDataType(THREE.FloatType);
  const t = l.parse(raw.buffer as ArrayBuffer) as unknown as { width: number; height: number; data: Float32Array };
  const Wd = 128,
    H = 64,
    sx = t.width / Wd,
    sy = t.height / H,
    bytes: number[] = [];
  let sum = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < Wd; x++) {
      const a = [0, 0, 0];
      let n = 0;
      for (let j = 0; j < sy; j++)
        for (let i = 0; i < sx; i++) {
          const o = ((y * sy + j) * t.width + (x * sx + i)) * 4;
          for (let k = 0; k < 3; k++) a[k]! += Math.min(t.data[o + k]!, 12);
          n++;
        }
      const g0 = (a[0]! + a[1]! + a[2]!) / 3,
        [r, g, b] = a.map((v) => (v * 0.35 + g0 * 0.65) / n) as [number, number, number], // mostly neutral: the scan's own grass would tint every white surface olive
        m = Math.max(r, g, b);
      sum += m;
      if (m < 1e-32) bytes.push(0, 0, 0, 0);
      else {
        const e = Math.ceil(Math.log2(m) + 1e-9),
          f = 256 / 2 ** e;
        bytes.push(Math.min(255, r * f), Math.min(255, g * f), Math.min(255, b * f), e + 128);
      }
    }
  const head = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${H} +X ${Wd}\n`);
  const f = new Uint8Array(head.length + bytes.length);
  f.set(head);
  f.set(bytes, head.length);
  await Bun.write(join(out, "sky.hdr"), f);
  console.log("sky.hdr", (f.length / 1024).toFixed(1), "KB mean", (sum / (Wd * H)).toFixed(3));
}
