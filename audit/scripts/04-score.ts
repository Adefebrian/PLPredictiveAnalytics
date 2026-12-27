// Accuracy of the walk-forward forecasts, scored outside the engine.
// Run: bun audit/scripts/04-score.ts > audit/results/04-score.txt
import { boot, ci, csv, dump, forecast, loss, mean, name, res, sum, week, grid, type F, type M } from "./lib.ts";
const base = await dump("base"),
  open = await dump("open-base");
// 0. My grid against the engine's own numbers.
{
  let d = 0,
    e = 0;
  for (const m of base) {
    const f = forecast(m.v2h, m.v2a, m.rho, m.width);
    d = Math.max(d, Math.abs(f.p[0] - m.p1), Math.abs(f.p[1] - m.px), Math.abs(f.p[2] - m.p2));
    e = Math.max(e, Math.abs(f.g[Math.min(m.hg, 10)][Math.min(m.ag, 10)] - m.exact));
  }
  console.log(
    `own grid against the engine's on ${base.length} matches: largest gap in 1X2 ${d.toExponential(1)}, in the chance of the real score ${e.toExponential(1)}`,
  );
}
{
  const o = new Map(open.map((m) => [name(m), m]));
  let d = 0,
    n = 0;
  for (const m of base) {
    const x = o.get(name(m));
    if (x && m.season <= 2023) {
      n++;
      d = Math.max(d, Math.abs(x.v2h - m.v2h), Math.abs(x.v2a - m.v2a));
    }
  }
  console.log(
    `the two labs agree up to 2023/24 (release lab and exam lab): ${n} matches, largest gap in log rate ${d.toExponential(1)}`,
  );
}

// 1. Baselines built here from earlier rows only.
type Say = Map<M, F>;
const all = [...base.filter((m) => m.land === 0), ...open.filter((m) => m.land >= 2)];
const byLeague = new Map<string, M[]>();
for (const m of all) {
  const k = `${m.land}/${m.comp}`;
  (byLeague.get(k) ?? byLeague.set(k, []).get(k)!).push(m);
}
byLeague.forEach((v) => v.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));
const rates: Say = new Map(),
  plain: Say = new Map();
for (const v of byLeague.values()) {
  for (const s of new Set(v.map((m) => m.season))) {
    const past = v.filter((m) => m.season < s && m.season >= s - 5);
    if (past.length < 300) continue;
    const f = [0, 1, 2].map((k) => past.filter((m) => res(m) === k).length / past.length) as [number, number, number];
    const g = grid(mean(past.map((m) => m.hg)), mean(past.map((m) => m.ag)), 0);
    for (const m of v) if (m.season === s) rates.set(m, { p: f, g });
  }
  // Attack and defence by iterative scaling: matches of the last three years, half weight after 390 days (Dixon and Coles 1997), two average matches of prior.
  const day = (d: string) => Date.parse(d) / 864e5;
  for (let i = 0; i < v.length;) {
    let j = i;
    while (j < v.length && v[j].date === v[i].date) j++;
    if (v[i].season >= 2024) {
      const t = day(v[i].date),
        past = v.slice(0, i).filter((m) => day(m.date) > t - 1095);
      if (past.length > 200) {
        const w = past.map((m) => 0.5 ** ((t - day(m.date)) / 390)),
          id = new Map<string, number>();
        for (const m of [...past, ...v.slice(i, j)])
          for (const c of [m.home, m.away]) if (!id.has(c)) id.set(c, id.size);
        const n = id.size,
          A = Array(n).fill(1),
          D = Array(n).fill(1);
        let mh = 1.5,
          ma = 1.2;
        const h = past.map((m) => id.get(m.home)!),
          a = past.map((m) => id.get(m.away)!);
        for (let it = 0; it < 25; it++) {
          let gh = 0,
            eh = 0,
            ga = 0,
            ea = 0;
          const g1 = Array(n).fill(2 * 1.35),
            e1 = Array(n).fill(2 * 1.35),
            g2 = Array(n).fill(2 * 1.35),
            e2 = Array(n).fill(2 * 1.35);
          past.forEach((m, k) => {
            gh += w[k] * m.hg;
            eh += w[k] * A[h[k]] * D[a[k]];
            ga += w[k] * m.ag;
            ea += w[k] * A[a[k]] * D[h[k]];
          });
          mh = gh / eh;
          ma = ga / ea;
          past.forEach((m, k) => {
            g1[h[k]] += w[k] * m.hg;
            e1[h[k]] += w[k] * mh * D[a[k]];
            g1[a[k]] += w[k] * m.ag;
            e1[a[k]] += w[k] * ma * D[h[k]];
          });
          for (let c = 0; c < n; c++) A[c] = g1[c] / e1[c];
          past.forEach((m, k) => {
            g2[a[k]] += w[k] * m.hg;
            e2[a[k]] += w[k] * mh * A[h[k]];
            g2[h[k]] += w[k] * m.ag;
            e2[h[k]] += w[k] * ma * A[a[k]];
          });
          for (let c = 0; c < n; c++) D[c] = g2[c] / e2[c];
        }
        for (const m of v.slice(i, j)) {
          const x = id.get(m.home)!,
            y = id.get(m.away)!;
          plain.set(m, forecast(Math.log(mh * A[x] * D[y]), Math.log(ma * A[y] * D[x]), 0));
        }
      }
    }
    i = j;
  }
}
const mk = (h: string, a: string, r?: string): Say =>
  new Map(all.map((m) => [m, forecast(m[h], m[a], r ? m[r] : -0.05)]));
const v2: Say = new Map(all.map((m) => [m, forecast(m.v2h, m.v2a, m.rho, m.width)])),
  v0 = mk("v0h", "v0a", "v0rho"),
  v1 = mk("v1h", "v1a"),
  noTrees: Say = new Map(all.map((m) => [m, forecast(m.ctxh, m.ctxa, m.rho, m.width)]));

