/**
 * Builds assets/footballer/footballer.bin: one body, several heads, one skeleton
 * and every movement, from the files fetch-players.ts downloads.
 *   bun scripts/assets/build-footballer.ts
 *
 * Layout: uint32 length of the JSON header, header, then the raw arrays the
 * header points at. Metres, y up, facing +z.
 */
const quiet = () => {};
const g = globalThis as any;
g.self = g;
g.document = {
  createElementNS: () => ({ addEventListener: quiet, removeEventListener: quiet, style: {}, set src(_: string) {} }),
};
const proto = "../../prototype/node_modules/three/";
const THREE = (await import(proto + "build/three.module.js")) as typeof import("three");
const { FBXLoader } = (await import(proto + "examples/jsm/loaders/FBXLoader.js")) as any;
const { BVHLoader } = (await import(proto + "examples/jsm/loaders/BVHLoader.js")) as any;
import { join } from "node:path";
import { HEADS } from "./heads.ts";

const RAW = join(import.meta.dir, "../../data/raw/players3d"),
  OUT = join(import.meta.dir, "../../assets/footballer");
const fbx = async (n: string) => new FBXLoader().parse(await Bun.file(`${RAW}/rocketbox/${n}.fbx`).arrayBuffer(), "");
type V3 = import("three").Vector3;
type Q4 = import("three").Quaternion;
type M4 = import("three").Matrix4;
const KEEP = [
  "Bip01",
  "Bip01_Pelvis",
  "Bip01_Spine",
  "Bip01_Spine1",
  "Bip01_Spine2",
  "Bip01_Neck",
  "Bip01_Head",
  ...["L", "R"].flatMap((s) => ["Clavicle", "UpperArm", "Forearm", "Hand"].map((b) => `Bip01_${s}_${b}`)),
  ...["L", "R"].flatMap((s) => ["Thigh", "Calf", "Foot", "Toe0"].map((b) => `Bip01_${s}_${b}`)),
];
const N = KEEP.length,
  at = new Map(KEEP.map((n, i) => [n, i])),
  turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
// In these files the bones already stand upright; only the skin lies on its back.

/* ---------- skeleton at rest ---------- */
type Rig = { bones: any[]; world: Map<string, M4>; mesh: any };
const rigOf = async (name: string): Promise<Rig> => {
  let mesh: any;
  (await fbx(name)).traverse((o: any) => {
    if (o.isSkinnedMesh) mesh = o;
  });
  const bones = mesh.skeleton.bones,
    world = new Map<string, M4>(
      bones.map((b: any, i: number) => [b.name, mesh.skeleton.boneInverses[i].clone().invert()]),
    );
  // The root bone carries no skin, so its place follows from its child's.
  const hips = bones.find((b: any) => b.name === "Bip01_Pelvis");
  hips.updateMatrix();
  world.set("Bip01", world.get("Bip01_Pelvis")!.clone().multiply(hips.matrix.clone().invert()));
  return { mesh, bones, world };
};
const base = await rigOf("Sports_Male_02"),
  parts = (m: M4) => {
    const p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s = new THREE.Vector3();
    m.decompose(p, q, s);
    return { p, q };
  };
const parentOf = KEEP.map((n) => {
  let b = n === "Bip01" ? null : base.bones.find((x) => x.name === n)!.parent;
  while (b && !at.has(b.name)) b = b.parent;
  return b ? at.get(b.name)! : -1;
});
const rest = KEEP.map((n) => {
  const { p, q } = parts(base.world.get(n)!);
  return { p: p.multiplyScalar(0.01), q };
});
const local = rest.map((r, i) => {
  const a = parentOf[i]!;
  if (a < 0) return { p: r.p.clone(), q: r.q.clone() };
  const inv = rest[a]!.q.clone().invert();
  return { p: r.p.clone().sub(rest[a]!.p).applyQuaternion(inv), q: inv.clone().multiply(r.q) };
});

