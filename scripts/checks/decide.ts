// How sensible the decisions are, with the same code on the real match and on ours. decide.ts real|<id> [from minute-in-film] [to]
// Every pass is judged where everybody really stood when it left the boot, with the weights learned from 5,235 real passes in six other matches.
import { stage } from "./stagelib.ts";
import { looks, lane, freedom, type Spot } from "../../docs/design/night/choose.ts";
type Man = { x: number; z: number; vx: number; vz: number; s: number; on: boolean; gk: boolean };
type F = {
  n: number;
  live(k: number): boolean;
  ball(k: number): [number, number];
  men(k: number): Man[];
  goal(s: number, k: number): number;
};
const HZ = 25,
  id = process.argv[2] ?? "2645363",
  q = (v: number[], p: number) => {
    const s = [...v].sort((a, b) => a - b);
    return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))]! : NaN;
  },
  mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length),
  pct = (n: number, d: number) => ((100 * n) / Math.max(1, d)).toFixed(0) + "%";
const spot = (p: { x: number; z: number; vx?: number; vz?: number }, g: number): Spot => ({
  x: 52.5 + p.x * g,
  y: 34 + p.z * g,
  vx: (p.vx ?? 0) * g,
  vy: (p.vz ?? 0) * g,
});
function run(f: F) {
  const O: Record<string, string> = {},
    ll: number[] = [],
    rank: number[] = [],
    worse: number[] = [],
    free: number[] = [],
    options: number[] = [],
    runners: number[] = [],
    room: number[] = [],
    bunch: number[] = [],
    loose: number[] = [],
    wander: number[] = [],
    turns: number[] = [],
    show: number[] = [];
  const zone: number[][] = [[], [], []],
    behind: number[][] = [[], [], []];
  let prev = -1,
    last = -1,
    who = -1,
    cand = -1,
    run = 0,
    from: any = null,
    since = 0,
    blocked = 0,
    best3 = 0,
    held = 0,
    close = 0,
    best = 0,
    intoRoom = 0,
    carries = 0,
    offered = 0,
    goalside = 0,
    marked = 0,
    markable = 0,
    back = 0,
    live = 0;
  const near = (k: number) => {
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
  for (let k = 0; k < f.n; k++) {
    if (!f.live(k)) {
      who = -1;
      from = null;
      cand = -1;
      run = 0;
      continue;
    }
    live++;
    const a = near(k),
      own = a.d < 1.6 ? a.w : -1;
    if (own === cand) run++;
    else {
      cand = own;
      run = 1;
    }
    if (run === 3 && cand !== who) {
      const t0 = k - 2;
      if (
        cand >= 0 &&
        from &&
        from.w !== cand &&
        a.m[cand]!.s === from.s &&
        Math.hypot(a.x - from.x, a.z - from.z) > 4
      ) {
        const g = f.goal(from.s, k),
          me = spot(from, g),
          foes = from.m.filter((p: Man) => p.on && p.s !== from.s).map((p: Man) => spot(p, g)),
          mates = from.m
            .map((p: Man, i: number) => ({ p, i }))
            .filter(({ p, i }: any) => p.on && p.s === from.s && i !== from.w),
          u = mates.map(({ p, i }: any) => looks(me, { ...spot(p, g), keeper: p.gk, gave: i === from.gave }, foes)),
          j = mates.findIndex((m: any) => m.i === cand);
        if (j >= 0 && u.length > 4) {
          const top = Math.max(...u),
            sum = u.reduce((x: number, v: number) => x + Math.exp(v - top), 0);
          ll.push(u[j] - top - Math.log(sum));
          const r = u.filter((v: number) => v > u[j]).length;
          rank.push(r);
          if (r === 0) best++;
          if (r < 3) best3++;
          worse.push(top - u[j]);
          const c = lane(me, spot(mates[j].p, g), foes);
          if (c < 1) blocked++;
          free.push(freedom(spot(mates[j].p, g), foes));
        }
      }
      if (cand < 0 && who >= 0) from = { w: who, gave: prev, k: t0, x: a.x, z: a.z, m: a.m, s: a.m[who]!.s };
      else if (cand >= 0 && who >= 0) from = null;
      if (cand >= 0) {
        since = t0;
        prev = last >= 0 && a.m[last]!.s === a.m[cand]!.s && last !== cand ? last : -1;
        last = cand;
      }
      who = cand;
    }
    if (k % 5) continue;
    const [bx, bz] = f.ball(k);
    if (who >= 0 && !a.m[who]!.gk) {
      const me0 = a.m[who]!,
        g = f.goal(me0.s, k),
        me = spot(me0, g),
        foes = a.m.filter((p) => p.on && p.s !== me0.s).map((p) => spot(p, g));
      held++;
      let n = 0;
      a.m.forEach((p, i) => {
        if (!p.on || p.s !== me0.s || i === who) return;
        const s = spot(p, g),
          d = Math.hypot(s.x - me.x, s.y - me.y);
        if (d > 4 && d < 28 && lane(me, s, foes) > 1.5 && freedom(s, foes) > 2.5) n++;
      });
      options.push(n);
      if (n >= 2) offered++;
      const v = Math.hypot(me0.vx, me0.vz);
      if (v > 2) {
        const way = (c: number) => {
            let far = 14;
            for (const o of a.m) {
              if (!o.on || o.s === me0.s) continue;
              const dx = o.x - me0.x,
                dz = o.z - me0.z,
                along = dx * Math.cos(c) + dz * Math.sin(c),
                off = Math.abs(-dx * Math.sin(c) + dz * Math.cos(c));
              if (along > 0 && off < 1.2 + along * 0.18) far = Math.min(far, along);
            }
            for (const [w, lim, s] of [
              [Math.cos(c), 52.5, me0.x],
              [Math.sin(c), 34, me0.z],
            ] as const)
              if (Math.abs(w) > 1e-3) far = Math.min(far, (w > 0 ? lim - s : lim + s) / Math.abs(w));
            return far;
          },
          h = Math.atan2(me0.vz, me0.vx),
          mine = way(h);
        let top = 0;
        for (let j = -4; j <= 4; j++) top = Math.max(top, way(h + (j * Math.PI) / 8));
        carries++;
        room.push(mine);
        if (mine < 3 && top > 7) close++;
        if (mine > top * 0.7) intoRoom++;
      }
    }
    const side = who >= 0 ? a.m[who]!.s : -1;
    if (side >= 0) {
      const g = f.goal(side, k),
        men = a.m.filter((p) => p.on && p.s === side && !p.gk),
        def = a.m.filter((p) => p.on && p.s !== side && !p.gk);
      {
        const n = men.filter((p) => Math.hypot(p.vx, p.vz) > 4 && p.vx * g > 2.5).length,
          z = bx * g < -12 ? 0 : bx * g < 18 ? 1 : 2;
        runners.push(n);
        zone[z]!.push(n);
        behind[z]!.push(def.filter((p) => 52.5 - p.x * g < 53.5 - bx * g).length / Math.max(1, def.length));
      }
      for (const p of men)
        bunch.push(Math.min(...men.filter((o) => o !== p).map((o) => Math.hypot(o.x - p.x, o.z - p.z))));
      const bd = 52.5 - bx * g;
      if (bd < 42)
        for (const p of men) {
          const pd = 52.5 - p.x * g;
          if (pd > 26 || Math.abs(p.z) > 22) continue;
          markable++;
          const d = Math.min(...def.map((o) => Math.hypot(o.x - p.x, o.z - p.z)));
          loose.push(d);
          if (d < 3) marked++;
        }
      back += def.filter((p) => 52.5 - p.x * g < bd + 1).length / Math.max(1, def.length);
      goalside++;
    }
    if (k % 125 === 0 && k + 125 < f.n && f.live(k + 124)) {
      let path = 0,
        turn = 0,
        L: Man[] | null = null;
      const first = a.m,
        w: number[] = first.map(() => 0),
        tn: number[] = first.map(() => 0);
      for (let j = 1; j <= 25; j++) {
        const m = f.men(k + j * 5),
          p = L ?? first;
        m.forEach((o, i) => {
          if (!o.on || !p[i]!.on) return;
          w[i]! += Math.hypot(o.x - p[i]!.x, o.z - p[i]!.z);
          const v0 = Math.hypot(p[i]!.vx, p[i]!.vz),
            v1 = Math.hypot(o.vx, o.vz);
          if (v0 > 1.5 && v1 > 1.5)
            tn[i]! += Math.abs(Math.atan2(p[i]!.vx * o.vz - p[i]!.vz * o.vx, p[i]!.vx * o.vx + p[i]!.vz * o.vz));
        });
        L = m;
      }
      first.forEach((p, i) => {
        if (!p.on || !L![i]!.on || p.gk || w[i]! < 6) return;
        wander.push(Math.hypot(L![i]!.x - p.x, L![i]!.z - p.z) / w[i]!);
        turns.push((tn[i]! * 180) / Math.PI / 5);
      });
      void path;
      void turn;
    }
  }
  O["passes judged"] = String(ll.length);
  O["log likelihood a pass (higher is wiser)"] = mean(ll).toFixed(2);
  O["he finds the best man"] = pct(best, ll.length);
  O["one of the best three"] = pct(best3, ll.length);
  O["how much better the best was p50/p90"] = `${q(worse, 0.5).toFixed(2)}/${q(worse, 0.9).toFixed(2)}`;
  O["opponent within 1 m of the line"] = pct(blocked, ll.length);
  O["receiver's room m p10/50"] = `${q(free, 0.1).toFixed(1)}/${q(free, 0.5).toFixed(1)}`;
  O["free men he can reach, mean"] = mean(options).toFixed(2);
  O["at least two of them"] = pct(offered, held);
  O["room ahead when he carries m p25/50"] = `${q(room, 0.25).toFixed(1)}/${q(room, 0.5).toFixed(1)}`;
  O["carries into the open"] = pct(intoRoom, carries);
  O["carries into a man with room beside him"] = pct(close, carries);
  O["men running forward for him, mean"] = mean(runners).toFixed(2);
  O["  ball in own half/middle/last third"] = zone.map((v) => mean(v).toFixed(1)).join("/");
  O["time there"] = zone.map((v) => ((100 * v.length) / runners.length).toFixed(0)).join("/");
  O["defenders behind it, same thirds %"] = behind.map((v) => (100 * mean(v)).toFixed(0)).join("/");
  O["nearest mate m p10/50"] = `${q(bunch, 0.1).toFixed(1)}/${q(bunch, 0.5).toFixed(1)}`;
  O["attackers near goal marked under 3 m"] = pct(marked, markable);
  O["their nearest defender m p50/90"] = `${q(loose, 0.5).toFixed(1)}/${q(loose, 0.9).toFixed(1)}`;
  O["defenders behind the ball"] = pct(back, goalside);
  O["straightness over 5 s p25/50"] = `${q(wander, 0.25).toFixed(2)}/${q(wander, 0.5).toFixed(2)}`;
  O["turning while he runs deg/s p50/90"] = `${q(turns, 0.5).toFixed(0)}/${q(turns, 0.9).toFixed(0)}`;
  return O;
}
let O: Record<string, string>;
if (id === "real") {
  const S = import.meta.dir + "/",
    meta = (await Bun.file(S + "real.json").json()) as any,
    D = new Float32Array(await Bun.file(S + "real.bin").arrayBuffer()),
    nm = meta.men.length,
    C = (nm + 1) * 2 + 2,
    team = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1),
    gk = (i: number) => meta.men[i][1] === "TW";
  let s = 0,
    n = 0;
  for (let k = 0; k < 3000; k += 25)
    for (let i = 0; i < nm; i++)
      if (gk(i) && team(i) === 0 && Number.isFinite(D[k * C + i * 2]!)) {
        s += D[k * C + i * 2]!;
        n++;
      }
  const side = s / n < 0 ? 1 : -1;
  const men = (k: number): Man[] => {
    const a = Math.max(0, k - 3),
      b = Math.min(meta.frames - 1, k + 3);
    return Array.from({ length: nm }, (_, i) => ({
      x: D[k * C + i * 2]!,
      z: D[k * C + i * 2 + 1]!,
      vx: ((D[b * C + i * 2]! - D[a * C + i * 2]!) / (b - a)) * HZ || 0,
      vz: ((D[b * C + i * 2 + 1]! - D[a * C + i * 2 + 1]!) / (b - a)) * HZ || 0,
      s: team(i),
      on: Number.isFinite(D[k * C + i * 2]!),
      gk: gk(i),
    }));
  };
  O = run({
    n: meta.frames,
    live: (k) => D[k * C + C - 1] === 1,
    ball: (k) => [D[k * C + nm * 2]!, D[k * C + nm * 2 + 1]!],
    men,
    goal: (s) => (s === 0 ? side : -side),
  });
  await Bun.write((process.env.TMPDIR ?? "/tmp/") + "/decide-real.json", JSON.stringify(O));
} else {
  const { M } = (await stage(id)) as any,
    cache = new Map<number, any>(),
    g = (k: number) => {
      let r = cache.get(k);
      if (!r) {
        const m = M.at(k / HZ);
        r = {
          b: [m.ball.x, m.ball.z],
          m: m.men.map((p: any, i: number) => ({
            x: p.x,
            z: p.z,
            vx: p.vx,
            vz: p.vz,
            s: i < 11 ? 0 : 1,
            on: !m.gone[i],
            gk: i % 11 === 0,
          })),
          l: !(k / HZ > m.scene.arrives + 0.4 && k / HZ <= m.scene.end),
        };
        cache.set(k, r);
        if (cache.size > 200) cache.delete(cache.keys().next().value!);
      }
      return r;
    };
  O = run({
    n: Math.floor(M.total * HZ) - 30,
    live: (k) => g(k).l,
    ball: (k) => g(k).b,
    men: (k) => g(k).m,
    goal: (s) => (s === 0 ? 1 : -1),
  });
}
const R = await Bun.file((process.env.TMPDIR ?? "/tmp/") + "/decide-real.json")
  .json()
  .catch(() => null);
console.log("measure".padEnd(42), "real".padStart(12), id === "real" ? "" : id.padStart(12));
for (const k of Object.keys(O))
  console.log(k.padEnd(42), (R?.[k] ?? "").padStart(12), id === "real" ? "" : O[k]!.padStart(12));
