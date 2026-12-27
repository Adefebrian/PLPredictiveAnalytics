// The same measures for a real match and for ours: how men run, turn, stand, and move together. moves.ts [ids]
import { stage } from "./stagelib.ts";
const S = import.meta.dir + "/",
  HZ = 25,
  q = (v: number[], p: number) => {
    v.sort((a, b) => a - b);
    return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))]! : NaN;
  };
type Src = {
  name: string;
  n: number;
  teams: number[][];
  at: (k: number, i: number) => [number, number];
  live: (k: number) => boolean;
  has: (k: number) => number;
};
const measure = (s: Src) => {
  const men = s.teams.flat(),
    W = 5,
    sp: number[] = [],
    al: number[] = [],
    br: number[] = [],
    la: number[] = [],
    jk: number[] = [],
    turn: number[] = [],
    sync: number[] = [],
    len: number[][] = [[], []],
    wid: number[][] = [[], []],
    near: number[] = [];
  let still = 0,
    tot = 0,
    burst = 0,
    flips = 0;
  // a quarter of a second either side is averaged, for both, so the camera's noise counts for neither
  const X = men.map(() => new Float64Array(s.n)),
    Z = men.map(() => new Float64Array(s.n));
  men.forEach((m, c) => {
    const rx = new Float64Array(s.n),
      rz = new Float64Array(s.n);
    for (let k = 0; k < s.n; k++) {
      const p = s.at(k, m);
      rx[k] = p[0];
      rz[k] = p[1];
    }
    for (let k = 0; k < s.n; k++) {
      let a = 0,
        b = 0,
        n = 0;
      for (let d = -W; d <= W; d++) {
        const e = k + d;
        if (e < 0 || e >= s.n) continue;
        a += rx[e]!;
        b += rz[e]!;
        n++;
      }
      X[c]![k] = a / n;
      Z[c]![k] = b / n;
    }
  });
  const V = (c: number, k: number): [number, number] => [
    ((X[c]![k + 2]! - X[c]![k - 2]!) * HZ) / 4,
    ((Z[c]![k + 2]! - Z[c]![k - 2]!) * HZ) / 4,
  ];
  const pv = men.map(() => [0, 0, 0, 0] as number[]);
  for (let k = 30; k < s.n - 30; k += 5) {
    if (!s.live(k) || !s.live(k - 20) || !s.live(k + 20)) continue;
    const v = men.map((_, c) => V(c, k));
    men.forEach((_, c) => {
      const [vx, vz] = v[c]!,
        sv = Math.hypot(vx, vz),
        a0 = V(c, k - 3),
        a1 = V(c, k + 3),
        ax = ((a1[0] - a0[0]) * HZ) / 6,
        az = ((a1[1] - a0[1]) * HZ) / 6;
      tot++;
      sp.push(sv);
      if (sv < 0.4) still++;
      if (sv > 1) {
        const l = (ax * vx + az * vz) / sv,
          t = Math.abs(-ax * vz + az * vx) / sv;
        (l > 0 ? al : br).push(Math.abs(l));
        la.push(t);
        turn.push((t / sv) * 57.3);
        if (l > 2.5 && pv[c]![2]! <= 2.5) burst++;
        pv[c]![2] = l;
      }
      const b0 = V(c, k - 8),
        b1 = V(c, k + 8);
      const jx = (b1[0] - 2 * vx + b0[0]) * (HZ / 8) ** 2,
        jz = (b1[1] - 2 * vz + b0[1]) * (HZ / 8) ** 2;
      jk.push(Math.hypot(jx, jz));
    });
    let base = 0;
    s.teams.forEach((t, ti) => {
      const idx = t.map((_, i) => base + i);
      base += t.length;
      const own = s.has(k) === ti ? 0 : 1;
      idx.forEach((c) => {
        let mx = 0,
          mz = 0,
          n = 0;
        idx.forEach((d) => {
          if (d !== c) {
            mx += v[d]![0];
            mz += v[d]![1];
            n++;
          }
        });
        mx /= n;
        mz /= n;
        const a = Math.hypot(...v[c]!),
          b = Math.hypot(mx, mz);
        if (a > 0.7 && b > 0.5) sync.push((v[c]![0] * mx + v[c]![1] * mz) / (a * b));
      });
      const xs = idx.map((c) => X[c]![k]!),
        zs = idx.map((c) => Z[c]![k]!);
      len[own]!.push(Math.max(...xs) - Math.min(...xs));
      wid[own]!.push(Math.max(...zs) - Math.min(...zs));
    });
    for (let a = 0; a < men.length; a++) {
      let d = 99;
      for (let b = 0; b < men.length; b++)
        if (a !== b) d = Math.min(d, Math.hypot(X[a]![k]! - X[b]![k]!, Z[a]![k]! - Z[b]![k]!));
      near.push(d);
    }
  }
  const f = (x: number) => x.toFixed(2),
    share = (a: number, b: number) => f((100 * sp.filter((x) => x >= a && x < b).length) / sp.length),
    min = tot / 5 / 60 / 1; // samples are 0.2 s apart
  return {
    "standing (<0.4 m/s) %": f((100 * still) / tot),
    "walk 0.4-2 %": share(0.4, 2),
    "jog 2-4 %": share(2, 4),
    "run 4-5.5 %": share(4, 5.5),
    "fast 5.5-7 %": share(5.5, 7),
    "sprint >7 %": share(7, 99),
    "top speed p99.9": f(q(sp, 0.999)),
    "speeding up p95": f(q(al, 0.95)),
    p99: f(q(al, 0.99)),
    "braking p95": f(q(br, 0.95)),
    "braking p99": f(q(br, 0.99)),
    "sideways p95": f(q(la, 0.95)),
    "sideways p99": f(q(la, 0.99)),
    "jerk p50": f(q(jk, 0.5)),
    "jerk p95": f(q(jk, 0.95)),
    "bursts a man-minute": f(burst / min),
    "moves with his side (cos) p50": f(q(sync, 0.5)),
    "moves against it %": f((100 * sync.filter((x) => x < 0).length) / sync.length),
    "length with ball p10/50/90": [0.1, 0.5, 0.9].map((p) => q(len[0]!, p).toFixed(0)).join("/"),
    "length without": [0.1, 0.5, 0.9].map((p) => q(len[1]!, p).toFixed(0)).join("/"),
    "width with ball": [0.1, 0.5, 0.9].map((p) => q(wid[0]!, p).toFixed(0)).join("/"),
    "width without": [0.1, 0.5, 0.9].map((p) => q(wid[1]!, p).toFixed(0)).join("/"),
    "nearest man p1/p50": f(q(near, 0.01)) + "/" + f(q(near, 0.5)),
  } as Record<string, string>;
};
const meta = (await Bun.file(S + "real.json").json()) as any,
  D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
  C = (meta.men.length + 1) * 2 + 2,
  teams = [...new Set(meta.men.map((m: any) => m[0]))].map((t) =>
    meta.men
      .map((m: any, i: number) => [m, i])
      .filter(([m]: any) => m[0] === t && m[1] !== "TW")
      .map(([, i]: any) => i as number),
  );
