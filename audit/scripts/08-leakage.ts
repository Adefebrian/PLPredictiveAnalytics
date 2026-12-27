// Does anything dated on or after a match day reach that match's forecast?
// Every run rebuilds the whole walk-forward history with all scores, xG and shots from the cut day on replaced by noise
// and all transfers, values, line-ups and managers from that day on removed.
// Run: bun audit/scripts/08-leakage.ts > audit/results/08-leakage.txt
import { dump, name, mean, type M } from "./lib.ts";
const cols = [
  "v0h",
  "v0a",
  "v0rho",
  "v1h",
  "v1a",
  "slowh",
  "slowa",
  "fasth",
  "fasta",
  "ctxh",
  "ctxa",
  "v2h",
  "v2a",
  "rho",
  "width",
  "valh",
  "vala",
  "lefth",
  "lefta",
];
const same = (a: number, b: number) => a === b || (Number.isNaN(a) && Number.isNaN(b));
const base = await dump("base");
function compare(a: M[], b: M[], cut: string, title: string) {
  const o = new Map(b.map((m) => [name(m), m]));
  const part = { before: [0, 0, 0], on: [0, 0, 0], after: [0, 0, 0] } as Record<string, number[]>;
  const which: Record<string, number> = {},
    day: Record<string, number> = {};
  let lost = 0;
  for (const m of a) {
    const x = o.get(name(m));
    if (!x) {
      lost++;
      continue;
    }
    const k = m.date < cut ? "before" : m.date === cut ? "on" : "after";
    let d = 0,
      moved = false;
    for (const c of cols)
      if (!same(m[c], x[c])) {
        moved = true;
        d = Math.max(d, Math.abs(m[c] - x[c]) || 0);
        if (k !== "after") which[c] = (which[c] ?? 0) + 1;
      }
    if (moved && k !== "after") day[m.date] = (day[m.date] ?? 0) + 1;
    part[k][0]++;
    part[k][1] += +moved;
    part[k][2] = Math.max(part[k][2], d);
  }
  console.log(
    `${title}: ${Object.entries(part)
      .map(([k, [n, c, d]]) => `${k} the cut day ${n} matches, ${c} moved (largest ${d.toExponential(1)})`)
      .join(
        "; ",
      )}${lost ? `; ${lost} rows without a partner` : ""}${Object.keys(which).length ? `; moved columns up to the cut day ${JSON.stringify(which)}` : ""}`,
  );
}
for (const c of ["2014-12-20", "2019-04-06", "2022-10-29", "2025-12-27", "2026-10-31"])
  compare(base, await dump(`cut-${c}`), c, `cut ${c}`);
console.log(
  "\nControl: the same test on an engine that is made to see the match day itself. It must fail on the cut day, or the test proves nothing.",
);
const peek = await dump("peek");
compare(peek, await dump("peek-cut-2022-10-29"), "2022-10-29", "leaky engine, cut 2022-10-29");
{
  const { forecast, loss, boot, ci, week } = await import("./lib.ts");
  const o = new Map(peek.map((m) => [name(m), m]));
  const s = base.filter((m) => m.land === 0 && m.outer),
    v = s.map((m) => {
      const x = o.get(name(m))!;
      return loss.log(forecast(m.v2h, m.v2a, m.rho, m.width), m) - loss.log(forecast(x.v2h, x.v2a, x.rho, x.width), m);
    });
  console.log(
    `one day of leakage would look like this: 1X2 log loss better by ${ci(boot(v, s.map(week)))} over ${s.length} English matches (mean ${mean(v).toFixed(5)})`,
  );
}
