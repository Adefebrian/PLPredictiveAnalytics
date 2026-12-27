/** Numbers and words the whole match screen shares. */
export const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Every chance reads the same, on every page: a percentage with one decimal. What is too small for that is "<0.1%", never zero; two digits asks for the exact figure, for the note that opens on it. */
export const pc = (p: number, digits = 1) =>
  p <= 0
    ? "none"
    : digits > 1
      ? exact(p)
      : p < 0.001
        ? "<0.1%"
        : p > 0.999 && p < 1
          ? ">99.9%"
          : `${(p * 100).toFixed(digits)}%`;
export const pcShort = (p: number) => pc(p);
/** 0.0007%, about 1 in 143,000. */
const exact = (p: number) =>
  p < 0.001
    ? `${Number((p * 100).toPrecision(2)).toLocaleString("en", { maximumFractionDigits: 20 })}%, about 1 in ${Number((1 / p).toPrecision(3)).toLocaleString("en")}`
    : p > 0.9999 && p < 1
      ? `all but 1 in ${Number((1 / (1 - p)).toPrecision(3)).toLocaleString("en")}`
      : `${(p * 100).toFixed(2)}%`;
/** The note itself, for a cell that says only "<0.1%". */
export const fine = (p: number, what: string) =>
  p > 0 && p < 0.001 ? ` data-tip="${esc(`${what}: ${exact(p)}`)}"` : "";
export type Range = { mean: number; p05: number; p25: number; p50: number; p75: number; p95: number };
export const n1 = (v: number) => (Math.abs(v) < 0.05 && v > 0 ? "under 0.1" : v.toFixed(1));
export const initials = (s: string) => {
  const w = s.split(" ");
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w.at(-1)![0] : "")).toUpperCase();
};
const apart = (a: string, b: string) => {
  const f = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)),
    [x, y] = [f(a), f(b)];
  return Math.hypot(...x.map((v, i) => v - y[i]!));
};
const bright = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** One mark colour per side on the dark page, taken from the shirts they wear, and never alike. */
export const marks = (home: string[], away: string[]): [string, string] => {
  const ok = (c: string) => bright(c) > 0.1,
    a = home.find(ok) ?? "#f3f5f6",
    b = away.find((c) => ok(c) && apart(a, c) > 110) ?? (apart(a, "#f3f5f6") > 110 ? "#f3f5f6" : "#8d98a1");
  return [a, b];
};
export const clash = (a: string, b: string) => apart(a, b) < 120;
