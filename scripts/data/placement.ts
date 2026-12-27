/**
 * Where in the goal each player is likely to shoot.
 *
 *   bun scripts/data/placement.ts      writes data/placement.json
 *
 * Three steps, each from recorded shots:
 *   1. where he shoots from and with what: his own shots (big five leagues, 2014 to 2022), mixed with his position's
 *      pattern; the fewer he has, the more the pattern counts;
 *   2. where such a shot ends: shots taken near the same spot with the same foot (StatsBomb open data, open play),
 *      a left foot being a right foot in the mirror;
 *   3. nothing else. A man's own habit beyond that was tested on left-out matches and made guesses worse
 *      (scripts/data/test-placement.ts), so it is not used and the page does not claim it.
 * `table` holds the same knowledge by distance, angle and foot, for drawing one shot in a simulated match.
 */
import { join, resolve } from "node:path";
import { alike, BAR, HALF, mirrored, read, type Placed } from "./lib/aim.ts";
const ROOT = resolve(import.meta.dir, "../.."),
  json = (p: string) => Bun.file(join(ROOT, p)).json();
const PRIOR = 25,
  GW = 24,
  GH = 8,
  CW = (2 * HALF) / GW,
  CH = BAR / GH,
  SOFT = 0.34;
const src = await json("data/processed/own-shots.json"),
  { cols: COLS, rows: ROWS } = src as { cols: number; rows: number },
  bodies = (await json("data/physique.json")) as any[];
const every = read((await json("data/raw/statsbomb/placed-shots.json")).shots),
  open = every.filter((s) => s.kind === "Open Play");
/* a left foot is a right foot in the mirror, and a header has two mirror images */
const pool = {
  right: open.flatMap((s) => (s.body === "right" ? [s] : s.body === "left" ? [mirrored(s)] : [])),
  head: open.flatMap((s) => (s.body === "head" ? [s, mirrored(s)] : [])),
};

/* ---------- from every part of the pitch: how such a shot ends ---------- */
type Ends = { ends: number[]; goal: number[]; grid: Float64Array };
const blur = (g: Float64Array, u: number, v: number, w: number) => {
  let t = 0;
  const add: [number, number][] = [];
  for (let r = 0; r < GH; r++) {
    const dv = ((r + 0.5) * CH - v) / SOFT;
    if (dv * dv > 9) continue;
    for (let c = 0; c < GW; c++) {
      const du = (-HALF + (c + 0.5) * CW - u) / SOFT;
      if (du * du > 9) continue;
      const e = Math.exp(-(du * du + dv * dv) / 2);
      t += e;
      add.push([r * GW + c, e]);
    }
  }
  for (const [i, e] of add) g[i]! += (w * e) / t;
};
const blank = (): Ends => ({
  ends: new Array(10).fill(0),
  goal: new Array(6).fill(0),
  grid: new Float64Array(GW * GH),
});
const gather = (list: Placed[], weigh: (s: Placed) => number) => {
  const o = blank();
  let t = 0;
  for (const s of list) {
    const w = weigh(s);
    if (!w) continue;
    t += w;
    o.ends[s.end]! += w;
    if (s.out === "goal") o.goal[s.end]! += w;
    if (s.v !== null && s.end < 6) blur(o.grid, s.u, s.v, w);
  }
  return { ...o, t };
};
const usual = Object.fromEntries((["right", "head"] as const).map((b) => [b, gather(pool[b], () => 1)])) as Record<
  "right" | "head",
  ReturnType<typeof gather>
>;
/** Shots near this spot, with a little of the usual shot of that kind where few were taken. */
const from = (far: number, side: number, b: "right" | "head"): Ends => {
  const near = gather(pool[b], (s) => alike(far, side, s)),
    a = 8,
    z = near.t + a,
    m = (x: number, y: number) => (x + (a * y) / usual[b].t) / z;
  return {
    ends: near.ends.map((x, i) => m(x, usual[b].ends[i]!)),
    goal: near.goal.map((x, i) => m(x, usual[b].goal[i]!)),
    grid: near.grid.map((x, i) => m(x, usual[b].grid[i]!)),
  };
};
const flip = (e: Ends): Ends => ({
  ends: [2, 1, 0, 5, 4, 3, 7, 6, 8, 9].map((i) => e.ends[i]!),
  goal: [2, 1, 0, 5, 4, 3].map((i) => e.goal[i]!),
  grid: e.grid.map((_, i) => e.grid[Math.floor(i / GW) * GW + GW - 1 - (i % GW)]!),
});
const memo = new Map<string, Ends>(),
  ending = (x: number, y: number, body: string): Ends => {
    const far = Math.max(1, Math.round(105 - x)),
      side = Math.round(y - 34),
      k = `${far}|${side}|${body}`;
    let e = memo.get(k);
    if (!e)
      memo.set(k, (e = body === "left" ? flip(from(far, -side, "right")) : from(far, side, body as "right" | "head")));
    return e;
  };

