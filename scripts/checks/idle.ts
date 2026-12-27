// every spell in which the ball lies still for a second or more, grouped by what came before and what comes next
import { stage } from "./stagelib.ts";
for (const id of (process.argv[2] ?? "2645363").split(",")) {
  const { M } = (await stage(id)) as any,
    G = new Map<string, { n: number; s: number; ex: string[] }>();
  let p: any = null,
    from = -1;
  const end = (t: number) => {
    if (from < 0) return;
    const d = t - from;
    if (d >= 0.8) {
      const mid = (from + t) / 2,
        k = M.acts.findLastIndex((a: any) => a.recv <= mid),
        a = M.acts[k],
        b = M.acts[k + 1],
        s = M.at(mid).scene,
        sc = mid > s.arrives ? `after ${s.ev.type}${s.saved ? " saved" : ""}` : `in ${s.kind}`,
        key = `${a?.by}/${a?.out} (${mid < (a?.free ?? 0) ? "held" : "gone"}) then ${b?.by}/${b?.out} | ${sc}`,
        g = G.get(key) ?? { n: 0, s: 0, ex: [] };
      g.n++;
      g.s += d;
      g.ex.push(`${from.toFixed(0)}+${d.toFixed(1)}`);
      G.set(key, g);
    }
    from = -1;
  };
  for (let t = 0; t < M.total; t += 0.1) {
    if (M.next(t, 0.001) > t + 0.01) {
      end(t);
      p = null;
      continue;
    }
    const b = M.at(t).ball,
      v = p ? Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z) * 10 : 9;
    p = { ...b };
    if (v < 0.6) {
      if (from < 0) from = t;
    } else end(t);
  }
  end(M.total);
  console.log(id, "total", M.total.toFixed(0));
  for (const [k, g] of [...G].sort((a, b) => b[1].s - a[1].s).slice(0, 16))
    console.log(
      `  ${g.s.toFixed(0).padStart(4)} s in ${String(g.n).padStart(2)}  ${k}  e.g. ${g.ex.slice(0, 3).join(" ")}`,
    );
}
