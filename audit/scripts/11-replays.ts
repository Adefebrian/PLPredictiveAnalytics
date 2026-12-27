// Past seasons forecast again from the same dates, scored on final tables. 4,000 simulated seasons each.
// "released" draws doubtful strengths, "frozen" holds the best guess fixed. Real order: points, goal difference, goals.
// Run: bun audit/scripts/11-replays.ts > audit/results/11-replays.txt
import { boot, calibrate, ci, dump, mean, rng, sum, exactShare } from "./lib.ts";
import { existsSync } from "node:fs";
const L = ["England", "England 98-11", "Spain", "Germany", "Italy", "France"],
  WHEN = ["before the season", "1 November", "26 December", "1 March"];
const rel = await dump("replays-release"),
  here = new URL("../results/dumps/", import.meta.url).pathname;
const opn = existsSync(here + "replays-open.csv") ? await dump("replays-open") : [];
const key = (r: any) => `${r.land}/${r.comp}/${r.season}`,
  seen = new Set(rel.map(key));
const all: any[] = [...rel, ...opn.filter((r) => !seen.has(key(r)))];
{
  const by = new Map<string, any[]>();
  for (const r of all.filter((r) => r.engine === "released" && r.stamp === 0))
    (by.get(key(r)) ?? by.set(key(r), []).get(key(r))!).push(r);
  console.log(
    `league seasons replayed ${by.size}: ` +
      [...new Set([...by.values()].map((v) => v[0].land))]
        .map((l) => `${L[l]} ${[...by.values()].filter((v) => v[0].land === l).length}`)
        .join(", "),
  );
  let title = 0,
    line = 0,
    n = 0;
  const who: string[] = [];
  for (const v of by.values()) {
    n++;
    const s = [...v].sort((a, b) => a.place - b.place);
    const t = s[0].points === s[1].points,
      d = s[s.length - 4].points === s[s.length - 3].points;
    title += +t;
    line += +d;
    if (t) who.push(`${L[s[0].land]} ${s[0].season}`);
  }
  console.log(
    `finals level on points across the title line in ${title} (${who.join(", ")}), across the relegation line in ${line} of ${n}. coverage.rs replay() orders by points alone and would credit a wrong club in up to that many.`,
  );
}
const sets: [string, (r: any) => boolean][] = [
  ["all leagues", () => true],
  ["England only", (r) => r.land === 0],
  ["Premier League", (r) => r.land === 0 && r.comp === 0],
  ["Championship", (r) => r.land === 0 && r.comp === 1],
  [
    "seasons after the settings were chosen (England 2025/26, others from 2024/25)",
    (r) => (r.land === 0 && r.season >= 2025) || (r.land >= 2 && r.season >= 2024),
  ],
];
for (const [title, on] of sets)
  for (const stamp of [0, 1, 2, 3]) {
    const rows = all.filter((r) => on(r) && r.stamp === stamp);
    if (!rows.length) continue;
    const n = new Set(rows.map(key)).size;
    const line: string[] = [];
    for (const e of ["released", "frozen"]) {
      const v = rows.filter((r) => r.engine === e),
        g = v.map(key);
      const c90 = boot(
          v.map((r) => 100 * +(r.points >= r.p05 && r.points <= r.p95)),
          g,
          2000,
        ),
        c50 = boot(
          v.map((r) => 100 * +(r.points >= r.p25 && r.points <= r.p75)),
          g,
          2000,
        );
      const wid = mean(v.map((r) => r.p95 - r.p05));
      line.push(
        `${e}: 90% range holds ${ci(c90, 1, false)}, 50% holds ${ci(c50, 1, false)}, width ${wid.toFixed(1)}, mean error ${mean(v.map((r) => Math.abs(r.points - r.mean))).toFixed(2)}`,
      );
    }
    console.log(`\n${title}, ${WHEN[stamp]}, ${n} league seasons, ${rows.length / 2} clubs\n  ${line.join("\n  ")}`);
  }
