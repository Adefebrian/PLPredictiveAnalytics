// Developed by Adefebrian.com. See LICENSE and AI-POLICY.md.
/**
 * Does knowing a man's own take-on record help, and which match effects are real?
 *
 *   bun scripts/data/takeons-study.ts      writes data/processed/takeons-fit.json (needs takeons-events.json)
 *
 * It copies today's situation. After sixteen rounds a man's own numbers are known, or only his percentile among the men of
 * his position with 450 minutes, which is all that is published this season. The later rounds are then forecast, given the
 * minutes he played. Every setting used on one season was fitted on the other, so neither is judged with its own.
 */
import { join } from "node:path";
import { parseCsv } from "./lib/csv.ts";
import { same } from "./lib/people.ts";
import { club } from "./lib/clubs.ts";
import { atPercentile, dice, midRank, nb, nbLog, range80, type Place } from "./lib/takeons.ts";
const ROOT = join(import.meta.dir, "../.."),
  FIRST = 16,
  MIN = 450;
type Row = {
  src: "sb" | "wy";
  m: number;
  w: number;
  p: number;
  n: string;
  nick: string | null;
  team: string;
  opp: string;
  home: number;
  place: string | null;
  role?: string;
  ys?: number;
  start: number;
  on: number;
  min: number;
  poss: number;
  tried: number;
  won: number;
  tackw: number;
  ex: number[];
  tr: number[];
};
const rows = (await Bun.file(join(ROOT, "data/processed/takeons-events.json")).json()) as Row[],
  squads = parseCsv(await Bun.file(join(ROOT, "data/raw/nightly/squads.csv")).text()).filter(
    (r) => r.competition === "Premier League",
  );
export type Man = { p: number; broad: string; place: Place | "GK"; min: number; tried: number; won: number };
type Src = {
  early: Map<number, Man>;
  late: (Row & { broad: string; pl: string })[];
  all: Row[];
  rate: Record<string, { t: number; w: number }>;
  group: Record<string, { won: number[]; lost: number[]; mw: number; ml: number }>;
  pct: Map<number, { won: number; lost: number }>;
};
const GROUPS = ["Defender", "Midfielder", "Forward"],
  mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;

