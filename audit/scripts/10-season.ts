// The season chances rebuilt from nothing but the published score grids and the real table: each remaining match drawn
// on its own, strengths held fixed. The gap to the published chances is what the engine adds for doubt about strengths.
// Run: bun audit/scripts/10-season.ts > audit/results/10-season.txt
import { csv, mean, rng, ROOT, sum } from "./lib.ts";
const read = async (f: string) => JSON.parse(await Bun.file(ROOT + f).text());
const [fx, season] = await Promise.all([read("data/forecast/v2/fixtures.json"), read("data/forecast/v2/season.json")]);
const table = await csv("data/raw/nightly/table.csv"),
  SIMS = 400_000,
  r = rng(20261226);
for (const comp of ["Premier League", "Championship"]) {
  const rows = table.filter((t) => t.competition === comp),
    names = rows.map((t) => t.club),
    n = names.length,
    pl = comp === "Premier League";
  // Own table from the played results, checked against the file.
  const P = Array(n).fill(0),
    GD = Array(n).fill(0),
    GF = Array(n).fill(0);
  const at = (s: string) => {
    const i = names.indexOf(s);
    if (i < 0) throw Error(s);
    return i;
  };
  const slug = new Map(season.clubs.map((c: any) => [c.slug, c]));
  const fname = (s: string) =>
    names.find(
      (x) =>
        x === s ||
        x
          .toLowerCase()
          .replace(/&/g, "and")
          .replace(/[^a-z]+/g, "-") === s,
    ) ?? s;
  for (const f of fx)
    if (f.competition === comp && f.status === "played") {
      const h = at(fname(f.home)),
        a = at(fname(f.away)),
        x = f.score.home,
        y = f.score.away;
      P[h] += x > y ? 3 : x === y ? 1 : 0;
      P[a] += y > x ? 3 : x === y ? 1 : 0;
      GD[h] += x - y;
      GD[a] += y - x;
      GF[h] += x;
      GF[a] += y;
    }
  let wrong = 0;
  rows.forEach((t, i) => {
    P[i] -= Number(t.points_deducted);
    if (P[i] !== Number(t.points) || GD[i] !== Number(t.goal_difference)) wrong++;
  });
  const left = fx
    .filter((f: any) => f.competition === comp && f.status === "scheduled")
    .map((f: any) => {
      const c: number[] = [],
        hh: number[] = [],
        aa: number[] = [];
      let s = 0;
      f.forecast.grid.forEach((q: number[], h: number) =>
        q.forEach((p, a) => {
          s += p;
          c.push(s);
          hh.push(h);
          aa.push(a);
        }),
      );
      return { h: at(fname(f.home)), a: at(fname(f.away)), c, hh, aa, s };
    });
  const ev = names.map(
      () =>
        ({ title: 0, top4: 0, top6: 0, automatic_promotion: 0, playoffs: 0, relegation: 0 }) as Record<string, number>,
    ),
    pts = names.map(() => [] as number[]);
  const p = new Int32Array(n),
    d = new Int32Array(n),
    g = new Int32Array(n),
    ix = names.map((_, i) => i),
    key = new Float64Array(n);
  for (let k = 0; k < SIMS; k++) {
    for (let i = 0; i < n; i++) {
      p[i] = P[i];
      d[i] = GD[i];
      g[i] = GF[i];
    }
    for (const m of left) {
      const u = r() * m.s;
      let lo = 0,
        hi = m.c.length - 1;
      while (lo < hi) {
        const q = (lo + hi) >> 1;
        if (m.c[q] >= u) hi = q;
        else lo = q + 1;
      }
      const x = m.hh[lo],
        y = m.aa[lo];
      if (x > y) p[m.h] += 3;
      else if (x === y) {
        p[m.h]++;
        p[m.a]++;
      } else p[m.a] += 3;
      d[m.h] += x - y;
      d[m.a] += y - x;
      g[m.h] += x;
      g[m.a] += y;
    }
    for (let i = 0; i < n; i++) {
      key[i] = p[i] * 1e7 + (d[i] + 500) * 1e3 + g[i] + r() * 0.5;
      if (k < 100_000) pts[i].push(p[i]);
    }
    ix.sort((a, b) => key[b] - key[a]);
    ev[ix[0]].title++;
    for (let i = n - 3; i < n; i++) ev[ix[i]].relegation++;
    if (pl) {
      for (let i = 0; i < 6; i++) {
        if (i < 4) ev[ix[i]].top4++;
        ev[ix[i]].top6++;
      }
    } else {
      ev[ix[0]].automatic_promotion++;
      ev[ix[1]].automatic_promotion++;
      for (let i = 2; i < 8; i++) ev[ix[i]].playoffs++;
    }
  }
  console.log(
    `\n## ${comp}: ${left.length} matches to play, ${SIMS} seasons drawn here; table rebuilt from played matches, ${wrong} clubs differ from table.csv`,
  );
  const q = (v: number[], x: number) => {
    const s = [...v].sort((a, b) => a - b);
    return s[Math.floor(x * s.length)];
  };
  const evs = pl ? ["title", "top4", "top6", "relegation"] : ["title", "automatic_promotion", "playoffs", "relegation"];
  const gaps: Record<string, number[]> = {};
  console.log(
    `| Club | mean points published, mine | 90% range published, mine | ${evs.map((e) => `${e} published, mine`).join(" | ")} |\n|---|---|---|${evs.map(() => "---").join("|")}|`,
  );
  const widths: number[][] = [];
  rows.forEach((t, i) => {
    const c: any =
      season.clubs.find((c: any) => c.competition === comp && fname(c.club ?? c.name ?? c.slug) === names[i]) ??
      slug.get(
        names[i]
          .toLowerCase()
          .replace(/&/g, "and")
          .replace(/[^a-z]+/g, "-"),
      );
    if (!c) throw Error("no season row for " + names[i]);
    const lo = q(pts[i], 0.05),
      hi = q(pts[i], 0.95);
    widths.push([c.points.p95 - c.points.p05, hi - lo]);
    console.log(
      `| ${names[i]} | ${c.points.mean.toFixed(2)}, ${mean(pts[i]).toFixed(2)} | ${c.points.p05} to ${c.points.p95}, ${lo} to ${hi} | ${evs
        .map((e) => {
          const a = c.events[e].p,
            b = ev[i][e] / SIMS;
          (gaps[e] ??= []).push(a - b);
          return `${a.toPrecision(3)}, ${b.toPrecision(3)}`;
        })
        .join(" | ")} |`,
    );
  });
  console.log(
    `published ranges are ${mean(widths.map((w) => w[0])).toFixed(1)} points wide on average, with fixed strengths ${mean(widths.map((w) => w[1])).toFixed(1)}`,
  );
  for (const e of evs) {
    const v = gaps[e];
    console.log(
      `${e}: published minus fixed-strength, mean absolute ${(100 * mean(v.map(Math.abs))).toFixed(2)} points, largest ${(100 * v.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))).toFixed(2)} points; sum of published ${sum(season.clubs.filter((c: any) => c.competition === comp).map((c: any) => c.events[e].p)).toFixed(5)}`,
    );
  }
}
{
  const c = season.clubs
    .flatMap((c: any) =>
      Object.entries(c.events).map(([e, v]: any) => ({ w: (v.hi - v.lo) / 2, p: v.p, e, c: c.slug })),
    )
    .filter((x: any) => x.p > 0.001 && x.p < 0.999);
  const over = c.map((x: any) => x.w / (1.96 * Math.sqrt((x.p * (1 - x.p)) / 1e6)));
  console.log(
    `\nsimulation error at 1,000,000 seasons: plain counting gives at most +-${(196 * Math.sqrt(0.25 / 1e6)).toFixed(3)} points (chance 0.5); published half-widths, largest ${(100 * Math.max(...c.map((x: any) => x.w))).toFixed(3)} points, ${mean(over).toFixed(2)} times plain counting on average over ${c.length} chances`,
  );
}