/* ---------- which foot, for a man with no record: his stronger foot and the spot ---------- */
const text = (await Bun.file(join(ROOT, "data/raw/shots-1421/shots_dataset_cleaned.csv")).text()).split("\n"),
  feet: Record<string, Float64Array> = {
    right: new Float64Array(COLS * ROWS * 2),
    left: new Float64Array(COLS * ROWS * 2),
  };
const cell = (x: number, y: number) =>
  Math.min(ROWS - 1, Math.max(0, Math.floor(y * ROWS))) * COLS + Math.min(COLS - 1, Math.max(0, Math.floor(x * COLS)));
{
  const H = text[0]!.split(",").map((x) => x.replaceAll('"', "")),
    tail = H.length,
    at = (n: string) => H.indexOf(n) - tail; // counted from the end: names may hold commas
  const X = at("X"),
    Y = at("Y"),
    T = at("shotType"),
    P = at("Preffered_Foot"),
    S = at("situation");
  for (const l of text.slice(1)) {
    const f = l.split(",");
    if (f.length < tail) continue;
    const g = (i: number) => f[f.length + i]!.replaceAll('"', ""),
      own = feet[g(P) === "LeftFoot" ? "left" : g(P) === "RightFoot" ? "right" : ""],
      b = g(T);
    if (!own || g(S) === "Penalty" || (b !== "LeftFoot" && b !== "RightFoot")) continue;
    own[cell(+g(X), 1 - +g(Y)) * 2 + (b === "RightFoot" ? 0 : 1)]!++;
  }
}
const strong = (foot: string, c: number) => {
  const f = feet[foot]!,
    all = f.reduce((s, x, i) => (i % 2 ? s : s + x), 0) / f.reduce((s, x) => s + x, 0);
  return (f[c * 2]! + 12 * all) / (f[c * 2]! + f[c * 2 + 1]! + 12);
};
const rightShare = (foot: string | null, c: number) =>
  foot === "left"
    ? strong("left", c)
    : foot === "right"
      ? strong("right", c)
      : foot === "both"
        ? (strong("left", c) + strong("right", c)) / 2
        : 0.72 * strong("right", c) + 0.28 * strong("left", c);

/* ---------- each player ---------- */
const footOf = new Map(bodies.map((b) => [`${b.club}|${b.player}`, b.foot as string | null]));
const LEVELS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ",
  pack = (g: Float64Array) => {
    const top = Math.max(...g) || 1;
    return Array.from(g, (v) => LEVELS[Math.round((v / top) * 61)]).join("");
  },
  r4 = (v: number[]) => v.map((x) => +x.toFixed(4));
const players = src.players.map((p: any) => {
  const own = p.own as [number, number, string][],
    w = own.length / (own.length + PRIOR),
    foot = footOf.get(`${p.club}|${p.player}`) ?? null,
    pat = p.places.map((k: string) => src.patterns[k]),
    total = pat.reduce((s: number, q: any) => s + q.shot.reduce((a: number, b: number) => a + b, 0), 0) || 1;
  const sum: Record<string, { w: number; e: Ends }> = {
      right: { w: 0, e: blank() },
      left: { w: 0, e: blank() },
      head: { w: 0, e: blank() },
    },
    put = (b: string, e: Ends, v: number) => {
      if (v <= 0) return;
      const t = sum[b]!;
      t.w += v;
      e.ends.forEach((x, i) => {
        t.e.ends[i]! += x * v;
      });
      e.goal.forEach((x, i) => {
        t.e.goal[i]! += x * v;
      });
      e.grid.forEach((x, i) => {
        t.e.grid[i]! += x * v;
      });
    };
  for (const [x, y, b] of own) put(b, ending(x, y, b), w / own.length);
  for (const q of pat)
    q.shot.forEach((n: number, c: number) => {
      if (!n) return;
      const x = (((c % COLS) + 0.5) / COLS) * 105,
        y = ((Math.floor(c / COLS) + 0.5) / ROWS) * 68,
        h = q.headed[c]!,
        k = (1 - w) / total,
        r = rightShare(foot, c);
      if (x < 60) return;
      put("head", ending(x, y, "head"), h * k);
      put("right", ending(x, y, "right"), (n - h) * r * k);
      put("left", ending(x, y, "left"), (n - h) * (1 - r) * k);
    });
  const part = (b: string[]) => {
    const e = blank();
    let t = 0;
    for (const k of b) {
      const s = sum[k]!;
      t += s.w;
      s.e.ends.forEach((x, i) => {
        e.ends[i]! += x;
      });
      s.e.goal.forEach((x, i) => {
        e.goal[i]! += x;
      });
      s.e.grid.forEach((x, i) => {
        e.grid[i]! += x;
      });
    }
    return t ? { ends: r4(e.ends.map((x) => x / t)), goal: r4(e.goal.map((x) => x / t)), grid: pack(e.grid) } : null;
  };
  const kicked = sum.right!.w + sum.left!.w || 1;
  return {
    club: p.club,
    player: p.player,
    own: own.length,
    foot,
    right: +(sum.right!.w / kicked).toFixed(3),
    headed: +(sum.head!.w / (kicked + sum.head!.w)).toFixed(3),
    kick: part(["right", "left"]),
    head: part(["head"]),
  };
});