// 2. Market chances, both files give margin-free probabilities; rescaled to one.
const reg: any[] = await Bun.file(new URL("../../data/clubs.json", import.meta.url).pathname).json();
const odds = async (f: string) => {
  const o = new Map<string, Record<string, string>>();
  for (const r of await csv(f)) o.set(`${r.date_uk}/${r.home_goals}-${r.away_goals}/${r.home_team.slice(0, 3)}`, r);
  return o;
};
const mark = new Map([
  ...(await odds("data/raw/odds-2526/premier_league_2025_26_closing_odds.csv")),
  ...(await odds("data/raw/odds-2627/premier_league_2026_27_odds.csv")),
]);
const market = (when: string): Say => {
  const s: Say = new Map();
  let miss = 0;
  for (const m of all)
    if (m.land === 0 && m.comp === 0 && m.season >= 2025) {
      const alias: Record<string, string> = { "Wolverhampton Wanderers": "Wol", "Nottingham Forest": "Not" };
      const r = mark.get(`${m.date}/${m.hg}-${m.ag}/${alias[m.home] ?? m.home.slice(0, 3)}`);
      if (!r) {
        miss++;
        if (miss < 4) console.log("no price for", m.date, m.home, m.away);
        continue;
      }
      const p = ["home", "draw", "away"].map((k) => Number(r[`${when}_${k}_prob`])),
        t = sum(p);
      if (!(t > 0.9)) {
        miss++;
        continue;
      }
      s.set(m, { p: p.map((x) => x / t) as any, g: [] });
    }
  console.log(`market, ${when}: ${s.size} matches with a price, ${miss} without`);
  return s;
};
const close = market("close"),
  opening = market("open");

// 3. The sets.
const sets: [string, (m: M) => boolean][] = [
  ["Premier League 2026/27 to 20 December (unseen)", (m) => m.land === 0 && m.comp === 0 && m.season === 2026],
  ["Championship 2026/27 to 20 December (unseen)", (m) => m.land === 0 && m.comp === 1 && m.season === 2026],
  ["Both English divisions 2026/27 (unseen)", (m) => m.land === 0 && m.season === 2026],
  ["Premier League 2025/26 (first exam, already used)", (m) => m.land === 0 && m.comp === 0 && m.season === 2025],
  ["Championship 2025/26 (first exam, already used)", (m) => m.land === 0 && m.comp === 1 && m.season === 2025],
  ["Both English divisions 2025/26 (first exam, already used)", (m) => m.land === 0 && m.season === 2025],
  ["Premier League, both seasons", (m) => m.land === 0 && m.comp === 0 && m.season >= 2025],
  ["Championship, both seasons", (m) => m.land === 0 && m.comp === 1 && m.season >= 2025],
  ["England, both seasons", (m) => m.land === 0 && m.season >= 2025],
  [
    "Spain, Germany, Italy, France 2024/25 and 2025/26 (second exam, already used)",
    (m) => m.land >= 2 && m.season >= 2024,
  ],
  ["All of the above together", (m) => m.season >= 2025 || (m.land >= 2 && m.season >= 2024)],
  [
    "England, development seasons 2012/13 to 2024/25 (settings were chosen here)",
    (m) => m.land === 0 && m.outer && m.season <= 2024,
  ],
  [
    "All five countries, development seasons from 2008/09 (settings were chosen here)",
    (m) => m.outer && m.season <= (m.land === 0 ? 2024 : 2023),
  ],
];
const list: [string, Say][] = [
  ["v2, released", v2],
  ["v2 without trees", noTrees],
  ["v1", v1],
  ["v0, Dixon-Coles", v0],
  ["my plain Poisson", plain],
  ["base rates", rates],
  ["market closing", close],
  ["market opening", opening],
];
for (const [title, on] of sets) {
  const s = all.filter(on);
  if (!s.length) continue;
  console.log(
    `\n## ${title}: ${s.length} matches, ${s.map((m) => m.date).sort()[0]} to ${s
      .map((m) => m.date)
      .sort()
      .at(-1)}, ${new Set(s.map(week)).size} league weeks`,
  );
  console.log(
    "| Forecast | n | exact score | 1X2 log loss | Brier | RPS |  v2 minus it: exact score | v2 minus it: 1X2 log loss | v2 minus it: Brier | v2 minus it: RPS |\n|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const [n, say] of list) {
    const v = s.filter((m) => say.has(m));
    if (v.length < 50 || (n !== "v2, released" && v.length < s.length * 0.9 && !n.startsWith("market"))) continue;
    const L = (x: Say, k: "log" | "brier" | "rps" | "exact") => v.map((m) => loss[k](x.get(m)!, m));
    const hasGrid = say.get(v[0])!.g.length > 0,
      g = v.map(week);
    const d = (k: "log" | "brier" | "rps" | "exact") =>
      (k === "exact" && !hasGrid) || n === "v2, released"
        ? ""
        : ci(
            boot(
              L(v2, k).map((x, i) => x - L2[k][i]),
              g,
            ),
          );
    const L2 = {
      log: L(say, "log"),
      brier: L(say, "brier"),
      rps: L(say, "rps"),
      exact: hasGrid ? L(say, "exact") : [],
    };
    console.log(
      `| ${n} | ${v.length} | ${hasGrid ? mean(L2.exact).toFixed(5) : ""} | ${mean(L2.log).toFixed(5)} | ${mean(L2.brier).toFixed(5)} | ${mean(L2.rps).toFixed(5)} | ${d("exact")} | ${d("log")} | ${d("brier")} | ${d("rps")} |`,
    );
  }
}