const order = [...new Set(meta.men.map((m: any) => m[0]))] as string[]; // possession code 1 or 2: found by who is nearest the ball
const real: Src = {
  name: "real",
  n: meta.frames,
  teams,
  at: (k, i) => [D[k * C + i * 2]!, D[k * C + i * 2 + 1]!],
  live: (k) => D[k * C + C - 1] === 1,
  has: (k) => (D[k * C + C - 2] === 1 ? 0 : 1),
};
{
  let same = 0,
    n = 0;
  const b = meta.men.length * 2;
  for (let k = 0; k < real.n; k += 50) {
    if (!real.live(k)) continue;
    let best = 9e9,
      w = 0;
    teams.forEach((t, ti) =>
      t.forEach((i) => {
        const d = Math.hypot(D[k * C + i * 2]! - D[k * C + b]!, D[k * C + i * 2 + 1]! - D[k * C + b + 1]!);
        if (d < best) {
          best = d;
          w = ti;
        }
      }),
    );
    if (best < 2) {
      n++;
      if (w === real.has(k)) same++;
    }
  }
  if (same < n / 2) {
    const h = real.has;
    real.has = (k) => 1 - h(k);
  }
  void order;
}
const RC = Bun.file(S + "real-measure.json");
const rm = (await RC.exists()) ? await RC.json() : measure(real);
if (!(await RC.exists())) await Bun.write(S + "real-measure.json", JSON.stringify(rm));
const cols: any[] = [["real", rm]];
for (const id of (process.argv[2] ?? "2645363,2645397").split(",")) {
  const { M } = await stage(id);
  const n = Math.floor(M.total * HZ) - 10,
    H = new Int8Array(n);
  let last = 0;
  const L = new Uint8Array(n);
  for (let k = 0; k < n; k++) {
    const t = k / HZ,
      m = M.at(t);
    if (m.holder >= 0) last = m.holder < 11 ? 0 : 1;
    H[k] = last;
    const s = m.scene;
    L[k] =
      (t > s.arrives + 0.4 && t <= s.end) ||
      M.kicks.some((x: any) => t < x.at + 0.2 && t > x.at - 9) ||
      M.swaps.some((w: any) => t > w.from && t < w.at + 3) ||
      M.checks.some((c: any) => t > c.from && t < c.until)
        ? 0
        : 1;
  }
  cols.push([
    id,
    measure({
      name: id,
      n,
      teams: [
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        [12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
      ],
      at: (k, i) => {
        const p = M.look(k / HZ, i);
        return [p.x, p.z];
      },
      live: (k) => k >= 0 && k < n && !!L[k],
      has: (k) => H[k]!,
    }),
  ]);
}
console.log("measure".padEnd(34), cols.map((c) => c[0].padStart(12)).join(""));
for (const k of Object.keys(cols[0]![1])) console.log(k.padEnd(34), cols.map((c) => c[1][k]!.padStart(12)).join(""));