function load(src: "sb" | "wy", year: string): Src {
  const R = rows.filter((r) => r.src === src),
    label = squads.filter((r) => r.season === year),
    broad = new Map<number, string>(),
    fine = new Map<number, string>();
  const by = new Map<number, Row[]>();
  for (const r of R) by.set(r.p, [...(by.get(r.p) ?? []), r]);
  for (const [p, L] of by) {
    const here = label.filter((x) => x.club === club(L[0]!.team)),
      f = same(L[0]!.nick ?? L[0]!.n, here, (x) => x.player!) ?? same(L[0]!.n, here, (x) => x.player!),
      known = L.filter((r) => r.w <= FIRST),
      use = known.length ? known : L;
    const at: Record<string, number> = {};
    for (const r of use) if (r.place) at[r.place] = (at[r.place] ?? 0) + r.min;
    let pl = Object.entries(at).sort((a, b) => b[1] - a[1])[0]?.[0];
    let b =
      f?.player_position ??
      L[0]!.role ??
      (pl === "GK" ? "Goalkeeper" : ["CB", "FB"].includes(pl!) ? "Defender" : pl === "CF" ? "Forward" : "Midfielder");
    // Wyscout does not name the place: a man who acts far from the middle line of the pitch is a wide man
    if (!pl) {
      const wide =
        use.reduce((s, r) => s + r.ys! * r.min, 0) / use.reduce((s, r) => s + r.min, 0) > (b === "Defender" ? 29 : 25);
      pl =
        b === "Goalkeeper"
          ? "GK"
          : b === "Defender"
            ? wide
              ? "FB"
              : "CB"
            : wide
              ? "W"
              : b === "Forward"
                ? "CF"
                : "CM";
    }
    if (pl === "GK") b = "Goalkeeper";
    broad.set(p, b);
    fine.set(p, pl!);
  }
  const early = new Map<number, Man>();
  for (const r of R)
    if (r.w <= FIRST) {
      const m = early.get(r.p) ?? {
        p: r.p,
        broad: broad.get(r.p)!,
        place: fine.get(r.p) as Place,
        min: 0,
        tried: 0,
        won: 0,
      };
      m.min += r.min;
      m.tried += r.tried;
      m.won += r.won;
      early.set(r.p, m);
    }
  const rate: Src["rate"] = {};
  for (const k of [...new Set(fine.values()), ...GROUPS]) {
    const L = [...early.values()].filter((m) => m.place === k || m.broad === k);
    const min = L.reduce((s, m) => s + m.min, 0);
    if (min)
      rate[k] = {
        t: (90 * L.reduce((s, m) => s + m.tried, 0)) / min,
        w: (90 * L.reduce((s, m) => s + m.won, 0)) / min,
      };
  }
  const group: Src["group"] = {},
    pct: Src["pct"] = new Map();
  for (const g of GROUPS) {
    const L = [...early.values()].filter((m) => m.broad === g && m.min >= MIN),
      won = L.map((m) => (90 * m.won) / m.min),
      lost = L.map((m) => (90 * (m.tried - m.won)) / m.min),
      a = midRank(won),
      b = midRank(lost);
    L.forEach((m, i) => pct.set(m.p, { won: Math.round(a[i]! * 10) / 10, lost: Math.round(b[i]! * 10) / 10 }));
    group[g] = {
      won: won.toSorted((x, y) => x - y),
      lost: lost.toSorted((x, y) => x - y),
      mw: mean(won),
      ml: mean(lost),
    };
  }
  return {
    early,
    late: R.filter((r) => r.w > FIRST && broad.get(r.p) !== "Goalkeeper").map((r) => ({
      ...r,
      broad: broad.get(r.p)!,
      pl: fine.get(r.p)!,
    })),
    all: R,
    rate,
    group,
    pct,
  };
}
const S = { sb: load("sb", "2015"), wy: load("wy", "2017") },
  OTHER = { sb: "wy", wy: "sb" } as const;

/** What is known of him after the first part: from his own counts, or from his percentile through the other season's men, scaled to this season's level. */
function known(src: "sb" | "wy", p: number, how: "own" | "percentile"): { t: number; w: number; n90: number } | null {
  const s = S[src],
    m = s.early.get(p);
  if (!m || !m.min) return null;
  const n90 = m.min / 90;
  if (how === "own") return { t: m.tried / n90, w: m.won / n90, n90 };
  const q = s.pct.get(p);
  if (!q) return null;
  const g = s.group[m.broad]!,
    o = S[OTHER[src]].group[m.broad]!,
    w = (atPercentile(o.won, q.won) * g.mw) / o.mw,
    l = (atPercentile(o.lost, q.lost) * g.ml) / o.ml;
  return { t: w + l, w, n90 };
}
type Fit = { k: Record<string, number>; r: Record<string, number>; r0: Record<string, number> };
/** His rate for ninety minutes: what is known of him, pulled towards the usual man in his place by k matches' worth of that man. */
const rateOf = (
  src: "sb" | "wy",
  r: { p: number; pl: string; broad: string },
  how: "place" | "broad" | "own" | "percentile",
  f: Fit,
) => {
  const s = S[src],
    base = s.rate[how === "broad" ? r.broad : r.pl]!.t;
  if (how === "place" || how === "broad") return base;
  const x = known(src, r.p, how);
  return x ? (x.t * x.n90 + base * f.k[r.broad]!) / (x.n90 + f.k[r.broad]!) : base;
};
type Extra = (r: Src["late"][number]) => number;
const score = (
  src: "sb" | "wy",
  how: "place" | "broad" | "own" | "percentile",
  f: Fit,
  extra: Extra = () => 1,
  only?: string,
) =>
  S[src].late
    .filter((r) => !only || r.broad === only)
    .map((r) => {
      const mu = Math.max(0.01, (rateOf(src, r, how, f) * r.min) / 90) * extra(r),
        size = how === "place" || how === "broad" ? f.r0[r.broad]! : f.r[r.broad]!;
      return { m: r.m, p: r.p, ll: nbLog(r.tried, mu, size), mu, size, n: r.tried, known: !!S[src].pct.get(r.p) };
    });
