// Shared by the scoring scripts. Everything here is written from the definitions, not copied from the engine.
export const ROOT = new URL("../../", import.meta.url).pathname;
export type M = {
  land: number;
  season: number;
  comp: number;
  date: string;
  home: string;
  away: string;
  hg: number;
  ag: number;
  outer: boolean;
  [k: string]: any;
};
export async function csv(path: string): Promise<Record<string, string>[]> {
  const t = (await Bun.file(path.startsWith("/") ? path : ROOT + path).text())
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  const cells = (s: string) => {
    if (!s.includes('"')) return s.split(",");
    const o: string[] = [];
    let c = "",
      q = false;
    for (let i = 0; i < s.length; i++) {
      const x = s[i];
      if (q) {
        if (x === '"') {
          if (s[i + 1] === '"') {
            c += '"';
            i++;
          } else q = false;
        } else c += x;
      } else if (x === '"') q = true;
      else if (x === ",") {
        o.push(c);
        c = "";
      } else c += x;
    }
    o.push(c);
    return o;
  };
  const h = cells(t[0]);
  return t.slice(1).map((l) => {
    const c = cells(l),
      o: Record<string, string> = {};
    h.forEach((k, i) => (o[k] = c[i] ?? ""));
    return o;
  });
}
const TEXT = new Set(["date", "home", "away", "club", "engine"]);
export async function dump(name: string): Promise<M[]> {
  return (await csv(`audit/results/dumps/${name}.csv`)).map((r) => {
    const o: any = {};
    for (const k in r) o[k] = TEXT.has(k) ? r[k] : Number(r[k]);
    o.outer = !!o.outer;
    return o;
  });
}
export const sum = (v: number[]) => {
  let s = 0;
  for (const x of v) s += x;
  return s;
};
export const mean = (v: number[]) => sum(v) / v.length;
export const week = (m: { date: string; land?: number; comp?: number }) =>
  `${m.land ?? 0}/${m.comp ?? 0}/${Math.floor((Date.parse(m.date) / 864e5 + 3) / 7)}`; // Monday to Sunday