/* ---------- movement: read every clip as rotations of the kept bones ---------- */
type Pose = { q: Q4[]; root: V3 };
const readClip = async (name: string) => {
  const f = await fbx(name),
    c = f.animations[0],
    n = Math.round(c.duration * 30),
    tr = new Map<string, any>(c.tracks.map((t: any) => [t.name, t]));
  const quat = (b: string, i: number) => {
    const t = tr.get(`${b}.quaternion`);
    if (!t) return f.getObjectByName(b).quaternion.clone();
    const k = Math.min(i, t.times.length - 1);
    return new THREE.Quaternion().fromArray(t.values, k * 4);
  };
  const poses: Pose[] = [];
  for (let i = 0; i <= n; i++) {
    const q = KEEP.map((b) => quat(b, i));
    const t = tr.get("Bip01.position");
    poses.push({
      q,
      root: new THREE.Vector3().fromArray(t.values, Math.min(i, t.times.length - 1) * 3).multiplyScalar(0.01),
    });
  } // clips are already y up
  return { poses, seconds: c.duration as number, raw: f, quat };
};
/** Where every bone is, for one pose. */
const solve = (p: Pose) => {
  const w: { p: V3; q: Q4 }[] = [];
  for (let i = 0; i < N; i++) {
    const a = parentOf[i]!,
      l = i ? local[i]!.p : p.root;
    w.push(
      a < 0
        ? { p: l.clone(), q: p.q[i]!.clone() }
        : { p: l.clone().applyQuaternion(w[a]!.q).add(w[a]!.p), q: w[a]!.q.clone().multiply(p.q[i]!) },
    );
  }
  return w;
};
const between = (a: Pose, b: Pose, u: number): Pose => ({
  q: a.q.map((x, i) => x.clone().slerp(b.q[i]!, u)),
  root: a.root.clone().lerp(b.root, u),
});
const sample = (p: Pose[], f: number) => {
  const i = Math.min(p.length - 2, Math.max(0, Math.floor(f)));
  return between(p[i]!, p[i + 1]!, Math.min(1, Math.max(0, f - i)));
};

const clips: {
  name: string;
  frames: number;
  seconds: number;
  loop: boolean;
  stride: number;
  hit: number;
  q: Int16Array;
  root: Float32Array;
  ground: Uint8Array;
}[] = [];
const J = (n: string) => at.get(`Bip01_${n}`)!;
const store = (name: string, poses: Pose[], seconds: number, loop: boolean, stride = 0, hit = 0) => {
  const q = new Int16Array(poses.length * N * 4),
    root = new Float32Array(poses.length * 3),
    ground = new Uint8Array(poses.length * 2);
  // Neighbouring frames keep the same sign so blending never takes the long way round.
  poses.forEach((p, i) =>
    p.q.forEach((x, b) => {
      const o = (i * N + b) * 4,
        v = x.clone().normalize();
      const ref = i ? [0, 1, 2, 3].reduce((s, k) => s + q[o - N * 4 + k]! * v.toArray()[k]!, 0) : v.dot(local[b]!.q);
      if (ref < 0) v.set(-v.x, -v.y, -v.z, -v.w);
      v.toArray().forEach((y, k) => {
        q[o + k] = Math.round(y * 32767);
      });
    }),
  );
  const pace = stride / seconds,
    dt = seconds / (loop ? poses.length : poses.length - 1),
    w = poses.map(solve);
  (["L", "R"] as const).forEach((s, k) => {
    const toe = w.map((x) => x[J(`${s}_Toe0`)]!.p),
      foot = w.map((x) => x[J(`${s}_Foot`)]!.p),
      low = Math.min(...toe.map((t, i) => Math.min(t.y, foot[i]!.y - 0.06)));
    poses.forEach((_, i) => {
      const n = loop ? (i + 1) % poses.length : Math.min(poses.length - 1, i + 1),
        m = loop ? (i - 1 + poses.length) % poses.length : Math.max(0, i - 1);
      const v = (toe[n]!.z - toe[m]!.z) / (2 * dt) + pace,
        h = Math.min(toe[i]!.y, foot[i]!.y - 0.06) - low;
      ground[i * 2 + k] = Math.round(
        255 * Math.max(0, 1 - h / 0.055) * Math.max(0, 1 - Math.abs(v) / Math.max(1.2, pace * 0.75)),
      );
    });
  });
  poses.forEach((p, i) =>
    p.root.toArray().forEach((x, k) => {
      root[i * 3 + k] = x;
    }),
  );
  clips.push({ name, frames: poses.length, seconds, loop, stride, hit, q, root, ground });
};

// Running and walking: one stride, 48 poses, starting where the left boot is furthest forward.
for (const [name, file] of [
  ["walk", "m_walk_neutral_01"],
  ["brisk", "m_walk_fast_01"],
  ["jog", "m_run_slow_01"],
  ["run", "m_run_neutral_01"],
  ["sprint", "m_run_fast_01"],
] as const) {
  const c = await readClip(file),
    n = c.poses.length - 1,
    a = c.poses[0]!.root,
    b = c.poses[n]!.root,
    go = b.clone().sub(a).setY(0),
    stride = go.length(),
    face = Math.atan2(go.x, go.z),
    fix = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -face);
  const still = c.poses.map((p, i) => {
    const r = p.root
      .clone()
      .sub(a.clone().addScaledVector(go, i / n))
      .setY(0)
      .applyQuaternion(fix);
    return { q: p.q.map((x, k) => (k ? x : fix.clone().multiply(x))), root: r.setY(p.root.y) };
  });
  const gap = still.slice(0, n).map((p) => {
      const w = solve(p);
      return w[J("L_Foot")]!.p.z - w[J("R_Foot")]!.p.z;
    }),
    first = gap.indexOf(Math.max(...gap)),
    loop = [...still.slice(0, n), still[0]!];
  store(
    name,
    Array.from({ length: 48 }, (_, i) => sample(loop, (first + (i / 48) * n) % n)),
    c.seconds,
    true,
    stride,
  );
  console.log(
    name.padEnd(7),
    "speed",
    (stride / c.seconds).toFixed(2),
    "m/s, stride",
    stride.toFixed(2),
    "m, turned",
    ((face * 180) / Math.PI).toFixed(0),
    "degrees",
  );
}
const centred = (poses: Pose[]) => {
  const x = poses.reduce((s, p) => s + p.root.x, 0) / poses.length,
    z = poses.reduce((s, p) => s + p.root.z, 0) / poses.length;
  return poses.map((p) => ({ q: p.q, root: p.root.clone().sub(new THREE.Vector3(x, 0, z)) }));
};
/** Ends meet: the last half second melts into the first. */
const seamless = (p: Pose[], n = 15) =>
  p.slice(0, p.length - n).map((x, i) => (i < n ? between(p[p.length - n + i]!, x, i / n) : x));
