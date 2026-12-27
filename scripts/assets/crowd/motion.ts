/**
 * Everything a spectator does, as one table of poses.
 *
 * Recorded people sit, rise, clap and cheer. What nobody recorded in that chair (hands
 * on the head, elbows on the knees, jumping with both arms up) is posed here by
 * placing the hands and feet and working out the joints between.
 * Seat at the origin: the hips rest above it, a standing person is 0.42 m further forward.
 */
import { B, BONES, fbx, offset, parentOf, restP, restQ, THREE, type Q4, type V3 } from "./rocketbox.ts";

/** World turn of every bone, and where the hips are. Man's proportions. */
export type Pose = { q: Q4[]; root: V3 };
const N = BONES.length,
  V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z),
  O = offset.man;
export const LOOP = 81,
  TRACK = 41,
  NEUTRAL = 10;
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const joints = (p: Pose) => {
  const P: V3[] = [];
  for (let i = 0; i < N; i++) {
    const a = parentOf[i]!;
    P.push(a < 0 ? p.root.clone() : O[i]!.clone().applyQuaternion(p.q[a]!).add(P[a]!));
  }
  return P;
};
const copy = (p: Pose): Pose => ({ q: p.q.map((x) => x.clone()), root: p.root.clone() });
const between = (a: Pose, b: Pose, u: number): Pose => ({
  q: a.q.map((x, i) => x.clone().slerp(b.q[i]!, u)),
  root: a.root.clone().lerp(b.root, u),
});
const UPPER = BONES.map((b, i) => (/Thigh|Calf|Foot|Pelvis/.test(b) ? -1 : i)).filter((i) => i >= 0);
const mixOnly = (a: Pose, b: Pose, u: number, set: number[]) => {
  const r = copy(a);
  for (const i of set) r.q[i]!.slerp(b.q[i]!, u);
  return r;
};

const clip = async (name: string) => {
  const f = await fbx(name),
    c = f.animations[0],
    tr = new Map<string, any>(c.tracks.map((t: any) => [t.name, t]));
  const quat = (b: string, i: number) => {
    const t = tr.get(`${b}.quaternion`);
    return t
      ? new THREE.Quaternion().fromArray(t.values, Math.min(i, t.times.length - 1) * 4)
      : f.getObjectByName(b).quaternion.clone();
  };
  const spot = (b: string, i: number) => {
    const t = tr.get(`${b}.position`);
    return t
      ? new THREE.Vector3().fromArray(t.values, Math.min(i, t.times.length - 1) * 3)
      : f.getObjectByName(b).position.clone();
  };
  const n = Math.round(c.duration * 30),
    out: Pose[] = [];
  for (let i = 0; i <= n; i++) {
    const q0 = quat("Bip01", i),
      root = spot("Bip01_Pelvis", i).applyQuaternion(q0).add(spot("Bip01", i)).multiplyScalar(0.01),
      q: Q4[] = [];
    BONES.forEach((b, k) => {
      const a = parentOf[k]!;
      q.push((a < 0 ? q0.clone() : q[a]!.clone()).multiply(quat(`Bip01_${b}`, i)));
    });
    out.push({ q, root });
  }
  return out;
};
const sample = (p: Pose[], f: number) => {
  const i = Math.min(p.length - 2, Math.max(0, Math.floor(f)));
  return between(p[i]!, p[i + 1]!, Math.min(1, Math.max(0, f - i)));
};