const total = (v: { ll: number }[]) => v.reduce((s, x) => s + x.ll, 0);
/** Tries a grid, then a finer one round the best. */
function best(f: (x: number) => number, lo: number, hi: number) {
  let a = Math.log(lo),
    b = Math.log(hi),
    x = a;
  for (let round = 0; round < 4; round++) {
    let top = -Infinity;
    for (let i = 0; i <= 12; i++) {
      const y = a + ((b - a) * i) / 12,
        v = f(Math.exp(y));
      if (v > top) {
        top = v;
        x = y;
      }
    }
    const w = (b - a) / 8;
    a = x - w;
    b = x + w;
  }
  return Math.exp(x);
}
function fit(src: "sb" | "wy"): Fit {
  const f: Fit = { k: {}, r: {}, r0: {} };
  for (const g of GROUPS) {
    f.r0[g] = best((x) => total(score(src, "place", { ...f, r0: { ...f.r0, [g]: x } }, undefined, g)), 0.2, 50);
    f.k[g] = 4;
    f.r[g] = 3;
    for (let i = 0; i < 3; i++) {
      f.k[g] = best((x) => total(score(src, "own", { ...f, k: { ...f.k, [g]: x } }, undefined, g)), 0.3, 60);
      f.r[g] = best((x) => total(score(src, "own", { ...f, r: { ...f.r, [g]: x } }, undefined, g)), 0.2, 50);
    }
  }
  return f;
}
const F = { sb: fit("sb"), wy: fit("wy") };
/** Mean gain for a man's match and the middle 95% when whole matches are drawn again. */
function gain(a: { m: number; ll: number }[], b: { m: number; ll: number }[]) {
  const by = new Map<number, [number, number]>();
  a.forEach((x, i) => {
    const o = by.get(x.m) ?? [0, 0];
    o[0] += b[i]!.ll - x.ll;
    o[1]++;
    by.set(x.m, o);
  });
  const v = [...by.values()],
    u = dice(7),
    out: number[] = [];
  for (let k = 0; k < 2000; k++) {
    let s = 0,
      n = 0;
    for (let i = 0; i < v.length; i++) {
      const q = v[Math.floor(u() * v.length)]!;
      s += q[0];
      n += q[1];
    }
    out.push(s / n);
  }
  out.sort((x, y) => x - y);
  return { mean: v.reduce((s, q) => s + q[0], 0) / a.length, low: out[50]!, high: out[1949]! };
}
const say = (g: { mean: number; low: number; high: number }) =>
  `${g.mean >= 0 ? "+" : ""}${g.mean.toFixed(4)} [${g.low.toFixed(4)}, ${g.high.toFixed(4)}]`;
