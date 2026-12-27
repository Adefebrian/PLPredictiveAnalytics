// A ball within reach and nobody moves: how men near the ball react, on a real match (Bassek et al. 2025, CC BY 4.0) and on ours, with the same code.
// Asked of every man on the pitch, 10 times a second in open play, by how near the ball is, how it moves and whose it is: how fast he goes, and whether he goes for it.
// reflex.ts <ids>   (the real side is kept in real-reflex.json)
import { stage } from "./stagelib.ts";
const HERE = import.meta.dir + "/",
  HZ = 10,
  q = (v: number[], p: number) => {
    if (!v.length) return NaN;
    const s = [...v].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
  };
type Man = { x: number; z: number; side: number; gk: boolean; on: boolean };
type Frame = { live: boolean; ball: { x: number; z: number; y: number }; men: Man[] };
export function measure(
  n: number,
  at: (k: number) => Frame,
): Record<string, { n: number; still: number; goes: number; speed: number; faces: number }> {
  const acc: Record<string, { n: number; still: number; goes: number; v: number[] }> = {},
    W = 5,
    had = new Map<number, Frame>(),
    g = (k: number) => {
      let f = had.get(k);
      if (!f) {
        f = at(k);
        had.set(k, f);
        if (had.size > 60) had.delete(had.keys().next().value!);
      }
      return f;
    };
  for (let k = W; k < n - W; k++) {
    const f = g(k),
      a = g(k - 3),
      b = g(k + 3),
      later = g(k + W);
    if (!f.live || !a.live || !b.live || !later.live) continue;
    const bv = Math.hypot(b.ball.x - a.ball.x, b.ball.z - a.ball.z) / 0.6;
    if (bv > 40) continue;
    let own = -1,
      best = 1.6;
    f.men.forEach((m, i) => {
      if (m.on) {
        const d = Math.hypot(m.x - f.ball.x, m.z - f.ball.z);
        if (d < best) {
          best = d;
          own = i;
        }
      }
    });
    f.men.forEach((m, i) => {
      if (!m.on || m.gk || i === own) return;
      const d = Math.hypot(m.x - f.ball.x, m.z - f.ball.z);
      if (d > 10) return;
      const p = a.men[i]!,
        r = b.men[i]!,
        l = later.men[i]!;
      if (!p.on || !r.on || !l.on) return;
      const v = Math.hypot(r.x - p.x, r.z - p.z) / 0.6;
      if (v > 11) return;
      const gone = d - Math.hypot(l.x - f.ball.x, l.z - f.ball.z),
        who =
          own >= 0
            ? f.men[own]!.side === m.side
              ? "his side has it"
              : "the other side has it"
            : bv > 6
              ? "ball on its way"
              : "loose ball",
        band = d < 2.5 ? "under 2.5 m" : d < 5 ? "2.5 to 5 m" : "5 to 10 m",
        key = `${who}, ${band}`,
        c = (acc[key] ??= { n: 0, still: 0, goes: 0, v: [] });
      c.n++;
      if (v < 0.7) c.still++;
      if (gone > 0.6) c.goes++;
      c.v.push(v);
    });
  }
  return Object.fromEntries(
    Object.entries(acc).map(([k, c]) => [
      k,
      { n: c.n, still: c.still / c.n, goes: c.goes / c.n, speed: q(c.v, 0.5), faces: q(c.v, 0.9) },
    ]),
  );
}
/** After the ball is struck or turned aside within 12 metres of him: how much his own speed and direction have changed 0.3, 0.6 and 0.9 seconds later, in m/s, against the same man at any other moment. */
export function answers(n: number, at: (k: number) => Frame): Record<string, number[]> {
  const out: Record<string, number[][]> = {},
    had = new Map<number, Frame>(),
    g = (k: number) => {
      let f = had.get(k);
      if (!f) {
        f = at(k);
        had.set(k, f);
        if (had.size > 60) had.delete(had.keys().next().value!);
      }
      return f;
    },
    vel = (k: number, i: number) => {
      const a = g(k - 1).men[i]!,
        b = g(k + 1).men[i]!;
      return a.on && b.on ? [(b.x - a.x) * 5, (b.z - a.z) * 5] : null;
    };
  let last = -99;
  for (let k = 6; k < n - 14; k++) {
    const f = g(k);
    if (!f.live || !g(k + 10).live || !g(k - 4).live) continue;
    const b0 = g(k - 2).ball,
      b2 = g(k + 2).ball,
      before = [(f.ball.x - b0.x) * 5, (f.ball.z - b0.z) * 5],
      after = [(b2.x - f.ball.x) * 5, (b2.z - f.ball.z) * 5],
      turn = Math.hypot(after[0]! - before[0]!, after[1]! - before[1]!);
    const hit = turn > 8 && Math.hypot(after[0]!, after[1]!) > 8 && k - last > 6;
    if (hit) last = k;
    else if (k % 7) continue;
    let own = -1,
      best = 2;
    f.men.forEach((m, i) => {
      const d = Math.hypot(m.x - f.ball.x, m.z - f.ball.z);
      if (m.on && d < best) {
        best = d;
        own = i;
      }
    });
    f.men.forEach((m, i) => {
      if (!m.on || m.gk || i === own || Math.hypot(m.x - f.ball.x, m.z - f.ball.z) > 12) return;
      const v = vel(k, i);
      if (!v || Math.hypot(v[0]!, v[1]!) > 11) return;
      const r = [3, 6, 9].map((d) => {
        const w = vel(k + d, i);
        return w ? Math.hypot(w[0]! - v[0]!, w[1]! - v[1]!) : NaN;
      });
      if (r.some((x) => !(x < 9))) return;
      (out[hit ? "ball struck near him" : "any other moment"] ??= []).push(r);
    });
  }
  return Object.fromEntries(
    Object.entries(out).map(([k, l]) => [
      k,
      [
        ...[0, 1, 2].map((c) =>
          q(
            l.map((r) => r[c]!),
            0.5,
          ),
        ),
        l.filter((r) => r[2]! < 0.6).length / l.length,
      ],
    ]),
  );
}
if (import.meta.main) {
  const kept = Bun.file(HERE + "real-reflex.json"),
    args = (process.argv[2] ?? "2645363").split(",");
  if (args[0] === "real") {
    const meta = (await Bun.file(HERE + "real.json").json()) as any,
      D = new Float32Array(await Bun.file(HERE + "real.bin").arrayBuffer()),
      nm = meta.men.length,
      C = (nm + 1) * 2 + 2,
      b = nm * 2,
      side = (i: number) => (meta.men[i][0] === meta.men[0][0] ? 0 : 1);
    const at = (j: number): Frame => {
        const k = Math.round(j * 2.5);
        return {
          live: D[k * C + C - 1] === 1,
          ball: { x: D[k * C + b]!, z: D[k * C + b + 1]!, y: 0 },
          men: Array.from({ length: nm }, (_, i) => ({
            x: D[k * C + i * 2]!,
            z: D[k * C + i * 2 + 1]!,
            side: side(i),
            gk: meta.men[i][1] === "TW",
            on: Number.isFinite(D[k * C + i * 2]!),
          })),
        };
      },
      N = Math.floor(meta.frames / 2.5) - 2;
    await Bun.write(kept, JSON.stringify({ rows: measure(N, at), answers: answers(N, at) }));
    args.shift();
  }
  const real = await kept.json(),
    cols: [string, any][] = [["real", real]];
  for (const id of args) {
    const { M } = (await stage(id)) as any,
      dead = (M.acts as any[]).flatMap((a, k) =>
        a.by === "still"
          ? [[(M.acts[k - 1]?.free ?? 0) + 0.3, a.free]]
          : a.by === "new"
            ? [[(M.acts[k - 1]?.free ?? 0) + 0.6, a.recv + 0.3]]
            : [],
      ),
      at = (k: number): Frame => {
        const t = k / HZ,
          m = M.at(t);
        return {
          live:
            !(t > m.scene.arrives + 0.4 && t <= m.scene.end) &&
            !(m.scene.foul && t > m.scene.shot + 0.4) &&
            t < M.total - 12 &&
            !dead.some(([a, z]: any) => t > a && t < z),
          ball: { x: m.ball.x, z: m.ball.z, y: 0 },
          men: m.men.map((p: any, i: number) => ({
            x: p.x,
            z: p.z,
            side: i < 11 ? 0 : 1,
            gk: i % 11 === 0,
            on: !m.gone[i],
          })),
        };
      },
      N = Math.floor(M.total * HZ) - 12;
    cols.push([id, { rows: measure(N, at), answers: answers(N, at) }]);
  }
  console.log("standing still (under 0.7 m/s) | goes for it | median speed, fast tenth".padEnd(48));
  for (const k of Object.keys(real.rows).sort())
    console.log(
      k.padEnd(40),
      cols
        .map(([, c]) => {
          const r = c.rows[k];
          return (
            r
              ? `${(100 * r.still).toFixed(0)}% ${(100 * r.goes).toFixed(0)}% ${r.speed.toFixed(1)} ${r.faces.toFixed(1)} /${r.n}`
              : "-"
          ).padStart(26);
        })
        .join(""),
    );
  console.log("change of his run after 0.3, 0.6, 0.9 s | no answer at all");
  for (const k of ["ball struck near him", "any other moment"])
    console.log(
      k.padEnd(40),
      cols
        .map(([, c]) => {
          const r = c.answers[k];
          return `${r[0].toFixed(2)} ${r[1].toFixed(2)} ${r[2].toFixed(2)} ${(100 * r[3]).toFixed(0)}%`.padStart(26);
        })
        .join(""),
    );
}
