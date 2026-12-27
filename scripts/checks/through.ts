// Does the ball run through anybody? through.ts <id> [from] [to] [list]. A body part closer to the ball than its own skin counts, unless he is touching it on purpose just then.
import { stage } from "./stagelib.ts";
const root = new URL("../../", import.meta.url).pathname,
  { readFootballer, createRig } = await import(root + "assets/footballer/rig.ts"),
  { createOrders } = await import(root + "docs/design/night/orders.ts");
const [id = "2645363", from = "10", to = "190", list = "0"] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  I = rig.id,
  order = createOrders(M),
  men = Array.from({ length: 22 }, (_, i) => rig.create(i + 1, 1)),
  H = 1 / 60;
const LIMBS = [
  ["L_Foot", "L_Toe0", 0.045],
  ["R_Foot", "R_Toe0", 0.045],
  ["L_Calf", "L_Foot", 0.05],
  ["R_Calf", "R_Foot", 0.05],
  ["L_Thigh", "L_Calf", 0.075],
  ["R_Thigh", "R_Calf", 0.075],
  ["Spine1", "Neck", 0.14],
  ["Head", "Head", 0.11],
] as const;
const gap = (s: any, b: number[]) => {
  let best = 9,
    part = "";
  for (const [a, c, r] of LIMBS) {
    const A = I[a]! * 3,
      C = I[c]! * 3,
      n = s.now,
      d = [n[C]! - n[A]!, n[C + 1]! - n[A + 1]!, n[C + 2]! - n[A + 2]!],
      l = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2 || 1,
      u = Math.min(
        1,
        Math.max(0, ((b[0]! - n[A]!) * d[0]! + (b[1]! - n[A + 1]!) * d[1]! + (b[2]! - n[A + 2]!) * d[2]!) / l),
      ),
      e =
        Math.hypot(b[0]! - n[A]! - d[0]! * u, b[1]! - n[A + 1]! - d[1]! * u, b[2]! - n[A + 2]! - d[2]! * u) - r - 0.11;
    if (e < best) {
      best = e;
      part = a;
    }
  }
  return { g: best, part };
};
const taps = M.taps as any[],
  acts = M.acts as any[],
  busy = (i: number, t: number) =>
    taps.some((q) => q.who === i && Math.abs(q.t - t) < 0.1) ||
    acts.some(
      (a) =>
        a.who === i &&
        (Math.abs(a.free - t) < 0.12 ||
          Math.abs(a.recv - t) < 0.1 ||
          (a.by !== "feet" && a.by !== "touch" && t >= a.recv - 0.1 && t <= a.free + 0.1)),
    ),
  ev: { t: number; i: number; own: boolean; deep: number; part: string; v: number }[] = [];
let prev: number[] | null = null;
for (let k = Math.round(+from * 60); k < Math.min(+to, M.total - 1) * 60; k++) {
  const t = k * H,
    m = M.at(t),
    b = [m.ball.x, m.ball.y, m.ball.z];
  for (let i = 0; i < 22; i++) {
    const p = m.men[i],
      near = Math.hypot(p.x - b[0]!, p.z - b[2]!) < 12;
    men[i]!.update({
      x: p.x,
      z: p.z,
      vx: p.vx,
      vz: p.vz,
      ball: m.ball,
      ...order(i, t, m, p),
      dt: H,
      snap: k === Math.round(+from * 60),
    });
    if (!near || Math.hypot(p.x - b[0]!, p.z - b[2]!) > 1.6) continue;
    for (let h = 0; h < 3; h++) {
      const u = h / 3,
        c = prev ? b.map((x, j) => x + (prev![j]! - x) * u) : b,
        g = gap(men[i]!.state, c);
      if (g.g < -0.035 && !busy(i, t)) {
        const l = ev.findLast((e) => e.i === i);
        const own = m.holder === i || taps.some((q) => q.who === i && Math.abs(q.t - t) < 1);
        if (l && t - l.t < 0.25) {
          l.t = t;
          if (g.g < l.deep) {
            l.deep = g.g;
            l.part = g.part;
          }
        } else
          ev.push({
            t,
            i,
            own,
            deep: g.g,
            part: g.part,
            v: prev ? Math.hypot(b[0]! - prev[0]!, b[2]! - prev[2]!) * 60 : 0,
          });
      }
    }
  }
  prev = b;
}
const min = (Math.min(+to, M.total - 1) - +from) / 60;
console.log(
  `${id}: ball through a body ${ev.length} times in ${min.toFixed(1)} min; his own man ${ev.filter((e) => e.own).length}, another man ${ev.filter((e) => !e.own).length}; deepest cm ${ev.length ? (-100 * Math.min(...ev.map((e) => e.deep))).toFixed(0) : 0}`,
);
ev.sort((a, b) => a.deep - b.deep)
  .slice(0, +list)
  .forEach((e) =>
    console.log(
      `  ${e.t.toFixed(2)}s man ${e.i} ${e.own ? "own" : "other"} ${e.part} ${(-100 * e.deep).toFixed(0)} cm, ball ${e.v.toFixed(1)} m/s`,
    ),
  );