const report: Record<string, unknown> = {};
for (const src of ["sb", "wy"] as const) {
  const f = F[OTHER[src]],
    L = S[src].late,
    place = score(src, "place", f),
    broad = score(src, "broad", f),
    own = score(src, "own", f),
    pct = score(src, "percentile", f),
    pick = <T extends { known: boolean }>(v: T[]) => v.filter((x) => x.known);
  console.log(
    `\n== ${src}: ${L.length} men's matches in rounds ${FIRST + 1} to 38, settings from the other season`,
    JSON.stringify(f, (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)),
  );
  console.log(
    "log likelihood per man and match: broad",
    (total(broad) / L.length).toFixed(4),
    "place",
    (total(place) / L.length).toFixed(4),
    "percentile",
    (total(pct) / L.length).toFixed(4),
    "own counts",
    (total(own) / L.length).toFixed(4),
  );
  const G = {
    place: gain(broad, place),
    percentile: gain(place, pct),
    percentileKnown: gain(pick(place), pick(pct)),
    own: gain(place, own),
    ownOverPercentile: gain(pick(pct), pick(own)),
  };
  for (const [k, v] of Object.entries(G)) console.log(k.padEnd(20), say(v));
  // the 80% range: how often it held, and how often the model itself says it should (whole numbers make it more than 80%)
  const hold = (v: typeof pct) => {
    let a = 0,
      b = 0,
      n = 0,
      below = 0,
      above = 0;
    for (const x of v) {
      const p = nb(x.mu, x.size),
        [lo, hi] = range80(p);
      a += +(x.n >= lo && x.n <= hi);
      below += +(x.n < lo);
      above += +(x.n > hi);
      for (let i = lo; i <= hi; i++) b += p[i]!;
      n++;
    }
    return { held: a / n, expected: b / n, below: below / n, above: above / n, n };
  };
  const H = { all: hold(pct), known: hold(pick(pct)), place: hold(place) };
  for (const [k, h] of Object.entries(H))
    console.log(
      "80% range",
      k.padEnd(6),
      "held",
      h.held.toFixed(3),
      "should",
      h.expected.toFixed(3),
      "below",
      h.below.toFixed(3),
      "above",
      h.above.toFixed(3),
      h.n,
    );
  const mu = pct.reduce((s, x) => s + x.mu, 0),
    nn = pct.reduce((s, x) => s + x.n, 0);
  console.log("expected", mu.toFixed(0), "real", nn);
  report[src] = { settings: f, gains: G, range: H, level: { expected: mu, real: nn } };
}
/* ---------- success ---------- */
const bin = (won: number, n: number, q: number) => won * Math.log(q) + (n - won) * Math.log(1 - q);
const pastOf = (src: "sb" | "wy", r: Src["late"][number], how: "one" | "place" | "own" | "percentile", k: number) => {
  const s = S[src],
    all = [...s.early.values()],
    one = all.reduce((a, m) => a + m.won, 0) / all.reduce((a, m) => a + m.tried, 0),
    base = how === "one" ? one : s.rate[r.pl]!.w / s.rate[r.pl]!.t;
  if (how === "one" || how === "place") return base;
  const x = known(src, r.p, how);
  return x && x.t > 0 ? (x.w * x.n90 + base * k) / (x.t * x.n90 + k) : base;
};
const past = (src: "sb" | "wy", how: "one" | "place" | "own" | "percentile", k: number) =>
  S[src].late
    .filter((r) => r.tried)
    .map((r) => ({ m: r.m, ll: bin(r.won, r.tried, Math.min(0.97, Math.max(0.03, pastOf(src, r, how, k)))) }));
const KP = {
  sb: best((k) => total(past("sb", "own", k)), 1, 2000),
  wy: best((k) => total(past("wy", "own", k)), 1, 2000),
};
report.past = { k: KP };
for (const src of ["sb", "wy"] as const) {
  const k = KP[OTHER[src]];
  const g = {
    place: gain(past(src, "one", k), past(src, "place", k)),
    percentile: gain(past(src, "place", k), past(src, "percentile", k)),
    own: gain(past(src, "place", k), past(src, "own", k)),
  };
  console.log(
    `\n== success, ${src}: prior of ${k.toFixed(0)} take-ons;`,
    Object.entries(g)
      .map(([a, b]) => a + " " + say(b))
      .join(" | "),
  );
  (report.past as any)[src] = g;
}
/* ---------- match effects, one at a time on top of the percentile rate ---------- */
const possOf = new Map<string, number>(),
  against = new Map<string, number>(); // first part: a side's usual share of the ball, and take-ons tried against it next to what those men usually try