for (const [name, file] of [
  ["stand", "m_idle_neutral_01"],
  ["breathe", "m_idle_breathe_01"],
  ["cheerA", "m_cheer_01"],
  ["cheerB", "m_cheer_02"],
  ["cheerC", "m_cheer_03"],
  ["cheerD", "m_cheer_04"],
] as const) {
  const c = await readClip(file),
    p = seamless(centred(c.poses))
      .slice(0, 240)
      .filter((_, i) => i % 2 === 0);
  store(name, p, p.length / 15, true);
}

/* Kicks: Carnegie Mellon recordings, carried over bone by bone. In this skeleton
   the thighs hang from the lowest spine bone, so that bone follows the hips. */
const MAP: Record<string, string> = {
  Bip01_Pelvis: "Hips",
  Bip01_Spine: "Hips",
  Bip01_Spine1: "LowerBack",
  Bip01_Spine2: "Spine1",
  Bip01_Neck: "Neck1",
  Bip01_Head: "Head",
};
for (const [a, b] of [
  ["L", "Left"],
  ["R", "Right"],
] as const)
  for (const [x, y] of [
    ["Clavicle", "Shoulder"],
    ["UpperArm", "Arm"],
    ["Forearm", "ForeArm"],
    ["Hand", "Hand"],
    ["Thigh", "UpLeg"],
    ["Calf", "Leg"],
    ["Foot", "Foot"],
    ["Toe0", "ToeBase"],
  ] as const)
    MAP[`Bip01_${a}_${x}`] = b + y;
for (const [name, file, contact, before, after] of [
  ["pass", "10_03", 1.14, 0.62, 0.72],
  ["shot", "10_05", 2.53, 0.62, 0.72],
  ["throw", "143_22", 7.23, 0.95, 0.75],
] as const) {
  const r = new BVHLoader().parse(await Bun.file(`${RAW}/cmu/${file}.bvh`).text()),
    root = r.skeleton.bones[0],
    by = new Map<string, any>(r.skeleton.bones.map((b: any) => [b.name, b])),
    dirS = (b: string) => {
      const c = by.get(b).children.find((x: any) => x.position.length() > 0.3);
      return c.position.clone().normalize() as V3;
    };
  const align = KEEP.map((n, i) => {
    const src = MAP[n];
    if (!src || !/UpperArm|Forearm|Hand|Thigh|Calf/.test(n)) return new THREE.Quaternion();
    const use = /Hand/.test(n) ? n.replace("Hand", "Forearm") : n,
      k = at.get(use)!,
      kid = KEEP.findIndex((_, j) => parentOf[j] === k);
    return new THREE.Quaternion().setFromUnitVectors(rest[kid]!.p.clone().sub(rest[k]!.p).normalize(), dirS(MAP[use]!));
  });
  const mix = new THREE.AnimationMixer(root);
  mix.clipAction(r.clip).play();
  const leg =
      rest[J("L_Thigh")]!.p.y /
      (by.get("LeftUpLeg").position.length() * 0 +
        Math.abs(by.get("LeftLeg").position.y) +
        Math.abs(by.get("LeftFoot").position.y) +
        1.4),
    q = new THREE.Quaternion(),
    poses: Pose[] = [],
    from = contact - before,
    to = contact + after,
    n = Math.round((to - from) * 60);
  // The way the body travels through the kick becomes straight ahead.
  const thrown = name === "throw",
    place = (t: number, b: any = root) => {
      mix.setTime(t);
      root.updateMatrixWorld(true);
      return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
    },
    lead = thrown ? by.get("LeftHand") : root,
    p0 = place(contact - (thrown ? 0.1 : 0.45), lead),
    p1 = place(contact + (thrown ? 0.06 : 0.1), lead),
    yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(p1.x - p0.x, p1.z - p0.z));
  for (let i = 0; i <= n; i++) {
    const c = place(from + i / 60),
      world: Q4[] = [];
    KEEP.forEach((b, k) => {
      const src = MAP[b];
      if (!src) {
        world.push(yaw.clone().multiply(new THREE.Quaternion()).multiply(rest[k]!.q));
        return;
      }
      by.get(src).getWorldQuaternion(q);
      world.push(yaw.clone().multiply(q).multiply(align[k]!).multiply(rest[k]!.q));
    });
    poses.push({
      q: world.map((x, k) => (parentOf[k]! < 0 ? x.clone() : world[parentOf[k]!]!.clone().invert().multiply(x))),
      root: new THREE.Vector3(0, c.y * leg, 0),
    });
  }
  // Keep the lower boot on the grass: the recording's floor is not ours.
  for (const p of poses) {
    const w = solve(p),
      low = Math.min(w[J("L_Toe0")]!.p.y, w[J("R_Toe0")]!.p.y, w[J("L_Foot")]!.p.y - 0.06, w[J("R_Foot")]!.p.y - 0.06);
    p.root.y -= low - rest[J("L_Toe0")]!.p.y;
  }
  store(thrown ? `${name}L` : name, poses, n / 60, false, 0, contact - from); // the throw was recorded left-handed
  // Left-footed players get the same kick seen in a mirror.
  const twin = KEEP.map((b) => at.get(b.replace(/_(L|R)_/, (_, x) => (x === "L" ? "_R_" : "_L_")))!),
    flip = (x: Q4) => new THREE.Quaternion(x.x, -x.y, -x.z, x.w);
  store(
    thrown ? name : `${name}L`,
    poses.map((p) => {
      const w = solve(p),
        m = KEEP.map((_, k) =>
          flip(w[twin[k]!]!.q.clone().multiply(rest[twin[k]!]!.q.clone().invert())).multiply(rest[k]!.q),
        );
      return {
        q: m.map((x, k) => (parentOf[k]! < 0 ? x.clone() : m[parentOf[k]!]!.clone().invert().multiply(x))),
        root: p.root.clone(),
      };
    }),
    n / 60,
    false,
    0,
    contact - from,
  );
  const w = poses.map(solve),
    sp = w.map((x, i) => (i ? x[J("R_Toe0")]!.p.distanceTo(w[i - 1]![J("R_Toe0")]!.p) * 60 : 0));
  console.log(
    name.padEnd(7),
    "boot speed",
    Math.max(...sp).toFixed(1),
    "m/s at",
    (sp.indexOf(Math.max(...sp)) / 60).toFixed(2),
    "s, contact stored",
    (contact - from).toFixed(2),
  );
}