/* ---------- posing by hand ---------- */
/** Turns the upper body about the hips: forward is positive, then to the left, then leaning to the left. The spine shares the bend. */
const bend = (p: Pose, x: number, y = 0, z = 0) => {
  const r = copy(p),
    share: Record<string, number> = { Spine: 0.35, Spine1: 0.65 };
  for (const i of UPPER) {
    const w = share[BONES[i]!] ?? 1;
    r.q[i]!.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x * w, y * w, z * w, "YXZ")));
  }
  return r;
};
const nod = (p: Pose, x: number, y = 0) => {
  const r = copy(p);
  r.q[B("Neck")]!.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x * 0.4, y * 0.4, 0, "YXZ")));
  r.q[B("Head")]!.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, 0, "YXZ")));
  return r;
};
/** Brings the end of a limb to a point, the middle joint pointing towards `pole`. */
const limb = (p: Pose, a: number, b: number, c: number, to: V3, pole: V3) => {
  const P = joints(p),
    A = P[a]!,
    l1 = O[b]!.length(),
    l2 = O[c]!.length(),
    d = to.clone().sub(A),
    far = Math.min(d.length(), (l1 + l2) * 0.995);
  d.normalize();
  const cos = Math.min(1, Math.max(-1, (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far))),
    side = pole.clone().addScaledVector(d, -pole.dot(d)).normalize(),
    mid = A.clone()
      .addScaledVector(d, l1 * cos)
      .addScaledVector(side, l1 * Math.sqrt(1 - cos * cos)),
    end = A.clone().addScaledVector(d, far);
  const aim = (i: number, now: V3, want: V3) =>
    p.q[i]!.premultiply(new THREE.Quaternion().setFromUnitVectors(now.normalize(), want.normalize()));
  aim(a, O[b]!.clone().applyQuaternion(p.q[a]!), mid.clone().sub(A));
  aim(b, O[c]!.clone().applyQuaternion(p.q[b]!), end.sub(mid));
  return p;
};
type Side = "L" | "R";
const S = (s: Side) => (s === "L" ? 1 : -1);
const hand = (p: Pose, s: Side, to: V3, pole: V3, palm?: V3) => {
  limb(p, B(`${s}_UpperArm`), B(`${s}_Forearm`), B(`${s}_Hand`), to, pole);
  const f = p.q[B(`${s}_Forearm`)]!,
    h = restQ[B(`${s}_Forearm`)]!.clone()
      .invert()
      .multiply(restQ[B(`${s}_Hand`)]!);
  p.q[B(`${s}_Hand`)] = f.clone().multiply(h);
  if (palm) {
    // the fingers point this way
    const i = B(`${s}_Hand`),
      now = restP.man[B(`${s}_Hand`)]!.clone()
        .sub(restP.man[B(`${s}_Forearm`)]!)
        .normalize()
        .applyQuaternion(restQ[i]!.clone().invert())
        .applyQuaternion(p.q[i]!);
    p.q[i]!.premultiply(
      new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(now, palm.clone().normalize()), 0.75),
    );
  }
  return p;
};
const foot = (p: Pose, s: Side, to: V3, pole: V3, point = 0) => {
  limb(p, B(`${s}_Thigh`), B(`${s}_Calf`), B(`${s}_Foot`), to, pole);
  p.q[B(`${s}_Foot`)] = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(point, S(s) * 0.18, 0, "YXZ"))
    .multiply(restQ[B(`${s}_Foot`)]!);
  return p;
};
/** A point given from the head: to the side, up and forward, turning with it. */
const byHead = (p: Pose, x: number, y: number, z: number) => {
  const h = B("Head"),
    turn = p.q[h]!.clone().multiply(restQ[h]!.clone().invert());
  return V(x, y, z).applyQuaternion(turn).add(joints(p)[h]!);
};
const byChest = (p: Pose, x: number, y: number, z: number) => {
  const h = B("Spine2"),
    turn = p.q[h]!.clone().multiply(restQ[h]!.clone().invert());
  return V(x, y, z).applyQuaternion(turn).add(joints(p)[h]!);
};

/* ---------- loops ---------- */
/** First and last frame alike: the end melts into the start. */
const seamless = (p: Pose[], n: number) =>
  p.slice(0, p.length - n).map((x, i) => (i < n ? between(p[p.length - n + i]!, x, ease(0, n, i)) : x));
const loop = (p: Pose[]) => Array.from({ length: LOOP }, (_, i) => sample([...p, p[0]!], (i / (LOOP - 1)) * p.length));
const sitting = await clip("m_sit_chair_breathe_01"),
  neutral = sitting[0]!,
  home = neutral.root.clone();
/** Starts and ends in the same quiet pose, so that any of these can follow any other. */
const turnOf = (p: Pose[], from = 0) =>
  Array.from({ length: LOOP }, (_, i) => {
    const f = (i / (LOOP - 1)) * 240,
      x = sample(p, Math.min(p.length - 1, from + f)),
      w =
        ease(0, 18, f) *
        (1 - ease(222, 240, f)) *
        (from + f > p.length - 18 ? 1 - ease(p.length - 18, p.length - 1, from + f) : 1);
    const r = between(neutral, x, w);
    r.root.copy(home);
    return r;
  });
const hold = (make: (t: number, base: Pose) => Pose) =>
  loop(
    Array.from({ length: 240 }, (_, i) => {
      const t = (i / 240) * Math.PI * 2,
        breath = sample(sitting, i),
        r = make(t, breath);
      r.root.copy(home);
      return r;
    }),
  );

