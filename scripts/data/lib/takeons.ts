// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/** The arithmetic behind data/takeons.json and data/styles.json, kept apart so that it can be tested. */

export const PLACES = ["CB", "FB", "DM", "CM", "AM", "W", "CF"] as const;
export type Place = (typeof PLACES)[number];
/** Transfermarkt's names for a place, as data/physique.json and data/player-maps.json hold them. */
export const PLACE_OF: Record<string, Place | "GK"> = {
  Goalkeeper: "GK",
  "Centre-Back": "CB",
  "Left-Back": "FB",
  "Right-Back": "FB",
  "Defensive Midfield": "DM",
  "Central Midfield": "CM",
  "Attacking Midfield": "AM",
  "Second Striker": "AM",
  "Left Midfield": "W",
  "Right Midfield": "W",
  "Left Winger": "W",
  "Right Winger": "W",
  "Centre-Forward": "CF",
};
/** Which fine places belong to a man of whom only the broad one is known. */
export const BROAD: Record<string, Place[]> = {
  Defender: ["CB", "FB"],
  Midfielder: ["DM", "CM", "AM", "W"],
  Forward: ["W", "CF"],
};

const LG = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2,
    -0.5395239384953e-5,
  ],
  small: number[] = [];
export function lgamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  let y = x,
    s = 1.000000000190015;
  const t = x + 5.5;
  for (const c of LG) s += c / ++y;
  return (x + 0.5) * Math.log(t) - t + Math.log((2.5066282746310005 * s) / x);
}
const fact = (n: number) => (small[n] ??= lgamma(n + 1));
/** Chance of exactly n when the mean is mu and the variance mu + mu squared / size. */
export function nbLog(n: number, mu: number, size: number): number {
  if (mu <= 0) return n === 0 ? 0 : -Infinity;
  return (
    lgamma(n + size) - lgamma(size) - fact(n) + size * Math.log(size / (size + mu)) + n * Math.log(mu / (size + mu))
  );
}
/** The same, as a list from nought upwards until almost nothing is left. */
export function nb(mu: number, size: number, max = 60): number[] {
  const o: number[] = [];
  let s = 0;
  for (let n = 0; n <= max && s < 0.999999; n++) {
    const p = Math.exp(nbLog(n, mu, size));
    o.push(p);
    s += p;
  }
  return o;
}
/** The narrowest pair of tenths: the first number with a tenth of the chance at or below it, and the first with nine tenths. */
export function range80(p: number[]): [number, number] {
  let s = 0,
    lo = -1,
    hi = p.length - 1;
  for (let n = 0; n < p.length; n++) {
    s += p[n]!;
    if (lo < 0 && s >= 0.1) lo = n;
    if (s >= 0.9) {
      hi = n;
      break;
    }
  }
  return [Math.max(0, lo), hi];
}

/** Middle rank in per cent: half of the men level with him count as below. This is how the publisher ranks. */
export function midRank(v: number[]): number[] {
  return v.map((x) => {
    let b = 0,
      e = 0;
    for (const y of v)
      if (y < x) b++;
      else if (y === x) e++;
    return (100 * (b + e / 2)) / v.length;
  });
}
/** The value that sits at a percentile in a list of real values. A share of men level at the bottom gives their value back, not a point above it. */
export function atPercentile(sorted: number[], pct: number): number {
  const n = sorted.length,
    at = Math.max(0, Math.min(n - 1, (pct / 100) * n - 0.5)),
    i = Math.floor(at),
    j = Math.min(n - 1, i + 1);
  let zero = 0;
  while (zero < n && sorted[zero] === 0) zero++;
  if (pct <= (100 * zero) / n) return 0;
  return sorted[i]! + (sorted[j]! - sorted[i]!) * (at - i);
}
/** The point on the bell curve that a percentile stands for (Acklam's formula, good to nine digits). */
export function bell(p: number): number {
  const a = [
      -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
      2.506628277459239,
    ],
    b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572],
    c = [
      -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968,
      2.938163982698783,
    ],
    d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  if (p <= 0) return -3;
  if (p >= 1) return 3;
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) /
      ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1)
    );
  }
  if (p > 1 - 0.02425) return -bell(1 - p);
  const q = p - 0.5,
    r = q * q;
  return (
    ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) /
    (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1)
  );
}
/** Repeatable random numbers from a whole-number seed. */
export function dice(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** One number drawn from a list of chances. */
export function pick(p: number[], u: number): number {
  const t = p.reduce((s, v) => s + v, 0);
  let x = u * t;
  for (let n = 0; n < p.length; n++) {
    x -= p[n]!;
    if (x < 0) return n;
  }
  return p.length - 1;
}
