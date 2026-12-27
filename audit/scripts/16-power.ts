// Is the gain in England the same as abroad, what does a wrong goal level cost, and how many matches would settle it?
// Run: bun audit/scripts/16-power.ts > audit/results/16-power.txt
import { boot, dump, forecast, loss, mean, week, ci, type M } from "./lib.ts";
const base = (await dump("base")).filter((m) => m.outer),
  open = (await dump("open-base")).filter((m) => m.outer);
const F = (m: M) => forecast(m.v2h, m.v2a, m.rho, m.width),
  Z = (m: M) => forecast(m.v0h, m.v0a, m.v0rho);
const sets: Record<string, M[]> = {
  "England development 2012/13 to 2024/25": base.filter((m) => m.land === 0 && m.season <= 2024),
  "foreign exam": open.filter((m) => m.land >= 2 && m.season >= 2024),
  "England 2025/26 and 2026/27": base.filter((m) => m.land === 0 && m.season >= 2025),
  "England 2026/27": base.filter((m) => m.land === 0 && m.season === 2026),
  "PL 2025/26 and 2026/27": base.filter((m) => m.land === 0 && m.comp === 0 && m.season >= 2025),
};
const est: Record<string, Record<string, [number, number, number]>> = {};
for (const k of ["log", "exact"] as const) {
  console.log(`\nv2 minus v0, ${k === "log" ? "1X2 log loss" : "exact score"}`);
  for (const [n, v] of Object.entries(sets)) {
    const d = v.map((m) => loss[k](F(m), m) - loss[k](Z(m), m)),
      b = boot(d, v.map(week)),
      se = (b[2] - b[1]) / 3.92;
    (est[k] ??= {})[n] = [b[0], se, v.length];
    console.log(
      `  ${n}: ${ci(b)} (n ${v.length}, standard error ${se.toFixed(5)}, per match ${(se * Math.sqrt(v.length)).toFixed(3)})`,
    );
  }
  const e = est[k],
    z = (a: string, b: string) => (e[a][0] - e[b][0]) / Math.hypot(e[a][1], e[b][1]);
  for (const [a, b] of [
    ["England 2025/26 and 2026/27", "foreign exam"],
    ["England 2025/26 and 2026/27", "England development 2012/13 to 2024/25"],
    ["England 2026/27", "foreign exam"],
    ["PL 2025/26 and 2026/27", "foreign exam"],
  ])
    console.log(`  ${a} against ${b}: gap ${(e[a][0] - e[b][0]).toFixed(5)}, ${z(a, b).toFixed(1)} standard errors`);
  const s = e["England 2025/26 and 2026/27"],
    per = s[1] * Math.sqrt(s[2]);
  for (const eff of [e["foreign exam"][0], s[0]])
    console.log(
      `  matches needed to show a true effect of ${eff.toFixed(4)} with 80% power at 5%: ${Math.round(((2.8 * per) / eff) ** 2)}`,
    );
}
console.log("\nExact-score loss if the season's goal level had been known (an upper bound, uses the answer):");
for (const [n, on] of [
  ["Championship 2026/27", (m: M) => m.land === 0 && m.comp === 1 && m.season === 2026],
  ["PL 2026/27", (m: M) => m.land === 0 && m.comp === 0 && m.season === 2026],
  ["England 2025/26", (m: M) => m.land === 0 && m.season === 2025],
] as [string, (m: M) => boolean][]) {
  const v = base.filter(on),
    r = Math.log(mean(v.map((m) => m.hg + m.ag)) / mean(v.map((m) => Math.exp(m.v2h) + Math.exp(m.v2a))));
  const G = (m: M) => forecast(m.v2h + r, m.v2a + r, m.rho, m.width);
  console.log(
    `  ${n}: level off by ${(100 * (Math.exp(r) - 1)).toFixed(1)}%, exact score ${ci(
      boot(
        v.map((m) => loss.exact(F(m), m) - loss.exact(G(m), m)),
        v.map(week),
      ),
    )}, 1X2 ${ci(
      boot(
        v.map((m) => loss.log(F(m), m) - loss.log(G(m), m)),
        v.map(week),
      ),
    )}, over 2.5 said ${mean(
      v.map((m) => {
        let s = 0;
        F(m).g.forEach((q, h) =>
          q.forEach((p, a) => {
            if (h + a > 2) s += p;
          }),
        );
        return s;
      }),
    ).toFixed(3)} happened ${mean(v.map((m) => +(m.hg + m.ag > 2))).toFixed(3)}`,
  );
}