// Events. Counting 4,000 seasons gives chances down to 0.00025; zeros are read as half a season.
const EV: [string, (r: any) => boolean, (r: any) => boolean][] = [
  ["title", (r) => r.place === 1, () => true],
  ["top four", (r) => r.place <= 4, (r) => r.comp === 0],
  ["automatic promotion", (r) => r.place <= 2, (r) => r.comp === 1],
  ["relegation (last three)", (r) => r.place > r.n - 3, () => true],
];
const col: Record<string, string> = {
  title: "title",
  "top four": "top4",
  "automatic promotion": "top2",
  "relegation (last three)": "drop",
};
const cl = (p: number) => Math.min(Math.max(p, 0.5 / 4000), 1 - 0.5 / 4000);
for (const [e, hit, on] of EV) {
  console.log(`\n## ${e}`);
  for (const stamp of [0, 1, 2, 3]) {
    const A = all.filter((r) => on(r) && r.stamp === stamp && r.engine === "released"),
      B = new Map(
        all.filter((r) => on(r) && r.stamp === stamp && r.engine === "frozen").map((r) => [key(r) + r.club, r]),
      );
    const y = A.map((r) => +hit(r)),
      p = A.map((r) => cl(r[col[e]])),
      q = A.map((r) => cl(B.get(key(r) + r.club)![col[e]])),
      g = A.map(key);
    const ll = (p: number[]) => p.map((x, i) => -Math.log(y[i] ? x : 1 - x));
    const blocks = new Map<string, number[]>();
    g.forEach((k, i) => (blocks.get(k) ?? blocks.set(k, []).get(k)!).push(i));
    const bl = [...blocks.values()],
      r = rng(3);
    const sl = (p: number[]) => {
      const b = calibrate(p, y)[1],
        o: number[] = [];
      for (let k = 0; k < 400; k++) {
        const ix: number[] = [];
        for (let i = 0; i < bl.length; i++) ix.push(...bl[(r() * bl.length) | 0]);
        o.push(
          calibrate(
            ix.map((i) => p[i]),
            ix.map((i) => y[i]),
          )[1],
        );
      }
      o.sort((a, b) => a - b);
      return `${b.toFixed(2)} [${o[10].toFixed(2)}, ${o[389].toFixed(2)}]`;
    };
    const base = mean(y);
    console.log(
      `${WHEN[stamp]}: ${bl.length} league seasons, ${A.length} clubs; slope released ${sl(p)}, frozen ${sl(q)}; log loss a club ${mean(ll(p)).toFixed(4)} (base rate ${(-base * Math.log(base) - (1 - base) * Math.log(1 - base)).toFixed(4)}); released minus frozen ${ci(
        boot(
          ll(p).map((x, i) => x - ll(q)[i]),
          g,
          2000,
        ),
        4,
      )}`,
    );
    if (stamp === 2) {
      const edges = [0, 0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 1.01];
      const o: string[] = [];
      for (let i = 0; i < edges.length - 1; i++) {
        const ix = p.map((_, j) => j).filter((j) => p[j] >= edges[i] && p[j] < edges[i + 1]);
        if (!ix.length) continue;
        const k = sum(ix.map((j) => y[j])),
          c = exactShare(k, ix.length),
          m = mean(ix.map((j) => p[j]));
        o.push(
          `said ${m.toFixed(3)} n ${ix.length} happened ${(k / ix.length).toFixed(3)} [${c[0].toFixed(3)}, ${c[1].toFixed(3)}]${m < c[0] || m > c[1] ? " *" : ""}`,
        );
      }
      console.log("  " + o.join("\n  "));
    }
  }
}
{
  const v = all.filter((r) => r.stamp === 2 && r.engine === "released"),
    h = Array(10).fill(0);
  for (const r of v) h[Math.min(9, Math.floor(r.pit * 10))]++;
  console.log(
    `\nfinal points from 26 December, rank histogram in tenths: ${h.map((x) => ((100 * x) / v.length).toFixed(1)).join(" ")}`,
  );
}
