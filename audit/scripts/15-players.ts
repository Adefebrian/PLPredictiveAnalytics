// Start chances and the races for most goals and assists, against what happened (Transfermarkt line-ups, Premier League; races in five leagues).
// Run: bun audit/scripts/15-players.ts > audit/results/15-players.txt
import { boot, calibrate, ci, csv, exactShare, mean, sum } from "./lib.ts";
const bins = (p: number[], y: number[], g: string[], e: number[]) => {
  for (let i = 0; i < e.length - 1; i++) {
    const ix = p.map((_, j) => j).filter((j) => p[j] >= e[i] && p[j] < e[i + 1]);
    if (ix.length < 10) continue;
    const b = boot(
        ix.map((j) => y[j]),
        ix.map((j) => g[j]),
        1000,
      ),
      m = mean(ix.map((j) => p[j]));
    console.log(
      `    said ${m.toFixed(3)} happened ${ci(b, 3, false)} n ${ix.length}${m < b[1] || m > b[2] ? " *" : ""}`,
    );
  }
};
const s = (await csv("audit/results/dumps/starts.csv")).map((r) => ({
  season: +r.season,
  g: r.block,
  keeper: r.keeper === "1",
  ahead: +r.ahead,
  missed: +r.missed,
  share: +r.share,
  p: +r.p,
  y: +r.started,
  q: +r.enter,
  z: +r.played,
}));
console.log(
  `start chances: ${s.length} cases, Premier League seasons ${Math.min(...s.map((r) => r.season))} to ${Math.max(...s.map((r) => r.season))}; learned on seasons before 2019; intervals resample the case blocks of the engine`,
);
const E = [0, 0.05, 0.2, 0.4, 0.6, 0.8, 0.9, 1.01];
for (const [t, on] of [
  ["next two matches, 2019/20 to 2024/25", (r: any) => r.ahead < 3 && r.season < 2025],
  ["next two matches, 2025/26", (r: any) => r.ahead < 3 && r.season === 2025],
  ["4 to 15 matches ahead, all seasons", (r: any) => r.ahead >= 3],
  ["regulars absent last time, next two matches", (r: any) => r.ahead < 3 && r.missed > 0 && r.share > 0.4],
] as [string, (r: any) => boolean][]) {
  const v = s.filter(on),
    [a, b] = calibrate(
      v.map((r) => Math.min(Math.max(r.p, 1e-5), 1 - 1e-5)),
      v.map((r) => r.y),
    );
  console.log(
    `  ${t}: n ${v.length}, said ${mean(v.map((r) => r.p)).toFixed(4)}, happened ${ci(
      boot(
        v.map((r) => r.y),
        v.map((r) => r.g),
        1000,
      ),
      4,
      false,
    )}, slope ${b.toFixed(3)}, intercept ${a.toFixed(3)}`,
  );
  bins(
    v.map((r) => r.p),
    v.map((r) => r.y),
    v.map((r) => r.g),
    E,
  );
}
const r = await csv("audit/results/dumps/races.csv");
const WHEN = ["", "1 November", "26 December", "1 March"];
for (const what of ["goals", "assists"]) {
  const v = r.filter((x) => x.what === what);
  const races = new Map<string, typeof v>();
  for (const x of v) {
    const k = `${x.group}/${x.stamp}`;
    (races.get(k) ?? races.set(k, []).get(k)!).push(x);
  }
  const groups = new Set(v.map((x) => x.group)).size;
  console.log(
    `\nmost ${what}: ${races.size} races in ${groups} league seasons, ${Math.min(...v.map((x) => +x.season))} to ${Math.max(...v.map((x) => +x.season))}`,
  );
  // The formula splits a shared top between the men who share it, so the like-for-like score splits it too.
  for (const st of ["1", "2", "3"]) {
    const k = [...races].filter(([q]) => q.endsWith("/" + st)).map(([, x]) => x);
    const d = k.map((x) => {
      const n = x.filter((m) => m.top === "1").length || 1,
        f = x.filter((m) => m.ahead === "1");
      return { p: sum(f.map((m) => +m.p)), y: sum(f.map((m) => +m.top)) / n, g: x[0].group, n };
    });
    console.log(
      `  ${WHEN[+st]}, shared tops split: leader so far given ${mean(d.map((x) => x.p)).toFixed(3)}, got ${mean(d.map((x) => x.y)).toFixed(3)}, got minus given ${ci(
        boot(
          d.map((x) => x.y - x.p),
          d.map((x) => x.g),
        ),
        3,
      )}; tops shared in ${d.filter((x) => x.n > 1).length} of ${d.length}`,
    );
  }
  for (const st of ["1", "2", "3"]) {
    const w = v.filter((x) => x.stamp === st),
      k = [...races].filter(([q]) => q.endsWith("/" + st)).map(([, x]) => x);
    const lead = k.map((x) => {
      const f = x.filter((m) => m.ahead === "1");
      return { p: sum(f.map((m) => +m.p)), y: +f.some((m) => m.top === "1"), g: x[0].group };
    });
    const fav = k.map((x) => {
      const f = x.reduce((a, b) => (+b.p > +a.p ? b : a));
      return { p: +f.p, y: +f.top };
    });
    const kx = sum(lead.map((x) => x.y)),
      kf = sum(fav.map((x) => x.y)),
      ce = exactShare(kx, lead.length),
      cf = exactShare(kf, fav.length);
    console.log(
      `  ${WHEN[+st]}: leader so far given ${mean(lead.map((x) => x.p)).toFixed(3)}, finished top ${(kx / lead.length).toFixed(3)} [${ce.map((c) => c.toFixed(3)).join(", ")}]; favourite given ${mean(fav.map((x) => x.p)).toFixed(3)}, won ${(kf / fav.length).toFixed(3)} [${cf.map((c) => c.toFixed(3)).join(", ")}] (n ${k.length})`,
    );
    if (st === "2")
      bins(
        w.map((x) => +x.p),
        w.map((x) => +x.top),
        w.map((x) => x.group),
        [0, 0.01, 0.05, 0.15, 0.3, 0.5, 0.7, 1.01],
      );
  }
}
