// Bodies against physics, over real match movement: body.ts id from to [list]
import { stage } from "./stagelib.ts";
const root = Bun.fileURLToPath(new URL("../../", import.meta.url));
const { readFootballer, createRig } = await import(root + (process.env.RIG ?? "assets/footballer/rig.ts"));
const { createOrders } = await import(root + "docs/design/night/orders.ts");
const [id = "2645363", a = "60", b = "180", list] = process.argv.slice(2),
  { M } = (await stage(id)) as any,
  f = readFootballer(await Bun.file(root + "assets/footballer/footballer.bin").arrayBuffer()),
  rig = createRig(f),
  I = rig.id;
const order = createOrders(M);
const q = (v: number[], p: number) => {
    v.sort((x, y) => x - y);
    return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))]! : NaN;
  },
  H = 1 / 60,
  wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));
const cls = ["stand <0.4", "walk <2", "jog <4", "run <5.5", "fast <7", "sprint"],
  of = (v: number) => (v < 0.4 ? 0 : v < 2 ? 1 : v < 4 ? 2 : v < 5.5 ? 3 : v < 7 ? 4 : 5),
  mk = () => cls.map(() => [] as number[]);
const slide = mk(),
  steps = mk(),
  stride = mk(),
  side = mk(),
  lean = mk(),
  pop: number[] = [],
  hipv: number[] = [],
  J = [
    "L_Thigh",
    "R_Thigh",
    "L_Calf",
    "R_Calf",
    "Pelvis",
    "Spine2",
    "Head",
    "L_UpperArm",
    "R_UpperArm",
    "L_Foot",
    "R_Foot",
  ].filter((n) => I[n] !== undefined),
  rate: Record<string, number[]> = Object.fromEntries(J.map((n) => [n, []])),
  acc: Record<string, number[]> = Object.fromEntries(J.map((n) => [n, []])),
  worst: [number, string][] = [],
  time = cls.map(() => 0),
  glide = cls.map(() => 0),
  stepsN = cls.map(() => 0),
  dead = cls.map(() => 0),
  late = [0, 0];
const quat = (o: Float32Array, b: number) => [o[b * 8]!, o[b * 8 + 1]!, o[b * 8 + 2]!, o[b * 8 + 3]!],
  pos = (o: Float32Array, b: number, x: number, z: number) => {
    const [px, py, pz] = f.bones[b].rp,
      i = b * 8,
      qx = o[i]!,
      qy = o[i + 1]!,
      qz = o[i + 2]!,
      qw = o[i + 3]!,
      tx = 2 * (qy * pz - qz * py),
      ty = 2 * (qz * px - qx * pz),
      tz = 2 * (qx * py - qy * px);
    return [
      x + px + qw * tx + qy * tz - qz * ty + o[i + 4]!,
      py + qw * ty + qz * tx - qx * tz + o[i + 5]!,
      z + pz + qw * tz + qx * ty - qy * tx + o[i + 6]!,
    ];
  };
