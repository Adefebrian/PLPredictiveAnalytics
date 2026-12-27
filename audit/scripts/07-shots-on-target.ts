// The shots-on-target count changed meaning in 2013/14; the goal model turns shots into goals with one running total.
// Run: bun audit/scripts/07-shots-on-target.ts > audit/results/07-shots-on-target.txt
import { csv, dump, mean, sum, boot, ci, week } from "./lib.ts";
const base = await dump("base");
let G = 260,
  T = 860; // START_TALLY, experts/dynamic.rs:67
console.log(
  "Premier League, football-datasets: goals per shot on target that season, and the running rate the filter uses on the season's first day (experts/dynamic.rs:270, 290-294)",
);
console.log(
  "| Season | shots on target a match | goals a match | goals per shot on target | running rate used | goals the filter sees a match | record used by the fast filter |\n|---|---|---|---|---|---|---|",
);
for (let y = 2010; y < 2026; y++) {
  const t = (
    await csv(
      `data/raw/football-datasets/season-${String(y % 100).padStart(2, "0")}${String((y + 1) % 100).padStart(2, "0")}.csv`,
    )
  ).filter((r) => r.HomeTeam);
  const g = sum(t.map((r) => +r.FTHG + +r.FTAG)),
    s = sum(t.map((r) => +r.HST + +r.AST));
  const used = G / T;
  const src =
    y < 2014 || y >= 2024 ? "shots on target" : y === 2014 ? "shots-1421 Understat xG" : "Understat rosters xG";
  console.log(
    `| ${y}/${(y + 1) % 100} | ${(s / t.length).toFixed(2)} | ${(g / t.length).toFixed(3)} | ${(g / s).toFixed(3)} | ${used.toFixed(3)} | ${((used * s) / t.length).toFixed(3)} | ${src} |`,
  );
  G += g;
  T += s;
}
for (const l of ["la-liga", "bundesliga", "serie-a", "ligue-1"]) {
  const o: string[] = [];
  for (const y of [2005, 2008, 2011, 2012, 2013, 2014, 2016, 2018, 2019, 2021, 2023]) {
    try {
      const t = (
        await csv(
          `data/raw/other-leagues/${l}/season-${String(y % 100).padStart(2, "0")}${String((y + 1) % 100).padStart(2, "0")}.csv`,
        )
      ).filter((r) => r.HomeTeam && +r.HST >= 0 && r.HST !== "");
      if (t.length)
        o.push(
          `${y}/${(y + 1) % 100} ${(sum(t.map((r) => +r.FTHG + +r.FTAG)) / sum(t.map((r) => +r.HST + +r.AST))).toFixed(3)}`,
        );
    } catch {}
  }
  console.log(`${l}: goals per shot on target ${o.join(", ")}`);
}