/* ---------- one shot in a simulated match: by distance, angle, foot and result ---------- */
const FAR = [0, 6, 10, 14, 19, 25, 60],
  SIDE = [-60, -9, -3, 3, 9, 60],
  TW = 28,
  TH = 10,
  STEP = 0.61,
  table: Record<string, number[]> = {}; // the picture reaches 8.54 m to each side and 6.1 m up
const tidy = (list: Placed[]) => {
  const g = new Array(TW * TH).fill(0);
  for (const s of list) {
    const c = Math.floor((s.u + (TW * STEP) / 2) / STEP),
      r = Math.floor((s.v ?? 1) / STEP);
    if (c >= 0 && c < TW && r >= 0 && r < TH) g[r * TW + c]++;
  }
  return g;
};
for (const b of ["right", "head"] as const)
  for (const o of ["goal", "saved", "off"] as const)
    for (let f = 0; f < FAR.length - 1; f++)
      for (let k = 0; k < SIDE.length - 1; k++)
        table[`${b}|${o}|${f}|${k}`] = tidy(
          pool[b].filter(
            (s) =>
              s.out === o &&
              s.v !== null &&
              s.far >= FAR[f]! &&
              s.far < FAR[f + 1]! &&
              s.side >= SIDE[k]! &&
              s.side < SIDE[k + 1]!,
          ),
        );
/* a blocked shot has no end point, only a count */ for (const b of ["right", "head"] as const)
  for (let f = 0; f < FAR.length - 1; f++)
    for (let k = 0; k < SIDE.length - 1; k++)
      table[`${b}|blocked|${f}|${k}`] = [
        pool[b].filter(
          (s) =>
            s.out === "blocked" &&
            s.far >= FAR[f]! &&
            s.far < FAR[f + 1]! &&
            s.side >= SIDE[k]! &&
            s.side < SIDE[k + 1]!,
        ).length,
      ];
for (const [kind, name] of [
  ["Penalty", "penalty"],
  ["Free Kick", "free kick"],
] as const)
  for (const o of ["goal", "saved", "off"] as const)
    table[`${name}|${o}`] = tidy(
      every
        .filter((s) => s.kind === kind && s.body !== "head" && s.out === o && s.v !== null)
        .map((s) => (s.body === "left" ? mirrored(s) : s)),
    );
await Bun.write(
  join(ROOT, "data/placement.json"),
  JSON.stringify({
    basis: { shots: open.length, matches: new Set(open.map((s) => s.m)).size, gain: "" },
    grid: { w: GW, h: GH },
    levels: LEVELS,
    far: FAR,
    side: SIDE,
    step: STEP,
    tw: TW,
    th: TH,
    table,
    players,
  }),
);
const say = (n: string) => {
  const p = players.find((x: any) => x.player === n);
  if (!p) return console.log(n, "not here");
  const e = p.kick.ends as number[],
    on = e.slice(0, 6).reduce((a, b) => a + b, 0);
  console.log(
    n,
    `own ${p.own}, right foot ${p.right}, headed ${p.headed} | on target ${on.toFixed(3)} wide ${(e[6]! + e[7]!).toFixed(3)} over ${e[8]} blocked ${e[9]} | left ${((e[0]! + e[3]!) / on).toFixed(2)} centre ${((e[1]! + e[4]!) / on).toFixed(2)} right ${((e[2]! + e[5]!) / on).toFixed(2)} low ${((e[0]! + e[1]! + e[2]!) / on).toFixed(2)} | goes in`,
    p.kick.goal.map((g: number, i: number) => (g / e[i]!).toFixed(2)).join(" "),
  );
};
[
  "Erling Haaland",
  "Bukayo Saka",
  "Alexander Isak",
  "Kai Havertz",
  "Virgil van Dijk",
  "Cole Palmer",
  "Bruno Fernandes",
].forEach(say);
const tables = Object.entries(table).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0)] as const);
console.log(
  "thin tables",
  tables.filter(([, n]) => n < 8).length,
  "of",
  tables.length,
  "| penalties",
  table["penalty|goal"]!.reduce((a, b) => a + b, 0),
  table["penalty|saved"]!.reduce((a, b) => a + b, 0),
);