const chat = await clip("f_sit_chair_gestic_shrug_02"),
  claps = await clip("m_claphands_01"),
  stand0 = (await clip("m_sit_stand_up_chair_01")).at(-1)!;
/** The recorded hands of a woman on a chair, on the same quiet body. */
const chatting = Array.from({ length: 241 }, (_, i) => {
  const f = i % 120,
    n = chat.length - 1,
    x = sample(chat, Math.min(n, (f / 120) * n));
  return mixOnly(nod(neutral, 0, i < 120 ? 0.5 : 0.35), x, ease(0, 14, f) * (1 - ease(106, 120, f)), UPPER);
});
const clapping = Array.from({ length: 241 }, (_, i) =>
  mixOnly(neutral, claps[Math.min(claps.length - 1, 30 + (i % 150))]!, 1, UPPER),
);
const leaning = hold((t, b) => {
  const p = nod(bend(b, 0.62 + 0.02 * Math.sin(t)), -0.42 + 0.03 * Math.sin(t * 2), 0.1 * Math.sin(t)),
    K = joints(p);
  for (const s of ["L", "R"] as const) {
    const knee = K[B(`${s}_Calf`)]!;
    hand(
      p,
      s,
      V(S(s) * 0.035, knee.y + 0.02 + 0.004 * Math.sin(t * 3), knee.z + 0.1),
      V(S(s) * 1, -0.3, -0.1),
      V(-S(s) * 0.8, 0.1, 0.5),
    );
  }
  return p;
});
/** Arms folded: the hands tuck in under the other arm. */
const ACROSS = (s: Side): [number, number, number] => (s === "L" ? [-0.1, -0.1, 0.165] : [0.09, -0.15, 0.15]);
const folded = hold((t, b) => {
  const p = bend(b, -0.07 + 0.012 * Math.sin(t), 0.03 * Math.sin(t));
  for (const s of ["L", "R"] as const)
    hand(p, s, byChest(p, ...ACROSS(s)), V(S(s) * 0.7, -1, 0.15), V(-S(s), 0.15, -1.1));
  return p;
});
const pocketed = hold((t, b) => {
  const p = bend(b, 0.12 + 0.015 * Math.sin(t), -0.04 * Math.sin(t));
  for (const s of ["L", "R"] as const)
    hand(p, s, byChest(p, S(s) * 0.07, -0.33, 0.19), V(S(s), -0.5, -0.5), V(-S(s), -0.2, 0.3));
  return p;
});

/* Standing, on two feet that stay where they are. */
const base = copy(stand0),
  stood = base.root.clone(),
  feet = (["L", "R"] as const).map((s) => joints(base)[B(`${s}_Foot`)]!.clone());
const planted = (p: Pose, down: number, lift = 0, spread = 0) => {
  p.root.y = stood.y - down;
  (["L", "R"] as const).forEach((s, k) =>
    foot(
      p,
      s,
      feet[k]!.clone().add(V(S(s) * spread, Math.max(0, lift), 0)),
      V(S(s) * 0.25, 0, 1),
      lift > 0 ? 0.55 * ease(0, 0.12, lift) : 0,
    ),
  );
  return p;
};
/** Bends the knees, pushes off, flies and lands: how low the hips are and how high the feet. */
const hop = (u: number, high: number) => {
  const g = 0.5;
  if (u < g) {
    const v = u / g;
    return { down: 0.05 + 0.085 * Math.sin(v * Math.PI), lift: 0 };
  }
  const v = (u - g) / (1 - g);
  return { down: 0.05 - 0.09 * Math.sin(v * Math.PI) - high * 4 * v * (1 - v), lift: high * 4 * v * (1 - v) };
};
const cheer = (beats: number, high: number, arms: (p: Pose, u: number, t: number, s: Side) => [V3, V3], lean = 0) =>
  loop(
    Array.from({ length: 120 }, (_, i) => {
      const t = i / 120,
        u = (t * beats) % 1,
        h = hop(u, high),
        a = t * Math.PI * 2;
      let p = copy(base);
      p.root.x += 0.02 * Math.sin(a);
      p = nod(bend(p, lean + 0.05 * Math.sin(a * beats), 0.16 * Math.sin(a), 0.05 * Math.sin(a * 2)), -0.22);
      planted(p, h.down, h.lift);
      for (const s of ["L", "R"] as const) {
        const [to, pole] = arms(p, u, a, s);
        hand(p, s, to, pole);
      }
      return p;
    }),
  );
