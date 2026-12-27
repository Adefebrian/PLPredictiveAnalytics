// Candidates 133 and 134 of docs/model/totals.md, from outside the engine: bun audit/totals/test133.ts rates.csv [134]
// rates.csv: land,comp,season,group,outer,home_log,away_log,shape (chance of 0..11+ goals, by ';'),hg,ag
const file = process.argv[2]!,
  fixed = process.argv[3] === "134",
  /* 134: every division starts at a slope of 1 */ rows = (await Bun.file(file).text())
    .trim()
    .split("\n")
    .slice(1)
    .map((l) => l.split(","));
type M = {
  place: string;
  season: number;
  group: string;
  outer: boolean;
  t: number;
  m0: number;
  goals: number;
  d: number[];
  e: number[];
};
const F = Array.from({ length: 12 }, (_, k) => {
    let f = 1;
    for (let i = 2; i <= k; i++) f *= i;
    return f;
  }),
  pois = (t: number) => F.map((f, k) => Math.exp(k * t - Math.exp(t)) / f),
  norm = (v: number[]) => {
    const s = v.reduce((a, b) => a + b, 0);
    return v.map((x) => x / s);
  };
const all: M[] = rows
  .map((r) => {
    const t = Math.log(Math.exp(+r[5]!) + Math.exp(+r[6]!)),
      d = r[7] ? norm(r[7].split(";").map(Number)) : [];
    return {
      place: `${r[0]}|${r[1]}`,
      season: +r[2]!,
      group: r[3]!,
      outer: r[4] === "1",
      t,
      m0: t,
      goals: +r[8]! + +r[9]!,
      d,
      e: d,
    };
  })
  .filter((m) => m.d.length);
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length,
  places = [...new Set(all.map((m) => m.place))].sort();