for (let i = 0; i < 22; i++) {
  if (i % 11 === 0) continue;
  const man = rig.create(i + 1, 1);
  let P: any = null,
    W: Record<string, number[]> = {},
    last = [-9, -9],
    lx = [0, 0],
    lz = [0, 0];
  for (let t = +a; t < +b; t += H) {
    const now = M.at(t),
      m = M.look(t, i),
      ball = now.ball,
      O = order(i, t, now, m);
    man.update({ x: m.x, z: m.z, vx: m.vx, vz: m.vz, ball, ...O, fall: undefined, dt: H, snap: t === +a || !P });
    if (O.fall) {
      P = null;
      W = {};
      continue;
    }
    /* falls are measured by fall.ts, with the fall itself */ const o = man.state.out,
      v = Math.hypot(m.vx, m.vz),
      c = of(v),
      toe = [I.L_Toe0, I.R_Toe0].map((n) => pos(o, n, m.x, m.z)),
      held = [...man.state.held];
    time[c]! += H;
    if (P) {
      if (toe[0]![1]! > 0.055 && toe[1]![1]! > 0.055) dead[c]! += H;
      for (let k = 0; k < 2; k++) {
        if (man.state.load[k] > 0.6 && P.load[k] > 0.6)
          slide[c]!.push(Math.hypot(toe[k]![0]! - P.toe[k][0], toe[k]![2]! - P.toe[k][2]) * 60);
        if (held[k] && !P.held[k]) {
          if (t - last[k]! < 1.6) {
            stepsN[c]!++;
            steps[c]!.push(2 / (t - last[k]!));
            stride[c]!.push(Math.hypot(toe[k]![0]! - lx[k]!, toe[k]![2]! - lz[k]!));
          }
          last[k] = t;
          lx[k] = toe[k]![0]!;
          lz[k] = toe[k]![2]!;
        }
      }
      const ax = (m.vx - P.vx) * 60,
        az = (m.vz - P.vz) * 60,
        A = Math.hypot(ax, az);
      if (A > 1.5 && v > 1) {
        const hd = pos(o, I.Neck ?? I.Head, m.x, m.z),
          hp = pos(o, I.Pelvis, m.x, m.z),
          L = ((hd[0]! - hp[0]!) * ax + (hd[2]! - hp[2]!) * az) / A / Math.max(0.2, hd[1]! - hp[1]!);
        lean[c]!.push(Math.atan(L) * 57.3 - Math.atan(A / 9.81) * 57.3);
      }
      if (v > 0.8) {
        const d = Math.abs(wrap(Math.atan2(m.vx, m.vz) - man.state.dir)) * 57.3;
        side[c]!.push(d);
        if (d > 50 && d < 130) glide[c]! += H;
      }
      const hp = pos(o, I.Pelvis, m.x, m.z);
      hipv.push(Math.abs(hp[1]! - 2 * P.hip + P.hip2) * 3600);
      for (const n of J) {
        const x = quat(o, I[n]),
          y = P.q[n],
          dq =
            2 * Math.acos(Math.min(1, Math.abs(x[0]! * y[0] + x[1]! * y[1] + x[2]! * y[2] + x[3]! * y[3]))) * 60 * 57.3;
        rate[n]!.push(dq);
        if (W[n] !== undefined) {
          const g = Math.abs(dq - (W[n] as any)) * 60;
          acc[n]!.push(g);
          if (g > 60000)
            worst.push([
              g,
              `${t.toFixed(2)}s man ${i} ${n} ${dq.toFixed(0)} deg/s was ${(W[n] as any).toFixed(0)} v ${v.toFixed(1)} held ${held}/${P.held} back ${man.state.back} ${O.touch ? "touch " + O.touch.until.toFixed(2) : ""} ${O.kick ? "kick " + O.kick.until.toFixed(2) : ""} ${O.manner?.job} veer ${man.state.veer?.[1].toFixed(2)}`,
            ]);
        }
        (W as any)[n] = dq;
      }
    }
    P = {
      toe,
      held,
      load: [...man.state.load],
      vx: m.vx,
      vz: m.vz,
      hip: pos(o, I.Pelvis, m.x, m.z)[1]!,
      hip2: P?.hip ?? pos(o, I.Pelvis, m.x, m.z)[1]!,
      q: Object.fromEntries(J.map((n) => [n, quat(o, I[n])])),
    };
  }
}
const n1 = (x: number) => (Number.isFinite(x) ? x.toFixed(1) : "-"),
  n2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "-"),
  all = time.reduce((x, y) => x + y, 0);
console.log(
  "class        time%  slide p50/p95/p99 m/s   steps/s p50 [p10 p90]   stride m   facing off run p50/p90   sideways glide%  no boot down%  lean minus atan(a/g) p50",
);
cls.forEach((c, k) =>
  console.log(
    c.padEnd(12),
    n1((100 * time[k]!) / all).padStart(4),
    "  ",
    [0.5, 0.95, 0.99]
      .map((p) => n2(q(slide[k]!, p)))
      .join("/")
      .padEnd(20),
    n2(q(steps[k]!, 0.5)),
    "[",
    n2(q(steps[k]!, 0.1)),
    n2(q(steps[k]!, 0.9)),
    "]  ",
    n2(q(stride[k]!, 0.5)).padEnd(8),
    n1(q(side[k]!, 0.5)) + "/" + n1(q(side[k]!, 0.9)),
    "      ",
    n1((100 * glide[k]!) / Math.max(0.01, time[k]!)),
    "      ",
    n1((100 * dead[k]!) / Math.max(0.01, time[k]!)),
    "      ",
    n1(q(lean[k]!, 0.5)),
  ),
);
console.log("joint      turn deg/s p50/p99/p99.9     change of turn deg/s2 p99/p99.9");
for (const n of J)
  console.log(
    n.padEnd(11),
    [0.5, 0.99, 0.999]
      .map((p) => q(rate[n]!, p).toFixed(0))
      .join("/")
      .padEnd(22),
    [0.99, 0.999].map((p) => q(acc[n]!, p).toFixed(0)).join("/"),
  );
console.log(
  "hip up-down change p99 m/s2",
  n1(q(hipv, 0.99)),
  "snaps",
  worst.length,
  "in",
  (all / 60).toFixed(0),
  "man-minutes",
);
if (list)
  worst
    .sort((x, y) => y[0] - x[0])
    .slice(0, +list)
    .forEach((w) => console.log("  ", w[1]));