/* Getting up off the grass, from lying on the front and on the back. The last frame stands at the origin facing +z. */
for (const [name, file, from, to, pace] of [
  ["riseFront", "77_16", 1.25, 4.05, 1.1],
  ["riseBack", "77_18", 0.7, 4.9, 1.5],
] as const) {
  const r = new BVHLoader().parse(await Bun.file(`${RAW}/cmu/${file}.bvh`).text()),
    root = r.skeleton.bones[0],
    by = new Map<string, any>(r.skeleton.bones.map((b: any) => [b.name, b])),
    dirS = (b: string) => {
      const c = by.get(b).children.find((x: any) => x.position.length() > 0.3);
      return c.position.clone().normalize() as V3;
    };
  const align = KEEP.map((n, i) => {
    const src = MAP[n];
    if (!src || !/UpperArm|Forearm|Hand|Thigh|Calf/.test(n)) return new THREE.Quaternion();
    const use = /Hand/.test(n) ? n.replace("Hand", "Forearm") : n,
      k = at.get(use)!,
      kid = KEEP.findIndex((_, j) => parentOf[j] === k);
    return new THREE.Quaternion().setFromUnitVectors(rest[kid]!.p.clone().sub(rest[k]!.p).normalize(), dirS(MAP[use]!));
  });
  const mix = new THREE.AnimationMixer(root);
  mix.clipAction(r.clip).play();
  const wp = (b: string) => new THREE.Vector3().setFromMatrixPosition(by.get(b).matrixWorld),
    show = (t: number) => {
      mix.setTime(t);
      root.updateMatrixWorld(true);
    };
  const size =
    rest[J("L_Thigh")]!.p.distanceTo(rest[J("L_Foot")]!.p) /
    (by.get("LeftLeg").position.length() + by.get("LeftFoot").position.length());
  show(to);
  const end = wp("Hips"),
    side = wp("LeftArm").sub(wp("RightArm")),
    yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(-side.z, side.x)),
    q = new THREE.Quaternion(),
    poses: Pose[] = [],
    n = Math.round((to - from) * 30);
  for (let i = 0; i <= n; i++) {
    show(from + i / 30);
    const world = KEEP.map((b, k) => {
      const src = MAP[b];
      if (!src) return yaw.clone().multiply(rest[k]!.q);
      by.get(src).getWorldQuaternion(q);
      return yaw.clone().multiply(q).multiply(align[k]!).multiply(rest[k]!.q);
    });
    poses.push({
      q: world.map((x, k) => (parentOf[k]! < 0 ? x.clone() : world[parentOf[k]!]!.clone().invert().multiply(x))),
      root: wp("Hips").sub(end).multiplyScalar(size).applyQuaternion(yaw).setY(0),
    });
  }
  // Whatever part of the body is lowest rests on the grass, allowing for its thickness.
  const thick = KEEP.map((b) =>
      /Pelvis|Spine/.test(b)
        ? 0.1
        : /Head/.test(b)
          ? 0.09
          : /Clavicle|UpperArm/.test(b)
            ? 0.07
            : /Thigh/.test(b)
              ? 0.09
              : /Calf/.test(b)
                ? 0.055
                : /Forearm/.test(b)
                  ? 0.045
                  : /Hand/.test(b)
                    ? 0.03
                    : /Foot/.test(b)
                      ? 0.07
                      : /Toe/.test(b)
                        ? 0.018
                        : 0,
    ),
    lift = poses.map((p) => Math.min(...solve(p).map((w, k) => (k ? w.p.y - thick[k]! : 9)))),
    soft = lift.map((_, i) => {
      let s = 0,
        m = 0;
      for (let d = -3; d <= 3; d++) {
        const v = lift[i + d];
        if (v !== undefined) {
          s += v;
          m++;
        }
      }
      return s / m;
    });
  poses.forEach((p, i) => {
    p.root.y -= soft[i]!;
  });
  store(name, poses, n / 30 / pace, false);
  const a = solve(poses[0]!),
    z = solve(poses.at(-1)!);
  console.log(
    name.padEnd(9),
    "from hips",
    a[J("Pelvis")]!.p.y.toFixed(2),
    "head",
    a[J("Head")]!.p.toArray()
      .map((x) => x.toFixed(2))
      .join(),
    "to hips",
    z[J("Pelvis")]!.p.y.toFixed(2),
    "head",
    z[J("Head")]!.p.toArray()
      .map((x) => x.toFixed(2))
      .join(),
    "seconds",
    (n / 30 / pace).toFixed(1),
  );
}

