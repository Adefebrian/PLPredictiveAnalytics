// Does the model keep up with how many goals are scored? By division and season, for every layer.
// Run: bun audit/scripts/06-goal-level.ts > audit/results/06-goal-level.txt
import { boot, ci, csv, dump, mean, sum, week, ROOT, type M } from "./lib.ts";
const base = (await dump("base")).filter((m) => m.outer),
  open = (await dump("open-base")).filter((m) => m.land >= 2 && m.season >= 2024);
const all = [...base, ...open];
const L = ["England", "England 98-11", "Spain", "Germany", "Italy", "France"];
console.log(
  "goals a match, and real minus forecast (95% by week) for the slow goals filter, the fast filter, v0, v1, v2",
);
const keys = new Map<string, M[]>();
for (const m of all.filter((m) => m.land !== 1)) {
  const k = `${m.land}/${m.comp}/${m.season}`;
  (keys.get(k) ?? keys.set(k, []).get(k)!).push(m);
}
const gap = (v: M[], a: string, b: string) =>
  boot(
    v.map((m) => m.hg + m.ag - Math.exp(m[a]) - Math.exp(m[b])),
    v.map(week),
  );
const z: number[] = [];
for (const [k, v] of [...keys].sort()) {
  const [l, c, s] = k.split("/").map(Number);
  if (l > 0 && s < 2016) continue;
  const r = gap(v, "v2h", "v2a"),
    se = (r[2] - r[1]) / 3.92;
  z.push(r[0] / se);
  console.log(
    `${L[l]} ${c ? "Championship" : l ? "" : "Premier League"} ${s}/${(s + 1) % 100} n ${v.length} goals ${mean(v.map((m) => m.hg + m.ag)).toFixed(3)} | slow ${gap(v, "slowh", "slowa")[0].toFixed(3)} fast ${gap(v, "fasth", "fasta")[0].toFixed(3)} v0 ${gap(v, "v0h", "v0a")[0].toFixed(3)} v1 ${gap(v, "v1h", "v1a")[0].toFixed(3)} | v2 ${ci(r, 3)}${r[1] > 0 || r[2] < 0 ? " *" : ""}`,
  );
}
console.log(
  `league seasons listed ${z.length}: share whose v2 gap lies outside its 95% interval ${((100 * z.filter((x) => Math.abs(x) > 1.96).length) / z.length).toFixed(0)}%, root mean square z ${Math.sqrt(mean(z.map((x) => x * x))).toFixed(2)} (1 if the level were always right)`,
);
for (const [n, f] of [
  ["England 2025/26 and 2026/27", (m: M) => m.land === 0 && m.season >= 2025],
  ["  Premier League", (m: M) => m.land === 0 && m.comp === 0 && m.season >= 2025],
  ["  Championship", (m: M) => m.land === 0 && m.comp === 1 && m.season >= 2025],
] as [string, (m: M) => boolean][]) {
  const v = all.filter(f);
  console.log(
    `${n} n ${v.length}: v2 ${ci(gap(v, "v2h", "v2a"), 3)} v1 ${ci(gap(v, "v1h", "v1a"), 3)} v0 ${ci(gap(v, "v0h", "v0a"), 3)} slow ${ci(gap(v, "slowh", "slowa"), 3)} fast ${ci(gap(v, "fasth", "fasta"), 3)}`,
  );
}
// What is published for the matches still to play.
const fx: any[] = JSON.parse(await Bun.file(ROOT + "data/forecast/v2/fixtures.json").text());
const xg = await csv("data/raw/nightly/match-xg.csv");
for (const c of ["Premier League", "Championship"]) {
  const s = fx.filter((f) => f.competition === c && f.status === "scheduled"),
    p = fx.filter((f) => f.competition === c && f.status === "played"),
    x = xg.filter((r) => r.competition === c);
  console.log(
    `${c}: ${p.length} played, ${mean(p.map((f) => f.score.home + f.score.away)).toFixed(3)} goals a match; ${s.length} to play, published ${mean(s.map((f) => f.forecast.expected_goals.home + f.forecast.expected_goals.away)).toFixed(3)}; over 2.5 so far ${mean(p.map((f) => +(f.score.home + f.score.away > 2))).toFixed(3)}, published ${mean(s.map((f) => sum(f.forecast.grid.flatMap((r: number[], h: number) => r.filter((_, a) => h + a > 2))))).toFixed(3)}; nightly model xG a match ${mean(x.map((r) => Number(r.home_model_xg) + Number(r.away_model_xg))).toFixed(3)} against ${mean(x.map((r) => Number(r.home_score) + Number(r.away_score))).toFixed(3)} goals (n ${x.length})`,
  );
}
