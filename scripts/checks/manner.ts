/**
 * How our men carry their bodies, by place and by job of the moment, beside real ones.
 *   bun scripts/checks/manner.ts [id] [from] [to] [filter]
 * Real: data/manner.json, one match of body tracking (scripts/data/pose). Each cell: ours | real.
 */
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts");
const [id = "2645363", from = "20", to = "320", only = ""] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  I = rig.id as Record<string, number>,
  order = createOrders(M),
  real = (await Bun.file(root + "data/manner.json").json()).jobs as Record<string, Record<string, number>>;
const { PLACE: GROUP } = (await import(root + "assets/footballer/bearing.ts")) as { PLACE: Record<string, string> };
const men = Array.from({ length: 22 }, (_, i) => rig.create(i + 1, 1, false)),
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)),
  D = 180 / Math.PI,
  acc = new Map<string, Record<string, number[]>>();
const put = (k: string, r: Record<string, number>) => {
  const a = acc.get(k) ?? {};
  for (const [n, v] of Object.entries(r)) if (Number.isFinite(v)) (a[n] ??= []).push(v);
  acc.set(k, a);
};
type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  L = (a: V) => Math.hypot(...a),
  ang = (a: V, b: V) =>
    Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (L(a) * L(b))))) * D;
const looks: Record<string, number[]> = {};
let n = 0;
for (let k = Math.round(+from * 60); k < +to * 60; k++) {
  const t = k / 60,
    m = M.at(t),
    snap = !n;
  for (let i = 0; i < 22; i++) {
    const p = m.men[i];
    men[i].update({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, ball: m.ball, ...order(i, t, m, p), dt: 1 / 60, snap });
  }
  n++;
  if (k % 8 || k < +from * 60 + 30) continue;
  const holder = m.holder,
    c = holder >= 0 ? m.men[holder] : null;
  for (let i = 0; i < 22; i++) {
    const p = m.men[i],
      s = men[i].state,
      w = s.now as Float64Array,
      role = M.roleAt(i, t),
      g = GROUP[role] ?? "?";
    if (s.down || !g) continue;
    const j = (b: string): V => {
        const o = I[b]! * 3;
        return [w[o]!, w[o + 1]!, w[o + 2]!];
      },
      v = Math.hypot(p.vx, p.vz);
    const lS = j("L_UpperArm"),
      rS = j("R_UpperArm"),
      lE = j("L_Forearm"),
      rE = j("R_Forearm"),
      lW = j("L_Hand"),
      rW = j("R_Hand"),
      lH = j("L_Thigh"),
      rH = j("R_Thigh"),
      lK = j("L_Calf"),
      rK = j("R_Calf"),
      lA = j("L_Foot"),
      rA = j("R_Foot"),
      neck = j("Neck"),
      hip: V = [(lH[0] + rH[0]) / 2, (lH[1] + rH[1]) / 2, (lH[2] + rH[2]) / 2];
    const hx = lH[0] - rH[0],
      hz = lH[2] - rH[2],
      hl = Math.hypot(hx, hz),
      fx = -hz / hl,
      fz = hx / hl,
      face = Math.atan2(fx, fz),
      T = sub(neck, hip),
      leg = (L(sub(lH, lK)) + L(sub(lK, lA)) + L(sub(rH, rK)) + L(sub(rK, rA))) / 2,
      ball = Math.atan2(m.ball.x - p.x, m.ball.z - p.z),
      db = Math.hypot(m.ball.x - p.x, m.ball.z - p.z),
      head = s.dir + s.twist + s.look,
      sh = Math.atan2(-(lS[2] - rS[2]), lS[0] - rS[0]);
    const r = {
      lean: Math.atan2(T[0] * fx + T[2] * fz, T[1]) * D,
      knee: 180 - (ang(sub(lH, lK), sub(lA, lK)) + ang(sub(rH, rK), sub(rA, rK))) / 2,
      sit: (hip[1] - Math.min(lA[1], rA[1])) / leg,
      wide: Math.abs((lA[0] - rA[0]) * (hx / hl) + (lA[2] - rA[2]) * (hz / hl)),
      arms: (ang(sub(lE, lS), sub(hip, neck)) + ang(sub(rE, rS), sub(hip, neck))) / 2,
      elbow: 180 - (ang(sub(lS, lE), sub(lW, lE)) + ang(sub(rS, rE), sub(rW, rE))) / 2,
      hands: (lW[1] + rW[1]) / 2 - hip[1],
      headoff: Math.abs(wrap(head - ball)) * D,
      faceball: Math.abs(wrap(face - ball)) * D,
      side: v > 0.8 ? Math.abs(wrap(face - Math.atan2(p.vx, p.vz))) * D : NaN,
      tw: Math.abs(wrap(sh - face)) * D,
    };
    {
      const jb =
        i % 11 === 0
          ? "GK"
          : !c
            ? ""
            : i === holder
              ? "carry"
              : (holder < 11 ? 0 : 1) !== (i < 11 ? 0 : 1)
                ? "defend " + g
                : "support " + g;
      if (jb) {
        const L0 = (looks[`${jb} ${v < 2 ? "slow" : "fast"}`] ??= [0, 0]);
        L0[0]!++;
        if (r.headoff > 40) L0[1]!++;
      }
    }
    const band = v < 0.8 ? "still" : v < 2.5 ? "walk" : v < 4.5 ? "jog" : "run",
      mine = i < 11 ? 0 : 1;
    let foe = 99;
    for (let q = 0; q < 22; q++)
      if ((q < 11 ? 0 : 1) !== mine) foe = Math.min(foe, Math.hypot(m.men[q].x - p.x, m.men[q].z - p.z));
    if (g === "GK") {
      put(`GK ball ${db < 20 ? "a under 20" : db < 35 ? "b 20-35" : db < 55 ? "c 35-55" : "d over 55"} m ${band}`, r);
      continue;
    }
    if (!c) continue;
    if (i === holder) {
      if (db < 1.8) put(`carry ${g} ${foe < 2.5 ? "pressed" : "free"} ${band}`, r);
      continue;
    }
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    if ((holder < 11 ? 0 : 1) !== mine) {
      let near = -1,
        nd = 99;
      for (let q = mine * 11 + 1; q < mine * 11 + 11; q++) {
        const e = Math.hypot(m.men[q].x - c.x, m.men[q].z - c.z);
        if (e < nd) {
          nd = e;
          near = q;
        }
      }
      if (near === i && d < 4) put(`press ${g} ${band}`, r);
      else if (d > 8 && d < 30) put(`defend ${g} ${band}`, r);
    } else if (db > 5 && db < 35) put(`support ${g} ${band}`, r);
  }
}
const med = (l: number[]) => {
    l.sort((a, b) => a - b);
    return l[l.length >> 1]!;
  },
  cols = ["lean", "knee", "sit", "wide", "arms", "elbow", "hands", "headoff", "faceball", "side", "tw"],
  off: Record<string, number[]> = {};