/* Falling forward, falling on the back, a backward somersault and a high jump. Only the joints are kept: where the
   body goes is worked out by gravity and friction when it is played (fall.ts). Falls lie with the head towards +z. */
for (const [name, file, from, to, lead] of [
  ["fallFront", "90_16", 3.42, 4.62, "head"],
  ["fallBack", "90_18", 0.66, 1.86, "head"],
  ["flip", "87_03", 0.98, 1.46, "face"],
  ["jump", "16_03", 1.16, 2.36, "face"],
] as const) {
  const r = new BVHLoader().parse(await Bun.file(`${RAW}/cmu/${file}.bvh`).text()),
    root = r.skeleton.bones[0],
    by = new Map<string, any>(r.skeleton.bones.map((b: any) => [b.name, b])),
    dirS = (b: string) => {
      const c = by.get(b).children.find((x: any) => x.position.length() > 0.3);
      return c.position.clone().normalize() as V3;
    };
  const align = KEEP.map((n, i) => {
    const src = MAP[n];
    if (!src || !/UpperArm|Forearm|Hand|Thigh|Calf/.test(n)) return new THREE.Quaternion();
    const use = /Hand/.test(n) ? n.replace("Hand", "Forearm") : n,
      k = at.get(use)!,
      kid = KEEP.findIndex((_, j) => parentOf[j] === k);
    return new THREE.Quaternion().setFromUnitVectors(rest[kid]!.p.clone().sub(rest[k]!.p).normalize(), dirS(MAP[use]!));
  });
  const mix = new THREE.AnimationMixer(root);
  mix.clipAction(r.clip).play();
  const wp = (b: string) => new THREE.Vector3().setFromMatrixPosition(by.get(b).matrixWorld),
    show = (t: number) => {
      mix.setTime(t);
      root.updateMatrixWorld(true);
    };
  show(lead === "head" ? to : from);
  const side = wp("LeftArm").sub(wp("RightArm")),
    up = wp("Neck1").sub(wp("Hips")),
    yaw = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      lead === "head" ? -Math.atan2(up.x, up.z) : -Math.atan2(-side.z, side.x),
    ),
    q = new THREE.Quaternion(),
    poses: Pose[] = [],
    n = Math.round((to - from) * 60);
  for (let i = 0; i <= n; i++) {
    show(from + i / 60);
    const world = KEEP.map((b, k) => {
      const src = MAP[b];
      if (!src) return yaw.clone().multiply(rest[k]!.q);
      by.get(src).getWorldQuaternion(q);
      return yaw.clone().multiply(q).multiply(align[k]!).multiply(rest[k]!.q);
    });
    poses.push({
      q: world.map((x, k) => (parentOf[k]! < 0 ? x.clone() : world[parentOf[k]!]!.clone().invert().multiply(x))),
      root: new THREE.Vector3(),
    });
  }
  store(name, poses, n / 60, false);
  const w = solve(poses.at(-1)!);
  console.log(
    name.padEnd(9),
    "frames",
    poses.length,
    "head from hips",
    w[J("Head")]!.p.clone()
      .sub(w[J("Pelvis")]!.p)
      .toArray()
      .map((x) => x.toFixed(2))
      .join(),
  );
}

