// Every save and every dive that comes too late, on the body the page draws: hands or boot at the ball, no arm through head or ribs, nothing floating or in the grass, no joint that jumps.
// Then the share of each kind of save beside 2,265 real ones, and how he waits for the shot beside a real keeper (30 shots, SkillCorner body pose, match 1925299).
// keeper.ts <ids> [list]
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts"),
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer());
type V = number[];
const sub = (a: V, b: V) => a.map((v, i) => v - b[i]!),
  add = (a: V, b: V, k = 1) => a.map((v, i) => v + b[i]! * k),
  L = (a: V) => Math.hypot(...a),
  dot = (a: V, b: V) => a.reduce((s, v, i) => s + v * b[i]!, 0),
  unit = (a: V) => a.map((v) => v / (L(a) || 1)),
  mid = (a: V, b: V) => a.map((v, i) => (v + b[i]!) / 2),
  ang = (a: V, b: V) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b) / (L(a) * L(b) || 1)))) * 180) / Math.PI,
  med = (l: V) => {
    l = [...l].sort((a, b) => a - b);
    return l[l.length >> 1] ?? NaN;
  },
  cross = (a: V, b: V) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
const T = [-1.2, -0.8, -0.4, -0.2],
  REAL = {
    knee: [49, 53, 55, 51],
    hip: [0.77, 0.75, 0.74, 0.72],
    wide: [0.54, 0.5, 0.55, 0.51],
    hands: [0.84, 0.83, 0.85, 0.78],
    apart: [0.74, 0.77, 0.74, 0.72],
  } as Record<string, V>;
const acc: Record<string, V[]> = Object.fromEntries(Object.keys(REAL).map((k) => [k, T.map(() => [])])),
  list = process.argv[3] === "list",
  tally: Record<string, number> = {},
  worst: Record<string, [number, string]> = {},
  note = (k: string, v: number, c: string) => {
    if (!worst[k] || v > worst[k]![0]) worst[k] = [v, c];
  };
