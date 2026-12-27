/** Pitch maps: one way to smooth them, read them and add them up, for the 3D grass, the 2D board and the side panel. */
export type Cells = number[][];
export const WIDE = 210,
  DEEP = 136;

export type Action = "touch" | "shot";
/** One side's map; weight is how much of the action is expected to be theirs. */
export type Layer = { cells: Cells; side: "home" | "away"; weight: number };
/** The same map seen by the other side. */
export const turned = (c: Cells): Cells => c.toReversed().map((r) => r.toReversed());

/**
 * One smooth map, a value for every square metre of the pitch, drawn the same way on the grass, on the 2D board and in
 * the panel. Everything is kept attacking right; `flipped` turns it round for the side that attacks left.
 */
export type Field = Float32Array;
export const FX = 105,
  FY = 68,
  empty = (): Field => new Float32Array(FX * FY);
/** From few to many: a deep tone, the side's own colour, then almost white. */
export const TONES = {
  home: ["#4a2410", "#8f4417", "#e0752b", "#ffb347", "#fff0b8"],
  away: ["#14305c", "#1f57a6", "#4a90f0", "#7fc4ff", "#e2f6ff"],
} as const;
/** One touch or shot, spread softly over the grass round it. */
export const splat = (f: Field, x: number, y: number, r: number) => {
  const R = r * 2.6,
    i0 = Math.max(0, Math.ceil(x - R - 0.5)),
    i1 = Math.min(FX - 1, Math.floor(x + R - 0.5)),
    j0 = Math.max(0, Math.ceil(y - R - 0.5)),
    j1 = Math.min(FY - 1, Math.floor(y + R - 0.5));
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) f[j * FX + i]! += Math.exp(-((i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2) / (r * r));
};
export const flipped = (f: Field): Field => f.slice().reverse();
/** A coarser grid of shares, read smoothly at every square metre. */
export const fieldOf = (c: Cells, weight = 1): Field => {
  const out = empty(),
    rows = c.length,
    cols = c[0]!.length,
    all = total(c) || 1;
  for (let j = 0; j < FY; j++)
    for (let i = 0; i < FX; i++) {
      const x = Math.max(0, Math.min(cols - 1, ((i + 0.5) * cols) / FX - 0.5)),
        y = Math.max(0, Math.min(rows - 1, ((j + 0.5) * rows) / FY - 0.5)),
        a = Math.floor(x),
        b = Math.floor(y),
        u = x - a,
        v = y - b,
        a1 = Math.min(cols - 1, a + 1),
        b1 = Math.min(rows - 1, b + 1);
      out[j * FX + i] =
        ((c[b]![a]! * (1 - u) + c[b]![a1]! * u) * (1 - v) + (c[b1]![a]! * (1 - u) + c[b1]![a1]! * u) * v) *
        (weight / all);
    }
  return out;
};
const topOf = (f: Field) => f.slice().sort()[Math.floor(f.length * 0.985)]!,
  soft = (x: number, a: number, b: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
/** Strength from 0 to 1 against the busiest places; `least` keeps a single touch from looking like a hot spot. */
export const level = (f: Field, least = 0): Field => {
  const top = Math.max(least, topOf(f)) || 1;
  return f.map((v) => {
    const x = Math.min(1, v / top);
    return x * soft(x, 0.05, 0.3);
  });
};
/** Both sides on one map: a place takes the colour of whoever is there clearly more, stronger the busier and the clearer it is. */
export const shared = (h: Field, a: Field, least = 0): [Field, Field] => {
  const all = h.map((v, i) => v + a[i]!),
    top = Math.max(least, topOf(all)) || 1,
    one = (x: Field, y: Field) =>
      x.map((v, i) => {
        const t = all[i]!;
        return t ? soft((v - y[i]!) / t, 0.04, 0.5) * Math.sqrt(Math.min(1, t / top)) * soft(t / top, 0.03, 0.25) : 0;
      });
  return [one(h, a), one(a, h)];
};
/** Two channels per point, how strongly the home and the away colour show. */
export const lay = (home: Field | null, away: Field | null): Uint8Array => {
  const out = new Uint8Array(WIDE * DEEP * 2);
  for (const [n, f] of [home, away].entries())
    if (f)
      for (let y = 0; y < DEEP; y++) {
        const v = Math.max(0, Math.min(FY - 1, ((y + 0.5) * FY) / DEEP - 0.5)),
          j = Math.floor(v),
          dv = v - j,
          j1 = Math.min(FY - 1, j + 1);
        for (let x = 0; x < WIDE; x++) {
          const u = Math.max(0, Math.min(FX - 1, ((x + 0.5) * FX) / WIDE - 0.5)),
            i = Math.floor(u),
            du = u - i,
            i1 = Math.min(FX - 1, i + 1);
          out[(y * WIDE + x) * 2 + n] =
            255 *
            ((f[j * FX + i]! * (1 - du) + f[j * FX + i1]! * du) * (1 - dv) +
              (f[j1 * FX + i]! * (1 - du) + f[j1 * FX + i1]! * du) * dv);
        }
      }
  return out;
};
const ramp = (tones: readonly string[]) => {
  const c = tones.map((t) => [1, 3, 5].map((i) => parseInt(t.slice(i, i + 2), 16))),
    out = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * (c.length - 1),
      k = Math.min(c.length - 2, Math.floor(x));
    for (let n = 0; n < 3; n++) out[i * 3 + n] = c[k]![n]! + (c[k + 1]![n]! - c[k]![n]!) * (x - k);
  }
  return out;
};
const HOT = { home: ramp(TONES.home), away: ramp(TONES.away) };
/** A laid map as a picture, for the 2D board and the panel. */
export const picture = (rg: Uint8Array): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = WIDE;
  c.height = DEEP;
  const x = c.getContext("2d")!,
    im = x.createImageData(WIDE, DEEP),
    d = im.data;
  for (let i = 0; i < WIDE * DEEP; i++) {
    const h = rg[i * 2]!,
      a = rg[i * 2 + 1]!,
      t = Math.max(h, a),
      r = h >= a ? HOT.home : HOT.away;
    d[i * 4] = r[t * 3]!;
    d[i * 4 + 1] = r[t * 3 + 1]!;
    d[i * 4 + 2] = r[t * 3 + 2]!;
    d[i * 4 + 3] = Math.min(235, t * 3.2);
  }
  x.putImageData(im, 0, 0);
  return c;
};
const total = (c: Cells) => c.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0);
/** Adds maps together, each counted as often as its owner is expected to act. */
export const blend = (list: { cells: Cells; weight: number }[]): Cells => {
  const w = list.reduce((s, x) => s + x.weight, 0) || 1;
  return list[0]!.cells.map((r, y) => r.map((_, x) => list.reduce((s, m) => s + m.cells[y]![x]! * m.weight, 0) / w));
};
/** Share of a map inside a rectangle given in metres, on a pitch of 105 by 68 attacking to the right. */
export const inside = (c: Cells, x0: number, x1: number, y0: number, y1: number, value?: Cells): number => {
  const rows = c.length,
    cols = c[0]!.length;
  let s = 0,
    t = 0;
  c.forEach((r, j) =>
    r.forEach((v, i) => {
      const w = v * (value ? value[j]![i]! : 1),
        ox = Math.max(0, Math.min(x1, ((i + 1) / cols) * 105) - Math.max(x0, (i / cols) * 105)) / (105 / cols),
        oy = Math.max(0, Math.min(y1, ((j + 1) / rows) * 68) - Math.max(y0, (j / rows) * 68)) / (68 / rows);
      t += w;
      s += w * ox * oy;
    }),
  );
  return s / (t || 1);
};
/** Shots by area, with the chance of at least one goal from each given the chance of any. */
export const areas = (c: Cells, finish: Cells, score: number | null) => {
  const six = [99.5, 105, 24.84, 43.16] as const,
    box = [88.5, 105, 13.84, 54.16] as const,
    rate = score === null ? null : -Math.log(1 - Math.min(0.999, score));
  const s = [inside(c, ...six), inside(c, ...box)] as const,
    g = [inside(c, ...six, finish), inside(c, ...box, finish)] as const,
    out = (share: number, goal: number) => ({ share, goal: rate === null ? null : 1 - Math.exp(-rate * goal) });
  return { six: out(s[0], g[0]), box: out(s[1] - s[0], g[1] - g[0]), far: out(1 - s[1], 1 - g[1]) };
};
export const sum = total;
