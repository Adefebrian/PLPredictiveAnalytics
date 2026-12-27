// Which way a man's hips point as the ball comes to him, by place, ours beside real ones: 0 facing the other goal, 180 with his back to it. turns.ts [ids]
import { stage } from "./stagelib.ts";
import { PLACE } from "../../assets/footballer/bearing.ts";
import { readFootballer, createRig } from "../../assets/footballer/rig.ts";
import { createOrders } from "../../docs/design/night/orders.ts";
/** One match of body tracking (SkillCorner open data, 1925299): from 0.8 s before to 1.6 s after, every 0.4 s. */
const REAL: Record<string, [number, number[]]> = {
  "CB free": [143, [48, 47, 26, 40, 51, 57, 43]],
  "FB free": [113, [83, 83, 61, 47, 49, 47, 42]],
  "DM free": [70, [99, 83, 71, 45, 45, 52, 49]],
  "DM tight": [7, [91, 96, 123, 85, 105, 82, 74]],
  "CM free": [19, [74, 54, 50, 30, 34, 51, 75]],
  "AM free": [21, [105, 92, 82, 51, 38, 38, 30]],
  "W free": [75, [94, 100, 75, 66, 67, 53, 55]],
  "W tight": [20, [101, 92, 97, 103, 87, 77, 82]],
  "CF free": [20, [73, 71, 53, 46, 65, 45, 30]],
  "CF tight": [8, [83, 105, 121, 94, 81, 96, 84]],
};
const root = new URL("../../", import.meta.url).pathname,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  OFF = [-0.8, -0.4, 0, 0.4, 0.8, 1.2, 1.6],
  acc: Record<string, number[][]> = {},
  wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
await Promise.all(
  (process.argv[2] ?? "2645363,2645397").split(",").map(async (id) => {
    const { M } = (await stage(id)) as any,
      rig = createRig(f),
      order = createOrders(M);
    M.acts.forEach((q: any, k: number) => {
      const b = M.acts[k - 1];
      if (
        q.who < 0 ||
        q.by !== "feet" ||
        !b ||
        !["pass", "high"].includes(b.out) ||
        b.who < 0 ||
        b.who < 11 !== q.who < 11 ||
        q.free - q.recv < 0.8
      )
        return;
      const i = q.who,
        man = rig.create(i + 1, 1, false),
        at = [...OFF],
        g = PLACE[M.roleAt(i, q.recv)] ?? "?",
        s = i < 11 ? Math.PI / 2 : -Math.PI / 2;
      let foe = 99;
      const me = M.look(q.recv, i);
      for (let j = 0; j < 22; j++)
        if (j < 11 !== i < 11 && !M.sentOff(j, q.recv)) {
          const p = M.look(q.recv, j);
          foe = Math.min(foe, Math.hypot(p.x - me.x, p.z - me.z));
        }
      const row = (acc[`${g} ${foe < 3 ? "tight" : "free"}`] ??= OFF.map(() => []));
      let snap = true;
      for (let t = q.recv - 2.2; t < Math.min(q.free, q.recv + 1.65) && at.length; t += 1 / 60) {
        const m = M.at(t),
          p = m.men[i];
        man.update({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, ball: m.ball, ...order(i, t, m, p), dt: 1 / 60, snap });
        snap = false;
        if (t >= q.recv + at[0]! - 1e-6) {
          row[OFF.length - at.length]!.push((Math.abs(wrap(man.state.dir - s)) * 180) / Math.PI);
          at.shift();
        }
      }
    });
  }),
);
const med = (l: number[]) => {
  l.sort((a, b) => a - b);
  return l.length ? l[l.length >> 1]! : NaN;
};
console.log("hips from the way to goal".padEnd(26) + OFF.map((o) => o.toFixed(1).padStart(9)).join(""));
for (const k of Object.keys(acc).sort()) {
  const r = REAL[k];
  console.log(
    k.padEnd(12) +
      `n ${acc[k]![0]!.length}|${r?.[0] ?? 0}`.padEnd(14) +
      acc[k]!.map((l, i) => `${med(l).toFixed(0)}|${r?.[1][i] ?? "-"}`.padStart(9)).join(""),
  );
}