/* ---------- geometry ---------- */
/** How far a bone of the face carries the skin with it: eyelids (upper positive, lower negative), jaw, eyeball, brows (corners of the mouth negative). */
const faceOf = (n: string): number[] =>
  /BlinkTop/.test(n)
    ? [1, 0, 0, 0]
    : /BlinkBottom/.test(n)
      ? [-1, 0, 0, 0]
      : /LEye$|REye$/.test(n)
        ? [0, 0, 1, 0]
        : /MJaw|BottomLip|MouthBottom|Tongue/.test(n)
          ? [0, 1, 0, 0]
          : /MouthCorner/.test(n)
            ? [0, 0.5, 0, -1]
            : /Masseter/.test(n)
              ? [0, 0.3, 0, 0]
              : /Cheek|Caninus/.test(n)
                ? [0, 0, 0, -0.45]
                : /InnerEyebrow|MiddleEyebrow/.test(n)
                  ? [0, 0, 0, 1]
                  : /OuterEyebrow/.test(n)
                    ? [0, 0, 0, 0.6]
                    : [0, 0, 0, 0];
/** Which of the ten cloth points (cloth.ts) pull on this piece of kit, and how much: two numbers and two weights. */
const clothOf = (x: number, y: number, z: number, u: number, v: number): number[] => {
  const S = 498,
    U = u * S,
    V = (1 - v) * S,
    box = (x0: number, y0: number, x1: number, y1: number) =>
      ((U >= x0 && U < x1) || (U >= S - x1 && U < S - x0)) && V >= y0 && V < y1,
    boots = box(100, 340, 196, 498) && !(U > 163 && U < 335 && V < 418),
    run = (t: number, p: number) => Math.min(1, Math.max(0, t)) ** p;
  if (((U >= 163 && U <= 335 && V >= 38) || box(130, 148, 210, 316)) && !boots && y > 0.9) {
    if (Math.abs(x) >= 0.2) return [x > 0 ? 4 : 5, 0, run((Math.abs(x) - 0.2) / 0.185, 1.4), 0];
    const s = run((1.36 - y) / 0.41, 1.5),
      f = (z - 0.02) / 0.135,
      l = x / 0.17,
      m = Math.hypot(f, l) || 1;
    return [f > 0 ? 0 : 1, l > 0 ? 2 : 3, s * (f / m) ** 2, s * (l / m) ** 2];
  }
  if (((box(0, 0, 142, 153) && V <= 103.5) || box(142, 0, 176, 152)) && y < 1 && Math.abs(x) < 0.3) {
    const s = run((0.96 - y) / 0.38, 1.4),
      f = Math.min(1, Math.max(0, (z - 0.02) / 0.2 + 0.5)),
      a = x > 0 ? 6 : 8;
    return [a, a + 1, s * f, s * (1 - f)];
  }
  return [0, 0, 0, 0];
};
const relaxed = await readClip("m_idle_neutral_01");
const meshOf = (r: Rig, want: (material: string) => boolean, hands: boolean) => {
  const G = r.mesh.geometry,
    pos = G.attributes.position,
    nor = G.attributes.normal,
    uv = G.attributes.uv,
    si = G.attributes.skinIndex,
    sw = G.attributes.skinWeight,
    mats = [].concat(r.mesh.material) as any[];
  // Every source bone: which kept bone it follows, and how its skin moves to our rest pose.
  const move = r.bones.map((b: any) => {
    let k = b;
    while (k && !at.has(k.name)) k = k.parent;
    const kept = k ? at.get(k.name)! : 0,
      src = r.world.get(b.name)!,
      mine = base.world.get(KEEP[kept]!) ?? src,
      keptSrc = r.world.get(KEEP[kept]!) ?? src;
    let m = mine.clone().multiply(keptSrc.clone().invert());
    if (hands && /Finger/.test(b.name)) {
      // fingers half closed, as a running hand is
      const chain: any[] = [];
      for (let x = b; x && x.name !== KEEP[kept]; x = x.parent) chain.unshift(x);
      const w = mine.clone();
      for (const x of chain) {
        const idle = relaxed.quat(x.name, 40),
          l = parts(r.world.get(x.parent.name)!.clone().invert().multiply(r.world.get(x.name)!));
        w.multiply(new THREE.Matrix4().compose(l.p, idle, new THREE.Vector3(1, 1, 1)));
      }
      m = w.multiply(src.clone().invert());
    }
    return { kept, m };
  });
  const out = {
      p: [] as number[],
      n: [] as number[],
      uv: [] as number[],
      j: [] as number[],
      w: [] as number[],
      ix: [] as number[],
      ex: [] as number[],
    },
    seen = new Map<string, number>(),
    v = new THREE.Vector3(),
    a = new THREE.Vector3(),
    nn = new THREE.Vector3();
  for (const gr of G.groups) {
    if (!want(mats[gr.materialIndex].name)) continue;
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      const p = new THREE.Vector3(),
        n = new THREE.Vector3(),
        sum = new Map<number, number>(),
        act = [0, 0, 0, 0];
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (!w) continue;
        const b = move[si.getComponent(i, k)]!;
        v.fromBufferAttribute(pos, i).applyQuaternion(turn).applyMatrix4(b.m);
        p.addScaledVector(v, w);
        nn.fromBufferAttribute(nor, i).applyQuaternion(turn).transformDirection(b.m);
        n.addScaledVector(nn, w);
        sum.set(b.kept, (sum.get(b.kept) ?? 0) + w);
        if (!hands)
          faceOf(r.bones[si.getComponent(i, k)].name).forEach((f, c) => {
            act[c]! += f * w;
          });
      }
      p.multiplyScalar(0.01);
      a.copy(n).normalize();
      const ws = [...sum].sort((x, y) => y[1] - x[1]).slice(0, 4),
        tot = ws.reduce((s, x) => s + x[1], 0),
        key =
          [p.x, p.y, p.z].map((x) => x.toFixed(4)).join() +
          [a.x, a.y, a.z].map((x) => x.toFixed(2)).join() +
          uv.getX(i).toFixed(4) +
          uv.getY(i).toFixed(4);
      let id = seen.get(key);
      if (id === undefined) {
        id = seen.size;
        seen.set(key, id);
        out.p.push(p.x, p.y, p.z);
        out.n.push(a.x, a.y, a.z);
        out.uv.push(uv.getX(i), uv.getY(i));
        out.ex.push(...(hands ? clothOf(p.x, p.y, p.z, uv.getX(i), uv.getY(i)) : act));
        for (let k = 0; k < 4; k++) {
          out.j.push(ws[k]?.[0] ?? 0);
          out.w.push((ws[k]?.[1] ?? 0) / tot);
        }
      }
      out.ix.push(id);
    }
  }
  // tangents, for wrinkles that do not break along triangle edges
  const V = seen.size,
    T = new Float32Array(V * 3),
    B = new Float32Array(V * 3),
    P = (i: number) => new THREE.Vector3().fromArray(out.p, i * 3);
  for (let i = 0; i < out.ix.length; i += 3) {
    const [x, y, z] = [out.ix[i]!, out.ix[i + 1]!, out.ix[i + 2]!],
      e1 = P(y).sub(P(x)),
      e2 = P(z).sub(P(x)),
      U = (k: number) => [out.uv[k * 2]!, out.uv[k * 2 + 1]!] as const,
      [u0, v0] = U(x),
      [u1, v1] = U(y),
      [u2, v2] = U(z),
      d = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
    if (Math.abs(d) < 1e-12) continue;
    const t = e1
        .clone()
        .multiplyScalar(v2 - v0)
        .addScaledVector(e2, -(v1 - v0))
        .divideScalar(d),
      b = e2
        .clone()
        .multiplyScalar(u1 - u0)
        .addScaledVector(e1, -(u2 - u0))
        .divideScalar(d);
    for (const k of [x, y, z]) {
      T[k * 3]! += t.x;
      T[k * 3 + 1]! += t.y;
      T[k * 3 + 2]! += t.z;
      B[k * 3]! += b.x;
      B[k * 3 + 1]! += b.y;
      B[k * 3 + 2]! += b.z;
    }
  }
  const tan: number[] = [];
  for (let i = 0; i < V; i++) {
    const n = new THREE.Vector3().fromArray(out.n, i * 3),
      t = new THREE.Vector3().fromArray(T, i * 3);
    t.addScaledVector(n, -n.dot(t));
    if (t.lengthSq() < 1e-12) t.set(1, 0, 0).addScaledVector(n, -n.x);
    t.normalize();
    tan.push(
      t.x,
      t.y,
      t.z,
      new THREE.Vector3().crossVectors(n, t).dot(new THREE.Vector3().fromArray(B, i * 3)) < 0 ? -1 : 1,
    );
  }
  return { ...out, t: tan, verts: V };
};
/** Heads end just above the collar. The neck goes on down inside the shirt, so nothing shows through between them. */
const tuck = (m: ReturnType<typeof meshOf>) => {
  const key = (i: number) => [0, 1, 2].map((c) => m.p[i * 3 + c]!.toFixed(3)).join(),
    seen = new Map<string, [number, number, number]>();
  for (let t = 0; t < m.ix.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = m.ix[t + k]!,
        b = m.ix[t + ((k + 1) % 3)]!,
        x = key(a),
        y = key(b),
        s = x < y ? x + y : y + x,
        e = seen.get(s);
      if (e) e[2]++;
      else seen.set(s, [a, b, 1]);
    }
  const low = new Map<number, number>(),
    drop = (i: number) => {
      let j = low.get(i);
      if (j === undefined) {
        j = m.verts++;
        low.set(i, j);
        m.p.push(m.p[i * 3]! * 0.9, m.p[i * 3 + 1]! - 0.045, (m.p[i * 3 + 2]! + 0.03) * 0.9 - 0.03);
        m.n.push(...m.n.slice(i * 3, i * 3 + 3));
        m.t.push(...m.t.slice(i * 4, i * 4 + 4));
        m.uv.push(...m.uv.slice(i * 2, i * 2 + 2));
        m.j.push(...m.j.slice(i * 4, i * 4 + 4));
        m.w.push(...m.w.slice(i * 4, i * 4 + 4));
        m.ex.push(0, 0, 0, 0);
      }
      return j;
    };
  for (const [a, b, n] of seen.values()) {
    if (n !== 1 || m.p[a * 3 + 1]! > 1.58 || m.p[b * 3 + 1]! > 1.58) continue;
    const c = drop(a),
      d = drop(b);
    m.ix.push(b, a, c, b, c, d);
  }
  return m;
};
const meshes: { name: string; m: ReturnType<typeof meshOf> }[] = [
  { name: "body", m: meshOf(base, (n) => /body/.test(n), true) },
];
for (const [name, file] of Object.entries(HEADS)) {
  const r = file === "Sports_Male_02" ? base : await rigOf(file),
    names = ([].concat(r.mesh.material) as any[]).map((m) => m.name),
    head = meshOf(r, (n) => /head/.test(n), false),
    hair = names.some((n) => /opacity/.test(n)) ? meshOf(r, (n) => /opacity/.test(n), false) : null;
  meshes.push({ name, m: tuck(head) });
  if (hair) meshes.push({ name: `${name}-hair`, m: hair });
  const ys = head.p.filter((_, i) => i % 3 === 1);
  console.log(
    name,
    names.join("|"),
    "head verts",
    head.verts,
    "tris",
    head.ix.length / 3,
    "from",
    Math.min(...ys).toFixed(3),
    "to",
    Math.max(...ys).toFixed(3),
    hair ? `hair tris ${hair.ix.length / 3}` : "",
  );
}