/** Score chances 0..N-1 goals each: Dixon-Coles low scores, then goal counts narrowed at an unchanged mean (Conway-Maxwell-Poisson). */
export function grid(lh: number, la: number, rho: number, width = 1, N = 11): number[][] {
  rho = Math.min(Math.max(rho, -0.95 / Math.max(lh, la)), 0.95 / Math.max(lh * la, 1));
  const pmf = (l: number) => {
    const lf = [0];
    for (let k = 1; k < N; k++) lf.push(lf[k - 1] + Math.log(k));
    let t = Math.log(l);
    let p: number[] = [];
    for (let i = 0; i < 60; i++) {
      const w = lf.map((f, k) => Math.exp(k * t - width * f)),
        s = sum(w);
      p = w.map((x) => x / s);
      if (width === 1) break;
      const m = sum(p.map((x, k) => k * x)),
        v = sum(p.map((x, k) => (k - m) ** 2 * x));
      const d = (l - m) / v;
      t += d;
      if (Math.abs(d) < 1e-13) break;
    }
    return p;
  };
  const h = pmf(lh),
    a = pmf(la),
    g = h.map((x) => a.map((y) => x * y));
  g[0][0] *= 1 - lh * la * rho;
  g[0][1] *= 1 + lh * rho;
  g[1][0] *= 1 + la * rho;
  g[1][1] *= 1 - rho;
  const s = sum(g.map(sum));
  return g.map((r) => r.map((x) => x / s));
}
export type F = { p: [number, number, number]; g: number[][] };
export function forecast(lh: number, la: number, rho: number, width = 1): F {
  const g = grid(Math.exp(lh), Math.exp(la), rho, width);
  const p: [number, number, number] = [0, 0, 0];
  g.forEach((r, h) => r.forEach((x, a) => (p[h > a ? 0 : h === a ? 1 : 2] += x)));
  return { p, g };
}
export const res = (m: { hg: number; ag: number }) => (m.hg > m.ag ? 0 : m.hg === m.ag ? 1 : 2);
export const loss = {
  log: (f: { p: number[] }, m: any) => -Math.log(f.p[res(m)]),
  brier: (f: { p: number[] }, m: any) => sum(f.p.map((x, k) => (x - (k === res(m) ? 1 : 0)) ** 2)),
  rps: (f: { p: number[] }, m: any) => {
    const r = res(m),
      a = f.p[0] - (r === 0 ? 1 : 0),
      b = a + f.p[1] - (r === 1 ? 1 : 0);
    return (a * a + b * b) / 2;
  },
  exact: (f: F, m: any) => -Math.log(f.g[Math.min(m.hg, 10)][Math.min(m.ag, 10)]),
};
/** A small repeatable random source. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Mean of x with a 95% interval, resampling whole groups. */
export function boot(x: number[], g: string[], draws = 4000, seed = 1): [number, number, number] {
  const m = new Map<string, [number, number]>();
  x.forEach((v, i) => {
    const e = m.get(g[i]) ?? [0, 0];
    e[0] += v;
    e[1]++;
    m.set(g[i], e);
  });
  const b = [...m.values()],
    r = rng(seed),
    o: number[] = [];
  for (let k = 0; k < draws; k++) {
    let s = 0,
      n = 0;
    for (let i = 0; i < b.length; i++) {
      const e = b[(r() * b.length) | 0];
      s += e[0];
      n += e[1];
    }
    o.push(s / n);
  }
  o.sort((p, q) => p - q);
  return [mean(x), o[Math.floor(draws * 0.025)], o[Math.floor(draws * 0.975)]];
}
export const ci = (v: [number, number, number], d = 5, plus = true) => {
  const s = (x: number) => (plus && x >= 0 ? "+" : "") + x.toFixed(d);
  return `${s(v[0])} [${s(v[1])}, ${s(v[2])}]`;
};
/** Exact (Clopper-Pearson) 95% interval of a share, by bisection on the binomial tail. */
export function exactShare(k: number, n: number): [number, number] {
  const lf = [0];
  for (let i = 1; i <= n; i++) lf.push(lf[i - 1] + Math.log(i));
  const tail = (p: number, from: number, to: number) => {
    let s = 0;
    for (let i = from; i <= to; i++)
      s += Math.exp(lf[n] - lf[i] - lf[n - i] + i * Math.log(p) + (n - i) * Math.log(1 - p));
    return s;
  };
  const solve = (f: (p: number) => boolean) => {
    let a = 1e-12,
      b = 1 - 1e-12;
    for (let i = 0; i < 60; i++) {
      const c = (a + b) / 2;
      if (f(c)) a = c;
      else b = c;
    }
    return (a + b) / 2;
  };
  return [k === 0 ? 0 : solve((p) => tail(p, k, n) < 0.025), k === n ? 1 : solve((p) => tail(p, 0, k) > 0.025)];
}
/** Logistic regression of y on a + b * logit(p), by Newton. */
export function calibrate(p: number[], y: number[]): [number, number] {
  const x = p.map((q) => Math.log(q / (1 - q)));
  let a = 0,
    b = 1;
  for (let it = 0; it < 30; it++) {
    let g0 = 0,
      g1 = 0,
      h00 = 0,
      h01 = 0,
      h11 = 0;
    for (let i = 0; i < x.length; i++) {
      const m = 1 / (1 + Math.exp(-a - b * x[i])),
        w = m * (1 - m),
        d = y[i] - m;
      g0 += d;
      g1 += d * x[i];
      h00 += w;
      h01 += w * x[i];
      h11 += w * x[i] * x[i];
    }
    const det = h00 * h11 - h01 * h01;
    const da = (h11 * g0 - h01 * g1) / det,
      db = (h00 * g1 - h01 * g0) / det;
    a += da;
    b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return [a, b];
}
export const name = (m: M) => `${m.land}/${m.season}/${m.comp}/${m.home}/${m.away}`;
