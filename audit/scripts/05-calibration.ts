// Are the chances honest? Bins, slopes, a decomposed Brier score and the spread of goals.
// Run: bun audit/scripts/05-calibration.ts > audit/results/05-calibration.txt
import {
  boot,
  calibrate,
  ci,
  dump,
  exactShare,
  forecast,
  loss,
  mean,
  res,
  rng,
  sum,
  week,
  type F,
  type M,
} from "./lib.ts";
const base = await dump("base"),
  open = await dump("open-base");
const all = [...base.filter((m) => m.land <= 1), ...open.filter((m) => m.land >= 2)].filter((m) => m.outer);
const say = new Map<M, F>(all.map((m) => [m, forecast(m.v2h, m.v2a, m.rho, m.width)]));
const cell = (g: number[][], on: (h: number, a: number) => boolean) => {
  let s = 0;
  g.forEach((r, h) =>
    r.forEach((p, a) => {
      if (on(h, a)) s += p;
    }),
  );
  return s;
};
const events: [string, (h: number, a: number) => boolean][] = [
  ["home win", (h, a) => h > a],
  ["draw", (h, a) => h === a],
  ["away win", (h, a) => h < a],
  ["over 2.5 goals", (h, a) => h + a > 2],
  ["both teams score", (h, a) => h > 0 && a > 0],
  ["home clean sheet", (_, a) => a === 0],
  ["away clean sheet", (h) => h === 0],
];
const sets: [string, (m: M) => boolean][] = [
  ["England 2025/26 (already used) and 2026/27 to 20 December (unseen)", (m) => m.land === 0 && m.season >= 2025],
  ["England 2026/27 only (unseen)", (m) => m.land === 0 && m.season === 2026],
  [
    "England both seasons, and Spain, Germany, Italy, France 2024/25 and 2025/26 (already used except 2026/27)",
    (m) => (m.land === 0 && m.season >= 2025) || (m.land >= 2 && m.season >= 2024),
  ],
  ["Premier League only, both seasons", (m) => m.land === 0 && m.comp === 0 && m.season >= 2025],
  ["Development seasons, all countries (settings chosen here)", (m) => m.season <= (m.land <= 1 ? 2024 : 2023)],
];
/** Expected gap of a perfectly honest forecast with the same chances, and how often it does worse than the real one. */
function ece(p: number[], y: number[], k: number) {
  const o = p.map((_, i) => i).sort((a, b) => p[a] - p[b]),
    n = Math.ceil(p.length / k);
  let s = 0;
  for (let i = 0; i < o.length; i += n) {
    let d = 0;
    for (const j of o.slice(i, i + n)) d += p[j] - y[j];
    s += Math.abs(d);
  }
  return s / p.length;
}
const pair = (d: M[], f: (m: M) => number, h = 4000) => {
  const x = d.map(f),
    g = d.map(week);
  return boot(x, g, h);
};
for (const [title, on] of sets) {
  const s = all.filter(on),
    g = s.map(week);
  console.log(
    `\n## ${title}: ${s.length} matches, ${s.map((m) => m.date).sort()[0]} to ${s
      .map((m) => m.date)
      .sort()
      .at(-1)}`,
  );
  console.log(
    "| Event | said on average | happened (95% by week) | slope (95%) | intercept at slope 1 (95%) | gap over 10 bins | gap of an honest forecast (p) |\n|---|---|---|---|---|---|---|",
  );
  const groups = new Map<string, number[]>();
  g.forEach((k, i) => (groups.get(k) ?? groups.set(k, []).get(k)!).push(i));
  const blocks = [...groups.values()];
  for (const [n, e] of events) {
    const p = s.map((m) => cell(say.get(m)!.g, e)),
      y = s.map((m) => +e(m.hg, m.ag)),
      [, b] = calibrate(p, y),
      r = rng(5),
      bs: number[] = [];
    const reps = s.length > 9000 ? 200 : 1000;
    for (let k = 0; k < reps; k++) {
      const ix: number[] = [];
      for (let i = 0; i < blocks.length; i++) ix.push(...blocks[(r() * blocks.length) | 0]);
      bs.push(
        calibrate(
          ix.map((i) => p[i]),
          ix.map((i) => y[i]),
        )[1],
      );
    }
    bs.sort((x, z) => x - z);
    // Level: mean residual over mean variance is the one-step shift in log-odds at slope 1.
    const v = mean(p.map((q) => q * (1 - q))),
      lv = boot(
        p.map((q, i) => (y[i] - q) / v),
        g,
      );
    const real = ece(p, y, 10);
    let worse = 0,
      tot = 0;
    const R = s.length > 9000 ? 300 : 2000;
    for (let k = 0; k < R; k++) {
      const x = ece(
        p,
        p.map((q) => +(r() < q)),
        10,
      );
      tot += x;
      worse += +(x >= real);
    }
    const h = boot(y, g);
    console.log(
      `| ${n} | ${mean(p).toFixed(4)} | ${ci(h, 4, false)} | ${b.toFixed(3)} [${bs[Math.floor(reps * 0.025)].toFixed(3)}, ${bs[Math.floor(reps * 0.975)].toFixed(3)}] | ${ci(lv, 3)} | ${real.toFixed(4)} | ${(tot / R).toFixed(4)} (p ${(worse / R).toFixed(3)}) |`,
    );
  }
  // Own entropy against real loss: an honest forecast loses on average what it says it will.
  for (const [n, f, h] of [
    ["1X2 log loss", (m: M) => loss.log(say.get(m)!, m), (m: M) => -sum(say.get(m)!.p.map((q) => q * Math.log(q)))],
    [
      "exact-score log loss",
      (m: M) => loss.exact(say.get(m)!, m),
      (m: M) =>
        -sum(
          say
            .get(m)!
            .g.flat()
            .map((q) => q * Math.log(q)),
        ),
    ],
  ] as [string, (m: M) => number, (m: M) => number][])
    console.log(
      `${n}: real ${mean(s.map(f)).toFixed(5)}, what an honest forecast with these chances would lose ${mean(s.map(h)).toFixed(5)}, difference ${ci(pair(s, (m) => f(m) - h(m)))}`,
    );
  // Brier score of the three results, split over ten equal bins per result; bias-corrected after Ferro and Fricker (2012).
  let rel = 0,
    rsl = 0,
    unc = 0,
    relc = 0,
    rslc = 0,
    within = 0;
  for (let k = 0; k < 3; k++) {
    const p = s.map((m) => say.get(m)!.p[k]),
      y = s.map((m) => +(res(m) === k)),
      o = p.map((_, i) => i).sort((a, b) => p[a] - p[b]),
      n = Math.ceil(p.length / 10),
      N = p.length,
      yb = mean(y);
    let c = 0;
    for (let i = 0; i < N; i += n) {
      const ix = o.slice(i, i + n),
        P = mean(ix.map((j) => p[j])),
        Y = mean(ix.map((j) => y[j])),
        m = ix.length;
      rel += (m / N) * (P - Y) ** 2;
      rsl += (m / N) * (Y - yb) ** 2;
      c += ((m / N) * (Y * (1 - Y))) / (m - 1);
      within += sum(ix.map((j) => (p[j] - P) ** 2 - 2 * (p[j] - P) * (y[j] - Y))) / N;
    }
    unc += yb * (1 - yb);
    relc += c;
    rslc += c - (yb * (1 - yb)) / (N - 1);
  }
  const B = mean(s.map((m) => loss.brier(say.get(m)!, m)));
  console.log(
    `Brier ${B.toFixed(5)} = reliability ${rel.toFixed(5)} (corrected for bin noise ${(rel - relc).toFixed(5)}) - resolution ${rsl.toFixed(5)} (corrected ${(rsl - rslc).toFixed(5)}) + uncertainty ${unc.toFixed(5)} + within-bin ${within.toFixed(5)}; skill against base rates ${(100 * (1 - B / unc)).toFixed(1)}%`,
  );
  // Goals: probability integral with ties split at random, averaged over 20 draws of the ties, and chi-square on ten bins.
  const r = rng(9);
  const hist = (pmf: (m: M) => number[], at: (m: M) => number) => {
    const h = Array(10).fill(0);
    for (const m of s) {
      const q = pmf(m),
        k = at(m);
      let lo = 0;
      for (let i = 0; i < k; i++) lo += q[i];
      for (let d = 0; d < 20; d++) h[Math.min(9, Math.floor((lo + r() * q[k]) * 10))] += 1 / 20;
    }
    return h;
  };
  const margins: [string, (m: M) => number[], (m: M) => number][] = [
    ["home goals", (m) => say.get(m)!.g.map(sum), (m) => Math.min(m.hg, 10)],
    [
      "away goals",
      (m) => say.get(m)!.g[0].map((_, a) => sum(say.get(m)!.g.map((q) => q[a]))),
      (m) => Math.min(m.ag, 10),
    ],
    [
      "goal difference",
      (m) => {
        const o = Array(21).fill(0);
        say.get(m)!.g.forEach((q, h) => q.forEach((x, a) => (o[h - a + 10] += x)));
        return o;
      },
      (m) => Math.max(0, Math.min(20, m.hg - m.ag + 10)),
    ],
    [
      "total goals",
      (m) => {
        const o = Array(21).fill(0);
        say.get(m)!.g.forEach((q, h) => q.forEach((x, a) => (o[h + a] += x)));
        return o;
      },
      (m) => m.hg + m.ag,
    ],
  ];
  for (const [n, f, at] of margins) {
    const h = hist(f, at),
      E = s.length / 10,
      mu = s.map((m) => sum(f(m).map((q, k) => k * q))),
      va = s.map((m, i) => sum(f(m).map((q, k) => (k - mu[i]) ** 2 * q)));
    const bias = pair(s, (m) => at(m) - sum(f(m).map((q, k) => k * q))),
      zi = s.map((m, i) => (at(m) - mu[i]) ** 2 / va[i]),
      z = boot(zi, g);
    console.log(
      `${n}: rank histogram in tenths ${h.map((x) => ((100 * x) / s.length).toFixed(1)).join(" ")} (10 each if honest); real minus said ${ci(bias, 3)}; real spread over said ${ci(z, 3, false)}`,
    );
  }
  if (title.startsWith("England both") || title.startsWith("England 2025") || title.startsWith("Development"))
    for (const [n, e] of events) {
      const p = s.map((m) => cell(say.get(m)!.g, e)),
        y = s.map((m) => +e(m.hg, m.ag)),
        o = p.map((_, i) => i).sort((a, b) => p[a] - p[b]),
        k = Math.ceil(p.length / 8);
      const row: string[] = [];
      for (let i = 0; i < o.length; i += k) {
        const ix = o.slice(i, i + k),
          hit = sum(ix.map((j) => y[j])),
          P = mean(ix.map((j) => p[j]));
        const c =
          ix.length > 3000
            ? [
                hit / ix.length - 1.96 * Math.sqrt(((hit / ix.length) * (1 - hit / ix.length)) / ix.length),
                hit / ix.length + 1.96 * Math.sqrt(((hit / ix.length) * (1 - hit / ix.length)) / ix.length),
              ]
            : exactShare(hit, ix.length);
        row.push(
          `${P.toFixed(3)}: ${(hit / ix.length).toFixed(3)} [${c[0].toFixed(3)}, ${c[1].toFixed(3)}]${P < c[0] || P > c[1] ? " *" : ""}`,
        );
      }
      console.log(`  bins, ${n} (n ${k} each; said: happened): ${row.join(" | ")}`);
    }
}