/* ---------- write ---------- */
const bufs: Uint8Array[] = [];
let size = 0;
const put = (a: ArrayBufferView) => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength),
    o = size;
  bufs.push(b);
  size += b.length;
  const pad = (4 - (size % 4)) % 4;
  if (pad) {
    bufs.push(new Uint8Array(pad));
    size += pad;
  }
  return [o, b.length];
};
const s8 = (v: number[]) => Int8Array.from(v, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127)),
  four = (v: number[]) => {
    const o: number[] = [];
    for (let i = 0; i < v.length; i += 3) o.push(v[i]!, v[i + 1]!, v[i + 2]!, 0);
    return o;
  };
const head = {
  bones: KEEP.map((n, i) => ({
    name: n.replace("Bip01_", ""),
    parent: parentOf[i],
    p: local[i]!.p.toArray().map((x) => +x.toFixed(6)),
    q: local[i]!.q.toArray().map((x) => +x.toFixed(6)),
    rp: rest[i]!.p.toArray(),
    rq: rest[i]!.q.toArray(),
  })),
  meshes: meshes.map(({ name, m }) => {
    const w = Uint8Array.from(m.w, (x) => Math.round(x * 255));
    for (let i = 0; i < w.length; i += 4) w[i]! += 255 - (w[i]! + w[i + 1]! + w[i + 2]! + w[i + 3]!);
    return {
      name,
      verts: m.verts,
      index: put(Uint16Array.from(m.ix)),
      position: put(Float32Array.from(m.p)),
      normal: put(s8(four(m.n))),
      tangent: put(s8(m.t)),
      uv: put(Float32Array.from(m.uv)),
      extra: put(Float32Array.from(m.ex)),
      joints: put(Uint8Array.from(m.j)),
      weights: put(w),
    };
  }),
  clips: clips.map((c) => ({
    name: c.name,
    frames: c.frames,
    seconds: c.seconds,
    loop: c.loop,
    stride: c.stride,
    hit: c.hit,
    q: put(c.q),
    root: put(c.root),
    ground: put(c.ground),
  })),
};
const text = new TextEncoder().encode(JSON.stringify(head)),
  pad = (4 - ((4 + text.length) % 4)) % 4;
await Bun.write(
  join(OUT, "footballer.bin"),
  new Blob([new Uint32Array([text.length + pad]), text, new Uint8Array(pad).fill(32), ...bufs]),
);
console.log(
  "body",
  meshes[0]!.m.verts,
  "verts",
  meshes[0]!.m.ix.length / 3,
  "tris; file",
  (Bun.file(join(OUT, "footballer.bin")).size / 1e6).toFixed(2),
  "MB",
);
