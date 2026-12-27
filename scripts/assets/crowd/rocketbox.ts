/** Reads the raw Rocketbox avatars, clips and pictures that fetch-players.ts and fetch-crowd.ts download. Metres, y up, facing +z. */
const quiet = () => {};
const g = globalThis as any;
g.self = g;
g.document ??= {
  createElementNS: () => ({ addEventListener: quiet, removeEventListener: quiet, style: {}, set src(_: string) {} }),
};
const proto = "../../../prototype/node_modules/";
export const THREE = (await import(proto + "three/build/three.module.js")) as typeof import("three");
const { FBXLoader } = (await import(proto + "three/examples/jsm/loaders/FBXLoader.js")) as any;
export const sharp = (await import(Bun.resolveSync("sharp", import.meta.dir + "/../../../prototype"))).default as any;
import { join } from "node:path";
export const RAW = join(import.meta.dir, "../../../data/raw/players3d/rocketbox");
export type V3 = import("three").Vector3;
export type Q4 = import("three").Quaternion;
export type M4 = import("three").Matrix4;
export const fbx = async (n: string) => new FBXLoader().parse(await Bun.file(`${RAW}/${n}.fbx`).arrayBuffer(), "");

/** The twenty bones a spectator needs, plus the root that carries him about. Fingers follow the hand, toes the foot. */
const SIDES = ["L", "R"] as const;
export const BONES = [
  "Pelvis",
  "Spine",
  "Spine1",
  "Spine2",
  "Neck",
  "Head",
  ...SIDES.flatMap((s) => ["Clavicle", "UpperArm", "Forearm", "Hand"].map((b) => `${s}_${b}`)),
  ...SIDES.flatMap((s) => ["Thigh", "Calf", "Foot"].map((b) => `${s}_${b}`)),
];
export const at = new Map(BONES.map((n, i) => [`Bip01_${n}`, i])),
  B = (n: string) => at.get(`Bip01_${n}`)!;

export type Rig = { bones: any[]; world: Map<string, M4>; mesh: any };
export const rigOf = async (name: string): Promise<Rig> => {
  let mesh: any;
  (await fbx(name)).traverse((o: any) => {
    if (o.isSkinnedMesh) mesh = o;
  });
  const bones = mesh.skeleton.bones;
  for (const b of bones) b.name = b.name.replace("Bip02", "Bip01"); // children are numbered apart
  return {
    mesh,
    bones,
    world: new Map<string, M4>(
      bones.map((b: any, i: number) => [b.name, mesh.skeleton.boneInverses[i].clone().invert()]),
    ),
  };
};
export const parts = (m: M4) => {
  const p = new THREE.Vector3(),
    q = new THREE.Quaternion(),
    s = new THREE.Vector3();
  m.decompose(p, q, s);
  return { p, q };
};

/* Men, women and children keep their own proportions but share the man's bone
   directions at rest, so that one table of turns moves all three. */
export type Family = "man" | "woman" | "child";
const model: Record<Family, string> = { man: "Male_Adult_20", woman: "Female_Adult_01", child: "Male_Child_01" };
const base = await rigOf(model.man);
export const parentOf = BONES.map((n) => {
  let b = base.bones.find((x: any) => x.name === `Bip01_${n}`)!.parent;
  while (b && !at.has(b.name)) b = b.parent;
  return b ? at.get(b.name)! : -1;
});
export const restQ = BONES.map((n) => parts(base.world.get(`Bip01_${n}`)!).q);
export const restP = {} as Record<Family, V3[]>;
for (const f of Object.keys(model) as Family[]) {
  const r = f === "man" ? base : await rigOf(model[f]),
    w = BONES.map((n) => parts(r.world.get(`Bip01_${n}`)!)),
    P: V3[] = [];
  BONES.forEach((_, i) => {
    const a = parentOf[i]!;
    P.push(
      a < 0
        ? w[i]!.p.clone().multiplyScalar(0.01)
        : w[i]!.p.clone()
            .sub(w[a]!.p)
            .multiplyScalar(0.01)
            .applyQuaternion(w[a]!.q.clone().invert())
            .applyQuaternion(restQ[a]!)
            .add(P[a]!),
    );
  });
  restP[f] = P;
}
/** Each bone's place in its parent's frame. */
export const offset = {} as Record<Family, V3[]>;
for (const f of Object.keys(model) as Family[])
  offset[f] = restP[f].map((p, i) =>
    parentOf[i]! < 0
      ? p.clone()
      : p.clone().sub(restP[f][parentOf[i]!]!).applyQuaternion(restQ[parentOf[i]!]!.clone().invert()),
  );

/** An uncompressed TGA as RGB(A) bytes, top row first. */
export const tga = async (name: string) => {
  const b = new Uint8Array(await Bun.file(`${RAW}/${name}.tga`).arrayBuffer()),
    w = b[12]! | (b[13]! << 8),
    h = b[14]! | (b[15]! << 8),
    c = b[16]! / 8,
    o = 18 + b[0]!,
    up = !(b[17]! & 32),
    d = Buffer.alloc(w * h * c);
  if (b[2] !== 2) throw new Error(`${name}.tga is compressed`);
  for (let y = 0; y < h; y++) {
    const s = o + (up ? h - 1 - y : y) * w * c;
    for (let x = 0; x < w; x++) {
      const i = s + x * c,
        j = (y * w + x) * c;
      d[j] = b[i + 2]!;
      d[j + 1] = b[i + 1]!;
      d[j + 2] = b[i]!;
      if (c === 4) d[j + 3] = b[i + 3]!;
    }
  }
  return { data: d, w, h, c };
};