const poissonSlope = (x: number[], y: number[], mid: number) => {
  let a = 0,
    b = 1,
    h = [1, 0, 1];
  for (let k = 0; k < 40; k++) {
    let g0 = 0,
      g1 = 0;
    h = [0, 0, 0];
    for (let i = 0; i < x.length; i++) {
      const e = Math.exp(a + mid + b * x[i]!),
        r = y[i]! - e;
      g0 += r;
      g1 += r * x[i]!;
      h[0]! += e;
      h[1]! += e * x[i]!;
      h[2]! += e * x[i]! ** 2;
    }
    const D = h[0]! * h[2]! - h[1]! ** 2,
      da = (h[2]! * g0 - h[1]! * g1) / D,
      db = (h[0]! * g1 - h[1]! * g0) / D;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return [b, h[0]! / (h[0]! * h[2]! - h[1]! ** 2)] as const;
};
const used: Record<number, { mu: number; width: number; by: Record<string, number> }> = {};
export const learn = (past: M[]) => {
  // one slope shared by all, each division as far as its own record is sure
  const B = places.map((p) => {
    const o = past.filter((m) => m.place === p);
    if (new Set(o.map((m) => m.season)).size < 5) return null;
    const mid = mean(o.map((m) => m.t)),
      [b, v] = poissonSlope(
        o.map((m) => m.t - mid),
        o.map((m) => m.goals),
        mid,
      );
    return { b, v, mid };
  });
  const ok = B.filter((x) => x !== null);
  if (ok.length < 2) return null;
  let t2 = 0,
    mu = 1;
  for (let k = 0; k < 500; k++) {
    const w = ok.map((x) => 1 / (x.v + t2)),
      W = w.reduce((a, b) => a + b, 0);
    mu = fixed ? 1 : ok.reduce((a, x, i) => a + w[i]! * x.b, 0) / W;
    const Q = ok.reduce((a, x, i) => a + w[i]! * (x.b - mu) ** 2, 0),
      C = fixed ? W : W - w.reduce((a, b) => a + b * b, 0) / W,
      n = Math.max(0, t2 + (Q - (fixed ? ok.length : ok.length - 1)) / C);
    if (Math.abs(n - t2) < 1e-10) break;
    t2 = n;
  }
  return {
    mu,
    width: Math.sqrt(t2),
    of: (p: string) => {
      const x = B[places.indexOf(p)];
      return { k: x && t2 > 1e-9 ? (x.b / x.v + mu / t2) / (1 / x.v + 1 / t2) : mu, mid: x?.mid ?? null };
    },
  };
};
for (const s of [...new Set(all.filter((m) => m.outer).map((m) => m.season))].sort()) {
  const L = learn(all.filter((m) => m.season < s));
  if (!L) continue;
  used[s] = { mu: L.mu, width: L.width, by: {} };
  for (const p of places) {
    const now = all.filter((m) => m.place === p && m.season === s);
    if (!now.length) continue;
    const { k, mid } = L.of(p),
      c = mid ?? mean(now.map((m) => m.t));
    used[s]!.by[p] = k;
    for (const m of now) {
      m.t = c + k * (m.m0 - c);
      const a = pois(m.m0),
        b = pois(m.t);
      m.e = norm(m.d.map((x, i) => (a[i]! > 0 ? (x / a[i]!) * b[i]! : x)));
    }
  }
  for (const m of all) if (m.season === s) m.t = m.m0; // the next season learns from the released forecasts, not from mended ones
}
const grouped = (d: number[], g: string[]) => {
  const m = mean(d),
    S = new Map<string, number>();
  d.forEach((x, i) => S.set(g[i]!, (S.get(g[i]!) ?? 0) + x - m));
  return [m, Math.sqrt([...S.values()].reduce((a, b) => a + b * b, 0)) / d.length] as const;
};
const erfc = (x: number) => {
  const t = 1 / (1 + x / 2);
  return (
    t *
    Math.exp(
      -x * x -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    )
  );
};
const logit = (p: number[], z: number[], g: string[]) => {
  const x = p.map((q) => Math.log(q / (1 - q)));
  let a = 0,
    b = 1,
    h = [1, 0, 1];
  for (let k = 0; k < 50; k++) {
    let g0 = 0,
      g1 = 0;
    h = [0, 0, 0];
    x.forEach((u, i) => {
      const q = 1 / (1 + Math.exp(-a - b * u)),
        w = q * (1 - q),
        r = z[i]! - q;
      g0 += r;
      g1 += r * u;
      h[0]! += w;
      h[1]! += w * u;
      h[2]! += w * u * u;
    });
    const D = h[0]! * h[2]! - h[1]! ** 2;
    const da = (h[2]! * g0 - h[1]! * g1) / D,
      db = (h[0]! * g1 - h[1]! * g0) / D;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  const D = h[0]! * h[2]! - h[1]! ** 2,
    S = new Map<string, number>();
  x.forEach((u, i) => {
    const r = z[i]! - 1 / (1 + Math.exp(-a - b * u));
    S.set(g[i]!, (S.get(g[i]!) ?? 0) + (h[0]! * r * u - h[1]! * r) / D);
  });
  return [b, Math.sqrt([...S.values()].reduce((q, v) => q + v * v, 0))] as const;
};
const ci = (m: number, s: number, d = 5) =>
  `${m >= 0 && d > 2 ? "+" : ""}${m.toFixed(d)} [${(m - 1.96 * s).toFixed(d)}, ${(m + 1.96 * s).toFixed(d)}]`;
const tell = (name: string, o: M[]) => {
  const g = o.map((m) => m.group),
    at = (m: M) => Math.min(11, m.goals),
    [m, s] = grouped(
      o.map((x) => Math.log(x.d[at(x)]!) - Math.log(x.e[at(x)]!)),
      g,
    );
  console.log(
    `\n${name}: ${o.length} matches\n   exact number of goals (same as exact score) ${ci(m, s)} p ${erfc(Math.abs(m / s) / Math.SQRT2).toExponential(1)}`,
  );
  for (const c of [1, 2, 3]) {
    const over = (d: number[]) => d.slice(c + 1).reduce((a, b) => a + b, 0),
      a = o.map((x) => over(x.d)),
      b = o.map((x) => over(x.e)),
      z = o.map((x) => +(x.goals > c)),
      l = (p: number, y: number) => -Math.log(y ? p : 1 - p),
      [q, r] = grouped(
        a.map((p, i) => l(b[i]!, z[i]!) - l(p, z[i]!)),
        g,
      ),
      A = logit(a, z, g),
      B = logit(b, z, g);
    console.log(
      `   over ${c}.5  ${ci(q, r)} p ${erfc(Math.abs(q / r) / Math.SQRT2).toExponential(1)} | slope ${ci(A[0], A[1], 2)} -> ${ci(B[0], B[1], 2)} | said ${mean(a).toFixed(3)} -> ${mean(b).toFixed(3)}, happened ${mean(z).toFixed(3)}`,
    );
  }
};
const out = all.filter((m) => m.outer);
tell("All judged matches", out);
for (const p of places) {
  const o = out.filter((m) => m.place === p);
  if (o.length > 300) tell(p, o);
}
const y = Math.max(...Object.keys(used).map(Number));
console.log(
  "\nshared slope by season:",
  Object.entries(used)
    .map(([s, u]) => `${s} ${u.mu.toFixed(2)}±${u.width.toFixed(2)}`)
    .join(", "),
);
console.log("by division,", y, used[y]!.by);
