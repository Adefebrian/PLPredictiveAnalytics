/**
 * A stand-in for journeys.json until the engine writes it.
 *
 * Same type, simpler model: one score per remaining match from that match's own score
 * grid, drawn on its own, and the chances after each day counted over 10,000 such
 * seasons from the table of that day, starting from the forecast's own chances today. The engine knows more (form, strength that
 * drifts, unlikely events weighed properly), so nothing here is a forecast, and the
 * interface says that these seasons are stand-ins.
 *
 * Matches that have been played out on the pitch are drawn from the same score grids, one by one. So a season is put
 * together from those: whatever happens in it can be watched at once, in 3D and on the 2D board, and is the very match its
 * own page shows. Only a match nobody has played out yet still gets a score of its own here.
 */
import type { BracketTie, FixtureForecast, Journey, JourneyClub, SeasonForecast } from "../contracts/forecast.ts";

export const SIMS = 10_000,
  SEASONS = 6,
  SEED = 20261226;
export const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const toPlay = (fixtures: FixtureForecast[]) =>
  fixtures
    .filter((f) => f.status === "scheduled" && f.forecast)
    .sort((a, b) => a.kickoff_utc.localeCompare(b.kickoff_utc) || a.id.localeCompare(b.id));
export const dateOf = (f: { kickoff_utc: string }) => f.kickoff_utc.slice(0, 10);

/** A match that can be watched at once: which drawing of it, its score and its goals. */
export type Ready = {
  sample: number;
  home: number;
  away: number;
  goals: { t: number; side: 0 | 1; player: string; assist?: string }[];
};
export type Settled = Journey["results"][number] & { /** The drawing this result is taken from. */ drawing?: number };
/** An even number for a name. The last steps matter: without them names that differ in one digit give numbers that are odd and even in turn, and seasons come out as twins. */
export const pickOf = (s: string) => {
  let x = 2166136261;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619);
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
};
/** Which of the matches ready to watch season j takes. The first seasons, as many as there are drawings, share no match at all; the later ones mix them anew. */
export const taken = (have: Ready[], id: string, j: number, sets: number): Ready | undefined =>
  have[(j < sets ? j : pickOf(`${id}:${j}`)) % (have.length || 1)];
/** How many drawings most matches have ready. */
export const setsOf = (have: Ready[][]) => have.map((h) => h.length).sort((a, b) => a - b)[have.length >> 1] ?? 0;

type Tie = { example: BracketTie["example"]; high: number; low: number; winner: number };

