/**
 * Whom does a real player pass to? For every pass, all his team mates on the pitch were a choice and one of them was taken.
 * A conditional logit learns what made the difference: distance, metres forward, how clear the way was, how free the man was,
 * whether he was on the move, whether the ball had just come from him.
 * Source: SkillCorner open data (MIT), six matches with every pass and the place of all 22 players: bun scripts/data/choices.ts
 *
 * Writes data/choices.json: the weights (features are in metres, capped) and how well the model picks the right man in a match
 * it was not fitted on.
 */
import { join } from "node:path";
import { matches as load } from "./lib/tracking.ts";
import { features, NAMES, type Spot } from "../../docs/design/night/choose.ts";
type Case = { X: number[][]; taken: number; d: number; f: number; c: number };
const matches: Case[][] = await Promise.all(
  (await load()).map(async (m) => {
    const own = m.rows
        .filter((r) => r.event_type === "player_possession")
        .sort((a, b) => +a.frame_start! - +b.frame_start!),
      cases: Case[] = [],
      want = new Set<number>();
    const passes = own.flatMap((r, i) => {
        if (r.end_type !== "pass" || !r.player_targeted_id) return [];
        const n = +r.frame_end!,
          last = own[i - 1];
        want.add(n).add(n - 5);
        return [
          {
            n,
            from: +r.player_id!,
            to: +r.player_targeted_id,
            team: r.team_id!,
            flip: r.attacking_side === "left_to_right" ? 1 : -1,
            gave:
              last && last.team_id === r.team_id && last.end_type === "pass" && +r.frame_start! - +last.frame_end! < 60
                ? +last.player_id!
                : -1,
          },
        ];
      }),
      frames = await m.frames(want);
    for (const w of passes) {
      const fr = frames.get(w.n),
        was = frames.get(w.n - 5);
      if (!fr) continue;
      const all = fr.map((p) => {
        const o = was?.find((q) => q.id === p.id);
        return {
          id: p.id,
          x: 52.5 + p.x * w.flip,
          y: 34 - p.y * w.flip,
          keeper: m.keeper.has(p.id),
          vx: o ? (p.x - o.x) * w.flip * 2 : 0,
          vy: o ? -(p.y - o.y) * w.flip * 2 : 0,
          gave: p.id === w.gave,
        } as Spot & { id: number };
      });
      const me = all.find((p) => p.id === w.from),
        mates = all.filter((p) => p.id !== w.from && String(m.team.get(p.id)) === w.team),
        foes = all.filter((p) => String(m.team.get(p.id)) !== w.team),
        taken = mates.findIndex((p) => p.id === w.to);
      if (me && taken >= 0 && mates.length >= 7 && foes.length >= 8) {
        const X = mates.map((q) => features(me, q, foes)),
          q = mates[taken]!;
        cases.push({
          X,
          taken,
          d: Math.hypot(q.x - me.x, q.y - me.y),
          f: q.x - me.x,
          c: X[taken]![NAMES.indexOf("lane to 6 m")]!,
        });
      }
    }
    return cases;
  }),
);
const K = NAMES.length,
  dot = (a: number[], b: number[]) => {
    let s = 0;
    for (let i = 0; i < K; i++) s += a[i]! * b[i]!;
    return s;
  },
  soft = (w: number[], q: Case) => {
    const u = q.X.map((x) => dot(w, x)),
      m = Math.max(...u),
      e = u.map((v) => Math.exp(v - m)),
      z = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / z);
  };
const solve = (A: number[][], b: number[]) => {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++)
      if (r !== c) {
        const f = M[r]![c]! / M[c]![c]!;
        for (let j = c; j <= n; j++) M[r]![j]! -= f * M[c]![j]!;
      }
  }
  return M.map((r, i) => r[n]! / r[i]!);
};
/** Newton's method with a light ridge; the likelihood has one peak. */
const fit = (list: Case[]) => {
  let w = Array(K).fill(0) as number[];
  for (let it = 0; it < 14; it++) {
    const g = w.map((v) => -v * 0.5),
      H = Array.from({ length: K }, (_, i) => Array.from({ length: K }, (_, j) => (i === j ? 0.5 : 0)) as number[]);
    for (const q of list) {
      const p = soft(w, q),
        mean = Array(K).fill(0) as number[];
      q.X.forEach((x, i) => {
        for (let a = 0; a < K; a++) mean[a]! += p[i]! * x[a]!;
      });
      for (let a = 0; a < K; a++) g[a]! += q.X[q.taken]![a]! - mean[a]!;
      q.X.forEach((x, i) => {
        for (let a = 0; a < K; a++) {
          const da = (x[a]! - mean[a]!) * p[i]!;
          for (let b = 0; b <= a; b++) H[a]![b]! += da * (x[b]! - mean[b]!);
        }
      });
    }
    for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) H[a]![b] = H[b]![a]!;
    const d = solve(H, g);
    w = w.map((v, i) => v + d[i]!);
    if (Math.max(...d.map(Math.abs)) < 1e-6) break;
  }
  return w;
};
let ll = 0,
  even = 0,
  n = 0,
  first = 0,
  three = 0,
  near = 0;
matches.forEach((test, out) => {
  const w = fit(matches.flatMap((m, i) => (i === out ? [] : m)));
  for (const q of test) {
    const p = soft(w, q),
      r = p.filter((v) => v > p[q.taken]!).length,
      ds = q.X.map((x) => x[0]!);
    ll += Math.log(p[q.taken]!);
    even -= Math.log(p.length);
    n++;
    if (!r) first++;
    if (r < 3) three++;
    if (ds.every((d) => d >= ds[q.taken]! - 1e-9)) near++;
  }
});
const all = matches.flat(),
  w = fit(all),
  q = (v: number[], p: number) => {
    const s = [...v].sort((a, b) => a - b);
    return +s[Math.floor(p * s.length)]!.toFixed(1);
  },
  share = (f: (c: Case) => boolean) => +(all.filter(f).length / all.length).toFixed(3),
  test = {
    passes: n,
    matches: matches.length,
    "log likelihood a pass": +(ll / n).toFixed(3),
    "if every man were as likely": +(even / n).toFixed(3),
    "right man first": +(first / n).toFixed(3),
    "right man in the best three": +(three / n).toFixed(3),
    "nearest man taken": +(near / n).toFixed(3),
  };
await Bun.write(
  join(import.meta.dir, "../../data/choices.json"),
  JSON.stringify(
    {
      basis: `${n} passes, ${matches.length} A-League matches of 2024/25, SkillCorner open data (MIT). Each match was tested with weights fitted on the other five.`,
      weights: Object.fromEntries(NAMES.map((k, i) => [k, +w[i]!.toFixed(4)])),
      test,
      real: {
        "passes forward (over 2 m)": share((c) => c.f > 2),
        "passes back (over 2 m)": share((c) => c.f < -2),
        "metres p25/50/75/90": [0.25, 0.5, 0.75, 0.9].map((p) =>
          q(
            all.map((c) => c.d),
            p,
          ),
        ),
        "way under 1 m clear": share((c) => c.c < 1),
      },
    },
    null,
    1,
  ) + "\n",
);
console.log(test, Object.fromEntries(NAMES.map((k, i) => [k, +w[i]!.toFixed(3)])));
