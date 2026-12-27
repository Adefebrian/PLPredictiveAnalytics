// Do two bodies ever stand in the same place? Counts how long any two men are closer than their bodies allow. apart.ts <ids> [list]
import { stage } from "./stagelib.ts";
const list = process.argv.includes("list");
let all = 0,
  bad = 0,
  runs = 0;
const least: [number, string][] = [];
for (const id of process.argv[2]!.split(",")) {
  const { M } = (await stage(id)) as any,
    last = new Map<string, { from: number; to: number; min: number; at: number; a: number; b: number }>(),
    H = 0.05;
  let near = 0,
    n = 0;
  for (let t = 0.5; t < M.total - 1; t += H) {
    const m = M.at(t).men;
    n++;
    for (let a = 0; a < 22; a++)
      for (let b = a + 1; b < 22; b++) {
        const x = m[a].x - m[b].x;
        if (x > 0.45 || x < -0.45) continue;
        const g = Math.hypot(x, m[a].z - m[b].z);
        if (g >= 0.42) continue;
        near++;
        const key = `${a}-${b}`,
          l = last.get(key);
        if (l && t - l.to < 0.3) {
          l.to = t;
          if (g < l.min) {
            l.min = g;
            l.at = t;
          }
        } else {
          if (l) push(l);
          last.set(key, { from: t, to: t, min: g, at: t, a, b });
        }
      }
  }
  function push(l: any) {
    runs++;
    const down = M.downs.some(
        (d: any) => (d.who === l.a || d.who === l.b) && l.at > d.at - 1.2 && l.at < d.until + 0.5,
      ),
      kind =
        M.duels.find((d: any) => (d.i === l.a || d.i === l.b) && Math.abs(d.t - l.at) < 1)?.kind ??
        (down ? "fall" : "none");
    least.push([
      l.min,
      `${id} ${l.at.toFixed(2)} minute ${M.minuteAt(l.at).toFixed(0)} men ${l.a} ${l.b} ${l.min.toFixed(2)} m for ${(l.to - l.from + H).toFixed(2)} s | ${kind}${M.lined?.some((x: any) => l.at > x.from - 1 && l.at < x.to + 1) ? " wall" : ""}`,
    ]);
  }
  for (const l of last.values()) push(l);
  all += n;
  bad += near;
}
least.sort((a, b) => a[0] - b[0]);
console.log(
  `${runs} times two men are under 0.42 m apart, ${((100 * bad) / all).toFixed(2)}% of the moments; kinds ${Object.entries(
    least.reduce(
      (o, [, s]) => {
        const k = s.split("| ")[1]!;
        o[k] = (o[k] ?? 0) + 1;
        return o;
      },
      {} as Record<string, number>,
    ),
  )
    .map(([k, v]) => `${k} ${v}`)
    .join(", ")}`,
);
for (const [, s] of least.slice(0, list ? 60 : 6)) console.log(s);
