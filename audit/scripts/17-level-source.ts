// Does the other provider's xG explain the low goal level of 2026/27? Same gap with that file switched off.
// Run: bun audit/scripts/17-level-source.ts > audit/results/17-level-source.txt
import { boot, ci, csv, dump, mean, sum, week, name, type M } from "./lib.ts";
const base = (await dump("base")).filter((m) => m.land === 0 && m.season === 2026),
  off = new Map((await dump("off-nxg")).map((m) => [name(m), m]));
for (const [t, c] of [
  ["Premier League", 0],
  ["Championship", 1],
] as [string, number][]) {
  const v = base.filter((m) => m.comp === c),
    g = (f: (m: M) => M, h: string, a: string) =>
      ci(
        boot(
          v.map((m) => m.hg + m.ag - Math.exp(f(m)[h]) - Math.exp(f(m)[a])),
          v.map(week),
        ),
        3,
      );
  const o = (m: M) => off.get(name(m))!,
    s = (m: M) => m;
  console.log(
    `${t} 2026/27 n ${v.length}, goals a match real minus forecast: released ${g(s, "v2h", "v2a")}, without nightly xG ${g(o, "v2h", "v2a")}; fast filter ${g(s, "fasth", "fasta")}, without ${g(o, "fasth", "fasta")}`,
  );
  for (const [n, w] of [
    ["first half of the matches", v.slice(0, v.length >> 1)],
    ["second half", v.slice(v.length >> 1)],
  ] as [string, M[]][])
    console.log(
      `   ${n}: goals ${mean(w.map((m) => m.hg + m.ag)).toFixed(3)}, forecast ${mean(w.map((m) => Math.exp(m.v2h) + Math.exp(m.v2a))).toFixed(3)}`,
    );
}
const x = await csv("data/raw/nightly/match-xg.csv"),
  r = await csv("data/raw/understat-rosters/understat_roster_1524.csv");
for (const c of ["Premier League", "Championship"]) {
  const v = x.filter((m) => m.competition === c);
  console.log(
    `nightly xG, ${c}: goals per xG ${(sum(v.map((m) => +m.home_score + +m.away_score)) / sum(v.map((m) => +m.home_model_xg + +m.away_model_xg))).toFixed(3)} (n ${v.length})`,
  );
}
console.log(
  `Understat rosters 2015/16 to 2023/24: goals per xG ${(sum(r.map((m) => +m.goals)) / sum(r.map((m) => +m.xG))).toFixed(3)}; the engine applies this running rate to the other provider's xG (experts/dynamic.rs:265-268)`,
);
