// Does the other side react to the ball? The same code on the real match and on ours. react.ts <ids>
import { stage } from "./stagelib.ts";
const S = import.meta.dir + "/",
  meta = (await Bun.file(S + "real.json").json()) as any,
  D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
  nm = meta.men.length,
  C = (nm + 1) * 2 + 2,
  b = nm * 2,
  HZ = 25;
const q = (v: number[], p: number) => {
    if (!v.length) return NaN;
    const s = [...v].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
  },
  f2 = (v: number[]) => `${q(v, 0.1).toFixed(1)}/${q(v, 0.5).toFixed(1)}/${q(v, 0.9).toFixed(1)}`,
  pc = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(0) + "%" : "-");
type P = { x: number; z: number; s: number; on: boolean; gk: boolean };
type F = {
  n: number;
  live: (k: number) => boolean;
  ball: (k: number) => [number, number, number];
  men: (k: number) => P[];
};
const run = (f: F) => {
  const spells: { w: number; a: number; z: number }[] = [];
  let cur: (typeof spells)[0] | null = null,
    live = 0;
  for (let k = 0; k < f.n; k++) {
    if (!f.live(k)) {
      if (spells.at(-1)?.w !== -1) spells.push({ w: -1, a: k, z: k });
      cur = null;
      continue;
    }
    live++;
    const [x, z, y] = f.ball(k),
      m = f.men(k);
    let w = -1,
      d = 9e9;
    m.forEach((p, i) => {
      if (!p.on) return;
      const e = Math.hypot(p.x - x, p.z - z);
      if (e < d) {
        d = e;
        w = i;
      }
    });
    if (d < 1.3 && !(y > 2.3)) {
      if (cur && cur.w === w) cur.z = k;
      else {
        cur = { w, a: k, z: k };
        spells.push(cur);
      }
    }
  }
  const real = spells.filter((s) => s.w < 0 || s.z - s.a >= 3);
  let swaps = 0,
    clean = 0;
  const toward: number[] = [],
    least: number[] = [],
    win: number[] = [],
    shut: number[] = [],
    early: number[] = [];
  let near = 0,
    came = 0,
    fled = 0,
    tight = 0,
    held = 0,
    closing = 0,
    seen = 0;
  for (let i = 1; i < real.length; i++) {
    const a = real[i - 1]!,
      n = real[i]!;
    if (a.w < 0 || n.w < 0) continue;
    const m = f.men(a.z),
      M = f.men(n.a),
      other = m[a.w]!.s !== M[n.w]!.s;
    if (other) {
      swaps++;
      const s = Math.hypot(f.ball(n.a)[0] - f.ball(a.z)[0], f.ball(n.a)[1] - f.ball(a.z)[1]);
      if (s > 4) clean++;
      win.push(s);
    }
    if (a.w === n.w || other) continue;
    const A = f.ball(a.z),
      B = f.ball(n.a),
      L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (L < 5 || n.a - a.z < 5) continue;
    // every opponent the pass goes past within four metres: does he go for it?
    m.forEach((p, j) => {
      if (!p.on || p.s === m[a.w]!.s || p.gk) return;
      let best = 9e9,
        at = a.z;
      for (let k = a.z; k <= n.a; k++) {
        const o = f.men(k)[j]!,
          c = f.ball(k),
          d = Math.hypot(o.x - c[0], o.z - c[1]);
        if (d < best) {
          best = d;
          at = k;
        }
      }
      const B2 = f.ball(at);
      if (best > 4 || at <= a.z + 2 || at >= n.a - 1) return;
      near++;
      least.push(best);
      const k0 = Math.max(a.z - 3, at - 13),
        o0 = f.men(k0)[j]!,
        o1 = f.men(at)[j]!,
        d0 = Math.hypot(o0.x - B2[0], o0.z - B2[1]),
        d1 = Math.hypot(o1.x - B2[0], o1.z - B2[1]),
        v = (d0 - d1) / Math.max(0.12, (at - k0) / HZ);
      toward.push(v);
      if (v > 0.8) came++;
      if (v < -0.4) fled++;
    });
  }
  // the man on the ball: how close the nearest opponent gets, and how fast he closes him down
  for (const s of real) {
    if (s.w < 0 || s.z - s.a < 15) continue;
    const d = (k: number) => {
        const m = f.men(k),
          w = m[s.w]!;
        let e = 9e9;
        m.forEach((p) => {
          if (p.on && p.s !== w.s) e = Math.min(e, Math.hypot(p.x - w.x, p.z - w.z));
        });
        return e;
      },
      a = d(s.a),
      z = d(s.z);
    early.push(a);
    shut.push(z);
    if (a > 3 && a < 14) {
      seen++;
      if ((a - z) / ((s.z - s.a) / HZ) > 0.7) closing++;
    }
    held++;
    if (z < 2) tight++;
  }
  const min = live / HZ / 60;
  return {
    "ball changes sides in play, a minute": (swaps / min).toFixed(1),
    "  of those with the ball travelling over 4 m": (clean / min).toFixed(1),
    "opponents a pass goes past within 4 m, a minute": (near / min).toFixed(1),
    "  goes towards it, m/s p10/50/90": f2(toward),
    "  goes for it (over 0.8 m/s)": pc(came, near),
    "  backs away from it": pc(fled, near),
    "  how close the ball gets to him, m": f2(least),
    "nearest opponent as he gets it, m": f2(early),
    "nearest opponent as he lets it go, m": f2(shut),
    "  under 2 m when he lets it go": pc(tight, held),
    "  closed down while he has it": pc(closing, seen),
  };
};
const team = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1),
  memo = new Map<number, P[]>();