export async function standIn(
  season: SeasonForecast,
  fixtures: FixtureForecast[],
  ready?: Map<string, Ready[]>,
): Promise<Journey[]> {
  const clubs = [...season.clubs].sort((a, b) =>
      a.competition === b.competition ? a.now.position - b.now.position : a.competition === "Premier League" ? -1 : 1,
    ),
    C = clubs.length,
    P = clubs.filter((c) => c.competition === "Premier League").length;
  const at = new Map(clubs.map((c, i) => [c.slug, i])),
    left = toPlay(fixtures),
    n = left.length,
    home = left.map((f) => at.get(f.home)!),
    away = left.map((f) => at.get(f.away)!);
  const dates = [...new Set(left.map(dateOf))],
    D = dates.length,
    end = dates.map((d) => left.findLastIndex((f) => dateOf(f) === d) + 1),
    from = (d: number) => (d ? end[d - 1]! : 0),
    r = rng(SEED);

  // every remaining match of every season, drawn once; the same seasons serve every day, so chances move smoothly
  const score = new Uint8Array(SIMS * n);
  left.forEach((f, k) => {
    const grid = f.forecast!.grid,
      w = grid[0]!.length,
      cdf: number[] = [];
    let sum = 0;
    for (const row of grid) for (const p of row) cdf.push((sum += p));
    for (let s = 0; s < SIMS; s++) {
      const u = r() * sum;
      let c = 0;
      while (c < cdf.length - 1 && cdf[c]! < u) c++;
      score[s * n + k] = ((c / w) | 0) * 16 + (c % w);
    }
  });

  const pts = new Int16Array(SIMS * C),
    dif = new Int16Array(SIMS * C),
    gf = new Int16Array(SIMS * C);
  const add = (v: number, k: number, P1: Int16Array, D1: Int16Array, G1: Int16Array, base: number) => {
      const h = v >> 4,
        a = v & 15,
        i = base + home[k]!,
        j = base + away[k]!;
      P1[i] = P1[i]! + (h > a ? 3 : h === a ? 1 : 0);
      P1[j] = P1[j]! + (a > h ? 3 : h === a ? 1 : 0);
      D1[i] = D1[i]! + h - a;
      D1[j] = D1[j]! + a - h;
      G1[i] = G1[i]! + h;
      G1[j] = G1[j]! + a;
    },
    play = (s: number, k: number, P1: Int16Array, D1: Int16Array, G1: Int16Array, base: number) =>
      add(score[s * n + k]!, k, P1, D1, G1, base);

  // how ordinary a season is: how far its final points sit from the average, club by club
  const whole = new Int16Array(SIMS * C),
    junk = new Int16Array(SIMS * C);
  for (let s = 0; s < SIMS; s++) for (let k = 0; k < n; k++) play(s, k, whole, junk, junk, s * C);
  const mean = clubs.map((_, c) => {
      let m = 0;
      for (let s = 0; s < SIMS; s++) m += whole[s * C + c]!;
      return m / SIMS;
    }),
    far = Float64Array.from({ length: SIMS }, (_, s) => {
      let d = 0;
      for (let c = 0; c < C; c++) d += (whole[s * C + c]! - mean[c]!) ** 2;
      return d;
    });
  let best = 0;
  far.forEach((v, s) => {
    if (v < far[best]!) best = s;
  });
  const have = left.map((f) => ready?.get(f.id) ?? []),
    sets = setsOf(have);
  // with one drawing of each match there is one season to be made of them; the first season is always the most ordinary
  const chosen = [
    best,
    ...Array.from({ length: SIMS }, (_, s) => s)
      .filter((s) => s !== best)
      .slice(0, (sets === 1 ? 1 : SEASONS) - 1),
  ]
    .map((s, j) => {
      const res = left.map((f, k): Settled & { v: number } => {
        const t = sets ? taken(have[k]!, f.id, j, sets) : undefined,
          v = t ? t.home * 16 + t.away : score[s * n + k]!;
        return { fixture_id: f.id, home: v >> 4, away: v & 15, ...(t ? { drawing: t.sample } : {}), v };
      });
      const p = new Int16Array(C),
        rest = new Int16Array(C);
      res.forEach((x, k) => add(x.v, k, p, rest, rest, 0));
      let d = 0;
      for (let c = 0; c < C; c++) d += (p[c]! - mean[c]!) ** 2;
      return { s, res, far: d };
    })
    .sort((a, b) => a.far - b.far);

  // the table of each chosen season after each day
  const J = chosen.length,
    now = (f: (c: (typeof clubs)[number]) => number) => {
      const a = new Int16Array(J * (D + 1) * C);
      for (let j = 0; j < J; j++)
        clubs.forEach((c, i) => {
          a[j * (D + 1) * C + i] = f(c);
        });
      return a;
    };
  const tp = now((c) => c.now.points),
    td = now((c) => c.now.goals_for - c.now.goals_against),
    tg = now((c) => c.now.goals_for),
    base = (j: number, d: number) => (j * (D + 1) + d) * C;
  for (let j = 0; j < J; j++)
    for (let d = 1; d <= D; d++) {
      const a = base(j, d - 1),
        b = base(j, d);
      for (let c = 0; c < C; c++) {
        tp[b + c] = tp[a + c]!;
        td[b + c] = td[a + c]!;
        tg[b + c] = tg[a + c]!;
      }
      for (let k = from(d - 1); k < end[d - 1]!; k++) add(chosen[j]!.res[k]!.v, k, tp, td, tg, b);
    }
  const games = Array.from({ length: D + 1 }, (_, d) => {
    const g = new Array<number>(C).fill(0);
    for (let k = d ? end[d - 1]! : 0; k < n; k++) {
      g[home[k]!]!++;
      g[away[k]!]!++;
    }
    return g;
  });

  /* play-offs: goals at the rate the forecast's own expected goals follow from attack and defence */
  const rate = (i: number, k: number, edge: number) => edge * (clubs[i]!.strength.attack / clubs[k]!.strength.defence),
    [H, A, N] = [1.553, 1.247, 1.39];
  const pois = (l: number) => {
    const v = [Math.exp(-l)];
    for (let i = 1; i < 11; i++) v.push((v[i - 1]! * l) / i);
    return v;
  };
  const diffs = (x: number, y: number) => {
    const a = pois(x),
      b = pois(y),
      m = new Float64Array(21);
    a.forEach((p, i) =>
      b.forEach((q, k) => {
        m[10 + i - k]! += p * q;
      }),
    );
    return m;
  };
  const beats = (m: Float64Array, extra: Float64Array) => {
    const up = (v: Float64Array) => {
        let s = 0;
        const z = (v.length - 1) / 2;
        for (let i = z + 1; i < v.length; i++) s += v[i]!;
        return s;
      },
      z = (m.length - 1) / 2;
    return up(m) + m[z]! * (up(extra) + extra[10]! / 2);
  };
  const one = new Float64Array(C * C),
    two = new Float64Array(C * C),
    wem = new Float64Array(C * C);
  for (let i = P; i < C; i++)
    for (let k = P; k < C; k++)
      if (i !== k) {
        const hm = diffs(rate(i, k, H), rate(k, i, A)),
          aw = diffs(rate(i, k, A), rate(k, i, H)),
          sum = new Float64Array(41),
          xh = diffs(rate(i, k, H) / 3, rate(k, i, A) / 3);
        hm.forEach((p, a) =>
          aw.forEach((q, b) => {
            sum[a + b]! += p * q;
          }),
        );
        one[i * C + k] = beats(hm, xh);
        two[i * C + k] = beats(sum, xh);
        wem[i * C + k] = beats(diffs(rate(i, k, N), rate(k, i, N)), diffs(rate(i, k, N) / 3, rate(k, i, N) / 3));
      }

  /* chances after each day, last day first: the matches still ahead only ever grow */
  const key = new Float64Array(C),
    top = Array.from({ length: P }, (_, i) => i),
    low = Array.from({ length: C - P }, (_, i) => P + i);
  const sort = (o: number[]) => {
    for (let i = 1; i < o.length; i++) {
      const v = o[i]!,
        k = key[v]!;
      let q = i - 1;
      while (q >= 0 && key[o[q]!]! < k) {
        o[q + 1] = o[q]!;
        q--;
      }
      o[q + 1] = v;
    }
  };
  const order = (b: number) => {
    for (let c = 0; c < C; c++) key[c] = tp[b + c]! * 1e7 + (td[b + c]! + 500) * 1e4 + tg[b + c]! * 10 - c * 0.01;
    sort(top);
    sort(low);
    return [...top, ...low];
  };
  const days: Journey["days"][] = chosen.map(() => []);
  for (let d = D; d >= 0; d--) {
    if (d < D) for (let s = 0; s < SIMS; s++) for (let k = from(d); k < end[d]!; k++) play(s, k, pts, dif, gf, s * C);
    await Bun.sleep(0);
    for (let j = 0; j < J; j++) {
      const b = base(j, d),
        title = new Float64Array(C),
        four = new Float64Array(C),
        down = new Float64Array(C),
        up = new Float64Array(C),
        sum = new Float64Array(C),
        runs = d === D ? 1 : SIMS;
      for (let s = 0; s < runs; s++) {
        const o = s * C;
        for (let c = 0; c < C; c++) {
          const p = tp[b + c]! + (d === D ? 0 : pts[o + c]!);
          sum[c]! += p;
          key[c] =
            p * 1e7 +
            (td[b + c]! + (d === D ? 0 : dif[o + c]!) + 500) * 1e4 +
            (tg[b + c]! + (d === D ? 0 : gf[o + c]!)) * 10 -
            c * 0.01;
        }
        sort(top);
        sort(low);
        title[top[0]!]!++;
        title[low[0]!]!++;
        for (let i = 0; i < 4; i++) four[top[i]!]!++;
        for (let i = 1; i < 4; i++) {
          down[top[P - i]!]!++;
          down[low[C - P - i]!]!++;
        }
        up[low[0]!]!++;
        up[low[1]!]!++;
        const x = one[low[4]! * C + low[7]!]!,
          y = one[low[5]! * C + low[6]!]!;
        for (let e = 0; e < 4; e++) {
          const wa = e & 1 ? 7 : 4,
            wb = e & 2 ? 6 : 5,
            pe = (e & 1 ? 1 - x : x) * (e & 2 ? 1 - y : y),
            good = low[Math.min(wa, wb)]!,
            bad = low[Math.max(wa, wb)]!,
            gi = Math.min(wa, wb),
            bi = Math.max(wa, wb),
            p3 = two[low[2]! * C + bad]!,
            p4 = two[low[3]! * C + good]!;
          for (let q = 0; q < 4; q++) {
            const l = q & 1 ? bi : 2,
              m = q & 2 ? gi : 3,
              pq = pe * (q & 1 ? 1 - p3 : p3) * (q & 2 ? 1 - p4 : p4),
              f = low[Math.min(l, m)]!,
              g = low[Math.max(l, m)]!,
              w = wem[f * C + g]!;
            up[f]! += pq * w;
            up[g]! += pq * (1 - w);
          }
        }
      }
      // what arithmetic still allows, so that "never drawn" is not printed as "cannot happen"
      const g = games[d]!,
        min = (c: number) => tp[b + c]!,
        max = (c: number) => tp[b + c]! + 3 * g[c]!,
        places = order(b),
        rec: Record<string, JourneyClub> = {};
      const soft = (p: number, can: boolean, must: boolean) => {
        const v = p / runs;
        if (d === D) return v;
        if (v <= 0) return can ? 0.3 / SIMS : 0;
        if (v >= 1) return must ? 1 : 1 - 0.3 / SIMS;
        return v;
      };
      clubs.forEach((c, i) => {
        const pl = i < P,
          mates = (pl ? top : low).filter((q) => q !== i),
          above = mates.filter((q) => min(q) > max(i)).length,
          below = mates.filter((q) => max(q) < min(i)).length,
          m = mates.length;
        const v: JourneyClub = {
          position: places.indexOf(i) + 1 - (pl ? 0 : P),
          points: tp[b + i]!,
          goals_for: tg[b + i]!,
          goals_against: tg[b + i]! - td[b + i]!,
          title: soft(title[i]!, above < 1, below === m),
          relegation: soft(down[i]!, below < 3, above > m - 3),
          points_mean: +(sum[i]! / runs).toFixed(2),
        };
        if (pl) v.top4 = soft(four[i]!, above < 4, below > m - 4);
        else v.promotion = d === D ? up[i]! : soft(up[i]!, above < 8, below > m - 2);
        rec[c.slug] = v;
      });
      days[j]![d] = { day: d, date: d ? dates[d - 1]! : season.data_through, played: d ? end[d - 1]! : 0, clubs: rec };
    }
  }

  // today's chances are the forecast's own; the difference to this simpler count fades as the season is played
  const logit = (p: number) => Math.log(p / (1 - p)),
    back = (x: number) => 1 / (1 + Math.exp(-x)),
    said = new Map(
      clubs.map((c) => [
        c.slug,
        { title: c.events.title, relegation: c.events.relegation, top4: c.events.top4, promotion: c.events.promotion },
      ]),
    );
  for (const list of days) {
    const first = structuredClone(list[0]!.clubs);
    for (const d of list)
      for (const [slug, v] of Object.entries(d.clubs))
        for (const e of ["title", "relegation", "top4", "promotion"] as const) {
          const p = v[e],
            a = first[slug]![e],
            f = said.get(slug)![e];
          if (p == null || a == null || !f) continue;
          if (d.day === 0) v[e] = f.possible ? f.p || f.hi / 3 : 0;
          else if (p > 0 && p < 1 && a > 0 && a < 1 && f.p > 0 && f.p < 1)
            v[e] = back(logit(p) + (logit(f.p) - logit(a)) * (1 - d.day / D));
        }
  }

  return chosen.map(({ s, res, far: own }, j) => {
    const q = rng(SEED + 7 * j + 1),
      o = order(base(j, D)),
      name = (i: number) => clubs[i]!.slug,
      draw = (l: number) => {
        const v = pois(l);
        let u = q(),
          k = 0;
        while (k < 10 && (u -= v[k]!) > 0) k++;
        return k;
      };
    const tie = (high: number, lower: number, legs: 1 | 2, neutral = false): Tie => {
      const leg = (i: number, k: number) => ({
          home: name(i),
          away: name(k),
          score: { home: draw(rate(i, k, neutral ? N : H)), away: draw(rate(k, i, neutral ? N : A)) },
        }),
        L = legs === 2 ? [leg(lower, high), leg(high, lower)] : [leg(high, lower)],
        last = L.at(-1)!;
      const gap = () => last.score.home - last.score.away + (legs === 2 ? L[0]!.score.away - L[0]!.score.home : 0);
      let how: BracketTie["example"]["decided_by"] = "90 minutes",
        g = gap();
      if (!g) {
        how = "extra time";
        last.score.home += draw(rate(high, lower, neutral ? N : H) / 3);
        last.score.away += draw(rate(lower, high, neutral ? N : A) / 3);
        g = gap();
      }
      if (!g) {
        how = "penalties";
        g = q() < 0.5 ? 1 : -1;
      }
      const winner = g > 0 ? high : lower;
      return {
        high,
        low: lower,
        winner,
        example: { home: name(high), away: name(lower), legs: L, decided_by: how, winner: name(winner) },
      };
    };
    const L = o.slice(P),
      place = (i: number) => L.indexOf(i),
      e1 = tie(L[4]!, L[7]!, 1),
      e2 = tie(L[5]!, L[6]!, 1),
      [good, bad] = place(e1.winner) < place(e2.winner) ? [e1.winner, e2.winner] : [e2.winner, e1.winner],
      s3 = tie(L[2]!, bad, 2),
      s4 = tie(L[3]!, good, 2),
      f = place(s3.winner) < place(s4.winner) ? tie(s3.winner, s4.winner, 1, true) : tie(s4.winner, s3.winner, 1, true);
    let less = 0;
    far.forEach((v) => {
      if (v > own) less++;
    });
    return {
      id: j,
      seed: SEED + s,
      typical: +(less / SIMS).toFixed(4),
      results: res.map(({ v: _v, ...x }) => x),
      days: days[j]!,
      playoffs: [e1, e2, s3, s4, f].map((t) => t.example),
      outcome: {
        champion: { "Premier League": name(o[0]!), Championship: name(L[0]!) },
        relegated: { "Premier League": o.slice(P - 3, P).map(name), Championship: o.slice(-3).map(name) },
        promoted: [name(L[0]!), name(L[1]!), f.example.winner],
      },
      top_scorers: [],
      top_assists: [], // counted from the goals once they have names (walk.ts)
    };
  });
}
