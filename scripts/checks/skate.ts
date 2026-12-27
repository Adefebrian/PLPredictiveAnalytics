// Do boots slide while they carry weight? Walks real match movement through the rig.
import { stageMatch } from "../../docs/design/night/match.ts";
import { readFootballer, createRig } from "../../assets/footballer/rig.ts";
const root = Bun.fileURLToPath(new URL("../../", import.meta.url));
const D = JSON.parse(
  (await Bun.file(root + "docs/design/night/index.html").text()).match(/id="data">(.*?)<\/script>/s)![1]!,
);
const M = stageMatch(
  D.tl.events,
  D.eleven,
  new Map([...D.players.home, ...D.players.away].map((p: any) => [p.player, p.position])),
);
const f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  toe = [rig.id.L_Toe0!, rig.id.R_Toe0!];
const men = Array.from({ length: 22 }, (_, i) => rig.create(i + 1, 1)),
  H = 1 / 60,
  slide: Record<string, number[]> = { slow: [], jog: [], run: [], fast: [] },
  low: number[] = [],
  jerk: number[] = [];
const pos = (o: Float32Array, b: number, p: number[]) => {
  const [x, y, z] = f.bones[b]!.rp as number[],
    i = b * 8,
    qx = o[i]!,
    qy = o[i + 1]!,
    qz = o[i + 2]!,
    qw = o[i + 3]!,
    tx = 2 * (qy * z! - qz * y!),
    ty = 2 * (qz * x! - qx * z!),
    tz = 2 * (qx * y! - qy * x!);
  return [
    p[0]! + x! + qw * tx + qy * tz - qz * ty + o[i + 4]!,
    y! + qw * ty + qz * tx - qx * tz + o[i + 5]!,
    p[1]! + z! + qw * tz + qx * ty - qy * tx + o[i + 6]!,
  ];
};
const prev: any[] = Array.from({ length: 22 }, () => null),
  turn: any[] = Array.from({ length: 22 }, () => null);
const t0 = performance.now();
let n = 0;
const pops: string[] = [];
for (let t = 60; t < 150; t += H) {
  const m = M.at(t);
  for (let i = 0; i < 22; i++) {
    const p = m.men[i]!;
    men[i]!.update({ x: p.x, z: p.z, vx: p.vx, vz: p.vz, ball: m.ball, dt: H, snap: t === 60 });
    n++;
    const v = Math.hypot(p.vx, p.vz),
      o = men[i]!.state.out,
      now = toe.map((b) => pos(o, b, [p.x, p.z]));
    if (prev[i])
      for (let k = 0; k < 2; k++) {
        low.push(now[k]![1]!);
        if (men[i]!.state.held[k] && prev[i].held[k]) {
          const s = Math.hypot(now[k]![0]! - prev[i].p[k][0], now[k]![2]! - prev[i].p[k][2]) * 60;
          slide[v < 1 ? "slow" : v < 3 ? "jog" : v < 5 ? "run" : "fast"]!.push(s);
        }
      }
    const w = o[4 * 8 + 3]!;
    const kn = [16, 20].map((b) => {
      const q = o.subarray(b * 8, b * 8 + 4);
      return [...q];
    });
    if (turn[i]) {
      for (let k = 0; k < 2; k++) {
        const d = Math.abs(kn[k]!.reduce((s, x, j) => s + x * turn[i][k][j], 0));
        const dv = 2 * Math.acos(Math.min(1, d)) * 60 * 57.3;
        jerk.push(dv);
        if (dv > 1500)
          pops.push(
            `${t.toFixed(2)}s man ${i} leg ${k} ${dv.toFixed(0)} v ${v.toFixed(1)} held ${men[i]!.state.held}/${prev[i].held}`,
          );
      }
    }
    turn[i] = kn;
    prev[i] = { p: now, held: [...men[i]!.state.held] };
  }
}
const q = (v: number[], p: number) => {
  v.sort((a, b) => a - b);
  return v.length ? +v[Math.min(v.length - 1, Math.floor(v.length * p))]!.toFixed(3) : null;
};
for (const k in slide)
  console.log(
    "boot slide while down,",
    k,
    "n",
    slide[k]!.length,
    "p50",
    q(slide[k]!, 0.5),
    "p95",
    q(slide[k]!, 0.95),
    "max",
    q(slide[k]!, 1),
    "m/s",
  );
console.log(
  "lowest toe",
  q(low, 0),
  "shin turning deg/s p50",
  q(jerk, 0.5),
  "p99",
  q(jerk, 0.99),
  "max",
  q(jerk, 1),
  "cost per man us",
  (((performance.now() - t0) * 1000) / n).toFixed(1),
);
console.log(pops.length, "pops", pops.slice(0, 10).join(" / "));