let n = 0,
  saves = 0,
  held = 0,
  leaves = 0;
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    rig = createRig(f),
    I = rig.id,
    order = createOrders(M);
  for (const v of M.saves) {
    const s = M.scenes[v.scene],
      g = v.who,
      m = rig.create(g + 1, 1, false),
      H = 1 / 120,
      J = (k: string): V => {
        const i = I[k] * 3,
          q = m.state.now;
        return [q[i]!, q[i + 1]!, q[i + 2]!];
      };
    let first = true,
      arm = 0,
      armAt = 0,
      sunk = 0,
      sunkAt = "",
      float = 0,
      sharp = 0,
      sharpAt = "",
      gap = 9,
      seam = 0,
      slide = 0;
    const names = [
        "Bip01",
        "Neck",
        "Head",
        "L_Hand",
        "R_Hand",
        "L_Forearm",
        "R_Forearm",
        "L_Calf",
        "R_Calf",
        "L_Foot",
        "R_Foot",
      ],
      was: V[][] = [];
    n++;
    if (!v.goal) {
      const k = v.kind === "dive" && v.play.leaves < 1.6 ? "goes down on it" : v.kind;
      tally[k] = (tally[k] ?? 0) + 1;
    }
    if (!v.goal) {
      saves++;
      if (v.held) held++;
    }
    const name = `${id} ${s.ev.t.toFixed(0)}' at ${v.meets.toFixed(2)} ${v.goal ? "goal" : v.held ? "held" : "parried"} ${v.kind}${v.hands === 1 ? " one hand" : ""} ball ${s.gk.to.y.toFixed(2)} m high, ${v.off.toFixed(2)} m to his side`;
    for (let t = s.shot - 2.2; t <= v.until + 0.5; t += H) {
      const now = M.at(t),
        p = now.men[g];
      m.update({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, ball: now.ball, ...order(g, t, now, p), dt: H, snap: first });
      first = false;
      const j = names.map(J),
        lS = J("L_UpperArm"),
        rS = J("R_UpperArm"),
        lH = J("L_Thigh"),
        rH = J("R_Thigh"),
        hip = mid(lH, rH),
        neck = j[1]!,
        up = unit(sub(neck, hip)),
        right = unit(sub(lS, rS)),
        front = unit(cross(right, up)),
        u = t - v.meets,
        face = add(add(j[2]!, up, 0.09), front, 0.03);
      if (t > v.at)
        for (const [E, W] of [
          ["L_Forearm", "L_Hand"],
          ["R_Forearm", "R_Hand"],
        ]) {
          const e = J(E!),
            w = J(W!),
            tip = add(w, unit(sub(w, e)), 0.08);
          for (const q of [e, mid(e, w), w, tip]) {
            const a = 0.125 - L(sub(q, face)),
              y = Math.min(0.5, Math.max(0.05, dot(sub(q, hip), up))),
              c = sub(q, add(hip, up, y)),
              b = 0.095 - Math.hypot(dot(c, right) / 1.45, dot(c, front));
            if (Math.max(a, b) > arm) {
              arm = Math.max(a, b);
              armAt = u;
            }
          }
        }
      const low: [string, number][] = [
        ["hips", hip[1]! - 0.09],
        ["L hand", j[3]![1]! - 0.02],
        ["R hand", j[4]![1]! - 0.02],
        ["L elbow", j[5]![1]! - 0.035],
        ["R elbow", j[6]![1]! - 0.035],
        ["L knee", j[7]![1]! - 0.045],
        ["R knee", j[8]![1]! - 0.045],
        ["L boot", j[9]![1]! - 0.05],
        ["R boot", j[10]![1]! - 0.05],
        ["head", face[1]! - 0.1],
      ];
      if (t > v.at)
        for (const [k, y] of low)
          if (-y > sunk) {
            sunk = -y;
            sunkAt = `${k} at ${u.toFixed(2)}`;
          }
      if (v.kind === "dive" && u > v.play.lands + 0.2 && u < v.play.lands + 0.45)
        float = Math.max(float, hip[1]! - 0.27, Math.min(j[9]![1]!, j[10]![1]!) - 0.13);
      was.push(j);
      if (was.length > 2 && t > v.at - 0.3) {
        const [a, b, c] = was.slice(-3) as [V[], V[], V[]];
        names.forEach((k, i) => {
          const acc2 = L(c[i]!.map((x, d) => x - 2 * b[i]![d]! + a[i]![d]!)) / H / H,
            near = Math.abs(u - v.play.lands) < 0.05;
          if (!near && acc2 > sharp) {
            sharp = acc2;
            sharpAt = `${k} at ${u.toFixed(2)}`;
          }
        });
        if (was.length > 3) was.shift();
      }
      if (Math.abs(u) < H / 2) {
        const b = [now.ball.x, now.ball.y, now.ball.z];
        gap =
          v.kind === "foot"
            ? Math.min(...["L", "R"].map((S) => L(sub(mid(J(`${S}_Foot`), J(`${S}_Toe0`)), b)))) - 0.11 - 0.05
            : Math.min(L(sub(j[3]!, b)), L(sub(j[4]!, b))) - 0.11 - 0.09;
      }
      const lK = j[7]!,
        rK = j[8]!,
        lA = j[9]!,
        rA = j[10]!,
        base = Math.min(lA[1]!, rA[1]!),
        row: Record<string, number> = {
          knee: 180 - (ang(sub(lH, lK), sub(lA, lK)) + ang(sub(rH, rK), sub(rA, rK))) / 2,
          hip: hip[1]! - base,
          wide: Math.abs(dot(sub(lA, rA), unit(sub(lH, rH)))),
          hands: (j[3]![1]! + j[4]![1]!) / 2 - base,
          apart: L(sub(j[3]!, j[4]!)),
        };
      T.forEach((d, i) => {
        if (Math.abs(t - s.shot - d) < H / 2) for (const k of Object.keys(REAL)) acc[k]![i]!.push(row[k]!);
      });
      void slide;
      void seam;
    }
    leaves = Math.max(leaves, v.play.leaves);
    if (list)
      console.log(
        `${name} | gap ${(gap * 100).toFixed(0)} cm | arm ${(arm * 100).toFixed(0)}@${armAt.toFixed(2)} | sunk ${(sunk * 100).toFixed(0)} ${sunkAt} | float ${(float * 100).toFixed(0)} | sharp ${sharp.toFixed(0)} ${sharpAt} | takes off ${v.play.leaves.toFixed(1)} m/s, begins ${(v.meets - v.at).toFixed(2)} before, up ${(v.until - v.meets).toFixed(1)} after`,
      );
    if (!v.goal) note("hand or boot from the skin of the ball, cm", gap * 100, name);
    else note("closest to a ball he misses, cm (more is better)", -gap * 100, name);
    note("arm inside head or ribs, cm", arm * 100, `${name} at ${armAt.toFixed(2)}`);
    note("in the grass, cm", sunk * 100, `${name}: ${sunkAt}`);
    note("lying above the grass, cm", float * 100, name);
    note("sharpest change of a joint, m/s2", sharp, `${name}: ${sharpAt}`);
    note("take-off, m/s", v.play.leaves, name);
  }
}
for (const [k, [v, c]] of Object.entries(worst)) console.log(k.padEnd(50), v.toFixed(1).padStart(7), " ", c);
console.log(
  `${n} in all, ${saves} saves, held ${((100 * held) / Math.max(1, saves)).toFixed(0)}% (real 48%) |`,
  Object.entries(tally)
    .map(([k, v]) => `${k} ${v}`)
    .join(", "),
);
console.log("waiting, seconds from the shot".padEnd(32), T.map((t) => String(t).padStart(12)).join(""));
for (const k of Object.keys(REAL))
  console.log(
    `${k} ours|real`.padEnd(32),
    T.map((_, i) => `${med(acc[k]![i]!).toFixed(k === "knee" ? 0 : 2)}|${REAL[k]![i]}`.padStart(12)).join(""),
  );