for (const src of ["sb", "wy"] as const) {
  const t = new Map<string, { p: number; n: number; a: number; e: number }>(),
    at = (k: string) => {
      let o = t.get(k);
      if (!o) t.set(k, (o = { p: 0, n: 0, a: 0, e: 0 }));
      return o;
    };
  for (const r of S[src].all)
    if (r.w <= FIRST) {
      const o = at(r.team);
      o.p += r.poss;
      o.n++;
      const m = S[src].early.get(r.p)!;
      if (m.place === "GK") continue;
      const z = at(r.opp);
      z.a += r.tried;
      z.e += ((m.tried / m.min) * r.min + (S[src].rate[m.place]!.t * r.min) / 90) / 2;
    }
  for (const [k, o] of t) {
    possOf.set(src + k, o.p / o.n);
    against.set(src + k, o.a / o.e);
  }
}
const EFFECTS: Record<string, (r: Src["late"][number]) => number> = {
  "opponent (lets more past)": (r) => Math.log(against.get(r.src + r.opp)!),
  "expected share of the ball": (r) =>
    Math.log(
      Math.max(0.2, 0.5 + possOf.get(r.src + r.team)! - possOf.get(r.src + r.opp)!) / possOf.get(r.src + r.team)!,
    ),
  home: (r) => (r.home ? 0.5 : -0.5),
  "came on": (r) => (r.start ? 0 : 1),
  "rounds 17 to 38, all men": () => 1,
};
const bestSlope = (f: (x: number) => number) => {
  let a = -2,
    b = 2,
    x = 0;
  for (let i = 0; i < 5; i++) {
    let top = -Infinity;
    for (let j = 0; j <= 16; j++) {
      const y = a + ((b - a) * j) / 16,
        v = f(y);
      if (v > top) {
        top = v;
        x = y;
      }
    }
    const w = (b - a) / 10;
    a = x - w;
    b = x + w;
  }
  return x;
};
const E: Record<string, unknown> = {};
console.log("\n== match effects (slope fitted on the other season)");
for (const [name, e] of Object.entries(EFFECTS)) {
  const slope = Object.fromEntries(
    (["sb", "wy"] as const).map((src) => [
      src,
      bestSlope((b) => total(score(src, "percentile", F[OTHER[src]], (r) => Math.exp(b * e(r))))),
    ]),
  ) as Record<"sb" | "wy", number>;
  const g = Object.fromEntries(
    (["sb", "wy"] as const).map((src) => [
      src,
      gain(
        score(src, "percentile", F[OTHER[src]]),
        score(src, "percentile", F[OTHER[src]], (r) => Math.exp(slope[OTHER[src]] * e(r))),
      ),
    ]),
  );
  E[name] = { slope, gain: g };
  console.log(
    name.padEnd(28),
    "slope sb",
    slope.sb.toFixed(2),
    "wy",
    slope.wy.toFixed(2),
    "| gain on sb",
    say(g.sb!),
    "| on wy",
    say(g.wy!),
  );
}
/* the score at the time: men's own expected tries spread over the minutes behind, level and ahead */
{
  const factor = (src: "sb" | "wy") => {
      const a = [0, 0, 0],
        b = [0, 0, 0];
      for (const r of S[src].late) {
        const rt = rateOf(src, r, "percentile", F[OTHER[src]]) / 90;
        for (let i = 0; i < 3; i++) {
          a[i]! += r.tr[i]!;
          b[i]! += rt * r.ex[i]!;
        }
      }
      const all = (a[0]! + a[1]! + a[2]!) / (b[0]! + b[1]! + b[2]!);
      return a.map((x, i) => x / b[i]! / all);
    },
    f = { sb: factor("sb"), wy: factor("wy") };
  const g = Object.fromEntries(
    (["sb", "wy"] as const).map((src) => [
      src,
      gain(
        score(src, "percentile", F[OTHER[src]]),
        score(src, "percentile", F[OTHER[src]], (r) => r.ex.reduce((s, x, i) => s + x * f[OTHER[src]][i]!, 0) / r.min),
      ),
    ]),
  );
  E["score at the time"] = { factor: f, gain: g };
  console.log(
    "behind, level, ahead",
    JSON.stringify(f, (_, v) => (typeof v === "number" ? +v.toFixed(3) : v)),
    "| gain on sb",
    say(g.sb!),
    "| on wy",
    say(g.wy!),
  );
}
report.effects = E;
/* ---------- whole sides: does the sum of the men spread as wide as real sides do, and is the level steady through a season ---------- */
for (const src of ["sb", "wy"] as const) {
  const v = score(src, "percentile", F[OTHER[src]]),
    side = new Map<string, { mu: number; va: number; n: number }>();
  S[src].late.forEach((r, i) => {
    const k = r.m + r.team,
      o = side.get(k) ?? { mu: 0, va: 0, n: 0 },
      x = v[i]!;
    o.mu += x.mu;
    o.va += x.mu + x.mu ** 2 / x.size;
    o.n += x.n;
    side.set(k, o);
  });
  const L = [...side.values()],
    level = mean(L.map((o) => o.n)) / mean(L.map((o) => o.mu)),
    spread = mean(L.map((o) => (o.n - o.mu * level) ** 2 / (o.va * level))),
    held = mean(L.map((o) => +(Math.abs(o.n - o.mu * level) <= 1.2816 * Math.sqrt(o.va * level))));
  const per = (f: (r: Row) => boolean) => {
      const R = S[src].all.filter(f),
        m = new Set(R.map((r) => r.m + r.team)).size;
      return { tried: R.reduce((s, r) => s + r.tried, 0) / m, won: R.reduce((s, r) => s + r.won, 0) / m };
    },
    sides = { early: per((r) => r.w <= FIRST), late: per((r) => r.w > FIRST), all: per(() => true) };
  (report[src] as any).side = { spread, held, sides };
  console.log(
    `\n== whole sides, ${src}: squared error over the model's own variance ${spread.toFixed(2)} (1 is right), 80% range held ${held.toFixed(3)}; tried a side early ${sides.early.tried.toFixed(2)} late ${sides.late.tried.toFixed(2)}, completed ${sides.early.won.toFixed(2)} and ${sides.late.won.toFixed(2)}`,
  );
  // chance of at least one completed: said against seen
  const bins: [number, number, number][] = Array.from({ length: 5 }, () => [0, 0, 0]);
  S[src].late.forEach((r, i) => {
    const x = v[i]!,
      q = x.mu * pastOf(src, r, "place", 0),
      said = 1 - (x.size / (x.size + q)) ** x.size,
      b = bins[Math.min(4, Math.floor(said * 5))]!;
    b[0] += said;
    b[1] += +(r.won > 0);
    b[2]++;
  });
  (report[src] as any).any = bins.map((b) => b.map((x, i) => (i < 2 ? +(x / Math.max(1, b[2])).toFixed(3) : x)));
  console.log(
    "at least one completed, said and seen:",
    bins.map((b) => `${(b[0] / b[2]).toFixed(2)} ${(b[1] / b[2]).toFixed(2)} (${b[2]})`).join(", "),
  );
}
/* ---------- styles: how many matches until half of what sets a man apart from others in his place is really his ---------- */
const STYLE = {
    take: "tried",
    cross: "cross",
    long: "long",
    through: "through",
    box: "box",
    lay: "lay",
    aerial: "aer",
    air: "aerw",
    tackle: "tack",
    high: "high",
    sweep: "sweep",
    launch: "launch",
    throws: "throws",
    claim: "claim",
    punch: "punch",
  } as const,
  KEEPER = ["sweep", "launch", "throws", "claim", "punch"];