const jumping = cheer(8, 0.17, (p, u, t, s) => [
  byChest(
    p,
    S(s) * (0.24 + 0.05 * Math.sin(t * 2 + S(s))),
    0.62 + 0.07 * Math.sin(u * 6.283),
    0.1 + 0.05 * Math.sin(t * 3 + S(s) * 2),
  ),
  V(S(s), 0.1, -0.2),
]);
const wide = cheer(
  6,
  0.07,
  (p, u, t, s) => [
    byChest(p, S(s) * (0.5 + 0.04 * Math.sin(t * 3)), 0.4 + 0.08 * Math.sin(u * 6.283 + S(s)), 0.12),
    V(S(s) * 0.4, -1, -0.3),
  ],
  -0.08,
);
const punching = cheer(8, 0.05, (p, u, t, s) =>
  s === "R"
    ? [
        byChest(p, -0.2, 0.42 + 0.2 * Math.max(0, Math.sin(u * 6.283)), 0.16 + 0.05 * Math.sin(u * 6.283)),
        V(-1, -0.2, -0.3),
      ]
    : [byChest(p, 0.24, -0.1 + 0.05 * Math.sin(t * 4), 0.24), V(1, -0.6, -0.4)],
);

/** Picks the stretch of a recording in which the hands are highest, keeping clear of stretches already taken, and takes the wandering out. */
const best = (p: Pose[], taken: number[][] = []) => {
  const L = 138,
    up = p.map((x) => {
      const P = joints(x);
      return P[B("L_Hand")]!.y + P[B("R_Hand")]!.y;
    });
  let at = 0,
    top = -1;
  for (let i = 0; i + L < p.length; i += 3) {
    if (taken.some(([a]) => Math.abs(a! - i) < L * 0.8)) continue;
    let s = 0;
    for (let k = 0; k < L; k++) s += up[i + k]!;
    if (s > top) {
      top = s;
      at = i;
    }
  }
  taken.push([at]);
  const cut = p.slice(at, at + L),
    slow = cut.map((_, i) => {
      const m = V(0, 0, 0);
      let n = 0;
      for (let d = -30; d <= 30; d++) {
        const x = cut[Math.min(L - 1, Math.max(0, i + d))]!;
        m.add(x.root);
        n++;
      }
      return m.multiplyScalar(1 / n);
    });
  const out = loop(
    seamless(
      cut.map((x, i) => ({
        q: x.q,
        root: V(stood.x + (x.root.x - slow[i]!.x) * 0.8, x.root.y, stood.z + (x.root.z - slow[i]!.z) * 0.8),
      })),
      18,
    ),
  );
  console.log("  taken from", (at / 30).toFixed(1), "s, hands at", (top / L / 2).toFixed(2), "m");
  return out;
};
const wild = await clip("m_cheer_02"),
  glad = await clip("m_cheer_01"),
  lady = await clip("f_cheer_01"),
  used: number[][] = [];
for (const p of lady) p.root.y *= stood.y / 0.92;
const four = await clip("m_cheer_04");

