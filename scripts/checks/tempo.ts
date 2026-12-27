// How fast is an attack? The ten seconds before the ball gets within 22 m of a goal, in the real match and in ours. tempo.ts <id>|real
import { stage } from "./stagelib.ts";
const S = import.meta.dir + "/",
  HZ = 25,
  id = process.argv[2] ?? "2645363",
  q = (v: number[], p: number) => {
    if (!v.length) return NaN;
    const s = [...v].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
  },
  f3 = (v: number[]) => [0.25, 0.5, 0.75, 0.95].map((p) => q(v, p).toFixed(1)).join("/"),
  pc = (v: number[], f: (x: number) => boolean) => ((100 * v.filter(f).length) / v.length).toFixed(1) + "%";
type M = { x: number; z: number; s: number; on: boolean; gk: boolean };
type F = {
  n: number;
  live: (k: number) => boolean;
  ball: (k: number) => number[];
  men: (k: number) => M[];
  goal: (s: number) => number;
};
const run = (f: F) => {
  const ends: number[] = [];
  let last = -999;
  for (let k = 250; k < f.n; k += 5) {
    if (!f.live(k)) continue;
    const [x, z] = f.ball(k) as [number, number];
    if (Math.hypot(52.5 - Math.abs(x), z) < 22 && k - last > 300) {
      ends.push(k);
      last = k;
    } else if (Math.hypot(52.5 - Math.abs(x), z) < 22) last = k;
  }
  const att: number[] = [],
    def: number[] = [],
    ball: number[] = [],
    near: number[] = [],
    turn: number[] = [],
    fast: number[] = [];
  for (const e of ends) {
    let a = e;
    while (a > e - 250 && f.live(a - 5)) a -= 5;
    if (e - a < 60) continue;
    const side = f.ball(e)[0]! > 0 ? 1 : -1;
    const peak = new Map<number, number>();
    for (let k = a + 10; k <= e; k += 5) {
      const m = f.men(k),
        p = f.men(k - 10),
        o = f.men(k - 5),
        b = f.ball(k),
        b0 = f.ball(k - 5);
      ball.push(Math.hypot(b[0]! - b0[0]!, b[1]! - b0[1]!) * 5);
      const by = m
        .map((x, i) => [Math.hypot(x.x - b[0]!, x.z - b[1]!), i] as const)
        .filter(([, i]) => m[i]!.on)
        .sort((x, y) => x[0] - y[0]);
      m.forEach((x, i) => {
        if (!x.on || !p[i]!.on || x.gk) return;
        const v = Math.hypot(x.x - p[i]!.x, x.z - p[i]!.z) * 2.5;
        (f.goal(x.s) === side ? att : def).push(v);
        peak.set(i, Math.max(peak.get(i) ?? 0, v));
        const v1 = [(o[i]!.x - p[i]!.x) * 5, (o[i]!.z - p[i]!.z) * 5],
          v2 = [(x.x - o[i]!.x) * 5, (x.z - o[i]!.z) * 5];
        turn.push(Math.hypot(v2[0]! - v1[0]!, v2[1]! - v1[1]!) * 5);
      });
      for (const [, i] of by.slice(0, 6))
        if (p[i]!.on && !m[i]!.gk) near.push(Math.hypot(m[i]!.x - p[i]!.x, m[i]!.z - p[i]!.z) * 2.5);
    }
    fast.push([...peak.values()].filter((v) => v > 5.5).length);
  }
  return {
    "attacks measured": String(fast.length),
    "attackers m/s p25/50/75/95": f3(att),
    "defenders m/s": f3(def),
    "six men nearest the ball m/s": f3(near),
    "  over 4 m/s (running)": pc(near, (v) => v > 4),
    "all over 4 m/s": pc([...att, ...def], (v) => v > 4),
    "all under 1 m/s (standing)": pc([...att, ...def], (v) => v < 1),
    "ball m/s": f3(ball),
    "speed changes m/s2": f3(turn),
    "men who sprint past 5.5 m/s, an attack": f3(fast),
  };
};
let R: F;
if (id === "real") {
  const meta = (await Bun.file(S + "real.json").json()) as any,
    D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
    nm = meta.men.length,
    C = (nm + 1) * 2 + 2,
    b = nm * 2,
    team = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1),
    gk = (i: number) => meta.men[i][1] === "TW";
  let s = 0,
    n = 0;
  for (let k = 0; k < 3000; k += 25)
    for (let i = 0; i < nm; i++)
      if (gk(i) && !team(i) && Number.isFinite(D[k * C + i * 2]!)) {
        s += D[k * C + i * 2]!;
        n++;
      }
  const g = s / n < 0 ? 1 : -1;
  R = {
    n: meta.frames,
    live: (k) => D[k * C + C - 1] === 1,
    ball: (k) => [D[k * C + b]!, D[k * C + b + 1]!],
    men: (k) =>
      Array.from({ length: nm }, (_, i) => ({
        x: D[k * C + i * 2]!,
        z: D[k * C + i * 2 + 1]!,
        s: team(i),
        on: Number.isFinite(D[k * C + i * 2]!),
        gk: gk(i),
      })),
    goal: (s) => (s ? -g : g),
  };
} else {
  const { M } = (await stage(id)) as any,
    had = new Map<number, any>(),
    dead: number[][] = (M.acts as any[]).flatMap((a, k) =>
      a.by === "still" ? [[(M.acts[k - 1]?.free ?? 0) + 0.3, a.free]] : [],
    ),
    g = (k: number) => {
      let r = had.get(k);
      if (!r) {
        const t = k / HZ,
          m = M.at(t);
        r = {
          b: [m.ball.x, m.ball.z],
          m: m.men.map((p: any, i: number) => ({
            x: p.x,
            z: p.z,
            s: i < 11 ? 0 : 1,
            on: !m.gone[i],
            gk: i % 11 === 0,
          })),
          l:
            !(t > m.scene.arrives + 0.4 && t <= m.scene.end) &&
            !M.cuts.some((c: any) => t > c.from && t < c.to) &&
            !dead.some(([a, z]) => t > a! && t < z!),
        };
        had.set(k, r);
        if (had.size > 600) had.delete(had.keys().next().value!);
      }
      return r;
    };
  R = {
    n: Math.floor(M.total * HZ) - 30,
    live: (k) => g(k).l,
    ball: (k) => g(k).b,
    men: (k) => g(k).m,
    goal: (s) => (s ? -1 : 1),
  };
}
for (const [k, v] of Object.entries(run(R))) console.log(k.padEnd(42) + v.padStart(26));