// the real match never changes: worked out once and kept
const kept = Bun.file((process.env.TMPDIR ?? "/tmp") + "/react-real.json"),
  ids = (process.argv[2] ?? "2645363").split(",").filter((x) => x !== "real");
const cols: [string, Record<string, string>][] = [
  [
    "real",
    (await kept.exists()) && process.argv[2] !== "real"
      ? await kept.json()
      : run({
          n: meta.frames,
          live: (k) => D[k * C + C - 1] === 1,
          ball: (k) => [D[k * C + b]!, D[k * C + b + 1]!, 0],
          men: (k) => {
            let r = memo.get(k);
            if (!r) {
              r = Array.from({ length: nm }, (_, i) => ({
                x: D[k * C + i * 2]!,
                z: D[k * C + i * 2 + 1]!,
                s: team(i),
                on: Number.isFinite(D[k * C + i * 2]!),
                gk: meta.men[i][1] === "TW",
              }));
              memo.set(k, r);
              if (memo.size > 400) memo.delete(memo.keys().next().value!);
            }
            return r;
          },
        }),
  ],
];
if (process.argv[2] === "real") await Bun.write(kept, JSON.stringify(cols[0]![1]));
for (const id of ids) {
  const { M } = (await stage(id)) as any,
    had = new Map<number, any>(),
    dead = (M.acts as any[]).flatMap((a, k) => (a.by === "still" ? [[(M.acts[k - 1]?.free ?? 0) + 0.3, a.free]] : [])),
    g = (k: number) => {
      let r = had.get(k);
      if (!r) {
        const t = k / HZ,
          m = M.at(t);
        r = {
          b: [m.ball.x, m.ball.z, m.ball.y],
          m: m.men.map((p: any, i: number) => ({
            x: p.x,
            z: p.z,
            s: i < 11 ? 0 : 1,
            on: !m.gone[i],
            gk: i % 11 === 0,
          })),
          l: !(t > m.scene.arrives + 0.4 && t <= m.scene.end) && !dead.some(([a, z]: any) => t > a && t < z),
        };
        had.set(k, r);
        if (had.size > 400) had.delete(had.keys().next().value!);
      }
      return r;
    };
  cols.push([
    id,
    run({ n: Math.floor(M.total * HZ) - 30, live: (k) => g(k).l, ball: (k) => g(k).b, men: (k) => g(k).m }),
  ]);
}
console.log("measure".padEnd(48), cols.map((c) => c[0].padStart(16)).join(""));
for (const k of Object.keys(cols[0]![1])) console.log(k.padEnd(48), cols.map((c) => c[1][k]!.padStart(16)).join(""));