/* Dismay. */
const onHead = (p: Pose, up = 0.17, back = -0.03) => {
  for (const s of ["L", "R"] as const)
    hand(p, s, byHead(p, S(s) * 0.095, up, back), V(S(s), 0.05, 0.25), V(-S(s) * 0.9, 0.35, -0.2));
  return p;
};
const groanA = loop(
  Array.from({ length: 240 }, (_, i) => {
    const t = (i / 240) * Math.PI * 2,
      p = nod(
        bend(copy(base), 0.05 + 0.05 * Math.sin(t), 0.18 * Math.sin(t)),
        0.12 * Math.sin(t * 2),
        0.12 * Math.sin(t),
      );
    return onHead(planted(p, 0.02), 0.175 + 0.005 * Math.sin(t * 3));
  }),
);
const groanB = loop(
  Array.from({ length: 240 }, (_, i) => {
    const t = (i / 240) * Math.PI * 2,
      p = nod(bend(copy(base), 0.14 + 0.02 * Math.sin(t)), 0.3, 0.3 * Math.sin(t * 2));
    planted(p, 0.02);
    for (const s of ["L", "R"] as const)
      hand(p, s, byChest(p, S(s) * 0.215, -0.33, 0.02), V(S(s), 0, -0.6), V(-S(s) * 0.3, -0.6, 0.6));
    return p;
  }),
);
const slumps: Pose[] = [
  onHead(nod(bend(copy(neutral), 0.3), 0.25)),
  (() => {
    const p = nod(bend(copy(neutral), 0.72), 0.3);
    for (const s of ["L", "R"] as const)
      hand(p, s, byHead(p, S(s) * 0.05, 0.05, 0.135), V(S(s) * 0.8, -1, 0.2), V(-S(s) * 0.25, 1, 0));
    return p;
  })(),
  onHead(nod(bend(copy(neutral), -0.2), -0.32), 0.15, -0.05),
  (() => {
    const p = nod(bend(copy(neutral), 0.55), 0.45),
      K = joints(p);
    for (const s of ["L", "R"] as const) {
      const k = K[B(`${s}_Calf`)]!;
      hand(p, s, V(k.x * 0.5, k.y - 0.06, k.z + 0.1), V(S(s), -0.3, 0), V(0, -1, 0.3));
    }
    return p;
  })(),
];
/* Up on their feet, waiting for the shot. */
const waits: Pose[] = [
  copy(base),
  (() => {
    const p = nod(bend(copy(base), 0.12), -0.05);
    for (const s of ["L", "R"] as const)
      hand(p, s, byHead(p, S(s) * 0.025, -0.035, 0.15), V(S(s) * 0.7, -1, 0.1), V(-S(s) * 0.5, 0.8, 0));
    return p;
  })(),
  (() => {
    const p = nod(bend(copy(base), 0.16), -0.12);
    for (const s of ["L", "R"] as const) hand(p, s, byChest(p, S(s) * 0.25, 0.02, 0.27), V(S(s), -0.7, -0.4));
    return p;
  })(),
  (() => {
    const p = nod(bend(copy(base), 0.05, 0.1), 0);
    for (const s of ["L", "R"] as const)
      hand(p, s, byChest(p, ...ACROSS(s)), V(S(s) * 0.7, -1, 0.15), V(-S(s), 0.15, -1.1));
    return p;
  })(),
];
const rise = await clip("m_sit_stand_up_chair_01");
const track = (slump: Pose, wait: Pose) =>
  Array.from({ length: TRACK }, (_, i) => {
    if (i <= NEUTRAL) {
      const r = between(slump, neutral, ease(0, NEUTRAL, i));
      r.root.copy(home);
      return r;
    }
    const u = (i - NEUTRAL) / (TRACK - 1 - NEUTRAL),
      f = u * (rise.length - 1),
      p = sample(rise, f),
      w = ease(0.45, 1, u);
    const r = mixOnly(p, wait, w, UPPER);
    r.root.lerp(wait.root, w);
    return r;
  });

/* Ways to put the legs, all with both hips on the same seat. */
const legs = (l: [number, number, number], r: [number, number, number], kl = 0.2, kr = 0.2) => {
  const p = copy(neutral);
  foot(p, "L", V(...l), V(kl, 1, 0.4));
  foot(p, "R", V(...r), V(-kr, 1, 0.4));
  return p;
};
const ladySit = (await clip("f_sit_chair_breathe_01"))[0]!;
ladySit.root.copy(home);
export const LEGS: Pose[] = [
  neutral,
  ladySit,
  legs([0.24, 0.1, 0.36], [-0.25, 0.1, 0.38], 0.6, 0.6),
  legs([0.1, 0.13, 0.17], [-0.12, 0.13, 0.2]),
  legs([0.12, 0.11, 0.44], [-0.13, 0.13, 0.22]),
  legs([0.1, 0.1, 0.36], [-0.1, 0.1, 0.35]),
];

/** Quiet turns that can follow one another, then poses people stay in. */
export const SITS = [
    turnOf(sitting, 40),
    turnOf(await clip("m_sit_chair_idle_look_around")),
    turnOf(await clip("m_sit_chair_gestic_thoughtful"), 20),
    turnOf(await clip("m_sit_chair_idle_touch_face")),
    turnOf(await clip("m_sit_chair_idle_scratch_head")),
    turnOf(chatting),
    turnOf(clapping),
    turnOf(await clip("m_sit_chair_idle_neutral_01"), 330),
    leaning,
    folded,
    pocketed,
  ],
  TURNS = 8;
export const CHEERS = [
  jumping,
  best(wild, used),
  wide,
  best(wild, used),
  punching,
  best(lady),
  best(glad),
  best(four),
  best(claps),
];
export const GROANS = [groanA, groanB];
export const TRACKS = slumps.map((s, i) => track(s, waits[i]!));
export { joints };