const corr = (a: number[], b: number[]) => {
  const x = mean(a),
    y = mean(b);
  let s = 0,
    p = 0,
    q = 0;
  a.forEach((v, i) => {
    s += (v - x) * (b[i]! - y);
    p += (v - x) ** 2;
    q += (b[i]! - y) ** 2;
  });
  return s / Math.sqrt(p * q);
};
const half: Record<string, { corr: number; matches: number; men: number }> = {},
  roles: Record<string, Record<string, number>> = {};
{
  const s = S.sb,
    sum = new Map<string, any>();
  for (const r of s.all as any[]) {
    const k = r.p + (r.w <= FIRST ? "a" : "b"),
      o = sum.get(k) ?? { p: r.p, min: 0 };
    o.min += r.min;
    for (const c of Object.values(STYLE)) o[c] = (o[c] ?? 0) + (r[c] ?? 0);
    sum.set(k, o);
  }
  for (const [name, c] of Object.entries(STYLE)) {
    const a: number[] = [],
      b: number[] = [],
      t: number[] = [];
    const want = KEEPER.includes(name) ? ["GK"] : ["CB", "FB", "DM", "CM", "AM", "W", "CF"];
    for (const pl of want) {
      const L = [...s.early.values()]
        .filter((m) => m.place === pl)
        .map((m) => [sum.get(m.p + "a"), sum.get(m.p + "b")])
        .filter(([x, y]) => x && y && x.min >= MIN && y.min >= MIN);
      if (L.length < 6) continue;
      const z = (i: 0 | 1) => {
        const v = L.map((q) => (90 * q[i][c]) / q[i].min),
          m = mean(v),
          d = Math.sqrt(mean(v.map((x) => (x - m) ** 2))) || 1;
        return v.map((x) => (x - m) / d);
      };
      a.push(...z(0));
      b.push(...z(1));
      t.push(...L.map(([x, y]) => Math.sqrt((x.min * y.min) / 8100)));
    }
    const r = corr(a, b);
    half[name] = { corr: +r.toFixed(3), matches: +((mean(t) * (1 - r)) / Math.max(0.05, r)).toFixed(2), men: a.length };
  }
  // the usual man of each place, for ninety minutes, over the whole season
  const spot = new Map<number, string>(),
    wide = new Map<number, string>();
  for (const m of s.early.values()) {
    spot.set(m.p, m.place);
    wide.set(m.p, m.broad);
  }
  for (const r of s.late) {
    spot.set(r.p, r.pl);
    wide.set(r.p, r.broad);
  }
  const add = (k: string, r: any) => {
    const o = (roles[k] ??= { min: 0, won: 0 });
    o.min! += r.min;
    o.won! += r.won;
    for (const c of Object.values(STYLE)) o[c] = (o[c] ?? 0) + (r[c] ?? 0);
  };
  for (const r of s.all as any[]) {
    const p = r.place ?? spot.get(r.p);
    if (!p) continue;
    if (p === "GK") add("Goalkeeper", r);
    else {
      add(p, r);
      const b = wide.get(r.p);
      if (b && b !== "Goalkeeper") add(b, r);
    }
  }
}
console.log(
  "\n== styles, StatsBomb: rounds 1 to 16 against 17 to 38 inside the same place\n",
  Object.entries(half)
    .map(([k, v]) => `${k} ${v.corr} (${v.matches} matches, ${v.men} men)`)
    .join(", "),
);
report.styles = {
  half,
  roles: Object.fromEntries(
    Object.entries(roles).map(([k, o]) => [
      k,
      Object.fromEntries([
        ["nineties", Math.round(o.min! / 90)],
        ["won", (90 * o.won!) / o.min!],
        ...Object.entries(STYLE).map(([n, c]) => [n, (90 * o[c]!) / o.min!]),
      ]),
    ]),
  ),
};
/* ---------- what the forecast needs: the spread of men in each position on the StatsBomb level, both seasons together ---------- */
const spreadOf = Object.fromEntries(
  GROUPS.map((g) => {
    const a = S.sb.group[g]!,
      b = S.wy.group[g]!;
    const both = (k: "won" | "lost", m: "mw" | "ml") =>
      [...a[k], ...b[k].map((x) => (x * a[m]) / b[m])].toSorted((x, y) => x - y).map((x) => +x.toFixed(4));
    return [g, { won: both("won", "mw"), lost: both("lost", "ml") }];
  }),
);
const mid = (x: number, y: number) => Math.sqrt(x * y);
report.use = {
  spread: spreadOf,
  k: Object.fromEntries(GROUPS.map((g) => [g, mid(F.sb.k[g]!, F.wy.k[g]!)])),
  r: Object.fromEntries(GROUPS.map((g) => [g, mid(F.sb.r[g]!, F.wy.r[g]!)])),
  r0: Object.fromEntries(GROUPS.map((g) => [g, mid(F.sb.r0[g]!, F.wy.r0[g]!)])),
};
console.log(
  "\n== used:",
  JSON.stringify({ ...(report.use as any), spread: undefined }, (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)),
  "men in the spread",
  GROUPS.map((g) => (spreadOf[g] as any).won.length).join(", "),
);
await Bun.write(join(ROOT, "data/processed/takeons-fit.json"), JSON.stringify(report, null, 1));
