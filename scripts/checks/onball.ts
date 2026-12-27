// What the man on the ball does, measured with the same code on the real match and on ours.
import { stage } from "./stagelib.ts";
const S = import.meta.dir + "/",
  meta = (await Bun.file(S + "real.json").json()) as any,
  D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
  nm = meta.men.length,
  C = (nm + 1) * 2 + 2,
  b = nm * 2;
const q = (v: number[], p: number) => {
    if (!v.length) return NaN;
    const s = [...v].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
  },
  mid = (v: number[]) => `${q(v, 0.1).toFixed(2)}/${q(v, 0.5).toFixed(2)}/${q(v, 0.9).toFixed(2)}`,
  pct = (n: number, d: number) => ((100 * n) / d).toFixed(1) + "%";
type F = {
  n: number;
  live: (k: number) => boolean;
  ball: (k: number) => [number, number];
  men: (k: number) => { x: number; z: number; s: number; on: boolean; gk: boolean }[];
  goal: (s: number, k: number) => number;
};
const run = (name: string, f: F) => {
  const HZ = 25,
    O: Record<string, string> = {};
  let live = 0,
    still = 0,
    slowb = 0;
  const bs: number[] = [],
    hold: number[] = [],
    cs: number[] = [],
    press: number[] = [],
    pass: number[] = [],
    pv: number[] = [],
    open: number[] = [],
    gap: number[] = [];
  let toward = 0,
    moving = 0,
    intoOpp = 0,
    fwd = 0,
    np = 0,
    cut = 0,
    passes = 0,
    forced = 0,
    alone = 0,
    held = 0,
    pressN = 0;
  const at = (k: number) => {
    const [x, z] = f.ball(k),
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
    return { x, z, m, w, d };
  };
  let who = -1,
    since = 0,
    lastEnd = -1,
    from: any = null,
    run = 0,
    cand = -1;
  let prev: any = null;
  for (let k = 0; k < f.n; k++) {
    if (!f.live(k)) {
      who = -1;
      from = null;
      prev = null;
      cand = -1;
      run = 0;
      continue;
    }
    const a = at(k),
      o = k >= 5 && f.live(k - 5) ? f.ball(k - 5) : null,
      v = o ? Math.hypot(a.x - o[0], a.z - o[1]) * 5 : NaN;
    live++;
    if (Number.isFinite(v)) {
      bs.push(v);
      if (v < 1) still++;
      if (v < 3) slowb++;
    }
    const own = a.d < 1.6 && (!(v > 9) || a.w === who) ? a.w : -1;
    if (own === cand) run++;
    else {
      cand = own;
      run = 1;
    }
    if (run === 3 && cand !== who) {
      const t0 = k - 2;
      if (who >= 0) {
        hold.push((t0 - since) / HZ);
      }
      if (cand >= 0) {
        if (from && from.w !== cand) {
          const A = from,
            m = a.m,
            L = Math.hypot(a.x - A.x, a.z - A.z);
          if (m[cand]!.s === A.s && L > 4) {
            passes++;
            pass.push(L);
            const T = Math.max(0.04, (t0 - A.k) / HZ);
            pv.push(L / T);
            const g = f.goal(A.s, k);
            if ((a.x - A.x) * g > 2) fwd++;
            np++;
            let op = 9e9;
            m.forEach((p, i) => {
              if (p.on && p.s !== A.s) op = Math.min(op, Math.hypot(p.x - a.x, p.z - a.z));
            });
            open.push(op);
            let c = 9e9;
            for (const p of A.m) {
              if (!p.on || p.s === A.s) continue;
              const u = ((p.x - A.x) * (a.x - A.x) + (p.z - A.z) * (a.z - A.z)) / (L * L);
              if (u < 0.12 || u > 0.92) continue;
              c = Math.min(c, Math.hypot(p.x - A.x - u * (a.x - A.x), p.z - A.z - u * (a.z - A.z)));
            }
            gap.push(c);
            if (c < 1) cut++;
          }
        }
        since = t0;
      } else if (who >= 0) {
        from = { w: who, k: t0, x: a.x, z: a.z, m: a.m, s: a.m[who]!.s };
      }
      who = cand;
    }
    if (who >= 0 && k % 5 === 0) {
      const m = a.m[who]!,
        p = k >= 10 && f.live(k - 10) ? f.men(k - 10)[who]! : null;
      if (m.gk) continue;
      held++;
      let near = 9e9,
        nx = 0,
        nz = 0;
      a.m.forEach((r) => {
        if (r.on && r.s !== m.s) {
          const e = Math.hypot(r.x - m.x, r.z - m.z);
          if (e < near) {
            near = e;
            nx = (r.x - m.x) / e;
            nz = (r.z - m.z) / e;
          }
        }
      });
      press.push(near);
      if (near < 2) pressN++;
      if (near > 8) alone++;
      if (p) {
        const vx = (m.x - p.x) * 2.5,
          vz = (m.z - p.z) * 2.5,
          s = Math.hypot(vx, vz);
        cs.push(s);
        if (s > 1.5) {
          moving++;
          if ((vx * f.goal(m.s, k)) / s > 0.3) toward++;
          if (near < 4 && (vx * nx + vz * nz) / s > 0.8) intoOpp++;
        }
      }
    }
  }
  const min = live / HZ / 60;
  return {
    "ball in play, minutes": min.toFixed(1),
    "spells on the ball a minute": (hold.length / min).toFixed(1),
    "seconds a spell p10/50/90": mid(hold),
    "passes a minute": (passes / min).toFixed(1),
    "pass length m": mid(pass),
    "pass speed m/s": mid(pv),
    "ball speed m/s": mid(bs),
    "ball under 1 m/s": pct(still, bs.length),
    "ball under 3 m/s": pct(slowb, bs.length),
    "carrier speed m/s": mid(cs),
    "nearest opponent to carrier m": mid(press),
    "opponent within 2 m": pct(pressN, held),
    "nobody within 8 m": pct(alone, held),
    "runs towards goal": pct(toward, moving),
    "runs into an opponent near him": pct(intoOpp, moving),
    "passes forward": pct(fwd, np),
    "receiver's nearest opponent m": mid(open),
    "opponent on the line of the pass (<1 m)": pct(cut, gap.length),
    "clearance of the pass m": mid(gap),
  } as Record<string, string>;
};
const team = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1),
  gk = (i: number) => meta.men[i][1] === "TW",
  side0 = (() => {
    let s = 0,
      n = 0;
    for (let k = 0; k < 3000; k += 25)
      for (let i = 0; i < nm; i++)
        if (gk(i) && team(i) === 0 && Number.isFinite(D[k * C + i * 2]!)) {
          s += D[k * C + i * 2]!;
          n++;
        }
    return s / n < 0 ? 1 : -1;
  })();
