// How much the unhandled change of the shots-on-target count costs: the frozen model as it is, against the same model
// with the running total started again in 2013/14. A diagnosis on seasons already used, not a proposal and not tuned.
// Run: bun audit/scripts/13-target-break.ts > audit/results/13-target-break.txt
import { boot, ci, dump, forecast, loss, mean, name, sum, week, type M } from "./lib.ts";
const base = (await dump("base")).filter((m) => m.outer),
  o = new Map((await dump("off-break")).map((m) => [name(m), m]));
const f = (m: M) => forecast(m.v2h, m.v2a, m.rho, m.width);
const sets: [string, (m: M) => boolean][] = [
  ["PL 2012/13", (m) => m.land === 0 && m.comp === 0 && m.season === 2012],
  ["PL 2013/14", (m) => m.land === 0 && m.comp === 0 && m.season === 2013],
  ["PL 2014/15 to 2023/24 (xG years)", (m) => m.land === 0 && m.comp === 0 && m.season >= 2014 && m.season <= 2023],
  [
    "PL 2024/25 and 2025/26 (shots years)",
    (m) => m.land === 0 && m.comp === 0 && (m.season === 2024 || m.season === 2025),
  ],
  [
    "PL 2013/14, 2024/25 and 2025/26 together",
    (m) => m.land === 0 && m.comp === 0 && [2013, 2024, 2025].includes(m.season),
  ],
  ["PL 2025/26 (already used)", (m) => m.land === 0 && m.comp === 0 && m.season === 2025],
  ["PL 2026/27 (unseen)", (m) => m.land === 0 && m.comp === 0 && m.season === 2026],
  ["Championship 2025/26 and 2026/27", (m) => m.land === 0 && m.comp === 1 && m.season >= 2025],
  ["all England to 2025/26", (m) => m.land === 0 && m.season <= 2025],
  ["foreign to 2023/24", (m) => m.land >= 2],
];
console.log(
  "Above zero: the frozen model loses by the fault.\n| Matches | n | exact score, frozen minus mended | 1X2, frozen minus mended | goals a match, real minus forecast: frozen, mended | fast filter: frozen, mended | home win chance moved, mean and largest (points) |\n|---|---|---|---|---|---|---|",
);
for (const [t, on] of sets) {
  const v = base.filter(on),
    w = v.map((m) => o.get(name(m))!),
    a = v.map(f),
    b = w.map(f),
    g = v.map(week);
  const gap = (x: M[], h: string, k: string) =>
    mean(x.map((m, i) => v[i].hg + v[i].ag - Math.exp(m[h]) - Math.exp(m[k])));
  const mv = v.map((_, i) => 100 * Math.abs(a[i].p[0] - b[i].p[0]));
  console.log(
    `| ${t} | ${v.length} | ${ci(
      boot(
        v.map((m, i) => loss.exact(a[i], m) - loss.exact(b[i], m)),
        g,
      ),
    )} | ${ci(
      boot(
        v.map((m, i) => loss.log(a[i], m) - loss.log(b[i], m)),
        g,
      ),
    )} | ${gap(v, "v2h", "v2a").toFixed(3)}, ${gap(w, "v2h", "v2a").toFixed(3)} | ${gap(v, "fasth", "fasta").toFixed(3)}, ${gap(w, "fasth", "fasta").toFixed(3)} | ${mean(mv).toFixed(2)}, ${Math.max(...mv).toFixed(1)} |`,
  );
}
