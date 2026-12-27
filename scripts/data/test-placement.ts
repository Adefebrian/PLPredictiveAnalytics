/**
 * Does it help to know from where, with which foot and by whom a shot is taken, when guessing where it ends?
 * Ten ends: six parts of the goal, wide left, wide right, over, blocked. Whole matches are left out in five turns.
 *   bun scripts/data/test-placement.ts
 */
import { alike, ENDS, mirrored, read, type Placed } from "./lib/aim.ts";
const raw = (await Bun.file(new URL("../../data/raw/statsbomb/placed-shots.json", import.meta.url)).json()).shots,
  all = read(raw).filter((s) => s.kind === "Open Play"),
  K = ENDS.length;
const fold = (m: number) => ((m * 2654435761) >>> 0) % 5,
  reaches = [0.08, 0.16, 0.28],
  weights = [5, 15, 40, 120, 400];
const loss: Record<string, number[]> = {},
  put = (k: string, i: number, v: number) => {
    (loss[k] ??= new Array(all.length).fill(0))[i] = v;
  };
const norm = (v: number[], prior: number[], a: number) => {
  const t = v.reduce((x, y) => x + y, 0) + a;
  return v.map((x, i) => (x + a * prior[i]!) / t);
};
for (let f = 0; f < 5; f++) {
  const train = all.filter((s) => fold(s.m) !== f),
    pool: Record<string, Placed[]> = { right: [], left: [], head: [] };
  for (const s of train) {
    pool[s.body]!.push(s);
    const q = mirrored(s);
    pool[q.body]!.push(q);
  }
  const flat = norm(
      ENDS.map((_, k) => train.filter((s) => s.end === k).length),
      ENDS.map(() => 1 / K),
      10,
    ),
    body = Object.fromEntries(
      Object.entries(pool).map(([b, l]) => [
        b,
        norm(
          ENDS.map((_, k) => l.filter((s) => s.end === k).length),
          flat,
          10,
        ),
      ]),
    ) as Record<string, number[]>;
  const said = (s: Placed, h: number) => {
    const c = new Array(K).fill(0);
    for (const o of pool[s.body]!) {
      const w = alike(s.far, s.side, o, h);
      if (w) c[o.end] += w;
    }
    return norm(c, body[s.body]!, 8);
  };
  // What a man does beyond what his places explain, from the matches kept in.
  const men = new Map<string, Placed[]>();
  for (const s of train) {
    const l = men.get(s.p);
    if (l) l.push(s);
    else men.set(s.p, [s]);
  }
  const cache = new Map<Placed, number[]>(),
    at = (s: Placed) => cache.get(s) ?? (cache.set(s, said(s, 0.16)), cache.get(s)!);
  all.forEach((s, i) => {
    if (fold(s.m) !== f) return;
    const lg = (p: number[]) => -Math.log(p[s.end]!);
    put("average", i, lg(flat));
    put("foot", i, lg(body[s.body]!));
    for (const h of reaches) put(`place ${h}`, i, lg(said(s, h)));
    const mine = men.get(s.p) ?? [],
      base = at(s);
    if (mine.length < 10) {
      for (const w of weights) put(`own ${w}`, i, lg(base));
      return;
    }
    const seen = new Array(K).fill(0),
      due = new Array(K).fill(0);
    for (const o of mine.slice(0, 120)) {
      seen[o.end]++;
      const e = at(o);
      for (let k = 0; k < K; k++) due[k] += e[k]!;
    }
    for (const w of weights) {
      const t = base.map((p, k) => p * ((seen[k] + w * p) / (due[k] + w * p))),
        z = t.reduce((x, y) => x + y, 0);
      put(`own ${w}`, i, lg(t.map((x) => x / z)));
    }
  });
}
const mean = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length,
  matches = [...new Set(all.map((s) => s.m))],
  byMatch = new Map(matches.map((m) => [m, [] as number[]]));
all.forEach((s, i) => byMatch.get(s.m)!.push(i));
const gap = (a: string, b: string, only = (_: number) => true) => {
  const sums = matches.map((m) => {
      const l = byMatch.get(m)!.filter(only);
      return [l.reduce((x, i) => x + loss[a]![i]! - loss[b]![i]!, 0), l.length];
    }),
    r: number[] = [];
  for (let k = 0; k < 1000; k++) {
    let x = 0,
      n = 0;
    for (let j = 0; j < sums.length; j++) {
      const q = sums[(Math.random() * sums.length) | 0]!;
      x += q[0]!;
      n += q[1]!;
    }
    r.push(x / n);
  }
  r.sort((x, y) => x - y);
  const t = sums.reduce((x, q) => [x[0]! + q[0]!, x[1]! + q[1]!], [0, 0]);
  return `${(t[0]! / t[1]!).toFixed(4)} [${r[25]!.toFixed(4)}, ${r[975]!.toFixed(4)}] on ${t[1]} shots`;
};
console.log(all.length, "open-play shots in", matches.length, "matches");
for (const k in loss) console.log(k.padEnd(12), mean(loss[k]!).toFixed(4));
console.log("place 0.16 against average", gap("place 0.16", "average"));
console.log("place 0.16 against foot", gap("place 0.16", "foot"));
const count = new Map<string, number>();
for (const s of all) count.set(s.p, (count.get(s.p) ?? 0) + 1);
for (const w of weights)
  console.log(
    `own ${w} against place, men with 30 shots or more`,
    gap(`own ${w}`, "place 0.16", (i) => count.get(all[i]!.p)! >= 30),
  );