const cols: [string, Record<string, string>][] = [
  [
    "real",
    run("real", {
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
      goal: (s) => (s === 0 ? side0 : -side0),
    }),
  ],
];
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    cache = new Map<number, any>(),
    g = (k: number) => {
      let r = cache.get(k);
      if (!r) {
        const m = M.at(k / 25);
        r = {
          b: [m.ball.x, m.ball.z],
          m: m.men.map((p: any, i: number) => ({
            x: p.x,
            z: p.z,
            s: i < 11 ? 0 : 1,
            on: !m.gone[i],
            gk: i % 11 === 0,
          })),
          l: !(k / 25 > m.scene.arrives + 0.4 && k / 25 <= m.scene.end),
        };
        cache.set(k, r);
        if (cache.size > 40) cache.delete(cache.keys().next().value!);
      }
      return r;
    };
  cols.push([
    id,
    run(id, {
      n: Math.floor(M.total * 25) - 30,
      live: (k) => g(k).l,
      ball: (k) => g(k).b,
      men: (k) => g(k).m,
      goal: (s) => (s === 0 ? 1 : -1),
    }),
  ]);
}
console.log("measure".padEnd(42), cols.map((c) => c[0].padStart(17)).join(""));
for (const k of Object.keys(cols[0]![1])) console.log(k.padEnd(42), cols.map((c) => c[1][k]!.padStart(17)).join(""));