console.log("job".padEnd(30), "n".padStart(5), ...cols.map((c) => c.padStart(11)));
for (const k of [...acc.keys()].sort()) {
  const a = acc.get(k)!,
    q = real[k];
  if (a.lean!.length < 25 || !q || !k.includes(only)) continue;
  console.log(
    k.padEnd(30),
    String(a.lean!.length).padStart(5),
    ...cols.map((c) => {
      const v = med(a[c] ?? [NaN]),
        z = q[c]!,
        d = c === "sit" || c === "wide" || c === "hands" ? 2 : 0;
      if (Number.isFinite(v) && Number.isFinite(z)) (off[c] ??= []).push(Math.abs(v - z));
      return `${Number.isFinite(v) ? v.toFixed(d) : "-"}|${z === null || !Number.isFinite(z) ? "-" : z.toFixed(d)}`.padStart(
        11,
      );
    }),
  );
}
/* FIT=1 moves the corrections in bearing.json part of the way to the real figures: hips, width, trunk, arms, elbows. A place seen too little in a job follows what all places do in it. */
if (process.env.FIT) {
  const path = root + "assets/footballer/bearing.json",
    T = (await Bun.file(path).json()) as Record<string, (number[] | null)[]>,
    bands = ["still", "walk", "jog", "run"],
    lim = [
      [-0.02, 0.12],
      [-0.05, 0.16],
      [-0.35, 0.45],
      [-0.4, 0.4],
      [-0.6, 0.6],
    ],
    pool = new Map<string, { n: number; d: number[] }>();
  const names = (k: string): [string, number] | null => {
    const b = bands.indexOf(k.split(" ").at(-1)!);
    if (b < 0) return null;
    if (k.startsWith("GK")) return [`keep ${k.split(" ")[2]}`, b];
    const [job, place, x] = k.split(" ");
    if (job === "carry" && x === "pressed") return [`${job} ${place}`, b];
    return [`${job} ${place}`, b];
  };
  for (const [k, a] of acc) {
    const q = real[k],
      to = names(k),
      n = a.lean!.length;
    if (!q || !to || n < 25) continue;
    const g = [
      (med(a.sit!) - q.sit!) * 0.86,
      (q.wide! - med(a.wide!)) / 2,
      ((q.lean! - med(a.lean!)) / 57.3) * 1.5,
      (q.arms! - med(a.arms!)) / 57.3,
      (q.elbow! - med(a.elbow!)) / 57.3,
    ];
    for (const key of [`${to[0]}|${to[1]}`, `${to[0]!.split(" ")[0]}|${to[1]}`]) {
      if (key.startsWith("keep|")) continue;
      const e = pool.get(key) ?? { n: 0, d: [0, 0, 0, 0, 0] };
      g.forEach((x, i) => (e.d[i]! += x * n));
      e.n += n;
      pool.set(key, e);
    }
  }
  const keys = [...pool.keys()];
  for (const key of keys) {
    const e = pool.get(key)!,
      [name, b] = key.split("|") as [string, string],
      was = T[name]?.[+b] ?? (name.includes(" ") ? T[name.split(" ")[0]!]?.[+b] : null) ?? [0, 0, 0, 0, 0];
    (T[name] ??= [null, null, null, null])[+b] = was.map(
      (w, i) => +Math.min(lim[i]![1]!, Math.max(lim[i]![0]!, w + 0.75 * (e.d[i]! / e.n))).toFixed(4),
    );
  }
  await Bun.write(path, JSON.stringify(Object.fromEntries(Object.entries(T).sort()), null, 1));
}
console.log(
  "mean gap".padEnd(36),
  ...cols.map((c) => {
    const l = off[c] ?? [NaN];
    return (l.reduce((a, b) => a + b, 0) / l.length)
      .toFixed(c === "sit" || c === "wide" || c === "hands" ? 3 : 1)
      .padStart(11);
  }),
);
{
  const R = (await Bun.file(root + "data/manner.json").json()).looks as Record<string, number[]>,
    rows = Object.entries(looks).filter(([k, q]) => R[k] && q[0]! > 60);
  console.log(
    "head over 40 degrees off the ball, share of time, ours|real: " +
      rows.map(([k, q]) => `${k} ${((q[1]! / q[0]!) * 100).toFixed(0)}|${(R[k]![0]! * 100).toFixed(0)}`).join("  "),
  );
}
